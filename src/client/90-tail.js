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
