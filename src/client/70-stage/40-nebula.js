// ===== MemoryNebula (T04) =====
// 确定性黄金角径向力平衡布局（纯数学零随机，确保 ui-shots 逐字节可复现）+ 交互式 SVG 记忆星云。

const NEBULA_W = 440;
const NEBULA_H = 210;
const NEBULA_MAX = 14;
const NEBULA_GOLDEN_ANGLE = 2.399963229728653;

function nebulaRound1(v) {
	return Math.round(v * 10) / 10;
}

// 纯确定性布局：按 epCount / weight / id 稳定排序、截取前 14 枚话题星点，
// 黄金角椭圆排布 + 12 轮确定性排斥松弛 + 语义/关键词/星轨连线生成。
function layoutNebulaNodes(topics, width, height) {
	const w = clampNum(width == null ? NEBULA_W : width, 180, 1200);
	const h = clampNum(height == null ? NEBULA_H : height, 120, 800);
	if (!Array.isArray(topics) || topics.length === 0) return { nodes: [], edges: [] };

	const seen = {};
	const cleaned = [];
	for (let i = 0; i < topics.length; i++) {
		const t = topics[i];
		if (!t || typeof t !== "object") continue;
		const id = String(t.id || t.name || ("tp-" + i));
		if (seen[id]) continue;
		seen[id] = true;
		cleaned.push({
			id: id,
			name: String(t.name || t.id || ("话题 " + (i + 1))),
			parent: t.parent ? String(t.parent) : null,
			epCount: Math.max(0, Number(t.epCount) || 0),
			weight: Number.isFinite(Number(t.weight)) ? Number(t.weight) : 1,
			kw: Array.isArray(t.kw) ? t.kw.map((k) => String(k || "")).filter(Boolean) : [],
		});
	}
	if (!cleaned.length) return { nodes: [], edges: [] };

	cleaned.sort((a, b) => {
		if (b.epCount !== a.epCount) return b.epCount - a.epCount;
		if (b.weight !== a.weight) return b.weight - a.weight;
		return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
	});

	const picked = cleaned.slice(0, NEBULA_MAX);
	let maxEp = 1;
	for (let i = 0; i < picked.length; i++) {
		if (picked[i].epCount > maxEp) maxEp = picked[i].epCount;
	}

	const cx = w * 0.5;
	const cy = h * 0.49;
	const padX = Math.min(44, w * 0.12);
	const padY = Math.min(28, h * 0.15);
	const rx = Math.max(24, w * 0.42 - padX * 0.35);
	const ry = Math.max(20, h * 0.40 - padY * 0.25);

	const nodes = picked.map((t, i) => {
		const ratio = maxEp > 0 ? t.epCount / maxEp : 0;
		const r = nebulaRound1(5.5 + 8.0 * Math.sqrt(clampNum(ratio, 0, 1)));
		let x = cx;
		let y = cy;
		if (i > 0) {
			const frac = Math.sqrt((i + 0.35) / (picked.length + 0.35));
			const theta = -0.42 + i * NEBULA_GOLDEN_ANGLE;
			x = cx + Math.cos(theta) * rx * frac;
			y = cy + Math.sin(theta) * ry * frac;
		} else {
			y = cy - 4;
		}
		return {
			id: t.id,
			name: t.name,
			parent: t.parent,
			x: clampNum(x, padX, w - padX),
			y: clampNum(y, padY, h - padY),
			r: r,
			epCount: t.epCount,
			weight: t.weight,
			kw: t.kw,
			edges: [],
		};
	});

	// 确定性排斥松弛：避免节点与星标重叠，零随机扰动。
	for (let iter = 0; iter < 12; iter++) {
		for (let i = 0; i < nodes.length; i++) {
			for (let j = i + 1; j < nodes.length; j++) {
				const a = nodes[i];
				const b = nodes[j];
				let dx = b.x - a.x;
				let dy = b.y - a.y;
				let dist = Math.sqrt(dx * dx + dy * dy);
				const minDist = a.r + b.r + 24;
				if (dist < minDist) {
					if (dist < 0.001) { dx = 1; dy = 0; dist = 1; }
					const push = (minDist - dist) * 0.42;
					const ux = dx / dist;
					const uy = dy / dist;
					const wA = i === 0 ? 0.2 : 0.5;
					const wB = 1 - wA;
					a.x = clampNum(a.x - ux * push * wA, padX, w - padX);
					a.y = clampNum(a.y - uy * push * wA, padY, h - padY);
					b.x = clampNum(b.x + ux * push * wB, padX, w - padX);
					b.y = clampNum(b.y + uy * push * wB, padY, h - padY);
				}
			}
		}
	}

	const byId = {};
	for (let i = 0; i < nodes.length; i++) {
		nodes[i].x = nebulaRound1(nodes[i].x);
		nodes[i].y = nebulaRound1(nodes[i].y);
		byId[nodes[i].id] = nodes[i];
	}

	const edges = [];
	const edgeKey = {};
	const addEdge = (a, b, kind) => {
		if (!a || !b || a.id === b.id || edges.length >= 24) return;
		const k = a.id < b.id ? (a.id + "::" + b.id) : (b.id + "::" + a.id);
		if (edgeKey[k]) return;
		edgeKey[k] = true;
		a.edges.push(b.id);
		b.edges.push(a.id);
		edges.push({
			id: k,
			from: a.id,
			to: b.id,
			x1: a.x,
			y1: a.y,
			x2: b.x,
			y2: b.y,
			kind: kind,
		});
	};

	// 1. 父子话题连线
	for (let i = 0; i < nodes.length; i++) {
		if (nodes[i].parent && byId[nodes[i].parent]) {
			addEdge(nodes[i], byId[nodes[i].parent], "parent");
		}
	}

	// 2. 共享关键词亲和连线
	for (let i = 0; i < nodes.length; i++) {
		if (!nodes[i].kw.length) continue;
		for (let j = i + 1; j < nodes.length; j++) {
			if (!nodes[j].kw.length) continue;
			let shared = false;
			for (let ki = 0; ki < nodes[i].kw.length; ki++) {
				if (nodes[j].kw.indexOf(nodes[i].kw[ki]) >= 0) { shared = true; break; }
			}
			if (shared) addEdge(nodes[i], nodes[j], "kw");
		}
	}

	// 3. 星轨骨架：让孤立星点连接至最近星邻，构成完整星云
	if (nodes.length > 1) {
		for (let i = 0; i < nodes.length; i++) {
			if (nodes[i].edges.length > 0) continue;
			let best = null;
			let bestD = Infinity;
			for (let j = 0; j < nodes.length; j++) {
				if (i === j) continue;
				const dx = nodes[j].x - nodes[i].x;
				const dy = nodes[j].y - nodes[i].y;
				const d = dx * dx + dy * dy;
				if (d < bestD) { bestD = d; best = nodes[j]; }
			}
			if (best) addEdge(nodes[i], best, "orbit");
		}
	}

	return { nodes: nodes, edges: edges };
}

function NebulaEmpty() {
	return h("div", { className: "fy-nebula-empty" },
		h("svg", {
			className: "fy-nebula-empty-svg",
			viewBox: "0 0 440 156",
			"aria-hidden": "true",
		},
			h("ellipse", { cx: 220, cy: 78, rx: 162, ry: 54, fill: "none", stroke: "currentColor", strokeOpacity: "0.10", strokeWidth: 1, strokeDasharray: "4 7" }),
			h("ellipse", { cx: 220, cy: 78, rx: 106, ry: 35, fill: "none", stroke: "currentColor", strokeOpacity: "0.14", strokeWidth: 1 }),
			h("ellipse", { cx: 220, cy: 78, rx: 50, ry: 18, fill: "none", stroke: "var(--fy-accent-2, #22d3ee)", strokeOpacity: "0.28", strokeWidth: 1.2 }),
			h("circle", { cx: 220, cy: 78, r: 4.2, fill: "var(--fy-accent-2, #22d3ee)", fillOpacity: "0.65" }),
			h("circle", { cx: 114, cy: 74, r: 2.2, fill: "var(--fy-accent, #3b6cf6)", fillOpacity: "0.45" }),
			h("circle", { cx: 326, cy: 82, r: 2.6, fill: "var(--fy-accent-2, #22d3ee)", fillOpacity: "0.42" }),
			h("circle", { cx: 266, cy: 48, r: 1.8, fill: "var(--fy-accent, #3b6cf6)", fillOpacity: "0.36" }),
			h("circle", { cx: 168, cy: 108, r: 2.0, fill: "var(--fy-accent-2, #22d3ee)", fillOpacity: "0.34" })),
		h("div", { className: "fy-nebula-empty-cap" }, "静谧深海 · 等待记忆凝聚"));
}

function MemoryNebula(props) {
	const mem = props && props.memory && typeof props.memory === "object" ? props.memory : {};
	const counts = mem.counts && typeof mem.counts === "object"
		? mem.counts
		: { today: 0, total: 0, due: 0, alarms: 0 };
	const topics = Array.isArray(mem.topics) ? mem.topics : [];
	const brain = mem.brain && typeof mem.brain === "object" ? mem.brain : null;
	const selectedTopicId = props && props.selectedTopicId ? String(props.selectedTopicId) : "";
	const onPickTopic = props && typeof props.onPickTopic === "function" ? props.onPickTopic : null;

	const [hoveredId, setHoveredId] = useState("");
	const layout = layoutNebulaNodes(topics, NEBULA_W, NEBULA_H);
	const nodes = layout.nodes;
	const edges = layout.edges;

	const activeId = hoveredId || selectedTopicId || "";
	let detailNode = null;
	if (activeId) {
		for (let i = 0; i < nodes.length; i++) {
			if (nodes[i].id === activeId) { detailNode = nodes[i]; break; }
		}
	}
	if (!detailNode && nodes.length) detailNode = nodes[0];

	const neighborSet = {};
	if (activeId) {
		neighborSet[activeId] = true;
		for (let i = 0; i < edges.length; i++) {
			if (edges[i].from === activeId) neighborSet[edges[i].to] = true;
			else if (edges[i].to === activeId) neighborSet[edges[i].from] = true;
		}
	}

	const pick = (node) => {
		if (onPickTopic) onPickTopic(node);
	};

	const modeText = mem.mode === "active" ? "活跃" : (mem.mode === "shadow" ? "影子" : String(mem.mode || ""));

	return h("section", Object.assign({ className: "fy-nebula-card" }, spotlightProps()),
		h("div", { className: "fy-nebula-head" },
			h("div", { className: "fy-nebula-title" },
				"记忆星云",
				modeText ? h("span", { className: "fy-tag", style: { marginLeft: 8 } }, modeText) : null),
			h("div", { className: "fy-nebula-chips fy-nebula-stats" },
				h("span", { className: "fy-chip" }, "今日 ", h("b", null, String(counts.today || 0))),
				h("span", { className: "fy-chip" }, "总计 ", h("b", null, String(counts.total || 0))),
				h("span", { className: "fy-chip" }, "复习 ", h("b", null, String(counts.due || 0))),
				h("span", { className: "fy-chip" }, "闹钟 ", h("b", null, String(counts.alarms || 0))))),

		nodes.length === 0
			? h(NebulaEmpty)
			: h(react.Fragment, null,
				h("div", { className: "fy-nebula-box" },
					h("svg", {
						className: "fy-nebula-svg",
						viewBox: "0 0 440 210",
						role: "img",
						"aria-label": "记忆星云：共 " + nodes.length + " 个核心话题",
					},
					h("defs", null,
						h("radialGradient", { id: "fy-neb-bg-g", cx: "50%", cy: "50%", r: "52%" },
							h("stop", { offset: "0%", stopColor: "var(--fy-accent-2, #22d3ee)", stopOpacity: "0.11" }),
							h("stop", { offset: "100%", stopColor: "var(--fy-accent, #3b6cf6)", stopOpacity: "0" })),
						h("radialGradient", { id: "fy-neb-star-g", cx: "38%", cy: "36%", r: "65%" },
							h("stop", { offset: "0%", stopColor: "#ffffff", stopOpacity: "0.95" }),
							h("stop", { offset: "45%", stopColor: "var(--fy-accent-2, #22d3ee)", stopOpacity: "0.92" }),
							h("stop", { offset: "100%", stopColor: "var(--fy-accent, #3b6cf6)", stopOpacity: "0.86" })),
						h("radialGradient", { id: "fy-neb-star-hot-g", cx: "36%", cy: "34%", r: "66%" },
							h("stop", { offset: "0%", stopColor: "#ffffff", stopOpacity: "1" }),
							h("stop", { offset: "48%", stopColor: "var(--fy-ok, #22c58b)", stopOpacity: "0.96" }),
							h("stop", { offset: "100%", stopColor: "var(--fy-accent-2, #22d3ee)", stopOpacity: "0.92" }))),

					// 星海背景微光与同心椭圆星轨
					h("ellipse", { cx: 220, cy: 103, rx: 196, ry: 88, fill: "url(#fy-neb-bg-g)" }),
					h("ellipse", {
						className: "fy-nebula-guide",
						cx: 220, cy: 103, rx: 176, ry: 78,
						fill: "none", stroke: "currentColor", strokeOpacity: "0.08", strokeWidth: 1, strokeDasharray: "3 7",
					}),
					h("ellipse", {
						className: "fy-nebula-guide",
						cx: 220, cy: 103, rx: 108, ry: 48,
						fill: "none", stroke: "currentColor", strokeOpacity: "0.09", strokeWidth: 1,
					}),

					// 星座弧线连线（使用纯 Q 贝塞尔曲线）
					edges.map((ed) => {
						const isHot = !!(activeId && (ed.from === activeId || ed.to === activeId));
						const mx = nebulaRound1((ed.x1 + ed.x2) * 0.5 + (ed.y1 - ed.y2) * 0.08);
						const my = nebulaRound1((ed.y1 + ed.y2) * 0.5 + (ed.x2 - ed.x1) * 0.08);
						const d = "M " + ed.x1 + " " + ed.y1 + " Q " + mx + " " + my + " " + ed.x2 + " " + ed.y2;
						return h("path", {
							key: ed.id,
							className: "fy-nebula-edge" + (isHot ? " hot is-active" : ""),
							d: d,
							fill: "none",
							strokeWidth: isHot ? 1.8 : 1.05,
						});
					}),

					// 交互式话题星点
					nodes.map((n, idx) => {
						const isSel = selectedTopicId === n.id;
						const isHot = !!(activeId && neighborSet[n.id]);
						const showLabel = idx < 6 || isSel || hoveredId === n.id;
						const titleText = n.name + " · " + n.epCount + " 情景"
							+ (n.kw.length ? " · " + n.kw.join(" / ") : "");
						return h("g", {
							key: n.id,
							className: "fy-nebula-star fy-nebula-node" + (isHot || isSel ? " hot" : "") + (isSel ? " on" : ""),
							role: "button",
							tabIndex: 0,
							"aria-label": n.name + "，" + n.epCount + " 条情景",
							"aria-pressed": isSel ? "true" : "false",
							"data-topic-id": n.id,
							onClick: () => pick(n),
							onMouseEnter: () => setHoveredId(n.id),
							onMouseLeave: () => setHoveredId((cur) => (cur === n.id ? "" : cur)),
							onFocus: () => setHoveredId(n.id),
							onBlur: () => setHoveredId((cur) => (cur === n.id ? "" : cur)),
							onKeyDown: (e) => {
								if (e && (e.key === "Enter" || e.key === " ")) {
									if (e.preventDefault) e.preventDefault();
									pick(n);
								}
							},
						},
							h("title", null, titleText),
							h("circle", {
								className: "fy-nebula-halo",
								cx: n.x, cy: n.y, r: nebulaRound1(n.r + (isSel || hoveredId === n.id ? 6.5 : 3.8)),
								fill: isHot || isSel ? "var(--fy-ok-glow, rgba(46,229,157,0.34))" : "var(--fy-cyan-glow, rgba(34,211,238,0.22))",
							}),
							h("circle", {
								className: "fy-nebula-core",
								cx: n.x, cy: n.y, r: n.r,
								fill: isHot || isSel ? "url(#fy-neb-star-hot-g)" : "url(#fy-neb-star-g)",
							}),
							showLabel
								? h("text", {
									className: "fy-nebula-label",
									x: n.x,
									y: nebulaRound1(Math.min(NEBULA_H - 6, n.y + n.r + 12)),
									textAnchor: "middle",
								}, short(n.name, 6))
								: null);
					}))),

				// 选中/悬停星点详情条
				detailNode
					? h("div", { className: "fy-nebula-detail" },
						h("b", { className: "fy-nebula-detail-name" }, detailNode.name),
						h("span", { className: "fy-nebula-detail-ep" }, detailNode.epCount + " 情景"),
						detailNode.kw.length
							? h("span", { className: "fy-nebula-detail-kws fy-nebula-kws" },
								detailNode.kw.slice(0, 4).map((k) => h("span", { className: "fy-nebula-kw", key: k }, k)))
							: null,
						brain && brain.facts && brain.facts.active > 0
							? h("span", { className: "fy-nebula-kw fy-nebula-detail-brain" }, "事实 " + brain.facts.active)
							: null)
					: null));
}

__test.layoutNebulaNodes = layoutNebulaNodes;
__test.MemoryNebula = MemoryNebula;
