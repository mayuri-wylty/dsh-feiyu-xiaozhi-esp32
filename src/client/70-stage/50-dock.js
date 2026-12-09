// ===== Living Stage: VitalHeader & CommandDock (T05) =====
// 顶部生命体征脉搏条与底部悬浮玻璃触控控制坞。
// 零冗长文字说明：全部解释收进键盘可达 <Tip>（aria-describedby）；严格零直接写请求。

const STAGE_DOCK_ACTIONS = [
	{ kind: "bili-watch", label: "刷 B站" },
	{ kind: "douyin-watch", label: "看抖音" },
	{ kind: "report", label: "今日日报" },
	{ kind: "review", label: "写复盘" },
	{ kind: "voice-test", label: "试听音色" },
];

function stageCollectErrs(errs) {
	if (!errs) return [];
	if (Array.isArray(errs)) return errs.filter(Boolean).map(String);
	if (typeof errs === "object") {
		const out = [];
		for (const k of Object.keys(errs)) {
			if (errs[k]) out.push(k + "：" + String(errs[k]));
		}
		return out;
	}
	return [String(errs)];
}

// ===== VitalHeader =====
function VitalHeader(props) {
	const m = props && props.model && typeof props.model === "object" ? props.model : {};
	const mood = m.mood && typeof m.mood === "object" ? m.mood : {};
	const moodVal = clampNum(mood.value == null ? 62 : mood.value, 0, 100);
	const hunger = clampNum(mood.hunger == null ? 0 : mood.hunger, 0, 100);
	const palette = mood.palette && typeof mood.palette === "object"
		? mood.palette
		: moodPalette(moodVal, hunger);
	const stats = m.todayStats && typeof m.todayStats === "object"
		? m.todayStats
		: { comments: 0, shares: 0, sharesMax: 0 };
	const comments = Number(stats.comments) || 0;
	const shares = Number(stats.shares) || 0;
	const sharesMax = Number(stats.sharesMax) || 0;
	const doctor = m.doctor && typeof m.doctor === "object"
		? m.doctor
		: { blocker: 0, warn: 0, info: 0 };
	const blocker = Number(doctor.blocker) || 0;
	const warn = Number(doctor.warn) || 0;
	const hasAlert = blocker > 0 || warn > 0;
	const errList = stageCollectErrs(props && props.errs);
	const fullscreen = !!(props && props.fullscreen);
	const demoMode = !!(props && (props.demoMode !== undefined ? props.demoMode : m.demoMode));
	const onOpenDoctor = props && props.onOpenDoctor;
	const onOpenCommand = props && props.onOpenCommand;
	const onToggleFullscreen = props && props.onToggleFullscreen;
	const onToggleDemo = props && props.onToggleDemo;

	// 饥饿度微型环形弧（半径 5.5，周长 ≈ 34.56）
	const arcLen = 34.56;
	const arcOff = Math.round(arcLen * (1 - hunger / 100) * 100) / 100;
	const moodTip = "当前情绪值 " + moodVal + "（" + (palette.label || "平静") + "），驱动生命核生物荧光色相与粒子节奏。";
	const hungerTip = "当前饥饿度 " + hunger + "% · 生命核呼吸周期 " + (palette.pulseSec || 4) + " 秒。";
	const statsTip = "今日评论 " + comments + " 条 · 今日分享 " + shares
		+ (sharesMax > 0 ? " / 上限 " + sharesMax : "")
		+ " · 生物钟" + (m.schedulerOk === false ? "已停止" : "运行中");
	const demoTip = "演示态：仅在本地内存渲染高拟真示例数据，所有开关与推送操作均被安全拦截，绝不写入真实配置。";
	const fsTip = fullscreen ? "退出窗口内全屏沉浸模式（Esc / F）" : "在当前窗口内全屏展开生命中枢（快捷键 F，Esc 退出）";

	return h("header", { className: "fy-stage-vhead" },
		h("div", { className: "fy-stage-brand" },
			h("span", {
				className: "fy-stage-emblem",
				"aria-hidden": "true",
				style: { "--emblem-accent": palette.accent || "var(--fy-accent-2)" },
			},
				h("svg", { viewBox: "0 0 24 24", width: 18, height: 18, fill: "none" },
					h("path", {
						d: "M 6.2 12 C 8.8 7.2 14 6.8 19.6 12 C 14 17.2 8.8 16.8 6.2 12 Z",
						stroke: "currentColor",
						strokeWidth: 1.7,
						strokeLinejoin: "round",
					}),
					h("path", {
						d: "M 6 12 L 2.8 8.8 M 6 12 L 2.8 15.2",
						stroke: "currentColor",
						strokeWidth: 1.7,
						strokeLinecap: "round",
					}),
					h("circle", { cx: 14.2, cy: 11.4, r: 1.6, fill: "currentColor" }))),
			h("span", { className: "fy-stage-title" }, "大肥鱼 · 生命中枢")),

		h("div", { className: "fy-stage-vitals", role: "group", "aria-label": "生命体征" },
			h(Tip, { id: "fy-vital-mood-tip", trigger: false, text: moodTip },
				h("span", {
					className: "fy-vital-pill is-mood",
					tabIndex: 0,
					"aria-describedby": "fy-vital-mood-tip",
					style: { "--vital-accent": palette.accent || "var(--fy-accent-2)" },
				},
					h("svg", { className: "fy-vital-wave", viewBox: "0 0 18 14", width: 15, height: 12, fill: "none", "aria-hidden": "true" },
						h("path", { d: "M 1 7 Q 3.5 2 6 7 T 11 7 T 17 7", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" })),
					h("b", null, String(moodVal)),
					h("span", { className: "fy-vital-tag" }, palette.label || "平静"))),

			h(Tip, { id: "fy-vital-hunger-tip", trigger: false, text: hungerTip },
				h("span", {
					className: "fy-vital-pill is-hunger",
					tabIndex: 0,
					"aria-describedby": "fy-vital-hunger-tip",
				},
					h("svg", { className: "fy-vital-arc", viewBox: "0 0 16 16", width: 14, height: 14, fill: "none", "aria-hidden": "true" },
						h("circle", { cx: 8, cy: 8, r: 5.5, stroke: "currentColor", strokeOpacity: 0.2, strokeWidth: 2 }),
						h("circle", {
							cx: 8, cy: 8, r: 5.5,
							stroke: "currentColor",
							strokeWidth: 2,
							strokeLinecap: "round",
							strokeDasharray: String(arcLen),
							strokeDashoffset: String(arcOff),
							transform: "rotate(-90 8 8)",
						})),
					h("b", null, hunger + "%"))),

			h(Tip, { id: "fy-vital-stats-tip", trigger: false, text: statsTip },
				h("span", {
					className: "fy-vital-pill is-stats",
					tabIndex: 0,
					"aria-describedby": "fy-vital-stats-tip",
				},
					h(StatusDot, { state: m.schedulerOk === false ? "warn" : "ok" }),
					"评 ", h("b", null, String(comments)),
					" · 享 ", h("b", null, shares + (sharesMax > 0 ? "/" + sharesMax : "")))),

			hasAlert
				? h("button", {
					type: "button",
					className: "fy-vital-pill fy-vital-btn is-alert" + (blocker > 0 ? " is-blocker" : ""),
					"aria-label": "展开待处理诊断项",
					onClick: () => onOpenDoctor && onOpenDoctor(),
				},
					h(StatusDot, { state: blocker > 0 ? "off" : "warn" }),
					blocker > 0
						? ("阻断 " + blocker + (warn > 0 ? " · 注意 " + warn : ""))
						: ("注意 " + warn))
				: null,

			errList.length > 0
				? h(Tip, { id: "fy-vital-err-tip", trigger: false, text: errList.join("\n") },
					h("span", {
						className: "fy-vital-pill is-degraded",
						tabIndex: 0,
						"aria-describedby": "fy-vital-err-tip",
					},
						h(StatusDot, { state: "warn" }),
						"降级 " + errList.length))
				: null),

		h("div", { className: "fy-stage-vact" },
			h(Tip, { id: "fy-stage-demo-tip", trigger: false, text: demoTip },
				h("button", {
					type: "button",
					className: "fy-vital-pill fy-vital-btn" + (demoMode ? " is-demo" : ""),
					"aria-pressed": demoMode ? "true" : "false",
					"aria-describedby": "fy-stage-demo-tip",
					onClick: () => onToggleDemo && onToggleDemo(!demoMode),
				}, "演示态")),

			h("button", {
				type: "button",
				className: "fy-vital-pill fy-vital-btn fy-vital-cmd",
				"aria-label": "打开快捷命令舱（Ctrl+K）",
				onClick: () => onOpenCommand && onOpenCommand(),
			}, "Ctrl+K"),

			h(Tip, { id: "fy-stage-fs-tip", trigger: false, text: fsTip },
				h("button", {
					type: "button",
					className: "fy-vital-pill fy-vital-btn fy-vital-fs" + (fullscreen ? " is-active" : ""),
					"aria-pressed": fullscreen ? "true" : "false",
					"aria-describedby": "fy-stage-fs-tip",
					onClick: () => onToggleFullscreen && onToggleFullscreen(!fullscreen),
				}, fullscreen ? "退出全屏" : "沉浸全屏"))));
}

// ===== CommandDock =====
function CommandDock(props) {
	const m = props && props.model && typeof props.model === "object" ? props.model : {};
	const dryRun = typeof m.dryRun === "boolean" ? m.dryRun : null;
	const busy = (props && props.busy) || "";
	const onToggleDryRun = props && props.onToggleDryRun;
	const onSelftest = props && props.onSelftest;
	const onQuickAction = props && props.onQuickAction;
	const onRefresh = props && props.onRefresh;
	const onOpenCommand = props && props.onOpenCommand;
	const scanning = busy === "selftest";

	const dockAttrs = Object.assign({
		className: "fy-dock",
		role: "toolbar",
		"aria-label": "生命中枢触控控制坞",
	}, spotlightProps());

	return h("nav", dockAttrs,
		h("div", { className: "fy-dock-left" },
			h(Tip, {
				id: "fy-dock-dryrun-tip",
				trigger: false,
				text: "演练：只思考与记录，不向外部平台发消息；真发：所有平台与硬件动作真实生效。",
			},
				h("span", { className: "fy-dock-seg-wrap", "aria-describedby": "fy-dock-dryrun-tip" },
					h(Segmented, {
						options: [{ value: true, label: "演练" }, { value: false, label: "真发", danger: true }],
						value: dryRun,
						onChange: (v) => onToggleDryRun && onToggleDryRun(v),
					}))),
			h("button", {
				type: "button",
				className: "fy-btn fy-dock-btn" + (scanning ? " scanning" : ""),
				disabled: scanning,
				onClick: () => onSelftest && onSelftest(),
			}, scanning ? "体检中…" : "体检")),

		h("div", { className: "fy-dock-mid" },
			STAGE_DOCK_ACTIONS.map((a) => h("button", {
				key: a.kind,
				type: "button",
				className: "fy-btn fy-dock-pill" + (busy === a.kind ? " is-busy" : ""),
				"data-dock-action": a.kind,
				disabled: busy === a.kind,
				onClick: () => onQuickAction && onQuickAction(a.kind),
			}, a.label))),

		h("div", { className: "fy-dock-right" },
			h("button", {
				type: "button",
				className: "fy-btn fy-icon-btn fy-dock-icon" + (busy === "refresh" ? " is-spinning" : ""),
				title: "刷新状态",
				"aria-label": "刷新",
				disabled: busy === "refresh",
				onClick: () => onRefresh && onRefresh(),
			}, "↻"),
			h("button", {
				type: "button",
				className: "fy-btn fy-dock-kbd",
				title: "快捷命令舱",
				"aria-label": "打开快捷命令舱",
				onClick: () => onOpenCommand && onOpenCommand(),
			}, "⌘K")));
}

__test.VitalHeader = VitalHeader;
__test.CommandDock = CommandDock;
