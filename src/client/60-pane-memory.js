// ── 客户端插件入口 ────────────────────────────────────────────────────
// 三个入口，职责互不重叠：
//   · 设置页侧栏「大肥鱼」        = 纯配置（FeiyuSection，图标走 settings.section.icon）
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

// 设置页侧栏入口图标（settings.section.icon，宿主按 { size, active } 传参）：圆滚滚的「大肥鱼」，
// 和世界页的锦鲤、记忆页的星海区分开，不再沿用宿主默认齿轮
function SettingsPanelIcon(props) {
	const size = (props && props.size) || 16;
	return h("svg", {
		width: size, height: size, viewBox: "0 0 24 24", fill: "none",
		stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round",
		"aria-hidden": "true",
	},
		h("circle", { cx: 11, cy: 12, r: 6.6 }),
		h("path", { d: "M 17.4 10.2 L 21.6 7.6 L 21.6 16.4 L 17.4 13.8" }),
		h("path", { d: "M 10.6 18.4 Q 12.2 20.8 14.6 19.6" }),
		h("path", { d: "M 5.4 13.2 Q 6.4 14.2 7.6 13.8" }),
		h("circle", { cx: 8.6, cy: 10.4, r: 1, fill: "currentColor", stroke: "none" }));
}

function apply(ctx) {
	setHostCtx(ctx);
	ctx.slots.inject("settings.section", () => ctx.slots.register({
		name: "settings.section",
		id: "dsh-feiyu",
		order: 460,
		label: () => "大肥鱼",
	}, FeiyuSection));
	// 图标按 id 与上面的 settings.section 对应，替换宿主默认齿轮
	ctx.slots.inject("settings.section.icon", () => ctx.slots.register({
		name: "settings.section.icon",
		id: "dsh-feiyu",
	}, SettingsPanelIcon));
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
