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
