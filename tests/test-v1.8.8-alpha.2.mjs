// v1.8.8-alpha.2：全新工作区首次写入的 ENOENT 回归（issue #10）。
// 覆盖范围：项目级 / 用户级两个 scope 的全部 MEMORY.md 写入入口，都必须自行创建父目录，
// 不得依赖「记忆子代理先写过一次当日日志」这种自愈。测试全程不预建 .deepseek-harness 目录。
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, existsSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { createPaths, ensureParent } from "../lib/common/paths.mjs";
import { registerHybridTools } from "../lib/hybrid/tools.mjs";
import { registerTools } from "../lib/tools.mjs";

let passed = 0;
function ok(label) { passed++; console.log(`  PASS | ${label}`); }

const DSH_DIR = ".deepseek-harness";

function makeCtx() {
  const defs = [];
  return {
    defs,
    ctx: { tools: { register: (d) => defs.push(d) }, on: () => {} },
  };
}

console.log("\n[ensureParent]");
{
  // 直接验证辅助函数：文件父目录不存在时创建，已存在时幂等。
  const root = mkdtempSync(join(tmpdir(), "mp-ensure-"));
  const nested = join(root, "a", "b", "c", "MEMORY.md");
  assert.equal(existsSync(join(root, "a")), false, "前置条件：父目录不存在");
  await ensureParent(nested);
  assert.equal(existsSync(join(root, "a", "b", "c")), true, "ensureParent 应递归创建父目录");
  await ensureParent(nested);
  assert.equal(existsSync(join(root, "a", "b", "c")), true, "ensureParent 应幂等");
  ok("ensureParent 递归创建父目录且幂等");

  // paths 工厂必须暴露它（所有写入工具的共用入口）。
  const cfg = () => ({ enabled: true, bridgeBuddyMemory: false, workspaceMemoryDir: `${DSH_DIR}/memory` });
  const paths = createPaths(cfg, () => root);
  assert.equal(typeof paths.ensureParent, "function", "paths 工厂应暴露 ensureParent");
  ok("paths 工厂暴露 ensureParent");
}

console.log("\n[全新工作区：项目级写入]");
{
  // 不复用 makeCtx 的 ctx 对象：registerTools 需要 on 方法，两个注册器共用同一份 defs。
  const ws = mkdtempSync(join(tmpdir(), "mp-fresh-project-"));
  assert.equal(existsSync(join(ws, DSH_DIR)), false, "前置条件：新工作区没有 .deepseek-harness");

  const cfg = () => ({
    enabled: true,
    bridgeBuddyMemory: false,
    workspaceMemoryDir: `${DSH_DIR}/memory`,
    workspaceBudgetChars: 6000,
    userBudgetChars: 8000,
    userMemoryPath: join(ws, "user-home", "MEMORY.md"),
  });
  const paths = createPaths(cfg, () => ws);
  const { ctx, defs } = makeCtx();
  registerHybridTools({ ctx, getConfig: cfg, paths, state: {} });
  registerTools({ ctx, getConfig: cfg, paths, state: {} });

  const byName = (n) => defs.find((d) => d.name === n);
  const exec = { agent: { session: { id: "s-fresh", header: { cwd: ws } } } };
  const memFile = join(ws, DSH_DIR, "MEMORY.md");

  const w = await byName("memory_write").execute({ scope: "project", section: "环境必知", entry: "首条记忆" }, exec);
  assert.equal(w.ok, true, `memory_write(project) 在全新工作区应成功：${w.message}`);
  assert.ok(!/ENOENT/.test(w.message), "不得返回 ENOENT");
  assert.equal(existsSync(memFile), true, "MEMORY.md 应已落盘");
  assert.ok(readFileSync(memFile, "utf8").includes("- 首条记忆"), "条目应写入");
  ok("memory_write(project)：全新工作区自动建目录");

  // memory_update_section 在同一目录上做整章节替换
  const current = readFileSync(memFile, "utf8").trim();
  const sectionText = current.slice(current.indexOf("## 环境必知"));
  const u = await byName("memory_update_section").execute({
    scope: "project",
    section: "环境必知",
    oldText: sectionText,
    newText: "## 环境必知\n- 替换后的条目",
  }, exec);
  assert.equal(u.ok, true, `memory_update_section(project) 应成功：${u.message}`);
  assert.ok(!/ENOENT/.test(u.message), "memory_update_section 不得返回 ENOENT");
  assert.ok(readFileSync(memFile, "utf8").includes("- 替换后的条目"), "替换内容应落盘");
  ok("memory_update_section(project)：同目录章节替换成功");

  // memory_update_section 的首次创建路径：空目录下文件不存在，replaceSectionText 会以
  // section-miss 拒绝（不会走到 writeFile），故此处只断言优雅拒绝而非崩溃；
  // 其 writeFile 前的 ensureParent 是为「父目录被外部移走」这类极端情况兜底。
  const ws2 = mkdtempSync(join(tmpdir(), "mp-fresh-update-"));
  assert.equal(existsSync(join(ws2, DSH_DIR)), false, "前置条件：第二个工作区也是空的");
  const cfg2 = () => ({ ...cfg(), bridgeBuddyMemory: false });
  const paths2 = createPaths(cfg2, () => ws2);
  const defs2 = [];
  registerHybridTools({ ctx: { tools: { register: (d) => defs2.push(d) } }, getConfig: cfg2, paths: paths2, state: {} });
  const u2 = await defs2.find((d) => d.name === "memory_update_section").execute({
    scope: "project",
    section: "全新章节",
    oldText: "## 全新章节\n- 不存在",
    newText: "## 全新章节\n- 首条",
  }, { agent: { session: { id: "s-fresh-2", header: { cwd: ws2 } } } });
  assert.equal(u2.ok, false, "空目录下应拒绝（无该章节）");
  assert.ok(/更新被拒绝/.test(u2.message), `应走 stale 防护拒绝路径：${u2.message}`);
  assert.ok(!/ENOENT/.test(u2.message ?? ""), `不得因目录缺失崩溃：${u2.message}`);
  ok("memory_update_section：空目录下走 section-miss 拒绝，不产生 ENOENT");

  // 父目录在文件已被读取之后被移走 → ensureParent 兜底（模拟外部清理，文件内容仍在内存中）
  const ws4 = mkdtempSync(join(tmpdir(), "mp-gone-parent-"));
  const goneDir = join(ws4, DSH_DIR);
  mkdirSync(goneDir, { recursive: true });
  const goneFile = join(goneDir, "MEMORY.md");
  const seed = "## 环境必知\n- 旧条目\n";
  writeFileSync(goneFile, seed, "utf8");
  const cfg4 = () => ({ ...cfg(), userMemoryPath: join(ws4, "u", "MEMORY.md") });
  const paths4 = createPaths(cfg4, () => ws4);
  const defs4 = [];
  registerHybridTools({ ctx: { tools: { register: (d) => defs4.push(d) } }, getConfig: cfg4, paths: paths4, state: {} });
  rmSync(goneDir, { recursive: true, force: true });
  const u4 = await defs4.find((d) => d.name === "memory_update_section").execute({
    scope: "project",
    section: "环境必知",
    oldText: "## 环境必知\n- 旧条目",
    newText: "## 环境必知\n- 新条目",
  }, { agent: { session: { id: "s-gone", header: { cwd: ws4 } } } });
  assert.ok(!/ENOENT/.test(u4.message ?? ""), `父目录被移走时应由 ensureParent 兜底：${u4.message}`);
  ok("memory_update_section：父目录被外部移走时由 ensureParent 兜底");

  // memory_note（另一条项目级写入路径）同样要在全新工作区可用
  const ws3 = mkdtempSync(join(tmpdir(), "mp-fresh-note-"));
  assert.equal(existsSync(join(ws3, DSH_DIR)), false, "前置条件：第三个工作区是空的");
  const paths3 = createPaths(cfg, () => ws3);
  const defs3 = [];
  registerTools({ ctx: { tools: { register: (d) => defs3.push(d) }, on: () => {} }, getConfig: cfg, paths: paths3, state: {} });
  const n = await defs3.find((d) => d.name === "memory_note").execute(
    { content: "首条项目约定" },
    { agent: { session: { id: "s-fresh-3", header: { cwd: ws3 } } } },
  );
  assert.equal(n.ok, true, `memory_note 在全新工作区应成功：${n.message}`);
  assert.equal(existsSync(join(ws3, DSH_DIR, "MEMORY.md")), true, "memory_note 应建目录并落盘");
  ok("memory_note：全新工作区自动建目录");
}

console.log("\n[全新用户级目录：用户级写入]");
{
  const ws = mkdtempSync(join(tmpdir(), "mp-fresh-user-"));
  const userFile = join(ws, "home", "nested", "MEMORY.md");
  assert.equal(existsSync(join(ws, "home")), false, "前置条件：用户级目录不存在");
  const cfg = () => ({
    enabled: true,
    bridgeBuddyMemory: false,
    workspaceMemoryDir: `${DSH_DIR}/memory`,
    workspaceBudgetChars: 6000,
    userBudgetChars: 8000,
    userMemoryPath: userFile,
  });
  const paths = createPaths(cfg, () => ws);
  const { ctx, defs } = makeCtx();
  registerHybridTools({ ctx, getConfig: cfg, paths, state: {} });
  registerTools({ ctx, getConfig: cfg, paths, state: {} });
  const exec = { agent: { session: { id: "s-user", header: { cwd: ws } } } };

  const w = await defs.find((d) => d.name === "memory_write").execute({ scope: "user", section: "用户偏好", entry: "偏好一" }, exec);
  assert.equal(w.ok, true, `memory_write(user) 应成功：${w.message}`);
  assert.ok(!/ENOENT/.test(w.message), "用户级写入不得返回 ENOENT");
  assert.equal(existsSync(userFile), true, "用户级 MEMORY.md 应已落盘");
  ok("memory_write(user)：多级不存在的父目录自动创建");

  const n = await defs.find((d) => d.name === "memory_note_user").execute({ content: "偏好二" }, exec);
  assert.equal(n.ok, true, `memory_note_user 应成功：${n.message}`);
  ok("memory_note_user：用户级写入可用");
}

console.log(`\n${passed} 项断言全部通过`);
