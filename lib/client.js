window.__ModuleLoader__.load({
  id: "dsh-memory-palace",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    let react = require("react");
    // 移除 require("@deepseek-ai/dsh-client-runtime/client")——该包在
    // DSH 0.1.2-alpha.2 已整体删除（原变量赋值后零使用），平台 seed 表的 react 足够。
    // 宿主原生下拉（Menu + chevron 图标）：ui-primitives 在平台 PLATFORM_MODULES 表内
    // （packages/client/web/src/platform.ts），immediately:true 先于插件注册，require 必达。
    // 「会话默认权限」选择器（ui-permission-presets/PermissionRow）即用这套组件。
    const primitives = require("@deepseek-ai/dsh-client-ui-primitives/client");
    const Menu = primitives.Menu;
    const ChevronDown = primitives.IconChevronDownOutlineRegular;

    const NS = "memory-palace";


    const zh = {
      nav: "记忆",
      title: "记忆",
      intro: "memory-palace 记忆宫殿：跨会话持久化的 Markdown 记忆。",
      core: "核心",
      coreDesc: "buddy 记忆桥接与项目记忆目录",
      rules: "规则",
      rulesDesc: "规则是持久的指令、编码标准和架构约束，它们决定了 Agent 在代码库中的行为方式。插件会自动从文件系统中发现规则并将其注入 Agent 的上下文中。",
      smartSummary: "记忆写入",
      smartSummaryDesc: "工作日志开关、子代理与模型参数",
      dailyLogEnabledLabel: "每日工作日志",
      dailyLogEnabledHint: "关闭后不自动蒸馏或写入每日工作日志；长期记忆维护与已有记忆读取不受影响。重新开启后不补蒸关闭期内容。",
      storage: "存储路径与预算",
      storageDesc: "记忆文件路径与注入预算",
      bridgeLabel: "桥接 buddy 项目记忆",
      bridgeHint: "项目已存在 .workbuddy / .codebuddy 记忆目录时直接读写，不再建 .deepseek-harness/memory/",
      dirsLabel: "buddy 记忆目录（逗号分隔，按序优先）",
      dirsHint: "例如：.workbuddy/memory, .codebuddy/memory",
      silentPresetsLabel: "静默预设（逗号分隔）",
      silentPresetsHint: "这些 agent 预设下本插件整体隐身：不注入系统提示词与记忆投影、记忆工具不对模型暴露、不写日志、不跑记忆子代理（官方极简模式即「裸测环境」跑分口径）。默认 minimal；留空＝关闭该机制。切换预设需新建会话生效。",
      userPathLabel: "用户级记忆文件",
      userPathHint: "跨项目个人偏好记忆，默认 ~/.deepseek-harness/MEMORY.md",
      wsDirLabel: "工作区记忆目录（回退）",
      wsDirHint: "无 buddy 目录时回退到该目录，默认 .deepseek-harness/memory",
      userBudgetLabel: "用户级预算（字符）",
      userBudgetHint: "用户级 MEMORY.md 经 E 投影注入时的长度上限。这是「每个文件各自」的上限，不是所有记忆合计的总量上限。",
      wsBudgetLabel: "工作区预算（字符）",
      wsBudgetHint: "工作区侧注入上限，对每个文件独立生效：项目级 MEMORY.md 与今日工作日志各自按此值截断（互不挤占），同时用作项目记忆的重整门禁阈值与 memory_read 读日志的每块上限。多目录（dsh + 桥接的 buddy 目录）并存时每个目录各注一份。",
      reorgCooldownLabel: "重整冷却（天）",
      reorgCooldownHint: "项目级 MEMORY.md 全量重整的冷却天数（距上次重整）；与「超出注入预算」（即文件大于「工作区预算」）双条件同时满足才允许 memory_reorganize。默认 7 天。",
      subagentLogBudgetLabel: "子代理日志回喂预算（字符）",
      subagentLogBudgetHint: "记忆子代理回喂今日工作日志的字符上限；超出时仅回喂章节目录，子代理按需读取章节。默认 20000。",
      subagentToolResultBudgetLabel: "单工具结果预算（字符）",
      subagentToolResultBudgetHint: "单个工具结果回喂子代理的上限，超出按文件、搜索、命令或查询语义压缩；错误优先保留。默认 4000。",
      subagentTurnToolBudgetLabel: "单段工具结果总预算（字符）",
      subagentTurnToolBudgetHint: "单段全部工具结果的合计上限，超出省略普通成功结果，保留工具名、调用关联与状态。默认 30000。",
      subagentTurnInputBudgetLabel: "单段对话输入预算（字符）",
      subagentTurnInputBudgetHint: "单段对话输入上限，不含系统提示、工具 schema 与日志回喂；超出按完整事件分段，逐段成功后推进。默认 60000。",
      summaryModelLabel: "模型",
      summaryModelHint: "记忆子代理当前使用的模型。留空=复用当前会话的 provider/model；也可固定廉价小模型省 token。",
      summaryModelReuse: "复用当前会话模型",
      expand: "展开",
      collapse: "收起",
      save: "保存",
      saving: "保存中…",
      discard: "放弃",
      unsaved: "未保存",
      overridden: "已覆盖",
      reset: "恢复默认",
      readOnly: "本部署的设置为只读。",
      saveFailed: "本部署没有接受这些值，已保留供你修改。",
      invalidNumber: "请填数字；留空表示使用默认值。",
      distillDebugLogLabel: "蒸馏调试日志",
      distillDebugLogHint: "开启后把本插件全部诊断日志落盘到 profile 目录下的 .memory-palace/logs/<会话 id>/（不再输出控制台）。info.log 收失败/跳过留痕与子代理终态台账；debug.log 收详单。关闭时零输出，仅排障用。",
      dev: "开发",
      devDesc: "蒸馏调试日志与超时",
      distillTimeoutLabel: "蒸馏超时（秒）",
      distillTimeoutHint: "单次记忆子代理 LLM 调用的超时上限（秒）；超时视为失败并降级。默认 60 秒。",
      rulesScopeUser: "用户级（跨项目）",
      rulesScopeProject: "项目级（工作区）",
      rulesPickWorkspace: "选择工作区…",
      rulesPickWorkspaceHint: "请先从下拉选择一个工作区，再管理该项目的规则。",
      rulesEmpty: "暂无规则文件。",
      rulesNoDesc: "（无描述）",
      rulesWarn: "警告",
      rulesTruncated: "已截断",
      rulesEdit: "编辑",
      rulesDelete: "删除",
      rulesNew: "新建规则",
      rulesSave: "保存规则",
      rulesClose: "关闭",
      rulesBadName: "名称非法：不能为空，且不含路径分隔符与 :*?\"<>| 字符。",
      rulesNamePlaceholder: "规则名称，如 coding-style",
      rulesNameHint: "只填名称即可，插件自动生成 .md 文件；正文已预置 frontmatter 模板，按需修改。",
      rulesFrontmatterHint: "trigger=always_on|model_decision",
      rulesMigrateTitle: "迁移旧自定义指令",
      rulesMigrateHint: "检测到旧版 user-commands.md，可一键迁移为用户级规则（原文件留底不删除）。",
      rulesMigrate: "迁移",
      rulesMigrating: "迁移中…",
      rulesMigrateDone: "已迁移为用户级规则 user-commands.md，原文件已留底。",
      rulesMigrateKept: "用户级已存在同名规则，未覆盖；旧文件已留底。",
      rulesMigrateNone: "没有可迁移的旧自定义指令。",
      rulesEnabledLabel: "启用规则注入",
      rulesEnabledHint: "关闭后不注入 [规则] 块、memory_read(scope:'rules') 返回空提示；规则文件仍可在本页管理。",
      reorgAliasLabel: "记忆重整",
      reorgAliasDesc: "全量重整项目记忆 MEMORY.md（沿用双门禁与确认弹窗）",
      commandFailed: "命令未执行：",
      commandStarted: "命令已提交"
    };

    const en = {
      nav: "Memory",
      title: "Memory",
      intro: "memory-palace: persistent, human-readable Markdown memory across sessions.",
      core: "Core",
      coreDesc: "Buddy memory bridging and workspace memory dirs",
      rules: "Rules",
      rulesDesc: "Rules are persistent instructions, coding standards, and architectural constraints that shape how the agent behaves in your codebase. The plugin automatically discovers rules from your filesystem and injects them into the agent's context.",
      smartSummary: "Memory writes",
      smartSummaryDesc: "Daily log switch, sub-agent and model parameters",
      dailyLogEnabledLabel: "Daily work log",
      dailyLogEnabledHint: "When off, no sub-agent distillation or daily-log writes occur. Long-term memory writes and existing memory reads remain available; disabled intervals are not backfilled.",
      storage: "Storage & budgets",
      storageDesc: "Memory file paths and injection budgets",
      bridgeLabel: "Bridge buddy project memory",
      bridgeHint: "Read/write directly into existing .workbuddy / .codebuddy memory dirs instead of creating .deepseek-harness/memory/",
      dirsLabel: "Buddy memory dirs (comma-separated, first wins)",
      dirsHint: "e.g. .workbuddy/memory, .codebuddy/memory",
      silentPresetsLabel: "Silent presets (comma-separated)",
      silentPresetsHint: "Under these agent presets the plugin goes fully invisible: no system-prompt or memory projection injection, memory tools hidden from the model, no logging, no memory sub-agent (the official minimal mode is the bare-benchmark preset). Default: minimal; leave empty to disable this rule. Switching presets takes effect in a new session.",
      userPathLabel: "User memory file",
      userPathHint: "Cross-project preferences, default ~/.deepseek-harness/MEMORY.md",
      wsDirLabel: "Workspace memory dir (fallback)",
      wsDirHint: "Used when no buddy dir exists, default .deepseek-harness/memory",
      userBudgetLabel: "User budget (chars)",
      userBudgetHint: "Length cap when the user-level MEMORY.md is injected via the E projection. This caps EACH file independently — it is not a total across all memory files.",
      wsBudgetLabel: "Workspace budget (chars)",
      wsBudgetHint: "Workspace-side injection cap, applied to each file independently: the project MEMORY.md and today's daily log are each clipped by this value (they do not compete). It is also the reorganize gate threshold and the per-block cap for memory_read. When several dirs exist (dsh + bridged buddy dirs), each dir injects its own copy.",
      reorgCooldownLabel: "Reorganize cooldown (days)",
      reorgCooldownHint: "Cooldown days between full reorganizes of the project MEMORY.md; combined with the 'over injection budget' gate (file larger than the workspace budget) both must pass for memory_reorganize. Default 7.",
      subagentLogBudgetLabel: "Sub-agent log feed budget (chars)",
      subagentLogBudgetHint: "Max chars of today's daily log fed back to the memory sub-agent; beyond this only the chapter TOC is fed and the sub-agent reads sections on demand. Default 20000.",
      subagentToolResultBudgetLabel: "Per-tool-result budget (chars)",
      subagentToolResultBudgetHint: "Cap for each tool result fed to the sub-agent; structured file, search, command and query results are compressed, with errors prioritized. Default 4000.",
      subagentTurnToolBudgetLabel: "Per-segment tool results budget (chars)",
      subagentTurnToolBudgetHint: "Total cap for tool results in one segment; ordinary successful results are omitted beyond the cap while preserving tool name, call association and status. Default 30000.",
      subagentTurnInputBudgetLabel: "Per-segment conversation budget (chars)",
      subagentTurnInputBudgetHint: "Conversation cap per segment, excluding system prompt, tool schemas and log feed. Larger ranges are split at complete event boundaries and committed segment by segment. Default 60000.",
      summaryModelLabel: "Model",
      summaryModelHint: "The model currently used by the memory sub-agent. Leave empty to reuse the current session's provider/model, or pin a cheap model (provider/model) to save tokens.",
      summaryModelReuse: "Reuse current session model",
      expand: "Expand",
      collapse: "Collapse",
      save: "Save",
      saving: "Saving…",
      discard: "Discard",
      unsaved: "Unsaved",
      overridden: "Overridden",
      reset: "Reset",
      readOnly: "Settings are read-only in this deployment.",
      saveFailed: "This deployment did not accept these values; they are kept for you to edit.",
      invalidNumber: "Enter a number; leave empty to use the default.",
      distillDebugLogLabel: "Distill debug log",
      distillDebugLogHint: "When on, writes all plugin diagnostics to .memory-palace/logs/<session-id>/ under the profile directory (no console output). info.log holds failure/skip traces and the subagent ledger; debug.log holds verbose detail. Off means zero output; troubleshooting only.",
      dev: "Developer",
      devDesc: "Distill debug log and timeout",
      distillTimeoutLabel: "Distill timeout (s)",
      distillTimeoutHint: "Timeout (in seconds) for a single memory sub-agent LLM call; on timeout it fails and degrades. Default 60s.",
      rulesScopeUser: "User-level (cross-project)",
      rulesScopeProject: "Project-level (workspace)",
      rulesPickWorkspace: "Pick a workspace…",
      rulesPickWorkspaceHint: "Pick a workspace from the dropdown first, then manage its project rules.",
      rulesEmpty: "No rule files yet.",
      rulesNoDesc: "(no description)",
      rulesWarn: "warning",
      rulesTruncated: "truncated",
      rulesEdit: "Edit",
      rulesDelete: "Delete",
      rulesNew: "New rule",
      rulesSave: "Save rule",
      rulesClose: "Close",
      rulesBadName: "Invalid name: must not be empty or contain path separators or :*?\"<>| characters.",
      rulesNamePlaceholder: "Rule name, e.g. coding-style",
      rulesNameHint: "Just the name — the plugin creates the .md file. The body starts with a frontmatter template; edit as needed.",
      rulesFrontmatterHint: "trigger=always_on|model_decision",
      rulesMigrateTitle: "Migrate legacy custom instructions",
      rulesMigrateHint: "A legacy user-commands.md was detected. Migrate it into a user-level rule in one click (the original file is kept as a backup).",
      rulesMigrate: "Migrate",
      rulesMigrating: "Migrating…",
      rulesMigrateDone: "Migrated into the user-level rule user-commands.md; the original file was kept as a backup.",
      rulesMigrateKept: "A user-level rule with the same name already exists; it was not overwritten. The legacy file was kept as a backup.",
      rulesMigrateNone: "No legacy custom instructions to migrate.",
      rulesEnabledLabel: "Enable rule injection",
      rulesEnabledHint: "When off, no rules block is injected and memory_read(scope:'rules') returns an empty notice; rule files remain manageable here.",
      reorgAliasLabel: "Reorganize memory",
      reorgAliasDesc: "Fully reorganize the project MEMORY.md (gated, with a confirmation dialog)",
      commandFailed: "Command did not run:",
      commandStarted: "Command submitted"
    };


    const FIELD_NUMERIC = new Set(["userBudgetChars", "workspaceBudgetChars", "summaryTimeoutMs", "reorgCooldownDays", "subagentLogBudget", "subagentToolResultBudgetChars", "subagentTurnToolBudgetChars", "subagentTurnInputBudgetChars", "rulesBudgetChars"]);
    const FIELD_BOOL = new Set(["bridgeBuddyMemory", "distillDebugLog", "dailyLogEnabled", "rulesEnabled"]);

    function projectDraft(snap) {
      const v = snap && snap.value ? snap.value : {};
      return {
        bridgeBuddyMemory: v.bridgeBuddyMemory === false ? "false" : "true",
        dailyLogEnabled: v.dailyLogEnabled === false ? "false" : "true",
        buddyWorkspaceMemoryDirs: Array.isArray(v.buddyWorkspaceMemoryDirs) ? v.buddyWorkspaceMemoryDirs.join(", ") : ".workbuddy/memory, .codebuddy/memory",
        // 静默预设名单（数组 ↔ 逗号串，与 buddyWorkspaceMemoryDirs 同款约定）
        silentPresets: Array.isArray(v.silentPresets) ? v.silentPresets.join(", ") : "minimal",
        userMemoryPath: v.userMemoryPath || "~/.deepseek-harness/MEMORY.md",
        workspaceMemoryDir: v.workspaceMemoryDir || ".deepseek-harness/memory",
        userBudgetChars: v.userBudgetChars != null ? String(v.userBudgetChars) : "8000",
        workspaceBudgetChars: v.workspaceBudgetChars != null ? String(v.workspaceBudgetChars) : "6000",
        distillDebugLog: v.distillDebugLog === false ? "false" : "true",
        summaryTimeoutMs: v.summaryTimeoutMs != null ? String(Math.round((Number(v.summaryTimeoutMs) || 0) / 1000)) : "60",
        summaryModel: v.summaryModel || "",
        reorgCooldownDays: v.reorgCooldownDays != null ? String(v.reorgCooldownDays) : "7",
        subagentLogBudget: v.subagentLogBudget != null ? String(v.subagentLogBudget) : "20000",
        subagentToolResultBudgetChars: v.subagentToolResultBudgetChars != null ? String(v.subagentToolResultBudgetChars) : "4000",
        subagentTurnToolBudgetChars: v.subagentTurnToolBudgetChars != null ? String(v.subagentTurnToolBudgetChars) : "30000",
        subagentTurnInputBudgetChars: v.subagentTurnInputBudgetChars != null ? String(v.subagentTurnInputBudgetChars) : "60000",
        rulesEnabled: v.rulesEnabled === false ? "false" : "true",
        rulesBudgetChars: v.rulesBudgetChars != null ? String(v.rulesBudgetChars) : "48000"
        // 自定义指令已整体移除（v1.9.0）：rules 文件真源走 apiRules*，不进配置节。
      };
    }

    function MemoryPalaceController(ctx) {
      this.ctx = ctx;
    }
    MemoryPalaceController.prototype.inject = function () {
      return {};
    };

    // 设置读写改走插件自有 route（/memory-palace/api）——dsh web 端 settingsScope 在
    // 非 loopback 连接下 persistence='memory'（set() no-op），apiproxy 又只暴露 allowlist namespace，
    // 设置页保存永远不落盘。同源 fetch 自己的 route 由服务端直写 settings-file，真正保存。
    async function apiGetFull() {
      const resp = await fetch("/memory-palace/api/settings.get", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const parsed = await resp.json().catch(() => null);
      if (!parsed || parsed.ok !== true) throw new Error(parsed?.error?.message ?? `HTTP ${resp.status}`);
      // 服务端 viewOf() 整体作为 value：{ value, user, revision }。
      const v = parsed.value || {};
      return { value: v.value || {}, user: v.user || {}, revision: v.revision };
    }

    async function apiUpdate(section, expectedRevision) {
      const resp = await fetch("/memory-palace/api/settings.update", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ section, ...(expectedRevision !== undefined ? { expectedRevision } : {}) }),
      });
      const parsed = await resp.json().catch(() => null);
      if (!parsed || parsed.ok !== true) throw new Error(parsed?.error?.message ?? `HTTP ${resp.status}`);
      const v = parsed.value || {};
      return { value: v.value || {}, user: v.user || {}, revision: v.revision };
    }

    // rules：不属于配置节，真源是用户级/项目级 rules/ 目录的 Markdown 文件。
    async function apiRulesCall(method, payload) {
      const resp = await fetch(`/memory-palace/api/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload || {}),
      });
      const parsed = await resp.json().catch(() => null);
      if (!parsed || parsed.ok !== true) throw new Error(parsed?.error?.message ?? `HTTP ${resp.status}`);
      return parsed.value;
    }
    const apiRulesList = (scope, cwd) => apiRulesCall("rules.list", { scope, ...(cwd ? { cwd } : {}) });
    const apiRulesGet = (scope, cwd, name) => apiRulesCall("rules.get", { scope, ...(cwd ? { cwd } : {}), name });
    const apiRulesSave = (scope, cwd, name, text) => apiRulesCall("rules.save", { scope, ...(cwd ? { cwd } : {}), name, text });
    const apiRulesDelete = (scope, cwd, name) => apiRulesCall("rules.delete", { scope, ...(cwd ? { cwd } : {}), name });
    const apiRulesWorkspaces = () => apiRulesCall("rules.workspaces");
    const apiRulesMigrateProbe = () => apiRulesCall("rules.migrateProbe");
    const apiRulesMigrate = () => apiRulesCall("rules.migrate");


    // 模型枚举读部署级模型目录。该能力现由 remote.models.catalog() 提供；
    // 更早的宿主只有 remote.session.modelCatalog()，故两路探测后回退。
    // remote.models 是独立 cordis 服务且旧宿主没有，不写进 inject（否则旧宿主永久 pending），
    // 改用 ctx.get 运行时探测。键名保留点号：0.4 起 cordis 会把服务键点号归一化为冒号，
    // 点号在两代宿主都可用。两路响应都按 { ok, value } 包裹，value.groups[].models[].id/name 同形。
    // 服务缺席 / 非 ok / 异常一律降级为空列表，下拉只剩「复用当前会话模型」，UX 不变。
    async function fetchModelOptions(ctx) {
      try {
        const remote = ctx && ctx.remote;
        const modelsRemote = typeof ctx?.get === "function" ? ctx.get("remote.models") : undefined;
        const catalogOf = modelsRemote && typeof modelsRemote.catalog === "function" ? modelsRemote : undefined;
        const legacyOf = remote && remote.session && typeof remote.session.modelCatalog === "function" ? remote.session : undefined;
        if (!catalogOf && !legacyOf) return [];
        const response = catalogOf ? await catalogOf.catalog() : await legacyOf.modelCatalog();
        if (!response || !response.ok || !response.value) return [];
        const opts = [];
        for (const g of response.value.groups || []) {
          for (const m of (g && g.models) || []) {
            // m.id 已含 provider 前缀（如 nvidia/nemotron-3-ultra-550b-a55b），直接用，避免重复拼接
            opts.push({ value: m.id, label: (g.name || g.id) + " / " + (m.name || m.id) });
          }
        }
        return opts;
      } catch (e) {
        return [];
      }
    }

    function MemoryPalaceSection(props) {
      const { t, fetchModels } = props;
      const [remote, setRemote] = react.useState({ value: null, user: {}, revision: undefined, loaded: false });
      const [draft, setDraft] = react.useState(() => projectDraft({ value: null }));
      const [dirty, setDirty] = react.useState(false);
      // rules 不属于配置节：独立状态，真源是用户级/项目级 rules/ 目录的 Markdown 文件。
      // scope 切换 + 工作区选择（项目级）；列表/编辑/新建/删除均走自有 route 即时落盘。
      const [rulesScope, setRulesScope] = react.useState("user");
      const [rulesCwd, setRulesCwd] = react.useState("");
      const [workspaces, setWorkspaces] = react.useState([]);
      const [rulesList, setRulesList] = react.useState({ dir: "", rules: [] });
      const [rulesError, setRulesError] = react.useState("");
      // editor: null = 未编辑；{ name, text, saved, isNew } —— saved 供「放弃」还原。
      const [ruleEditor, setRuleEditor] = react.useState(null);
      const [ruleBusy, setRuleBusy] = react.useState(false);
      // 旧自定义指令迁移：probe 探查可迁移性（用户级才显示按钮），migrate 手动执行。
      const [legacyProbe, setLegacyProbe] = react.useState({ available: false });
      const [migrateBusy, setMigrateBusy] = react.useState(false);
      const [migrateMsg, setMigrateMsg] = react.useState("");
      const [saving, setSaving] = react.useState(false);
      const [failed, setFailed] = react.useState(false);
      const [validation, setValidation] = react.useState(null);
      const [modelOptions, setModelOptions] = react.useState([]);
      // 折叠卡片的展开态（key → bool）。照抄宿主 ui-settings-plugins/PluginCard
      // 的语义 —— 纯前端临时状态、**不持久化**：「用户打开哪张卡」是一次阅读手势，不是配置。
      const [openCards, setOpenCards] = react.useState({});

      // 初始加载（从自有 route 读真实值）。rules 列表按 scope/cwd 独立拉取。
      react.useEffect(() => {
        let alive = true;
        (async () => {
          try {
            const full = await apiGetFull();
            if (alive) {
              setRemote({ value: full.value, user: full.user, revision: full.revision, loaded: true });
              setDraft(projectDraft({ value: full.value }));
            }
          } catch (e) {
            if (alive) setRemote((r) => ({ ...r, loaded: true }));
          }
        })();
        return () => { alive = false; };
      }, []);

      // 工作区下拉数据（宿主注册表 → sessionQuery 兜底 → 空列表，UI 提示先选工作区）。
      react.useEffect(() => {
        let alive = true;
        (async () => {
          try {
            const list = await apiRulesWorkspaces();
            if (alive) setWorkspaces(Array.isArray(list) ? list : []);
          } catch (e) { /* 缺席保持空列表，UI 提示先选工作区 */ }
        })();
        return () => { alive = false; };
      }, []);

      // rules 列表：scope/cwd 变化即重拉；project 未选工作区时不拉。
      react.useEffect(() => {
        let alive = true;
        if (rulesScope === "project" && !rulesCwd.trim()) {
          setRulesList({ dir: "", rules: [] });
          return () => { alive = false; };
        }
        (async () => {
          try {
            const list = await apiRulesList(rulesScope, rulesScope === "project" ? rulesCwd.trim() : undefined);
            if (alive) { setRulesList(list || { dir: "", rules: [] }); setRulesError(""); }
          } catch (e) {
            if (alive) setRulesError(String(e?.message ?? e));
          }
        })();
        return () => { alive = false; };
      }, [rulesScope, rulesCwd]);

      // 旧自定义指令探查：用户级 scope 下探一次（按钮显隐判据）；切回用户级重探。
      react.useEffect(() => {
        let alive = true;
        if (rulesScope !== "user") { setLegacyProbe({ available: false }); return () => { alive = false; }; }
        (async () => {
          try {
            const p = await apiRulesMigrateProbe();
            if (alive) setLegacyProbe(p && p.available ? p : { available: false });
          } catch (e) { if (alive) setLegacyProbe({ available: false }); }
        })();
        return () => { alive = false; };
      }, [rulesScope]);

      // 外部变更后校准 draft（仅未编辑时）。
      react.useEffect(() => {
        if (remote.loaded && remote.value && !dirty) setDraft(projectDraft(remote));
      }, [remote, dirty]);

      react.useEffect(() => {
        let alive = true;
        (async () => {
          try {
            const opts = await (fetchModels && fetchModels());
            if (alive) setModelOptions(Array.isArray(opts) ? opts : []);
          } catch (e) {
            /* 枚举失败：保持空列表，下拉只剩「复用当前会话模型」 */
          }
        })();
        return () => { alive = false; };
      }, []);

      react.useEffect(() => {
        if (remote.loaded && remote.value && !dirty) setDraft(projectDraft(remote));
      }, [remote, dirty]);

      const disabled = !remote.loaded || saving;

      function edit(field, text) {
        setDraft((d) => ({ ...d, [field]: text }));
        setDirty(true);
        setFailed(false);
        if (FIELD_NUMERIC.has(field)) {
          const valid = text === "" || (Number.isFinite(Number(text)) && String(Number(text)) === text.trim());
          setValidation((v) => (valid ? null : field));
        }
      }

      function resetField(field) {
        setDraft((d) => ({ ...d, [field]: projectDraft(remote)[field] }));
        setDirty(true);
        setFailed(false);
        if (FIELD_NUMERIC.has(field)) setValidation((v) => (v === field ? null : v));
      }

      // ---- rules 卡片操作（即时落盘，独立于配置节的保存/放弃）----
      const rulesCwdEffective = rulesScope === "project" ? rulesCwd.trim() : undefined;
      async function refreshRules() {
        try {
          const list = await apiRulesList(rulesScope, rulesCwdEffective);
          setRulesList(list || { dir: "", rules: [] });
          setRulesError("");
        } catch (e) { setRulesError(String(e?.message ?? e)); }
      }
      async function openRule(name) {
        setRuleBusy(true);
        try {
          const got = await apiRulesGet(rulesScope, rulesCwdEffective, name);
          setRuleEditor({ name, text: got.text, saved: got.text, isNew: false });
        } catch (e) { setRulesError(String(e?.message ?? e)); }
        finally { setRuleBusy(false); }
      }
      // 新建规则：用户只填名称（不含扩展名），.md 由插件补；frontmatter 模板作为初始正文。
      const RULE_TEMPLATE = "---\ntrigger: always_on\ndescription: \n---\n\n";
      function newRule() {
        setRuleEditor({ name: "", text: RULE_TEMPLATE, saved: RULE_TEMPLATE, isNew: true });
      }
      async function saveRule() {
        if (!ruleEditor) return;
        const base = ruleEditor.name.trim().replace(/\.md$/i, "");
        if (!base || /[/\\:*?"<>|]/.test(base) || base.includes("..")) {
          setRulesError(t("rulesBadName"));
          return;
        }
        const name = base + ".md";
        setRuleBusy(true);
        try {
          await apiRulesSave(rulesScope, rulesCwdEffective, name, ruleEditor.text);
          setRuleEditor(null);
          await refreshRules();
        } catch (e) { setRulesError(String(e?.message ?? e)); }
        finally { setRuleBusy(false); }
      }
      async function deleteRule(name) {
        setRuleBusy(true);
        try {
          await apiRulesDelete(rulesScope, rulesCwdEffective, name);
          if (ruleEditor && ruleEditor.name === name) setRuleEditor(null);
          await refreshRules();
        } catch (e) { setRulesError(String(e?.message ?? e)); }
        finally { setRuleBusy(false); }
      }
      // 手动迁移旧自定义指令（复用装配期同一服务端函数）：成功后刷新列表 + 重探（按钮应消失）。
      async function migrateLegacy() {
        setMigrateBusy(true);
        setMigrateMsg("");
        try {
          const r = await apiRulesMigrate();
          if (r && (r.status === "migrated" || r.status === "kept-existing")) {
            setMigrateMsg(r.status === "migrated" ? t("rulesMigrateDone") : t("rulesMigrateKept"));
            await refreshRules();
            const p = await apiRulesMigrateProbe();
            setLegacyProbe(p && p.available ? p : { available: false });
          } else {
            setMigrateMsg(t("rulesMigrateNone"));
            setLegacyProbe({ available: false });
          }
        } catch (e) { setRulesError(String(e?.message ?? e)); }
        finally { setMigrateBusy(false); }
      }

      async function save() {
        setSaving(true);
        setFailed(false);
        try {
          // 整节替换（replace 语义）：空值字段省略 → 自动回退 base/schema 默认。
          const section = {};
          for (const field of Object.keys(draft)) {
            const text = draft[field].trim();
            if (FIELD_BOOL.has(field)) {
              section[field] = text === "true";
            } else if (FIELD_NUMERIC.has(field)) {
              if (text !== "") {
                const n = Number(text);
                section[field] = field === "summaryTimeoutMs" ? n * 1000 : n;
              }
            } else if (field === "buddyWorkspaceMemoryDirs") {
              section[field] = text.split(",").map((s) => s.trim()).filter(Boolean);
            } else if (field === "silentPresets") {
              // 数组型配置（同 buddyWorkspaceMemoryDirs）。空串 → 空数组 = 关闭该机制。
              section[field] = text.split(",").map((s) => s.trim()).filter(Boolean);
            } else {
              if (text !== "") section[field] = text;
            }
          }
          const full = await apiUpdate(section, remote.revision);
          // 保存成功后同步 remote（真实返回值），保留当前 draft（= 用户保存的目标值）。
          setRemote({ value: full.value, user: full.user, revision: full.revision, loaded: true });
          setDirty(false);
          // 保存完成 = 这一轮编辑动作结束 → 收起全部卡片回到总览态（对齐宿主 PluginCard 行为）。
          setOpenCards({});
        } catch (e) {
          setFailed(true);
        } finally {
          setSaving(false);
        }
      }

      function discard() {
        setDraft(projectDraft(remote));
        setDirty(false);
        setRuleEditor((ed) => (ed ? { ...ed, text: ed.saved } : ed));
        setFailed(false);
        setValidation(null);
      }

      const h = react.createElement;

      const userLayer = remote.user && typeof remote.user === "object" ? remote.user : {};
      const isOverridden = (field) => field in userLayer;

      // 左侧文字容器：min-width:0 + flexShrink:1 让长描述正常换行收缩，不再撑爆 flex 把 checkbox 挤变形。
      const toggleLabelBoxStyle = { flexShrink: 1, minWidth: 0 };
      const toggle = (label, hint, field, disabledOverride) =>
        h("div", { style: toggleStyle }, [
          h("div", { style: toggleLabelBoxStyle }, [
            h("p", { style: { ...labelStyle, margin: 0 } }, label),
            h("p", { style: hintStyle }, hint)
          ]),
          h("input", {
            type: "checkbox",
            checked: draft[field] === "true",
            disabled: disabled || disabledOverride,
            style: checkboxStyle,
            onChange: (e) => edit(field, e.target.checked ? "true" : "false")
          })
        ]);

      // dirtyNow：该行自己的「未保存」判据（默认跟随整节 dirty）。
      // 独立落盘的内容（如规则文件）与配置节的 dirty 不同步，可单独传。
      const row = (label, hint, control, field, dirtyNow) => h("div", { style: fieldStyle }, [
        h("div", { style: headStyle }, [
          h("label", { style: labelStyle }, label),
          (dirtyNow === undefined ? dirty : dirtyNow) && field
            ? h("span", { style: mutedBadgeStyle }, t("unsaved")) : null,
          !(dirtyNow === undefined ? dirty : dirtyNow) && field && isOverridden(field)
            ? h("span", { style: badgeStyle }, t("overridden")) : null
        ]),
        control,
        hint ? h("p", { style: hintStyle }, hint) : null
      ]);

      const inputStyle = {
        boxSizing: "border-box",
        width: "100%",
        border: "1px solid var(--dsw-alias-border-l2, #e5e7eb)",
        background: "var(--dsw-alias-bg-layer-3, #fafafa)",
        height: "34px",
        font: "inherit",
        color: "var(--dsw-alias-label-primary, #1f2329)",
        borderRadius: "8px",
        padding: "0 12px",
        fontSize: "13px",
        lineHeight: "1.5"
      };
      const selectStyle = {
        ...inputStyle,
        height: "34px",
        appearance: "none",
        WebkitAppearance: "none",
        backgroundImage: "url(data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12' fill='none'%3E%3Cpath d='M3 4.5L6 7.5L9 4.5' stroke='%2381858C' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E)",
        backgroundPosition: "right 12px center",
        backgroundRepeat: "no-repeat",
        backgroundSize: "12px 12px",
        paddingRight: "32px"
      };
      // dsh 原生下拉触发器：逐值对齐宿主「会话默认权限」选择器
      // （ui-permission-presets/PermissionRow.module.css 的 .selector）——
      // 无边框胶囊、bg-module-platform 底、radius-md 圆角、36px 高、chevron 收尾；
      // 弹出列表用宿主原生 Menu 组件（portal + 选中勾 + 键盘导航），不是浏览器原生 select。
      const nativeTriggerStyle = {
        display: "inline-flex",
        alignItems: "center",
        gap: "12px",
        height: "36px",
        padding: "0 14px",
        border: "none",
        borderRadius: "var(--dsw-radius-md, 8px)",
        background: "var(--dsw-alias-bg-module-platform, #f2f3f5)",
        font: "inherit",
        fontSize: "14px",
        lineHeight: "22px",
        color: "var(--dsw-alias-label-primary, #1f2329)",
        cursor: "pointer",
        maxWidth: "100%"
      };
      const triggerLabelStyle = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
      // 原生下拉封装：Menu（宿主 primitives）+ 胶囊触发器。open 态本组件自管。
      function NativeSelect({ value, items, onSelect, placeholder, disabled, flex }) {
        const [open, setOpen] = react.useState(false);
        const current = items.find((it) => it.id === value);
        const label = current ? current.label : (placeholder || "");
        return h(Menu, {
          open,
          items,
          selectedId: value || undefined,
          onSelect: (id) => { setOpen(false); onSelect(id); },
          onClose: () => setOpen(false),
          align: "start",
          portal: true,
          minWidthFromAnchor: true,
          anchor: h("button", {
            type: "button",
            style: { ...nativeTriggerStyle, ...(flex ? { flex: 1, minWidth: "200px" } : {}) },
            "aria-haspopup": "menu",
            "aria-expanded": open,
            disabled,
            onClick: () => setOpen((v) => !v)
          }, [
            h("span", { style: triggerLabelStyle }, label),
            h(ChevronDown, { style: { flex: "none", transform: open ? "rotate(180deg)" : "none", transition: "transform 120ms ease" } })
          ])
        });
      }
      const checkboxStyle = {
        width: "18px",
        height: "18px",
        margin: "0",
        accentColor: "var(--dsw-alias-brand-primary, #4b5bff)",
        // 锁死：不被 flex 长描述挤压缩（flex-shrink 默认 1 会在布局阶段无视 width/!important）。
        flexShrink: 0,
        flexGrow: 0,
        alignSelf: "center"
      };
      const toggleStyle = {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        padding: "12px 0",
        borderTop: "1px solid var(--dsw-alias-border-l2, #e5e7eb)"
      };

      // ---- ：折叠卡片样式 —— 逐值照抄宿主 ui-settings-plugins 的 PluginCard.module.css ----
      // 竖向「name 叠在 description 上」的卡片宿主无可复用组件（它导出的 DisclosureRow 是横向 24px
      // 紧凑行，布局不同，宿主 README 亦明确区分二者），故手写；chevron 用 data URI 内联 SVG
      // （本项目 client 只能 require("react")，不引宿主图标包）。
      const cardStyle = {
        border: "0.5px solid var(--dsw-alias-border-l4, #e5e7eb)",
        // ⚠️ 必须显式写 borderColor：展开/收起靠 React diff 增删 cardOpenStyle 的 borderColor。
        // 若只依赖 shorthand 的颜色，open 态写入的 borderColor 被移除后，CSSOM 中 border-color
        // 声明随之删除 → 回退 UA 初始值 currentColor（文字色，近黑）→ 收起后边框变黑（真机 bug）。
        borderColor: "var(--dsw-alias-border-l4, #e5e7eb)",
        borderRadius: "16px",
        marginBottom: "12px",
        background: "var(--dsw-alias-bg-layer-3, #fafafa)",
        overflow: "hidden"
      };
      const cardOpenStyle = {
        ...cardStyle,
        background: "var(--dsw-alias-bg-layer-2, #ffffff)",
        borderColor: "var(--dsw-alias-label-dimmed, #c9ced6)"
      };
      const cardHeaderStyle = {
        display: "flex",
        alignItems: "center",
        gap: "12px",
        width: "100%",
        padding: "14px 16px",
        appearance: "none",
        WebkitAppearance: "none",
        border: "0",
        background: "none",
        font: "inherit",
        textAlign: "left",
        cursor: "pointer"
      };
      const cardHeadTextStyle = { flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" };
      const cardNameStyle = {
        fontSize: "15px",
        fontWeight: "600",
        lineHeight: "1.4",
        color: "var(--dsw-alias-label-primary, #1f2329)"
      };
      const cardDescStyle = {
        fontSize: "13px",
        lineHeight: "1.5",
        color: "var(--dsw-alias-label-tertiary, #8a919f)"
      };
      const cardBodyStyle = {
        borderTop: "0.5px solid var(--dsw-alias-border-l2, #e5e7eb)",
        margin: "0 16px",
        paddingBottom: "8px"
      };
      const chevronStyle = {
        flexShrink: 0,
        width: "14px",
        height: "14px",
        backgroundImage:
          "url(data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 14 14' fill='none'%3E%3Cpath d='M3.5 5.25L7 8.75L10.5 5.25' stroke='%2381858C' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E)",
        backgroundRepeat: "no-repeat",
        backgroundPosition: "center",
        backgroundSize: "14px 14px",
        transition: "transform .16s"
      };
      const sectionStyle = {
        maxWidth: "760px",
        color: "var(--dsw-alias-label-primary, #1f2329)",
        display: "flex",
        flexDirection: "column",
        gap: "12px"
      };
      const headingStyle = { margin: 0, fontSize: "18px", fontWeight: "600" };
      const introStyle = { color: "var(--dsw-alias-label-tertiary, #8a919f)", margin: 0, fontSize: "13px" };
      const actionsStyle = { display: "flex", gap: "8px", alignItems: "center" };
      const btnPrimary = {
        border: "1px solid var(--dsw-alias-border-l2, #e5e7eb)",
        background: "var(--dsw-alias-bg-module-platform, #f2f3f5)",
        color: "var(--dsw-alias-label-primary, #1f2329)",
        borderRadius: "8px",
        padding: "6px 14px",
        fontSize: "13px",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.5 : 1
      };
      const btnAccent = {
        border: "1px solid var(--dsw-alias-brand-primary, #4b5bff)",
        background: "var(--dsw-alias-brand-primary, #4b5bff)",
        color: "var(--dsw-alias-label-primary-foreground, #fff)",
        borderRadius: "8px",
        padding: "6px 14px",
        fontSize: "13px",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.5 : 1
      };
      const fieldStyle = {
        display: "flex",
        flexDirection: "column",
        gap: "6px",
        padding: "12px 0",
        borderTop: "1px solid var(--dsw-alias-border-l2, #e5e7eb)"
      };
      const headStyle = { display: "flex", alignItems: "center", gap: "8px" };
      const labelStyle = {
        minWidth: "0",
        color: "var(--dsw-alias-label-primary, #1f2329)",
        flex: 1,
        fontSize: "13px",
        fontWeight: "500",
        lineHeight: "1.5"
      };
      const badgeStyle = {
        whiteSpace: "nowrap",
        background: "var(--dsw-alias-bg-module-platform, #f2f3f5)",
        color: "var(--dsw-alias-label-secondary, #6b7280)",
        borderRadius: "999px",
        padding: "1px 8px",
        fontSize: "11px",
        fontWeight: "500",
        lineHeight: "17px"
      };
      const mutedBadgeStyle = {
        whiteSpace: "nowrap",
        color: "var(--dsw-alias-label-tertiary, #8a919f)",
        borderRadius: "999px",
        padding: "1px 8px",
        fontSize: "11px",
        lineHeight: "17px"
      };
      const hintStyle = { color: "var(--dsw-alias-label-tertiary, #8a919f)", margin: 0, fontSize: "12px", lineHeight: "1.5" };
      const errStyle = { color: "var(--dsw-alias-label-error, #d54941)", margin: 0, fontSize: "12px", lineHeight: "1.5" };

      const toggleCard = (key) => setOpenCards((o) => ({ ...o, [key]: !o[key] }));
      // 折叠卡片：header 自身是 button（整行可点 + aria-expanded + aria-label），body 仅在展开时渲染。
      const card = (key, title, desc, children) =>
        h("div", { style: openCards[key] ? cardOpenStyle : cardStyle }, [
          h("button", {
            type: "button",
            className: "mp-card-header",
            "aria-expanded": openCards[key] ? "true" : "false",
            "aria-label": `${t(openCards[key] ? "collapse" : "expand")}: ${title}`,
            style: cardHeaderStyle,
            onClick: () => toggleCard(key)
          }, [
            h("span", { style: cardHeadTextStyle }, [
              h("span", { style: cardNameStyle }, title),
              h("span", { style: cardDescStyle }, desc)
            ]),
            h("span", { style: openCards[key] ? { ...chevronStyle, transform: "rotate(180deg)" } : chevronStyle })
          ]),
          openCards[key] ? h("div", { className: "mp-card-body", style: cardBodyStyle }, children) : null
        ]);

      const num = (field) => ({
        type: "text",
        inputMode: "numeric",
        value: draft[field],
        disabled,
        style: { ...inputStyle, borderColor: validation === field ? "var(--dsw-alias-label-error, #d54941)" : "var(--dsw-alias-border-l2, #e5e7eb)" },
        onChange: (e) => edit(field, e.target.value)
      });

      return h("div", { className: "memory-palace-settings", style: sectionStyle }, [
        // 强制覆盖宿主 Webview 全局样式对原生 checkbox 尺寸的覆盖（内联 style 可能不敌全局 CSS）。
        h("style", null,
          ".memory-palace-settings input[type=checkbox]{width:18px!important;height:18px!important;margin:0;flex-shrink:0!important;cursor:pointer;}" +
          // 展开区首条元素自带 borderTop（row/toggle 共用该样式），会与
          // .mp-card-body 的 border-top 叠成双线 → 去掉首条的边框与上内边距。
          ".memory-palace-settings .mp-card-body > *:first-child{border-top:0!important;padding-top:0!important;}" +
          ".memory-palace-settings .mp-card-header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4b5bff);outline-offset:-2px;border-radius:16px;}"
        ),
        h("div", { style: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" } }, [
          h("div", null, [
            h("h3", { style: headingStyle }, t("title")),
            h("p", { style: introStyle }, t("intro"))
          ]),
          h("div", { style: actionsStyle }, [
            h("button", { type: "button", style: btnPrimary, disabled, onClick: discard }, t("discard")),
            h("button", { type: "button", style: btnAccent, disabled, onClick: save }, saving ? t("saving") : t("save"))
          ])
        ]),
        failed ? h("p", { style: errStyle }, t("saveFailed")) : null,
        card("core", t("core"), t("coreDesc"), [
          h("div", { style: toggleStyle }, [
            h("div", { style: { flexShrink: 1, minWidth: 0 } }, [
              h("p", { style: { ...labelStyle, margin: 0 } }, t("bridgeLabel")),
              h("p", { style: hintStyle }, t("bridgeHint"))
            ]),
            h("input", {
              type: "checkbox",
              checked: draft.bridgeBuddyMemory === "true",
              disabled,
              style: checkboxStyle,
              onChange: (e) => edit("bridgeBuddyMemory", e.target.checked ? "true" : "false")
            })
          ]),
          row(t("dirsLabel"), t("dirsHint"),
            h("input", {
              ...num("buddyWorkspaceMemoryDirs"),
              type: "text",
              placeholder: ".workbuddy/memory, .codebuddy/memory"
            }), "buddyWorkspaceMemoryDirs"),
          // 静默预设（极简模式等）。命中后本插件在该会话整体隐身（提示词/投影/工具/写入/子代理）。
          // 用普通文本输入（非 num —— 这里填的是预设 id 列表，不是数字）。
          row(t("silentPresetsLabel"), t("silentPresetsHint"),
            h("input", {
              type: "text",
              value: draft.silentPresets,
              disabled,
              style: { ...inputStyle, borderColor: "var(--dsw-alias-border-l2, #e5e7eb)" },
              placeholder: "minimal",
              onChange: (e) => edit("silentPresets", e.target.value)
            }), "silentPresets")
        ]),
        // rules 规则管理。真源 = 用户级/项目级 rules/ 目录（跟随记忆配置派生，不进配置节）；
        // always_on 全文 / model_decision 索引经 system prompt 注入。规则只能人写，agent 只消费。
        card("rules", t("rules"), t("rulesDesc"), [
          // scope 切换 + 工作区选择（项目级）——宿主原生 Menu 下拉（同「会话默认权限」）
          h("div", { style: { display: "flex", gap: "8px", alignItems: "center", padding: "12px 0", flexWrap: "wrap" } }, [
            h(NativeSelect, {
              value: rulesScope,
              items: [
                { id: "user", label: t("rulesScopeUser") },
                { id: "project", label: t("rulesScopeProject") }
              ],
              onSelect: (id) => { setRulesScope(id); setRuleEditor(null); setRulesError(""); }
            }),
            rulesScope === "project" ? h(NativeSelect, {
              value: workspaces.some((w) => w.path === rulesCwd) ? rulesCwd : "",
              placeholder: t("rulesPickWorkspace"),
              flex: true,
              items: workspaces.map((w) => ({ id: w.path, label: w.title })),
              onSelect: (id) => { setRulesCwd(id); setRuleEditor(null); }
            }) : null
          ]),
          // 项目级未选工作区：只提示从下拉选择，不提供手输路径。
          rulesScope === "project" && !rulesCwd.trim()
            ? h("p", { style: hintStyle }, t("rulesPickWorkspaceHint")) : null,
          // 用户级：探查到旧自定义指令可迁移时显示手动迁移按钮（软链开发态自动迁移时机不可控的兜底）。
          rulesScope === "user" && legacyProbe.available
            ? h("div", { style: { ...toggleStyle, gap: "8px" } }, [
                h("div", { style: { flex: 1, minWidth: 0 } }, [
                  h("p", { style: { ...labelStyle, margin: 0 } }, t("rulesMigrateTitle")),
                  h("p", { style: hintStyle }, t("rulesMigrateHint"))
                ]),
                h("button", { type: "button", style: btnAccent, disabled: migrateBusy, onClick: migrateLegacy },
                  migrateBusy ? t("rulesMigrating") : t("rulesMigrate"))
              ])
            : null,
          migrateMsg ? h("p", { style: hintStyle }, migrateMsg) : null,
          rulesError ? h("p", { style: errStyle }, rulesError) : null,
          // 规则列表
          h("div", null, (rulesList.rules || []).map((r) =>
            h("div", { key: r.name, style: { ...toggleStyle, gap: "8px" } }, [
              h("div", { style: { flex: 1, minWidth: 0 } }, [
                h("p", { style: { ...labelStyle, margin: 0 } }, [
                  r.name,
                  h("span", { style: { ...badgeStyle, marginLeft: "8px" } }, r.trigger),
                  (r.warnings || []).length ? h("span", { style: { ...badgeStyle, marginLeft: "4px", color: "var(--dsw-alias-label-error, #d54941)" } }, t("rulesWarn")) : null
                ]),
                h("p", { style: hintStyle }, (r.description || t("rulesNoDesc")) + " · " + r.size + " B" + (r.truncated ? " · " + t("rulesTruncated") : "")),
                (r.warnings || []).map((w, i) => h("p", { key: i, style: errStyle }, w))
              ]),
              h("button", { type: "button", style: btnPrimary, disabled: ruleBusy, onClick: () => openRule(r.name) }, t("rulesEdit")),
              h("button", { type: "button", style: btnPrimary, disabled: ruleBusy, onClick: () => deleteRule(r.name) }, t("rulesDelete"))
            ])
          )),
          (rulesList.rules || []).length === 0 ? h("p", { style: hintStyle }, t("rulesEmpty")) : null,
          // 编辑器（新建 / 编辑）
          ruleEditor ? h("div", { style: fieldStyle }, [
            h("div", { style: headStyle }, [
              h("label", { style: labelStyle }, ruleEditor.isNew ? t("rulesNew") : t("rulesEdit") + ": " + ruleEditor.name),
              ruleEditor.text !== ruleEditor.saved ? h("span", { style: mutedBadgeStyle }, t("unsaved")) : null
            ]),
            ruleEditor.isNew ? h("input", {
              type: "text",
              value: ruleEditor.name,
              placeholder: t("rulesNamePlaceholder"),
              style: inputStyle,
              onChange: (e) => setRuleEditor((ed) => ({ ...ed, name: e.target.value }))
            }) : null,
            ruleEditor.isNew ? h("p", { style: hintStyle }, t("rulesNameHint")) : null,
            h("textarea", {
              value: ruleEditor.text,
              rows: 10,
              style: { ...inputStyle, height: "auto", minHeight: "160px", padding: "10px 12px", lineHeight: "1.6", resize: "vertical", fontFamily: "monospace" },
              onChange: (e) => setRuleEditor((ed) => ({ ...ed, text: e.target.value }))
            }),
            h("p", { style: hintStyle }, t("rulesFrontmatterHint")),
            h("div", { style: actionsStyle }, [
              h("button", { type: "button", style: btnAccent, disabled: ruleBusy, onClick: saveRule }, t("rulesSave")),
              h("button", { type: "button", style: btnPrimary, disabled: ruleBusy, onClick: () => setRuleEditor(null) }, t("rulesClose"))
            ])
          ]) : h("div", { style: { padding: "12px 0" } }, [
            h("button", {
              type: "button", style: btnPrimary,
              disabled: ruleBusy || (rulesScope === "project" && !rulesCwd.trim()),
              onClick: newRule
            }, t("rulesNew"))
          ]),
          // 注入开关（属配置节，随整节保存）。
          // rulesBudgetChars 不进 UI（平铺键，经 profile patch 调整）；保存时原值透传防 replace 抹掉。
          toggle(t("rulesEnabledLabel"), t("rulesEnabledHint"), "rulesEnabled")
        ]),
        card("smartSummary", t("smartSummary"), t("smartSummaryDesc"), [
          toggle(t("dailyLogEnabledLabel"), t("dailyLogEnabledHint"), "dailyLogEnabled"),
          h("div", null, [
            row(t("reorgCooldownLabel"), t("reorgCooldownHint"), h("input", num("reorgCooldownDays")), "reorgCooldownDays"),
            row(t("subagentLogBudgetLabel"), t("subagentLogBudgetHint"), h("input", num("subagentLogBudget")), "subagentLogBudget"),
            row(t("subagentToolResultBudgetLabel"), t("subagentToolResultBudgetHint"), h("input", num("subagentToolResultBudgetChars")), "subagentToolResultBudgetChars"),
            row(t("subagentTurnToolBudgetLabel"), t("subagentTurnToolBudgetHint"), h("input", num("subagentTurnToolBudgetChars")), "subagentTurnToolBudgetChars"),
            row(t("subagentTurnInputBudgetLabel"), t("subagentTurnInputBudgetHint"), h("input", num("subagentTurnInputBudgetChars")), "subagentTurnInputBudgetChars")
          ]),
          // ---- 蒸馏/模型参数常显 ----
          // 本组只剩 summaryModel（记忆子代理模型）——「蒸馏会话」「蒸馏项目记忆」及其
          // 输出预算项已随这两个功能整体移除。
          h("div", null, [
            row(t("summaryModelLabel"), t("summaryModelHint"),
              h("select", {
                // 已存储值不在下拉选项内（如旧版双前缀脏数据）→ 归零为「复用当前会话模型」，
                // 避免 select 显示悬空值、保存时又把脏值写回 profile 条目 config。
                value: modelOptions.some((o) => o.value === draft.summaryModel) ? draft.summaryModel : "",
                disabled,
                style: selectStyle,
                onChange: (e) => edit("summaryModel", e.target.value)
              }, [
                h("option", { value: "" }, t("summaryModelReuse")),
                ...modelOptions.map((o) => h("option", { value: o.value }, o.label))
              ]), "summaryModel")
          ])
        ]),
        card("storage", t("storage"), t("storageDesc"), [
          row(t("userPathLabel"), t("userPathHint"), h("input", { ...num("userMemoryPath"), type: "text" }), "userMemoryPath"),
          row(t("wsDirLabel"), t("wsDirHint"), h("input", { ...num("workspaceMemoryDir"), type: "text" }), "workspaceMemoryDir"),
          // ---- 日志保留天数配置已删除 —— 日志由记忆子代理维护、永不过期不删 ----
          row(t("userBudgetLabel"), t("userBudgetHint"), h("input", num("userBudgetChars")), "userBudgetChars"),
          row(t("wsBudgetLabel"), t("wsBudgetHint"), h("input", num("workspaceBudgetChars")), "workspaceBudgetChars")
        ]),
        card("dev", t("dev"), t("devDesc"), [
          row(t("distillTimeoutLabel"), t("distillTimeoutHint"), h("input", num("summaryTimeoutMs")), "summaryTimeoutMs"),
          toggle(t("distillDebugLogLabel"), t("distillDebugLogHint"), "distillDebugLog")
        ])
      ]);
    }


    // ---- 星标资产：设置面板「记忆」nav 星标----
    // sparkle-twinkle.svg 内联（client 侧只能 require("react")、不能按包内路径取资源；该文件也不在
    // package.json files 数组内，不随 npm 分发——files 里只多列了 assets/memory-icon.svg 供宿主插件面板读取）。
    // 类名/渐变 id 加 mpd- 前缀防全局冲突；twinkle 动画 keyframes 由注入的样式表提供。
    const SPARKLE_SVG =
      '<svg width="14" height="14" viewBox="0 0 11 10" fill="none" xmlns="http://www.w3.org/2000/svg">' +
      '<defs><linearGradient id="mpd-grad-1" x1="0" y1="3" x2="7" y2="10" gradientUnits="userSpaceOnUse">' +
      '<stop stop-color="#426EFE"></stop><stop offset="1" stop-color="#5979E1" stop-opacity="0.4"></stop></linearGradient>' +
      '<linearGradient id="mpd-grad-2" x1="6" y1="0" x2="10" y2="4" gradientUnits="userSpaceOnUse">' +
      '<stop stop-color="#426EFE"></stop><stop offset="1" stop-color="#4F70DC" stop-opacity="0.4"></stop></linearGradient></defs>' +
      '<path class="mpd-star-big" d="M3.80671 9.79513C3.72888 10.0318 3.39417 10.0318 3.31634 9.79513L2.8653 8.42365C2.66042 7.80074 2.17185 7.31217 1.54894 7.1073L0.177462 6.65626C-0.0591539 6.57843 -0.0591539 6.24371 0.177462 6.16589L1.54894 5.71484C2.17185 5.50997 2.66042 5.0214 2.8653 4.39849L3.31634 3.02701C3.39417 2.79039 3.72888 2.79039 3.80671 3.02701L4.25775 4.39849C4.46262 5.0214 4.9512 5.50997 5.57411 5.71484L6.94558 6.16589C7.1822 6.24371 7.1822 6.57843 6.94558 6.65626L5.57411 7.1073C4.9512 7.31217 4.46262 7.80074 4.25775 8.42365L3.80671 9.79513Z" fill="url(#mpd-grad-1)"></path>' +
      '<path class="mpd-star-small" d="M8.15819 3.90034C8.11449 4.03322 7.92653 4.03322 7.88282 3.90034L7.62954 3.13018C7.51449 2.78038 7.24013 2.50602 6.89033 2.39097L6.12016 2.13769C5.98729 2.09398 5.98729 1.90602 6.12016 1.86231L6.89033 1.60903C7.24013 1.49398 7.51449 1.21962 7.62954 0.869819L7.88282 0.0996549C7.92653 -0.0332183 8.11449 -0.0332183 8.15819 0.0996549L8.41148 0.869819C8.52653 1.21962 8.80089 1.49398 9.15069 1.60903L9.92085 1.86231C10.0537 1.90602 10.0537 2.09398 9.92085 2.13769L9.15069 2.39097C8.80089 2.50602 8.52653 2.78038 8.41148 3.13018L8.15819 3.90034Z" fill="url(#mpd-grad-2)"></path></svg>';

    // 一次性注入星标 twinkle 动画 keyframes（设置面板 nav 星标用）；id 防重复，挂载即注入不随卸载移除。
    // 原「记忆」胶囊按钮/下拉的 .mpd-item / .mpd-pill 规则已随该按钮移除。
    function injectSparkleStyles() {
      if (document.getElementById("memory-palace-sparkle-styles")) return;
      const style = document.createElement("style");
      style.id = "memory-palace-sparkle-styles";
      style.textContent = [
        "@keyframes mpd-tw1{0%,100%{opacity:1}50%{opacity:.3}}",
        "@keyframes mpd-tw2{0%,100%{opacity:1}50%{opacity:.3}}",
        ".mpd-star-big{animation:mpd-tw1 2s ease-in-out infinite}",
        ".mpd-star-small{animation:mpd-tw2 1.5s ease-in-out infinite .5s}"
      ].join("");
      document.head.appendChild(style);
    }

    // ---- 设置面板 nav 图标（「记忆」条目）----
    // 宿主 SettingsRoot.navIcon(id) 是**硬编码白名单**（account/models/agent-presets/plugins/archived-sessions），
    // 未列出的第三方 section 一律回退齿轮图标，且 slots 契约（id/order/label）没开 nav 图标位、
    // 官方文档亦无「从 manifest 取 nav 图标」的机制（manifest icon 只进插件管理面板的卡片/行）。
    // 故在插件边界内绕行两步：
    // ① label 返回 React 节点 —— 宿主 ui-slots 的 resolveSlotLabel 是 `typeof label === 'function' ? label() : label`
    // （原样返回、不做字符串强转），SettingsRoot 直接把它当 children 渲染，节点可行；
    // ② 注入 CSS 用 :has() 命中「含本星标的 nav 按钮」，隐藏其**直接子 svg**（即宿主齿轮；星标在 label span 内部，不在命中面）。
    // 失效面：宿主若改结构/去掉 :has 支持 → 退化为「齿轮 + 星标」并排，不报错、不影响功能（有意选的可降级方案）。
    function ensureNavStarStyles() {
      if (typeof document === "undefined") return; // 非浏览器环境（单测/构建期）静默跳过
      injectSparkleStyles(); // 星标动画 keyframes 与 SPARKLE_SVG 配套
      if (document.getElementById("memory-palace-nav-star-styles")) return;
      const style = document.createElement("style");
      style.id = "memory-palace-nav-star-styles";
      style.textContent = [
        // 星标容器：与宿主 navIcon 同尺寸（16px）、紧贴文字前。
        ".mp-nav-star{display:inline-flex;flex:none;align-items:center;margin-right:8px;line-height:0}",
        ".mp-nav-star svg{display:block;width:16px;height:16px}",
        "button:has(.mp-nav-star)>svg{display:none!important}"
      ].join("");
      document.head.appendChild(style);
    }


    // 中文会话命令：宿主 server 命令名限 ^[a-z][a-z0-9_-]*$，中文无法直接注册；
    // 但 client 的 commandUi contribution 只查重名、不限字符集——把 name 写成中文，
    // 斜杠菜单即可用中文检索，回车 / 点选都能精确认领（与宿主 /model 的菜单行为同源）。
    // 执行链与英文命令完全一致：action 里转发 /memory_reorganize，服务端逻辑零分叉。
    const REORG_COMMAND_NAME = "memory_reorganize";
    const REORG_ALIAS_NAME = "记忆重整";

    // 命令反馈：command/run 与 command/done 都是宿主 log-only 事件，
    // 客户端要等下一次会话装载才随日志回放渲染——命令执行完当场"什么都没发生"。
    // 故命令结算后一律经 composer notice 立即回显（成功 info / 失败 error），
    // 不依赖会话流刷新，也不污染模型上下文。
    // 通道不可用时静默（会话流里最终仍有命令行，不影响主流程）。
    function notifyComposer(ctx, sessionId, level, text) {
      try {
        const sessions = typeof ctx.get === "function" ? ctx.get("sessions") : undefined;
        const actx = sessions && typeof sessions.scope === "function" ? sessions.scope(sessionId) : undefined;
        const conversation = actx && typeof actx.get === "function" ? actx.get("conversation") : undefined;
        if (conversation && conversation.input && typeof conversation.input.for === "function") {
          conversation.input.for(actx).notify(level, text);
        }
      } catch {
        /* 提示通道不可用：忽略 */
      }
    }

    function registerCommandAlias(ctx, t) {
      // commandUi 是可选服务：无命令面的部署（或测试替身）缺席时静默跳过，绝不阻塞主体。
      if (typeof ctx.inject !== "function") return;
      ctx.inject(["commandUi"], (scope) => {
        const commandUi = scope && scope.commandUi;
        if (!commandUi || typeof commandUi.register !== "function") return;
        const contribution = {
          name: REORG_ALIAS_NAME,
          label: () => t("reorgAliasLabel"),
          description: () => t("reorgAliasDesc"),
          available: () => true,
          ui: {
            kind: "action",
            run: (session) => {
              const sessionId = session && session.sessionId;
              if (!sessionId) return;
              void (async () => {
                try {
                  // 成功/失败结果由下方的 command/executed 监听统一回显（转发同样会 emit）。
                  const response = await ctx.remote.commands.execute(sessionId, "/" + REORG_COMMAND_NAME, []);
                  if (!response || response.ok !== true) {
                    // RPC 本身失败（未进入 handler）→ 不会有 command/executed，自行提示。
                    const message = response && response.error && response.error.message
                      ? response.error.message
                      : "";
                    notifyComposer(ctx, sessionId, "error", t("commandFailed") + (message ? " " + message : ""));
                  }
                } catch (error) {
                  const message = error && error.message ? error.message : String(error);
                  notifyComposer(ctx, sessionId, "error", t("commandFailed") + " " + message);
                }
              })();
            }
          }
        };
        if (typeof scope.effect === "function") {
          scope.effect(() => commandUi.register(contribution), "memory-palace: 中文命令 alias");
        } else {
          commandUi.register(contribution);
        }
      });
      // 英文命令与中文别名的结算都经过这里：log-only 事件不实时推送，必须主动回显。
      if (typeof ctx.on === "function") {
        ctx.on("command/executed", (sessionId, name, result) => {
          if (name !== REORG_COMMAND_NAME || !result) return;
          const failed = result.kind === "error";
          const text = result.text || (failed ? t("commandFailed") : t("commandStarted"));
          notifyComposer(ctx, sessionId, failed ? "error" : "info", text);
        });
      }
    }


    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "memory-palace: dictionaries");
      const t = ctx.locale.bind(NS);
      // 中文会话命令（/记忆重整）+ 命令失败提示（composer notice）。
      registerCommandAlias(ctx, t);
      // 设置读写走自有 route（/memory-palace/api），不再 bind settingsScope——
      // 非 loopback 下 settingsScope persistence=memory（set() no-op），保存永不落盘。
      const controller = new MemoryPalaceController(ctx);
      // 设置面板 nav 条目换成自家 sparkle-twinkle 星标——宿主无 nav 图标位，
      // 走「label 传节点 + CSS 隐藏回退齿轮」两步（原理/失效面见 40-sparkle.js 的 ensureNavStarStyles）。
      ensureNavStarStyles();
      const navLabel = () =>
        react.createElement("span", { className: "mp-nav-label" }, [
          react.createElement("span", {
            key: "star",
            className: "mp-nav-star",
            "aria-hidden": "true",
            dangerouslySetInnerHTML: { __html: SPARKLE_SVG },
          }),
          t("nav"),
        ]);
      // 枚举已配置模型：优先 remote.models.catalog()，旧宿主回退 remote.session.modelCatalog()，
      // 枚举失败则降级为空列表。
      ctx.slots.inject("settings.section", () => ctx.slots.register({
        name: "settings.section",
        id: "memory-palace",
        order: 20,
        label: navLabel,
        locale: NS,
        inject: () => controller.inject()
      }, (props) => MemoryPalaceSection({ ...props, fetchModels: () => fetchModelOptions(ctx) })));
      // 会话标题栏「记忆」按钮（含 conversation.session.header.utilities 注入）已随
      // 「蒸馏项目记忆」功能整体移除——项目记忆重整改由会话命令 /memory_reorganize 触发。
    }

    exports.apply = apply;
    // remote 提供默认模型；remote.session 走旧版模型目录回退。remote.models 是可选服务，
    // 不列入 inject（旧宿主无此服务会永久 pending），由 fetchModelOptions 经 ctx.get 探测。
    // 键名保留点号：0.3 线及更早的 cordis 只认 remote.session；0.4 起 cordis 会把服务键中的
    // 点号静默归一化为冒号（remote.session → remote:session），故点号同时兼容两代宿主。
    exports.inject = ["slots", "locale", "remote", "remote.session"];
    // 模型目录解析以内部符号暴露，供测试直接验证「新服务优先、旧服务回退」两路。
    exports.__fetchModelOptions = fetchModelOptions;
    return module.exports;
  }
});
