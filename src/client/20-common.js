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
