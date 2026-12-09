// ── 客户端插件入口 ────────────────────────────────────────────────────
// 三个槽位，职责互不重叠：
//   · 设置页侧栏「大肥鱼」        = 纯配置（FeiyuSection）
//   · 会话页侧栏「大肥鱼 · 世界」 = 活体栖境：陪伴互动 / 通道实况 / 手账（StageSection）
//   · 会话页侧栏「大肥鱼 · 记忆」 = 记忆星海 / 时光胶片 / 自我与提醒（MemoryPage）
const FEIYU_PANEL_WORLD = "feiyu-world";
const FEIYU_PANEL_MEMORY = "feiyu-memory";

// 会话页主区挂载：包一层 useStyles，保证样式只注入一次
function WorldPanelPage() {
	useStyles();
	return h(StageSection);
}

function MemoryPanelPage() {
	useStyles();
	return h(MemoryPage);
}

// 侧栏入口图标：宿主按 { size, active } 传参，缺省按 18 渲染
function WorldPanelIcon(props) {
	return h(KoiIcon, { size: (props && props.size) || 18 });
}

function MemoryPanelIcon(props) {
	return h(GalaxyIcon, { size: (props && props.size) || 18 });
}

function apply(ctx) {
	setHostCtx(ctx);
	ctx.slots.inject("settings.section", () => ctx.slots.register({
		name: "settings.section",
		id: "dsh-feiyu",
		order: 460,
		label: () => "大肥鱼",
	}, FeiyuSection));
	ctx.slots.inject("main", () => ctx.slots.register({
		name: "main",
		key: FEIYU_PANEL_WORLD,
	}, WorldPanelPage));
	ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
		name: "sidebar.panellist",
		id: FEIYU_PANEL_WORLD,
		order: 40,
		label: () => "大肥鱼 · 世界",
	}, WorldPanelIcon));
	ctx.slots.inject("main", () => ctx.slots.register({
		name: "main",
		key: FEIYU_PANEL_MEMORY,
	}, MemoryPanelPage));
	ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
		name: "sidebar.panellist",
		id: FEIYU_PANEL_MEMORY,
		order: 41,
		label: () => "大肥鱼 · 记忆",
	}, MemoryPanelIcon));
}
