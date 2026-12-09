// ===== FreedomZone =====
// part: "schedule"（作息，在「平台」分组）| "freedom"（完全自由总开关，整体放进红色 DangerZone）。
// T10：自由上网 / 自我升级 / 人格进化 / 唱歌已移入「实验功能」区（66-pane-experimental.js），这里只剩总开关。
// 观看日报 / 复盘日记属运行时阅读，已迁到「大肥鱼 · 世界」；作息卡只管配置，并用 CircadianTimeline 把窗口画出来。

// ── 生物钟时间轴：纯函数（时间一律用「当天第几分钟」0–1440，24:00 = 1440）──────────────────
// 窗口语义与后端 tools/lib/night-plan.mjs 一致：end <= start 视为跨零点（end + 24h），
// 所以 22:00→02:30 在 24h 轨道上是两段，08:00→08:00 是整天。
const CIRC_DAY = 1440;
const CIRC_KEY_STEP = 30;   // 键盘 ← → 步长（分钟）
const CIRC_SNAP = 15;       // 指针拖拽吸附粒度（分钟）
const CIRC_TICKS = [0, 6, 12, 18, 24];
const CIRC_PRESETS = [
	{ id: "evening", label: "晚间 20–24", start: "20:00", end: "24:00" },
	{ id: "owl", label: "夜猫 22–02", start: "22:00", end: "02:00" },
	{ id: "allday", label: "全天 08–24", start: "08:00", end: "24:00" },
];

// "20:00" → 1200，"24:00" → 1440；格式不对（含 24:30、25:00、分钟不是两位）返回 NaN。接受全角冒号与首尾空白。
function parseClockMin(str) {
	const m = /^\s*(\d{1,2})\s*[:：]\s*(\d{2})\s*$/.exec(String(str == null ? "" : str));
	if (!m) return NaN;
	const hh = Number(m[1]);
	const mm = Number(m[2]);
	if (hh > 24 || mm > 59 || (hh === 24 && mm !== 0)) return NaN;
	return hh * 60 + mm;
}

// 1200 → "20:00"，1440 → "24:00"；越界夹到 [0, 1440]，非数字当 0。
function formatClockMin(min) {
	const n = Number.isFinite(Number(min)) ? Math.max(0, Math.min(CIRC_DAY, Math.round(Number(min)))) : 0;
	const hh = Math.floor(n / 60);
	const mm = n % 60;
	return (hh < 10 ? "0" : "") + hh + ":" + (mm < 10 ? "0" : "") + mm;
}

// 窗口时长（分钟）：end <= start 视为跨零点。任一端不是有限数 = 0。
function circadianSpanMin(startMin, endMin) {
	const s = Number(startMin);
	const e = Number(endMin);
	if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
	const a = Math.max(0, Math.min(CIRC_DAY, s));
	const b = Math.max(0, Math.min(CIRC_DAY, e));
	return b <= a ? b + CIRC_DAY - a : b - a;
}

// 窗口落在 24h 轨道上的区段：[{from, to}]。普通窗口 1 段；跨零点 2 段（先 start→24:00，再 00:00→end）。
function circadianSegments(startMin, endMin) {
	const len = circadianSpanMin(startMin, endMin);
	if (!len) return [];
	const from = Math.max(0, Math.min(CIRC_DAY, Number(startMin))) % CIRC_DAY;   // 24:00 ≡ 00:00
	const to = from + len;
	if (to <= CIRC_DAY) return [{ from: from, to: to }];
	return [{ from: from, to: CIRC_DAY }, { from: 0, to: to - CIRC_DAY }];
}

// 醒来次数：夹到 1–12（后端 night-plan 上限 12）；非数字当 1。
function clampWakes(v) {
	return Math.max(1, Math.min(12, Math.floor(Number(v)) || 1));
}

// 醒来钻石刻度：把窗口等分成 n 格，每格正中放一个；返回它们在 24h 轨道上的分钟位置（已对 24h 取模，跨零点也落在正确一侧）。
function circadianWakeNotches(startMin, endMin, wakes) {
	const len = circadianSpanMin(startMin, endMin);
	if (!len) return [];
	const n = clampWakes(wakes);
	const from = Math.max(0, Math.min(CIRC_DAY, Number(startMin))) % CIRC_DAY;
	const out = [];
	for (let i = 0; i < n; i++) out.push(Math.round(from + (len * (i + 0.5)) / n) % CIRC_DAY);
	return out;
}

// 4h / 4h30m / 45m：摘要胶囊里的时长。
function circadianDurationLabel(min) {
	const n = Math.max(0, Math.round(Number(min) || 0));
	const hh = Math.floor(n / 60);
	const mm = n % 60;
	return hh && mm ? hh + "h" + mm + "m" : hh ? hh + "h" : mm + "m";
}

// 指针位置 → 吸附后的分钟（夹到 [0, 1440]）。
function snapClockMin(raw, step) {
	const st = step > 0 ? step : CIRC_SNAP;
	const n = Number(raw);
	if (!Number.isFinite(n)) return NaN;
	return Math.max(0, Math.min(CIRC_DAY, Math.round(n / st) * st));
}

// ===== CircadianTimeline =====
// 24h 天文轨道：夜 → 晨 → 昼 → 昏 → 夜 的环境渐变底，发光的活跃窗口条，醒来钻石刻度，
// 以及可拖拽 / 可键盘调节的起止把手。拖拽过程实时写 draft，松手（或键盘抬起 / 失焦）才经 commitNight 落盘。
// 零新增 Hook 类型：只用 useRef（轨道 DOM + 进行中的编辑），所有 DOM 度量都在事件里做并做了存在性守卫。
function CircadianTimeline(props) {
	const { draft, setDraft, commitNight } = props;
	const railRef = useRef(null);
	const edit = useRef({ active: "", pending: null });

	const startMin = parseClockMin(draft.nightStart);
	const endMin = parseClockMin(draft.nightEnd);
	const valid = Number.isFinite(startMin) && Number.isFinite(endMin);
	const wakes = clampWakes(draft.nightWakes);
	const len = valid ? circadianSpanMin(startMin, endMin) : 0;
	const segs = valid ? circadianSegments(startMin, endMin) : [];
	const pips = valid ? circadianWakeNotches(startMin, endMin, wakes) : [];
	const pct = (min) => (Math.max(0, Math.min(CIRC_DAY, min)) / CIRC_DAY * 100).toFixed(3) + "%";

	// 进行中的编辑存在 ref 里（pending = 最新的 {start,end} 分钟），松手时从它取值提交，不依赖可能滞后一帧的 draft 闭包。
	const moveTo = (which, raw) => {
		const ed = edit.current;
		const base = ed.pending || { start: startMin, end: endMin };
		const next = { start: base.start, end: base.end };
		next[which] = Math.max(0, Math.min(CIRC_DAY, Math.round(raw)));
		ed.pending = next;
		setDraft(Object.assign({}, draft, { nightStart: formatClockMin(next.start), nightEnd: formatClockMin(next.end) }));
	};
	const commitEdit = () => {
		const ed = edit.current;
		const p = ed.pending;
		ed.active = "";
		ed.pending = null;
		if (p && typeof commitNight === "function") commitNight({ start: formatClockMin(p.start), end: formatClockMin(p.end), wakes: wakes });
	};
	const minFromPointer = (e) => {
		const el = railRef.current;
		if (!el || typeof el.getBoundingClientRect !== "function" || !e || typeof e.clientX !== "number") return NaN;
		const r = el.getBoundingClientRect();
		if (!(r.width > 0)) return NaN;
		return snapClockMin(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * CIRC_DAY, CIRC_SNAP);
	};
	const releaseCapture = (e) => {
		try {
			if (e && e.currentTarget && typeof e.currentTarget.releasePointerCapture === "function" && e.pointerId != null) {
				e.currentTarget.releasePointerCapture(e.pointerId);
			}
		} catch { /* 指针已释放 */ }
	};

	const handle = (which, min, label) => h("div", {
		key: which,
		className: "fy-circ-handle " + which,
		role: "slider",
		tabIndex: 0,
		"aria-label": label,
		"aria-valuemin": 0,
		"aria-valuemax": CIRC_DAY,
		"aria-valuenow": min,
		"aria-valuetext": formatClockMin(min),
		"data-handle": which,
		style: { left: pct(min) },
		onKeyDown: (e) => {
			if (!e) return;
			const base = edit.current.pending || { start: startMin, end: endMin };
			const cur = base[which];
			let next = NaN;
			if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = cur - CIRC_KEY_STEP;
			else if (e.key === "ArrowRight" || e.key === "ArrowUp") next = cur + CIRC_KEY_STEP;
			else if (e.key === "Home") next = 0;
			else if (e.key === "End") next = CIRC_DAY;
			if (!Number.isFinite(next)) return;
			if (typeof e.preventDefault === "function") e.preventDefault();
			moveTo(which, next);
		},
		onKeyUp: commitEdit,
		onBlur: commitEdit,
		onPointerDown: (e) => {
			if (e && typeof e.button === "number" && e.button > 0) return;   // 只响应主键 / 触摸 / 笔
			edit.current.active = which;
			edit.current.pending = null;
			try {
				if (e && e.currentTarget && typeof e.currentTarget.setPointerCapture === "function" && e.pointerId != null) {
					e.currentTarget.setPointerCapture(e.pointerId);
				}
			} catch { /* 不支持指针捕获就退化为只在把手上拖 */ }
		},
		onPointerMove: (e) => {
			if (edit.current.active !== which) return;
			const m = minFromPointer(e);
			if (Number.isFinite(m)) moveTo(which, m);
		},
		onPointerUp: (e) => { releaseCapture(e); commitEdit(); },
		onPointerCancel: (e) => { releaseCapture(e); commitEdit(); },
	}, h("span", { className: "fy-circ-handle-time", "aria-hidden": "true" }, formatClockMin(min)));

	const applyPreset = (p) => {
		setDraft(Object.assign({}, draft, { nightStart: p.start, nightEnd: p.end }));
		if (typeof commitNight === "function") commitNight({ start: p.start, end: p.end, wakes: wakes });
	};

	return h("div", { className: "fy-circ", "data-valid": valid ? "true" : "false" },
		h("div", { className: "fy-circ-head" },
			h("span", { className: "fy-circ-win" }, valid ? formatClockMin(startMin) + " → " + formatClockMin(endMin) : "时间格式应为 HH:MM"),
			valid ? h("span", { className: "fy-circ-badge" }, circadianDurationLabel(len) + " · 醒 " + wakes + " 次") : null),
		h("div", { className: "fy-circ-rail", ref: railRef, role: "group", "aria-label": "24 小时作息轨道" },
			h("div", { className: "fy-circ-sky", "aria-hidden": "true" }),
			segs.map((sg, i) => h("div", {
				key: "seg" + i, className: "fy-circ-span", "aria-hidden": "true",
				style: { left: pct(sg.from), width: pct(sg.to - sg.from) },
			})),
			pips.map((m, i) => h("span", { key: "pip" + i, className: "fy-circ-pip", "aria-hidden": "true", style: { left: pct(m) } })),
			valid ? handle("start", startMin, "醒来窗口开始") : null,
			valid ? handle("end", endMin, "醒来窗口结束") : null,
			h("div", { className: "fy-circ-ticks", "aria-hidden": "true" },
				CIRC_TICKS.map((t) => h("span", { key: t, className: "fy-circ-tick", style: { left: pct(t * 60) } }, (t < 10 ? "0" : "") + t)))),
		h("div", { className: "fy-circ-presets", role: "group", "aria-label": "作息预设" },
			CIRC_PRESETS.map((p) => {
				const on = valid && formatClockMin(startMin) === p.start && formatClockMin(endMin) === p.end;
				return h("button", {
					key: p.id, type: "button", className: "fy-btn fy-circ-preset" + (on ? " on" : ""),
					"aria-pressed": on ? "true" : "false", "data-preset": p.id,
					onClick: () => applyPreset(p),
				}, p.label);
			})));
}

function FreedomZone(props) {
	const { draft, setDraft, save, setSvc, flash, commitNight } = props;
	const { commitProps } = useSave({ save: save });

	if (props.part === "schedule") {
		// 作息（B站和抖音共用的生物钟窗口）。输入框失焦走 commitNight()；时间轴 / 预设 / 步进器带覆盖值走 commitNight({start,end,wakes})。
		const wakesNow = clampWakes(draft.nightWakes);
		const commitBlur = () => { if (typeof commitNight === "function") commitNight(); };
		const stepWakes = (delta) => {
			const next = clampWakes(wakesNow + delta);
			setDraft(Object.assign({}, draft, { nightWakes: next }));
			if (typeof commitNight === "function") commitNight({ wakes: next });
		};
		return h(Card, { id: "fy-card-schedule", title: "作息", wbGroup: "freedom", bento: "full" },
			h(CircadianTimeline, { draft: draft, setDraft: setDraft, commitNight: commitNight }),
			h(Field, { label: "醒来窗口", htmlFor: "fy-night-start" },
				h("input", {
					id: "fy-night-start", className: "fy-input fy-w-sm", value: draft.nightStart, placeholder: "20:00",
					onChange: (e) => setDraft(Object.assign({}, draft, { nightStart: e.target.value })),
					onBlur: commitBlur,
				}),
				h("span", { className: "fy-suffix" }, "→"),
				h("input", {
					id: "fy-night-end", className: "fy-input fy-w-sm", value: draft.nightEnd, placeholder: "24:00",
					"aria-label": "醒来窗口结束",
					onChange: (e) => setDraft(Object.assign({}, draft, { nightEnd: e.target.value })),
					onBlur: commitBlur,
				})),
			h(Field, { label: "醒来次数", suffix: "次", htmlFor: "fy-night-wakes" },
				h("div", { className: "fy-stepper" },
					h("button", {
						type: "button", className: "fy-btn fy-icon-btn fy-step-btn", "aria-label": "减少醒来次数",
						disabled: wakesNow <= 1, onClick: () => stepWakes(-1),
					}, "−"),
					h("input", {
						id: "fy-night-wakes", className: "fy-input fy-w-sm", type: "number", min: 1, max: 12, value: draft.nightWakes,
						onChange: (e) => setDraft(Object.assign({}, draft, { nightWakes: e.target.value })),
						onBlur: commitBlur,
					}),
					h("button", {
						type: "button", className: "fy-btn fy-icon-btn fy-step-btn", "aria-label": "增加醒来次数",
						disabled: wakesNow >= 12, onClick: () => stepWakes(1),
					}, "+"))));
	}

	return h("section", Object.assign({
		className: "fy-card",
		id: "fy-card-freedom",
		"data-wb-group": "freedom",
		"data-bento": "half",
	}, spotlightProps()),
		h(DangerZone, { title: "完全自由", active: !!draft.freedomOn },
			// 完全自由（总开关）：自由上网进程 + B站自由刷自动拉起
			h(Field, { label: "完全自由" },
				h(Toggle, {
					danger: true,
					on: draft.freedomOn,
					name: "freedomOn",
					label: "完全自由",
					onChange: async (v) => {
						setDraft(Object.assign({}, draft, { freedomOn: v }));
						const ok = await save({ freedom: { enabled: v } }, v ? "完全自由已开：世界是她的了" : "完全自由已关");
						if (!ok) return;
						// 两个服务各自独立起停：以前第一个抛错就跳过第二个 → 配置已开、进程没起
						const errs = [];
						for (const body of [{ target: "web-roam", action: v ? "start" : "stop" },
							{ target: "free-roam", platform: "bilibili", action: v ? "start" : "stop" }]) {
							try {
								const r = await api("/services", { method: "POST", body: JSON.stringify(body) });
								setSvc(r.services || null);
							} catch (e) { errs.push(body.target + "：" + ((e && e.message) || e)); }
						}
						flash(errs.length ? "服务操作有失败：" + errs.join("；")
							: (v ? "已放她出去：自由上网+B站自由刷在跑，会话按她的意愿被唤醒" : "已收回：自由上网和 B站自由刷已停"), errs.length > 0);
					},
				}))));
}

// 测试注册表（见 00-shell.js）。
__test.FreedomZone = FreedomZone;
__test.CircadianTimeline = CircadianTimeline;
__test.parseClockMin = parseClockMin;
__test.formatClockMin = formatClockMin;
__test.circadianSegments = circadianSegments;
__test.circadianWakeNotches = circadianWakeNotches;
__test.circadianSpanMin = circadianSpanMin;
__test.circadianDurationLabel = circadianDurationLabel;
__test.snapClockMin = snapClockMin;
__test.clampWakes = clampWakes;
