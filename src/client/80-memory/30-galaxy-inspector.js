// ===== Galaxy Inspector & Provenance Trace Spine =====
// 右侧 380px 光学玻璃检视面板：星体详情、艾宾浩斯强度仪、「✦ 唤醒巩固」、荧光溯源脊线。
// MemDrawer 保持原有契约（trace / onClose / onRetry / onOpen / onJump），供非星海内的情景 id 使用。

const MEM_TRACE_LABEL = { raw: "原文", ep: "情景", story: "日故事", topic: "话题", fact: "事实", alarm: "闹钟" };

function memStamp(node) {
	if (!node) return "";
	const clock = clockOf(node.at);
	const day = node.day || (Number(node.at) > 0 ? localDayOf(node.at) : "");
	return (day ? String(day).slice(5) : "") + (clock ? " " + clock : "");
}

// 从星海图里取一个星体的直接邻居（按时间新→旧）
function memNeighbors(nodes, edges, id) {
	const key = String(id || "");
	const byId = {};
	for (const n of nodes || []) byId[n.id] = n;
	const seen = new Set();
	const out = [];
	for (const e of edges || []) {
		let other = "";
		if (String(e.from) === key) other = String(e.to);
		else if (String(e.to) === key) other = String(e.from);
		if (!other || seen.has(other) || !byId[other]) continue;
		seen.add(other);
		out.push(byId[other]);
	}
	return out.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
}

function memStoryBullets(story, epId) {
	const out = [];
	const want = String(epId || "");
	const seen = new Set();
	const walk = (node, depth) => {
		if (!node || depth > 8 || out.length > 24) return;
		if (Array.isArray(node)) { for (const item of node) walk(item, depth + 1); return; }
		if (typeof node !== "object") return;
		const ids = memAsArray(node.epIds).concat(memAsArray(node.epId));
		const text = node.text || node.quote;
		if (ids.includes(want) && typeof text === "string" && text.trim() && !seen.has(text)) {
			seen.add(text);
			out.push({ text: text, epIds: ids });
			return;
		}
		for (const value of Object.values(node)) {
			if (value && typeof value === "object") walk(value, depth + 1);
		}
	};
	walk(story && story.threads, 0);
	return out;
}

function MemConfBar(props) {
	const pct = Math.round(clampNum(Number(props.value) * 100, 0, 100));
	return h("div", { className: "fy-gi-conf", "data-tone": props.tone || "cyan" },
		h("span", { className: "fy-gi-conf-label" }, props.label || "置信"),
		h("span", { className: "fy-gi-conf-track" }, h("i", { style: { width: pct + "%" } })),
		h("b", null, pct + "%"));
}

function MemStrengthGauge(props) {
	const pct = memStrengthPct(props.strength);
	const state = memStrengthState(props.strength);
	return h("div", { className: "fy-gi-gauge", "data-state": state },
		h("div", { className: "fy-gi-gauge-head" },
			h(Tip, { text: "艾宾浩斯保持率：85% 以上牢固，60% 以下进入衰退；唤醒巩固会把遗忘曲线重新拉起。", label: "保持率说明" },
				h("span", { className: "fy-gi-gauge-title" }, "记忆强度")),
			props.due ? h("span", { className: "fy-tag fy-gi-tag-due" }, "待复习") : null,
			h("b", null, pct + "%")),
		h("div", { className: "fy-gi-gauge-track", role: "meter", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct, "aria-label": "记忆强度" },
			h("i", { className: "fy-gi-gauge-fill", style: { width: pct + "%" } }),
			h("span", { className: "fy-gi-gauge-mark", style: { left: "60%" } }),
			h("span", { className: "fy-gi-gauge-mark", style: { left: "85%" } })));
}

// 「✦ 唤醒巩固」：成功后翡翠色绽放；演示态由页面统一给出「仅预览」提示
function MemWakeButton(props) {
	const [phase, setPhase] = useState("idle");
	const timerRef = useRef(0);
	useEffect(() => () => { clearTimeout(timerRef.current); }, []);
	const run = async () => {
		if (phase === "busy") return;
		setPhase("busy");
		let res = null;
		try { res = await props.onWake(props.id); } catch { res = { ok: false }; }
		clearTimeout(timerRef.current);
		if (res && res.ok) {
			setPhase("burst");
			timerRef.current = setTimeout(() => setPhase("idle"), 1700);
		} else {
			setPhase("idle");
		}
	};
	const sparks = [];
	for (let i = 0; i < 10; i++) sparks.push(h("i", { key: i, style: { "--a": i * 36 + "deg" } }));
	return h("button", {
		type: "button", className: "fy-btn fy-gi-wake" + (phase === "burst" ? " burst" : ""), disabled: phase === "busy",
		onClick: run, "aria-live": "polite",
	}, phase === "burst" ? "✓ 已巩固" : phase === "busy" ? "巩固中…" : "✦ 唤醒巩固",
		phase === "burst" ? h("span", { className: "fy-gi-burst", "aria-hidden": "true" }, sparks) : null);
}

function MemSkeleton() {
	return h("div", { className: "fy-mp-skel", "aria-label": "读取中" }, h("i"), h("i"), h("i"));
}

function MemTraceStep(props) {
	const step = props.step || {};
	const data = props.data || {};
	const kind = step.kind;
	const id = step.id ? String(step.id) : "";
	const missing = step.status === "missing";
	let body = null;
	let extra = null;

	if (kind === "raw") {
		const raw = data.raw;
		body = raw ? short(raw.text, 400) : "缺失";
		extra = raw
			? h("span", { className: "fy-mp-meta" },
				raw.vis && raw.vis.cls ? h("span", { className: "fy-tag" }, raw.vis.cls) : null,
				raw.platform || raw.chat ? h("span", { className: "fy-tag" }, [raw.platform, raw.chat].filter(Boolean).join(" ")) : null)
			: null;
	} else if (kind === "ep") {
		const ep = data.ep;
		body = ep ? (ep.gist || ep.quote || "") : "缺失";
		extra = ep
			? h("span", { className: "fy-mp-meta" },
				ep.who && (ep.who.name || ep.who.kind) ? h("span", { className: "fy-tag" }, ep.who.name || ep.who.kind) : null,
				ep.day ? h("span", { className: "fy-tag" }, ep.day) : null)
			: null;
	} else if (kind === "story") {
		const story = data.story;
		const epId = data.ep && data.ep.id;
		const bullets = memStoryBullets(story, epId);
		body = story
			? h("div", null,
				story.title ? h("div", { className: "fy-mp-sub" }, short(story.title, 160)) : null,
				bullets.map((bullet, i) => h("div", { className: "fy-gi-bullet", key: i },
					short(bullet.text, 240),
					h("span", { className: "fy-mp-kw" }, bullet.epIds.map((ep) =>
						h("button", { type: "button", className: "fy-mp-id", key: ep, onClick: () => props.onOpen(ep) }, ep))))))
			: "缺失";
	} else if (kind === "topic") {
		const topic = (data.topics || []).find((x) => String(x.id) === id);
		body = topic ? topic.name || topic.id : id;
		extra = topic && topic.score != null
			? h("span", { className: "fy-mp-meta" }, h("span", { className: "fy-tag" }, "分 " + topic.score),
				topic.via ? h("span", { className: "fy-tag" }, topic.via) : null) : null;
	} else if (kind === "fact") {
		const fact = (data.facts || []).find((x) => String(x.id) === id);
		body = fact ? [fact.s, fact.p, fact.o].filter(Boolean).join(" ") : id;
		extra = fact
			? h("span", { className: "fy-mp-meta" },
				fact.status ? h("span", { className: "fy-tag" }, fact.status) : null,
				fact.conf ? h("span", { className: "fy-tag" }, "置信 " + fact.conf) : null) : null;
	} else if (kind === "alarm") {
		const alarm = (data.alarms || []).find((x) => String(x.id) === id);
		body = alarm ? alarm.text : id;
		extra = alarm
			? h("span", { className: "fy-mp-meta" },
				alarm.state ? h("span", { className: "fy-tag" }, MEM_ALARM_STATE[alarm.state] || alarm.state) : null,
				alarm.dueAt ? h("span", { className: "fy-tag" }, whenText(alarm.dueAt)) : null) : null;
	}

	const current = data.ep && String(data.ep.id) === id;
	const jump = kind === "story" && id ? () => props.onJump("story", id)
		: kind === "alarm" && id ? () => props.onJump("alarms", id)
			: (kind === "topic" || kind === "fact") && id ? () => (props.hasNode && props.hasNode(id) && props.onFly ? props.onFly(id) : props.onOpen(id))
				: kind === "ep" && id && !current ? () => props.onOpen(id) : null;
	const idNode = id
		? (jump
			? h("button", { type: "button", className: "fy-mp-id", onClick: jump }, id)
			: h("span", { className: "fy-mp-id" }, id))
		: null;

	return h("li", {
		className: "fy-gi-step", "data-kind": kind || "raw", "data-branch": kind === "topic" || kind === "fact" || kind === "alarm" ? "1" : undefined,
		"data-missing": missing ? "1" : undefined,
	},
		h("div", { className: "fy-gi-step-head" },
			h("span", { className: "fy-tag fy-gi-kindtag" }, MEM_TRACE_LABEL[kind] || kind || "?"),
			idNode,
			missing ? h("span", { className: "fy-tag fy-gi-tag-warn" }, "缺失") : null,
			extra),
		body ? h("div", { className: "fy-gi-step-body" }, body) : null);
}

// 荧光溯源脊线：原文 → 情景 → 日故事 → 话题 / 事实 / 闹钟
function MemTraceSpine(props) {
	const trace = props.trace;
	if (!trace || trace.status === "loading") return h(MemSkeleton);
	if (trace.status === "error") {
		return h("div", { className: "fy-notice err" }, "读取失败：" + trace.error + " ",
			h("button", { type: "button", className: "fy-btn", onClick: () => props.onRetry && props.onRetry(trace.id) }, "重试"));
	}
	const steps = (trace.data && trace.data.trace) || [];
	return h("ol", { className: "fy-gi-spine fy-mp-trace" },
		steps.map((step, i) => h(MemTraceStep, {
			key: step.kind + ":" + (step.id || i) + ":" + i, step: step, data: trace.data,
			onOpen: props.onOpen, onJump: props.onJump, onFly: props.onFly, hasNode: props.hasNode,
		})));
}

function MemNeighborList(props) {
	const list = (props.items || []).slice(0, props.limit || 8);
	if (!list.length) return null;
	return h("div", { className: "fy-gi-section" },
		h("div", { className: "fy-gi-section-title" }, props.title),
		h("div", { className: "fy-gi-links" }, list.map((n) => h("button", {
			type: "button", className: "fy-gi-link", key: n.id, "data-kind": n.kind, "data-platform": n.plat || galPlatformKey(n.platform) || undefined,
			onClick: () => props.onFly(n.id),
		},
			h("i", { className: "fy-gi-link-dot" }),
			h("span", { className: "fy-gi-link-text" }, short(n.summary || n.label, 36)),
			n.at ? h("span", { className: "fy-gi-link-time" }, memStamp(n)) : null))));
}

function GalaxyInspector(props) {
	const node = props.node;
	const onClose = props.onClose;
	useEffect(() => {
		if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
		const onKey = (e) => { if (e && e.key === "Escape" && onClose) onClose(); };
		window.addEventListener("keydown", onKey);
		return () => {
			if (typeof window.removeEventListener === "function") window.removeEventListener("keydown", onKey);
		};
	}, [onClose]);
	if (!node) return null;

	const plat = galPlatformKey(node.platform);
	const meta = MEM_PLATFORMS[plat];
	const neighbors = memNeighbors(props.nodes, props.edges, node.id);
	const kindLabel = MEM_KIND_LABEL[node.kind] || node.kind;
	const traceHere = props.trace && props.trace.id === node.id ? props.trace : null;
	const sections = [];

	if (node.kind === "topic") {
		sections.push(h("div", { className: "fy-gi-chips", key: "chips" },
			h("span", { className: "fy-chip" }, "情景 ", h("b", null, node.epCount || 0)),
			(node.kw || []).map((kw) => h("span", { className: "fy-tag fy-gi-kw", key: kw }, kw))));
		sections.push(h(MemNeighborList, { key: "eps", title: "星座成员", items: neighbors.filter((n) => n.kind !== "topic"), onFly: props.onFly, limit: 10 }));
		// 话题的父子关系（原「联想」页）：边 kind="parent" 方向是 子 → 父
		const upIds = new Set();
		const downIds = new Set();
		for (const e of props.edges || []) {
			if (e.kind !== "parent") continue;
			if (String(e.from) === String(node.id)) upIds.add(String(e.to));
			else if (String(e.to) === String(node.id)) downIds.add(String(e.from));
		}
		const topicNeighbors = neighbors.filter((n) => n.kind === "topic");
		sections.push(h(MemNeighborList, { key: "up", title: "上级话题", items: topicNeighbors.filter((n) => upIds.has(String(n.id))), onFly: props.onFly }));
		sections.push(h(MemNeighborList, { key: "down", title: "下级话题", items: topicNeighbors.filter((n) => downIds.has(String(n.id))), onFly: props.onFly }));
		sections.push(h(MemNeighborList, { key: "rel", title: "相邻话题", items: topicNeighbors.filter((n) => !upIds.has(String(n.id)) && !downIds.has(String(n.id))), onFly: props.onFly }));
	} else if (node.kind === "episode") {
		sections.push(h("p", { className: "fy-gi-text", key: "text" }, node.summary || node.label));
		sections.push(h("div", { className: "fy-gi-chips", key: "who" },
			node.who && (node.who.name || node.who.kind) ? h("span", { className: "fy-tag" }, node.who.name || node.who.kind) : null,
			node.salience != null ? h("span", { className: "fy-tag" }, "显著度 " + Math.round(Number(node.salience) * 100) + "%") : null));
		sections.push(h(MemStrengthGauge, { key: "gauge", strength: node.strength, due: node.due }));
		sections.push(h("div", { className: "fy-gi-actions", key: "wake" },
			h(MemWakeButton, { id: node.id, onWake: props.onWake })));
		sections.push(h(MemNeighborList, { key: "rel", title: "关联星体", items: neighbors, onFly: props.onFly }));
	} else if (node.kind === "fact") {
		sections.push(h("div", { className: "fy-gi-chips", key: "chips" },
			node.disputed ? h("span", { className: "fy-tag fy-gi-tag-warn" }, "存疑") : h("span", { className: "fy-tag fy-gi-tag-ok" }, "已确立")));
		sections.push(h(MemConfBar, { key: "conf", value: node.conf, tone: node.disputed ? "amber" : "cyan" }));
		sections.push(h(MemNeighborList, { key: "ev", title: "证据情景", items: neighbors, onFly: props.onFly }));
	} else if (node.kind === "entity") {
		sections.push(h(MemNeighborList, { key: "ev", title: "出现于", items: neighbors, onFly: props.onFly }));
	} else {
		sections.push(h("p", { className: "fy-gi-text fy-gi-dream-text", key: "text" }, node.text || node.label));
		sections.push(h("div", { className: "fy-gi-chips", key: "chips" },
			h("span", { className: "fy-tag fy-gi-dreamtag" }, MEM_DREAM_KIND[node.dreamKind] || node.dreamKind || "梦")));
		sections.push(h(MemConfBar, { key: "conf", value: node.conf, tone: "violet" }));
		sections.push(h("div", { className: "fy-gi-section", key: "prov" },
			h("div", { className: "fy-gi-section-title" }, "溯源情景"),
			h("div", { className: "fy-mp-kw" }, memAsArray(node.prov).map((id) =>
				h("button", { type: "button", className: "fy-mp-id", key: id, onClick: () => props.onOpen(id) }, id)))));
	}

	return h("aside", { className: "fy-gi fy-mp-drawer", role: "dialog", "aria-label": "星体检视", "data-kind": node.kind },
		h("div", { className: "fy-gi-head" },
			h("span", { className: "fy-gi-kind", "data-kind": node.kind }, kindLabel),
			meta && plat ? h("span", { className: "fy-gi-plat", "data-platform": plat },
				h(ChannelGlyph, { channel: plat, size: 13 }), meta.label) : null,
			memStamp(node) ? h("span", { className: "fy-gi-time" }, memStamp(node)) : null,
			h("button", { type: "button", className: "fy-btn fy-icon-btn fy-gi-close", onClick: onClose, "aria-label": "关闭检视" }, "✕")),
		h("div", { className: "fy-gi-body" },
			h("h3", { className: "fy-gi-title" }, node.kind === "episode" || node.kind === "dream" ? kindLabel : node.label),
			sections,
			node.kind === "episode" ? h("div", { className: "fy-gi-section" },
				h("div", { className: "fy-gi-section-title" }, "溯源脊线"),
				traceHere
					? h(MemTraceSpine, { trace: traceHere, onOpen: props.onOpen, onJump: props.onJump, onFly: props.onFly, hasNode: props.hasNode, onRetry: props.onRetry })
					: h(MemSkeleton)) : null));
}

// 溯源抽屉（兼容旧契约）：非星海内的情景 id 直接在此展开溯源脊线
function MemDrawer(props) {
	const trace = props.trace;
	const onClose = props.onClose;
	useEffect(() => {
		if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
		const onKey = (e) => { if (e && e.key === "Escape" && onClose) onClose(); };
		window.addEventListener("keydown", onKey);
		return () => {
			if (typeof window.removeEventListener === "function") window.removeEventListener("keydown", onKey);
		};
	}, [onClose]);

	return h("aside", { className: "fy-gi fy-mp-drawer", role: "dialog", "aria-label": "溯源" },
		h("div", { className: "fy-gi-head" },
			h("span", { className: "fy-gi-kind", "data-kind": "trace" }, "溯源"),
			h("button", { type: "button", className: "fy-btn fy-icon-btn fy-gi-close", onClick: onClose, "aria-label": "关闭溯源" }, "×")),
		h("div", { className: "fy-gi-body" },
			h(MemTraceSpine, { trace: trace, onOpen: props.onOpen, onJump: props.onJump, onFly: props.onFly, hasNode: props.hasNode, onRetry: props.onRetry })));
}

__test.MemDrawer = MemDrawer;
__test.GalaxyInspector = GalaxyInspector;
__test.MemTraceSpine = MemTraceSpine;
__test.memNeighbors = memNeighbors;
__test.memStoryBullets = memStoryBullets;
