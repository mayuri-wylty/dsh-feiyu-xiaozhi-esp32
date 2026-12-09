// ===== Whisper-Light Spatial Wings =====
// 左翼：24h 日月星盘（可悬停 / 拖动预览任一时刻）· 当前专注胶囊 · 「我是谁 · 手账」入口；
// 右翼：跨世界实时动态 · ESP32 语音与延迟舱 · 记忆星海跳转卡。
// 玻璃舱为半透明染色（不使用 backdrop-filter，守住 ≤3 个模糊层的预算）。

const DIAL_SIZE = 204;
const DIAL_C = 102;
const DIAL_R_SKY = 78;
const DIAL_SKY_RGB = { night: [22, 26, 74], dusk: [240, 140, 92], day: [132, 202, 246] };

function stageDialPoint(hour, r) {
	const a = ((hour - 12) / 24) * Math.PI * 2;
	return { x: Math.round((DIAL_C + r * Math.sin(a)) * 100) / 100, y: Math.round((DIAL_C - r * Math.cos(a)) * 100) / 100 };
}

function stageDialArc(a, b, r) {
	let end = b;
	if (end <= a) end += 24;
	const p1 = stageDialPoint(a, r);
	const p2 = stageDialPoint(end, r);
	return "M " + p1.x + " " + p1.y + " A " + r + " " + r + " 0 " + (end - a > 12 ? 1 : 0) + " 1 " + p2.x + " " + p2.y;
}

function stageSkyColor(hour) {
	const bright = (Math.cos(((hour - 12) / 12) * Math.PI) + 1) / 2;
	const lo = bright < 0.5 ? DIAL_SKY_RGB.night : DIAL_SKY_RGB.dusk;
	const hi = bright < 0.5 ? DIAL_SKY_RGB.dusk : DIAL_SKY_RGB.day;
	const t = bright < 0.5 ? bright / 0.5 : (bright - 0.5) / 0.5;
	const c = [0, 1, 2].map((i) => Math.round(lo[i] + (hi[i] - lo[i]) * t));
	return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
}

// 把 hungryHours 合并成连续用餐区间（[11,12] → 11–13）。
function stageMealSpans(hours) {
	const list = (Array.isArray(hours) ? hours : []).map((x) => Math.floor(Number(x))).filter((x) => x >= 0 && x < 24).sort((a, b) => a - b);
	const spans = [];
	for (let i = 0; i < list.length; i++) {
		const last = spans[spans.length - 1];
		if (last && list[i] === last[1]) last[1] = list[i] + 1;
		else if (!last || list[i] > last[1]) spans.push([list[i], list[i] + 1]);
	}
	return spans;
}

function StageGlass(props) {
	return h("section", Object.assign({ className: "fy-pod" + (props.className ? " " + props.className : "") }, spotlightProps(), props.attrs || {}),
		props.title ? h("div", { className: "fy-pod-head" }, h("span", { className: "fy-pod-title" }, props.title), props.extra || null) : null,
		props.children);
}

// ===== 24h 日月星盘 =====
function AstrolabeDial(props) {
	const p = props || {};
	const clock = p.clock && typeof p.clock === "object" ? p.clock : {};
	const [scrub, setScrub] = useState(null);
	const draggingRef = useRef(false);

	const nowD = new Date(Number(p.nowMs) || Date.now());
	const hourNow = nowD.getHours() + nowD.getMinutes() / 60;
	const shownHour = scrub == null ? hourNow : scrub;
	const info = stageHourInfo(shownHour, clock);
	const meals = stageMealSpans(clock.hungryHours);
	const wins = Array.isArray(clock.windows) ? clock.windows : [];
	const reviewH = stageParseHM(clock.reviewAt || "23:00");
	const dreamH = stageParseHM(clock.dreamAt || "04:30");
	const nextH = clock.nextWake && clock.nextWake.atText ? stageParseHM(clock.nextWake.atText) : null;
	const isDay = shownHour >= 6 && shownHour < 18;
	const deg = ((shownHour - 12) / 24) * 360;

	const toHour = (e) => {
		try {
			const el = e && e.currentTarget;
			if (!el || typeof el.getBoundingClientRect !== "function") return null;
			const r = el.getBoundingClientRect();
			if (!r.width || !r.height) return null;
			const x = ((Number(e.clientX) || 0) - r.left) / r.width * DIAL_SIZE - DIAL_C;
			const y = ((Number(e.clientY) || 0) - r.top) / r.height * DIAL_SIZE - DIAL_C;
			if (x * x + y * y < 14 * 14) return null;
			const theta = Math.atan2(x, -y);
			return ((((theta / (Math.PI * 2)) * 24 + 12) % 24) + 24) % 24;
		} catch { return null; }
	};
	const onMove = (e) => {
		const hv = toHour(e);
		if (hv != null) setScrub(hv);
	};
	const release = (e) => {
		draggingRef.current = false;
		try {
			const el = e && e.currentTarget;
			if (el && e.pointerId !== undefined && typeof el.releasePointerCapture === "function") el.releasePointerCapture(e.pointerId);
		} catch {}
		setScrub(null);
	};
	const onDown = (e) => {
		draggingRef.current = true;
		try {
			const el = e && e.currentTarget;
			if (el && e.pointerId !== undefined && typeof el.setPointerCapture === "function") el.setPointerCapture(e.pointerId);
		} catch {}
		onMove(e);
	};
	const onKey = (e) => {
		const k = e && e.key;
		if (k !== "ArrowLeft" && k !== "ArrowRight" && k !== "Escape") return;
		if (e.preventDefault) e.preventDefault();
		if (k === "Escape") { setScrub(null); return; }
		const base = scrub == null ? hourNow : scrub;
		setScrub((((base + (k === "ArrowRight" ? 0.5 : -0.5)) % 24) + 24) % 24);
	};

	const sky = [];
	for (let i = 0; i < 24; i++) sky.push(h("path", { key: "s" + i, d: stageDialArc(i, i + 1, DIAL_R_SKY), fill: "none", stroke: stageSkyColor(i + 0.5), strokeWidth: 12 }));
	const mark = (hv, cls, label, glyph) => {
		const pt = stageDialPoint(hv, DIAL_R_SKY);
		return h("g", { key: cls, className: "fy-dial-mark " + cls, transform: "translate(" + pt.x + " " + pt.y + ")" },
			h("title", null, label),
			h("circle", { r: 7.5, className: "fy-dial-mark-bg" }),
			h("text", { className: "fy-dial-mark-glyph", textAnchor: "middle", y: 3.4 }, glyph));
	};
	const tickLabels = [0, 6, 12, 18].map((hv) => {
		const pt = stageDialPoint(hv, 98);
		return h("text", { key: "t" + hv, className: "fy-dial-tick", x: pt.x, y: pt.y + 3, textAnchor: "middle" }, stagePad2(hv));
	});
	const nextStar = nextH != null ? stageDialPoint(nextH, 66) : null;

	return h(StageGlass, { className: "fy-pod-dial", title: "生物钟", attrs: { "data-pod": "dial" },
		extra: h(Tip, { label: "星盘图例", text: "外环：24 小时天色（12 点在顶，0 点在底）\n琥珀弧：用餐时段\n青色弧：唤醒窗口，亮星是下一次唤醒\n◈ 复盘　☾ 梦境整理\n悬停或拖动可预览任意时刻，松手回到现在" }) },
		h("div", { className: "fy-dial-wrap" },
			h("svg", {
				className: "fy-dial" + (scrub != null ? " is-scrub" : ""), viewBox: "0 0 " + DIAL_SIZE + " " + DIAL_SIZE,
				role: "slider", tabIndex: 0, "aria-label": "24 小时生物钟，当前 " + info.text, "aria-valuemin": 0, "aria-valuemax": 24, "aria-valuenow": Math.round(shownHour * 10) / 10,
				"aria-valuetext": info.text + " " + info.phase.label,
				onPointerMove: onMove, onPointerDown: onDown, onPointerUp: release, onPointerCancel: release, onPointerLeave: (e) => { if (!draggingRef.current) release(e); }, onKeyDown: onKey,
			},
				h("circle", { className: "fy-dial-bg", cx: DIAL_C, cy: DIAL_C, r: 90 }),
				sky,
				meals.map((m, i) => h("path", { key: "m" + i, className: "fy-dial-meal", d: stageDialArc(m[0], m[1], 90), fill: "none" })),
				wins.map((w, i) => {
					const a = stageParseHM(w && w.start);
					const b = stageParseHM(w && w.end);
					return a != null && b != null ? h("path", { key: "w" + i, className: "fy-dial-win", d: stageDialArc(a, b >= 24 ? 23.999 : b, 68), fill: "none" }) : null;
				}),
				nextStar ? h("g", { className: "fy-dial-next", transform: "translate(" + nextStar.x + " " + nextStar.y + ")" }, h("title", null, "下次唤醒 " + clock.nextWake.atText), h("path", { d: "M 0 -5.4 L 1.5 -1.5 L 5.4 0 L 1.5 1.5 L 0 5.4 L -1.5 1.5 L -5.4 0 L -1.5 -1.5 Z" })) : null,
				reviewH != null ? mark(reviewH, "is-review", (clock.reviewAt || "23:00") + " 复盘", "◈") : null,
				dreamH != null ? mark(dreamH, "is-dream", (clock.dreamAt || "04:30") + " 梦境整理", "☾") : null,
				tickLabels,
				h("g", { className: "fy-dial-orb", style: { transform: "rotate(" + deg.toFixed(2) + "deg)", transformOrigin: DIAL_C + "px " + DIAL_C + "px" } },
					h("g", { transform: "translate(" + DIAL_C + " " + (DIAL_C - DIAL_R_SKY) + ")" },
						isDay
							? h("g", { className: "fy-dial-sun" },
								h("circle", { r: 7.4 }),
								[0, 1, 2, 3, 4, 5, 6, 7].map((i) => h("line", { key: i, x1: Math.cos(i * 0.7854) * 10, y1: Math.sin(i * 0.7854) * 10, x2: Math.cos(i * 0.7854) * 13.2, y2: Math.sin(i * 0.7854) * 13.2 })))
							: h("path", { className: "fy-dial-moon", d: "M 0 -8 A 8 8 0 1 0 0 8 A 6 6 0 1 1 0 -8 Z" })))),
			h("div", { className: "fy-dial-center", "aria-hidden": "true" },
				h("b", { className: "fy-dial-time" }, info.text),
				h("span", { className: "fy-dial-phase" }, info.phase.label),
				scrub != null && info.tags.length ? h("span", { className: "fy-dial-tags" }, info.tags[0]) : (scrub == null && clock.nextWake && clock.nextWake.atText ? h("span", { className: "fy-dial-tags" }, "下次唤醒 " + clock.nextWake.atText) : null))));
}

// ===== 当前专注胶囊 =====
function FocusCapsule(props) {
	const p = props || {};
	const focus = p.focus && typeof p.focus === "object" ? p.focus : {};
	const [open, setOpen] = useState(false);
	const [dur, setDur] = useState(30);
	const label = focus.label || "自由时间";
	const total = Number(focus.min) || 0;
	const remain = Number(focus.remainMin) || 0;
	const pct = total > 0 ? Math.round(clampNum(1 - remain / total, 0, 1) * 100) : 0;
	const pick = (act) => {
		setOpen(false);
		if (p.onSwitch) p.onSwitch(act, dur);
	};
	return h(StageGlass, { className: "fy-pod-focus" + (focus.expired ? " is-expired" : ""), title: "此刻在做",
		attrs: { "data-pod": "focus", "data-activity": focus.activity || "off" },
		extra: h("button", { type: "button", className: "fy-btn fy-pod-btn", "aria-expanded": open ? "true" : "false", "aria-label": "切换她的活动", onClick: () => setOpen(!open) }, open ? "收起" : "切换") },
		h("div", { className: "fy-focus-main" },
			h("span", { className: "fy-focus-name" }, label),
			focus.expired ? h("span", { className: "fy-focus-time" }, "已到点") : (remain > 0 ? h("span", { className: "fy-focus-time" }, "剩 " + remain + " 分钟") : null)),
		total > 0
			? h("div", { className: "fy-focus-bar", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct, "aria-label": label + " 进度" },
				h("i", { style: { width: pct + "%" } }))
			: null,
		focus.note ? h("div", { className: "fy-focus-note" }, short(focus.note, 80)) : null,
		open
			? h("div", { className: "fy-focus-switch" },
				h(Segmented, { options: [{ value: 15, label: "15m" }, { value: 30, label: "30m" }, { value: 60, label: "60m" }], value: dur, onChange: (v) => setDur(v) }),
				h("div", { className: "fy-focus-acts" },
					STAGE_ACTIVITIES.map((a) => h("button", {
						key: a.id, type: "button", className: "fy-chip fy-chip-btn" + (focus.activity === a.id ? " on" : ""), "data-activity": a.id, onClick: () => pick(a.id),
					}, a.label))))
			: null);
}

// ===== 「我是谁 · 手账」入口 =====
function DiaryPortal(props) {
	const p = props || {};
	const self = p.self || {};
	const diary = p.diary || {};
	const text = String(self.narrative || self.self || "").replace(/[#*>\n]+/g, " ").split(String.fromCharCode(96)).join("").trim();
	const dream = Array.isArray(diary.latestDreams) && diary.latestDreams[0] ? String(diary.latestDreams[0].text || diary.latestDreams[0].summary || "") : "";
	return h(StageGlass, { className: "fy-pod-diary", attrs: { "data-pod": "diary" } },
		h("button", { type: "button", className: "fy-diary", "aria-label": "打开手账", onClick: () => p.onOpen && p.onOpen("self") },
			h("span", { className: "fy-diary-title" }, h(KoiIcon, { size: 15 }), "我是谁 · 手账", h(ArrowUpRightIcon, { size: 13 })),
			text ? h("span", { className: "fy-diary-quote" }, "“" + short(text, 72) + "”") : h("span", { className: "fy-diary-quote is-empty" }, "她还没有写下关于自己的话"),
			dream ? h("span", { className: "fy-diary-dream" }, h("i", { "aria-hidden": "true" }, "☾"), short(dream, 34)) : null));
}

// ===== 跨世界实时动态 =====
function LivePulseFeed(props) {
	const p = props || {};
	const feed = Array.isArray(p.feed) ? p.feed.slice(0, 8) : [];
	return h(StageGlass, { className: "fy-pod-feed", title: "世界动态", attrs: { "data-pod": "feed" },
		extra: h("span", { className: "fy-pod-count" }, feed.length ? String(feed.length) : "") },
		feed.length
			? h("ul", { className: "fy-feed", "aria-live": "polite" },
				feed.map((ev) => {
					const color = STAGE_FEED_COLORS[ev.channel] || STAGE_FEED_COLORS.sanctuary;
					const chLabel = ev.channel === "sanctuary" ? "栖境" : ((STAGE_CHANNELS.find((c) => c.id === ev.channel) || {}).label || ev.channel);
					return h("li", { className: "fy-feed-item", key: ev.id, "data-channel": ev.channel },
						h("span", { className: "fy-feed-pill", style: { "--pill": color } }, chLabel),
						h("span", { className: "fy-feed-body" }, h("b", null, short(ev.title, 18)), ev.text ? " " + short(ev.text, 56) : ""),
						h("time", { className: "fy-feed-time" }, stageRelTime(ev.at, p.nowMs)));
				}))
			: h("div", { className: "fy-pod-empty" }, "世界很安静"));
}

// ===== ESP32 语音与延迟舱 =====
function Esp32VoicePod(props) {
	const p = props || {};
	const esp = p.esp32 && typeof p.esp32 === "object" ? p.esp32 : {};
	const state = esp.deviceState || "";
	const active = state === "listening" || state === "speaking";
	const recent = Array.isArray(esp.recent) ? esp.recent.slice(-3) : [];
	const online = Array.isArray(esp.devices) ? esp.devices.length : 0;
	return h(StageGlass, { className: "fy-pod-voice", title: "小智语音", attrs: { "data-pod": "voice", "data-state": state || "offline" },
		extra: h("span", { className: "fy-voice-state is-" + (state || "offline") }, h(StatusDot, { state: online ? "ok" : (esp.running ? "warn" : "off") }), stageEspStateLabel(online ? state : "offline")) },
		h("div", { className: "fy-spectrum" + (active ? " is-active" : ""), "aria-hidden": "true" },
			[0, 1, 2, 3, 4].map((i) => h("i", { key: i, style: { animationDelay: (i * 0.13) + "s" } }))),
		h(LatencyWaterfall, { latency: esp.latency }),
		recent.length
			? h("div", { className: "fy-voice-chat" }, recent.map((r, i) => h("div", { className: "fy-drw-bubble " + (r && r.role === "assistant" ? "assistant" : "user"), key: i },
				h("b", null, r && r.role === "assistant" ? "她" : "你"), short(r && r.text, 70))))
			: null);
}

// ===== 记忆星海跳转卡 =====
function MemoryGalaxyCard(props) {
	const p = props || {};
	const st = p.stats && typeof p.stats === "object" ? p.stats : {};
	const go = () => {
		const ok = navigateToPanel("feiyu-memory");
		if (!ok && p.onNavFail) p.onNavFail();
	};
	const cell = (label, value, key) => h("div", { className: "fy-galaxy-cell", key: key }, h("b", null, String(value || 0)), h("span", null, label));
	return h(StageGlass, { className: "fy-pod-galaxy", attrs: { "data-pod": "galaxy" } },
		h("div", { className: "fy-galaxy-grid" },
			cell("记忆", st.memoryTotal, "t"), cell("今日", st.memoryToday, "d"), cell("待复习", st.memoryDue, "r"), cell("提醒", st.alarmsPending, "a")),
		h("button", { type: "button", className: "fy-galaxy-go", "data-act": "galaxy", onClick: go },
			h(GalaxyIcon, { size: 16 }), "进入记忆星海", h(ArrowUpRightIcon, { size: 14 })));
}

function StageWingLeft(props) {
	const p = props || {};
	const m = p.model || {};
	return h("aside", { className: "fy-wing fy-wing-left", "data-wing": "left", "aria-label": "生物钟与专注" },
		h(AstrolabeDial, { clock: m.clock, nowMs: p.nowMs }),
		h(FocusCapsule, { focus: m.focus, onSwitch: p.onSwitchFocus }),
		h(DiaryPortal, { self: m.self, diary: m.diary, onOpen: p.onOpenReader }));
}

function StageWingRight(props) {
	const p = props || {};
	const m = p.model || {};
	return h("aside", { className: "fy-wing fy-wing-right", "data-wing": "right", "aria-label": "动态与语音" },
		h(LivePulseFeed, { feed: m.feed, nowMs: p.nowMs }),
		h(Esp32VoicePod, { esp32: m.esp32 }),
		h(MemoryGalaxyCard, { stats: m.stats, onNavFail: p.onNavFail }));
}

__test.AstrolabeDial = AstrolabeDial;
__test.FocusCapsule = FocusCapsule;
__test.DiaryPortal = DiaryPortal;
__test.LivePulseFeed = LivePulseFeed;
__test.Esp32VoicePod = Esp32VoicePod;
__test.MemoryGalaxyCard = MemoryGalaxyCard;
__test.StageWingLeft = StageWingLeft;
__test.StageWingRight = StageWingRight;
__test.stageMealSpans = stageMealSpans;
__test.stageDialArc = stageDialArc;
