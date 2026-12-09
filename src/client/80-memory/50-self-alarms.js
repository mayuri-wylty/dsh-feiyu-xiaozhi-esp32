// ===== Self Portrait · Ebbinghaus Curve · Alarms Board (自我与提醒) =====
// 左 58%：我是谁三层玻璃卷轴 + 交互式对数艾宾浩斯保持曲线；右 42%：实时闹钟与巡更板。
// 所有写操作经 U.act（演示星海下由 guardMemDemo 统一拦截并给出温和提示）。

const MEM_CURVE = { w: 640, h: 270, l: 46, r: 18, t: 18, b: 36, maxDays: 64 };
const MEM_REVIEW_FILTERS = [
	{ id: "all", label: "全部" },
	{ id: "due", label: "待复习" },
	{ id: "decayed", label: "衰退中" },
];

function memCurveX(days) {
	const c = MEM_CURVE;
	const t = clampNum(days, 0, c.maxDays);
	return c.l + (Math.log1p(t) / Math.log1p(c.maxDays)) * (c.w - c.l - c.r);
}

function memCurveY(retention) {
	const c = MEM_CURVE;
	return c.t + (1 - clampNum(retention, 0, 1)) * (c.h - c.t - c.b);
}

// R(t) = S0 · 0.97^t，横轴取对数；路径命令一律带空格
function memCurvePath(s0, fromDay) {
	const pts = [];
	const start = Math.max(0, Math.floor(Number(fromDay) || 0));
	for (let day = start; day <= MEM_CURVE.maxDays; day++) {
		pts.push(Math.round(memCurveX(day) * 10) / 10 + " " + Math.round(memCurveY(memRetention(s0, day - start)) * 10) / 10);
	}
	return "M " + pts.join(" L ");
}

function memReviewAge(row, now) {
	const hit = Number(row.lastHit) || 0;
	const days = hit > 0 ? (now - hit) / MEM_DAY_MS : Number(row.stabilityDays) || 1;
	return clampNum(days, 0.1, MEM_CURVE.maxDays);
}

function MemLockIcon() {
	return h("svg", {
		width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7,
		strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true",
	},
		h("rect", { x: 5, y: 11, width: 14, height: 9, rx: 2.2 }),
		h("path", { d: "M 8 11 L 8 8 A 4 4 0 0 1 16 8 L 16 11" }),
		h("circle", { cx: 12, cy: 15.5, r: 1.1, fill: "currentColor", stroke: "none" }));
}

function SelfPortrait(props) {
	const entry = props.entry;
	if (!entry || entry.status === "loading") return h(MemSkeleton);
	if (entry.status === "error") {
		return h("div", { className: "fy-notice err" }, "读取失败：" + entry.error + " ",
			h("button", { type: "button", className: "fy-btn", onClick: props.onRetry }, "重试"));
	}
	const d = entry.data || {};
	const meta = d.meta || {};
	const history = Array.isArray(d.history) ? d.history : [];
	const wins = Array.isArray(d.wins) ? d.wins : [];
	const prov = memAsArray(meta.prov);
	const blank = (text) => (text && String(text).trim() ? text : "还没有记录");

	return h("section", Object.assign({ className: "fy-sa-card fy-sa-who" }, spotlightProps()),
		h("header", { className: "fy-sa-head" },
			h("h3", null, "我是谁"),
			meta.version ? h("span", { className: "fy-tag fy-sa-ver" }, "v" + meta.version) : null,
			meta.updatedAt ? h("span", { className: "fy-sa-when" }, whenText(meta.updatedAt)) : null),
		h("div", { className: "fy-sa-layers" },
			h("div", { className: "fy-sa-layer fy-sa-owner" },
				h("div", { className: "fy-sa-layer-tag" }, h(MemLockIcon), "主人"),
				h("p", null, blank(d.owner))),
			h("div", { className: "fy-sa-layer fy-sa-self" },
				h("div", { className: "fy-sa-layer-tag" }, h("i", { className: "fy-sa-pulse" }), "我自己"),
				h("p", null, blank(d.self)),
				meta.lastReason ? h("div", { className: "fy-sa-reason" },
					meta.lastSection ? h("span", { className: "fy-tag" }, meta.lastSection) : null, meta.lastReason) : null,
				prov.length ? h("div", { className: "fy-mp-kw" }, prov.map((id) =>
					h("button", { type: "button", className: "fy-mp-id", key: id, onClick: () => props.onOpen(id) }, id))) : null),
			h("blockquote", { className: "fy-sa-layer fy-sa-narr" },
				h("div", { className: "fy-sa-layer-tag" }, "叙事"),
				h("p", null, blank(d.narrative)))),
		history.length ? h("div", { className: "fy-sa-history", role: "list", "aria-label": "版本历史" }, history.map((item, i) => h("div", {
			className: "fy-sa-frame", role: "listitem", key: (item.file || "") + i,
		},
			h("b", null, String(item.file || "").replace(/\.md$/i, "") || "v" + i),
			h("span", null, item.at ? whenText(item.at) : "")))) : null,
		wins.length ? h("div", { className: "fy-sa-wins" }, wins.map((w, i) => h("span", { className: "fy-sa-win", key: w.id || i, title: w.source || undefined },
			h("i", { "aria-hidden": "true" }, "✓"), short(w.text, 28)))) : null);
}

function EbbinghausCurve(props) {
	const c = MEM_CURVE;
	const rows = props.rows;
	const selected = props.selected;
	const now = props.now;
	const sel = selected ? rows.find((r) => r.id === selected) : null;
	const sAge = sel ? memReviewAge(sel, now) : 0;
	const ticks = [0, 1, 3, 7, 14, 30, 64];
	const yTop = memCurveY(1);
	const yBot = memCurveY(0);
	const area = memCurvePath(1, 0) + " L " + Math.round(memCurveX(c.maxDays) * 10) / 10 + " " + Math.round(yBot * 10) / 10 + " L " + Math.round(memCurveX(0) * 10) / 10 + " " + Math.round(yBot * 10) / 10 + " Z";

	return h("svg", { className: "fy-sa-curve", viewBox: "0 0 " + c.w + " " + c.h, role: "group", "aria-label": "艾宾浩斯保持曲线" },
		h("defs", null,
			h("linearGradient", { id: "fy-sa-curve-fill", x1: 0, y1: 0, x2: 0, y2: 1 },
				h("stop", { offset: "0%", stopColor: "var(--fy-ok)", stopOpacity: 0.28 }),
				h("stop", { offset: "100%", stopColor: "var(--fy-ok)", stopOpacity: 0 }))),
		h("rect", { className: "fy-sa-danger", x: c.l, y: memCurveY(0.6), width: c.w - c.l - c.r, height: yBot - memCurveY(0.6) }),
		[1, 0.85, 0.6, 0.3, 0].map((p) => h("g", { key: p },
			h("line", { className: "fy-sa-grid" + (p === 0.85 ? " is-threshold" : "") + (p === 0.6 ? " is-danger" : ""), x1: c.l, y1: memCurveY(p), x2: c.w - c.r, y2: memCurveY(p) }),
			h("text", { className: "fy-sa-axis", x: c.l - 8, y: memCurveY(p) + 3.5, textAnchor: "end" }, Math.round(p * 100) + "%"))),
		ticks.map((t) => h("g", { key: t },
			h("line", { className: "fy-sa-tick", x1: memCurveX(t), y1: yBot, x2: memCurveX(t), y2: yBot + 5 }),
			h("text", { className: "fy-sa-axis", x: memCurveX(t), y: yBot + 18, textAnchor: "middle" }, t === 0 ? "今" : t + " 天"))),
		h("text", { className: "fy-sa-thresh", x: c.w - c.r - 4, y: memCurveY(0.85) - 5, textAnchor: "end" }, "85% 复习线"),
		h("text", { className: "fy-sa-thresh is-danger", x: c.w - c.r - 4, y: memCurveY(0.6) + 13, textAnchor: "end" }, "60% 衰退带"),
		h("path", { className: "fy-sa-area", d: area, fill: "url(#fy-sa-curve-fill)" }),
		h("path", { className: "fy-sa-line", d: memCurvePath(1, 0) }),
		sel ? h("path", { className: "fy-sa-proj", d: memCurvePath(Number(sel.strength) || 0, Math.round(sAge)) }) : null,
		rows.map((r) => {
			const st = memStrengthState(r.strength);
			const x = memCurveX(memReviewAge(r, now));
			const y = memCurveY(Number(r.strength) || 0);
			const on = r.id === selected;
			return h("g", {
				key: r.id, className: "fy-sa-dot", "data-state": st, "data-on": on ? "1" : undefined, role: "button", tabIndex: 0,
				"aria-label": short(r.text || r.id, 24) + " " + memStrengthPct(r.strength) + "%", "aria-pressed": on ? "true" : "false",
				onClick: () => props.onSelect(r.id),
				onKeyDown: (e) => {
					if (e && (e.key === "Enter" || e.key === " ")) {
						if (typeof e.preventDefault === "function") e.preventDefault();
						props.onSelect(r.id);
					}
				},
			},
				h("circle", { className: "fy-sa-dot-halo", cx: x, cy: y, r: 11 }),
				h("circle", { className: "fy-sa-dot-core", cx: x, cy: y, r: 4.6 }),
				on ? h("circle", { className: "fy-sa-dot-ring", cx: x, cy: y, r: 8 }) : null);
		}),
		h("line", { className: "fy-sa-axisline", x1: c.l, y1: yTop, x2: c.l, y2: yBot }));
}

function ReviewObservatory(props) {
	const entry = props.entry;
	const [selected, setSelected] = useState("");
	const [filter, setFilter] = useState("all");
	const now = props.now;
	if (!entry || entry.status === "loading") return h(MemSkeleton);
	if (entry.status === "error") {
		return h("div", { className: "fy-notice err" }, "读取失败：" + entry.error + " ",
			h("button", { type: "button", className: "fy-btn", onClick: props.onRetry }, "重试"));
	}
	const rows = memNormalizeList(entry.data);
	if (!rows.length) return h("section", { className: "fy-sa-card" }, h("header", { className: "fy-sa-head" }, h("h3", null, "艾宾浩斯保持曲线")), h("div", { className: "fy-mp-empty" }, "还没有记录"));
	const list = rows.filter((r) => filter === "all" || (filter === "due" ? r.due : r.decayed));
	const sel = selected ? rows.find((r) => r.id === selected) : null;
	const dueCount = rows.filter((r) => r.due).length;

	return h("section", Object.assign({ className: "fy-sa-card fy-sa-curve-card" }, spotlightProps()),
		h("header", { className: "fy-sa-head" },
			h("h3", null, "艾宾浩斯保持曲线"),
			h(Tip, { text: "纵轴是保持率，横轴是距上次回忆的天数（对数刻度）。曲线按 R(t) = S0 · 0.97^t 衰减；每颗光点是一条真实记忆，点击查看并唤醒巩固。", label: "曲线说明" }),
			h("span", { className: "fy-chip fy-sa-duechip", "data-alert": dueCount ? "1" : undefined }, "待复习 ", h("b", null, dueCount))),
		h(EbbinghausCurve, { rows: rows, selected: selected, now: now, onSelect: (id) => setSelected(id === selected ? "" : id) }),
		sel ? h("div", { className: "fy-sa-detail", "data-state": memStrengthState(sel.strength) },
			h("p", null, short(sel.text || sel.id, 160)),
			h("div", { className: "fy-sa-detail-meta" },
				h("span", { className: "fy-chip" }, "强度 ", h("b", null, memStrengthPct(sel.strength) + "%")),
				h("span", { className: "fy-chip" }, "间隔 ", h("b", null, (sel.stabilityDays || 0) + " 天")),
				sel.nextAt ? h("span", { className: "fy-chip" }, "下次 ", h("b", null, whenText(sel.nextAt))) : null,
				sel.lapses ? h("span", { className: "fy-tag fy-gi-tag-warn" }, "忘 " + sel.lapses + " 次") : null),
			h("div", { className: "fy-sa-detail-actions" },
				h(MemWakeButton, { id: sel.id, onWake: props.onWake }),
				h("button", { type: "button", className: "fy-btn fy-sa-fly", onClick: () => props.onFly(sel.id) }, "飞往星海 ", h(ArrowUpRightIcon, { size: 12 })))) : null,
		h("div", { className: "fy-sa-filters", role: "tablist", "aria-label": "复习筛选" }, MEM_REVIEW_FILTERS.map((f) => h("button", {
			type: "button", role: "tab", key: f.id, className: "fy-cc-pill" + (filter === f.id ? " on" : ""),
			"aria-selected": filter === f.id ? "true" : "false", onClick: () => setFilter(f.id),
		}, f.label))),
		list.length ? h("div", { className: "fy-sa-rlist" }, list.map((r) => {
			const st = memStrengthState(r.strength);
			return h("button", {
				type: "button", className: "fy-sa-rrow" + (r.id === selected ? " on" : ""), key: r.id, "data-state": st,
				onClick: () => setSelected(r.id === selected ? "" : r.id),
			},
				h("span", { className: "fy-sa-rtext" }, short(r.text || r.id, 80)),
				r.due ? h("span", { className: "fy-tag fy-gi-tag-due" }, "待复习") : null,
				h("span", { className: "fy-sa-rbar", "aria-hidden": "true" }, h("i", { style: { width: memStrengthPct(r.strength) + "%" } })),
				h("b", { className: "fy-sa-rpct" }, memStrengthPct(r.strength) + "%"));
		})) : h("div", { className: "fy-mp-empty" }, "还没有记录"));
}

const memClock = (ms) => {
	const total = Math.max(0, Math.floor(ms / 1000));
	const hh = Math.floor(total / 3600);
	const mm = Math.floor((total % 3600) / 60);
	const ss = total % 60;
	return pad2(hh) + ":" + pad2(mm) + ":" + pad2(ss);
};

function AlarmCountdown(props) {
	const alarm = props.alarm;
	if (!alarm) {
		return h("div", { className: "fy-sa-ring is-idle" },
			h("svg", { viewBox: "0 0 100 100", "aria-hidden": "true" },
				h("circle", { className: "fy-sa-ring-bg", cx: 50, cy: 50, r: 44 })),
			h("div", { className: "fy-sa-ring-mid" }, h("b", null, "—"), h("span", null, "没有等待中的闹钟")));
	}
	const remain = Number(alarm.dueAt) - props.now;
	const frac = clampNum(1 - remain / 86400000, 0, 1);
	const circ = 2 * Math.PI * 44;
	return h("div", { className: "fy-sa-ring" + (remain <= 0 ? " is-due" : "") },
		h("svg", { viewBox: "0 0 100 100", "aria-hidden": "true" },
			h("circle", { className: "fy-sa-ring-bg", cx: 50, cy: 50, r: 44 }),
			h("circle", {
				className: "fy-sa-ring-fg", cx: 50, cy: 50, r: 44, transform: "rotate(-90 50 50)",
				strokeDasharray: (circ * frac).toFixed(1) + " " + circ.toFixed(1),
			})),
		h("div", { className: "fy-sa-ring-mid" },
			h("b", null, remain <= 0 ? "已到点" : memClock(remain)),
			h("span", null, short(alarm.text, 18))));
}

function AlarmRow(props) {
	const a = props.alarm;
	const [busy, setBusy] = useState(false);
	const [done, setDone] = useState(false);
	const ack = async () => {
		if (busy) return;
		setBusy(true);
		const res = await props.onAck(a.id);
		setBusy(false);
		if (res && res.ok) setDone(true);
	};
	return h("div", { className: "fy-sa-alarm", "data-state": a.state || "pending" },
		h("span", { className: "fy-sa-alarm-text" }, short(a.text, 80)),
		h("span", { className: "fy-sa-alarm-when" }, a.dueAt ? clockOf(a.dueAt) + " · " + whenText(a.dueAt) : ""),
		props.ackable ? h("button", {
			type: "button", className: "fy-btn fy-sa-ack" + (done ? " done" : ""), disabled: busy || done, onClick: ack,
		}, done ? "✓ 已确认" : busy ? "确认中…" : "✓ 确认") : null,
		a.acks ? h("span", { className: "fy-tag" }, "确认 " + a.acks) : null);
}

function AlarmBoard(props) {
	const entry = props.entry;
	const [text, setText] = useState("");
	const [cue, setCue] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [showDone, setShowDone] = useState(false);

	const submit = async (e) => {
		if (e && typeof e.preventDefault === "function") e.preventDefault();
		const body = text.trim();
		if (!body || busy) return;
		setBusy(true);
		setError("");
		const res = await props.onCreate({ action: "create", text: body, cue: cue.trim() || undefined });
		setBusy(false);
		if (res && res.ok) {
			setText("");
			setCue("");
		} else if (res && !res.demo) {
			setError(String(res.error || "创建失败"));
		}
	};

	let body = null;
	if (!entry || entry.status === "loading") body = h(MemSkeleton);
	else if (entry.status === "error") {
		body = h("div", { className: "fy-notice err" }, "读取失败：" + entry.error + " ",
			h("button", { type: "button", className: "fy-btn", onClick: props.onRetry }, "重试"));
	} else {
		const rows = memNormalizeList(entry.data);
		const terminal = (a) => MEM_ALARM_TERMINAL.includes(String(a.state || "").toLowerCase());
		const waiting = rows.filter((a) => !terminal(a) && a.state !== "fired" && a.state !== "missed");
		const fired = rows.filter((a) => a.state === "fired");
		const missed = rows.filter((a) => a.state === "missed");
		const finished = rows.filter(terminal);
		const next = waiting.slice().sort((a, b) => Number(a.dueAt) - Number(b.dueAt))[0] || null;
		const group = (title, tone, list, ackable) => list.length ? h("div", { className: "fy-sa-group", "data-tone": tone, key: tone },
			h("div", { className: "fy-sa-group-title" }, h("i"), title, h("b", null, list.length)),
			list.map((a) => h(AlarmRow, { key: a.id, alarm: a, ackable: ackable, onAck: props.onAck }))) : null;
		body = h("div", null,
			h(AlarmCountdown, { alarm: next, now: props.now }),
			rows.length === 0 ? h("div", { className: "fy-mp-empty" }, "还没有记录") : null,
			group("等待中", "pending", waiting, false),
			group("已响待确认", "fired", fired, true),
			group("错过巡更", "missed", missed, true),
			finished.length ? h("div", { className: "fy-sa-group", "data-tone": "done" },
				h("button", { type: "button", className: "fy-sa-group-title fy-sa-fold", "aria-expanded": showDone ? "true" : "false", onClick: () => setShowDone(!showDone) },
					h("i"), "已完成", h("b", null, finished.length), h("span", { className: "fy-sa-chev" }, showDone ? "▾" : "▸")),
				showDone ? finished.map((a) => h(AlarmRow, { key: a.id, alarm: a, ackable: false, onAck: props.onAck })) : null) : null);
	}

	return h("section", Object.assign({ className: "fy-sa-card fy-sa-alarms" }, spotlightProps()),
		h("header", { className: "fy-sa-head" }, h("h3", null, "闹钟与巡更")),
		h("form", { className: "fy-sa-quick", onSubmit: submit },
			h("input", {
				className: "fy-input fy-sa-q-text", type: "text", value: text, placeholder: "提醒内容", "aria-label": "提醒内容",
				onChange: (e) => setText(e.target.value),
			}),
			h("input", {
				className: "fy-input fy-sa-q-cue", type: "text", value: cue, placeholder: "时间线索，如 明早九点 / 20:30", "aria-label": "时间线索",
				onChange: (e) => setCue(e.target.value),
			}),
			h("button", { type: "submit", className: "fy-btn primary fy-sa-q-go", disabled: busy || !text.trim() }, busy ? "添加中…" : "添加")),
		error ? h("div", { className: "fy-notice err fy-sa-q-err" }, error) : null,
		body);
}

function SelfAlarmsBoard(props) {
	const U = props.U;
	const [now, setNow] = useState(Date.now());

	useEffect(() => { U.ensure(["self", "review", "alarms"]); }, [U.demo]);
	useEffect(() => {
		if (typeof setInterval !== "function") return undefined;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		if (timer && typeof timer.unref === "function") timer.unref();
		return () => clearInterval(timer);
	}, []);

	const toast = (res, okText) => memToastResult(props.onNotice, res, okText);
	const wake = async (id) => toast(await U.act("review", { id: id, grade: 4 }), "记忆已唤醒巩固");
	const create = async (payload) => toast(await U.act("alarm", payload), "闹钟已创建");
	const ack = async (id) => toast(await U.act("alarm", { action: "ack", id: id }), "已确认");

	return h("div", { className: "fy-sa" },
		h("div", { className: "fy-sa-col fy-sa-left" },
			h(SelfPortrait, { entry: U.get("self"), onOpen: props.onOpenTrace, onRetry: () => U.reload("self") }),
			h(ReviewObservatory, { entry: U.get("review"), now: now, onWake: wake, onFly: props.onFly, onRetry: () => U.reload("review") })),
		h("div", { className: "fy-sa-col fy-sa-right" },
			h(AlarmBoard, { entry: U.get("alarms"), now: now, onCreate: create, onAck: ack, onRetry: () => U.reload("alarms") })));
}

__test.SelfAlarmsBoard = SelfAlarmsBoard;
__test.memCurvePath = memCurvePath;
__test.memCurveX = memCurveX;
__test.memCurveY = memCurveY;
