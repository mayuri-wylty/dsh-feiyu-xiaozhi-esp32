// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
/**
 * dsh-feiyu —— 浏览器半边（DSH 原生设置页）
 *
 * 和 dsh-purge / 官方 dsh-client-ui-* 同一套契约：
 *   · 本文件由 dsh-client-modules 通过 package.json 的 exports["./client"] +
 *     dsh.client 声明发现，用 window.__ModuleLoader__ 包装成客户端模块；
 *   · inject: ["slots", "layout"] —— 等 slots / layout 服务就绪再 apply（layout 用于侧栏页面间跳转）；
 *   · 设置页注册 settings.section「大肥鱼」（纯配置）；会话页侧栏注册 sidebar.panellist + main：
 *     「大肥鱼 · 世界」（feiyu-world）与「大肥鱼 · 记忆」（feiyu-memory）。
 *
 * 所有请求走同源 /dsh-feiyu/api/*，凭据由宿主会话自带，不需要任何 token。
 */
window.__ModuleLoader__.load({
	id: "dsh-feiyu",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const react = require("react");
		const h = react.createElement;
		const { useState, useEffect, useCallback, useRef } = react;

		const name = "dsh-feiyu";
		const inject = ["slots", "layout"];

		// 宿主上下文引用（由 apply(ctx) 注入）：用于会话页侧栏面板间跨屏跳转（layout.selectPanel）
		let __hostCtx = null;
		function setHostCtx(ctx) { __hostCtx = ctx || null; }
		function navigateToPanel(panelId) {
			try {
				const lay = __hostCtx && (typeof __hostCtx.get === "function" ? __hostCtx.get("layout") : __hostCtx.layout);
				if (lay && typeof lay.selectPanel === "function") {
					lay.selectPanel(panelId);
					return true;
				}
			} catch {}
			return false;
		}

		// 测试注册表：各片段在自己末尾把要暴露的纯函数/组件挂上来（`__test.X = X;`），
		// footer 统一 `exports.__test = __test`。这样每条泳道只改自己的片段，不用抢同一段字面量。
		const __test = { navigateToPanel: navigateToPanel };
