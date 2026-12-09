// ===== BioCoreCanvas (T04) =====
// 60fps 深海流体生物光晕核（3 相干 Lissajous 能量叶 + 28 浮游微粒 + 生物钟扫掠 + 指针磁吸与点击涟漪）。
// 在 prefers-reduced-motion: reduce、无 Canvas 2D 上下文或无 rAF（含 SSR / Node 测试桩）时自动回退高精度 SVG 光晕核。

const BIO_SIZE = 280;
const BIO_CENTER = 140;
const BIO_CHANNEL_ANGLES = {
	bilibili: -2.25,
	douyin: -1.15,
	qq: 0.15,
	wechat: 1.35,
	esp32: 2.35,
};

function bioCanAnimate() {
	if (prefersReducedMotion()) return false;
	try {
		if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return false;
		if (typeof document === "undefined" || typeof document.createElement !== "function") return false;
		const probe = document.createElement("canvas");
		return !!(probe && typeof probe.getContext === "function" && probe.getContext("2d"));
	} catch {
		return false;
	}
}

function bioIsDarkTheme() {
	try {
		if (typeof document !== "undefined" && document.documentElement) {
			const attr = document.documentElement.getAttribute ? document.documentElement.getAttribute("data-theme") : "";
			if (attr === "dark") return true;
			if (attr === "light") return false;
			if (document.documentElement.classList && document.documentElement.classList.contains("dark")) return true;
		}
		if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
			const mq = window.matchMedia("(prefers-color-scheme: dark)");
			return !!(mq && mq.matches);
		}
	} catch {}
	return false;
}

function bioMakePlankton(count) {
	const list = [];
	const ga = 2.399963229728653;
	for (let i = 0; i < count; i++) {
		const frac = (i + 0.5) / count;
		list.push({
			angle: i * ga,
			baseR: 54 + frac * 62,
			speed: (i % 2 === 0 ? 1 : -1) * (0.14 + (i % 7) * 0.032),
			size: 1.15 + (i % 4) * 0.55,
			phase: i * 0.87,
			drift: 3.5 + (i % 5) * 1.6,
			hueShift: ((i % 5) - 2) * 11,
		});
	}
	return list;
}

function bioClockTicks(count, rInner, rOuter) {
	const items = [];
	for (let i = 0; i < count; i++) {
		const a = (i / count) * Math.PI * 2 - Math.PI / 2;
		const major = i % 6 === 0;
		const r0 = major ? rInner - 3 : rInner;
		const x1 = Math.round((BIO_CENTER + Math.cos(a) * r0) * 10) / 10;
		const y1 = Math.round((BIO_CENTER + Math.sin(a) * r0) * 10) / 10;
		const x2 = Math.round((BIO_CENTER + Math.cos(a) * rOuter) * 10) / 10;
		const y2 = Math.round((BIO_CENTER + Math.sin(a) * rOuter) * 10) / 10;
		items.push({ i: i, x1: x1, y1: y1, x2: x2, y2: y2, major: major });
	}
	return items;
}

const BIO_TICKS = bioClockTicks(24, 108, 113);
const BIO_SVG_PLANKTON = bioMakePlankton(16);

// 静态/减弱动态降级核：保持深海生物荧光 × 精密光学玻璃层次，纯平滑贝塞尔路径。
function BioCoreSvg(props) {
	const hue = props.hue;
	const hue2 = (hue + 24) % 360;
	const hue3 = (hue + 332) % 360;
	const schedulerOk = !!props.schedulerOk;
	const isLive = props.dryRun === false;
	const isDemo = !!props.demoMode;
	const pulse = !!props.pulse;

	const cPrimary = "hsl(" + hue + " 86% 56%)";
	const cCyan = "hsl(" + hue2 + " 90% 62%)";
	const cDeep = "hsl(" + hue3 + " 72% 38%)";
	const outerStroke = isLive
		? "rgba(229, 77, 77, 0.82)"
		: isDemo
			? "rgba(229, 160, 36, 0.72)"
			: "hsla(" + hue + " 84% 58% / 0.42)";

	return h("svg", {
		className: "fy-biocore-svg" + (pulse ? " is-pulse" : ""),
		viewBox: "0 0 280 280",
		"aria-hidden": "true",
	},
		h("defs", null,
			h("radialGradient", { id: "fy-bio-halo-g", cx: "50%", cy: "50%", r: "50%" },
				h("stop", { offset: "0%", stopColor: cCyan, stopOpacity: "0.42" }),
				h("stop", { offset: "56%", stopColor: cPrimary, stopOpacity: "0.18" }),
				h("stop", { offset: "100%", stopColor: cDeep, stopOpacity: "0" })),
			h("radialGradient", { id: "fy-bio-orb-g", cx: "42%", cy: "36%", r: "62%" },
				h("stop", { offset: "0%", stopColor: "hsl(" + hue2 + " 95% 74%)", stopOpacity: "0.92" }),
				h("stop", { offset: "45%", stopColor: cPrimary, stopOpacity: "0.78" }),
				h("stop", { offset: "82%", stopColor: cDeep, stopOpacity: "0.72" }),
				h("stop", { offset: "100%", stopColor: "hsl(" + hue3 + " 65% 22%)", stopOpacity: "0.52" })),
			h("radialGradient", { id: "fy-bio-lobe-a", cx: "35%", cy: "35%", r: "68%" },
				h("stop", { offset: "0%", stopColor: cCyan, stopOpacity: "0.54" }),
				h("stop", { offset: "100%", stopColor: cPrimary, stopOpacity: "0.04" })),
			h("radialGradient", { id: "fy-bio-lobe-b", cx: "65%", cy: "60%", r: "65%" },
				h("stop", { offset: "0%", stopColor: cPrimary, stopOpacity: "0.46" }),
				h("stop", { offset: "100%", stopColor: cDeep, stopOpacity: "0.04" })),
			h("linearGradient", { id: "fy-bio-sweep-g", x1: "0%", y1: "0%", x2: "100%", y2: "100%" },
				h("stop", { offset: "0%", stopColor: cCyan, stopOpacity: "0.95" }),
				h("stop", { offset: "100%", stopColor: cPrimary, stopOpacity: "0.05" }))),

		// 外层环境光晕
		h("circle", { cx: 140, cy: 140, r: 132, fill: "url(#fy-bio-halo-g)" }),

		// 干跑/真发/演示外环
		h("circle", {
			cx: 140, cy: 140, r: 124, fill: "none",
			stroke: outerStroke, strokeWidth: isLive ? 1.8 : 1.2,
			strokeDasharray: isLive ? "7 5" : "4 7",
		}),

		// 生物钟精密刻度环
		h("circle", {
			cx: 140, cy: 140, r: 111, fill: "none",
			stroke: "hsla(" + hue + " 75% 58% / 0.22)", strokeWidth: 1,
		}),
		BIO_TICKS.map((tk) => h("line", {
			key: tk.i, x1: tk.x1, y1: tk.y1, x2: tk.x2, y2: tk.y2,
			stroke: "hsla(" + hue + " 82% 62% / " + (tk.major ? "0.55" : "0.24") + ")",
			strokeWidth: tk.major ? 1.5 : 1, strokeLinecap: "round",
		})),
		schedulerOk
			? h("g", null,
				h("path", {
					d: "M 140 29 A 111 111 0 0 1 245 104",
					fill: "none", stroke: "url(#fy-bio-sweep-g)", strokeWidth: 2.6, strokeLinecap: "round",
				}),
				h("circle", { cx: 245, cy: 104, r: 3.4, fill: cCyan }))
			: null,

		// 三重有机相干流体能量叶（纯贝塞尔曲线）
		h("path", {
			d: "M 140 62 C 188 64 218 98 208 144 C 199 186 164 214 122 206 C 80 198 62 162 72 118 C 80 82 106 60 140 62 Z",
			fill: "url(#fy-bio-lobe-a)",
		}),
		h("path", {
			d: "M 152 68 C 198 84 216 132 194 176 C 174 212 124 216 92 188 C 62 160 66 106 102 78 C 118 66 136 62 152 68 Z",
			fill: "url(#fy-bio-lobe-b)",
		}),
		h("path", {
			d: "M 126 72 C 170 58 214 90 212 138 C 210 182 174 210 132 206 C 90 202 64 166 74 122 C 80 96 102 80 126 72 Z",
			fill: "none", stroke: "hsla(" + hue2 + " 90% 68% / 0.34)", strokeWidth: 1.2,
		}),

		// 玻璃核心与光学内折射边
		h("circle", { cx: 140, cy: 140, r: 62, fill: "url(#fy-bio-orb-g)" }),
		h("circle", {
			cx: 140, cy: 140, r: 62, fill: "none",
			stroke: "hsla(" + hue2 + " 96% 80% / 0.48)", strokeWidth: 1.2,
		}),
		h("ellipse", {
			cx: 122, cy: 114, rx: 22, ry: 11,
			transform: "rotate(-24 122 114)",
			fill: "rgba(255,255,255,0.22)",
		}),

		// 浮游微粒（确定性黄金角排布）
		BIO_SVG_PLANKTON.map((p, idx) => {
			const px = Math.round((BIO_CENTER + Math.cos(p.angle) * p.baseR) * 10) / 10;
			const py = Math.round((BIO_CENTER + Math.sin(p.angle) * p.baseR) * 10) / 10;
			const ph = (hue + p.hueShift + 360) % 360;
			return h("circle", {
				key: idx, cx: px, cy: py, r: Math.round(p.size * 10) / 10,
				fill: "hsla(" + ph + " 94% 72% / " + (idx % 3 === 0 ? "0.86" : "0.52") + ")",
			});
		}));
}

function BioCoreCanvas(props) {
	const rawMood = props && props.mood && typeof props.mood === "object" ? props.mood : {};
	const moodVal = Math.round(clampNum(rawMood.value == null ? 62 : rawMood.value, 0, 100));
	const hungerVal = Math.round(clampNum(rawMood.hunger == null ? 0 : rawMood.hunger, 0, 100));
	const palette = rawMood.palette && typeof rawMood.palette === "object"
		? rawMood.palette
		: moodPalette(moodVal, hungerVal);
	const schedulerOk = !!(props && props.schedulerOk);
	const dryRun = props ? props.dryRun : true;
	const demoMode = !!(props && props.demoMode);
	const activeChannel = props && props.activeChannel ? String(props.activeChannel) : "";
	const onPulse = props && typeof props.onPulse === "function" ? props.onPulse : null;

	// 全部 hooks 无条件调用，保证最小 React 桩 hookIndex 绝对稳定。
	const canvasRef = useRef(null);
	const pointerRef = useRef({ active: false, nx: 0, ny: 0 });
	const ripplesRef = useRef([]);
	const planktonRef = useRef(null);
	const stateRef = useRef(null);
	const pulseTimerRef = useRef(0);
	const [canvasFailed, setCanvasFailed] = useState(false);
	const [svgPulse, setSvgPulse] = useState(false);

	if (!planktonRef.current) planktonRef.current = bioMakePlankton(28);
	stateRef.current = {
		hue: palette.hue,
		moodVal: moodVal,
		hungerVal: hungerVal,
		pulseSec: palette.pulseSec,
		schedulerOk: schedulerOk,
		dryRun: dryRun,
		demoMode: demoMode,
		activeChannel: activeChannel,
	};

	const useCanvas = !canvasFailed && bioCanAnimate();

	useEffect(() => {
		if (!useCanvas) return undefined;
		const el = canvasRef.current;
		if (!el || typeof el.getContext !== "function") return undefined;
		let ctx = null;
		try { ctx = el.getContext("2d"); } catch { ctx = null; }
		if (!ctx) {
			setCanvasFailed(true);
			return undefined;
		}

		const dpr = clampNum((typeof window !== "undefined" && window.devicePixelRatio) || 1, 1, 2);
		el.width = Math.round(BIO_SIZE * dpr);
		el.height = Math.round(BIO_SIZE * dpr);

		let rafId = 0;
		let running = true;
		const nowMs = () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
		const tStart = nowMs();

		const drawLobe = (cx, cy, baseR, t, idx, hue, dark, breathScale) => {
			const hShift = (hue + idx * 18 + 360) % 360;
			const steps = 48;
			ctx.beginPath();
			for (let s = 0; s <= steps; s++) {
				const a = (s / steps) * Math.PI * 2;
				const wobble = 1
					+ 0.13 * Math.sin(3 * a + t * (1.1 + idx * 0.22) + idx * 2.1)
					+ 0.075 * Math.cos(2 * a - t * (0.82 + idx * 0.14) + idx * 1.3);
				const rr = baseR * breathScale * wobble;
				const x = cx + Math.cos(a) * rr;
				const y = cy + Math.sin(a) * rr;
				if (s === 0) ctx.moveTo(x, y);
				else ctx.lineTo(x, y);
			}
			ctx.closePath();
			const grad = ctx.createRadialGradient(cx - baseR * 0.18, cy - baseR * 0.18, 4, cx, cy, baseR * 1.18);
			if (dark) {
				grad.addColorStop(0, "hsla(" + hShift + ", 92%, 68%, 0.42)");
				grad.addColorStop(0.62, "hsla(" + hShift + ", 84%, 52%, 0.20)");
				grad.addColorStop(1, "hsla(" + hShift + ", 76%, 38%, 0)");
			} else {
				grad.addColorStop(0, "hsla(" + hShift + ", 86%, 54%, 0.36)");
				grad.addColorStop(0.62, "hsla(" + hShift + ", 78%, 46%, 0.18)");
				grad.addColorStop(1, "hsla(" + hShift + ", 70%, 36%, 0)");
			}
			ctx.fillStyle = grad;
			ctx.fill();
		};

		const renderFrame = () => {
			rafId = 0;
			if (!running) return;
			if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
			const st = stateRef.current;
			const dark = bioIsDarkTheme();
			const elapsed = (nowMs() - tStart) / 1000;
			const flowRate = lerpNum(0.62, 1.35, st.moodVal / 100);
			const t = elapsed * flowRate;
			const breathOmega = (Math.PI * 2) / clampNum(st.pulseSec || 4.2, 1.8, 7.0);
			const breathAmp = lerpNum(0.028, 0.064, st.hungerVal / 100);
			const breathScale = 1 + breathAmp * Math.sin(elapsed * breathOmega);
			const tremor = st.hungerVal > 60 ? ((st.hungerVal - 60) / 40) * 1.4 : 0;
			const ptr = pointerRef.current;
			const magX = ptr.active ? ptr.nx * 14 : 0;
			const magY = ptr.active ? ptr.ny * 14 : 0;

			// 选中通道微定向能量偏移
			const chAngle = BIO_CHANNEL_ANGLES[st.activeChannel];
			const chBiasX = chAngle !== undefined ? Math.cos(chAngle) * 5.5 : 0;
			const chBiasY = chAngle !== undefined ? Math.sin(chAngle) * 5.5 : 0;

			ctx.save();
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.clearRect(0, 0, BIO_SIZE, BIO_SIZE);

			const cx = BIO_CENTER + chBiasX * 0.4 + Math.sin(elapsed * 19) * tremor * 0.35;
			const cy = BIO_CENTER + chBiasY * 0.4 + Math.cos(elapsed * 23) * tremor * 0.35;

			// 1. 外围生物荧光氛围光晕
			const halo = ctx.createRadialGradient(cx, cy, 18, cx, cy, 134);
			halo.addColorStop(0, "hsla(" + st.hue + ", 90%, " + (dark ? "60%" : "52%") + ", " + (dark ? "0.32" : "0.24") + ")");
			halo.addColorStop(0.55, "hsla(" + ((st.hue + 20) % 360) + ", 84%, 50%, " + (dark ? "0.12" : "0.09") + ")");
			halo.addColorStop(1, "hsla(" + st.hue + ", 80%, 40%, 0)");
			ctx.fillStyle = halo;
			ctx.beginPath();
			ctx.arc(BIO_CENTER, BIO_CENTER, 134, 0, Math.PI * 2);
			ctx.fill();

			// 2. 三重相干 Lissajous 流体能量叶
			const liss = [
				[1.0, 1.35, 13, 11, 66],
				[0.82, 1.12, 16, 14, 60],
				[1.24, 0.78, 11, 15, 55],
			];
			for (let k = 0; k < 3; k++) {
				const lx = cx + Math.cos(t * liss[k][0] + k * 2.094) * liss[k][2] + magX * (0.45 + k * 0.14);
				const ly = cy + Math.sin(t * liss[k][1] + k * 2.094) * liss[k][3] + magY * (0.45 + k * 0.14);
				drawLobe(lx, ly, liss[k][4], t, k, st.hue, dark, breathScale);
			}

			// 3. 光学核体（深海玻璃球心）
			const coreR = 57 * breathScale;
			const coreGrad = ctx.createRadialGradient(
				cx - coreR * 0.28 + magX * 0.25,
				cy - coreR * 0.3 + magY * 0.25,
				4,
				cx, cy, coreR * 1.05
			);
			coreGrad.addColorStop(0, "hsla(" + ((st.hue + 22) % 360) + ", 96%, " + (dark ? "76%" : "68%") + ", 0.92)");
			coreGrad.addColorStop(0.48, "hsla(" + st.hue + ", 86%, " + (dark ? "54%" : "46%") + ", 0.80)");
			coreGrad.addColorStop(0.86, "hsla(" + ((st.hue + 332) % 360) + ", 72%, " + (dark ? "30%" : "32%") + ", 0.74)");
			coreGrad.addColorStop(1, "hsla(" + ((st.hue + 332) % 360) + ", 68%, 20%, 0.42)");
			ctx.fillStyle = coreGrad;
			ctx.beginPath();
			ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
			ctx.fill();

			ctx.strokeStyle = "hsla(" + ((st.hue + 20) % 360) + ", 96%, " + (dark ? "82%" : "72%") + ", 0.46)";
			ctx.lineWidth = 1.2;
			ctx.beginPath();
			ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
			ctx.stroke();

			// 4. 28 枚深海浮游发光微粒（平滑公转 + 指针磁吸）
			const plankton = planktonRef.current;
			for (let i = 0; i < plankton.length; i++) {
				const p = plankton[i];
				const a = p.angle + elapsed * p.speed;
				const r = p.baseR + Math.sin(elapsed * 1.15 + p.phase) * p.drift;
				let px = BIO_CENTER + Math.cos(a) * r;
				let py = BIO_CENTER + Math.sin(a) * r;
				if (ptr.active) {
					const tx = BIO_CENTER + ptr.nx * 96;
					const ty = BIO_CENTER + ptr.ny * 96;
					const dx = tx - px;
					const dy = ty - py;
					const d2 = dx * dx + dy * dy + 900;
					const pull = clampNum(1200 / d2, 0, 0.28);
					px += dx * pull;
					py += dy * pull;
				}
				const alpha = 0.35 + 0.52 * (0.5 + 0.5 * Math.sin(elapsed * 2.1 + p.phase));
				const ph = (st.hue + p.hueShift + 360) % 360;
				ctx.fillStyle = "hsla(" + ph + ", 94%, " + (dark ? "76%" : "48%") + ", " + alpha.toFixed(2) + ")";
				ctx.beginPath();
				ctx.arc(px, py, p.size, 0, Math.PI * 2);
				ctx.fill();
			}

			// 5. 生物钟刻度环与平滑扫掠弧
			ctx.strokeStyle = "hsla(" + st.hue + ", 76%, " + (dark ? "66%" : "44%") + ", 0.22)";
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.arc(BIO_CENTER, BIO_CENTER, 111, 0, Math.PI * 2);
			ctx.stroke();

			for (let ti = 0; ti < BIO_TICKS.length; ti++) {
				const tk = BIO_TICKS[ti];
				ctx.strokeStyle = "hsla(" + st.hue + ", 82%, " + (dark ? "70%" : "44%") + ", " + (tk.major ? "0.52" : "0.24") + ")";
				ctx.lineWidth = tk.major ? 1.4 : 0.9;
				ctx.beginPath();
				ctx.moveTo(tk.x1, tk.y1);
				ctx.lineTo(tk.x2, tk.y2);
				ctx.stroke();
			}

			if (st.schedulerOk) {
				const sweepHead = elapsed * 0.58 - Math.PI / 2;
				const sweepLen = 0.85;
				ctx.strokeStyle = "hsla(" + ((st.hue + 18) % 360) + ", 94%, " + (dark ? "68%" : "48%") + ", 0.86)";
				ctx.lineWidth = 2.4;
				ctx.lineCap = "round";
				ctx.beginPath();
				ctx.arc(BIO_CENTER, BIO_CENTER, 111, sweepHead - sweepLen, sweepHead);
				ctx.stroke();

				const bx = BIO_CENTER + Math.cos(sweepHead) * 111;
				const by = BIO_CENTER + Math.sin(sweepHead) * 111;
				ctx.fillStyle = "hsla(" + ((st.hue + 24) % 360) + ", 98%, " + (dark ? "82%" : "52%") + ", 0.96)";
				ctx.beginPath();
				ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
				ctx.fill();
			}

			// 6. 外圈状态环（真发珊瑚红警示虚线 / 演示态琥珀环 / 演练青蓝细虚流）
			ctx.save();
			ctx.translate(BIO_CENTER, BIO_CENTER);
			ctx.rotate(elapsed * (st.dryRun === false ? 0.26 : 0.12));
			if (st.dryRun === false) {
				ctx.strokeStyle = "rgba(235, 76, 76, 0.84)";
				ctx.lineWidth = 1.8;
				ctx.setLineDash([8, 6]);
			} else if (st.demoMode) {
				ctx.strokeStyle = "rgba(235, 168, 38, 0.74)";
				ctx.lineWidth = 1.4;
				ctx.setLineDash([5, 6]);
			} else {
				ctx.strokeStyle = "hsla(" + st.hue + ", 84%, " + (dark ? "66%" : "46%") + ", 0.38)";
				ctx.lineWidth = 1.2;
				ctx.setLineDash([4, 8]);
			}
			ctx.beginPath();
			ctx.arc(0, 0, 124, 0, Math.PI * 2);
			ctx.stroke();
			ctx.restore();

			// 7. 点击能量涟漪
			const now = nowMs();
			const aliveRipples = [];
			for (let ri = 0; ri < ripplesRef.current.length; ri++) {
				const rp = ripplesRef.current[ri];
				const p = (now - rp.t0) / 920;
				if (p >= 1) continue;
				aliveRipples.push(rp);
				const ease = 1 - Math.pow(1 - p, 3);
				const rad = 22 + ease * 114;
				const op = (1 - p) * 0.72;
				ctx.strokeStyle = st.dryRun === false
					? "rgba(235, 76, 76, " + op.toFixed(2) + ")"
					: "hsla(" + ((st.hue + 18) % 360) + ", 94%, " + (dark ? "74%" : "48%") + ", " + op.toFixed(2) + ")";
				ctx.lineWidth = 2.2 * (1 - p * 0.6);
				ctx.beginPath();
				ctx.arc(rp.x, rp.y, rad, 0, Math.PI * 2);
				ctx.stroke();
			}
			ripplesRef.current = aliveRipples;

			ctx.restore();
			if (running && typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
				rafId = window.requestAnimationFrame(renderFrame);
			}
		};

		const stopLoop = () => {
			if (rafId && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
				window.cancelAnimationFrame(rafId);
			}
			rafId = 0;
		};

		const startLoop = () => {
			if (!running || rafId) return;
			if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
			if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
				rafId = window.requestAnimationFrame(renderFrame);
			}
		};

		const onVisChange = () => {
			if (typeof document !== "undefined" && document.visibilityState === "hidden") stopLoop();
			else startLoop();
		};

		if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
			document.addEventListener("visibilitychange", onVisChange);
		}
		startLoop();

		return () => {
			running = false;
			stopLoop();
			if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
				document.removeEventListener("visibilitychange", onVisChange);
			}
		};
	}, [useCanvas]);

	useEffect(() => () => clearTimeout(pulseTimerRef.current), []);

	const spot = spotlightProps();

	const handlePointerMove = (e) => {
		spot.onPointerMove(e);
		try {
			const el = e && e.currentTarget;
			if (!el || typeof el.getBoundingClientRect !== "function") return;
			const r = el.getBoundingClientRect();
			if (!r || !r.width || !r.height) return;
			const nx = clampNum(((Number(e.clientX) || 0) - r.left) / r.width * 2 - 1, -1, 1);
			const ny = clampNum(((Number(e.clientY) || 0) - r.top) / r.height * 2 - 1, -1, 1);
			pointerRef.current = { active: true, nx: nx, ny: ny };
		} catch {}
	};

	const handlePointerLeave = (e) => {
		spot.onPointerLeave(e);
		pointerRef.current = { active: false, nx: 0, ny: 0 };
	};

	const triggerPulse = (e) => {
		let rx = BIO_CENTER;
		let ry = BIO_CENTER;
		try {
			const el = e && e.currentTarget;
			if (el && typeof el.getBoundingClientRect === "function" && e && typeof e.clientX === "number") {
				const r = el.getBoundingClientRect();
				if (r && r.width && r.height) {
					rx = clampNum(((e.clientX - r.left) / r.width) * BIO_SIZE, 40, BIO_SIZE - 40);
					ry = clampNum(((e.clientY - r.top) / r.height) * BIO_SIZE, 40, BIO_SIZE - 40);
				}
			}
		} catch {}
		const t0 = typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
		ripplesRef.current = ripplesRef.current.slice(-4).concat([{ t0: t0, x: rx, y: ry }]);
		if (!useCanvas) {
			setSvgPulse(true);
			clearTimeout(pulseTimerRef.current);
			pulseTimerRef.current = setTimeout(() => setSvgPulse(false), 560);
		}
		if (onPulse) onPulse();
	};

	const badgeText = demoMode ? "演示" : (dryRun === false ? "真发" : "演练");
	const badgeCls = "fy-biocore-badge " + (demoMode ? "is-demo" : (dryRun === false ? "is-live" : "is-dry"));

	return h("div", {
		className: "fy-biocore-wrap" + (dryRun === false ? " is-live" : ""),
		role: "button",
		tabIndex: 0,
		"aria-label": "生命核：" + palette.label + " " + moodVal + "，" + badgeText,
		"data-mode": demoMode ? "demo" : (dryRun === false ? "live" : "dry"),
		"data-dry": dryRun === false ? "false" : "true",
		"data-sched": schedulerOk ? "on" : "off",
		style: {
			"--core-accent": palette.accent,
			"--bio-hue": String(palette.hue),
			"--bio-accent": palette.accent,
			"--bio-glow": palette.glow,
			"--bio-pulse": palette.pulseSec + "s",
		},
		onPointerMove: handlePointerMove,
		onPointerLeave: handlePointerLeave,
		onClick: triggerPulse,
		onKeyDown: (e) => {
			if (e && (e.key === "Enter" || e.key === " ")) {
				if (e.preventDefault) e.preventDefault();
				triggerPulse(null);
			}
		},
	},
		h("div", { className: "fy-biocore-stage" },
			useCanvas
				? h("canvas", {
					ref: canvasRef,
					className: "fy-biocore-canvas",
					width: BIO_SIZE,
					height: BIO_SIZE,
					style: { width: 228, height: 228, maxWidth: "100%", aspectRatio: "1 / 1" },
					"aria-hidden": "true",
				})
				: h(BioCoreSvg, {
					hue: palette.hue,
					schedulerOk: schedulerOk,
					dryRun: dryRun,
					demoMode: demoMode,
					pulse: svgPulse,
				}),
			h("div", {
				className: "fy-biocore-center",
				style: {
					position: "absolute",
					inset: 0,
					display: "flex",
					flexDirection: "column",
					alignItems: "center",
					justifyContent: "center",
					pointerEvents: "none",
					gap: 3,
					textAlign: "center",
				},
			},
				h("span", {
					className: "fy-biocore-label",
					style: { fontSize: 11.5, fontWeight: 600, color: "#ffffff", textShadow: "0 1px 6px rgba(0,0,0,0.45)" },
				}, palette.label),
				h("span", {
					className: "fy-biocore-val",
					style: { fontSize: 28, lineHeight: 1.05, letterSpacing: "-0.03em", color: "#ffffff", textShadow: "0 2px 12px rgba(0,0,0,0.42)" },
				}, String(moodVal)),
				h("span", {
					className: badgeCls,
					style: {
						marginTop: 2,
						padding: "1px 8px",
						fontSize: 10.5,
						fontWeight: 600,
						color: dryRun === false ? "var(--fy-danger)" : (demoMode ? "var(--fy-warn)" : "var(--dsw-alias-label-primary, inherit)"),
					},
				}, badgeText))));
}

__test.BioCoreCanvas = BioCoreCanvas;
