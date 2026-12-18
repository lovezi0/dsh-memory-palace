// memory-palace hybrid 模式：Markdown 章节纯函数（无 IO、无副作用）。
// 服务三类调用方：记忆子 agent 的日志 ops（追加/新增/标删）、agent 的 memory_write /
// memory_update_section 工具、memory_reorganize 的门禁计算。
// 设计约束：
// - 全部返回 { ok, reason, ... }，永不抛错——LLM 产出的 ops 不可信，机器侧兜底；
// - 只拆两级标题（`## `），`#` 文件标题与前言归 head，`###` 及更深归当前章节内容；
// - text.mjs 的 normLine 不动；budgetClip 已在按 D2 修复重写（兑现「保留全部
// 结构行」声明），锚点同步更新——章节匹配与条目归一化自持，不依赖其内部实现。
// - sectionHasEntry 是本文件唯一的外部依赖点：条目去重口径必须与 text.mjs 的 normLine
// 完全一致（多工具共用），故显式 import 而非复制一份。
import { normLine } from "./text.mjs";

// 章节标题归一化：剥 `#` 前缀、合空白、转小写。标题匹配全部走它，"带不带 ## 前缀"都鲁棒。
const normTitle = (s) =>
  (s || "").trim().replace(/^#+\s*/, "").replace(/\s+/g, " ").toLowerCase();

// 章节名扁平化：与 flattenEntry 对称的机器侧兜底。section 带换行时若原样拼进
// `## ` 后面，换行后的 `## x` 会落盘成真实章节、条目落到假章节下，原章节只剩标题行。
// 处理：按 \r?\n 拆行、逐行 trim 并合并空白、剥行首井号前缀、过滤空行后以空格连接为
// 单行标题。归一化为空时返回 empty-section，调用方不得写出 `## ` 空标题。
// 查询与写入路径共用本归一化，带换行或 `## ` 前缀的 section 才能稳定命中已有章节。
export function flattenSection(section) {
  const parts = String(section ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^#+\s*/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!parts.length) return { ok: false, reason: "empty-section" };
  return { ok: true, text: parts.join(" ") };
}

// 章节块归一化：逐行 trim + 合空白、丢空行、转小写。整章节 stale 比对（防并发/重试错位）用。
const normBlock = (t) =>
  (t || "")
    .split("\n")
    .map((l) => l.trim().replace(/\s+/g, " "))
    .filter((l) => l)
    .join("\n")
    .toLowerCase();

const SECTION_RE = /^##\s+(.+?)\s*$/;

// 确保每日日志有规范文件头 `# YYYY-MM-DD`。
// 现状有三种形态（实测）：①正常 `# 2026-09-08`；②首行空；③直接以 `## 章节` 开头（无文件头）。
// 本函数幂等：已有当日标题则原样返回；否则在文件头补一行标题 + 空行。
// 只在【写入时】调用（不回填历史文件），故存量日志可能新旧混存——可接受。
export function ensureLogHeader(md, date) {
  const title = `# ${date}`;
  const text = md || "";
  const lines = text.split("\n");
  // 已存在同日标题（不限首行，容忍前置空行）→ 不动
  if (lines.some((l) => l.trim() === title)) return text;
  const body = text.replace(/^\s+/, "");
  return body ? `${title}\n\n${body}` : `${title}\n`;
}

// 解析 `## ` 章节。返回 { head: string[], sections: [{ title, lines }] }；
// lines 含标题行本体；`#` 文件标题、前言与 `<!--` 注释归 head；`###` 及更深归当前章节。
export function parseSections(md) {
  const lines = (md || "").split("\n");
  const head = [];
  const sections = [];
  let cur = null;
  for (const line of lines) {
    const m = SECTION_RE.exec(line);
    if (m) {
      cur = { title: m[1].trim(), lines: [line] };
      sections.push(cur);
      continue;
    }
    if (cur) cur.lines.push(line);
    else head.push(line);
  }
  return { head, sections };
}

// 在 md 中定位章节，返回 { start, end, lines }（end 为下一章节起点或文件尾，不含）。
// 未命中返回 null。供内部函数与 hybrid/tools.mjs（memory_update_section 的 stale 校验）共用。
export function locateSection(md, section) {
  const lines = (md || "").split("\n");
  const flat = flattenSection(section);
  if (!flat.ok) return null;
  const want = normTitle(flat.text);
  if (!want) return null;
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = SECTION_RE.exec(lines[i]);
    if (m && normTitle(m[1]) === want) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  let end = lines.length;
  for (let j = start + 1; j < lines.length; j++) {
    if (SECTION_RE.test(lines[j])) {
      end = j;
      break;
    }
  }
  return { start, end, lines };
}

// 条目扁平化：LLM 传来的 entry 可能内嵌换行——含 `\n## x` / `\n# x`
// 时会原样落盘生成真实章节标题、把原章节从中间劈开（实测结构损坏且无插件路径可复原）。
// 处理：按行拆开，逐行剥行首列表符（- / *）与井号（#），去空行后以「；」连接为单行——
// 内容零丢失、结构损坏向量消除。返回 { text, lines }（lines = 非空行数），调用方可在
// message 里明示「已合并单行」。memory_write 与子代理 log_write_ops 共用，一处修两条路径闭环。
// 章节内是否已存在「同归一化」条目（精确去重，防手滑重复）。
// memory_write 与 memory_note 系列共用本判据——两个写入面口径必须一致，
// 否则同一个事实从不同工具写进去会各存一份。
export function sectionHasEntry(md, section, entry) {
  const loc = locateSection(md, section);
  if (!loc) return false;
  const want = normLine(entry);
  for (let i = loc.start + 1; i < loc.end; i++) {
    if (normLine(loc.lines[i]) === want) return true;
  }
  return false;
}

export function flattenEntry(entry) {
  const parts = String(entry ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^[-*]\s+/, "").replace(/^#+\s*/, "").trim())
    .filter(Boolean);
  return { text: parts.join("；"), lines: parts.length };
}

// 章节内追加条目。章节存在 → 内容最后一个非空行后插入 `- entry`（全空行则插在标题行后）；
// 章节不存在 → { ok:false, reason:"section-miss" }（调用方决定是否走新增）。
// entry 先经 flattenEntry 扁平化为单行（防多行/标题注入破坏结构），行首列表符在此一并剥除。
export function appendToSectionText(md, section, entry) {
  const f = flattenEntry(entry);
  const entryLine = `- ${f.text}`;
  if (!f.text) return { ok: false, reason: "empty-entry" };
  const flat = flattenSection(section);
  if (!flat.ok) return flat;
  const loc = locateSection(md, flat.text);
  if (!loc) return { ok: false, reason: "section-miss" };
  const { start, end, lines } = loc;
  let insertAt = end;
  while (insertAt > start + 1 && !lines[insertAt - 1].trim()) insertAt--;
  lines.splice(insertAt, 0, entryLine);
  return { ok: true, reason: "appended", text: lines.join("\n"), flattened: f.lines > 1 };
}

// 章节追加（upsert 语义）：存在则追加，不存在则文件尾新增章节。日志 ops 的 "append" 与
// memory_write 工具共用——"不要强行匹配现有章节，不符合章节标题就走新增"。
export function upsertSectionText(md, section, entry) {
  const flat = flattenSection(section);
  const f = flattenEntry(entry);
  const r = appendToSectionText(md, section, f.text);
  // appendToSectionText 会把已扁平化的文本再走一次 flattenEntry（幂等）——此时其 flattened
  // 恒为 false，故这里必须用**本函数**的 f.lines 覆盖标记，否则多行 entry 的标记被吃掉。
  if (r.ok) return { ...r, flattened: f.lines > 1 };
  if (r.reason === "empty-entry" || r.reason === "empty-section") return r;
  if (!flat.ok) return flat;
  const title = `## ${flat.text}`;
  const base = (md || "").replace(/\s+$/, "");
  const entryLine = `- ${f.text}`;
  const text = base ? `${base}\n\n${title}\n${entryLine}\n` : `${title}\n${entryLine}\n`;
  return { ok: true, reason: "section-created", text, flattened: f.lines > 1 };
}

// 显式新建章节（与 upsert 的区别：章节已存在时拒绝而非追加）——子 agent 日志 ops 的
// "new_section" 专用，防止模型把该走 append 的操作误标为 new_section 造成静默混写。
export function createSectionText(md, section, entry) {
  const flat = flattenSection(section);
  if (!flat.ok) return flat;
  if (locateSection(md, flat.text)) return { ok: false, reason: "section-exists" };
  return upsertSectionText(md, flat.text, entry);
}

// 整章节精确替换（stale 防护）：oldSectionText 与当前章节全文（含标题行，归一化后）必须完全
// 一致才执行替换，否则拒绝并回显当前实际内容（供 agent 重读后再试）。newSectionText 原样落盘
// （模型负责含 `## 标题` 与删除线标记）；匹配/拒绝的归一化对首尾空行不敏感。
export function replaceSectionText(md, section, oldSectionText, newSectionText) {
  const newText = String(newSectionText ?? "").trim();
  if (!newText) return { ok: false, reason: "empty-replacement" };
  const flat = flattenSection(section);
  if (!flat.ok) return flat;
  const loc = locateSection(md, flat.text);
  if (!loc) return { ok: false, reason: "section-miss" };
  const { start, end, lines } = loc;
  const current = lines.slice(start, end).join("\n").trim();
  if (normBlock(current) !== normBlock(String(oldSectionText ?? ""))) {
    return { ok: false, reason: "conflict", actual: current };
  }
  // 修复：newText 的标题行必须与 section 参数一致——否则会把章节静默
  // 改名（实测标题改写成功而 message 仍回报旧名，掩盖误操作），且 newText 缺标题行时会把
  // 章节标题整行吃掉（内容并入上一章节）。归一化比对（大小写/空白/`##` 前缀差异均容忍）。
  const firstLine = newText.split("\n").find((l) => l.trim())?.trim() ?? "";
  const heading = /^##\s+(.+)$/.exec(firstLine);
  if (!heading || normTitle(heading[1]) !== normTitle(flat.text)) {
    return { ok: false, reason: "heading-mismatch", actual: current };
  }
  // 保留章节末尾的分隔空行（章节与下一章节之间通常有空行，整块替换时不能吞掉，
  // 否则下一章节标题会紧贴上一章节最后一条目）。
  const hasTrailingBlank = end > start && !lines[end - 1].trim();
  const spliceEnd = hasTrailingBlank ? end - 1 : end;
  lines.splice(start, spliceEnd - start, ...newText.split("\n"));
  return { ok: true, reason: "replaced", text: lines.join("\n") };
}

// 章节内标记删除（墓碑，不物理删除）：命中行改写为删除线格式；已删除线 → already；
// 结构行（# / <!--）与已删除线条目永不被改写；章节未命中 / 行未命中分别上报。
// 删除线格式：保留原列表符（`- text` → `- ~~text~~`；无列表符 → `~~text~~`）。
export function markEntryDeletedText(md, section, entryOldText) {
  const want = normLineLoose(entryOldText);
  if (!want) return { ok: false, reason: "empty-entry" };
  const flat = flattenSection(section);
  if (!flat.ok) return flat;
  const loc = locateSection(md, flat.text);
  if (!loc) return { ok: false, reason: "section-miss" };
  const { start, end, lines } = loc;
  for (let i = start + 1; i < end; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || isStructuralLine(trimmed)) continue;
    if (/^(-\s+)?~~[\s\S]+~~$/.test(trimmed)) {
      if (normLineLoose(trimmed) === want) return { ok: true, reason: "already", text: md };
      continue;
    }
    if (normLineLoose(trimmed) !== want) continue;
    const struck = /^-\s+/.test(trimmed)
      ? trimmed.replace(/^(-\s+)([\s\S]+)$/, "$1~~$2~~")
      : `~~${trimmed}~~`;
    lines[i] = raw.replace(trimmed, struck);
    return { ok: true, reason: "marked", text: lines.join("\n") };
  }
  return { ok: false, reason: "entry-miss" };
}

// 宽松行归一化：剥列表符与删除线包裹、合空白、转小写。标删比对专用（与 text.mjs normLine
// 语义相近但多剥一层 ~~，避免"已标删行"永远无法二次匹配）。
function normLineLoose(s) {
  return (s || "")
    .trim()
    .replace(/^-\s+/, "")
    .replace(/^~~([\s\S]+)~~$/, "$1")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function isStructuralLine(t) {
  return t.startsWith("#") || t.startsWith("<!--");
}
