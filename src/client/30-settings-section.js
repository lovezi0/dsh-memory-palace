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
