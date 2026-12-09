// ===== Crystal Vessel · Speech Bubble · 130° Orbital Channel Arc =====
// 中央珍珠水晶舱（真实 21 枚 Live2D GIF 双缓冲 + 锦鲤灵体降级）、直接摸头 / 戳戳 / 喂食手势、
// 打字机台词气泡，以及舱底 130° 五通道遥测弧（点击即开通道控制台并发射彗星）。

const ARC_W = 400;
const ARC_H = 150;
const ARC_NEXUS = { x: 200, y: 2 };
const ARC_SATS = [-56, -28, 0, 28, 56];
const VESSEL_TINTS = {
	dawn: "#fff7f2", morning: "#fafdff", lunch: "#fafdff", afternoon: "#fafdff", dinner: "#f6f1ff", night: "#edf5ff", midnight: "#edf5ff",
};

function stageVesselTint(phaseKey) {
	return VESSEL_TINTS[phaseKey] || VESSEL_TINTS.morning;
}

function stageDeltaText(delta) {
	const d = delta && typeof delta === "object" ? delta : {};
	const out = [];
	const m = Math.round(Number(d.mood) || 0);
	const hg = Math.round(Number(d.hunger) || 0);
	if (m !== 0) out.push((m > 0 ? "+" : "") + m + " ♥");
	if (hg !== 0) out.push((hg > 0 ? "+" : "") + hg + " 饥饿");
	return out.join("  ");
}

function stageArcPoint(index) {
	const deg = ARC_SATS[index] === undefined ? 0 : ARC_SATS[index];
	const a = (deg * Math.PI) / 180;
	return {
		x: Math.round((200 + 190 * Math.sin(a)) * 10) / 10,
		y: Math.round((14 + 100 * Math.cos(a)) * 10) / 10,
	};
}

// 几何锦鲤灵体：GIF 不可用（缺图 / 加载失败 / 无头测试）时在舱内持续游动的生物荧光回退。
function KoiSpiritSvg(props) {
	const pal = emotionPalette(props && props.emotion);
	return h("svg", { className: "fy-koi-spirit", viewBox: "0 0 200 200", "aria-hidden": "true", style: { "--spirit-h": String(pal.h) } },
		h("defs", null,
			h("radialGradient", { id: "fy-spirit-halo", cx: "50%", cy: "50%", r: "50%" },
				h("stop", { offset: "0%", stopColor: pal.accent, stopOpacity: "0.5" }),
				h("stop", { offset: "100%", stopColor: pal.accent, stopOpacity: "0" })),
			h("linearGradient", { id: "fy-spirit-body", x1: "0%", y1: "0%", x2: "100%", y2: "100%" },
				h("stop", { offset: "0%", stopColor: "hsl(" + pal.h + " 90% 82%)" }),
				h("stop", { offset: "60%", stopColor: pal.accent }),
				h("stop", { offset: "100%", stopColor: "hsl(" + ((pal.h + 40) % 360) + " 80% 56%)" }))),
		h("circle", { cx: 100, cy: 100, r: 84, fill: "url(#fy-spirit-halo)" }),
		h("g", { className: "fy-spirit-fish" },
			h("path", { className: "fy-spirit-tail", d: "M 60 104 C 44 92 32 90 22 78 C 34 98 34 112 22 126 C 34 116 46 114 60 104 Z", fill: "url(#fy-spirit-body)", opacity: 0.78 }),
			h("path", { d: "M 56 104 C 76 76 128 72 154 104 C 128 136 76 132 56 104 Z", fill: "url(#fy-spirit-body)" }),
			h("path", { className: "fy-spirit-fin", d: "M 96 82 C 102 66 118 64 124 72 C 116 74 108 78 104 86 Z", fill: pal.accent, opacity: 0.55 }),
			h("path", { className: "fy-spirit-fin", d: "M 96 126 C 102 142 118 144 124 136 C 116 134 108 130 104 122 Z", fill: pal.accent, opacity: 0.55 }),
			h("circle", { cx: 140, cy: 98, r: 3.4, fill: "#ffffff" }),
			h("circle", { cx: 141, cy: 98, r: 1.7, fill: "#1a2433" }),
			[0, 1, 2, 3, 4].map((i) => h("circle", {
				key: i, className: "fy-spirit-mote", cx: 72 + i * 15, cy: 90 + (i % 2) * 2, r: 1.6 + (i % 3) * 0.5,
				fill: "#ffffff", style: { animationDelay: (i * 0.28) + "s" },
			}))));
}

function SpeechBubble(props) {
	const sp = props && props.speech && typeof props.speech === "object" ? props.speech : null;
	const text = sp ? String(sp.reply || "") : "";
	const id = sp ? sp.id : 0;
	const [n, setN] = useState(0);
	const [gone, setGone] = useState(false);

	useEffect(() => {
		if (!text) return undefined;
		setGone(false);
		const still = prefersReducedMotion();
		setN(still ? text.length : 0);
		let i = 0;
		let iv = 0;
		if (!still) {
			iv = setInterval(() => {
				i += 1;
				setN(i);
				if (i >= text.length) clearInterval(iv);
			}, 28);
			stageUnref(iv);
		}
		const hide = stageUnref(setTimeout(() => setGone(true), 5200 + text.length * 90));
		return () => {
			if (iv) clearInterval(iv);
			clearTimeout(hide);
		};
	}, [id]);

	if (!sp || !text || gone) return h("div", { className: "fy-speech is-idle", "aria-hidden": "true" });
	const deltaText = stageDeltaText(sp.delta);
	return h("div", { className: "fy-speech", role: "status", "data-speech-id": String(id) },
		h("div", { className: "fy-speech-bar" },
			sp.emotion ? h("span", { className: "fy-speech-tag", style: { "--tag-accent": emotionPalette(sp.emotion).accent } }, stageEmotionLabel(sp.emotion)) : null,
			deltaText ? h("span", { className: "fy-speech-delta" }, deltaText) : null),
		h("div", { className: "fy-speech-text", "aria-hidden": "true" }, text.slice(0, n), n < text.length ? h("i", { className: "fy-speech-caret" }) : null),
		h("span", { className: "fy-sr-only" }, text));
}

// 水晶舱：pointer 手势 + 视觉；全部状态本地，业务动作通过 onPet / onPoke / onZoom 回传页面。
function CrystalVessel(props) {
	const p = props || {};
	const emotion = stageIsEmotion(p.emotion) ? p.emotion : "neutral";
	const shown = stageIsEmotion(p.previewEmotion) ? p.previewEmotion : emotion;
	const available = Array.isArray(p.available) ? p.available : [];
	const [stack, setStack] = useState(() => [{ emo: shown, key: 1, ready: false }]);
	const [failed, setFailed] = useState({});
	const [combo, setCombo] = useState({ n: 0, at: 0 });
	const [wobble, setWobble] = useState(0);
	const seqRef = useRef(1);
	const trimRef = useRef(0);
	const petRef = useRef({ down: false, lx: 0, ly: 0, travel: 0, moved: 0, combo: 0, at: 0 });
	const pokeRef = useRef({ n: 0, at: 0 });

	const gifOk = stageCanLoadImages() && available.indexOf(shown) >= 0 && !failed[shown];

	useEffect(() => {
		setStack((cur) => {
			const top = cur[cur.length - 1];
			if (top && top.emo === shown) return cur;
			seqRef.current += 1;
			return cur.slice(-1).concat([{ emo: shown, key: seqRef.current, ready: false }]);
		});
		return undefined;
	}, [shown]);

	useEffect(() => {
		if (!combo.n) return undefined;
		const t = stageUnref(setTimeout(() => setCombo({ n: 0, at: 0 }), 2400));
		return () => clearTimeout(t);
	}, [combo.at]);

	useEffect(() => {
		if (!wobble) return undefined;
		const t = stageUnref(setTimeout(() => setWobble(0), 540));
		return () => clearTimeout(t);
	}, [wobble]);

	useEffect(() => () => clearTimeout(trimRef.current), []);

	const onImgLoad = (key) => {
		setStack((cur) => cur.map((l) => (l.key === key ? Object.assign({}, l, { ready: true }) : l)));
		clearTimeout(trimRef.current);
		trimRef.current = stageUnref(setTimeout(() => {
			setStack((cur) => (cur.length > 1 && cur[cur.length - 1].key === key ? cur.slice(-1) : cur));
		}, 300));
	};

	const spot = spotlightProps();
	const onMove = (e) => {
		spot.onPointerMove(e);
		try {
			const el = e && e.currentTarget;
			if (!el || typeof el.getBoundingClientRect !== "function" || !el.style) return;
			const r = el.getBoundingClientRect();
			if (!r.width || !r.height) return;
			const nx = clampNum(((Number(e.clientX) || 0) - r.left) / r.width - 0.5, -0.5, 0.5);
			const ny = clampNum(((Number(e.clientY) || 0) - r.top) / r.height - 0.5, -0.5, 0.5);
			el.style.setProperty("--tilt-x", (nx * 12).toFixed(2) + "deg");
			el.style.setProperty("--tilt-y", (-ny * 12).toFixed(2) + "deg");
		} catch {}
	};
	const onLeave = (e) => {
		spot.onPointerLeave(e);
		try {
			const el = e && e.currentTarget;
			if (el && el.style) { el.style.setProperty("--tilt-x", "0deg"); el.style.setProperty("--tilt-y", "0deg"); }
		} catch {}
	};

	const petStep = (e) => {
		const P = petRef.current;
		const now = Date.now();
		if (now - P.at > 2200) P.combo = 0;
		P.combo = Math.min(P.combo + 1, 9);
		P.at = now;
		setCombo({ n: P.combo, at: now });
		if (p.onPet) p.onPet(P.combo, e);
	};
	const capture = (e, on) => {
		try {
			const el = e && e.currentTarget;
			if (!el || e.pointerId === undefined) return;
			if (on && typeof el.setPointerCapture === "function") el.setPointerCapture(e.pointerId);
			if (!on && typeof el.releasePointerCapture === "function") el.releasePointerCapture(e.pointerId);
		} catch {}
	};
	const headDown = (e) => {
		const P = petRef.current;
		P.down = true; P.lx = Number(e && e.clientX) || 0; P.ly = Number(e && e.clientY) || 0; P.travel = 0; P.moved = 0;
		capture(e, true);
	};
	const headMove = (e) => {
		const P = petRef.current;
		if (!P.down) return;
		const x = Number(e && e.clientX) || 0;
		const y = Number(e && e.clientY) || 0;
		const d = Math.sqrt((x - P.lx) * (x - P.lx) + (y - P.ly) * (y - P.ly));
		P.lx = x; P.ly = y; P.travel += d; P.moved += d;
		if (P.travel >= 36) { P.travel = 0; petStep(e); }
	};
	const headUp = (e) => {
		const P = petRef.current;
		if (!P.down) return;
		P.down = false;
		capture(e, false);
		if (P.moved < 6) petStep(e);
	};
	const headKey = (e) => {
		if (!e || e.detail === 0 || e.detail === undefined) petStep(e);
	};
	const pokeClick = (e) => {
		const P = pokeRef.current;
		const now = Date.now();
		P.n = now - P.at > 1400 ? 1 : P.n + 1;
		P.at = now;
		setWobble(now);
		if (p.onPoke) p.onPoke(P.n, e);
	};

	const comboN = Math.min(combo.n, 5);
	const layers = gifOk
		? stack.map((l, i) => h("img", {
			key: l.key,
			className: "fy-vessel-img" + (l.ready ? " is-ready" : "") + (i === stack.length - 1 ? " is-front" : ""),
			src: stageUrlOfEmotion(l.emo),
			alt: i === stack.length - 1 ? "大肥鱼 · " + stageEmotionLabel(l.emo) : "",
			draggable: false,
			onLoad: () => onImgLoad(l.key),
			onError: () => setFailed((f) => Object.assign({}, f, { [l.emo]: true })),
		}))
		: h(KoiSpiritSvg, { emotion: shown });

	const feeding = !!p.feeding;
	const attrs = Object.assign({
		className: "fy-vessel fy-prism-glass" + (p.zoom ? " is-zoom" : "") + (feeding ? " is-feeding" : "") + (p.feedHot ? " is-feed-hot" : "") + (wobble ? " is-wobble" : ""),
		role: "group",
		"aria-label": "大肥鱼的水晶舱：" + stageEmotionLabel(shown),
		"data-emotion": shown,
		"data-gif": gifOk ? "1" : "0",
		style: { "--vessel-tint": stageVesselTint(p.phaseKey), "--vessel-accent": emotionPalette(shown).accent, "--vessel-glow": emotionPalette(shown).glow },
		onPointerMove: onMove,
		onPointerLeave: onLeave,
	});
	if (p.vesselRef) attrs.ref = p.vesselRef;

	return h("div", attrs,
		h("div", { className: "fy-vessel-lens", "data-water": "0" },
			h("div", { className: "fy-vessel-media" }, layers),
			h("span", { className: "fy-vessel-gloss", "aria-hidden": "true" })),
		h("button", {
			type: "button", className: "fy-vessel-zone is-head", "aria-label": "摸头（按住拖动揉一揉）",
			"data-zone": "head", onPointerDown: headDown, onPointerMove: headMove, onPointerUp: headUp, onPointerCancel: headUp, onClick: headKey,
		}),
		h("button", {
			type: "button", className: "fy-vessel-zone is-body", "aria-label": "戳一戳",
			"data-zone": "body", onClick: pokeClick,
		}),
		comboN > 0
			? h("div", { className: "fy-combo", "data-combo": String(comboN), "aria-live": "polite" }, "♥ ×" + comboN + (comboN >= 5 ? " MAX" : ""))
			: null,
		h(Tip, { id: "fy-vessel-zoom-tip", trigger: false, className: "fy-vessel-zoom-wrap", text: p.zoom ? "切回全身" : "特写她的脸" },
			h("button", {
				type: "button", className: "fy-vessel-zoom" + (p.zoom ? " on" : ""), "aria-pressed": p.zoom ? "true" : "false",
				"aria-label": p.zoom ? "切回全身" : "特写", "aria-describedby": "fy-vessel-zoom-tip",
				onClick: () => { if (p.onZoom) p.onZoom(!p.zoom); },
			}, "⤢")));
}

// 舱底 130° 五通道遥测弧：能量脐带 + 轨道卫星按钮；点击 → 打开通道控制台并发射彗星。
function ChannelArc(props) {
	const p = props || {};
	const channels = Array.isArray(p.channels) ? p.channels : [];
	const still = prefersReducedMotion();
	const a65 = (65 * Math.PI) / 180;
	const x1 = Math.round((200 - 190 * Math.sin(a65)) * 10) / 10;
	const x2 = Math.round((200 + 190 * Math.sin(a65)) * 10) / 10;
	const yEnd = Math.round((14 + 100 * Math.cos(a65)) * 10) / 10;

	return h("div", { className: "fy-arc", role: "group", "aria-label": "五通道遥测弧" },
		h("svg", { className: "fy-arc-svg", viewBox: "0 0 " + ARC_W + " " + ARC_H, preserveAspectRatio: "xMidYMid meet", "aria-hidden": "true" },
			h("path", { className: "fy-arc-guide", d: "M " + x1 + " " + yEnd + " A 190 100 0 0 0 " + x2 + " " + yEnd, fill: "none" }),
			h("circle", { className: "fy-arc-nexus", cx: ARC_NEXUS.x, cy: ARC_NEXUS.y + 2, r: 4.2 }),
			channels.map((ch, i) => {
				const pt = stageArcPoint(i);
				const live = ch.enabled && ch.state === "ok";
				const d = "M " + ARC_NEXUS.x + " " + ARC_NEXUS.y + " Q " + Math.round(200 + (pt.x - 200) * 0.15) + " " + Math.round(pt.y * 0.62) + " " + pt.x + " " + pt.y;
				return h("g", { key: ch.id, className: "fy-arc-link is-" + ch.state + (live ? " is-live" : "") + (p.activeId === ch.id ? " on" : "") },
					h("path", { className: "fy-arc-cord", d: d, fill: "none" }),
					live ? h("path", { className: "fy-arc-flow", d: d, fill: "none" }) : null,
					live && !still
						? h("circle", { className: "fy-arc-pulse", r: 2.4 },
							h("animateMotion", { dur: (2.1 + i * 0.33).toFixed(2) + "s", repeatCount: "indefinite", path: d }))
						: null);
			})),
		channels.map((ch, i) => {
			const pt = stageArcPoint(i);
			const on = p.activeId === ch.id;
			return h("button", {
				key: ch.id, type: "button",
				className: "fy-sat is-" + ch.state + (on ? " on" : "") + (ch.enabled ? "" : " is-off"),
				"data-stage-ch": ch.id, "data-state": ch.state, "data-enabled": ch.enabled ? "true" : "false",
				"aria-label": ch.label + "：" + ch.summary, "aria-pressed": on ? "true" : "false",
				style: { left: (pt.x / ARC_W * 100).toFixed(2) + "%", top: (pt.y / ARC_H * 100).toFixed(2) + "%" },
				onClick: (e) => { if (p.onOpen) p.onOpen(ch.id, e); },
			},
				h("span", { className: "fy-sat-orb" },
					h(ChannelGlyph, { channel: ch.id, size: 18 }),
					h("i", { className: "fy-sat-dot", "aria-hidden": "true" })),
				h("span", { className: "fy-sat-label" }, ch.label));
		}));
}

__test.CrystalVessel = CrystalVessel;
__test.ChannelArc = ChannelArc;
__test.SpeechBubble = SpeechBubble;
__test.KoiSpiritSvg = KoiSpiritSvg;
__test.stageDeltaText = stageDeltaText;
__test.stageVesselTint = stageVesselTint;
