// ===== Top Floating Ribbon & Bottom Companion Dock =====
// 顶部悬浮功能带（LIVE 信标 / 相位 / 体征 / 演练|真发 / Doctor / 水声 / 禅 / 演示 / ⌘K）与
// 底部 VisionOS 风格陪伴坞（摸头·喂鱼(可拖)·戳戳·夸夸·哄睡 + 悄悄话 + 表情 / 派活 / 手账）。
// 说明文字一律收进 <Tip>；本片段不直接发请求，全部经 props 回调。

const STAGE_PILLS = [
	{ kind: "pet", key: "1", label: "摸头" },
	{ kind: "feed", key: "2", label: "喂鱼", draggable: true },
	{ kind: "poke", key: "3", label: "戳戳" },
	{ kind: "praise", key: "4", label: "夸夸" },
	{ kind: "goodnight", key: "5", label: "哄睡" },
];

const STAGE_LINK_LABELS = { live: "LIVE", connecting: "连接中", retry: "重连中", poll: "轮询", demo: "演示" };

function StageIcon(props) {
	const name = props && props.name;
	const common = { width: 15, height: 15, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", className: "fy-ico" };
	if (name === "sound") return h("svg", common, h("path", { d: "M 2.5 6 L 5.5 6 L 9 3 L 9 13 L 5.5 10 L 2.5 10 Z" }), h("path", { d: "M 11.4 5.6 C 12.6 6.8 12.6 9.2 11.4 10.4" }));
	if (name === "mute") return h("svg", common, h("path", { d: "M 2.5 6 L 5.5 6 L 9 3 L 9 13 L 5.5 10 L 2.5 10 Z" }), h("path", { d: "M 11.5 6 L 14.5 10 M 14.5 6 L 11.5 10" }));
	if (name === "zen") return h("svg", common, h("circle", { cx: 8, cy: 8, r: 5.6 }), h("path", { d: "M 8 2.4 C 5 5 5 11 8 13.6" }));
	if (name === "face") return h("svg", common, h("circle", { cx: 8, cy: 8, r: 5.8 }), h("path", { d: "M 5.6 9.6 Q 8 12 10.4 9.6" }), h("circle", { cx: 6, cy: 6.6, r: 0.6, fill: "currentColor" }), h("circle", { cx: 10, cy: 6.6, r: 0.6, fill: "currentColor" }));
	if (name === "bolt") return h("svg", common, h("path", { d: "M 9 1.8 L 3.8 9 L 7.6 9 L 6.8 14.2 L 12.2 6.8 L 8.2 6.8 Z" }));
	if (name === "book") return h("svg", common, h("path", { d: "M 2.6 3.2 C 5 2.6 6.8 3 8 4 C 9.2 3 11 2.6 13.4 3.2 L 13.4 12.6 C 11 12 9.2 12.4 8 13.4 C 6.8 12.4 5 12 2.6 12.6 Z" }), h("path", { d: "M 8 4 L 8 13.2" }));
	if (name === "cracker") return h("svg", common, h("ellipse", { cx: 7.4, cy: 8, rx: 4.6, ry: 2.8 }), h("path", { d: "M 12 8 L 14.6 5.8 L 14.6 10.2 Z" }), h("circle", { cx: 5.6, cy: 7.4, r: 0.55, fill: "currentColor" }));
	if (name === "demo") return h("svg", common, h("path", { d: "M 3 3.4 L 13 3.4 L 13 10.6 L 3 10.6 Z" }), h("path", { d: "M 6 13.2 L 10 13.2 M 8 10.6 L 8 13.2" }));
	return null;
}

function TopRibbon(props) {
	const p = props || {};
	const m = p.model && typeof p.model === "object" ? p.model : {};
	const mood = m.mood || { value: 62, hunger: 0, palette: moodPalette(62, 0) };
	const stats = m.stats || { dryRun: true };
	const doctor = m.doctor || { blocker: 0, warn: 0, alerts: 0 };
	const d = new Date(Number(p.nowMs) || Date.now());
	const phase = stagePhaseOf(d.getHours());
	const daytime = d.getHours() >= 6 && d.getHours() < 18;
	const link = p.link || "connecting";
	const arcLen = 34.56;
	const arcOff = Math.round(arcLen * (1 - mood.hunger / 100) * 100) / 100;
	const alertText = doctor.blocker > 0 ? "阻断 " + doctor.blocker + (doctor.warn > 0 ? " · 注意 " + doctor.warn : "") : "注意 " + doctor.warn;
	const btn = (cls, attrs, ...children) => h("button", Object.assign({ type: "button", className: "fy-rb-btn " + cls }, attrs), ...children);

	return h("header", { className: "fy-ribbon", "aria-label": "栖境功能带" },
		h("div", { className: "fy-rb-left" },
			h("span", { className: "fy-rb-live is-" + link, "data-link": link },
				h("i", { className: "fy-rb-beacon", "aria-hidden": "true" }), STAGE_LINK_LABELS[link] || link),
			h("span", { className: "fy-rb-title" }, "大肥鱼"),
			h("span", { className: "fy-rb-phase", "data-phase": phase.key }, h("i", { "aria-hidden": "true" }, daytime ? "☀" : "☾"), phase.label + " " + stagePad2(d.getHours()) + ":" + stagePad2(d.getMinutes())),
			h(Tip, { id: "fy-rb-mood-tip", trigger: false, text: "心情 " + mood.value + "（" + (mood.palette.label || "平静") + "），驱动水面与光环的色相" },
				h("span", { className: "fy-rb-vital is-mood", tabIndex: 0, "aria-describedby": "fy-rb-mood-tip", style: { "--vital-accent": mood.palette.accent } }, "♥ ", h("b", null, String(mood.value)))),
			h(Tip, { id: "fy-rb-hunger-tip", trigger: false, text: "饥饿度 " + mood.hunger + "%，越饿呼吸越急促" },
				h("span", { className: "fy-rb-vital is-hunger", tabIndex: 0, "aria-describedby": "fy-rb-hunger-tip" },
					h("svg", { viewBox: "0 0 16 16", width: 13, height: 13, fill: "none", "aria-hidden": "true" },
						h("circle", { cx: 8, cy: 8, r: 5.5, stroke: "currentColor", strokeOpacity: 0.22, strokeWidth: 2 }),
						h("circle", { cx: 8, cy: 8, r: 5.5, stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeDasharray: String(arcLen), strokeDashoffset: String(arcOff), transform: "rotate(-90 8 8)" })),
					h("b", null, mood.hunger + "%")))),
		h("div", { className: "fy-rb-right" },
			h(Tip, { id: "fy-rb-gate-tip", trigger: false, text: "演练：只思考与记录，不向外发消息\n真发：平台与硬件动作真实生效" },
				h("span", { className: "fy-rb-gate", "aria-describedby": "fy-rb-gate-tip" },
					h(Segmented, { options: [{ value: true, label: "演练" }, { value: false, label: "真发", danger: true }], value: stats.dryRun, onChange: (v) => p.onDryRun && p.onDryRun(v) }))),
			doctor.alerts > 0
				? btn("is-alert" + (doctor.blocker > 0 ? " is-blocker" : ""), { "aria-label": "打开诊断与快修", onClick: () => p.onOpenDoctor && p.onOpenDoctor() }, h(StatusDot, { state: doctor.blocker > 0 ? "off" : "warn" }), alertText)
				: null,
			p.error ? h(Tip, { id: "fy-rb-err-tip", trigger: false, text: String(p.error) }, h("span", { className: "fy-rb-btn is-degraded", tabIndex: 0, "aria-describedby": "fy-rb-err-tip" }, h(StatusDot, { state: "warn" }), "降级")) : null,
			h(Tip, { id: "fy-rb-audio-tip", trigger: false, text: p.audioSupported === false ? "此环境不支持 WebAudio" : "水声合成器（默认静音，音量很轻）" },
				btn("fy-rb-audio" + (p.audioOn ? " on" : ""), { "aria-pressed": p.audioOn ? "true" : "false", "aria-label": p.audioOn ? "关闭水声" : "开启水声", "aria-describedby": "fy-rb-audio-tip", disabled: p.audioSupported === false, onClick: () => p.onAudio && p.onAudio(!p.audioOn) },
					h(StageIcon, { name: p.audioOn ? "sound" : "mute" }), h("span", { className: "fy-rb-lbl" }, "水声"))),
			h(Tip, { id: "fy-rb-zen-tip", trigger: false, text: "禅模式：收起两翼，只留水面、锦鲤、她与坞（F）" },
				btn("fy-rb-zen" + (p.zen ? " on" : ""), { "aria-pressed": p.zen ? "true" : "false", "aria-label": "禅模式", "aria-describedby": "fy-rb-zen-tip", onClick: () => p.onZen && p.onZen(!p.zen) },
					h(StageIcon, { name: "zen" }), h("span", { className: "fy-rb-lbl" }, "禅"))),
			h(Tip, { id: "fy-rb-demo-tip", trigger: false, text: "演示：纯内存示例数据，所有写操作被拦截，不会动真实配置" },
				btn("fy-rb-demo" + (p.demo ? " is-demo" : ""), { "aria-pressed": p.demo ? "true" : "false", "aria-describedby": "fy-rb-demo-tip", onClick: () => p.onDemo && p.onDemo(!p.demo) },
					h(StageIcon, { name: "demo" }), h("span", { className: "fy-rb-lbl" }, "演示"))),
			btn("fy-rb-cmd", { "aria-label": "打开命令舱（Ctrl+K）", onClick: () => p.onCommand && p.onCommand() }, "⌘K")));
}

// 派活小气泡：把常用后台动作收在一处；唱歌受 singEnabled 约束，自由刷读取实时开关状态。
function WorkPopover(props) {
	const p = props || {};
	if (!p.open) return null;
	const busy = p.busy || "";
	const item = (kind, label, opts, disabled, tip) => {
		const el = h("button", {
			key: kind, type: "button", className: "fy-work-item", "data-act": kind, disabled: !!disabled || !!busy,
			onClick: () => p.onAction && p.onAction(kind, opts),
		}, busy === kind ? label + "…" : label);
		return tip ? h(Tip, { key: kind, id: "fy-work-tip-" + kind, trigger: false, text: tip }, el) : el;
	};
	return h("div", { className: "fy-work", role: "dialog", "aria-label": "派活", "data-popover": "work" },
		item("bili-watch", "B站静默刷一轮", {}),
		item("douyin-watch", "抖音开始看 10m", { duration: 10 }),
		item("sing", "唱一首", {}, !p.singEnabled, p.singEnabled ? null : "唱歌是实验功能，需要先在设置里开启"),
		item("voice-test", "试听音色", {}),
		h("div", { className: "fy-work-row" },
			h("span", null, "自由刷"),
			h(Toggle, { on: !!p.freedomOn, name: "stage-freedom", label: "自由刷开关", disabled: p.freedomOn === null || p.freedomOn === undefined || !!busy, onChange: (v) => p.onFreedom && p.onFreedom(v) })));
}

function CompanionDock(props) {
	const p = props || {};
	const fdRef = useRef({ active: false, x: 0, y: 0, moved: 0 });
	const busy = p.busy || "";

	const send = (inputEl) => {
		const el = inputEl || (p.whisperRef && p.whisperRef.current);
		const text = el && typeof el.value === "string" ? el.value.trim() : "";
		if (!text) return;
		if (el) el.value = "";
		if (p.onWhisper) p.onWhisper(text);
	};
	const capture = (e, on) => {
		try {
			const el = e && e.currentTarget;
			if (!el || e.pointerId === undefined) return;
			if (on && typeof el.setPointerCapture === "function") el.setPointerCapture(e.pointerId);
			if (!on && typeof el.releasePointerCapture === "function") el.releasePointerCapture(e.pointerId);
		} catch {}
	};
	const feedDown = (e) => {
		fdRef.current = { active: true, x: Number(e && e.clientX) || 0, y: Number(e && e.clientY) || 0, moved: 0 };
		capture(e, true);
	};
	const feedMove = (e) => {
		const f = fdRef.current;
		if (!f.active) return;
		const dx = (Number(e && e.clientX) || 0) - f.x;
		const dy = (Number(e && e.clientY) || 0) - f.y;
		f.moved = Math.max(f.moved, Math.sqrt(dx * dx + dy * dy));
		if (f.moved < 8) return;
		const phase = f.started ? "move" : "start";
		f.started = true;
		if (p.onFeedDrag) p.onFeedDrag(phase, e);
	};
	const feedUp = (e) => {
		const f = fdRef.current;
		if (!f.active) return;
		fdRef.current = { active: false, x: 0, y: 0, moved: 0 };
		capture(e, false);
		if (f.moved >= 8) { if (p.onFeedDrag) p.onFeedDrag("end", e); } else if (p.onInteract) p.onInteract("feed");
	};

	return h("nav", Object.assign({ className: "fy-dock", role: "toolbar", "aria-label": "陪伴坞" }, spotlightProps()),
		h("div", { className: "fy-dk-pills" },
			STAGE_PILLS.map((pl) => {
				const attrs = { key: pl.kind, type: "button", className: "fy-dk-pill" + (pl.draggable ? " is-drag" : "") + (busy === pl.kind ? " is-busy" : ""), "data-dock-action": pl.kind, "aria-keyshortcuts": pl.key };
				if (pl.draggable) {
					Object.assign(attrs, {
						onPointerDown: feedDown, onPointerMove: feedMove, onPointerUp: feedUp, onPointerCancel: feedUp,
						onClick: (e) => { if (!e || e.detail === 0 || e.detail === undefined) p.onInteract && p.onInteract("feed"); },
						"aria-label": "喂鱼（可拖到水晶舱上）",
					});
				} else {
					attrs.onClick = () => p.onInteract && p.onInteract(pl.kind);
				}
				return h("button", attrs,
					pl.draggable ? h(StageIcon, { name: "cracker" }) : null,
					h("span", { className: "fy-dk-lbl" }, pl.label), h("kbd", { className: "fy-dk-kbd" }, pl.key));
			})),
		h("div", { className: "fy-dk-whisper" },
			h("input", {
				ref: p.whisperRef, type: "text", className: "fy-dk-input", placeholder: "跟她悄悄说…", "aria-label": "悄悄话", autoComplete: "off", maxLength: 140,
				onKeyDown: (e) => {
					if (!e || e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
					if (e.preventDefault) e.preventDefault();
					send(e.target);
				},
			}),
			h("button", { type: "button", className: "fy-dk-send", "aria-label": "发送悄悄话", onClick: () => send(null) }, "↵")),
		h("div", { className: "fy-dk-utils" },
			h("button", { type: "button", className: "fy-dk-util" + (p.emotionOpen ? " on" : ""), "aria-pressed": p.emotionOpen ? "true" : "false", "aria-keyshortcuts": "E", "data-act": "wardrobe", onClick: () => p.onToggleEmotion && p.onToggleEmotion() },
				h(StageIcon, { name: "face" }), h("span", { className: "fy-dk-lbl" }, "21 表情"), h("kbd", { className: "fy-dk-kbd" }, "E")),
			h("button", { type: "button", className: "fy-dk-util" + (p.workOpen ? " on" : ""), "aria-pressed": p.workOpen ? "true" : "false", "data-act": "work", onClick: () => p.onToggleWork && p.onToggleWork() },
				h(StageIcon, { name: "bolt" }), h("span", { className: "fy-dk-lbl" }, "派活")),
			h("button", { type: "button", className: "fy-dk-util" + (p.readerOpen ? " on" : ""), "aria-pressed": p.readerOpen ? "true" : "false", "data-act": "reader", onClick: () => p.onOpenReader && p.onOpenReader() },
				h(StageIcon, { name: "book" }), h("span", { className: "fy-dk-lbl" }, "手账"))));
}

__test.TopRibbon = TopRibbon;
__test.CompanionDock = CompanionDock;
__test.WorkPopover = WorkPopover;
