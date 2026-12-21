// v1.9.0-alpha.1：rules 规则系统（frontmatter 解析 / 扫描缓存 / 路径派生 / 预算 / 注入块 / 迁移）。
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { tmpdir, homedir } from "node:os";
import {
  parseRuleFile, ruleSummary, isValidRuleName, rulesDirs, createRules,
  RULE_FILE_MAX_BYTES, RULES_BUDGET_DEFAULT, TRUNCATION_MARKER,
} from "../lib/common/rules.mjs";

let passed = 0;
function ok(label) { passed++; console.log(`  PASS | ${label}`); }

console.log("\n[frontmatter 解析]");
{
  const r = parseRuleFile('---\ntrigger: model_decision\ndescription: "数据库迁移约束"\n---\n\n# 迁移规则\n正文');
  assert.equal(r.trigger, "model_decision");
  assert.equal(r.description, "数据库迁移约束");
  assert.equal(r.body, "# 迁移规则\n正文");
  assert.equal(r.warnings.length, 0);
  ok("合法两键解析，正文剥离围栏");

  const bare = parseRuleFile("# 裸 Markdown\n必须用中文回答");
  assert.equal(bare.trigger, "always_on");
  assert.equal(bare.body, "# 裸 Markdown\n必须用中文回答");
  ok("缺 frontmatter fail-open 为 always_on，正文原样");

  const unclosed = parseRuleFile("---\ntrigger: always_on\n# 没有闭合围栏");
  assert.equal(unclosed.trigger, "always_on");
  assert.ok(unclosed.body.includes("trigger: always_on"));
  ok("围栏不闭合整份视为正文，不丢弃");

  const camel = parseRuleFile("---\ntrigger: alwaysOn\n---\n正文");
  assert.equal(camel.trigger, "always_on");
  assert.ok(camel.warnings.some((w) => w.includes("无法识别")));
  ok("非法 trigger（camelCase）降级 always_on + 警告，不静默丢弃");

  const unsupported = parseRuleFile("---\ntrigger: glob\nglobs: \"*.ts\"\n---\n正文");
  assert.equal(unsupported.trigger, "always_on");
  assert.ok(unsupported.warnings.some((w) => w.includes("未实现")));
  ok("glob/manual 本版本未实现 → 降级 + 警告");

  const noDesc = parseRuleFile("---\ntrigger: model_decision\n---\n正文");
  assert.equal(noDesc.trigger, "always_on");
  assert.ok(noDesc.warnings.some((w) => w.includes("description")));
  ok("model_decision 缺 description 降级 always_on + 警告");

  const bom = parseRuleFile("\ufeff---\r\ntrigger: always_on\r\ndescription: '带引号'\r\n---\r\n正文\r\n第二行");
  assert.equal(bom.trigger, "always_on");
  assert.equal(bom.description, "带引号");
  assert.equal(bom.body, "正文\n第二行");
  ok("BOM 剥离、CRLF 归一、单引号值");

  assert.equal(ruleSummary({ description: "描述", body: "# 标题" }), "描述");
  assert.equal(ruleSummary({ description: "", body: "## 章节标题\n内容" }), "章节标题");
  assert.equal(ruleSummary({ description: "", body: "首行内容" }), "首行内容");
  ok("指针摘要：description → 首标题 → 首行");
}

console.log("\n[文件名与路径派生]");
{
  assert.equal(isValidRuleName("coding.md"), true);
  assert.equal(isValidRuleName("a-b_1.md"), true);
  for (const bad of ["../x.md", "a/b.md", "a\\b.md", "..md", "x.txt", "", ".md", "a:b.md"]) {
    assert.equal(isValidRuleName(bad), false, `应拒绝 ${bad}`);
  }
  ok("name 校验：扁平 .md，拒绝穿越/分隔符/非 md");

  const d1 = rulesDirs({}, null);
  assert.equal(d1.userDir, join(homedir(), ".deepseek-harness", "rules"));
  assert.equal(d1.projectDir, null);
  const d2 = rulesDirs({ userMemoryPath: "~/foo/MEMORY.md", workspaceMemoryDir: ".deepseek-harness/memory" }, "D:/proj");
  assert.equal(d2.userDir, join(homedir(), "foo", "rules"));
  assert.equal(d2.projectDir, join("D:/proj", ".deepseek-harness", "rules"));
  const d3 = rulesDirs({ workspaceMemoryDir: "custom/logs" }, "D:/proj");
  assert.equal(d3.projectDir, join("D:/proj", "custom", "rules"));
  ok("派生跟随 userMemoryPath / workspaceMemoryDir，cwd 缺失项目级为 null");
}

// 临时目录工厂：用户级 + 项目级两个 rules 目录。
function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), "mp-rules-"));
  const userMem = join(root, "user", "MEMORY.md");
  const wsRoot = join(root, "proj");
  mkdirSync(join(root, "user"), { recursive: true });
  mkdirSync(join(wsRoot, ".deepseek-harness", "rules"), { recursive: true });
  mkdirSync(join(root, "user", "rules"), { recursive: true });
  const cfg = { userMemoryPath: userMem, workspaceMemoryDir: ".deepseek-harness/memory" };
  return { root, cfg, userRules: join(root, "user", "rules"), projRules: join(wsRoot, ".deepseek-harness", "rules"), cwd: wsRoot };
}

console.log("\n[扫描与缓存]");
{
  const f = makeFixture();
  writeFileSync(join(f.userRules, "b.md"), "用户规则 B");
  writeFileSync(join(f.userRules, "a.md"), "用户规则 A");
  writeFileSync(join(f.projRules, "p.md"), "---\ntrigger: model_decision\ndescription: 项目按需规则\n---\n项目正文");
  mkdirSync(join(f.projRules, "nested"));
  writeFileSync(join(f.projRules, "nested", "deep.md"), "不应被扫到");
  writeFileSync(join(f.projRules, "ignore.txt"), "非 md");
  const warnings = [];
  const rules = createRules({ getConfig: () => f.cfg, onWarning: (m) => warnings.push(m) });
  const list = rules.scan(f.cwd);
  assert.deepEqual(list.map((r) => `${r.scope}:${r.name}`), ["user:a.md", "user:b.md", "project:p.md"]);
  ok("扁平一层扫描、子目录与非 md 忽略、用户级前项目级后字典序");

  const again = rules.scan(f.cwd);
  assert.equal(again, list); // 同一引用 = 缓存命中
  ok("mtime 签名未变时缓存命中（返回同一数组引用）");

  writeFileSync(join(f.userRules, "a.md"), "用户规则 A 改");
  const future = new Date(Date.now() + 2000);
  utimesSync(join(f.userRules, "a.md"), future, future);
  const refreshed = rules.scan(f.cwd);
  assert.notEqual(refreshed, list);
  assert.equal(refreshed.find((r) => r.name === "a.md").body, "用户规则 A 改");
  ok("文件变更后缓存失效重读");

  const noProject = rules.scan(null);
  assert.ok(noProject.every((r) => r.scope === "user"));
  ok("cwd 缺失只扫用户级");

  const empty = createRules({ getConfig: () => ({ userMemoryPath: join(f.root, "nonexistent", "MEMORY.md") }) });
  assert.deepEqual(empty.scan(null), []);
  ok("目录不存在视为空集，不抛错");
}

console.log("\n[预算与截断]");
{
  const f = makeFixture();
  writeFileSync(join(f.userRules, "big.md"), "x".repeat(RULE_FILE_MAX_BYTES + 5000));
  const rules = createRules({ getConfig: () => f.cfg });
  const big = rules.scan(null).find((r) => r.name === "big.md");
  assert.equal(big.truncated, true);
  assert.ok(big.body.includes(TRUNCATION_MARKER));
  assert.ok(Buffer.byteLength(big.body.replace(`\n${TRUNCATION_MARKER}`, ""), "utf8") <= RULE_FILE_MAX_BYTES);
  ok("单文件 12KB 截断 + 显式标记");

  // 聚合预算：三份 always_on，预算只够两份 → 最大的降级为指针行。
  const f2 = makeFixture();
  writeFileSync(join(f2.userRules, "small.md"), "---\ndescription: 小规则描述\n---\n" + "s".repeat(100));
  writeFileSync(join(f2.userRules, "mid.md"), "m".repeat(300));
  writeFileSync(join(f2.userRules, "large.md"), "L".repeat(2000));
  const r2 = createRules({ getConfig: () => f2.cfg });
  const block = r2.renderBlock(null, 1200);
  assert.ok(block.includes("- large.md:"), "最大文件应降级为指针");
  assert.ok(!block.includes("L".repeat(2000)));
  assert.ok(block.includes("s".repeat(100)));
  assert.ok(block.includes("降级"));
  ok("聚合超限从最大降级指针行，小规则保留全文");

  const full = r2.renderBlock(null, RULES_BUDGET_DEFAULT);
  assert.ok(full.includes("L".repeat(2000)));
  assert.ok(!full.includes("降级"));
  ok("预算充足时全文注入");

  const zero = r2.renderBlock(null, 0);
  assert.equal(zero, full);
  ok("预算 ≤0 回退默认值");
}

console.log("\n[注入块渲染]");
{
  const f = makeFixture();
  writeFileSync(join(f.userRules, "always.md"), "始终用中文回答");
  writeFileSync(join(f.projRules, "ondemand.md"), "---\ntrigger: model_decision\ndescription: 数据库迁移时适用\n---\n迁移细则全文");
  const rules = createRules({ getConfig: () => f.cfg });
  const block = rules.renderBlock(f.cwd);
  assert.ok(block.includes("### always.md"));
  assert.ok(block.includes("始终用中文回答"));
  assert.ok(block.includes("ondemand.md: 数据库迁移时适用"));
  assert.ok(block.includes("memory_read(scope:'rules'"));
  assert.ok(!block.includes("迁移细则全文"));
  ok("always_on 全文 + model_decision 索引（含按需读取指引），索引规则不注全文");

  const stable1 = rules.renderBlock(f.cwd);
  const stable2 = rules.renderBlock(f.cwd);
  assert.equal(stable1, stable2);
  ok("同状态渲染逐字节稳定（前缀缓存友好）");

  const emptyRules = createRules({ getConfig: () => ({ userMemoryPath: join(f.root, "no", "MEMORY.md") }) });
  assert.equal(emptyRules.renderBlock(null), "");
  ok("无规则返回空串");
}

console.log("\n[读写 API 面]");
{
  const f = makeFixture();
  const rules = createRules({ getConfig: () => f.cfg });
  await rules.save("user", null, "new.md", "---\ntrigger: always_on\n---\n新规则");
  assert.ok(existsSync(join(f.userRules, "new.md")));
  const got = await rules.read("user", null, "new.md");
  assert.ok(got.text.includes("新规则"));
  const meta = rules.list("user", null);
  assert.ok(meta.rules.some((r) => r.name === "new.md"));
  ok("save 原子写 + read + list 元数据");

  await rules.save("project", f.cwd, "proj.md", "项目规则");
  assert.ok(existsSync(join(f.projRules, "proj.md")));
  ok("project scope 显式 cwd 落盘");

  await assert.rejects(() => rules.save("user", null, "../evil.md", "x"), /非法/);
  await assert.rejects(() => rules.save("project", null, "x.md", "x"), /cwd/);
  ok("路径穿越拒绝、project 缺 cwd 拒绝");

  await rules.remove("user", null, "new.md");
  assert.equal(existsSync(join(f.userRules, "new.md")), false);
  ok("delete 生效");

  const picked = rules.readAll(f.cwd, "proj.md");
  assert.equal(picked.length, 1);
  assert.equal(picked[0].body, "项目规则");
  ok("readAll name 单取");
}

console.log(`\nv1.9.0 rules 核心：${passed} 项通过`);