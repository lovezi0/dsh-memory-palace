// v1.8.8-alpha.1：有界输入、分段调度、日志开关与活动章节收束。
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { compressSubagentMessages, segmentProjectedEvents, createSubagentScheduler, eventEndSeq } from "../lib/common/subagent-input.mjs";
import { runMemorySubagent, projectTurnSegments } from "../lib/hybrid/subagent.mjs";
import { todayISO } from "../lib/common/text.mjs";

let passed = 0;
function ok(label) { passed++; console.log(`  PASS | ${label}`); }
const cfg = {
  enabled: true,
  dailyLogEnabled: true,
  summaryTimeoutMs: 5000,
  subagentLogBudget: 20000,
  subagentToolResultBudgetChars: 4000,
  subagentTurnToolBudgetChars: 30000,
  subagentTurnInputBudgetChars: 60000,
};

console.log("\n[输入压缩]");
{
  const calls = [{ type: "tool-call", id: "read-1", name: "read_file", arguments: '{"filePath":"src/example.ts"}' }];
  const messages = [
    { role: "assistant", content: [{ type: "reasoning", text: "discard" }, ...calls] },
    { role: "tool", toolCallId: "read-1", source: { kind: "tool", callId: "read-1" }, content: [{ type: "text", text: JSON.stringify({ result: { type: "read_file_result", path: "src/example.ts", totalLineCount: 800, content: `function example() {}\n${"x".repeat(8000)}` } }) }] },
    { role: "tool", toolCallId: "fail-1", isError: true, source: { kind: "tool", callId: "fail-1" }, content: [{ type: "text", text: `Error: deliberate failure\n${"e".repeat(8000)}` }] },
  ];
  const result = compressSubagentMessages(messages, cfg);
  assert.equal(result.messages[0].content.some((b) => b.type === "reasoning"), false);
  assert.equal(result.messages[0].content[0].id, "read-1");
  assert.equal(result.messages[1].toolCallId, "read-1");
  assert.ok(result.messages[1].content[0].text.length <= 4000);
  assert.ok(result.messages[1].content[0].text.includes("总行数：800"));
  assert.ok(result.messages[2].content[0].text.includes("deliberate failure"));
  assert.equal(result.stats.hasErrors, true);
  ok("文件语义压缩、错误保留、reasoning 剔除、工具调用关联不破坏");

  const many = Array.from({ length: 20 }, (_, i) => ({ role: "tool", toolCallId: `t${i}`, source: { kind: "tool", callId: `t${i}` }, content: [{ type: "text", text: "x".repeat(5000) }] }));
  const clipped = compressSubagentMessages(many, cfg);
  assert.ok(clipped.stats.omittedToolResults > 0);
  assert.ok(clipped.stats.chars <= 33000);
  ok("工具结果总量预算生效且省略带元数据");

  const segmented = segmentProjectedEvents(Array.from({ length: 162 }, (_, i) => ({
    seq: i,
    message: { role: "tool", content: [{ type: "text", text: "x".repeat(5000) }] },
  })), cfg);
  assert.ok(segmented.length > 1);
  assert.equal(segmented[0].fromSeq, 0);
  assert.equal(segmented.at(-1).toSeq, 162);
  assert.ok(segmented.every((s) => s.toSeq === s.events.at(-1).seq + 1));
  ok("162 个事件只按完整事件边界分段，seq 连续");

  const mk = (seq, text) => ({ seq, type: "user/message", data: { id: `m${seq}`, role: "user", content: [{ type: "text", text }], source: { kind: "user" } } });
  const requests = projectTurnSegments({
    events: [mk(0, "甲"), mk(1, "乙")],
    deriveEventMessage: (e) => e.data,
  }, 0, 2, { ...cfg, subagentTurnInputBudgetChars: 60000 });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].messages[0].content[0].text, "甲");
  assert.equal(requests[1].messages[0].content[0].text, "乙");
  ok("不同用户请求不混入同一蒸馏分段");

  const long = compressSubagentMessages([{ role: "assistant", content: [{ type: "text", text: "结论".repeat(90000) }] }], cfg);
  assert.ok(long.messages[0].content[0].text.length <= 4000);
  ok("超长非工具文本也有单条预算，不绕过输入边界");
}

console.log("\n[分段调度]");
{
  const session = { id: "s", events: [{ seq: 0 }, { seq: 1 }] };
  const committed = [];
  let calls = 0;
  let resolveFirst;
  const scheduler = createSubagentScheduler({
    commitSeq: (_s, seq) => committed.push(seq),
    runSegment: async (_s, end) => {
      calls++;
      assert.equal(end, 2);
      if (calls === 1) await new Promise((r) => { resolveFirst = r; });
      return { ok: true, mode: "noop", toSeq: end };
    },
  });
  const first = scheduler.schedule(session);
  const second = scheduler.schedule(session);
  assert.equal(first, second);
  resolveFirst();
  await first;
  assert.equal(calls, 1);
  assert.deepEqual(committed, [2]);
  ok("同会话重入只运行一个循环，成功段推进一次");

  const retry = [];
  const scheduler2 = createSubagentScheduler({
    commitSeq: (_s, seq) => retry.push(seq),
    runSegment: async (_s, end) => ({ ok: false, mode: "timeout", toSeq: end }),
  });
  await scheduler2.schedule(session);
  assert.deepEqual(retry, []);
  scheduler2.skip(session);
  assert.deepEqual(retry, [2]);
  ok("失败不提交断点，禁用期间跳到事件末尾");
}

console.log("\n[章节替换与子代理开关]");
{
  const tmp = mkdtempSync(join(tmpdir(), "mp-v188-"));
  const logDir = join(tmp, "memory");
  mkdirSync(logDir, { recursive: true });
  const file = join(logDir, `${todayISO()}.md`);
  const initial = "## 复测\n- **当前状态**：场景 A 进行中\n- **约束**：保留业务条件\n- **待办**：验证 B";
  writeFileSync(file, initial, "utf8");
  const events = [
    { seq: 0, type: "user/message", data: { text: "复测进度变化" } },
    { seq: 1, type: "assistant/message", data: { text: "场景 A 已完成，开始场景 B" } },
  ];
  const session = {
    id: "replace", seq: 2, firstLiveSeq: 0, events,
    requestHeader: () => ({ config: { provider: "mock", model: "m" } }),
    deriveEventMessage: (e) => ({ role: e.type === "user/message" ? "user" : "assistant", content: [{ type: "text", text: e.data.text }], source: { kind: "user" } }),
  };
  let calls = 0;
  const writeArgs = JSON.stringify({ ops: [{ op: "replace_section", section: "复测", oldText: initial, newText: "## 复测\n- **当前状态**：场景 B 进行中\n- **约束**：保留业务条件\n- **待办**：验证 B 结果" }] });
  const ctx = {
    llm: {
      listProviders: () => [], listModels: async () => [],
      stream: async function* () {
        calls++;
        let block;
        if (calls === 1) {
          const args = JSON.stringify({ sections: ["复测"] });
          block = { type: "tool-call", id: "r", name: "log_read_section", arguments: args };
        } else if (calls === 2) {
          block = { type: "tool-call", id: "w", name: "log_write_ops", arguments: writeArgs };
        }
        if (block) {
          yield { type: "block-start", index: 0, blockType: "tool-call" };
          yield { type: "block-end", index: 0, block };
          yield { type: "finish", reason: { kind: "tool-calls" } };
        } else {
          yield { type: "block-start", index: 0, blockType: "text" };
          yield { type: "block-end", index: 0, block: { type: "text", text: "完成" } };
          yield { type: "finish", reason: { kind: "stop" } };
        }
      },
    },
  };
  const state = { lastSummarizedSeq: 0 };
  const r = await runMemorySubagent({ ctx, getConfig: () => cfg, state, session, dirs: [logDir], isError: false });
  assert.equal(r.ok, true);
  assert.equal(r.operation, "replace_section");
  assert.equal(state.lastSummarizedSeq, 2);
  const text = readFileSync(file, "utf8");
  assert.ok(text.includes("场景 B 进行中"));
  assert.ok(text.includes("保留业务条件"));
  assert.ok(!text.includes("场景 A 进行中"));
  ok("先读章节再 replace_section，保留有效约束并推进断点");

  let deniedCalls = 0;
  const deniedCtx = { llm: { listProviders: () => [], listModels: async () => [], stream: async function* () { deniedCalls++; throw new Error("disabled must not call model"); } } };
  const disabled = await runMemorySubagent({ ctx: deniedCtx, getConfig: () => ({ ...cfg, dailyLogEnabled: false }), state: { lastSummarizedSeq: 0 }, session, dirs: [logDir], isError: false });
  assert.equal(disabled.mode, "skipped-disabled");
  assert.equal(deniedCalls, 0);
  assert.equal(readFileSync(file, "utf8"), text);
  ok("dailyLogEnabled=false 零模型调用、零日志变更");

  const unreadArgs = JSON.stringify({ ops: [{ op: "replace_section", section: "复测", oldText: readFileSync(file, "utf8").trim(), newText: "## 复测\n- 新" }] });
  let n = 0;
  const unreadCtx = {
    llm: {
      listProviders: () => [], listModels: async () => [],
      stream: async function* () {
        n++;
        if (n === 1) {
          yield { type: "block-start", index: 0, blockType: "tool-call" };
          yield { type: "block-end", index: 0, block: { type: "tool-call", id: "w", name: "log_write_ops", arguments: unreadArgs } };
          yield { type: "finish", reason: { kind: "tool-calls" } };
        } else {
          yield { type: "block-start", index: 0, blockType: "text" };
          yield { type: "block-end", index: 0, block: { type: "text", text: "拒绝" } };
          yield { type: "finish", reason: { kind: "stop" } };
        }
      },
    },
  };
  const previousLog = cfg.subagentLogBudget;
  const unread = await runMemorySubagent({ ctx: unreadCtx, getConfig: () => ({ ...cfg, subagentLogBudget: 10 }), state: { lastSummarizedSeq: 0 }, session, dirs: [logDir], isError: false });
  assert.equal(unread.ok, false);
  assert.equal(unread.mode, "no-write");
  assert.ok(readFileSync(file, "utf8").includes("场景 B 进行中"));
  assert.equal(previousLog, 20000);
  ok("目录模式未读取章节即替换：机器拒绝且不写坏日志");
}

console.log("\n[真实插件事件：日志开关]");
{
  const { apply } = await import("../lib/index.js");
  const ws = mkdtempSync(join(tmpdir(), "mp-v188-toggle-"));
  mkdirSync(join(ws, ".deepseek-harness", "memory"), { recursive: true });
  const listeners = {};
  let modelCalls = 0;
  const current = { ...cfg, bridgeBuddyMemory: false, workspaceMemoryDir: ".deepseek-harness/memory", userMemoryPath: join(ws, "USER.md"), silentPresets: [] };
  const ctx = {
    on: (name, fn) => { (listeners[name] ||= []).push(fn); return () => {}; },
    inject: (_deps, cb) => { cb({ settings: { describe: () => [], replace: async () => {} }, effect: () => {} }); return () => {}; },
    effect: () => {},
    systemPrompt: { section: (s) => { ctx.section = s; return () => {}; } },
    tools: { register: () => {}, restrict: () => () => {} },
    llm: {
      listProviders: () => [], listModels: async () => [],
      stream: async function* () {
        modelCalls++;
        yield { type: "block-start", index: 0, blockType: "text" };
        yield { type: "block-end", index: 0, block: { type: "text", text: "无新增结论" } };
        yield { type: "finish", reason: { kind: "stop" } };
      },
    },
    webServer: { register: () => {} }, webStartup: {},
  };
  apply(ctx, current);
  const events = [];
  const session = {
    id: "toggle", firstLiveSeq: 0, header: { cwd: ws },
    requestHeader: () => ({ config: { provider: "mock", model: "m" } }),
    snapshotEvents: (from = 0) => events.filter((e) => e.seq >= from),
    deriveEventMessage: (e) => e.type === "user/message" ? e.data : null,
  };
  const fire = (text) => {
    const event = { seq: events.length, type: "user/message", data: { content: [{ type: "text", text }], source: { kind: "user" } } };
    events.push(event);
    for (const fn of listeners["session/event"] || []) fn(session, event);
  };
  fire("启用前的结论");
  current.dailyLogEnabled = false;
  fire("关闭期间不蒸馏");
  fire("关闭期间的新结论");
  assert.equal(modelCalls, 0);
  assert.ok(ctx.section.text().includes("自动写入已关闭"));
  assert.equal(existsSync(join(ws, ".deepseek-harness", "memory", `${todayISO()}.md`)), false);
  current.dailyLogEnabled = true;
  fire("重新开启后的对话");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(modelCalls, 1);
  assert.ok(ctx.section.text().includes("实质变化才维护"));
  ok("事件层关闭零调用，提示词更新，重开只处理新事件");
}

console.log(`\n${passed} 项断言全部通过`);
