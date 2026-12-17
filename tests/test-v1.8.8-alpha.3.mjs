// v1.8.8-alpha.3：系统提示词中的记忆路径跟随配置（issue #11）。
// 覆盖：未配置回落默认、自定义 userMemoryPath / workspaceMemoryDir、桥接分支、
// 工具描述不写死默认路径。
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { apply } from "../lib/index.js";
import { memoryDisplayPaths } from "../lib/common/paths.mjs";

let passed = 0;
function ok(label) {
  passed++;
  console.log(`  PASS | ${label}`);
}

console.log("\n[memoryDisplayPaths]");
{
  const dflt = memoryDisplayPaths({});
  assert.equal(dflt.userMem, "~/.deepseek-harness/MEMORY.md");
  assert.equal(dflt.wsDaily, ".deepseek-harness/memory");
  assert.equal(dflt.wsMem, ".deepseek-harness/MEMORY.md");
  ok("未配置 → 回落默认路径");

  const custom = memoryDisplayPaths({
    userMemoryPath: "~/.agent/MEMORY.md",
    workspaceMemoryDir: ".agent/memory",
  });
  assert.equal(custom.userMem, "~/.agent/MEMORY.md");
  assert.equal(custom.wsDaily, ".agent/memory");
  assert.equal(custom.wsMem, ".agent/MEMORY.md");
  ok("自定义配置 → 由配置派生");

  const win = memoryDisplayPaths({
    userMemoryPath: "\\.agent\\MEMORY.md",
    workspaceMemoryDir: ".agent\\memory\\",
  });
  assert.equal(win.wsDaily, ".agent/memory");
  assert.equal(win.wsMem, ".agent/MEMORY.md");
  assert.equal(win.userMem, "/.agent/MEMORY.md");
  ok("反斜杠与尾斜杠归一");

  const shallow = memoryDisplayPaths({ workspaceMemoryDir: "memory" });
  assert.equal(shallow.wsMem, "MEMORY.md");
  ok("单级目录 → 同级 MEMORY.md");
}

function makeHarness(cfgOver = {}) {
  const listeners = new Map();
  const captured = { section: null, tools: [] };
  const ctx = {
    on(ev, h) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(h);
      return () => {};
    },
    inject(_deps, cb) {
      try {
        cb({ settings: { describe: () => [], replace: async () => {}, installSection: () => {} } });
      } catch {}
      return () => {};
    },
    effect() {
      return () => {};
    },
    get() {
      return undefined;
    },
    systemPrompt: {
      section(cfg) {
        captured.section = cfg;
        return () => {};
      },
    },
    tools: {
      register(d) {
        captured.tools.push(d);
        return () => {};
      },
      restrict() {
        return () => {};
      },
    },
    llm: {
      listProviders: () => [],
      listModels: async () => [],
      stream: async function* () {
        yield { type: "block-start", index: 0, blockType: "text" };
        yield { type: "block-end", index: 0, block: { type: "text", text: "无新增结论" } };
        yield { type: "finish", reason: { kind: "stop" } };
      },
    },
    webServer: { register: () => {} },
    webStartup: {},
  };
  const cfg = {
    enabled: true,
    bridgeBuddyMemory: false,
    buddyWorkspaceMemoryDirs: [".workbuddy/memory", ".codebuddy/memory"],
    workspaceBudgetChars: 6000,
    userBudgetChars: 8000,
    silentPresets: [],
    ...cfgOver,
  };
  apply(ctx, cfg);
  // 通过 agent-preset/selected 事件更新 activeCwd（该事件在更新 activeCwd 后提前返回，无副作用）。
  const setActiveCwd = (cwd) => {
    const session = { id: "s-path", header: { cwd } };
    const event = { type: "agent-preset/selected", data: { agentPreset: "standard" } };
    for (const h of listeners.get("session/event") || []) h(session, event);
    return session;
  };
  return { ctx, captured, setActiveCwd };
}

console.log("\n[默认配置 → 提示词保留默认路径]");
{
  const { captured } = makeHarness();
  const text = captured.section.text();
  assert.ok(text.includes("~/.deepseek-harness/MEMORY.md"), "用户级默认路径保留");
  assert.ok(text.includes("项目级 .deepseek-harness/MEMORY.md"), "项目级默认路径保留");
  assert.ok(text.includes("路径：.deepseek-harness/memory/YYYY-MM-DD.md"), "日志默认路径保留");
  assert.ok(text.includes("如 ~/.deepseek-harness/MEMORY.md"), "边界举例保留默认路径");
  ok("未配置时输出与旧版默认一致");
}

console.log("\n[自定义配置 → 提示词跟随配置]");
{
  const { captured } = makeHarness({
    userMemoryPath: "~/.agent/MEMORY.md",
    workspaceMemoryDir: ".agent/memory",
  });
  const text = captured.section.text();
  assert.ok(text.includes("~/.agent/MEMORY.md"), "用户级跟随配置");
  assert.ok(text.includes("项目级 .agent/MEMORY.md"), "项目级跟随配置");
  assert.ok(text.includes("路径：.agent/memory/YYYY-MM-DD.md"), "日志路径跟随配置");
  assert.ok(text.includes("如 ~/.agent/MEMORY.md"), "边界举例跟随配置");
  assert.ok(!text.includes(".deepseek-harness"), "提示词中不再残留默认路径");
  ok("自定义配置 → 提示词三处路径与边界举例同步");
}

console.log("\n[桥接分支 → 仅替换与配置相关的路径]");
{
  const ws = mkdtempSync(join(tmpdir(), "mp-path-bridge-"));
  mkdirSync(join(ws, ".workbuddy", "memory"), { recursive: true });
  const { captured, setActiveCwd } = makeHarness({
    bridgeBuddyMemory: true,
    userMemoryPath: "~/.agent/MEMORY.md",
    workspaceMemoryDir: ".agent/memory",
  });
  const session = setActiveCwd(ws);
  const text = captured.section.text({ agent: { session } });
  assert.ok(text.includes("WorkBuddy/CodeBuddy"), "桥接分支生效");
  assert.ok(text.includes("~/.agent/MEMORY.md"), "桥接分支用户级路径跟随配置");
  assert.ok(text.includes("不再单独创建 .agent/memory/"), "桥接说明中的目录跟随配置");
  assert.ok(!text.includes(".deepseek-harness"), "桥接分支不残留默认路径");
  ok("桥接分支用户级与说明文案跟随配置，日志路径保持相对形态");
}

console.log("\n[工具描述 → 不再写死默认路径]");
{
  const { captured } = makeHarness();
  const byName = (n) => captured.tools.find((d) => d.name === n);
  assert.ok(!byName("memory_note").description.includes(".deepseek-harness"), "memory_note 描述不写死路径");
  assert.ok(!byName("memory_delete").description.includes("deepseek-harness"), "memory_delete 描述不写死路径");
  ok("工具描述去除写死的默认路径");
}

console.log(`\n${passed} 项断言全部通过`);
