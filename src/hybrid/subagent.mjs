// memory-palace hybrid 模式：记忆子 agent（turn/end 触发的轻量工具循环）。
// 职责：日志开关启用时按请求判定，实质变化才写入；无重点纯文本收尾。
// 工具循环支持新增 / 追加 / 活动章节替换 / 标删，禁止覆盖整文件与物理删除。
// 架构依据：ctx.llm.stream 支持 GenerateOptions.tools，finish.kind ===
// 'tool-calls' 时用 BlockAssembler.message() 回喂 assistant 消息 + createToolResultMessage
// 回喂工具结果，自建循环；ctx.subagents 需活 Agent 作父，插件不可用。
import { readFileSync } from "node:fs";
import { writeFile, mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { BlockAssembler, createUserMessage, createToolResultMessage } from "@deepseek-ai/dsh-llm";
import { todayISO, readMdSync } from "../common/text.mjs";
import { eventsFrom } from "../common/session.mjs";
import { upsertSectionText, createSectionText, replaceSectionText, markEntryDeletedText, parseSections, locateSection, ensureLogHeader, sectionHasEntry } from "../common/sections.mjs";
import { compressSubagentMessages, segmentProjectedEvents, eventEndSeq } from "../common/subagent-input.mjs";
import { HYBRID_PROACTIVE, SUBAGENT_SYSTEM } from "./prompts.mjs";

export { HYBRID_PROACTIVE };

const MAX_ROUNDS = 6; // 循环轮次上限（含首轮）；超限降级
const MAX_RETRY = 3;  // 未知工具触发的催促重试预算（3 次）
const SURFACE = new Set(["user/message", "assistant/message", "tool/result"]);

// 日志文件写锁（全局 promise 链串行化）：子 agent 落盘与手动蒸馏按钮/其他写路径并发防护。
let logWriteChain = Promise.resolve();
function withLogLock(file, fn) {
  const run = logWriteChain.then(fn, fn);
  logWriteChain = run.catch(() => {});
  return run;
}

// 模型解析（本模块内独立实现，不依赖任何外部蒸馏模块）：summaryModel 注册表反查
// > 前缀兜底 > 会话 requestHeader 兜底。
async function resolveModel(cfg, ctx, session) {
  const sm = (cfg.summaryModel || "").trim();
  if (sm) {
    try {
      const providers = typeof ctx.llm?.listProviders === "function" ? ctx.llm.listProviders() : [];
      for (const p of providers || []) {
        try {
          const models = await ctx.llm.listModels(p.id);
          const m = (models || []).find((x) => x.id === sm);
          if (m) return { provider: m.provider, model: m.id };
        } catch { /* 该 provider 无模型列表，跳过 */ }
      }
      const provider = sm.split("/")[0].trim();
      if (provider && sm.includes("/")) return { provider, model: sm };
    } catch { /* 注册表不可用，走会话兜底 */ }
  }
  const conf = session?.requestHeader?.()?.config;
  if (conf && conf.provider && conf.model) return { provider: conf.provider, model: conf.model };
  return null;
}

// 单次流式调用（带 tools）。finish.kind 为 error/aborted 时抛出由上层降级；tool-calls/stop 正常返回。
// 附带 LLM 流统计（字段与 distill.mjs 的 streamOnce 对齐）供 dbg("stream turn") 落盘。
// 起因：子代理链路此前看不到任何 LLM 行为——耗时只能靠相邻两条日志的时间戳手动相减，
// 无法判断慢在网关排队还是模型生成。
async function streamTurn(ctx, params, timeoutMs) {
  const signal = AbortSignal.timeout(timeoutMs);
  const t0 = Date.now();
  let chunks = 0;
  let deltaChars = 0;
  let tFirstChunk = null;
  const res = ctx.llm.stream({ ...params, signal });
  const asm = new BlockAssembler();
  for await (const ch of res) {
    signal.throwIfAborted();
    chunks++;
    deltaChars += ch.text?.length || 0;
    if (tFirstChunk === null) tFirstChunk = Date.now() - t0;
    asm.push(ch);
  }
  const finish = asm.finish;
  if (finish.kind === "error" || finish.kind === "aborted") {
    throw new Error(finish.failure?.message || finish.kind);
  }
  return { finish, asm, stats: { chunks, deltaChars, firstChunkMs: tFirstChunk, elapsedMs: Date.now() - t0 } };
}

// 投影返回 {seq,message} 事件边界，供分段与断点提交使用。
// user 侧排除注入类消息；source 缺失时 fail-open，避免误丢真实请求。
export function projectTurnMessages(session, fromSeq) {
  const hist = [];
  for (const e of eventsFrom(session, fromSeq)) {
    if (!SURFACE.has(e.type)) continue;
    const m = session.deriveEventMessage ? session.deriveEventMessage(e) : null;
    if (!m) continue;
    // deriveEventMessage 对 user/message 直接返回 event.data（含 source），故此处可安全读取。
    const srcKind = m.source?.kind;
    if (e.type === "user/message" && srcKind && srcKind !== "user") continue;
    hist.push({ seq: e.seq, message: m, isUserRequest: e.type === "user/message" });
  }
  return hist;
}

export function projectTurnSegments(session, fromSeq, toSeq, cfg) {
  const entries = projectTurnMessages(session, fromSeq).filter((x) => x.seq < toSeq);
  // 先按真实用户请求分组，避免多个请求被拼进同一蒸馏上下文。
  const requests = [];
  for (const entry of entries) {
    if (entry.isUserRequest || !requests.length) requests.push([]);
    requests.at(-1).push(entry);
  }
  const groups = requests.flatMap((request) => segmentProjectedEvents(request, cfg));
  return groups.map((segment) => {
    const compressed = compressSubagentMessages(segment.messages, cfg);
    return { ...segment, messages: compressed.messages, compression: compressed.stats };
  });
}

// 今日日志回喂正文：≤ subagentLogBudget 全文；超出仅章节目录（标题 + 条目数 + 首条），
// 由子 agent 用 log_read_section 按需拉取（定案）。空日志（跨零点新一天）明确告知。
function buildLogBlock(dir, budget) {
  const file = join(dir, `${todayISO()}.md`);
  const text = readMdSync(file);
  if (!text) {
    return { file, oversized: false, body: "（今日日志为空——新的一天，直接用 append/new_section 建章节写入即可。）" };
  }
  if (text.length <= budget) {
    return { file, oversized: false, body: text };
  }
  const { sections } = parseSections(text);
  const toc = sections
    .map((s) => {
      const items = s.lines.slice(1).filter((l) => l.trim());
      const first = items[0]?.trim().slice(0, 80) || "";
      return `- ${s.title}（${items.length} 条，首条：${first}）`;
    })
    .join("\n");
  return {
    file,
    oversized: true,
    body:
      `（日志过大（${text.length} 字符），以下仅目录；需要某章节完整内容时调用 log_read_section 读取）\n${toc}`,
  };
}

// 循环内工具执行：仅两个白名单工具，其余一律报错（模型越权时结果回喂 isError，不中断循环）。
async function execLoopTool(block, logFiles, cfg, readSections) {
  const name = block.name;
  let args = {};
  try {
    args = JSON.parse(block.arguments || "{}");
  } catch {
    return { ok: false, message: "工具参数不是合法 JSON。" };
  }
  try {
    if (name === "log_read_section") {
      // A 改进：一次读取多个章节（sections 数组），合并返回；兼容旧单数 section 参数。
      const file = logFiles[0];
      const md = readMdSync(file) || "";
      const wants = Array.isArray(args.sections)
        ? args.sections.filter((s) => s && typeof s === "string")
        : args.section
          ? [args.section]
          : [];
      if (!wants.length) return { ok: false, message: "sections 不能为空（数组，可一次传多个章节标题）。" };
      const parts = [];
      const missing = [];
      for (const s of wants) {
        const loc = locateSection(md, String(s).trim());
        if (!loc) {
          missing.push(String(s).trim());
          continue;
        }
        readSections.add(s.trim().replace(/^#+\s*/, "").replace(/\s+/g, " ").toLowerCase());
        parts.push(loc.lines.slice(loc.start, loc.end).join("\n").trim());
      }
      if (!parts.length) {
        return { ok: false, message: `未找到章节：${missing.join("、")}。可用章节：${parseSections(md).sections.map((s) => s.title).join("、") || "（日志为空）"}` };
      }
      const note = missing.length ? `\n\n（以下章节未找到：${missing.join("、")}）` : "";
      return { ok: true, content: parts.join("\n\n---\n\n") + note };
    }
    if (name === "log_write_ops") {
      const ops = Array.isArray(args.ops) ? args.ops : [];
      if (!ops.length) return { ok: false, message: "ops 为空。" };
      return await applyLogOps(logFiles, todayISO(), ops, readSections);
    }
    return {
      ok: false,
      unknown: true,
      name,
      message:
        `工具 ${name} 不存在，调用已拒绝。本环境仅提供两个工具：\n` +
        `- log_write_ops：写入今日日志（ops 数组，支持 append / new_section / replace_section / mark_delete）\n` +
        `- log_read_section：读取今日日志中指定章节（sections 数组）\n` +
        `请立即改用 log_write_ops 提交 ops 完成本轮写入；不要调用其他工具，也不要直接结束。`,
    };
  } catch (e) {
    return { ok: false, message: `执行失败：${e?.message || String(e)}` };
  }
}

// 把 ops 序列应用到每个日志文件（读-改-写，经全局写锁串行化）。op → sections 纯函数：
// append=upsert（存在追加/不存在新增章节，"不强行匹配"）、new_section=已存在拒绝、
// mark_delete=删除线墓碑（结构行保护）。
function applyLogOps(logFiles, dateStr, ops, readSections = new Set()) {
  const apply = (md) => {
    let cur = md || "";
    const results = [];
    for (const op of ops) {
      if (!op || typeof op !== "object") {
        results.push({ op: "invalid", ok: false, message: "op 非对象" });
        continue;
      }
      const section = String(op.section ?? "").trim();
      if (!section) {
        results.push({ op: op.op, ok: false, message: "section 不能为空" });
        continue;
      }
      if (op.op === "append") {
        if (sectionHasEntry(cur, section, op.entry)) {
          results.push({ op: "append", section, ok: true, message: "duplicate-skipped" });
          continue;
        }
        const r = upsertSectionText(cur, section, op.entry);
        results.push({ op: "append", section, ok: r.ok, message: r.reason });
        if (r.ok) cur = r.text;
      } else if (op.op === "new_section") {
        const r = createSectionText(cur, section, op.entry);
        results.push({ op: "new_section", section, ok: r.ok, message: r.reason });
        if (r.ok) cur = r.text;
      } else if (op.op === "replace_section") {
        const normalized = section.replace(/^#+\s*/, "").replace(/\s+/g, " ").toLowerCase();
        if (!readSections.has(normalized)) {
          results.push({ op: op.op, section, ok: false, message: "replace-before-read：请先用 log_read_section 读取目标章节，或确认全文回喂中包含它。" });
          continue;
        }
        const r = replaceSectionText(cur, section, op.oldText, op.newText);
        results.push({ op: "replace_section", section, ok: r.ok, message: r.reason, actual: r.actual });
        if (r.ok) cur = r.text;
      } else if (op.op === "mark_delete") {
        const r = markEntryDeletedText(cur, section, op.oldText);
        results.push({ op: "mark_delete", section, ok: r.ok, message: r.reason });
        if (r.ok && r.text !== undefined) cur = r.text;
      } else {
        results.push({ op: op.op, ok: false, message: "未知 op（仅 append/new_section/replace_section/mark_delete）" });
      }
    }
    return { cur, results };
  };
  return withLogLock(logFiles[0], async () => {
    const prepared = [];
    const results = [];
    for (const file of logFiles) {
      let md = "";
      try {
        md = readFileSync(file, "utf8");
      } catch { /* 文件尚不存在 */ }
      const applied = apply(md);
      results.push(...applied.results);
      if (applied.results.some((r) => !r.ok)) {
        return { ok: false, applied: 0, total: results.length, results, date: dateStr };
      }
      prepared.push({ file, md, text: ensureLogHeader(applied.cur, dateStr) });
    }
    for (const item of prepared) {
      if (item.text === item.md) continue;
      await mkdir(dirname(item.file), { recursive: true });
      await writeFile(item.file, item.text, "utf8");
    }
    const applied = results.filter((r) => r.ok).length;
    return { ok: true, applied, total: results.length, results, date: dateStr };
  });
}

async function runSegmentLoop({ ctx, provider, model, system, timeoutMs, messages, tools, session, logFiles, cfg, readSections, operationTypes, segment, dbg, dbgFail }) {
  let appliedWrites = 0;
  let toolAttempts = 0;
  let unknownHits = 0;
  let retries = 0;
  const unknownNames = new Set();
  const stats = (round) => ({ round, appliedWrites, toolAttempts, unknownHits, retries, unknownNames: [...unknownNames] });
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { finish, asm, stats: llmStats } = await streamTurn(
      ctx,
      { provider, model, system, messages, tools, sessionId: session.id, purpose: "memory-subagent" },
      timeoutMs,
    );
    dbg("stream turn", { round, ...llmStats });
    if (finish.kind === "stop") {
      if (appliedWrites > 0) {
        dbg("done", { round, mode: "written", appliedWrites, fromSeq: segment.fromSeq, toSeq: segment.toSeq });
        return { ok: true, mode: "written", stats: stats(round) };
      }
      if (toolAttempts === 0) {
        dbg("done", { round, mode: "noop", fromSeq: segment.fromSeq, toSeq: segment.toSeq });
        return { ok: true, mode: "noop", stats: stats(round) };
      }
      if (unknownHits > 0 && retries < MAX_RETRY) {
        retries++;
        const names = [...unknownNames].join("、");
        messages.push(createUserMessage({
          content: [{ type: "text", text:
            `你刚才调用了不存在的工具（${names}），且尚未向日志写入任何内容，任务未完成。\n` +
            `本轮唯一可用的写入工具是 log_write_ops（ops 支持 append / new_section / replace_section / mark_delete）；` +
            `需要读取章节时用 log_read_section。请立即重新提交写入。\n` +
            `若你重新判定本轮确实没有值得记录的内容，请输出一行纯文本说明后结束。` }],
          source: { kind: "plugin:dsh-memory-palace" },
        }));
        dbgFail("retry after unknown tool", { retries, names });
        continue;
      }
      dbgFail("no write applied", { round, toolAttempts, unknownHits, retries });
      return { ok: false, mode: "no-write", stats: stats(round) };
    }
    if (finish.kind !== "tool-calls") {
      dbgFail(`finish ${finish.kind}`, { round });
      return { ok: false, mode: `finish-${finish.kind}`, stats: stats(round) };
    }
    messages.push(asm.message({ kind: "model", provider, model }));
    const calls = asm.blocks().filter((b) => b.type === "tool-call");
    dbg("tool-calls round", { round, calls: calls.length, names: calls.map((c) => c.name) });
    for (const call of calls) {
      toolAttempts++;
      const result = await execLoopTool(call, logFiles, cfg, readSections);
      for (const op of result.results || []) if (op.ok) operationTypes.add(op.op);
      if (result.unknown) {
        unknownHits++;
        unknownNames.add(call.name);
      }
      if (result.ok && result.applied > 0) appliedWrites += result.applied;
      const body = result.ok && result.content !== undefined ? String(result.content) : JSON.stringify(result);
      messages.push(createToolResultMessage({
        callId: call.id,
        content: [{ type: "text", text: body }],
        isError: !result.ok,
      }));
      if (!result.ok) dbgFail(`tool ${call.name} rejected`, { message: result.message, opApplied: result.applied });
      else dbg("tool ok", { name: call.name, applied: result.applied, total: result.total });
    }
  }
  dbgFail("max-rounds exceeded", { rounds: MAX_ROUNDS });
  return { ok: false, mode: "max-rounds", stats: stats(MAX_ROUNDS) };
}

// 记忆子 agent 主入口。日志开关启用时按请求判定；plan 与静默拦截由调用方负责。
// 返回 { ok, mode }：mode = "noop"（无重点收尾）| "written"（有落盘）| "no-tool-support"；
// ok=false 表示整体失败（不推进断点、下一次 turn/end 自动补蒸；不降级为任何轻量写入）。
export async function runMemorySubagent({ ctx, getConfig, paths, state, session, dirs, isError, getSeq, setSeq, toSeq, logger }) {
  const cfg = getConfig();
  // 增量断点按会话取用：调用方（index.mjs）注入 getSeq/setSeq（按 sessionId 分桶）。
  // 未注入时回落全局 state.lastSummarizedSeq，保持旧行为与向后兼容。
  const readSeq = typeof getSeq === "function" ? getSeq : () => state.lastSummarizedSeq;
  const writeSeq = typeof setSeq === "function" ? setSeq : (v) => { state.lastSummarizedSeq = v; };
  // 日志：原 stderr 输出改为经统一 logger 落盘
  // （`<profileDir>/.memory-palace/logs/<sessionId>/{info,debug}.log`，见 common/logger.mjs）。
  // dbgFail=失败/跳过留痕（warn 级 → info.log）；dbg=详单（debug 级 → debug.log）。
  // 两者统一受 distillDebugLog 门控：关闭时（默认）本插件零输出（既不写终端也不写文件）。
  // 隐私红线：只打计数/字符数/错误 message 等元数据，绝不打印对话或日志正文文本。
  // logger 未注入时（如直接调本函数的单测）降级为 no-op，绝不让日志拖垮主流程。
  const logSink = typeof logger?.for === "function" ? logger.for(session?.id, "subagent") : null;
  const dbgFail = logSink ? logSink.dbgFail : () => {};
  const dbg = logSink ? logSink.dbg : () => {};
  if (!cfg.enabled || cfg.dailyLogEnabled === false || !session || !dirs.length) {
    dbgFail("disabled or no session/dirs", { enabled: !!cfg.enabled, dailyLogEnabled: cfg.dailyLogEnabled !== false, hasSession: !!session, dirs: dirs.length });
    return { ok: false, mode: cfg.dailyLogEnabled === false ? "skipped-disabled" : "disabled" };
  }
  const resolved = await resolveModel(cfg, ctx, session);
  if (!resolved) {
    dbgFail("no model", { summaryModel: cfg.summaryModel });
    return { ok: false, mode: "no-model" };
  }
  const { provider, model } = resolved;
  dbg("entry", { sessionId: session.id, fromSeq: readSeq(), provider, model });

  const segments = projectTurnSegments(session, readSeq(), Number.isFinite(toSeq) ? toSeq : eventEndSeq(session), cfg);
  if (!segments.length) {
    dbg("no events in range", { fromSeq: readSeq() });
    writeSeq(Number.isFinite(toSeq) ? toSeq : eventEndSeq(session));
    return { ok: true, mode: "noop", stats: { round: 0, appliedWrites: 0, toolAttempts: 0 } };
  }

  const log = buildLogBlock(dirs[0], cfg.subagentLogBudget || 20000);
  const logFiles = dirs.map((dir) => join(dir, `${todayISO()}.md`));
  const readSections = new Set();
  if (!log.oversized) {
    for (const section of parseSections(log.body).sections) readSections.add(section.title.replace(/\s+/g, " ").toLowerCase());
  }
  dbg("log feed", { file: log.file, oversized: log.oversized, chars: log.body.length, logFiles: logFiles.length });
  let allAppliedWrites = 0;
  let allToolAttempts = 0;
  const operationTypes = new Set();

  // 首轮 user 消息：本轮对话已在 hist 中逐条保留，末尾追加日志回喂 + 任务指令。
  const brief = isError ? "\n\n（提示：本轮对话中出现过错误信号，错误现象值得记录。）" : "";
  const kickoff = createUserMessage({
    content: [
      {
        type: "text",
        text:
          `【今日工作日志（${todayISO()}）】\n${log.body}\n\n` +
          `请按系统指令处理上面的本轮对话（对话见前文消息）：判定是否有实质内容需要写入日志，并执行。${brief}`,
      },
    ],
    source: { kind: "plugin:dsh-memory-palace" },
  });

  const tools = [
    {
      name: "log_read_section",
      description:
        "读取今日工作日志中指定章节的完整内容（含标题行与全部条目）。sections 接受数组，可一次读取多个章节（合并返回，未找到的章节会注明）——需要多个章节时务必在单次调用中全部传入，避免多轮往返。仅在回喂为目录模式（日志过大）时需要调用；全文回喂时无需调用。",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          sections: {
            type: "array",
            description: "要读取的章节标题列表（不含 `## ` 前缀），可一次传多个。",
            items: { type: "string" },
          },
        },
        required: ["sections"],
      },
    },
    {
      name: "log_write_ops",
      description:
        "批量写入今日工作日志（只能操作今日日志）。ops 数组，每个元素：\n" +
        '- {"op":"append","section":"章节名","entry":"条目文本（一行，结论先行+关键细节，【不带 - 前缀】——插件会自动补）"}：章节存在则末尾追加，不存在则自动新增章节（不要强行匹配语义不符的章节）；\n' +
        '- {"op":"new_section","section":"新章节名","entry":"首条条目（不带 - 前缀）"}：显式新建章节（已存在会拒绝，改用 append）；\n' +
        '- {"op":"replace_section","section":"活动章节名","oldText":"当前完整章节（含 ## 标题）","newText":"收束后的完整章节（含同名 ## 标题）"}：收束连续工作当前状态；须先读取该章节，oldText 与磁盘不一致会拒绝；保留仍有效的约束、结论、缺陷、待办与入口；\n' +
        '- {"op":"mark_delete","section":"章节名","oldText":"日志中该条目原文（可带或不带 - 前缀）"}：把重复/过时/被推翻的旧条目标记为删除线墓碑（非物理删除），oldText 逐行匹配，匹配失败会被拒绝；\n' +
        "一条消息可带多个 ops 一次提交；entry 为客观第三人称单行文本（不带列表符），禁止对话体与任何标签。",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          ops: {
            type: "array",
            description: "日志写操作数组（见 description）。",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                op: { type: "string", description: "append | new_section | replace_section | mark_delete" },
                section: { type: "string", description: "章节标题（不含 ## 前缀）。" },
                entry: { type: "string", description: "append/new_section 的条目文本（一行）。" },
                oldText: { type: "string", description: "mark_delete 的目标条目原文；replace_section 的完整旧章节。" },
                newText: { type: "string", description: "replace_section 的完整新章节（含同名 ## 标题）。" },
              },
              required: ["op", "section"],
            },
          },
        },
        required: ["ops"],
      },
    },
  ];

  const system = SUBAGENT_SYSTEM();
  const timeoutMs = cfg.summaryTimeoutMs || 60000;
  for (const segment of segments) {
    // 热改关闭允许当前工具循环完成，但不再启动下一分段。
    if (getConfig().dailyLogEnabled === false) {
      return { ok: false, mode: "skipped-disabled", stats: { appliedWrites: allAppliedWrites, toolAttempts: allToolAttempts } };
    }
    dbg("segment", { fromSeq: segment.fromSeq, toSeq: segment.toSeq, ...segment.compression });
    const messages = [...segment.messages, kickoff];
    try {
      const result = await runSegmentLoop({
        ctx, provider, model, system, timeoutMs, messages, tools, session, logFiles, cfg,
        readSections, operationTypes, segment, dbg, dbgFail,
      });
      allToolAttempts += result.stats?.toolAttempts || 0;
      if (!result.ok) {
        result.stats = { ...result.stats, appliedWrites: allAppliedWrites, toolAttempts: allToolAttempts };
        return result;
      }
      allAppliedWrites += result.stats?.appliedWrites || 0;
      writeSeq(segment.toSeq);
    } catch (e) {
      if (e?.name === "TimeoutError" || /timeout|abort/i.test(String(e?.message))) {
        dbgFail("timeout", { timeoutMs });
        return { ok: false, mode: "timeout", stats: { appliedWrites: allAppliedWrites, toolAttempts: allToolAttempts } };
      }
      dbgFail("error", { message: e?.message || String(e) });
      return { ok: false, mode: "error", message: e?.message || String(e), stats: { appliedWrites: allAppliedWrites, toolAttempts: allToolAttempts } };
    }
  }
  return {
    ok: true,
    mode: allAppliedWrites > 0 ? "written" : "noop",
    operation: allAppliedWrites > 0 ? (operationTypes.has("replace_section") ? "replace_section" : "append") : "noop",
    stats: { appliedWrites: allAppliedWrites, toolAttempts: allToolAttempts, segments: segments.length },
  };
}
