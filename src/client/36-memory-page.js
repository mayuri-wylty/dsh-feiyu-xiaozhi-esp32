// ===== MemoryPage =====
// 八层记忆只读页：页内顶部 tab（时间线 / 日故事 / 月记 / 话题 / 联想 / 复习 / 梦 / 闹钟）。
// 数据每个 tab 首次进入才拉；空态说「还没有记录」，加载是骨架行，失败留在行内并可重试。
const MEM_TABS = [
	{ id: "timeline", label: "时间线" },
	{ id: "story", label: "日故事" },
	{ id: "journal", label: "月记" },
	{ id: "topics", label: "话题" },
	{ id: "links", label: "联想", tip: "联想：话题之间的父子关系" },
	{ id: "review", label: "复习" },
	{ id: "dream", label: "梦" },
	{ id: "alarms", label: "闹钟" },
];

function memorySpec(tab, day, month) {
	switch (tab) {
		case "story": return { key: "story:" + day, view: "story", params: { day: day } };
		case "journal": return { key: "journal:" + month, view: "journal", params: { month: month, lines: 40 } };
		case "topics": return { key: "topics", view: "topics", params: { limit: 50 } };
		case "links": return { key: "links", view: "topics", params: { depth: 3, limit: 200 } };
		case "review": return { key: "review", view: "review", params: { state: "all" } };
		case "dream": return { key: "dream", view: "dream", params: { limit: 30 } };
		case "alarms": return { key: "alarms", view: "alarms", params: {} };
		default: return { key: "timeline", view: "timeline", params: { limit: 100 } };
	}
}

const MEM_SCOPE = { private: "私聊", group: "群聊", public: "公开" };
const MEM_ALARM_STATE = {
	pending: "等待", fired: "已响", missed: "错过", done: "完成", acked: "已确认",
	cancelled: "取消", canceled: "取消", expired: "过期", dismissed: "忽略", closed: "关闭",
};
const MEM_DREAM_KIND = { replay: "重放", extract: "提炼", reorganize: "整理", forget: "遗忘", narrate: "自述" };
const MEM_TRACE = { raw: "原文", ep: "情景", story: "故事", topic: "话题", fact: "事实", alarm: "闹钟" };
const MEM_ATLAS_TONES = ["cyan", "blue", "emerald", "indigo"];
const memTraceLevel = (kind) => kind === "raw" ? ""
	: kind === "ep" ? " fy-mp-trace-ep"
		: kind === "story" ? " fy-mp-trace-story" : " fy-mp-trace-topic";

const memTopicKey = (node, idx) => String((node && (node.id || node.name)) || ("t-" + idx));

const memThreadTitle = (thread, i) => {
	for (const key of ["title", "name", "topic", "label"]) {
		const v = thread && thread[key];
		if (typeof v === "string" && v.trim()) return v;
	}
	return "第" + (i + 1) + "段";
};
const memEpIds = (value) => {
	if (Array.isArray(value)) return value.map(String);
	if (value === undefined || value === null || value === "") return [];
	return [String(value)];
};

// 艾宾浩斯记忆强度映射（0~100% 与高/中/低语义分级）
function memStrengthTier(strength) {
	const pct = Math.round(clampNum(Number(strength || 0) * 100, 0, 100));
	const tier = pct >= 75 ? "high" : pct >= 40 ? "mid" : "low";
	return { pct: pct, tier: tier };
}

// 确定性径向话题星图排布（零随机，保证截图与测试逐字节可复现）
function memAtlasLayout(topics, width, height) {
	const w = Number(width) > 0 ? Number(width) : 460;
	const h = Number(height) > 0 ? Number(height) : 176;
	const src = Array.isArray(topics) ? topics : [];
	const cx = Math.round(w / 2);
	const cy = Math.round(h / 2);
	if (!src.length) return { width: w, height: h, cx: cx, cy: cy, nodes: [], edges: [] };

	const ranked = src
		.map((item, idx) => ({
			idx: idx,
			id: memTopicKey(item, idx),
			name: String((item && (item.name || item.id)) || "?"),
			epCount: Math.max(0, Number(item && item.epCount) || 0),
			weight: Math.max(0, Number(item && item.weight) || 0),
			kw: Array.isArray(item && item.kw) ? item.kw.map(String).filter(Boolean) : [],
		}))
		.sort((a, b) => (b.epCount - a.epCount) || (b.weight - a.weight) || (a.idx - b.idx))
		.slice(0, 14);

	let maxEp = 1;
	for (const item of ranked) {
		if (item.epCount > maxEp) maxEp = item.epCount;
	}

	const n = ranked.length;
	const nodes = [];
	for (let i = 0; i < n; i++) {
		const item = ranked[i];
		const ratio = maxEp > 0 ? clampNum(item.epCount / maxEp, 0, 1) : 0.5;
		const r = Math.round((n === 1 ? 13 : lerpNum(6.5, 14.5, Math.sqrt(ratio))) * 10) / 10;
		let x = cx;
		let y = cy;
		if (n === 1) {
			x = cx;
			y = cy - 6;
		} else if (n === 2) {
			const dx = Math.round(w * 0.215);
			const dy = Math.round(h * 0.09);
			x = i === 0 ? cx - dx : cx + dx;
			y = i === 0 ? cy - dy : cy + dy;
		} else {
			const innerCount = Math.min(5, Math.ceil(n * 0.44));
			const isInner = i < innerCount;
			const ringCount = isInner ? innerCount : (n - innerCount);
			const pos = isInner ? i : (i - innerCount);
			const phase = isInner ? -0.45 : (-0.45 + Math.PI / Math.max(1, ringCount));
			const angle = phase + (Math.PI * 2 * pos) / Math.max(1, ringCount);
			const rx = isInner ? w * 0.205 : w * 0.39;
			const ry = isInner ? h * 0.24 : h * 0.365;
			x = Math.round(clampNum(cx + Math.cos(angle) * rx, 44, w - 44));
			y = Math.round(clampNum(cy + Math.sin(angle) * ry, 28, h - 30));
		}
		nodes.push({
			id: item.id,
			name: item.name,
			label: short(item.name, 7),
			epCount: item.epCount,
			weight: item.weight,
			kw: item.kw,
			x: x,
			y: y,
			r: r,
			tone: MEM_ATLAS_TONES[i % MEM_ATLAS_TONES.length],
		});
	}

	const edges = [];
	const seen = new Set();
	const addEdge = (a, b, shared) => {
		const k = a.id < b.id ? a.id + "::" + b.id : b.id + "::" + a.id;
		if (seen.has(k)) return;
		seen.add(k);
		edges.push({ key: k, from: a.id, to: b.id, x1: a.x, y1: a.y, x2: b.x, y2: b.y, shared: !!shared });
	};
	for (let i = 0; i < nodes.length; i++) {
		if (!nodes[i].kw.length) continue;
		const kwSet = new Set(nodes[i].kw);
		for (let j = i + 1; j < nodes.length; j++) {
			if (nodes[j].kw.some((k) => kwSet.has(k))) addEdge(nodes[i], nodes[j], true);
		}
	}
	for (let i = 0; i < nodes.length; i++) {
		if (nodes.length === 2 && i === 0) addEdge(nodes[0], nodes[1], false);
		else if (nodes.length >= 3) addEdge(nodes[i], nodes[(i + 1) % nodes.length], false);
	}

	return { width: w, height: h, cx: cx, cy: cy, nodes: nodes, edges: edges };
}

// 找到故事里引用该情景的 bullet（用于 drawer 里「故事」这一跳）
function storyBulletsFor(story, epId) {
	const out = [];
	const want = String(epId || "");
	const seen = new Set();
	const walk = (node, thread, depth) => {
		if (!node || depth > 8 || out.length > 30) return;
		if (Array.isArray(node)) { for (const item of node) walk(item, thread, depth + 1); return; }
		if (typeof node !== "object") return;
		const ids = [].concat(memEpIds(node.epIds), memEpIds(node.epId));
		const text = node.text || node.quote;
		if (ids.includes(want) && typeof text === "string" && text.trim() && !seen.has(text)) {
			seen.add(text);
			out.push({ text: text, thread: thread, epIds: ids });
			return;
		}
		const nextThread = typeof node.title === "string" ? node.title : thread;
		for (const value of Object.values(node)) {
			if (value && typeof value === "object") walk(value, nextThread, depth + 1);
		}
	};
	walk(story && story.threads, "", 0);
	return out;
}

function MemSkeleton() {
	return h("div", { className: "fy-mp-skel", "aria-label": "读取中" }, h("i"), h("i"), h("i"));
}

function MemState(props) {
	const entry = props.entry;
	if (!entry || entry.status === "loading") return h(MemSkeleton);
	if (entry.status === "error") {
		return h("div", { className: "fy-notice err" },
			"读取失败：" + entry.error + " ",
			h("button", { type: "button", className: "fy-btn", onClick: props.onRetry }, "重试"));
	}
	const data = entry.data;
	if (props.empty && props.empty(data)) return h("div", { className: "fy-mp-empty" }, "还没有记录");
	return props.render(data);
}

function MemDay(props) {
	const [open, setOpen] = useState(!!props.defaultOpen);
	const items = (props.day && props.day.items) || [];
	const groups = [];
	const index = {};
	for (const item of items) {
		const name = item.storyThread || "未入故事";
		if (!(name in index)) { index[name] = groups.length; groups.push({ name: name, items: [] }); }
		groups[index[name]].items.push(item);
	}
	return h("div", Object.assign({ className: "fy-mp-day", "data-open": open ? "1" : "0" }, spotlightProps()),
		h("button", {
			type: "button", className: "fy-mp-day-head", "aria-expanded": open ? "true" : "false",
			onClick: () => setOpen(!open),
		},
			h("b", null, String((props.day && props.day.day) || "")),
			props.day && props.day.title && props.day.title !== props.day.day
				? h("span", { className: "fy-mp-sub" }, props.day.title) : null,
			h("span", { className: "fy-mp-day-count" },
				(props.day && props.day.count != null ? props.day.count : items.length) + " 条")),
		h("div", { className: "fy-mp-day-body", style: { display: open ? "block" : "none" } },
			groups.map((group) => h("div", { className: "fy-mp-thread", key: group.name },
				h("div", { className: "fy-mp-thread-title" }, group.name),
				group.items.map((item, i) => h("button", {
					type: "button", className: "fy-mp-item", "data-scope": item.scope || "private", key: item.id || i,
					onClick: () => props.onOpen(item.id),
				},
					h("span", { className: "fy-mp-time" }, clockOf(item.at)),
					h("span", { className: "fy-mp-who" }, (item.who && (item.who.name || item.who.kind)) || "?"),
					h("span", { className: "fy-mp-text" }, short(item.text, 200)),
					h("span", { className: "fy-mp-meta" },
						item.scope && item.scope !== "private"
							? h("span", { className: "fy-tag" }, MEM_SCOPE[item.scope] || item.scope) : null)))))));
}

function MemLegacy(props) {
	if (props.error) {
		return h("div", { className: "fy-notice err" }, "旧库读取失败：" + props.error + " ",
			h("button", { type: "button", className: "fy-btn", onClick: props.onRetry }, "重试"));
	}
	if (!props.legacy) return null;
	const recent = Array.isArray(props.legacy.recent) ? props.legacy.recent.slice().reverse() : [];
	return h("div", { className: "fy-mp-legacy" },
		h("div", { className: "fy-mp-legacy-title" }, "旧库最近"),
		recent.length
			? h("div", { className: "fy-mem" }, recent.map((row, i) => h("div", { className: "fy-mem-item", key: i },
				h("b", null, row.role === "assistant" ? "她" : "对方"),
				h("span", { className: "fy-tag" }, String(row.chatId || "").split(":")[0] || row.platform || "?"),
				short(row.text, 96))))
			: h("div", { className: "fy-mp-empty" }, "还没有记录"));
}

function MemTimeline(props) {
	const legacyHas = !!(props.legacy && Array.isArray(props.legacy.recent) && props.legacy.recent.length);
	const legacyPending = !props.legacy && !props.legacyError;
	return h("div", null,
		h(MemState, {
			entry: props.entry, onRetry: props.onRetry,
			// 新时间线空了、但旧库还有最近记忆/还在读时，不显示「还没有记录」——旧库列表就在下面。
			empty: (data) => !legacyHas && !legacyPending
				&& (!data || !Array.isArray(data.days) || data.days.length === 0),
			render: (data) => h("div", null, ((data && data.days) || []).map((day, i) => h(MemDay, {
				key: day.day || i, day: day, defaultOpen: i === 0, onOpen: props.onOpen,
			}))),
		}),
		h(MemLegacy, { legacy: props.legacy, error: props.legacyError, onRetry: props.onLegacyRetry }));
}

function MemStoryDoc(props) {
	const doc = props.doc || {};
	const opens = Array.isArray(doc.open) ? doc.open : [];
	return h("div", { className: "fy-mp-story" },
		doc.title || doc.journalLine
			? h("div", Object.assign({ className: "fy-mp-story-banner" }, spotlightProps()),
				h("div", { className: "fy-mp-legacy-title" }, short(doc.title || doc.journalLine, 160)))
			: null,
		h("div", { className: "fy-mp-story-strip" },
			(doc.threads || []).map((thread, i) => {
				const bullets = Array.isArray(thread && thread.bullets) ? thread.bullets : [];
				return h("div", Object.assign({ className: "fy-mp-thread fy-mp-story-card", key: (thread && thread.id) || i }, spotlightProps()),
					h("div", { className: "fy-mp-thread-title" }, memThreadTitle(thread, i)),
					bullets.map((bullet, bi) => h("div", { className: "fy-mp-row", key: bi },
						h("span", { className: "fy-mp-text fy-mp-wrap" }, short(bullet && bullet.text, 240)),
						h("span", { className: "fy-mp-kw" }, memEpIds(bullet && bullet.epIds).map((id) =>
							h("button", { type: "button", className: "fy-mp-id", key: id, onClick: () => props.onOpen(id) }, id))))));
			})),
		doc.owner && doc.owner.digest ? h("div", { className: "fy-mp-sub fy-mp-story-digest" }, short(doc.owner.digest, 240)) : null,
		opens.length ? h("div", { className: "fy-mp-thread fy-mp-story-open" },
			opens.map((item, i) => h("div", { className: "fy-mp-row", key: i },
				h("span", { className: "fy-mp-text fy-mp-wrap" },
					short(typeof item === "string" ? item : (item && (item.text || item.title)) || "", 200))))) : null);
}

function MemJournal(props) {
	return h(MemState, {
		entry: props.entry, onRetry: props.onRetry,
		empty: (data) => !data || !Array.isArray(data.lines) || data.lines.length === 0,
		render: (data) => h("div", { className: "fy-ma-list fy-ma-journal" }, (data.lines || []).map((line, i) => h("button", {
			type: "button", className: "fy-mp-rowbtn fy-ma-journal-row", key: i, onClick: () => props.onDay(line.day),
		},
			h("span", { className: "fy-mp-time" }, String(line.day || "")),
			h("span", { className: "fy-mp-text" }, short(line.text, 240)),
			line.rev > 1 ? h("span", { className: "fy-mp-meta" }, h("span", { className: "fy-tag" }, "第 " + line.rev + " 版")) : null))),
	});
}

function MemTopicAtlas(props) {
	const atlas = memAtlasLayout(props.topics, 460, 176);
	if (!atlas.nodes.length) return null;
	const activeId = props.activeId || "";
	const pinnedId = props.pinnedId || "";
	const focusNode = activeId ? atlas.nodes.find((n) => n.id === activeId) : null;
	let totalEp = 0;
	for (const node of atlas.nodes) totalEp += node.epCount;

	return h("div", Object.assign({ className: "fy-ma-atlas-wrap" }, spotlightProps()),
		h("svg", {
			className: "fy-ma-atlas",
			viewBox: "0 0 460 176",
			role: "img",
			"aria-label": "话题星图",
		},
			h("defs", null,
				h("radialGradient", { id: "fy-ma-aura", cx: "50%", cy: "50%", r: "50%" },
					h("stop", { offset: "0%", stopColor: "var(--fy-accent-2)", stopOpacity: "0.24" }),
					h("stop", { offset: "58%", stopColor: "var(--fy-accent)", stopOpacity: "0.08" }),
					h("stop", { offset: "100%", stopColor: "var(--fy-accent)", stopOpacity: "0" })),
				h("radialGradient", { id: "fy-ma-star-cyan", cx: "35%", cy: "30%", r: "70%" },
					h("stop", { offset: "0%", stopColor: "#e0f7ff" }),
					h("stop", { offset: "52%", stopColor: "var(--fy-accent-2)" }),
					h("stop", { offset: "100%", stopColor: "var(--fy-accent)" })),
				h("radialGradient", { id: "fy-ma-star-blue", cx: "35%", cy: "30%", r: "70%" },
					h("stop", { offset: "0%", stopColor: "#dbeafe" }),
					h("stop", { offset: "54%", stopColor: "var(--fy-accent)" }),
					h("stop", { offset: "100%", stopColor: "#4f46e5" })),
				h("radialGradient", { id: "fy-ma-star-emerald", cx: "35%", cy: "30%", r: "70%" },
					h("stop", { offset: "0%", stopColor: "#d1fae5" }),
					h("stop", { offset: "55%", stopColor: "var(--fy-ok)" }),
					h("stop", { offset: "100%", stopColor: "var(--fy-accent-2)" })),
				h("radialGradient", { id: "fy-ma-star-indigo", cx: "35%", cy: "30%", r: "70%" },
					h("stop", { offset: "0%", stopColor: "#e0e7ff" }),
					h("stop", { offset: "55%", stopColor: "#6366f1" }),
					h("stop", { offset: "100%", stopColor: "var(--fy-accent)" }))),
			h("ellipse", { className: "fy-ma-aura-bg", cx: atlas.cx, cy: atlas.cy, rx: 196, ry: 74, fill: "url(#fy-ma-aura)" }),
			h("ellipse", { className: "fy-ma-orbit", cx: atlas.cx, cy: atlas.cy, rx: 178, ry: 66 }),
			h("ellipse", { className: "fy-ma-orbit fy-ma-orbit-in", cx: atlas.cx, cy: atlas.cy, rx: 96, ry: 42 }),
			h("line", { className: "fy-ma-axis", x1: 24, y1: atlas.cy, x2: 436, y2: atlas.cy }),
			h("line", { className: "fy-ma-axis", x1: atlas.cx, y1: 14, x2: atlas.cx, y2: 162 }),
			h("circle", { className: "fy-ma-hub", cx: atlas.cx, cy: atlas.cy, r: 3.5 }),
			atlas.nodes.map((node) => h("line", {
				key: "ray-" + node.id,
				className: "fy-ma-ray",
				"data-lit": activeId === node.id ? "1" : undefined,
				x1: atlas.cx, y1: atlas.cy, x2: node.x, y2: node.y,
			})),
			atlas.edges.map((edge) => {
				const lit = !!(activeId && (edge.from === activeId || edge.to === activeId));
				return h("line", {
					key: edge.key,
					className: "fy-ma-edge",
					"data-shared": edge.shared ? "1" : undefined,
					"data-lit": lit ? "1" : undefined,
					x1: edge.x1, y1: edge.y1, x2: edge.x2, y2: edge.y2,
				});
			}),
			atlas.nodes.map((node) => {
				const isLit = activeId === node.id;
				const isPinned = pinnedId === node.id;
				const dim = !!(activeId && !isLit);
				const labelY = node.y > 142 ? node.y - node.r - 6 : node.y + node.r + 13;
				return h("g", {
					key: node.id,
					className: "fy-ma-star",
					role: "button",
					tabIndex: 0,
					"aria-label": node.name + " " + node.epCount + " 条情景",
					"aria-pressed": isPinned ? "true" : "false",
					"data-tone": node.tone,
					"data-lit": isLit ? "1" : undefined,
					"data-dim": dim ? "1" : undefined,
					onMouseEnter: () => props.onHover && props.onHover(node.id),
					onMouseLeave: () => props.onHover && props.onHover(""),
					onFocus: () => props.onHover && props.onHover(node.id),
					onBlur: () => props.onHover && props.onHover(""),
					onClick: () => props.onToggle && props.onToggle(node.id),
					onKeyDown: (e) => {
						if (e && (e.key === "Enter" || e.key === " ")) {
							if (typeof e.preventDefault === "function") e.preventDefault();
							if (props.onToggle) props.onToggle(node.id);
						}
					},
				},
					h("circle", { className: "fy-ma-star-halo", cx: node.x, cy: node.y, r: Math.round((node.r + 7) * 10) / 10 }),
					h("circle", { className: "fy-ma-star-ring", cx: node.x, cy: node.y, r: Math.round((node.r + 3) * 10) / 10 }),
					h("circle", { className: "fy-ma-star-core", cx: node.x, cy: node.y, r: node.r, fill: "url(#fy-ma-star-" + node.tone + ")" }),
					h("text", { className: "fy-ma-star-label", x: node.x, y: labelY, textAnchor: "middle" }, node.label));
			})),
		h("div", { className: "fy-ma-atlas-bar" },
			focusNode
				? [
					h("b", { className: "fy-ma-atlas-name", key: "n" }, focusNode.name),
					h("span", { className: "fy-tag", key: "c" }, focusNode.epCount + " 情景"),
					focusNode.kw.slice(0, 5).map((kw, ki) => h("span", { className: "fy-tag fy-ma-kw-lit", key: "k-" + ki + "-" + kw }, kw)),
				]
				: [
					h("span", { className: "fy-tag", key: "tc" }, atlas.nodes.length + " 话题"),
					h("span", { className: "fy-tag", key: "ec" }, totalEp + " 情景"),
				]));
}

function MemTopics(props) {
	const [hoverId, setHoverId] = useState("");
	const [pinnedId, setPinnedId] = useState("");
	const activeId = hoverId || pinnedId;
	const togglePin = useCallback((id) => {
		setPinnedId((prev) => (prev === id ? "" : id));
	}, []);
	return h(MemState, {
		entry: props.entry, onRetry: props.onRetry,
		empty: (data) => !Array.isArray(data) || data.length === 0,
		render: (data) => h("div", { className: "fy-ma-topics" },
			h(MemTopicAtlas, {
				topics: data,
				activeId: activeId,
				pinnedId: pinnedId,
				onHover: setHoverId,
				onToggle: togglePin,
			}),
			h("div", { className: "fy-ma-list" }, data.map((node, idx) => {
				const nid = memTopicKey(node, idx);
				const isOn = activeId === nid;
				return h("div", {
					className: "fy-mp-row fy-ma-topic-row",
					key: nid,
					"data-active": isOn ? "1" : undefined,
					onMouseEnter: () => setHoverId(nid),
					onMouseLeave: () => setHoverId(""),
					onClick: () => togglePin(nid),
				},
					h("b", null, node.name || node.id),
					Array.isArray(node.kw) && node.kw.length
						? h("span", { className: "fy-mp-kw" }, node.kw.map((kw) => h("span", { className: "fy-tag", key: kw }, kw))) : null,
					h("span", { className: "fy-mp-meta" },
						h("span", { className: "fy-chip" }, "情景 ", h("b", null, node.epCount || 0)),
						node.weight ? h("span", { className: "fy-chip" }, "权重 ", h("b", null, node.weight)) : null));
			}))),
	});
}

function MemTree(props) {
	return h("div", { className: "fy-ma-tree" }, (props.nodes || []).map((node) => h("div", { className: "fy-ma-tree-node", key: node.id || node.name },
		h("div", { className: "fy-mp-row fy-ma-tree-row" },
			h("b", null, node.name || node.id),
			h("span", { className: "fy-mp-meta" }, h("span", { className: "fy-chip" }, "情景 ", h("b", null, node.epCount || 0)))),
		Array.isArray(node.children) && node.children.length
			? h("div", { className: "fy-mp-tree-children" }, h(MemTree, { nodes: node.children })) : null)));
}

function MemLinks(props) {
	return h(MemState, {
		entry: props.entry, onRetry: props.onRetry,
		empty: (data) => !Array.isArray(data) || data.length === 0,
		render: (data) => h("div", { className: "fy-ma-list fy-ma-links" }, h(MemTree, { nodes: data })),
	});
}

function MemReview(props) {
	return h(MemState, {
		entry: props.entry, onRetry: props.onRetry,
		empty: (data) => !Array.isArray(data) || data.length === 0,
		render: (data) => h("div", { className: "fy-ma-list fy-ma-reviews" }, data.map((row) => {
			const st = memStrengthTier(row.strength);
			return h("button", {
				type: "button",
				className: "fy-mp-rowbtn fy-ma-review",
				key: row.id,
				"data-tier": st.tier,
				"data-due": row.due ? "1" : undefined,
				onClick: () => props.onOpen(row.id),
			},
				h("span", { className: "fy-ma-review-head" },
					h("span", { className: "fy-mp-text" }, short(row.text, 200)),
					h("span", { className: "fy-mp-meta" },
						row.due ? h("span", { className: "fy-tag fy-ma-tag-due" }, "到期") : null,
						row.decayed ? h("span", { className: "fy-tag fy-ma-tag-decay" }, "衰退") : null,
						h("span", { className: "fy-chip" }, "强度 ", h("b", null, st.pct + "%")),
						h("span", { className: "fy-chip", title: "复习间隔：按艾宾浩斯节奏安排下次复习" },
							"间隔 ", h("b", null, (row.stabilityDays || 0) + " 天")),
						row.nextAt ? h("span", { className: "fy-chip" }, "下次 ", h("b", null, whenText(row.nextAt))) : null,
						row.lapses ? h("span", { className: "fy-tag fy-ma-tag-warn" }, "忘 " + row.lapses + " 次") : null)),
				h("span", { className: "fy-ma-strength", "data-tier": st.tier, "aria-hidden": "true" },
					h("span", { className: "fy-ma-strength-fill", "data-tier": st.tier, style: { width: st.pct + "%" } })));
		})),
	});
}

function MemDream(props) {
	return h(MemState, {
		entry: props.entry, onRetry: props.onRetry,
		empty: (data) => !Array.isArray(data) || data.length === 0,
		render: (data) => h("div", { className: "fy-ma-list fy-ma-dreams" }, data.map((row, i) => h("div", {
			className: "fy-mp-row fy-ma-dream-row", "data-kind": row.kind || "dream", key: row.id || i,
		},
			h("span", { className: "fy-mp-time" }, String(row.day || "")),
			h("span", { className: "fy-tag fy-ma-dream-tag" }, MEM_DREAM_KIND[row.kind] || row.kind || "梦"),
			h("span", { className: "fy-mp-text fy-mp-wrap" }, short(row.text, 300)),
			h("span", { className: "fy-mp-meta" },
				memEpIds(row.prov).map((id) => h("button", { type: "button", className: "fy-mp-id", key: id, onClick: () => props.onOpen(id) }, id)),
				memEpIds(row.topics).map((id) => h("span", { className: "fy-tag", key: id }, id)),
				row.conf ? h("span", { className: "fy-chip" }, "置信 ", h("b", null, row.conf)) : null)))),
	});
}

function MemAlarms(props) {
	return h(MemState, {
		entry: props.entry, onRetry: props.onRetry,
		empty: (data) => !Array.isArray(data) || data.length === 0,
		render: (data) => h("div", { className: "fy-ma-list fy-ma-alarms" }, data.map((row) => h("div", {
			className: "fy-mp-row fy-ma-alarm-row", "data-state": row.state || "pending", key: row.id,
		},
			h("span", { className: "fy-tag fy-ma-alarm-tag" }, MEM_ALARM_STATE[row.state] || row.state || ""),
			h("b", null, short(row.text, 200)),
			h("span", { className: "fy-mp-meta" },
				row.dueAt ? h("span", { className: "fy-chip" }, "到点 ", h("b", null, whenText(row.dueAt))) : null,
				row.acks != null ? h("span", { className: "fy-tag" }, "确认 " + row.acks) : null)))),
	});
}

function MemTraceRow(props) {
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
		const bullets = storyBulletsFor(story, epId);
		body = story
			? h("div", null,
				story.title ? h("div", { className: "fy-mp-sub" }, short(story.title, 160)) : null,
				bullets.map((bullet, i) => h("div", { className: "fy-mp-trace-bullet", key: i },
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

	const jump = kind === "story" && id ? () => props.onJump("story", id)
		: kind === "topic" && id ? () => props.onJump("topics", id)
			: kind === "alarm" && id ? () => props.onJump("alarms", id)
				: kind === "ep" && id ? () => props.onOpen(id) : null;
	const idNode = id
		? (jump
			? h("button", { type: "button", className: "fy-mp-id", onClick: jump }, id)
			: h("span", { className: "fy-mp-id" }, id))
		: null;

	return h("div", {
		className: "fy-mp-trace-row" + memTraceLevel(kind),
		"data-kind": kind || "raw",
		"data-missing": missing ? "1" : undefined,
	},
		h("div", { className: "fy-mp-trace-head" },
			h("span", { className: "fy-tag fy-ma-kind" }, MEM_TRACE[kind] || kind || "?"),
			idNode,
			missing ? h("span", { className: "fy-tag fy-ma-tag-warn" }, "缺失") : null,
			extra),
		body ? h("div", { className: "fy-mp-trace-bullet" }, body) : null);
}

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

	return h("aside", { className: "fy-mp-drawer", role: "dialog", "aria-label": "溯源" },
		h("div", { className: "fy-mp-drawer-head" },
			h("div", { className: "fy-card-title" }, "溯源"),
			h("button", { type: "button", className: "fy-btn fy-icon-btn", onClick: onClose, "aria-label": "关闭溯源" }, "×")),
		!trace || trace.status === "loading"
			? h(MemSkeleton)
			: trace.status === "error"
				? h("div", { className: "fy-notice err" }, "读取失败：" + trace.error + " ",
					h("button", { type: "button", className: "fy-btn", onClick: () => props.onRetry(trace.id) }, "重试"))
				: h("div", { className: "fy-mp-trace" },
					((trace.data && trace.data.trace) || []).map((step, i) =>
						h(MemTraceRow, {
							key: step.kind + ":" + (step.id || i) + ":" + i,
							step: step, data: trace.data, onOpen: props.onOpen, onJump: props.onJump,
						}))));
}

function MemoryPage() {
	const [tab, setTab] = useState("timeline");
	const [storyDay, setStoryDay] = useState(localToday);
	const [month, setMonth] = useState(localMonth);
	const [cache, setCache] = useState({});
	const cacheRef = useRef({});
	const [overview, setOverview] = useState(null);
	const [overviewErr, setOverviewErr] = useState("");
	const [legacy, setLegacy] = useState(null);
	const [legacyErr, setLegacyErr] = useState("");
	const [trace, setTrace] = useState(null);

	const closeTrace = useCallback(() => setTrace(null), []);

	const put = useCallback((key, entry) => {
		const next = Object.assign({}, cacheRef.current);
		next[key] = entry;
		cacheRef.current = next;
		setCache(next);
	}, []);

	const load = useCallback(async (key, view, params) => {
		put(key, { status: "loading" });
		try {
			const r = await memoryView(view, params);
			put(key, { status: "ok", data: r.data });
		} catch (e) {
			put(key, { status: "error", error: String((e && e.message) || e) });
		}
	}, [put]);

	const ensure = useCallback((spec) => {
		if (cacheRef.current[spec.key]) return;
		load(spec.key, spec.view, spec.params);
	}, [load]);

	const loadOverview = useCallback(async () => {
		setOverviewErr("");
		try {
			const r = await memoryView("overview");
			setOverview(r.data);
		} catch (e) {
			setOverviewErr(String((e && e.message) || e));
		}
	}, []);

	const loadLegacy = useCallback(async () => {
		setLegacyErr("");
		try {
			setLegacy(await api("/memory"));
		} catch (e) {
			setLegacyErr(String((e && e.message) || e));
		}
	}, []);

	const openTrace = useCallback(async (id) => {
		const target = String(id || "");
		if (!target) return;
		setTrace({ id: target, status: "loading" });
		try {
			const r = await memoryView("episode", { id: target });
			setTrace({ id: target, status: "ok", data: r.data });
		} catch (e) {
			setTrace({ id: target, status: "error", error: String((e && e.message) || e) });
		}
	}, []);

	useEffect(() => { loadOverview(); loadLegacy(); }, [loadOverview, loadLegacy]);
	useEffect(() => {
		ensure(memorySpec(tab, storyDay, month));
	}, [tab, storyDay, month, ensure]);

	const spec = memorySpec(tab, storyDay, month);
	const entry = cache[spec.key];
	const retry = () => load(spec.key, spec.view, spec.params);
	const jump = (kind, id) => {
		setTrace(null);
		if (kind === "story") { setStoryDay(id); setTab("story"); }
		else if (kind === "topics") setTab("topics");
		else if (kind === "alarms") setTab("alarms");
	};
	const refresh = () => {
		loadOverview();
		loadLegacy();
		load(spec.key, spec.view, spec.params);
		if (trace && trace.id) openTrace(trace.id);
	};

	const counts = (overview && overview.counts) || {};
	const mode = (overview && overview.mode) || "";
	const modeLabel = mode === "live" ? "实时" : mode === "shadow" ? "影子模式" : mode === "off" ? "关闭" : "—";
	const modeTip = mode === "shadow" ? "影子模式：记忆照常写入，但还不参与对话；切到实时后才用于回忆" : undefined;
	const countChip = (label, value, metric, alert) => h("span", {
		className: "fy-chip",
		"data-metric": metric,
		"data-alert": alert ? "1" : undefined,
	}, label + " ", h("b", null, value == null ? "—" : value));

	const legacyTags = [];
	if (legacy && legacy.stats) {
		const st = legacy.stats;
		const bp = st.byPlatform || {};
		const add = (label, value) => { if (value !== null && value !== undefined) legacyTags.push([label, value]); };
		add("对话", st.episodes);
		add("世界设定", st.lore);
		add("主人事实", st.facts);
		add("上网", bp.web);
		add("QQ", bp.qq);
		add("抖音", bp.douyin);
		add("B站", bp.bilibili);
	}

	let body = null;
	if (tab === "timeline") {
		body = h(MemTimeline, {
			entry: entry, onRetry: retry, onOpen: openTrace,
			legacy: legacy, legacyError: legacyErr, onLegacyRetry: loadLegacy,
		});
	} else if (tab === "story") {
		body = h("div", null,
			h("div", { className: "fy-mp-controls" },
				h("input", {
					className: "fy-input", type: "date", value: storyDay, "aria-label": "故事日期",
					onChange: (e) => setStoryDay(e.target.value),
				}),
				h("button", { type: "button", className: "fy-btn", onClick: () => setStoryDay(localToday()) }, "今天")),
			h(MemState, {
				entry: entry, onRetry: retry,
				empty: (doc) => !doc,
				render: (doc) => h(MemStoryDoc, { doc: doc, onOpen: openTrace }),
			}));
	} else if (tab === "journal") {
		body = h("div", null,
			h("div", { className: "fy-mp-controls" },
				h("input", {
					className: "fy-input", type: "month", value: month, "aria-label": "月记月份",
					onChange: (e) => setMonth(e.target.value),
				})),
			h(MemJournal, {
				entry: entry, onRetry: retry,
				onDay: (day) => { if (day) { setStoryDay(day); setTab("story"); } },
			}));
	} else if (tab === "topics") {
		body = h(MemTopics, { entry: entry, onRetry: retry });
	} else if (tab === "links") {
		body = h(MemLinks, { entry: entry, onRetry: retry });
	} else if (tab === "review") {
		body = h(MemReview, { entry: entry, onRetry: retry, onOpen: openTrace });
	} else if (tab === "dream") {
		body = h(MemDream, { entry: entry, onRetry: retry, onOpen: openTrace });
	} else {
		body = h(MemAlarms, { entry: entry, onRetry: retry });
	}

	return h("div", { className: "fy-mp" },
		h("div", Object.assign({ className: "fy-mp-head" }, spotlightProps()),
			h("div", { className: "fy-mp-title" }, "记忆"),
			h("div", { className: "fy-mp-chips" },
				h("span", { className: "fy-chip", "data-mode": mode || "none", title: modeTip }, modeLabel),
				countChip("今天", overview ? counts.today : null, "today", false),
				countChip("全部", overview ? counts.total : null, "total", false),
				countChip("待复习", overview ? counts.due : null, "due", !!(overview && counts.due > 0)),
				countChip("闹钟", overview ? counts.alarms : null, "alarms", false)),
			h("button", { type: "button", className: "fy-btn fy-icon-btn", onClick: refresh, "aria-label": "刷新记忆" }, "↻")),
		overviewErr ? h("div", { className: "fy-notice err" }, "概览读取失败：" + overviewErr + " ",
			h("button", { type: "button", className: "fy-btn", onClick: loadOverview }, "重试")) : null,
		legacyTags.length ? h("div", { className: "fy-mp-chips fy-ma-legacy-bar" },
			legacyTags.map((pair) => h("span", { className: "fy-tag", key: pair[0] }, pair[0] + " " + pair[1]))) : null,
		h("div", { className: "fy-mp-tabs", role: "tablist" },
			MEM_TABS.map((item) => h("button", {
				key: item.id, type: "button", role: "tab",
				"aria-selected": tab === item.id ? "true" : "false",
				className: "fy-mp-tab" + (tab === item.id ? " on" : ""),
				title: item.tip,
				onClick: () => { setTab(item.id); setTrace(null); },
			}, item.label))),
		h("div", { className: "fy-mp-body", role: "tabpanel" }, body),
		trace ? h(MemDrawer, {
			trace: trace, onClose: closeTrace, onRetry: openTrace,
			onOpen: openTrace, onJump: jump,
		}) : null);
}

// 测试注册表（见 00-shell.js）。
__test.MemoryPage = MemoryPage;
__test.memAtlasLayout = memAtlasLayout;
__test.memStrengthTier = memStrengthTier;
__test.MemTopicAtlas = MemTopicAtlas;
