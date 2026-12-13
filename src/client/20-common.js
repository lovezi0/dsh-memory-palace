    const FIELD_NUMERIC = new Set(["userBudgetChars", "workspaceBudgetChars", "summaryTimeoutMs", "reorgCooldownDays", "subagentLogBudget", "subagentToolResultBudgetChars", "subagentTurnToolBudgetChars", "subagentTurnInputBudgetChars"]);
    const FIELD_BOOL = new Set(["bridgeBuddyMemory", "distillDebugLog", "dailyLogEnabled"]);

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
        subagentTurnInputBudgetChars: v.subagentTurnInputBudgetChars != null ? String(v.subagentTurnInputBudgetChars) : "60000"
        // customInstructions 已移出配置：真源是 profile 目录下的
        // .memory-palace/user-commands.md，走 apiGetUserCommands / apiUpdateUserCommands。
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

    // 自定义指令：不再属于配置节，真源是 <profile>/.memory-palace/user-commands.md。
    async function apiGetUserCommands() {
      const resp = await fetch("/memory-palace/api/userCommands.get", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const parsed = await resp.json().catch(() => null);
      if (!parsed || parsed.ok !== true) throw new Error(parsed?.error?.message ?? `HTTP ${resp.status}`);
      const v = parsed.value || {};
      return { path: typeof v.path === "string" ? v.path : "", text: typeof v.text === "string" ? v.text : "" };
    }

    async function apiUpdateUserCommands(text) {
      const resp = await fetch("/memory-palace/api/userCommands.update", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const parsed = await resp.json().catch(() => null);
      if (!parsed || parsed.ok !== true) throw new Error(parsed?.error?.message ?? `HTTP ${resp.status}`);
      const v = parsed.value || {};
      return { path: typeof v.path === "string" ? v.path : "", text: typeof v.text === "string" ? v.text : "" };
    }
