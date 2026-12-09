// ===== MemoryPage (记忆宇宙) =====
// 会话侧栏主画布整页：全视口星海 + 时光胶片 + 自我与提醒，三镜头光学切换，顶部悬浮观测 HUD。
// 数据按镜头懒加载（见 80-memory/00-memory-data.js），演示星海纯内存、零写盘。

const MEM_LENSES = [
	{ id: "galaxy", label: "星海视图", key: "1" },
	{ id: "chronicle", label: "时光胶片", key: "2" },
	{ id: "self", label: "自我与提醒", key: "3" },
];
const MEM_MODE_LABEL = { live: "实时", shadow: "影子模式", off: "关闭" };
const MEM_SHADOW_TIP = "影子模式：记忆照常写入，但还不参与对话；切到实时后才用于回忆。";

function memToastResult(notice, res, okText) {
	if (!res) return res;
	if (res.demo) notice(res.notice || MEM_DEMO_NOTICE, "demo");
	else if (res.ok && okText) notice(okText, "ok");
	else if (!res.ok && res.error) notice(res.error, "err");
	return res;
}

function MemoryPage() {
	const U = useMemUniverse();
	const [lens, setLens] = useState("galaxy");
	const [visited, setVisited] = useState({ galaxy: true });
	const [field, setField] = useState("constellation");
	const [query, setQuery] = useState("");
	const [inspectId, setInspectId] = useState("");
	const [flyTo, setFlyTo] = useState(null);
	const [focusDay, setFocusDay] = useState(null);
	const [toast, setToast] = useState(null);
	const searchRef = useRef(null);
	const toastTimer = useRef(0);
	const liveRef = useRef({});

	const nodeIndex = {};
	for (const n of U.nodes) nodeIndex[n.id] = n;
	const hasNode = (id) => !!nodeIndex[String(id)];

	useEffect(() => () => { clearTimeout(toastTimer.current); }, []);
	useEffect(() => { U.ensure(["galaxy", "overview"]); }, [U.demo]);

	const notice = useCallback((msg, tone) => {
		setToast({ msg: String(msg || ""), tone: tone || "info" });
		clearTimeout(toastTimer.current);
		toastTimer.current = setTimeout(() => setToast(null), 3200);
		if (toastTimer.current && typeof toastTimer.current.unref === "function") toastTimer.current.unref();
	}, []);

	const goLens = (id) => {
		setLens(id);
		setVisited((prev) => (prev[id] ? prev : Object.assign({}, prev, { [id]: true })));
	};

	// 检视：星海内的星体直接展开详情；情景 id 同时拉溯源链；fly=true 时镜头飞向该星
	const inspect = (id, fly) => {
		const key = String(id || "");
		if (!key) return;
		const node = nodeIndex[key];
		setInspectId(key);
		if (!node || node.kind === "episode") U.openTrace(key);
		if (fly && node) setFlyTo({ id: key, nonce: Date.now() });
	};
	const closeInspector = () => {
		setInspectId("");
		U.closeTrace();
	};
	const locate = (id) => {
		goLens("galaxy");
		inspect(id, true);
	};
	const selectNode = (id) => {
		if (!id) closeInspector();
		else inspect(id, false);
	};
	const jump = (kind, id) => {
		closeInspector();
		if (kind === "story") {
			goLens("chronicle");
			setFocusDay({ day: String(id), nonce: Date.now() });
		} else if (kind === "alarms") {
			goLens("self");
		}
	};
	const toggleDemo = () => {
		const next = !U.demo;
		U.setDemo(next);
		setInspectId("");
		setFlyTo(null);
		if (next) notice(MEM_DEMO_NOTICE, "demo");
	};
	const wake = async (id) => memToastResult(notice, await U.act("review", { id: id, grade: 4 }), "记忆已唤醒巩固");

	// 键盘：1/2/3 切镜头，/ 聚焦搜索，Esc 关检视 / 清搜索（输入框内一律忽略）
	liveRef.current = { inspectId: inspectId, query: query, close: closeInspector, goLens: goLens, clear: () => setQuery("") };
	useEffect(() => {
		if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
		const onKey = (e) => {
			if (!e || e.ctrlKey || e.metaKey || e.altKey || memIsEditable(e.target)) return;
			const live = liveRef.current;
			if (e.key === "Escape") {
				if (live.inspectId) live.close();
				else if (live.query) live.clear();
			} else if (e.key === "/") {
				if (typeof e.preventDefault === "function") e.preventDefault();
				if (searchRef.current && typeof searchRef.current.focus === "function") searchRef.current.focus();
			} else if (e.key === "1" || e.key === "2" || e.key === "3") {
				live.goLens(MEM_LENSES[Number(e.key) - 1].id);
			}
		};
		window.addEventListener("keydown", onKey);
		return () => {
			if (typeof window.removeEventListener === "function") window.removeEventListener("keydown", onKey);
		};
	}, []);

	// 概览指标：优先 overview.counts，缺失时回退到星海统计
	const ovEntry = U.get("overview");
	const ov = ovEntry && ovEntry.status === "ok" && ovEntry.data ? ovEntry.data : null;
	const counts = (ov && ov.counts) || {};
	const stats = U.stats || {};
	const mode = (ov && ov.mode) || stats.mode || "";
	const vital = (label, value, metric, alert) => h("span", {
		className: "fy-chip fy-mu-vital", "data-metric": metric, "data-alert": alert ? "1" : undefined,
	}, label + " ", h("b", null, value == null ? "—" : value));
	const total = counts.total != null ? counts.total : stats.episodes != null ? stats.episodes : null;
	const due = counts.due != null ? counts.due : stats.due != null ? stats.due : null;
	const alarmCount = counts.alarms != null ? counts.alarms : stats.alarms != null ? stats.alarms : null;
	// 演示星海里的数据是假的：徽标改报「演示」，别再显示后端的真实模式
	const badge = U.demo
		? h("span", { className: "fy-mu-mode", "data-mode": "demo" }, "演示")
		: h("span", { className: "fy-mu-mode", "data-mode": mode || "none" }, MEM_MODE_LABEL[mode] || "—");

	// 星海画布区
	const gal = U.galaxy;
	let galaxyBody;
	if (!gal || gal.status === "loading") {
		galaxyBody = h("div", { className: "fy-mu-loading", role: "status" }, h("i"), h("i"), h("i"));
	} else if (gal.status === "error") {
		galaxyBody = h("div", { className: "fy-mu-center" },
			h("div", { className: "fy-notice err" }, "读取失败：" + gal.error + " ",
				h("button", { type: "button", className: "fy-btn", onClick: () => U.reload("galaxy") }, "重试")));
	} else {
		galaxyBody = h(GalaxyCanvas, {
			nodes: U.nodes, edges: U.edges, graphKey: U.graphKey, field: field, onField: setField,
			selectedId: hasNode(inspectId) ? inspectId : "", onSelect: selectNode, query: query, flyTo: flyTo, active: lens === "galaxy",
		});
		if (!U.nodes.length) {
			galaxyBody = h("div", { className: "fy-gc-wrap" }, galaxyBody,
				h("div", { className: "fy-mu-center fy-mu-void" }, h("b", null, "还没有记忆星体"),
					h("button", { type: "button", className: "fy-btn primary", onClick: toggleDemo }, "✦ 演示星海")));
		}
	}

	const idx = Math.max(0, MEM_LENSES.findIndex((l) => l.id === lens));
	const inspectNode = inspectId ? nodeIndex[inspectId] : null;
	const traceOpen = inspectId && !inspectNode;
	const onOpenId = (id) => inspect(id, lens === "galaxy" && hasNode(id));

	return h("div", {
		className: "fy-mem-universe fy-mem-page", "data-lens": lens, "data-demo": U.demo ? "1" : undefined, "data-inspect": inspectId ? "1" : undefined,
	},
		h("div", { className: "fy-mu-backdrop", "aria-hidden": "true" }, h("i"), h("i"), h("i")),
		h("div", { className: "fy-mu-stage" },
			h("div", { className: "fy-mu-view fy-mu-galaxy", "data-on": lens === "galaxy" ? "1" : "0" }, galaxyBody),
			visited.chronicle ? h("div", { className: "fy-mu-view fy-mu-pane", "data-on": lens === "chronicle" ? "1" : "0" },
				h(ChronicleCinema, { U: U, query: query, focusDay: focusDay, onOpenTrace: onOpenId, onLocate: locate })) : null,
			visited.self ? h("div", { className: "fy-mu-view fy-mu-pane", "data-on": lens === "self" ? "1" : "0" },
				h(SelfAlarmsBoard, { U: U, onNotice: notice, onOpenTrace: onOpenId, onFly: locate })) : null),
		h("header", { className: "fy-mu-hud" },
			h("div", { className: "fy-mu-hud-left" },
				mode === "shadow" ? h(Tip, { text: MEM_SHADOW_TIP, label: "影子模式说明" }, badge) : badge,
				vital("记忆", total, "total", false),
				vital("待复习", due, "due", !!due),
				vital("闹钟", alarmCount, "alarms", false)),
			h("div", { className: "fy-mp-tabs fy-mu-lens", role: "tablist", "aria-label": "记忆镜头", style: { "--lens-i": idx } },
				h("span", { className: "fy-mu-lens-ind", "aria-hidden": "true" }),
				MEM_LENSES.map((l) => h("button", {
					key: l.id, type: "button", role: "tab", "aria-selected": lens === l.id ? "true" : "false",
					className: "fy-mp-tab" + (lens === l.id ? " on" : ""), onClick: () => goLens(l.id),
				}, l.label))),
			h("div", { className: "fy-mu-hud-right" },
				h("label", { className: "fy-mu-search" },
					h("input", {
						ref: searchRef, className: "fy-input", type: "search", value: query, placeholder: "搜索记忆", "aria-label": "搜索记忆",
						onChange: (e) => setQuery(e.target.value),
						onKeyDown: (e) => {
							if (e && e.key === "Escape") {
								setQuery("");
								if (e.target && typeof e.target.blur === "function") e.target.blur();
							}
						},
					}),
					h("kbd", { "aria-hidden": "true" }, "/")),
				h("button", {
					type: "button", className: "fy-btn fy-mu-demo" + (U.demo ? " on" : ""), "aria-pressed": U.demo ? "true" : "false",
					"data-suggest": U.suggestDemo ? "1" : undefined, onClick: toggleDemo,
				}, "✦ 演示星海"),
				h("button", { type: "button", className: "fy-btn fy-icon-btn fy-mu-refresh", "aria-label": "刷新记忆", onClick: () => U.refresh() }, "↻"),
				h("button", { type: "button", className: "fy-btn fy-mu-world", onClick: () => navigateToPanel("feiyu-world") },
					"大肥鱼世界 ", h(ArrowUpRightIcon, { size: 12 })))),
		U.suggestDemo && lens === "galaxy" ? h("div", { className: "fy-mu-suggest", role: "status" },
			h("span", null, "星海还很安静"),
			h("button", { type: "button", className: "fy-btn primary", onClick: toggleDemo }, "✦ 演示星海")) : null,
		U.demo ? h("div", { className: "fy-mu-demo-badge", role: "status" }, h("i"), "演示星海 · 仅预览") : null,
		inspectNode
			? h(GalaxyInspector, {
				node: inspectNode, nodes: U.nodes, edges: U.edges, trace: U.trace, onClose: closeInspector, onFly: locate, onOpen: onOpenId,
				onJump: jump, onWake: wake, hasNode: hasNode, onRetry: (id) => U.openTrace(id),
			})
			: traceOpen
				? h(MemDrawer, {
					trace: U.trace, onClose: closeInspector, onRetry: (id) => U.openTrace(id), onOpen: onOpenId, onJump: jump, onFly: locate, hasNode: hasNode,
				})
				: null,
		toast ? h("div", { className: "fy-mu-toast", role: "status", "data-tone": toast.tone }, toast.msg) : null);
}

// 测试注册表（见 00-shell.js）。
__test.MemoryPage = MemoryPage;
__test.MEM_LENSES = MEM_LENSES;
