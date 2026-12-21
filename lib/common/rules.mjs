// rules 规则系统核心：frontmatter 解析、目录扫描、路径派生、预算裁切、注入块渲染。
// 缺 frontmatter fail-open 视为 always_on；非法 trigger 降级 + 警告，不静默丢弃。
//
// 真源 = 人类可读 Markdown 文件：用户级与项目级各一个扁平 rules/ 目录，
// 路径完全跟随记忆配置派生（不新增路径配置、不桥接 buddy 目录）。
// 读取同步（systemPrompt.section.text() 要求同步），按目录签名缓存避免每步读盘。
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { mkdir, writeFile, rename, unlink } from "node:fs/promises";
import { join, dirname } from "node:path";
import { expandHome, toHomeShort } from "./text.mjs";

/** 旧自定义指令的 profile 私有目录与文件名（迁移用；功能本体已移除）。 */
export const LEGACY_COMMANDS_DIR = ".memory-palace";
export const LEGACY_COMMANDS_FILE = "user-commands.md";

/** 单文件字节上限（12KB；超出截断并附显式标记）。 */
export const RULE_FILE_MAX_BYTES = 12000;
/** always_on 聚合预算默认值（字符，20000 token 的保守近似）。 */
export const RULES_BUDGET_DEFAULT = 48000;
/** 截断标记（注入与读取共用，显式可见不静默）。 */
export const TRUNCATION_MARKER = "…（规则文件超过 12000 字节上限，已截断；请拆分文件）";

/** 去掉 BOM；CRLF 归一为 LF（解析与字节计量口径一致）。 */
function normalizeText(text) {
  const t = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return t.replace(/\r\n/g, "\n");
}

/**
 * 极简 frontmatter 解析：只识别文件头 `---` 围栏内的 trigger / description 两个字符串键。
 * 缺围栏 / 不闭合 / 无合法键 → fail-open（trigger=always_on，正文原样）。
 * @param {string} raw 原始文件内容
 * @returns {{ trigger: string, description: string, body: string, warnings: string[] }}
 */
export function parseRuleFile(raw) {
  const text = normalizeText(String(raw ?? ""));
  const warnings = [];
  const lines = text.split("\n");
  let trigger = "always_on";
  let description = "";
  let body = text;

  if (lines[0]?.trim() === "---") {
    const close = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
    if (close > 0) {
      const fm = {};
      let malformed = false;
      for (const line of lines.slice(1, close)) {
        if (!line.trim()) continue;
        const m = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.*)$/.exec(line);
        if (!m) { malformed = true; continue; }
        let v = m[2].trim();
        if ((v.startsWith('"') && v.endsWith('"') && v.length >= 2) ||
            (v.startsWith("'") && v.endsWith("'") && v.length >= 2)) {
          v = v.slice(1, -1);
        }
        fm[m[1]] = v;
      }
      body = lines.slice(close + 1).join("\n").replace(/^\n+/, "");
      if (malformed) warnings.push("frontmatter 含无法解析的行，已忽略");
      if (typeof fm.trigger === "string" && fm.trigger) {
        if (fm.trigger === "always_on" || fm.trigger === "model_decision") {
          trigger = fm.trigger;
        } else if (fm.trigger === "glob" || fm.trigger === "manual") {
          warnings.push(`trigger=${fm.trigger} 本版本未实现，已按 always_on 注入`);
        } else {
          warnings.push(`无法识别的 trigger「${fm.trigger}」，已按 always_on 注入`);
        }
      }
      if (typeof fm.description === "string") description = fm.description.trim();
    }
    // 围栏不闭合：整份视为正文（fail-open），不静默丢弃。
  }

  if (trigger === "model_decision" && !description) {
    warnings.push("model_decision 缺少 description，已按 always_on 注入");
    trigger = "always_on";
  }
  return { trigger, description, body, warnings };
}

/** 指针行摘要：description 优先，缺省取正文首个标题，再缺省取首个非空行。 */
export function ruleSummary(rule) {
  if (rule.description) return rule.description;
  const heading = rule.body.split("\n").find((l) => /^#{1,6}\s+\S/.test(l));
  if (heading) return heading.replace(/^#{1,6}\s+/, "").trim();
  const first = rule.body.split("\n").find((l) => l.trim());
  return first ? first.trim().slice(0, 120) : "（无描述）";
}

/** 文件名合法性：扁平 .md 文件名，拒绝路径穿越。 */
export function isValidRuleName(name) {
  return typeof name === "string" &&
    /^[^/\\:*?"<>|]+\.md$/i.test(name) &&
    !name.includes("..") &&
    name !== ".md";
}

/**
 * 路径派生（不新增路径配置，完全跟随记忆配置）：
 * - 用户级 = dirname(expandHome(userMemoryPath))/rules
 * - 项目级 = join(cwd, dirname(workspaceMemoryDir), "rules")
 * @param {object} cfg 已解包的生效配置
 * @param {string|null} cwd 会话工作目录（项目级必需；缺失返回 null）
 */
export function rulesDirs(cfg, cwd) {
  const userMem = String(cfg?.userMemoryPath || "").trim() || "~/.deepseek-harness/MEMORY.md";
  const userDir = join(dirname(expandHome(userMem)), "rules");
  let projectDir = null;
  if (cwd) {
    const wsDir = String(cfg?.workspaceMemoryDir || "").trim() || ".deepseek-harness/memory";
    projectDir = join(cwd, dirname(wsDir.replace(/\\/g, "/")), "rules");
  }
  return { userDir, projectDir };
}

/** 展示用 ~ 简写（正斜杠）。 */
export function rulesDisplayDirs(cfg, cwd) {
  const { userDir, projectDir } = rulesDirs(cfg, cwd);
  const short = (p) => (p ? toHomeShort(p).replace(/\\/g, "/") : null);
  return { userDir: short(userDir), projectDir: short(projectDir) };
}

/** 按字节截断（UTF-8），回退到完整字符边界，附显式标记。 */
function clipBytes(text, maxBytes) {
  const buf = Buffer.from(text, "utf8");
  if (buf.length <= maxBytes) return { text, truncated: false };
  let end = maxBytes;
  // 0x80-0xBF 是 UTF-8 续字节，回退到字符起点避免切出半个字符。
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--;
  return { text: buf.subarray(0, end).toString("utf8"), truncated: true };
}

/**
 * 扫描一个 rules 目录（扁平一层，只认直接子级 .md）。
 * 单文件不可读跳过 + 警告；目录不存在视为空集。任何异常不外抛。
 * @returns {{ rules: object[], signature: string }}
 */
function scanDir(dir, scope) {
  const rules = [];
  let signature = `${scope}:${dir}:absent`;
  if (!dir || !existsSync(dir)) return { rules, signature };
  let names;
  try {
    names = readdirSync(dir).filter((n) => /\.md$/i.test(n)).sort();
  } catch {
    return { rules, signature };
  }
  const sigParts = [];
  for (const name of names) {
    const file = join(dir, name);
    let info;
    try {
      info = statSync(file);
      if (!info.isFile()) continue;
    } catch { continue; }
    sigParts.push(`${name}:${info.mtimeMs}:${info.size}`);
    let raw;
    try {
      raw = readFileSync(file, "utf8");
    } catch {
      rules.push({ name, scope, file, trigger: "always_on", description: "", body: "", warnings: ["文件不可读，已跳过"], size: info.size, truncated: false });
      continue;
    }
    const parsed = parseRuleFile(raw);
    const clipped = clipBytes(parsed.body, RULE_FILE_MAX_BYTES);
    const body = clipped.truncated ? `${clipped.text}\n${TRUNCATION_MARKER}` : clipped.text;
    rules.push({
      name, scope, file,
      trigger: parsed.trigger,
      description: parsed.description,
      body,
      warnings: parsed.warnings,
      size: info.size,
      truncated: clipped.truncated,
    });
  }
  signature = `${scope}:${dir}:` + sigParts.join("|");
  return { rules, signature };
}

/**
 * rules 工厂：扫描缓存 + 注入块渲染 + 文件读写（设置页 / 迁移用）。
 * @param {{ getConfig: () => object, onWarning?: (msg: string) => void }} deps
 */
export function createRules({ getConfig, onWarning }) {
  // 缓存键 = 配置派生目录 + 各文件 mtime/size 签名；未变不重读。
  let cache = { signature: null, rules: [] };
  const warned = new Set();

  function warn(rule, msg) {
    const key = `${rule.file}:${msg}`;
    if (warned.has(key)) return;
    warned.add(key);
    try { onWarning?.(`rules: ${rule.name}: ${msg}`); } catch { /* 诊断失败不影响注入 */ }
  }

  /** 扫描用户级 + 项目级（确定性排序：用户级前、项目级后，级内文件名字典序）。 */
  function scan(cwd) {
    const cfg = getConfig() ?? {};
    const { userDir, projectDir } = rulesDirs(cfg, cwd ?? null);
    const u = scanDir(userDir, "user");
    const p = scanDir(projectDir, "project");
    const signature = `${u.signature}\n${p.signature}`;
    if (cache.signature === signature) return cache.rules;
    const rules = [...u.rules, ...p.rules];
    for (const r of rules) for (const w of r.warnings) warn(r, w);
    cache = { signature, rules };
    return rules;
  }

  /** 全部规则全文（memory_read scope='rules' 用；name 可选单取）。 */
  function readAll(cwd, name) {
    const rules = scan(cwd);
    const picked = name ? rules.filter((r) => r.name === name) : rules;
    return picked;
  }

  /**
   * 渲染注入块内容（不含 [规则] 标题，由调用方拼）。
   * always_on 全文 + model_decision 索引；聚合超预算从最大文件降级为指针行。
   * @returns {string} 空串 = 无规则可注入
   */
  function renderBlock(cwd, budgetChars) {
    const rules = scan(cwd);
    if (!rules.length) return "";
    const budget = Number(budgetChars) > 0 ? Number(budgetChars) : RULES_BUDGET_DEFAULT;
    const always = rules.filter((r) => r.trigger === "always_on");
    const indexed = rules.filter((r) => r.trigger === "model_decision");

    const pointerOf = (r) => `- ${r.name}: ${ruleSummary(r)}`;
    const fullOf = (r) => `### ${r.name}\n${r.body.trim()}`;

    // 聚合预算：先按全文计，超限从最大 always_on 降级为指针行。
    const demoted = new Set();
    const cost = () =>
      always.reduce((n, r) => n + (demoted.has(r.name) ? pointerOf(r) : fullOf(r)).length + 2, 0) +
      indexed.reduce((n, r) => n + pointerOf(r).length + 1, 0);
    while (cost() > budget) {
      const candidates = always.filter((r) => !demoted.has(r.name));
      if (!candidates.length) break;
      candidates.sort((a, b) => fullOf(b).length - fullOf(a).length);
      demoted.add(candidates[0].name);
    }

    const parts = [];
    for (const r of always) {
      parts.push(demoted.has(r.name) ? pointerOf(r) : fullOf(r));
    }
    if (indexed.length) {
      parts.push(
        "[按需规则] 以下规则未全文注入；任务与其描述相关时，用 memory_read(scope:'rules', name:'<文件名>') 读取全文后再遵循：\n" +
        indexed.map(pointerOf).join("\n"),
      );
    }
    if (demoted.size) {
      parts.push(`（规则总量超出预算 ${budget} 字符，最大的 ${demoted.size} 份已降级为摘要指针；需要全文时用 memory_read(scope:'rules') 读取）`);
    }
    return parts.join("\n\n");
  }

  // ---- 文件读写（设置页 API / 一次性迁移用；原子写 = tmp + rename） ----

  function targetOf(scope, cwd, name) {
    if (!isValidRuleName(name)) {
      throw Object.assign(new Error(`非法规则文件名「${name}」：只允许扁平 .md 文件名`), { code: "bad-request", status: 400 });
    }
    const cfg = getConfig() ?? {};
    const { userDir, projectDir } = rulesDirs(cfg, scope === "project" ? cwd : null);
    const dir = scope === "project" ? projectDir : userDir;
    if (!dir) {
      throw Object.assign(new Error("project scope 需要显式 cwd"), { code: "bad-request", status: 400 });
    }
    return join(dir, name);
  }

  async function save(scope, cwd, name, text) {
    const target = targetOf(scope, cwd, name);
    const body = normalizeText(String(text ?? ""));
    await mkdir(dirname(target), { recursive: true });
    const tmp = `${target}.tmp`;
    await writeFile(tmp, body, { encoding: "utf8", mode: 0o600 });
    await rename(tmp, target);
    cache = { signature: null, rules: [] }; // 强制下次扫描重读
    return { path: target, text: body };
  }

  async function read(scope, cwd, name) {
    const target = targetOf(scope, cwd, name);
    const text = normalizeText(readFileSync(target, "utf8"));
    return { path: target, text };
  }

  async function remove(scope, cwd, name) {
    const target = targetOf(scope, cwd, name);
    await unlink(target);
    cache = { signature: null, rules: [] };
    return { path: target };
  }

  /** 列表元数据（设置页用；不含全文）。 */
  function list(scope, cwd) {
    const cfg = getConfig() ?? {};
    const { userDir, projectDir } = rulesDirs(cfg, scope === "project" ? cwd : null);
    const dir = scope === "project" ? projectDir : userDir;
    const rules = scan(scope === "project" ? cwd : null).filter((r) => r.scope === scope);
    return {
      dir: dir ? toHomeShort(dir).replace(/\\/g, "/") : null,
      rules: rules.map((r) => ({
        name: r.name, trigger: r.trigger, description: r.description,
        size: r.size, truncated: r.truncated, warnings: r.warnings,
      })),
    };
  }

  return { scan, readAll, renderBlock, save, read, remove, list, rulesDirs: (cwd) => rulesDirs(getConfig() ?? {}, cwd ?? null) };
}

/** 旧自定义指令源文件路径（profileContext 缺失返回 null，绝不猜路径）。 */
export function legacyCommandsPath(ctx) {
  const pc = typeof ctx?.get === "function" ? ctx.get("profileContext") : undefined;
  const dir = pc?.dir;
  return typeof dir === "string" && dir ? join(dir, LEGACY_COMMANDS_DIR, LEGACY_COMMANDS_FILE) : null;
}

/**
 * 探查旧自定义指令是否可迁移（设置页用户级「迁移」按钮的显隐判据）。
 * 可迁移 = 源文件存在且非空白。目标已存在也算可迁移（按钮点击后走 kept-existing 留底）。
 * @param {{ ctx: object }} deps
 * @returns {{ available: boolean, bytes?: number }}
 */
export function probeLegacyCommands({ ctx }) {
  const source = legacyCommandsPath(ctx);
  if (!source) return { available: false };
  let raw;
  try {
    raw = readFileSync(source, "utf8");
  } catch {
    return { available: false };
  }
  const body = normalizeText(raw);
  if (!body.trim()) return { available: false };
  return { available: true, bytes: Buffer.byteLength(body, "utf8") };
}

/**
 * 一次性迁移：旧 <profile>/.memory-palace/user-commands.md → 用户级 rules/user-commands.md。
 * - 源不存在 / 纯空白：no-op。
 * - 目标已存在：不覆盖（用户可能已手改），只把源改名 .migrated 留底。
 * - 任何情况不删源文件，只改名；降级回 1.8.x 可手动恢复。
 * - profileContext 缺失：跳过（绝不猜路径），下次装配再试。
 * - 失败只返回原因，不抛错毁装配。
 * 装配时自动调用一次；设置页「迁移」按钮经 rules.migrate action 手动复用同一函数。
 * @param {{ ctx: object, rules: object }} deps
 * @returns {Promise<{ status: string, target?: string, bytes?: number, reason?: string }>}
 */
export async function migrateUserCommands({ ctx, rules }) {
  const source = legacyCommandsPath(ctx);
  if (!source) return { status: "skipped", reason: "no-profile" };
  let raw;
  try {
    raw = readFileSync(source, "utf8");
  } catch {
    return { status: "skipped", reason: "no-source" };
  }
  const body = normalizeText(raw);
  if (!body.trim()) return { status: "skipped", reason: "empty" };
  const { userDir } = rules.rulesDirs(null);
  const target = join(userDir, LEGACY_COMMANDS_FILE);
  try {
    if (existsSync(target)) {
      await rename(source, `${source}.migrated`);
      return { status: "kept-existing", target };
    }
    await rules.save("user", null, LEGACY_COMMANDS_FILE, body);
    await rename(source, `${source}.migrated`);
    return { status: "migrated", target, bytes: Buffer.byteLength(body, "utf8") };
  } catch (e) {
    return { status: "failed", reason: String(e?.message ?? e) };
  }
}