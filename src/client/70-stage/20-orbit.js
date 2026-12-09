// ===== OrbitTopology (T04) =====
// 五感几何轨道拓扑：中心能量枢纽向 B站 / 抖音 / QQ / 微信 / 小智 ESP32 辐射 5 条流光贝塞尔弧，
// 下方匹配 5 枚可键盘聚焦的通道节点按钮与可聚焦 <Tip> 摘要，宽窄屏自适应零溢出。

const ORBIT_HUB = { x: 210, y: 32 };

const ORBIT_ANCHORS = [
	{ id: "bilibili", label: "B站", tx: 46, ty: 174, cx: 112, cy: 76 },
	{ id: "douyin", label: "抖音", tx: 128, ty: 192, cx: 158, cy: 102 },
	{ id: "qq", label: "QQ", tx: 210, ty: 198, cx: 210, cy: 116 },
	{ id: "wechat", label: "微信", tx: 292, ty: 192, cx: 262, cy: 102 },
	{ id: "esp32", label: "小智 ESP32", tx: 374, ty: 174, cx: 308, cy: 76 },
];

function orbitNormState(s) {
	return s === "ok" || s === "warn" || s === "off" ? s : "idle";
}

function orbitMetaText(ch, st) {
	if (ch && ch.enabled === false) return "已停";
	if (st === "ok") return "在线";
	if (st === "warn") return "注意";
	if (st === "off") return "离线";
	return "待测";
}

function OrbitTopology(props) {
	const rawList = props && Array.isArray(props.channels) ? props.channels : [];
	const byId = {};
	for (let i = 0; i < rawList.length; i++) {
		if (rawList[i] && rawList[i].id) byId[rawList[i].id] = rawList[i];
	}
	const selectedId = props && props.selectedId ? String(props.selectedId) : "";
	const dryRun = !!(props && props.dryRun);
	const onSelect = props && typeof props.onSelect === "function" ? props.onSelect : null;

	const nodes = ORBIT_ANCHORS.map((anchor) => {
		const src = byId[anchor.id];
		const st = orbitNormState(src && src.state);
		return {
			id: anchor.id,
			label: (src && src.label) || anchor.label,
			enabled: src ? src.enabled !== false : false,
			state: st,
			summary: (src && src.summary) || "未检测",
			detail: (src && (src.detail || src.summary)) || "未检测",
			tx: anchor.tx,
			ty: anchor.ty,
			cx: anchor.cx,
			cy: anchor.cy,
		};
	});

	const anchorColor = (st) => (st === "ok"
		? "var(--fy-ok, #16a374)"
		: st === "warn"
			? "var(--fy-warn, #d9941e)"
			: st === "off"
				? "var(--fy-danger, #d94848)"
				: "var(--fy-border-strong, #9aa4b2)");

	return h("div", Object.assign({ className: "fy-orbit-wrap" }, spotlightProps()),
		h("svg", {
			className: "fy-orbit-svg",
			viewBox: "0 0 420 220",
			"aria-hidden": "true",
		},
			h("defs", null,
				h("radialGradient", { id: "fy-orbit-hub-g", cx: "50%", cy: "50%", r: "50%" },
					h("stop", { offset: "0%", stopColor: "var(--fy-accent-2, #22d3ee)", stopOpacity: "0.95" }),
					h("stop", { offset: "55%", stopColor: "var(--fy-accent, #3b6cf6)", stopOpacity: "0.42" }),
					h("stop", { offset: "100%", stopColor: "var(--fy-accent, #3b6cf6)", stopOpacity: "0" }))),

			// 同心天文刻度引导弧（弱对比度精密背景）
			h("circle", {
				className: "fy-orbit-ring",
				cx: ORBIT_HUB.x, cy: ORBIT_HUB.y, r: 66,
				fill: "none", stroke: "currentColor", strokeOpacity: "0.09", strokeWidth: 1,
			}),
			h("circle", {
				className: "fy-orbit-ring",
				cx: ORBIT_HUB.x, cy: ORBIT_HUB.y, r: 118,
				fill: "none", stroke: "currentColor", strokeOpacity: "0.07", strokeWidth: 1, strokeDasharray: "3 7",
			}),
			h("circle", {
				className: "fy-orbit-ring",
				cx: ORBIT_HUB.x, cy: ORBIT_HUB.y, r: 168,
				fill: "none", stroke: "currentColor", strokeOpacity: "0.06", strokeWidth: 1,
			}),

			// 五感辐射弧线（底层精密轨道 + 上层语义流光弧）
			nodes.map((n) => {
				const isOn = selectedId === n.id;
				const pathD = "M " + ORBIT_HUB.x + " " + ORBIT_HUB.y
					+ " Q " + n.cx + " " + n.cy + " " + n.tx + " " + n.ty;
				const arcCls = "fy-orbit-arc is-" + n.state
					+ (dryRun ? " is-dry" : "")
					+ (isOn ? " on" : "");
				return h("g", { key: n.id },
					h("path", {
						className: "fy-orbit-track",
						d: pathD,
						fill: "none",
						stroke: "currentColor",
						strokeOpacity: isOn ? "0.22" : "0.10",
						strokeWidth: isOn ? 2 : 1.2,
					}),
					h("path", {
						className: arcCls,
						d: pathD,
						fill: "none",
						strokeWidth: isOn ? 2.6 : 1.8,
						strokeLinecap: "round",
					}),
					isOn
						? h("circle", {
							className: "fy-orbit-anchor-halo is-" + n.state,
							cx: n.tx, cy: n.ty, r: 11,
							fill: "none", stroke: anchorColor(n.state), strokeOpacity: "0.55", strokeWidth: 1.5,
						})
						: null,
					h("circle", {
						className: "fy-orbit-anchor is-" + n.state + (isOn ? " on" : ""),
						cx: n.tx, cy: n.ty, r: isOn ? 5.2 : 4,
						fill: anchorColor(n.state),
					}));
			}),

			// 顶心能量汇聚枢纽
			h("circle", { cx: ORBIT_HUB.x, cy: ORBIT_HUB.y, r: 16, fill: "url(#fy-orbit-hub-g)" }),
			h("circle", {
				cx: ORBIT_HUB.x, cy: ORBIT_HUB.y, r: 4.5,
				fill: "var(--fy-accent-2, #22d3ee)",
			})),

		h("div", { className: "fy-orbit-nodes", role: "group", "aria-label": "五感通道轨道" },
			nodes.map((n) => {
				const isOn = selectedId === n.id;
				const tipId = "fy-stage-orbit-tip-" + n.id;
				return h(Tip, { key: n.id, id: tipId, trigger: false, text: n.detail },
					h("button", {
						type: "button",
						className: "fy-orbit-node" + (isOn ? " on" : ""),
						"data-stage-ch": n.id,
						"data-state": n.state,
						"data-enabled": n.enabled ? "true" : "false",
						"aria-pressed": isOn ? "true" : "false",
						"aria-describedby": tipId,
						onClick: () => { if (onSelect) onSelect(n.id); },
					},
						h(StatusDot, { state: n.state }),
						h("span", { className: "fy-orbit-node-label" }, n.label),
						h("span", { className: "fy-orbit-node-meta" }, orbitMetaText(n, n.state))));
			})));
}

__test.OrbitTopology = OrbitTopology;
