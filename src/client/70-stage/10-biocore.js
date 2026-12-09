// ===== Sanctuary Canvas Engine & Hydro-Acoustic Synth =====
// 60fps 液态玻璃栖境画布（焦澈水面 / 焦散 / 光柱 / 4 条 IK 锦鲤 / 涟漪 / 浮游生物 / 160 槽零 GC 粒子池）
// + 纯 WebAudio 水声合成器（零音频文件，默认静音，用户点击后才懒创建 AudioContext，总增益 ≤ 0.10）。
// 引擎是不依赖 React 的纯工厂（createSanctuaryEngine），所有浏览器全局均守卫，Node 测试桩下安全。

const SANC_PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
const SANC_POOL = 160;
const SANC_COMETS = 6;
const SANC_RIPPLES = 14;
const SANC_MOTES = 42;
const SANC_JOINTS = 10;
const SANC_IK_LIMIT = 0.38;
const SANC_WAKE_STEP = 28;
const SANC_BODY = [0.5, 0.86, 1, 0.92, 0.78, 0.62, 0.46, 0.32, 0.2, 0.1];
const SANC_KOI_LIGHT = [
	{ body: "#fff3ea", patch: "#ef5b3b", fin: "rgba(255,140,110,0.55)" },
	{ body: "#e3f5ec", patch: "#2f9e80", fin: "rgba(80,190,160,0.55)" },
	{ body: "#fff1cf", patch: "#e7a316", fin: "rgba(240,190,70,0.55)" },
	{ body: "#f3f4f7", patch: "#2c3441", fin: "rgba(90,100,120,0.5)" },
];
const SANC_KOI_DARK = [186, 262, 318, 152];
const SANC_WATER = {
	light: { top: "#f3f8fc", bottom: "#e0eef9" },
	dark: { top: "#060b16", bottom: "#0e1d36" },
};

// ── 水声合成器 ───────────────────────────────────────────────────────────
function createHydroSynth() {
	let ctx = null;
	let master = null;
	let on = false;

	const ctor = () => {
		if (typeof AudioContext !== "undefined") return AudioContext;
		if (typeof window !== "undefined" && window.webkitAudioContext) return window.webkitAudioContext;
		return null;
	};
	const ensure = () => {
		if (ctx) return ctx;
		const C = ctor();
		if (!C) return null;
		try {
			ctx = new C();
			master = ctx.createGain();
			master.gain.value = 0.1;
			master.connect(ctx.destination);
		} catch {
			ctx = null;
			master = null;
		}
		return ctx;
	};
	const ready = () => {
		if (!on) return null;
		const c = ensure();
		if (!c || !master) return null;
		if (c.state === "suspended" && typeof c.resume === "function") {
			try { c.resume(); } catch {}
		}
		return c;
	};
	// 单音：osc → 包络增益 → 主增益；f1 不同于 f0 时做指数滑音。
	const tone = (c, type, f0, f1, dur, peak, delay, dest) => {
		const t = c.currentTime + (delay || 0);
		const osc = c.createOscillator();
		const g = c.createGain();
		osc.type = type;
		osc.frequency.setValueAtTime(f0, t);
		if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
		g.gain.setValueAtTime(0.0001, t);
		g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + Math.min(0.012, dur * 0.3));
		g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
		osc.connect(g);
		g.connect(dest || master);
		osc.start(t);
		osc.stop(t + dur + 0.04);
	};
	const guard = (fn) => () => {
		try {
			const c = ready();
			if (c) fn(c);
		} catch {}
	};

	return {
		supported: () => ctor() !== null,
		isEnabled: () => on,
		setEnabled(v) {
			on = !!v;
			if (on) return !!ready();
			return false;
		},
		droplet: guard((c) => {
			tone(c, "sine", 420, 1180, 0.055, 0.9);
			const bp = c.createBiquadFilter();
			bp.type = "bandpass";
			bp.frequency.value = 1180;
			bp.Q.value = 9;
			bp.connect(master);
			tone(c, "sine", 1180, 1180, 0.16, 0.3, 0.03, bp);
		}),
		chime(step) {
			const n = Math.floor(Number(step) || 0);
			const f = SANC_PENTATONIC[((n % SANC_PENTATONIC.length) + SANC_PENTATONIC.length) % SANC_PENTATONIC.length];
			guard((c) => {
				tone(c, "triangle", f, f, 0.9, 0.55);
				tone(c, "sine", f * 2, f * 2, 0.5, 0.18, 0.004);
				tone(c, "sine", f * 3.01, f * 3.01, 0.22, 0.06, 0.008);
			})();
		},
		purr: guard((c) => {
			const t = c.currentTime;
			const env = c.createGain();
			const lp = c.createBiquadFilter();
			lp.type = "lowpass";
			lp.frequency.value = 280;
			env.gain.setValueAtTime(0.0001, t);
			env.gain.linearRampToValueAtTime(0.8, t + 0.12);
			env.gain.linearRampToValueAtTime(0.0001, t + 0.9);
			const lfo = c.createOscillator();
			const lfoGain = c.createGain();
			lfo.frequency.value = 22;
			lfoGain.gain.value = 0.3;
			lfo.connect(lfoGain);
			lfoGain.connect(env.gain);
			const freqs = [92, 94.5];
			for (let i = 0; i < freqs.length; i++) {
				const o = c.createOscillator();
				o.type = "triangle";
				o.frequency.value = freqs[i];
				o.connect(lp);
				o.start(t);
				o.stop(t + 0.95);
			}
			lp.connect(env);
			env.connect(master);
			lfo.start(t);
			lfo.stop(t + 0.95);
		}),
		pop: guard((c) => { tone(c, "sine", 300, 900, 0.018, 0.6); }),
		destroy() {
			on = false;
			if (ctx && typeof ctx.close === "function") {
				try { ctx.close(); } catch {}
			}
			ctx = null;
			master = null;
		},
	};
}

// ── 主题与数学小工具 ─────────────────────────────────────────────────────
function stageIsDark() {
	try {
		if (typeof document !== "undefined" && document.documentElement) {
			const root = document.documentElement;
			const attr = typeof root.getAttribute === "function" ? root.getAttribute("data-theme") : "";
			if (attr === "dark") return true;
			if (attr === "light") return false;
			if (root.classList && typeof root.classList.contains === "function") {
				if (root.classList.contains("dark")) return true;
				if (root.classList.contains("light")) return false;
			}
		}
		if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
			const mq = window.matchMedia("(prefers-color-scheme: dark)");
			return !!(mq && mq.matches);
		}
	} catch {}
	return false;
}

function sancRng(seed) {
	let s = (seed >>> 0) || 1;
	return () => {
		s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
		return s / 4294967296;
	};
}

function sancAngDiff(a, b) {
	let d = a - b;
	while (d > Math.PI) d -= Math.PI * 2;
	while (d < -Math.PI) d += Math.PI * 2;
	return d;
}

function sancHeart(c, x, y, s) {
	c.beginPath();
	c.moveTo(x, y + s * 0.35);
	c.bezierCurveTo(x - s * 1.1, y - s * 0.35, x - s * 0.55, y - s * 1.05, x, y - s * 0.45);
	c.bezierCurveTo(x + s * 0.55, y - s * 1.05, x + s * 1.1, y - s * 0.35, x, y + s * 0.35);
	c.closePath();
}

function sancEase(u) {
	return 1 - Math.pow(1 - clampNum(u, 0, 1), 3);
}

function sancBack(u) {
	const k = 1.70158;
	const x = clampNum(u, 0, 1) - 1;
	return 1 + (k + 1) * x * x * x + k * x * x;
}

// ── 引擎 ─────────────────────────────────────────────────────────────────
function createSanctuaryEngine(canvas, opts) {
	const o = opts && typeof opts === "object" ? opts : {};
	let ctx = null;
	try { ctx = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null; } catch { ctx = null; }
	if (!ctx) return null;

	let off = null;
	let offCtx = null;
	try {
		if (typeof document !== "undefined" && typeof document.createElement === "function") {
			off = document.createElement("canvas");
			off.width = 256;
			off.height = 144;
			offCtx = off && typeof off.getContext === "function" ? off.getContext("2d") : null;
			if (!offCtx) off = null;
		}
	} catch { off = null; offCtx = null; }

	const S = {
		w: 0, h: 0, dpr: 1, dark: !!o.dark, reduced: !!o.reduced,
		running: false, raf: 0, t: 0, last: 0, frame: 0, quality: 2, dtAvg: 16, slow: 0, fast: 0, destroyed: false,
		pal: emotionPalette("neutral"), target: emotionPalette("neutral"), hue: 208, sat: 64, lig: 62,
		px: -999, py: -999, pActive: false, wx: -999, wy: -999,
	};
	let bgGrad = null;
	const rng = sancRng(20261209);

	const rip = [];
	for (let i = 0; i < SANC_RIPPLES; i++) rip.push({ on: false, x: 0, y: 0, t: 0, str: 1, big: false });
	const pool = [];
	for (let i = 0; i < SANC_POOL; i++) {
		pool.push({ on: false, kind: "", x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, rot: 0, vr: 0, hue: 0, p1: 0, tx: 0, ty: 0, ang: 0, r0: 0 });
	}
	let poolCursor = 0;
	const comets = [];
	for (let i = 0; i < SANC_COMETS; i++) {
		const trail = [];
		for (let k = 0; k < 14; k++) trail.push({ x: 0, y: 0 });
		comets.push({ on: false, fx: 0, fy: 0, tx: 0, ty: 0, cx: 0, cy: 0, t: 0, dur: 0.78, color: "#fff", head: 0, trail: trail, count: 0 });
	}

	const motes = [];
	for (let i = 0; i < SANC_MOTES; i++) {
		motes.push({ bx: rng(), by: rng(), amp: 6 + rng() * 22, sp: 0.15 + rng() * 0.35, ph: rng() * 6.28, r: 1 + rng() * 1.9, dx: 0, dy: 0 });
	}
	const shafts = [];
	for (let i = 0; i < 5; i++) {
		shafts.push({ x: 0.1 + i * 0.2 + (rng() - 0.5) * 0.06, wid: 0.05 + rng() * 0.05, ph: rng() * 6.28, sp: 0.12 + rng() * 0.12, a: 0.5 + rng() * 0.5 });
	}
	const koi = [];
	for (let i = 0; i < 4; i++) {
		const spine = [];
		for (let j = 0; j < SANC_JOINTS; j++) spine.push({ x: 0, y: 0 });
		koi.push({
			depth: [0.62, 0.78, 0.9, 1][i], spine: spine, hd: rng() * 6.28, hx: 0, hy: 0, tx: 0, ty: 0, wander: 0,
			ph: i * 1.7, speed: 34 + i * 6, scatter: 0, seg: 12, placed: false, ang: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
		});
	}

	const rebuildBg = () => {
		const pal = S.dark ? SANC_WATER.dark : SANC_WATER.light;
		try {
			bgGrad = ctx.createLinearGradient(0, 0, 0, Math.max(1, S.h));
			bgGrad.addColorStop(0, pal.top);
			bgGrad.addColorStop(1, pal.bottom);
		} catch { bgGrad = null; }
	};

	const placeKoi = (k, idx) => {
		const minDim = Math.min(S.w, S.h);
		k.seg = clampNum(minDim * 0.03, 9, 22) * (0.78 + k.depth * 0.42);
		k.hx = S.w * (0.2 + 0.2 * idx + rng() * 0.1);
		k.hy = S.h * (0.25 + 0.5 * rng());
		for (let j = 0; j < SANC_JOINTS; j++) {
			k.spine[j].x = k.hx - Math.cos(k.hd) * k.seg * j;
			k.spine[j].y = k.hy - Math.sin(k.hd) * k.seg * j;
		}
		k.tx = k.hx; k.ty = k.hy; k.wander = 0; k.placed = true;
	};

	const spawn = (kind) => {
		for (let n = 0; n < SANC_POOL; n++) {
			poolCursor = (poolCursor + 1) % SANC_POOL;
			const p = pool[poolCursor];
			if (!p.on) {
				p.on = true; p.kind = kind; p.life = 0; p.max = 1; p.vx = 0; p.vy = 0; p.size = 1; p.rot = 0; p.vr = 0;
				p.hue = S.pal.h; p.p1 = rng() * 6.28; p.tx = 0; p.ty = 0; p.ang = 0; p.r0 = 0;
				return p;
			}
		}
		return null;
	};

	const addRipple = (x, y, str, big) => {
		let slot = null;
		for (let i = 0; i < rip.length; i++) {
			if (!rip[i].on) { slot = rip[i]; break; }
		}
		if (!slot) {
			slot = rip[0];
			for (let i = 1; i < rip.length; i++) if (rip[i].t > slot.t) slot = rip[i];
		}
		slot.on = true; slot.x = x; slot.y = y; slot.t = 0; slot.str = clampNum(str == null ? 1 : str, 0.1, 1.5); slot.big = !!big;
	};

	const scatter = (x, y) => {
		for (let i = 0; i < koi.length; i++) {
			const k = koi[i];
			const dx = k.hx - x;
			const dy = k.hy - y;
			const d = Math.sqrt(dx * dx + dy * dy);
			if (d < 260) {
				const a = Math.atan2(dy, dx) + (rng() - 0.5) * 0.6;
				k.scatter = 1;
				k.tx = clampNum(k.hx + Math.cos(a) * 320, 30, S.w - 30);
				k.ty = clampNum(k.hy + Math.sin(a) * 320, 30, S.h - 30);
				k.wander = 1.4;
			}
		}
	};

	const burst = (fx, x, y) => {
		const px = Number.isFinite(Number(x)) ? Number(x) : S.w * 0.5;
		const py = Number.isFinite(Number(y)) ? Number(y) : S.h * 0.45;
		const kind = String(fx || "spark");
		if (kind === "hearts") {
			for (let i = 0; i < 7; i++) {
				const p = spawn("heart");
				if (!p) break;
				p.x = px + (rng() - 0.5) * 70; p.y = py + (rng() - 0.5) * 24; p.vx = (rng() - 0.5) * 26; p.vy = -(46 + rng() * 52);
				p.max = 1.5 + rng() * 0.9; p.size = 5 + rng() * 5; p.hue = 336 + rng() * 22;
			}
			for (let i = 0; i < 6; i++) {
				const p = spawn("bubble");
				if (!p) break;
				p.x = px + (rng() - 0.5) * 90; p.y = py + (rng() - 0.5) * 30; p.vx = (rng() - 0.5) * 18; p.vy = -(24 + rng() * 40);
				p.max = 1.8 + rng() * 1.1; p.size = 3 + rng() * 5;
			}
			addRipple(px, py, 0.7, false);
		} else if (kind === "crumbs") {
			for (let i = 0; i < 14; i++) {
				const p = spawn("crumb");
				if (!p) break;
				p.tx = px; p.ty = py; p.ang = rng() * 6.28; p.r0 = 80 + rng() * 70; p.vr = (rng() > 0.5 ? 1 : -1) * (2.4 + rng() * 2);
				p.max = 0.9 + rng() * 0.6; p.size = 2 + rng() * 2.2; p.hue = 38 + rng() * 14; p.x = px; p.y = py;
			}
			addRipple(px, py, 0.55, false);
		} else if (kind === "notes") {
			for (let i = 0; i < 5; i++) {
				const p = spawn("note");
				if (!p) break;
				p.x = px + (rng() - 0.5) * 80; p.y = py + (rng() - 0.5) * 20; p.vx = (rng() - 0.5) * 22; p.vy = -(36 + rng() * 40);
				p.max = 1.6 + rng() * 0.8; p.size = 12 + rng() * 6; p.hue = 190 + rng() * 80; p.rot = i % 2;
			}
			for (let i = 0; i < 2; i++) {
				const p = spawn("ring");
				if (!p) break;
				p.x = px; p.y = py; p.r0 = 70 + i * 34; p.max = 0.9 + i * 0.25; p.hue = 200;
			}
		} else if (kind === "zzz") {
			for (let i = 0; i < 6; i++) {
				const p = spawn("fly");
				if (!p) break;
				p.x = px + (rng() - 0.5) * 120; p.y = py + (rng() - 0.5) * 60; p.vx = (rng() - 0.5) * 8; p.vy = -(6 + rng() * 12);
				p.max = 2.6 + rng() * 1.6; p.size = 1.8 + rng() * 1.8; p.hue = 56 + rng() * 40;
			}
		} else if (kind === "shake") {
			for (let i = 0; i < 12; i++) {
				const p = spawn("ember");
				if (!p) break;
				const a = (i / 12) * 6.28 + rng() * 0.4;
				const sp = 110 + rng() * 140;
				p.x = px; p.y = py; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp - 60; p.max = 0.7 + rng() * 0.4; p.size = 2 + rng() * 2; p.hue = 24 + rng() * 22;
			}
			const r = spawn("ring");
			if (r) { r.x = px; r.y = py; r.r0 = 96; r.max = 0.5; r.hue = 18; }
			addRipple(px, py, 1, true);
		} else {
			for (let i = 0; i < 8; i++) {
				const p = spawn("star");
				if (!p) break;
				p.tx = px; p.ty = py; p.ang = (i / 8) * 6.28 + rng() * 0.3; p.r0 = 46 + rng() * 40; p.vr = (rng() - 0.5) * 6; p.max = 0.7 + rng() * 0.35; p.size = 4 + rng() * 3; p.hue = S.pal.h + (rng() - 0.5) * 40;
			}
			const r = spawn("ring");
			if (r) { r.x = px; r.y = py; r.r0 = 74; r.max = 0.6; r.hue = S.pal.h; }
			addRipple(px, py, 0.8, false);
		}
	};

	const comet = (fx, fy, tx, ty, color, onArrive) => {
		let c = null;
		for (let i = 0; i < comets.length; i++) {
			if (!comets[i].on) { c = comets[i]; break; }
		}
		if (!c) return false;
		c.on = true; c.fx = fx; c.fy = fy; c.tx = tx; c.ty = ty; c.t = 0; c.count = 0; c.head = 0; c.color = color || "#9ae7ff";
		c.dur = clampNum(0.5 + Math.hypot(tx - fx, ty - fy) / 900, 0.55, 1.1);
		c.cx = (fx + tx) / 2 + (ty - fy) * 0.22; c.cy = Math.min(fy, ty) - 60 - Math.abs(tx - fx) * 0.1;
		c.arrive = typeof onArrive === "function" ? onArrive : null;
		return true;
	};

	// ── 更新 ──
	const updateKoi = (dt) => {
		const bound = 40;
		for (let i = 0; i < koi.length; i++) {
			const k = koi[i];
			if (!k.placed) placeKoi(k, i);
			k.wander -= dt;
			k.scatter = Math.max(0, k.scatter - dt * 0.7);
			if (k.wander <= 0) {
				k.wander = 2.2 + rng() * 3.2;
				// 游点避开中央容器区（最多重抽 4 次），免得锦鲤老在说明文字和通道弧线上巡游
				for (let tries = 0; tries < 4; tries++) {
					k.tx = S.w * (0.08 + rng() * 0.84);
					k.ty = S.h * (0.1 + rng() * 0.8);
					if (koiShield(k.tx, k.ty) >= 1) break;
				}
			}
			let tx = k.tx;
			let ty = k.ty;
			if (S.pActive && i % 2 === 0) {
				const dx = S.px - k.hx;
				const dy = S.py - k.hy;
				if (dx * dx + dy * dy < 300 * 300 && k.scatter < 0.05) {
					const a = S.t * 0.6 + k.ph;
					tx = S.px + Math.cos(a) * 92;
					ty = S.py + Math.sin(a) * 70;
				}
			}
			const desired = Math.atan2(ty - k.hy, tx - k.hx);
			const turn = (1.05 + k.scatter * 2.4) * dt;
			k.hd += clampNum(sancAngDiff(desired, k.hd), -turn, turn);
			const sp = k.speed * (1 + k.scatter * 2.6) * (0.75 + k.depth * 0.35);
			k.hx = clampNum(k.hx + Math.cos(k.hd) * sp * dt, -bound, S.w + bound);
			k.hy = clampNum(k.hy + Math.sin(k.hd) * sp * dt, -bound, S.h + bound);
			if (k.hx <= -bound + 1 || k.hx >= S.w + bound - 1 || k.hy <= -bound + 1 || k.hy >= S.h + bound - 1) {
				k.tx = S.w * 0.5; k.ty = S.h * 0.5; k.wander = 2;
			}
			const sway = Math.sin(S.t * 2.4 + k.ph) * 0.1;
			k.spine[0].x = k.hx; k.spine[0].y = k.hy;
			let prev = k.hd + sway;
			for (let j = 1; j < SANC_JOINTS; j++) {
				const a = k.spine[j - 1];
				const b = k.spine[j];
				let ang = Math.atan2(a.y - b.y, a.x - b.x);
				ang = prev + clampNum(sancAngDiff(ang, prev), -SANC_IK_LIMIT, SANC_IK_LIMIT);
				k.ang[j] = ang;
				b.x = a.x - Math.cos(ang) * k.seg;
				b.y = a.y - Math.sin(ang) * k.seg;
				prev = ang;
			}
			k.ang[0] = k.hd + sway;
		}
	};

	const updateParticles = (dt) => {
		for (let i = 0; i < SANC_POOL; i++) {
			const p = pool[i];
			if (!p.on) continue;
			p.life += dt;
			const u = p.life / p.max;
			if (u >= 1) {
				p.on = false;
				if (p.kind === "crumb") {
					const b = spawn("bubble");
					if (b) { b.x = p.x; b.y = p.y; b.vx = (rng() - 0.5) * 16; b.vy = -(18 + rng() * 22); b.max = 1.1; b.size = 2.5 + rng() * 3; }
				}
				continue;
			}
			if (p.kind === "crumb") {
				const rad = p.r0 * Math.pow(1 - u, 1.4);
				p.ang += p.vr * dt * (1 + u * 2);
				p.x = p.tx + Math.cos(p.ang) * rad;
				p.y = p.ty + Math.sin(p.ang) * rad * 0.8;
			} else if (p.kind === "star") {
				const dist = sancBack(u) * p.r0;
				p.x = p.tx + Math.cos(p.ang) * dist;
				p.y = p.ty + Math.sin(p.ang) * dist;
				p.rot += p.vr * dt;
			} else if (p.kind === "ring") {
				p.size = p.r0 * sancEase(u);
			} else if (p.kind === "ember") {
				p.vy += 420 * dt;
				p.x += p.vx * dt; p.y += p.vy * dt;
			} else if (p.kind === "fly") {
				p.x += (p.vx + Math.sin(p.life * 1.3 + p.p1) * 9) * dt; p.y += p.vy * dt;
			} else {
				p.x += (p.vx + Math.sin(p.life * 3 + p.p1) * 14) * dt; p.y += p.vy * dt;
				p.vy *= 1 - 0.28 * dt;
			}
		}
	};

	const updateComets = (dt) => {
		for (let i = 0; i < comets.length; i++) {
			const c = comets[i];
			if (!c.on) continue;
			c.t += dt;
			const u = clampNum(c.t / c.dur, 0, 1);
			const e = u * u * (3 - 2 * u);
			const x = (1 - e) * (1 - e) * c.fx + 2 * (1 - e) * e * c.cx + e * e * c.tx;
			const y = (1 - e) * (1 - e) * c.fy + 2 * (1 - e) * e * c.cy + e * e * c.ty;
			c.trail[c.head].x = x; c.trail[c.head].y = y;
			c.head = (c.head + 1) % c.trail.length;
			c.count = Math.min(c.trail.length, c.count + 1);
			if (u >= 1) {
				c.on = false;
				addRipple(c.tx, c.ty, 1, false);
				burst("spark", c.tx, c.ty);
				if (c.arrive) { try { c.arrive(c); } catch {} }
				if (typeof o.onArrive === "function") { try { o.onArrive(c); } catch {} }
			}
		}
	};

	const updateRipples = (dt) => {
		for (let i = 0; i < rip.length; i++) {
			const r = rip[i];
			if (!r.on) continue;
			r.t += dt;
			if (r.t > 1.7) r.on = false;
		}
	};

	// ── 绘制 ──
	const hsla = (h, s, l, a) => "hsla(" + Math.round(h) + "," + Math.round(s) + "%," + Math.round(l) + "%," + (Math.round(a * 1000) / 1000) + ")";

	const drawWater = () => {
		ctx.globalCompositeOperation = "source-over";
		ctx.globalAlpha = 1;
		ctx.fillStyle = bgGrad || (S.dark ? SANC_WATER.dark.top : SANC_WATER.light.top);
		ctx.fillRect(0, 0, S.w, S.h);
		try {
			const g = ctx.createRadialGradient(S.w * 0.5, S.h * 0.46, 10, S.w * 0.5, S.h * 0.46, Math.max(S.w, S.h) * 0.62);
			g.addColorStop(0, hsla(S.hue, S.sat, S.dark ? 46 : 78, S.dark ? 0.2 : 0.3));
			g.addColorStop(1, hsla(S.hue, S.sat, S.dark ? 30 : 90, 0));
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, S.w, S.h);
		} catch {}
	};

	const drawShafts = (still) => {
		ctx.globalCompositeOperation = S.dark ? "lighter" : "soft-light";
		const bot = S.h * 0.96;
		for (let i = 0; i < shafts.length; i++) {
			const s = shafts[i];
			const sway = still ? 0 : Math.sin(S.t * s.sp + s.ph) * S.w * 0.04;
			const cx = S.w * s.x + sway;
			const wTop = S.w * s.wid * 0.55;
			const wBot = S.w * s.wid * 1.6;
			const dx = S.h * 0.22 + sway * 0.5;
			try {
				const g = ctx.createLinearGradient(cx, 0, cx + dx, bot);
				g.addColorStop(0, hsla(S.hue + (i - 2) * 8, S.sat, S.dark ? 62 : 72, (S.dark ? 0.2 : 0.55) * s.a));
				g.addColorStop(1, hsla(S.hue, S.sat, S.dark ? 50 : 70, 0));
				ctx.fillStyle = g;
			} catch { ctx.fillStyle = hsla(S.hue, S.sat, 60, 0.05); }
			ctx.beginPath();
			ctx.moveTo(cx - wTop, 0);
			ctx.lineTo(cx + wTop, 0);
			ctx.lineTo(cx + dx + wBot, bot);
			ctx.lineTo(cx + dx - wBot, bot);
			ctx.closePath();
			ctx.fill();
		}
		ctx.globalCompositeOperation = "source-over";
	};

	const redrawCaustics = () => {
		if (!off || !offCtx) return;
		const c = offCtx;
		c.setTransform(1, 0, 0, 1, 0, 0);
		c.globalCompositeOperation = "source-over";
		c.clearRect(0, 0, 256, 144);
		c.globalCompositeOperation = S.dark ? "lighter" : "source-over";
		c.lineCap = "round";
		const t = S.t;
		for (let i = 0; i < 16; i++) {
			const y0 = ((i + 0.5) / 16) * 144;
			const gold = i % 5 === 0;
			const hue = gold ? 44 : S.hue + (i % 4) * 14 - 14;
			c.strokeStyle = S.dark ? hsla(hue, 90, 66, 0.42) : hsla(gold ? 42 : 178 + (i % 3) * 6, 62, gold ? 58 : 52, 0.5);
			c.lineWidth = 0.9 + (i % 3) * 0.55;
			c.beginPath();
			c.moveTo(-10, y0 + Math.sin(t * 0.5 + i) * 10);
			c.quadraticCurveTo(128 + Math.sin(t * 0.7 + i * 1.3) * 60, y0 + Math.sin(t * 0.9 + i * 0.8) * 18, 266, y0 + Math.cos(t * 0.6 + i * 1.7) * 10);
			c.stroke();
		}
		for (let j = 0; j < 9; j++) {
			const x = 128 + Math.sin(t * 0.4 + j * 2.1) * 100;
			const y = 72 + Math.cos(t * 0.5 + j * 1.7) * 50;
			try {
				const g = c.createRadialGradient(x, y, 0, x, y, 9);
				g.addColorStop(0, S.dark ? hsla(S.hue + 20, 100, 78, 0.55) : hsla(176, 70, 58, 0.5));
				g.addColorStop(1, S.dark ? hsla(S.hue, 100, 60, 0) : hsla(176, 70, 58, 0));
				c.fillStyle = g;
				c.beginPath();
				c.arc(x, y, 9, 0, 6.2832);
				c.fill();
			} catch {}
		}
		c.globalCompositeOperation = "source-over";
	};

	const blitCaustics = () => {
		if (!off) return;
		ctx.globalCompositeOperation = S.dark ? "screen" : "multiply";
		ctx.globalAlpha = S.dark ? 0.62 : 0.55;
		try { ctx.drawImage(off, 0, 0, S.w, S.h); } catch {}
		ctx.globalAlpha = 1;
		ctx.globalCompositeOperation = "source-over";
	};

	const drawMotes = (still) => {
		const n = S.quality >= 2 ? SANC_MOTES : S.quality === 1 ? 28 : 16;
		ctx.globalCompositeOperation = S.dark ? "lighter" : "source-over";
		for (let i = 0; i < n; i++) {
			const m = motes[i];
			let x = m.bx * S.w + (still ? 0 : Math.sin(S.t * m.sp + m.ph) * m.amp);
			let y = m.by * S.h + (still ? 0 : Math.cos(S.t * m.sp * 0.8 + m.ph) * m.amp * 0.7);
			if (!still) {
				for (let r = 0; r < rip.length; r++) {
					const rp = rip[r];
					if (!rp.on) continue;
					const rad = sancEase(rp.t / 1.5) * (rp.big ? 260 : 190);
					const dx = x - rp.x;
					const dy = y - rp.y;
					const d = Math.sqrt(dx * dx + dy * dy) || 1;
					const gap = Math.abs(d - rad);
					if (gap < 18) {
						const push = (1 - gap / 18) * rp.str * 9 * Math.max(0, 1 - rp.t / 1.5);
						x += (dx / d) * push;
						y += (dy / d) * push;
					}
				}
			}
			const tw = 0.4 + 0.5 * (0.5 + 0.5 * Math.sin(S.t * 1.6 + m.ph * 3));
			ctx.fillStyle = S.dark ? hsla(S.hue + 24, 90, 76, tw * 0.8) : hsla(S.hue, 60, 100, tw * 0.9);
			ctx.beginPath();
			ctx.arc(x, y, m.r, 0, 6.2832);
			ctx.fill();
			if (!S.dark && m.r > 1.9) {
				ctx.strokeStyle = hsla(S.hue, 50, 60, 0.28);
				ctx.lineWidth = 0.7;
				ctx.stroke();
			}
		}
		ctx.globalCompositeOperation = "source-over";
	};

	const traceBody = (k, dx, dy) => {
		const sp = k.spine;
		const n = SANC_JOINTS;
		const half = k.seg * 0.62 * (0.72 + k.depth * 0.28);
		const L = [];
		const R = [];
		for (let i = 0; i < n; i++) {
			const a = sp[Math.max(0, i - 1)];
			const b = sp[Math.min(n - 1, i + 1)];
			let nx = -(b.y - a.y);
			let ny = b.x - a.x;
			const len = Math.sqrt(nx * nx + ny * ny) || 1;
			nx /= len; ny /= len;
			const wd = half * SANC_BODY[i];
			L.push({ x: sp[i].x + nx * wd + dx, y: sp[i].y + ny * wd + dy });
			R.push({ x: sp[i].x - nx * wd + dx, y: sp[i].y - ny * wd + dy });
		}
		const hx = sp[0].x + Math.cos(k.ang[0]) * k.seg * 0.55 + dx;
		const hy = sp[0].y + Math.sin(k.ang[0]) * k.seg * 0.55 + dy;
		ctx.beginPath();
		ctx.moveTo(hx, hy);
		for (let i = 0; i < n - 1; i++) {
			ctx.quadraticCurveTo(L[i].x, L[i].y, (L[i].x + L[i + 1].x) / 2, (L[i].y + L[i + 1].y) / 2);
		}
		ctx.lineTo(L[n - 1].x, L[n - 1].y);
		ctx.lineTo(R[n - 1].x, R[n - 1].y);
		for (let i = n - 2; i >= 0; i--) {
			ctx.quadraticCurveTo(R[i + 1].x, R[i + 1].y, (R[i].x + R[i + 1].x) / 2, (R[i].y + R[i + 1].y) / 2);
		}
		ctx.quadraticCurveTo(R[0].x, R[0].y, hx, hy);
		ctx.closePath();
	};

	// 中央容器 / 通道弧线所在的椭圆：>=1 表示在区外；区内越靠中心越小（0.25 起），用来淡化经过的锦鲤
	const koiShield = (x, y) => {
		const dx = (x - S.w * 0.5) / Math.max(1, S.w * 0.22);
		const dy = (y - S.h * 0.5) / Math.max(1, S.h * 0.34);
		const d2 = dx * dx + dy * dy;
		return d2 >= 1 ? 1 : 0.25 + 0.75 * d2;
	};

	const drawKoi = (k, idx) => {
		const sp = k.spine;
		const mid = sp[Math.min(3, SANC_JOINTS - 1)];
		const alpha = (0.55 + k.depth * 0.4) * (S.dark ? 1 : 0.8) * koiShield(mid.x, mid.y);
		const last = sp[SANC_JOINTS - 1];
		const tailAng = k.ang[SANC_JOINTS - 1] + Math.PI;
		const fl = k.seg * (2.4 + k.depth * 0.5);
		const sway = Math.sin(S.t * 3 + k.ph) * 0.38;
		const leaderHue = idx === 0 ? S.hue : SANC_KOI_DARK[idx];

		// 柔影（仅浅色 / 高质量档）
		if (!S.dark && S.quality >= 1) {
			ctx.globalAlpha = 0.1 * k.depth * koiShield(mid.x, mid.y);
			ctx.fillStyle = "#2a6a82";
			traceBody(k, 7 * k.depth, 11 * k.depth);
			ctx.fill();
		}
		ctx.globalAlpha = alpha;
		const pal = SANC_KOI_LIGHT[idx % SANC_KOI_LIGHT.length];

		// 尾鳍（分叉飘带）
		ctx.beginPath();
		ctx.moveTo(last.x, last.y);
		ctx.quadraticCurveTo(last.x + Math.cos(tailAng + sway + 0.28) * fl * 0.9, last.y + Math.sin(tailAng + sway + 0.28) * fl * 0.9, last.x + Math.cos(tailAng + sway + 0.62) * fl, last.y + Math.sin(tailAng + sway + 0.62) * fl);
		ctx.quadraticCurveTo(last.x + Math.cos(tailAng + sway + 0.2) * fl * 0.5, last.y + Math.sin(tailAng + sway + 0.2) * fl * 0.5, last.x + Math.cos(tailAng + sway * 0.6) * fl * 0.58, last.y + Math.sin(tailAng + sway * 0.6) * fl * 0.58);
		ctx.quadraticCurveTo(last.x + Math.cos(tailAng + sway - 0.2) * fl * 0.5, last.y + Math.sin(tailAng + sway - 0.2) * fl * 0.5, last.x + Math.cos(tailAng + sway - 0.62) * fl, last.y + Math.sin(tailAng + sway - 0.62) * fl);
		ctx.quadraticCurveTo(last.x + Math.cos(tailAng + sway - 0.28) * fl * 0.9, last.y + Math.sin(tailAng + sway - 0.28) * fl * 0.9, last.x, last.y);
		ctx.closePath();
		ctx.fillStyle = S.dark ? hsla(leaderHue, 90, 62, 0.16) : pal.fin;
		ctx.fill();

		// 胸鳍
		if (typeof ctx.ellipse === "function") {
			for (let side = -1; side <= 1; side += 2) {
				const j = sp[2];
				const flutter = Math.sin(S.t * 3.2 + k.ph + side) * 0.35;
				ctx.beginPath();
				ctx.ellipse(j.x + Math.cos(k.ang[2] + side * 1.5) * k.seg * 0.5, j.y + Math.sin(k.ang[2] + side * 1.5) * k.seg * 0.5, k.seg * 0.78, k.seg * 0.26, k.ang[2] + side * (0.9 + flutter), 0, 6.2832);
				ctx.fillStyle = S.dark ? hsla(leaderHue, 90, 62, 0.2) : pal.fin;
				ctx.fill();
			}
		}

		// 躯干
		traceBody(k, 0, 0);
		if (S.dark) {
			ctx.fillStyle = hsla(leaderHue, 90, 58, 0.16);
			ctx.fill();
			ctx.strokeStyle = hsla(leaderHue, 100, 72, 0.55);
			ctx.lineWidth = 1;
			ctx.stroke();
			if (S.quality >= 1) {
				for (let j = 1; j < SANC_JOINTS - 1; j++) {
					ctx.fillStyle = hsla(leaderHue + 24, 100, 76, 0.1);
					ctx.beginPath();
					ctx.arc(sp[j].x, sp[j].y, 6, 0, 6.2832);
					ctx.fill();
					ctx.fillStyle = hsla(leaderHue + 24, 100, 80, 0.9);
					ctx.beginPath();
					ctx.arc(sp[j].x, sp[j].y, 1.2 + (j % 3) * 0.5, 0, 6.2832);
					ctx.fill();
				}
			}
		} else {
			ctx.fillStyle = pal.body;
			ctx.fill();
			ctx.fillStyle = pal.patch;
			for (let j = 1; j < SANC_JOINTS - 2; j += 2) {
				ctx.beginPath();
				ctx.arc(sp[j].x, sp[j].y, k.seg * 0.3 * SANC_BODY[j] * 1.5, 0, 6.2832);
				ctx.fill();
			}
		}
		// 眼睛
		const ex = sp[0].x + Math.cos(k.ang[0] + 0.9) * k.seg * 0.32;
		const ey = sp[0].y + Math.sin(k.ang[0] + 0.9) * k.seg * 0.32;
		ctx.fillStyle = S.dark ? hsla(leaderHue, 100, 90, 0.95) : "#243044";
		ctx.beginPath();
		ctx.arc(ex, ey, Math.max(1, k.seg * 0.09), 0, 6.2832);
		ctx.fill();
	};

	const drawRipples = () => {
		ctx.globalCompositeOperation = S.dark ? "lighter" : "source-over";
		for (let i = 0; i < rip.length; i++) {
			const r = rip[i];
			if (!r.on) continue;
			for (let ring = 0; ring < 3; ring++) {
				const lt = r.t - ring * 0.09;
				if (lt <= 0) continue;
				const u = clampNum(lt / 1.4, 0, 1);
				const rad = sancEase(u) * (r.big ? 230 : 160) * (1 - ring * 0.18);
				const a = (1 - u) * 0.5 * r.str * (1 - ring * 0.22);
				ctx.strokeStyle = S.dark ? hsla(S.hue + 10, 100, 72, a) : "rgba(255,255,255," + (a * 1.4).toFixed(3) + ")";
				ctx.lineWidth = 1.6 - ring * 0.35;
				ctx.beginPath();
				if (typeof ctx.ellipse === "function") ctx.ellipse(r.x, r.y, rad, rad * 0.74, 0, 0, 6.2832);
				else ctx.arc(r.x, r.y, rad, 0, 6.2832);
				ctx.stroke();
				if (!S.dark && ring === 0) {
					ctx.strokeStyle = hsla(S.hue, 50, 50, a * 0.5);
					ctx.lineWidth = 0.7;
					ctx.stroke();
				}
			}
		}
		ctx.globalCompositeOperation = "source-over";
	};

	const drawParticles = () => {
		for (let i = 0; i < SANC_POOL; i++) {
			const p = pool[i];
			if (!p.on) continue;
			const u = p.life / p.max;
			const fade = Math.pow(1 - u, 1.1);
			ctx.globalCompositeOperation = S.dark || p.kind === "fly" || p.kind === "ember" ? "lighter" : "source-over";
			if (p.kind === "heart") {
				ctx.fillStyle = hsla(p.hue, 88, 64, fade * 0.92);
				sancHeart(ctx, p.x, p.y, p.size * (0.7 + 0.5 * sancEase(u * 3)));
				ctx.fill();
			} else if (p.kind === "bubble") {
				ctx.strokeStyle = hsla(S.hue + 20, 80, S.dark ? 80 : 58, fade * 0.7);
				ctx.lineWidth = 1;
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.size, 0, 6.2832);
				ctx.stroke();
				ctx.fillStyle = "rgba(255,255,255," + (fade * 0.5).toFixed(3) + ")";
				ctx.beginPath();
				ctx.arc(p.x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.28, 0, 6.2832);
				ctx.fill();
			} else if (p.kind === "crumb") {
				ctx.fillStyle = hsla(p.hue, 92, 58, 0.5 + fade * 0.5);
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.size, 0, 6.2832);
				ctx.fill();
			} else if (p.kind === "star") {
				ctx.fillStyle = hsla(p.hue, 96, 68, fade);
				ctx.beginPath();
				for (let a = 0; a < 8; a++) {
					const rr = a % 2 === 0 ? p.size : p.size * 0.38;
					const an = p.rot + (a / 8) * 6.2832;
					if (a === 0) ctx.moveTo(p.x + Math.cos(an) * rr, p.y + Math.sin(an) * rr);
					else ctx.lineTo(p.x + Math.cos(an) * rr, p.y + Math.sin(an) * rr);
				}
				ctx.closePath();
				ctx.fill();
			} else if (p.kind === "ring") {
				ctx.strokeStyle = hsla(p.hue, 92, S.dark ? 70 : 52, fade * 0.7);
				ctx.lineWidth = 2 * fade + 0.4;
				ctx.beginPath();
				ctx.arc(p.x, p.y, Math.max(0.5, p.size), 0, 6.2832);
				ctx.stroke();
			} else if (p.kind === "note") {
				ctx.fillStyle = hsla(p.hue, 80, S.dark ? 72 : 52, fade);
				ctx.font = "700 " + Math.round(p.size) + "px serif";
				ctx.fillText(p.rot ? "♫" : "♪", p.x, p.y);
			} else if (p.kind === "fly") {
				const tw = 0.5 + 0.5 * Math.sin(p.life * 5 + p.p1);
				ctx.fillStyle = hsla(p.hue, 96, 70, fade * (0.35 + tw * 0.65));
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.size * (0.7 + tw * 0.5), 0, 6.2832);
				ctx.fill();
			} else if (p.kind === "ember") {
				ctx.fillStyle = hsla(p.hue, 96, 60, fade);
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.size * fade + 0.4, 0, 6.2832);
				ctx.fill();
			}
		}
		ctx.globalCompositeOperation = "source-over";
	};

	const drawComets = () => {
		ctx.globalCompositeOperation = "lighter";
		for (let i = 0; i < comets.length; i++) {
			const c = comets[i];
			if (!c.on || !c.count) continue;
			for (let k = 0; k < c.count; k++) {
				const idx = (c.head - 1 - k + c.trail.length * 2) % c.trail.length;
				const f = 1 - k / c.trail.length;
				ctx.globalAlpha = f * f * 0.8;
				ctx.fillStyle = c.color;
				ctx.beginPath();
				ctx.arc(c.trail[idx].x, c.trail[idx].y, 1 + f * 4.6, 0, 6.2832);
				ctx.fill();
			}
		}
		ctx.globalAlpha = 1;
		ctx.globalCompositeOperation = "source-over";
	};

	const renderFrame = (still) => {
		ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
		drawWater();
		if (still) {
			redrawCaustics();
			drawShafts(true);
			blitCaustics();
			drawMotes(true);
			return;
		}
		drawShafts(false);
		const every = S.quality >= 2 ? 2 : 4;
		if (S.quality > 0 && S.frame % every === 0) redrawCaustics();
		if (S.quality > 0) blitCaustics();
		drawMotes(false);
		const order = koi.slice().sort((a, b) => a.depth - b.depth);
		const keep = S.quality === 0 ? 2 : koi.length;
		for (let i = 0; i < order.length && i < keep; i++) drawKoi(order[i], koi.indexOf(order[i]));
		ctx.globalAlpha = 1;
		drawRipples();
		drawParticles();
		drawComets();
	};

	const advance = (dtSec) => {
		const dt = clampNum(dtSec, 0, 0.1);
		S.t += dt;
		S.frame += 1;
		const k = 1 - Math.exp(-dt * 2.6);
		S.hue += (S.target.h - S.hue) * k;
		S.sat += (S.target.s - S.sat) * k;
		S.lig += (S.target.l - S.lig) * k;
		updateKoi(dt);
		updateParticles(dt);
		updateComets(dt);
		updateRipples(dt);
	};

	const govern = (dtMs) => {
		S.dtAvg = S.dtAvg * 0.9 + dtMs * 0.1;
		if (S.dtAvg > 22) {
			S.slow += 1;
			S.fast = 0;
			if (S.slow > 24 && S.quality > 0) { S.quality -= 1; S.slow = 0; S.dtAvg = 16; }
		} else {
			S.slow = Math.max(0, S.slow - 1);
			if (S.dtAvg < 15) {
				S.fast += 1;
				if (S.fast > 600 && S.quality < 2) { S.quality += 1; S.fast = 0; }
			}
		}
	};

	const hasRaf = () => typeof requestAnimationFrame === "function";
	const loop = (now) => {
		S.raf = 0;
		if (!S.running || S.destroyed) return;
		const t = Number(now) || (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
		const dtMs = S.last ? clampNum(t - S.last, 0, 100) : 16;
		S.last = t;
		govern(dtMs);
		advance(dtMs / 1000);
		renderFrame(false);
		if (S.running && hasRaf()) S.raf = requestAnimationFrame(loop);
	};

	const api = {
		resize(w, h, dpr) {
			S.w = Math.max(1, Math.round(Number(w) || 1));
			S.h = Math.max(1, Math.round(Number(h) || 1));
			S.dpr = clampNum(Number(dpr) || 1, 1, 1.5);
			canvas.width = Math.round(S.w * S.dpr);
			canvas.height = Math.round(S.h * S.dpr);
			rebuildBg();
			for (let i = 0; i < koi.length; i++) koi[i].placed = false;
			if (!S.running || S.reduced) renderFrame(true);
		},
		setDark(v) {
			const next = !!v;
			if (next === S.dark) return;
			S.dark = next;
			rebuildBg();
			if (!S.running || S.reduced) renderFrame(true);
		},
		setReduced(v) {
			S.reduced = !!v;
			if (S.reduced) { api.pause(); renderFrame(true); } else if (S.wantRun) api.start();
		},
		setEmotion(emotion) {
			S.target = emotionPalette(emotion);
			if (!S.running) {
				S.hue = S.target.h; S.sat = S.target.s; S.lig = S.target.l;
				if (S.w) renderFrame(true);
			}
		},
		pointer(x, y, active) {
			S.pActive = !!active;
			if (!active) return;
			S.px = x; S.py = y;
			const dx = x - S.wx;
			const dy = y - S.wy;
			if (dx * dx + dy * dy >= SANC_WAKE_STEP * SANC_WAKE_STEP) {
				S.wx = x; S.wy = y;
				addRipple(x, y, 0.32, false);
			}
		},
		splash(x, y) {
			addRipple(x, y, 1, false);
			addRipple(x, y, 0.6, true);
			scatter(x, y);
			for (let i = 0; i < 5; i++) {
				const p = spawn("bubble");
				if (!p) break;
				p.x = x + (rng() - 0.5) * 30; p.y = y + (rng() - 0.5) * 12; p.vx = (rng() - 0.5) * 36; p.vy = -(20 + rng() * 40); p.max = 1.2 + rng() * 0.8; p.size = 2 + rng() * 3;
			}
		},
		ripple: (x, y, strength) => addRipple(x, y, strength, false),
		burst: burst,
		comet: comet,
		scatter: scatter,
		start() {
			S.wantRun = true;
			if (S.running || S.destroyed || S.reduced || !hasRaf()) return;
			S.running = true;
			S.last = 0;
			S.raf = requestAnimationFrame(loop);
		},
		pause() {
			S.running = false;
			if (S.raf && typeof cancelAnimationFrame === "function") { try { cancelAnimationFrame(S.raf); } catch {} }
			S.raf = 0;
		},
		step(dtMs) {
			const d = clampNum(Number(dtMs) || 16, 1, 100);
			govern(d);
			advance(d / 1000);
			renderFrame(false);
		},
		still() { renderFrame(true); },
		stats() {
			let live = 0;
			for (let i = 0; i < SANC_POOL; i++) if (pool[i].on) live += 1;
			let rp = 0;
			for (let i = 0; i < rip.length; i++) if (rip[i].on) rp += 1;
			let cm = 0;
			for (let i = 0; i < comets.length; i++) if (comets[i].on) cm += 1;
			return { quality: S.quality, particles: live, ripples: rp, comets: cm, frames: S.frame, koi: koi.length, motes: motes.length, dark: S.dark, hue: Math.round(S.hue), dpr: S.dpr };
		},
		destroy() {
			S.destroyed = true;
			api.pause();
		},
	};
	return api;
}

// 画布组件：只负责生命周期（尺寸 / 主题 / 可见性 / 减弱动态）；所有绘制在引擎内，rAF 内零 DOM 读取。
function SanctuaryCanvas(props) {
	const canvasRef = useRef(null);
	const arriveRef = useRef(null);
	const emotion = props && props.emotion ? props.emotion : "neutral";
	const apiRef = props && props.apiRef ? props.apiRef : null;
	arriveRef.current = props && typeof props.onArrive === "function" ? props.onArrive : null;

	useEffect(() => {
		const el = canvasRef.current;
		if (!el || typeof el.getContext !== "function") return undefined;
		const engine = createSanctuaryEngine(el, {
			dark: stageIsDark(),
			reduced: prefersReducedMotion(),
			onArrive: (c) => { if (arriveRef.current) arriveRef.current(c); },
		});
		if (!engine) return undefined;
		if (apiRef) apiRef.current = engine;
		engine.setEmotion(emotion);

		const measure = () => {
			try {
				const w = el.clientWidth || (el.parentNode && el.parentNode.clientWidth) || 0;
				const hh = el.clientHeight || (el.parentNode && el.parentNode.clientHeight) || 0;
				if (w > 0 && hh > 0) engine.resize(w, hh, typeof window !== "undefined" ? window.devicePixelRatio : 1);
			} catch {}
		};
		measure();
		engine.start();

		let ro = null;
		const onWinResize = () => measure();
		if (typeof ResizeObserver !== "undefined") {
			try { ro = new ResizeObserver(() => measure()); ro.observe(el); } catch { ro = null; }
		}
		if (!ro && typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("resize", onWinResize);

		let mo = null;
		const syncTheme = () => engine.setDark(stageIsDark());
		if (typeof MutationObserver !== "undefined" && typeof document !== "undefined" && document.documentElement) {
			try { mo = new MutationObserver(syncTheme); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] }); } catch { mo = null; }
		}
		let mqDark = null;
		let mqMotion = null;
		const onMotion = () => engine.setReduced(prefersReducedMotion());
		if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
			try {
				mqDark = window.matchMedia("(prefers-color-scheme: dark)");
				mqMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
				if (mqDark && typeof mqDark.addEventListener === "function") mqDark.addEventListener("change", syncTheme);
				if (mqMotion && typeof mqMotion.addEventListener === "function") mqMotion.addEventListener("change", onMotion);
			} catch {}
		}
		const onVis = () => {
			if (typeof document === "undefined") return;
			if (document.visibilityState === "hidden") engine.pause();
			else engine.start();
		};
		if (typeof document !== "undefined" && typeof document.addEventListener === "function") document.addEventListener("visibilitychange", onVis);

		return () => {
			engine.destroy();
			if (apiRef && apiRef.current === engine) apiRef.current = null;
			if (ro) { try { ro.disconnect(); } catch {} }
			else if (typeof window !== "undefined" && typeof window.removeEventListener === "function") window.removeEventListener("resize", onWinResize);
			if (mo) { try { mo.disconnect(); } catch {} }
			try {
				if (mqDark && typeof mqDark.removeEventListener === "function") mqDark.removeEventListener("change", syncTheme);
				if (mqMotion && typeof mqMotion.removeEventListener === "function") mqMotion.removeEventListener("change", onMotion);
			} catch {}
			if (typeof document !== "undefined" && typeof document.removeEventListener === "function") document.removeEventListener("visibilitychange", onVis);
		};
	}, []);

	useEffect(() => {
		const eng = apiRef && apiRef.current;
		if (eng && typeof eng.setEmotion === "function") eng.setEmotion(emotion);
		return undefined;
	}, [emotion]);

	return h("canvas", { ref: canvasRef, className: "fy-world-canvas", "aria-hidden": "true" });
}

__test.createHydroSynth = createHydroSynth;
__test.createSanctuaryEngine = createSanctuaryEngine;
__test.SanctuaryCanvas = SanctuaryCanvas;
