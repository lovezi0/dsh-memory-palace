// 前端 client bundle smoke test：模拟浏览器模块加载环境，验证
// 1) window.__ModuleLoader__.load 注册成功
// 2) factory 可执行，导出 apply/inject
// 3) apply 注册 settings.section slot，id/order/label 正确
// 4) inject face 提供 hooks.set/unset
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// 本文件位于 tests/ 下，lib 在仓库根，需向上一级。
const src = readFileSync(join(here, "..", "lib", "client.js"), "utf8");

let loaded = null;
global.window = {
  __ModuleLoader__: {
    load: (handoff) => {
      loaded = handoff;
    }
  }
};

const moduleCache = new Map();
const hookSetters = [];
let openCardsSetter;
function stubRequire(spec) {
  if (moduleCache.has(spec)) return moduleCache.get(spec);
  if (spec === "react") {
    const react = {
      createElement: (...a) => ({ stub: true, args: a }),
      useState: (s) => {
        const initial = typeof s === "function" ? s() : s;
        const set = (updater) => { set.value = typeof updater === "function" ? updater(set.value) : updater; };
        set.value = initial;
        if (initial && typeof initial === "object" && !Array.isArray(initial) && Object.keys(initial).length === 0) openCardsSetter = set;
        hookSetters.push(set);
        return [initial, set];
      },
      useEffect: () => {},
      useMemo: (f) => f()
    };
    moduleCache.set(spec, react);
    return react;
  }
  // 宿主原生下拉（v1.9.0 规则卡片）：ui-primitives 在平台 PLATFORM_MODULES 表内，
  // 真机 require 必达；测试以 stub 代替（Menu 渲染 anchor，图标渲染占位 span）。
  if (spec === "@deepseek-ai/dsh-client-ui-primitives/client") {
    const primitives = {
      Menu: (props) => ({ stub: true, args: ["span", { "data-menu-stub": true }, props.anchor] }),
      IconChevronDownOutlineRegular: (props) => ({ stub: true, args: ["span", { "data-chevron-stub": true, ...(props || {}) }] })
    };
    moduleCache.set(spec, primitives);
    return primitives;
  }
  // @deepseek-ai/dsh-client-runtime/client 已被移除引用，未知 spec 继续走 throw
  // （顺带验证 bundle 无死引用）。
  throw new Error("unexpected require: " + spec);
}

// 在模块作用域内执行 bundle（IIFE，window 已注入）
const fn = new Function("window", src);
fn(global.window);

if (!loaded) throw new Error("FAIL: bundle did not register");
console.log("registered id =", loaded.id);

const exports_ = loaded.factory(stubRequire);
console.log("exports =", Object.keys(exports_));
console.log("inject =", JSON.stringify(exports_.inject));

const registrations = [];
const contributions = [];
const executed = [];
const notices = [];
const eventHandlers = [];
let localeDict = null;

// 命令面替身：中文 contribution 注册到这里；执行转发记进 executed。
const commandUi = { register: (c) => { contributions.push(c); return () => {}; } };
function fakeGet(name) {
  if (name !== "sessions") return undefined;
  return {
    scope: () => ({
      get: (svc) => svc === "conversation"
        ? { input: { for: () => ({ notify: (level, text) => notices.push({ level, text }) }) } }
        : undefined
    })
  };
}

const ctx = {
  effect: (cb) => { if (typeof cb === "function") cb(); },
  // 模型枚举走 remote.session.modelCatalog（effect 被 stub 成 no-op，实际不触达；
  // 放这儿防御性兜底）。
  remote: {
    session: {
      modelCatalog: () => Promise.resolve({ ok: false })
    },
    commands: {
      execute: async (sessionId, line) => {
        executed.push({ sessionId, line });
        return { ok: true, value: { result: { kind: "success" } } };
      }
    }
  },
  // client 事件面：command/executed 用它收「命令失败」并补 composer notice。
  on: (ev, cb) => { eventHandlers.push({ ev, cb }); return () => {}; },
  get: fakeGet,
  // 可选服务注入：commandUi 就绪即注册中文命令（effect 同步执行）。
  inject: (deps, cb) => {
    if (!deps.includes("commandUi")) return;
    cb({
      commandUi,
      effect: (fn) => { const off = fn(); return typeof off === "function" ? off : () => {}; },
      get: fakeGet
    });
  },
  locale: {
    register: (ns, dict) => {
      localeDict = dict;
      console.log(
        "locale registered:",
        ns,
        "keys:",
        Object.keys(dict.zh).length,
        "zh +",
        Object.keys(dict.en).length,
        "en"
      );
    },
    bind: () => (key) => "[" + key + "]"
  },
  settingsScope: {
    bind: (spec) => {
      console.log("settingsScope bound:", JSON.stringify(spec));
      return {
        getSnapshot: () => ({ status: "ready", value: {}, writable: true }),
        subscribe: () => () => {},
        set: async () => {},
        unset: async () => {}
      };
    }
  },
  slots: {
    inject: (name, fn) => {
      registrations.push({ name, fn });
    },
    register: (options, component) => {
      return { name: options.name, options, component };
    }
  }
};

exports_.apply(ctx);
console.log(
  "slots.inject called for:",
  registrations.map((r) => r.name).join(", ")
);

// ---- 中文会话命令（commandUi contribution）+ 命令失败提示 ----
// 宿主 server 命令名限 ASCII，中文只能走 client contribution；这里锁定它真的注册并转发。
const alias = contributions.find((c) => c.name === "记忆重整");
if (!alias) throw new Error("FAIL: 中文命令 记忆重整 未注册（commandUi contribution）");
if (alias.ui.kind !== "action") throw new Error("FAIL: 中文命令必须是 action（裸命令转发）");
console.log("command alias =", alias.name, "| label =", alias.label());
alias.ui.run({ sessionId: "s-alias" });
await new Promise((r) => setTimeout(r, 20));
if (executed.length !== 1 || executed[0].line !== "/memory_reorganize") {
  throw new Error("FAIL: 中文命令未转发 /memory_reorganize -> " + JSON.stringify(executed));
}
const execHandler = eventHandlers.find((h) => h.ev === "command/executed");
if (!execHandler) throw new Error("FAIL: 未监听 command/executed（命令结算无即时反馈）");
// 成功 → info 级即时回显（命令事件是 log-only，不主动提示就"什么都没发生"）
execHandler.cb("s-alias", "memory_reorganize", { kind: "success", text: "已交给模型重整项目记忆。" });
if (notices.length !== 1 || notices[0].level !== "info") {
  throw new Error("FAIL: 命令成功未走 composer notice -> " + JSON.stringify(notices));
}
// 失败 → error 级，原文照出
execHandler.cb("s-alias", "memory_reorganize", { kind: "error", text: "MEMORY.md 未超出注入预算" });
if (notices.length !== 2 || notices[1].level !== "error" || !notices[1].text.includes("未超出注入预算")) {
  throw new Error("FAIL: 命令失败未走 composer notice -> " + JSON.stringify(notices));
}
// 其他命令不打扰
execHandler.cb("s-alias", "plan", { kind: "error", text: "x" });
if (notices.length !== 2) throw new Error("FAIL: 非本插件命令也被提示 -> " + JSON.stringify(notices));
console.log("command alias forward + settlement notices = OK");

// 锁定新 inject 清单（connection 已被 remote + remote.session 取代）。
const injectFace = exports_.inject;
if (!Array.isArray(injectFace) || !injectFace.includes("remote") || !injectFace.includes("remote.session") || injectFace.includes("connection")) {
  throw new Error("FAIL: unexpected inject face: " + JSON.stringify(injectFace));
}
const reg = registrations.find((r) => r.name === "settings.section");
if (!reg) throw new Error("FAIL: settings.section not injected");
// 会话标题栏「记忆」按钮已随「蒸馏项目记忆」移除——客户端不得再注入 header utilities 槽位。
if (registrations.some((r) => r.name === "conversation.session.header.utilities")) {
  throw new Error("FAIL: conversation.session.header.utilities must no longer be injected (v1.8.1 removed the memory button)");
}
const entry = reg.fn();
console.log(
  "section entry =",
  JSON.stringify({
    name: entry.name,
    id: entry.options.id,
    order: entry.options.order,
    label: entry.options.label(),
    hasComponent: typeof entry.component === "function"
  })
);
const injected = entry.options.inject ? entry.options.inject() : null;
console.log("inject face keys =", injected ? Object.keys(injected) : "none");
if (entry.options.id !== "memory-palace") throw new Error("FAIL: wrong section id");
if (typeof entry.component !== "function") throw new Error("FAIL: missing component");
// 设置读写改走自有 route（/memory-palace/api），inject face 不再提供 settingsScope set/unset。
if (injected === null) throw new Error("FAIL: inject face missing");

// ---- 特性2/3：折叠卡片渲染 + locale 键完整性 ----
// react 是 stub（createElement 返回 {stub:true,args}），故此处校验的是「组件可执行且渲染出预期结构」。
const tree = entry.component({ t: (k) => "T:" + k, fetchModels: async () => [] });
const walked = { headers: [], bodies: [] };
(function walk(node) {
  if (node === null || node === undefined) return;
  if (Array.isArray(node)) {
    for (const n of node) walk(n);
    return;
  }
  if (typeof node !== "object" || !Array.isArray(node.args)) return;
  const props = node.args[1];
  if (props && typeof props === "object") {
    if (props.className === "mp-card-header") walked.headers.push(props);
    if (props.className === "mp-card-body") walked.bodies.push(props);
  }
  for (let i = 2; i < node.args.length; i++) walk(node.args[i]);
})(tree);

const writeHeader = walked.headers.find((h) => h["aria-label"]?.includes("T:smartSummary"));
if (!writeHeader) throw new Error("FAIL: 记忆写入卡片头不存在");
writeHeader.onClick();
const expandedTree = (() => {
  const open = openCardsSetter;
  if (!open) throw new Error("FAIL: 未找到折叠卡片 state");
  open.value = { smartSummary: true };
  const states = hookSetters.map((set) => set.value);
  let i = 0;
  const react = moduleCache.get("react");
  const original = react.useState;
  react.useState = () => [states[i], hookSetters[i++]];
  try {
    return entry.component({ t: (k) => "T:" + k, fetchModels: async () => [] });
  } finally {
    react.useState = original;
  }
})();
const controls = [];
(function findControls(node) {
  if (node === null || node === undefined) return;
  if (Array.isArray(node)) { for (const n of node) findControls(n); return; }
  if (typeof node !== "object" || !Array.isArray(node.args)) return;
  if (node.args[0] === "input") controls.push(node.args[1] || {});
  for (let i = 2; i < node.args.length; i++) findControls(node.args[i]);
})(expandedTree);
const dailyToggle = controls.find((p) => p.type === "checkbox" && p.checked === true);
if (!dailyToggle || !src.includes('toggle(t("dailyLogEnabledLabel"), t("dailyLogEnabledHint"), "dailyLogEnabled")')) {
  throw new Error("FAIL: 记忆写入卡片缺少默认勾选的 dailyLogEnabled 复选框");
}
for (const field of ["subagentToolResultBudgetChars", "subagentTurnToolBudgetChars", "subagentTurnInputBudgetChars"]) {
  if (!src.includes(`num("${field}")`)) throw new Error(`FAIL: 记忆写入卡片缺少 ${field} 输入框`);
}
console.log("daily log toggle in memory writes card + input budgets = OK");

console.log("collapse cards =", walked.headers.length, "| open bodies =", walked.bodies.length);
if (walked.headers.length !== 5) throw new Error("FAIL: expected 5 collapsible cards, got " + walked.headers.length);
// 默认必须全部收起（升级计划每个板块默认仅显示 title + description）
if (walked.bodies.length !== 0) throw new Error("FAIL: cards must start collapsed");
for (const h of walked.headers) {
  if (h["aria-expanded"] !== "false") throw new Error("FAIL: card not collapsed: " + h["aria-label"]);
  if (typeof h["aria-label"] !== "string" || !h["aria-label"]) throw new Error("FAIL: card header missing aria-label");
}

const REQUIRED_KEYS = [
  "core", "coreDesc", "rules", "rulesDesc", "smartSummary", "smartSummaryDesc",
  "storage", "storageDesc", "dev", "devDesc", "expand", "collapse",
  "rulesScopeUser", "rulesScopeProject", "rulesPickWorkspace", "rulesPickWorkspaceHint",
  "rulesEmpty", "rulesEdit", "rulesDelete", "rulesNew", "rulesSave", "rulesClose",
  "rulesBadName", "rulesNamePlaceholder", "rulesNameHint", "rulesFrontmatterHint",
  "rulesMigrateTitle", "rulesMigrateHint", "rulesMigrate", "rulesMigrating",
  "rulesMigrateDone", "rulesMigrateKept", "rulesMigrateNone",
  "rulesEnabledLabel", "rulesEnabledHint", "summaryModelReuse"
];
if (!localeDict) throw new Error("FAIL: locale dict not captured");
for (const k of REQUIRED_KEYS) {
  if (!(k in localeDict.zh)) throw new Error("FAIL: missing zh locale key: " + k);
  if (!(k in localeDict.en)) throw new Error("FAIL: missing en locale key: " + k);
}
const zhKeys = Object.keys(localeDict.zh).sort().join(",");
const enKeys = Object.keys(localeDict.en).sort().join(",");
if (zhKeys !== enKeys) throw new Error("FAIL: zh/en locale key sets differ");
console.log("locale keys:", Object.keys(localeDict.zh).length, "| zh ≡ en");

// ---- 英文文案不得残留中文（CJK 统一表意文字）----
// 英文环境下插件 UI 必须全英文；硬编码中文或 en 值混入中文都在此拦截。
const CJK = /[一-鿿]/;
for (const [k, v] of Object.entries(localeDict.en)) {
  if (typeof v === "string" && CJK.test(v)) throw new Error(`FAIL: en locale value contains Chinese: ${k} = ${v}`);
}
console.log("en locale values free of Chinese = OK");

// ---- / 以下配置项已整体移除，客户端不得再出现其字面量 ----
// ⚠️ 不走渲染断言：相关控件已删除，改为源码级负向断言，防止后续误把已删字段接回客户端
// （会与已移除的 schema 字段脱节）。
// 模式选择器（memoryMode）/ 写入总开关（summarize）/ 错误记录（autoCaptureErrors）/ 日志保留（dailyLogRetentionDays）
// 会话蒸馏输出预算（summaryMaxTokens）/ 回喂存量记忆（feedbackEnabled）/ 项目蒸馏输出预算（projectMaxTokens）
const REMOVED_KEY_PATTERNS = [
  [/memoryMode/, "memoryMode"],
  [/autoCaptureErrors/, "autoCaptureErrors"],
  [/dailyLogRetentionDays/, "dailyLogRetentionDays"],
  [/\bsummarize\b/, "summarize"],
  [/summaryMaxTokens/, "summaryMaxTokens"],
  [/feedbackEnabled/, "feedbackEnabled"],
  [/projectMaxTokens/, "projectMaxTokens"],
  // v1.9.0：自定义指令整体移除（rules 替代），客户端不得残留其 API/文案字面量。
  [/userCommands/, "userCommands"],
  [/customLabel|customHint|customPlaceholder|customDesc/, "custom* locale keys"],
  // rulesBudgetChars 不进 UI（平铺键经 profile patch 调）：文案键不得残留。
  [/rulesBudgetLabel|rulesBudgetHint/, "rulesBudget* locale keys"],
];
for (const [re, name] of REMOVED_KEY_PATTERNS) {
  if (re.test(src)) throw new Error(`FAIL: client source must not reference removed config key "${name}" (v1.8.0 / v1.8.1)`);
}
console.log("removed config keys absent from client (source-level):", REMOVED_KEY_PATTERNS.map(([, n]) => n).join(", "));

// ---- 主按钮配色防回归：brand 填充背景必须配「随主题反相」的前景色 ----
// 背景固定取 --dsw-alias-brand-primary（亮色近黑 bluish-1000 / 暗色近白 bluish-50）。
// 文字若写死浅色（暗色下 #fff 落进近白底），或误用与背景同值的 --dsw-alias-brand-text，
// 都会让某一侧对比度塌到 1:1。此处从 bundle 反查该组合，避免只靠肉眼发现。
// 匹配窗口取 300 字符：需覆盖 background 与 color 之间可能新增的属性；再长会跨到下一个对象。
const BRAND_FILL_LABEL_PATTERN = /background:\s*"var\(--dsw-alias-brand-primary[\s\S]{0,300}?color:\s*"([^"]+)"/g;
// 与 brand-primary 自动反相的宿主前景色 token（--dsw-alias-brand-text 故意不在其中）。
const SAFE_BRAND_LABEL_TOKENS = [
  "--dsw-alias-label-primary-foreground",
  "--dsw-alias-label-primary-inverted",
];
const HARDCODED_LIGHT_COLOR = /^(?:#fff(?:fff)?|white|rgba?\(\s*255\s*,\s*255\s*,\s*255\s*\))$/i;
const brandFills = [...src.matchAll(BRAND_FILL_LABEL_PATTERN)];
if (brandFills.length === 0) {
  throw new Error("FAIL: bundle 中未匹配到 brand 填充按钮（配色断言失效，需同步更新匹配模式）");
}
for (const match of brandFills) {
  const labelColor = match[1].trim();
  if (HARDCODED_LIGHT_COLOR.test(labelColor)) {
    throw new Error(
      `FAIL: brand 填充按钮的文字色不得写死为浅色 "${labelColor}"（亮/暗主题必有一侧不可见）`
    );
  }
  if (!SAFE_BRAND_LABEL_TOKENS.some((token) => labelColor.includes(token))) {
    throw new Error(
      `FAIL: brand 填充按钮的文字色须使用可反相 token（${SAFE_BRAND_LABEL_TOKENS.join(" / ")}），实际为 "${labelColor}"`
    );
  }
}
console.log("brand-fill label tokens =", brandFills.map((m) => m[1].trim()).join(" | "));

// ---- 模型目录双路解析：remote.models.catalog() 优先，remote.session.modelCatalog() 回退 ----
// 两路响应都按 { ok, value } 包裹；value.groups[].models[].id/name 同形，故消费逻辑共用。
const fetchModelOptions = exports_.__fetchModelOptions;
if (typeof fetchModelOptions !== "function") {
  throw new Error("FAIL: __fetchModelOptions not exposed (模型目录解析不可测)");
}
const CATALOG_OK = {
  ok: true,
  value: {
    groups: [
      { id: "prov-a", name: "ProvA", models: [{ id: "prov-a/m1", name: "M1" }] },
      { id: "prov-b", models: [{ id: "prov-b/m2", name: "M2" }] },
    ],
  },
};
const expectTwo = (opts, tag) => {
  if (opts.length !== 2 || opts[0].value !== "prov-a/m1" || opts[1].value !== "prov-b/m2") {
    throw new Error(`FAIL: ${tag} -> ` + JSON.stringify(opts));
  }
};

// 新宿主：remote.models 服务在位，优先走它。
const newHostCtx = {
  get: (name) => (name === "remote.models" ? { catalog: async () => CATALOG_OK } : undefined),
  remote: {
    // 旧方法故意返回失败：若实现误走回退，会得到空列表而被断言捕获。
    session: { modelCatalog: async () => ({ ok: false }) },
  },
};
expectTwo(await fetchModelOptions(newHostCtx), "remote.models.catalog 优先");

// 旧宿主：无 remote.models，回退 remote.session.modelCatalog。
const oldHostCtx = {
  get: () => undefined,
  remote: { session: { modelCatalog: async () => CATALOG_OK } },
};
expectTwo(await fetchModelOptions(oldHostCtx), "旧宿主回退 modelCatalog");

// 两路皆缺席 / 失败 / 抛错：一律降级为空列表（下拉只剩「复用当前会话模型」）。
if ((await fetchModelOptions({ get: () => undefined, remote: {} })).length !== 0) {
  throw new Error("FAIL: 无模型目录服务时应降级为空列表");
}
if ((await fetchModelOptions({ get: () => undefined, remote: { session: { modelCatalog: async () => { throw new Error("boom"); } } } })).length !== 0) {
  throw new Error("FAIL: 模型目录异常时应吞掉并降级为空列表");
}
// label 回退口径：组名缺失时用组 id；模型名在位时用 name。
const labelFallback = await fetchModelOptions({
  get: () => undefined,
  remote: { session: { modelCatalog: async () => CATALOG_OK } },
});
if (labelFallback[1].label !== "prov-b / M2") {
  throw new Error("FAIL: label 回退口径错误 -> " + labelFallback[1].label);
}
// 组名与模型名全缺失时，两侧都退回 id。
const idOnly = await fetchModelOptions({
  get: () => undefined,
  remote: {
    session: {
      modelCatalog: async () => ({ ok: true, value: { groups: [{ id: "p", models: [{ id: "p/x" }] }] } }),
    },
  },
});
if (idOnly[0].label !== "p / p/x") {
  throw new Error("FAIL: label 全缺失时未回退到 id -> " + idOnly[0].label);
}
console.log("model catalog dual-path = OK (models.catalog 优先 / session.modelCatalog 回退 / 双缺席降级)");

console.log("SMOKE OK");
