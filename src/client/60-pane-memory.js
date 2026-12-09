// ── 客户端插件入口 ────────────────────────────────────────────────────
// 记忆页独立成一个设置页（只读八层），与设置页共享同一套样式。
function MemorySection() {
	useStyles();
	return h(MemoryPage);
}

function apply(ctx) {
	ctx.slots.inject("settings.section", () => ctx.slots.register({
		name: "settings.section",
		id: "dsh-feiyu-stage",
		order: 459,
		label: () => "大肥鱼 · 生命中枢",
	}, StageSection));
	ctx.slots.inject("settings.section", () => ctx.slots.register({
		name: "settings.section",
		id: "dsh-feiyu",
		order: 460,
		label: () => "大肥鱼",
	}, FeiyuSection));
	ctx.slots.inject("settings.section", () => ctx.slots.register({
		name: "settings.section",
		id: "dsh-feiyu-memory",
		order: 461,
		label: () => "大肥鱼 · 记忆",
	}, MemorySection));
}
