// ===== Galaxy Canvas (全视口 Canvas 2D 星海 + 静态 SVG 降级) =====
// 渲染：120 颗视差星尘、引力场导引、5 种星体形态、3 级语义 LOD、突触脉冲、溯源激光、搜索瞄准镜。
// 交互：拖拽平移（带惯性）/ 滚轮指针缩放 / 拖星牵动星座 / 悬停聚焦 / 点击飞行。
// 无 Canvas 或开启减弱动态时，整体退化为可交互的 SVG 星图（所有路径命令都带空格）。

const GAL_LOD_MACRO = 0.65;
const GAL_LOD_MICRO = 1.45;

function galCanvasCapable() {
	if (typeof window === "undefined" || typeof document === "undefined") return false;
	if (typeof window.requestAnimationFrame !== "function") return false;
	if (typeof document.createElement !== "function") return false;
	return !prefersReducedMotion();
}

function galClip(text, n) {
	const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
	return t.length > n ? t.slice(0, n) + "…" : t;
}

function galRgba(hex, alpha) {
	const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
	if (!m) return "rgba(148,163,184," + alpha + ")";
	const v = parseInt(m[1], 16);
	return "rgba(" + ((v >> 16) & 255) + "," + ((v >> 8) & 255) + "," + (v & 255) + "," + Math.round(clampNum(alpha, 0, 1) * 1000) / 1000 + ")";
}

function galPalette(dark) {
	return dark
		? {
			dark: true, topic: "#7aa7ff", topicCore: "#e6efff", fact: "#f5b73b", factCore: "#fff1c9", entity: "#7be8ff",
			dreamA: "#c4b5fd", dreamB: "#5eead4", laserA: "#22d3ee", laserB: "#fbbf24", amber: "#f5b73b", coral: "#ff6b6b",
			text: "#e8eefc", textDim: "rgba(190,205,235,.62)", halo: "rgba(6,10,20,.82)", ring: "rgba(150,180,255,.22)", edge: "#7aa7ff",
			mote: "#cfe0ff", select: "#ffffff", okay: "#2ee59d",
		}
		: {
			dark: false, topic: "#2f5be7", topicCore: "#ffffff", fact: "#c77a00", factCore: "#fff3d6", entity: "#0e8aa8",
			dreamA: "#7c3aed", dreamB: "#0d9488", laserA: "#0891b2", laserB: "#d97706", amber: "#c77a00", coral: "#d94848",
			text: "#14213d", textDim: "rgba(30,50,90,.62)", halo: "rgba(244,247,252,.9)", ring: "rgba(47,91,231,.22)", edge: "#3b6cf6",
			mote: "#5b7bd9", select: "#14213d", okay: "#0f9d6c",
		};
}

function galThemeIsDark(wrap) {
	try {
		if (wrap && typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
			const v = String(window.getComputedStyle(wrap).getPropertyValue("--mu-dark") || "").trim();
			if (v === "1") return true;
			if (v === "0") return false;
		}
		if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
			return !!window.matchMedia("(prefers-color-scheme: dark)").matches;
		}
	} catch {}
	return true;
}

function galMakeMotes(count) {
	const out = [];
	for (let i = 0; i < count; i++) {
		out.push({
			u: galUnit("mote", i * 3), v: galUnit("mote", i * 3 + 1), depth: i % 2,
			size: 0.5 + galUnit("mote", i * 3 + 2) * 1.5, phase: galUnit("mote-ph", i) * Math.PI * 2,
		});
	}
	return out;
}

function galGlow(ctx, x, y, rad, color, alpha) {
	const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
	g.addColorStop(0, galRgba(color, alpha));
	g.addColorStop(0.55, galRgba(color, alpha * 0.32));
	g.addColorStop(1, galRgba(color, 0));
	ctx.fillStyle = g;
	ctx.beginPath();
	ctx.arc(x, y, rad, 0, Math.PI * 2);
	ctx.fill();
}

function galPolygon(ctx, x, y, rad, sides, rot) {
	ctx.beginPath();
	for (let i = 0; i < sides; i++) {
		const a = rot + (i * Math.PI * 2) / sides;
		const px = x + Math.cos(a) * rad;
		const py = y + Math.sin(a) * rad;
		if (i === 0) ctx.moveTo(px, py);
		else ctx.lineTo(px, py);
	}
	ctx.closePath();
}

function galPlatformColor(n, pal) {
	const meta = MEM_PLATFORMS[n.plat] || MEM_PLATFORMS.misc;
	return pal.dark ? meta.dark : meta.light;
}

function galDrawStar(ctx, n, st, pal, alpha, z) {
	const re = Math.max(n.r, 3.6 / z);
	const x = n.x;
	const y = n.y;
	const t = st.time;
	const px = 1 / z;
	const add = pal.dark;
	ctx.save();
	ctx.globalAlpha = alpha;
	if (n.kind === "topic") {
		ctx.globalCompositeOperation = add ? "lighter" : "source-over";
		galGlow(ctx, x, y, re * 3.6, pal.topic, add ? 0.34 : 0.2);
		galGlow(ctx, x, y, re * 2.1, pal.topic, add ? 0.42 : 0.26);
		ctx.globalCompositeOperation = "source-over";
		const g = ctx.createRadialGradient(x - re * 0.2, y - re * 0.25, 0, x, y, re * 0.78);
		g.addColorStop(0, pal.topicCore);
		g.addColorStop(0.5, pal.topic);
		g.addColorStop(1, galRgba(pal.topic, 0.9));
		ctx.fillStyle = g;
		ctx.beginPath();
		ctx.arc(x, y, re * 0.66, 0, Math.PI * 2);
		ctx.fill();
		ctx.strokeStyle = galRgba(pal.topic, 0.6);
		ctx.lineWidth = 1.1 * px;
		ctx.setLineDash([4 * px, 5 * px]);
		ctx.lineDashOffset = -t * 9 * px;
		ctx.beginPath();
		ctx.arc(x, y, re * 1.55, 0, Math.PI * 2);
		ctx.stroke();
		ctx.setLineDash([]);
		const sa = t * 0.55 + galUnit(n.id, "sat") * 6.28;
		ctx.fillStyle = pal.topicCore;
		ctx.beginPath();
		ctx.arc(x + Math.cos(sa) * re * 1.55, y + Math.sin(sa) * re * 1.55, 1.7 * px, 0, Math.PI * 2);
		ctx.fill();
	} else if (n.kind === "episode") {
		const col = galPlatformColor(n, pal);
		ctx.globalCompositeOperation = add ? "lighter" : "source-over";
		galGlow(ctx, x, y, re * 2.8, col, add ? 0.4 : 0.24);
		ctx.globalCompositeOperation = "source-over";
		const g = ctx.createRadialGradient(x - re * 0.3, y - re * 0.35, 0, x, y, re);
		g.addColorStop(0, "#ffffff");
		g.addColorStop(0.38, col);
		g.addColorStop(1, galRgba(col, 0.92));
		ctx.fillStyle = g;
		ctx.beginPath();
		ctx.arc(x, y, re, 0, Math.PI * 2);
		ctx.fill();
		ctx.strokeStyle = add ? "rgba(255,255,255,.42)" : "rgba(255,255,255,.9)";
		ctx.lineWidth = 0.9 * px;
		ctx.stroke();
		const weak = n.strength != null && Number(n.strength) < 0.6;
		if (n.due || weak) {
			const phase = (t * 0.85 + galUnit(n.id, "pulse")) % 1;
			const tone = Number(n.strength) < 0.35 ? pal.coral : pal.amber;
			ctx.strokeStyle = galRgba(tone, (1 - phase) * 0.9);
			ctx.lineWidth = 1.7 * px;
			ctx.beginPath();
			ctx.arc(x, y, re * (1.35 + 1.9 * phase), 0, Math.PI * 2);
			ctx.stroke();
			ctx.strokeStyle = galRgba(tone, 0.55);
			ctx.lineWidth = 1.2 * px;
			ctx.beginPath();
			ctx.arc(x, y, re * 1.32, 0, Math.PI * 2);
			ctx.stroke();
		}
	} else if (n.kind === "fact") {
		ctx.globalCompositeOperation = add ? "lighter" : "source-over";
		galGlow(ctx, x, y, re * 3, pal.fact, add ? 0.38 : 0.22);
		ctx.globalCompositeOperation = "source-over";
		galPolygon(ctx, x, y, re * 1.25, 4, Math.PI / 4 + Math.PI / 4);
		const g = ctx.createLinearGradient(x - re, y - re, x + re, y + re);
		g.addColorStop(0, pal.factCore);
		g.addColorStop(0.5, pal.fact);
		g.addColorStop(1, galRgba(pal.fact, 0.82));
		ctx.fillStyle = g;
		ctx.fill();
		ctx.strokeStyle = galRgba("#ffffff", add ? 0.5 : 0.9);
		ctx.lineWidth = 0.9 * px;
		ctx.stroke();
		if (n.disputed) {
			ctx.strokeStyle = galRgba(pal.coral, 0.85);
			ctx.lineWidth = 1.1 * px;
			ctx.setLineDash([3 * px, 3 * px]);
			ctx.lineDashOffset = -t * 6 * px;
			galPolygon(ctx, x, y, re * 1.75, 4, Math.PI / 2);
			ctx.stroke();
			ctx.setLineDash([]);
		}
	} else if (n.kind === "entity") {
		ctx.globalCompositeOperation = add ? "lighter" : "source-over";
		galGlow(ctx, x, y, re * 2.8, pal.entity, add ? 0.36 : 0.2);
		ctx.globalCompositeOperation = "source-over";
		galPolygon(ctx, x, y, re * 1.2, 6, Math.PI / 6);
		ctx.fillStyle = galRgba(pal.entity, add ? 0.28 : 0.2);
		ctx.fill();
		ctx.strokeStyle = pal.entity;
		ctx.lineWidth = 1.6 * px;
		ctx.stroke();
		ctx.fillStyle = add ? "#e6fbff" : pal.entity;
		ctx.beginPath();
		ctx.arc(x, y, re * 0.32, 0, Math.PI * 2);
		ctx.fill();
	} else {
		ctx.globalCompositeOperation = add ? "lighter" : "source-over";
		const drift = Math.sin(t * 0.9 + galUnit(n.id, "dr") * 6.28) * re * 0.35;
		galGlow(ctx, x - drift, y, re * 3, pal.dreamA, add ? 0.34 : 0.2);
		galGlow(ctx, x + drift, y + re * 0.3, re * 2.6, pal.dreamB, add ? 0.3 : 0.18);
		ctx.globalCompositeOperation = "source-over";
		const g = ctx.createRadialGradient(x - re * 0.35, y - re * 0.4, re * 0.1, x, y, re);
		g.addColorStop(0, "#ffffff");
		g.addColorStop(0.35, pal.dreamA);
		g.addColorStop(1, pal.dreamB);
		ctx.fillStyle = g;
		ctx.beginPath();
		ctx.arc(x, y, re, 0, Math.PI * 2);
		ctx.fill();
		ctx.strokeStyle = "rgba(255,255,255,.88)";
		ctx.lineWidth = re * 0.16;
		ctx.lineCap = "round";
		ctx.beginPath();
		ctx.arc(x, y, re * 0.68, Math.PI * 1.08, Math.PI * 1.62);
		ctx.stroke();
	}
	ctx.restore();
}

function galEdgeStyle(kind, pal) {
	if (kind === "dream-prov") return { color: pal.dreamA, w: 1.5, dash: [1.5, 5], a: 0.55, glow: false };
	if (kind === "evidence") return { color: pal.fact, w: 1.1, dash: [5, 4], a: 0.4, glow: false };
	if (kind === "mentions") return { color: pal.entity, w: 1.1, dash: [3, 4], a: 0.4, glow: false };
	if (kind === "parent" || kind === "relates") return { color: pal.topic, w: 1.8, dash: null, a: 0.34, glow: true };
	return { color: pal.edge, w: 1.1, dash: null, a: 0.24, glow: false };
}

function galDrawGuides(ctx, st, pal, z, ramp) {
	const guides = st.guides;
	if (!guides) return;
	const px = 1 / z;
	ctx.save();
	ctx.globalAlpha = ramp;
	if (guides.field === "platforms") {
		for (const w of guides.wells) {
			const meta = MEM_PLATFORMS[w.key];
			const col = pal.dark ? meta.dark : meta.light;
			const g = ctx.createRadialGradient(w.x, w.y, 0, w.x, w.y, w.r * 1.35);
			g.addColorStop(0, galRgba(col, pal.dark ? 0.15 : 0.1));
			g.addColorStop(1, galRgba(col, 0));
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(w.x, w.y, w.r * 1.35, 0, Math.PI * 2);
			ctx.fill();
			ctx.strokeStyle = galRgba(col, 0.42);
			ctx.lineWidth = 1.1 * px;
			ctx.setLineDash([5 * px, 6 * px]);
			ctx.lineDashOffset = -st.time * 5 * px;
			ctx.beginPath();
			ctx.arc(w.x, w.y, w.r, w.angle + Math.PI - 1.15, w.angle + Math.PI + 1.15);
			ctx.stroke();
			ctx.beginPath();
			ctx.arc(w.x, w.y, w.r, w.angle - 1.15, w.angle + 1.15);
			ctx.stroke();
			ctx.setLineDash([]);
		}
	} else if (guides.field === "spiral") {
		ctx.strokeStyle = pal.ring;
		ctx.lineWidth = 1 * px;
		ctx.setLineDash([2 * px, 7 * px]);
		for (const rg of guides.rings) {
			ctx.beginPath();
			ctx.arc(0, 0, rg.r, 0, Math.PI * 2);
			ctx.stroke();
		}
		ctx.setLineDash([]);
		ctx.strokeStyle = galRgba(pal.topic, pal.dark ? 0.18 : 0.14);
		ctx.lineWidth = 1.4 * px;
		ctx.beginPath();
		for (let i = 0; i <= 160; i++) {
			const tt = i / 160;
			const rr = 46 + 330 * tt;
			const th = -Math.PI / 2 + Math.PI * 2 * 2.4 * tt;
			if (i === 0) ctx.moveTo(Math.cos(th) * rr, Math.sin(th) * rr);
			else ctx.lineTo(Math.cos(th) * rr, Math.sin(th) * rr);
		}
		ctx.stroke();
	} else if (guides.field === "ebbinghaus") {
		const b = guides.band;
		if (b) {
			const g = ctx.createRadialGradient(0, 0, b.r0, 0, 0, b.r1);
			g.addColorStop(0, galRgba(pal.amber, pal.dark ? 0.1 : 0.08));
			g.addColorStop(0.55, galRgba(pal.coral, pal.dark ? 0.09 : 0.07));
			g.addColorStop(1, galRgba(pal.coral, 0));
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(0, 0, b.r1, 0, Math.PI * 2);
			ctx.fill();
		}
		for (const rg of guides.rings) {
			ctx.strokeStyle = galRgba(rg.level >= 0.8 ? pal.okay : pal.amber, 0.5);
			ctx.lineWidth = 1.2 * px;
			ctx.setLineDash([6 * px, 6 * px]);
			ctx.lineDashOffset = st.time * 5 * px;
			ctx.beginPath();
			ctx.arc(0, 0, rg.r, 0, Math.PI * 2);
			ctx.stroke();
		}
		ctx.setLineDash([]);
	} else {
		const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 320);
		g.addColorStop(0, galRgba(pal.topic, pal.dark ? 0.1 : 0.07));
		g.addColorStop(1, galRgba(pal.topic, 0));
		ctx.fillStyle = g;
		ctx.beginPath();
		ctx.arc(0, 0, 320, 0, Math.PI * 2);
		ctx.fill();
	}
	ctx.restore();
}

function galGuideLabels(ctx, st, pal, vw, vh, ramp) {
	const guides = st.guides;
	if (!guides || ramp < 0.4) return;
	const cam = st.cam;
	ctx.save();
	ctx.globalAlpha = ramp;
	ctx.textAlign = "center";
	ctx.font = "600 11px system-ui, -apple-system, 'Segoe UI', sans-serif";
	ctx.fillStyle = pal.textDim;
	if (guides.field === "platforms") {
		for (const w of guides.wells) {
			const meta = MEM_PLATFORMS[w.key];
			const p = galToScreen(cam, vw, vh, w.x, w.y - w.r - 6);
			ctx.fillStyle = pal.dark ? meta.dark : meta.light;
			ctx.fillText(meta.label + " · " + meta.sense, p.x, p.y);
		}
	} else {
		for (const rg of guides.rings) {
			const p = galToScreen(cam, vw, vh, 0, -rg.r);
			ctx.fillStyle = rg.level != null ? (rg.level >= 0.8 ? pal.okay : pal.amber) : pal.textDim;
			ctx.fillText(rg.label, p.x, p.y - 5);
		}
	}
	ctx.restore();
}

function galFrame(st, nowMs) {
	const ctx = st.ctx;
	if (!ctx || !st.w || !st.h) return;
	let dt = st.last ? (nowMs - st.last) / 1000 : 0.016;
	st.last = nowMs;
	dt = clampNum(dt, 0.001, 0.05);
	st.time += dt;
	st.frame++;
	const sim = st.sim;
	const cam = st.cam;
	const w = st.w;
	const h = st.h;

	if (st.frame % 40 === 1) st.dark = galThemeIsDark(st.wrap);
	const pal = galPalette(st.dark);

	if (sim) {
		stepGalaxySim(sim, dt);
		if (st.follow) {
			const fn = sim.index.get(st.follow);
			if (fn) st.target = galFlyTarget(fn, w, h, st.target.zoom);
		} else if (st.autoFit && sim.nodes.length && st.frame % 12 === 0) {
			st.target = galFitCamera(sim, w, h, w < 720 ? 40 : 90);
		}
	}
	if (st.momentum && (Math.abs(st.momentum.x) > 2 || Math.abs(st.momentum.y) > 2) && !st.down) {
		cam.x += st.momentum.x * dt;
		cam.y += st.momentum.y * dt;
		st.target.x = cam.x;
		st.target.y = cam.y;
		const f = Math.exp(-dt * 3.4);
		st.momentum.x *= f;
		st.momentum.y *= f;
	}
	if (!st.down || !st.down.panning) stepCamera(cam, st.target, dt);

	const z = cam.zoom;
	const k = st.dpr;
	ctx.setTransform(k, 0, 0, k, 0, 0);
	ctx.clearRect(0, 0, w, h);

	// 视差星尘（2 层深度）
	ctx.fillStyle = pal.mote;
	for (const m of st.motes) {
		const par = m.depth ? 0.34 : 0.16;
		let sx = (m.u * w * 1.4 - cam.x * z * par) % (w * 1.4);
		let sy = (m.v * h * 1.4 - cam.y * z * par) % (h * 1.4);
		if (sx < 0) sx += w * 1.4;
		if (sy < 0) sy += h * 1.4;
		sx -= w * 0.2;
		sy -= h * 0.2;
		const tw = 0.45 + 0.55 * Math.sin(st.time * (0.7 + m.depth * 0.5) + m.phase);
		ctx.globalAlpha = (pal.dark ? 0.16 : 0.1) + tw * (pal.dark ? 0.5 : 0.28) * (m.depth ? 1 : 0.6);
		ctx.beginPath();
		ctx.arc(sx, sy, m.size * (m.depth ? 1.2 : 0.8), 0, Math.PI * 2);
		ctx.fill();
	}
	ctx.globalAlpha = 1;
	if (!sim || !sim.nodes.length) return;

	const ramp = galSmooth(sim.morphT);
	const focusId = st.hover || st.selected || "";
	const focusSet = st.focusSet;
	const dimTo = st.hover ? 0.15 : 0.4;
	const hasQuery = st.matches && st.matches.size > 0;
	const alphaOf = (n) => {
		let a = 1;
		if (focusId && focusSet && !focusSet.has(n.id)) a = dimTo;
		if (hasQuery) a = Math.min(a, st.matches.has(n.id) ? 1 : 0.2);
		return a;
	};

	ctx.setTransform(k * z, 0, 0, k * z, k * (w / 2 - cam.x * z), k * (h / 2 - cam.y * z));
	galDrawGuides(ctx, st, pal, z, ramp);

	// 边：二次贝塞尔
	const px = 1 / z;
	const nodes = sim.nodes;
	for (let li = 0; li < sim.links.length; li++) {
		const lk = sim.links[li];
		const a = nodes[lk.a];
		const b = nodes[lk.b];
		const sty = galEdgeStyle(lk.kind, pal);
		const lit = focusId && (a.id === focusId || b.id === focusId);
		let ea = Math.min(alphaOf(a), alphaOf(b));
		if (focusId && !lit) ea = Math.min(ea, dimTo * 0.6);
		const c = galEdgeControl(a.x, a.y, b.x, b.y, a.id + ">" + b.id);
		ctx.save();
		ctx.globalAlpha = ea * (lit ? 1 : 1);
		if (lk.kind === "dream-prov") {
			const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
			g.addColorStop(0, galRgba(pal.dreamA, lit ? 0.95 : sty.a));
			g.addColorStop(1, galRgba(pal.dreamB, lit ? 0.95 : sty.a));
			ctx.strokeStyle = g;
			ctx.lineCap = "round";
		} else {
			ctx.strokeStyle = galRgba(sty.color, lit ? 0.9 : sty.a);
		}
		ctx.lineWidth = (lit ? sty.w * 1.5 : sty.w) * px;
		if (sty.dash) ctx.setLineDash([sty.dash[0] * px, sty.dash[1] * px]);
		if (lit && pal.dark) ctx.globalCompositeOperation = "lighter";
		ctx.beginPath();
		ctx.moveTo(a.x, a.y);
		ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
		ctx.stroke();
		ctx.restore();
	}

	// 突触脉冲：焦点星体的每条边上流动的光包
	if (focusId) {
		const f = sim.index.get(focusId);
		if (f) {
			ctx.save();
			if (pal.dark) ctx.globalCompositeOperation = "lighter";
			for (const li of st.nodeLinks[f.idx] || []) {
				const lk = sim.links[li];
				const a = nodes[lk.a];
				const b = nodes[lk.b];
				const c = galEdgeControl(a.x, a.y, b.x, b.y, a.id + ">" + b.id);
				for (let q = 0; q < 2; q++) {
					const tt = (st.time * 0.5 + q * 0.5 + li * 0.137) % 1;
					const p = galBezierPoint(a.x, a.y, c.x, c.y, b.x, b.y, lk.a === f.idx ? tt : 1 - tt);
					galGlow(ctx, p.x, p.y, 8 * px, pal.laserA, 0.85);
					ctx.fillStyle = "#ffffff";
					ctx.globalAlpha = 0.95;
					ctx.beginPath();
					ctx.arc(p.x, p.y, 1.7 * px, 0, Math.PI * 2);
					ctx.fill();
					ctx.globalAlpha = 1;
				}
			}
			ctx.restore();
		}
	}

	// 溯源激光：选中星 → 全部关联溯源星体（青 → 金双色渐变，流动虚线）
	const sel = st.selected ? sim.index.get(st.selected) : null;
	if (sel) {
		ctx.save();
		ctx.lineCap = "round";
		for (const tid of st.laserTargets) {
			const b = sim.index.get(tid);
			if (!b) continue;
			const g = ctx.createLinearGradient(sel.x, sel.y, b.x, b.y);
			g.addColorStop(0, pal.laserA);
			g.addColorStop(1, pal.laserB);
			ctx.globalAlpha = 0.2;
			ctx.strokeStyle = g;
			ctx.lineWidth = 6 * px;
			ctx.beginPath();
			ctx.moveTo(sel.x, sel.y);
			ctx.lineTo(b.x, b.y);
			ctx.stroke();
			ctx.globalAlpha = 0.95;
			ctx.lineWidth = 1.8 * px;
			ctx.setLineDash([9 * px, 6 * px]);
			ctx.lineDashOffset = -st.time * 38 * px;
			ctx.beginPath();
			ctx.moveTo(sel.x, sel.y);
			ctx.lineTo(b.x, b.y);
			ctx.stroke();
			ctx.setLineDash([]);
			ctx.fillStyle = pal.laserB;
			ctx.beginPath();
			ctx.arc(b.x, b.y, 2.8 * px, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.restore();
	}

	// 星体：话题垫底，其余按类型分层；选中最后画
	const order = [[], [], []];
	for (const n of nodes) {
		order[n.kind === "topic" ? 0 : n.kind === "episode" ? 1 : 2].push(n);
	}
	const margin = 90 / z;
	const left = cam.x - w / 2 / z - margin;
	const right = cam.x + w / 2 / z + margin;
	const top = cam.y - h / 2 / z - margin;
	const bottom = cam.y + h / 2 / z + margin;
	for (const layer of order) {
		for (const n of layer) {
			if (n.x < left || n.x > right || n.y < top || n.y > bottom) continue;
			if (n.id === st.selected) continue;
			galDrawStar(ctx, n, st, pal, alphaOf(n), z);
		}
	}
	if (sel) galDrawStar(ctx, sel, st, pal, 1, z);

	// 选中涟漪 / 悬停环 / 搜索瞄准镜
	const ring = (n, rr, col, alpha, width) => {
		ctx.strokeStyle = galRgba(col, alpha);
		ctx.lineWidth = width * px;
		ctx.beginPath();
		ctx.arc(n.x, n.y, rr, 0, Math.PI * 2);
		ctx.stroke();
	};
	if (sel) {
		const re = Math.max(sel.r, 3.6 / z);
		ring(sel, re * 1.85, pal.select, 0.9, 1.5);
		const ph = (st.time * 0.8) % 1;
		ring(sel, re * (1.9 + ph * 1.6), pal.laserA, (1 - ph) * 0.7, 1.3);
	}
	if (st.hover && st.hover !== st.selected) {
		const hv = sim.index.get(st.hover);
		if (hv) ring(hv, Math.max(hv.r, 3.6 / z) * 1.7, pal.select, 0.7, 1.2);
	}
	if (hasQuery) {
		ctx.save();
		for (const id of st.matches) {
			const m = sim.index.get(id);
			if (!m) continue;
			const re = Math.max(m.r, 3.6 / z);
			const pulse = 0.5 + 0.5 * Math.sin(st.time * 3.2 + galUnit(id, "ret") * 6);
			const rr = re * (2.15 + pulse * 0.28);
			ctx.strokeStyle = galRgba(pal.laserB, 0.55 + pulse * 0.4);
			ctx.lineWidth = 1.7 * px;
			ctx.lineCap = "round";
			for (let q = 0; q < 4; q++) {
				const a0 = (q * Math.PI) / 2 + st.time * 0.4 + 0.2;
				ctx.beginPath();
				ctx.arc(m.x, m.y, rr, a0, a0 + 0.62);
				ctx.stroke();
			}
		}
		ctx.restore();
	}

	// 屏幕空间：导引标签 + 3 级语义 LOD 标签
	ctx.setTransform(k, 0, 0, k, 0, 0);
	galGuideLabels(ctx, st, pal, w, h, ramp);
	const tier = z < GAL_LOD_MACRO ? 0 : z <= GAL_LOD_MICRO ? 1 : 2;
	ctx.textAlign = "center";
	ctx.lineJoin = "round";
	ctx.lineWidth = 3;
	ctx.strokeStyle = pal.halo;
	// 先收集候选标签并按优先级排序，再逐个落位：与已落位标签相交的直接让位（避免簇中心一团叠字）
	const cands = [];
	for (const n of nodes) {
		if (n.x < left || n.x > right || n.y < top || n.y > bottom) continue;
		const forced = n.id === st.selected || n.id === st.hover || (hasQuery && st.matches.has(n.id));
		let text = "";
		let size = 11.5;
		let weight = 500;
		let prio = 4;
		if (n.kind === "topic") {
			text = galClip(n.label, tier === 0 ? 12 : 10);
			size = tier === 0 ? 14 : 12.5;
			weight = 700;
			prio = 1;
		} else if (forced) {
			text = galClip(n.label, 16);
			prio = 0;
		} else if (tier >= 1 && (n.kind === "fact" || n.kind === "entity")) {
			text = galClip(n.label, 9);
			prio = 3;
		} else if (tier >= 1 && n.kind === "episode" && st.topEpisodes.has(n.id)) {
			text = galClip(n.label, 12);
			prio = 2;
		} else if (tier === 2 && (n.kind === "dream" || n.kind === "episode")) {
			text = galClip(n.label, 14);
		}
		if (!text) continue;
		cands.push({ n: n, forced: forced, text: text, size: size, weight: weight, prio: prio });
	}
	cands.sort((a, b) => a.prio - b.prio || b.n.r - a.n.r);
	const placed = [];
	const free = (x0, y0, x1, y1) => {
		for (let i = 0; i < placed.length; i++) {
			const r = placed[i];
			if (x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1]) return false;
		}
		placed.push([x0, y0, x1, y1]);
		return true;
	};
	for (const c of cands) {
		const n = c.n;
		const text = c.text;
		const a = Math.min(alphaOf(n), 1);
		const p = galToScreen(cam, w, h, n.x, n.y);
		const re = Math.max(n.r, 3.6 / z) * z;
		ctx.globalAlpha = a;
		ctx.font = c.weight + " " + c.size + "px system-ui, -apple-system, 'Segoe UI', sans-serif";
		const below = p.y + re + c.size + 3;
		if (tier === 2 && n.kind === "episode" && !c.forced) {
			const body = galClip(n.summary || n.label, 14);
			const bw = ctx.measureText(body).width;
			if (!free(p.x + re + 5, p.y - 14, p.x + re + 9 + bw, p.y + 16)) continue;
			ctx.textAlign = "left";
			const stamp = (n.day ? String(n.day).slice(5) + " " : "") + clockOf(n.at);
			ctx.font = "500 10.5px ui-monospace, Consolas, monospace";
			ctx.strokeText(stamp, p.x + re + 7, p.y - 2);
			ctx.fillStyle = pal.textDim;
			ctx.fillText(stamp, p.x + re + 7, p.y - 2);
			ctx.font = "500 11.5px system-ui, -apple-system, 'Segoe UI', sans-serif";
			ctx.strokeText(body, p.x + re + 7, p.y + 12);
			ctx.fillStyle = pal.text;
			ctx.fillText(body, p.x + re + 7, p.y + 12);
			ctx.textAlign = "center";
		} else {
			const tw = ctx.measureText(text).width;
			if (!c.forced && !free(p.x - tw / 2 - 2, below - c.size, p.x + tw / 2 + 2, below + 3)) continue;
			ctx.strokeText(text, p.x, below);
			ctx.fillStyle = pal.text;
			ctx.fillText(text, p.x, below);
		}
	}
	ctx.globalAlpha = 1;

	// 缩放读数（节流，避免每帧 setState）
	const zpct = Math.round(z * 100);
	if (zpct !== st.zoomShown && nowMs - st.zoomStamp > 110) {
		st.zoomShown = zpct;
		st.zoomStamp = nowMs;
		if (st.onZoom) st.onZoom(zpct);
	}
}

function galNewState() {
	return {
		alive: true, ctx: null, canvas: null, wrap: null, w: 0, h: 0, dpr: 1, time: 0, last: 0, frame: 0, dark: true,
		sim: null, nodeLinks: [], cam: { x: 0, y: 0, zoom: 1, vx: 0, vy: 0, vz: 0 }, target: { x: 0, y: 0, zoom: 1 },
		hover: "", selected: "", focusSet: null, matches: new Set(), laserTargets: [], topEpisodes: new Set(),
		down: null, momentum: { x: 0, y: 0 }, follow: "", autoFit: true, guides: null, motes: galMakeMotes(120),
		zoomShown: -1, zoomStamp: 0, onZoom: null, source: "",
	};
}

// 把 props 里的图数据装进模拟：保留同源旧位置，预演 1.5 秒避免首屏乱炸
function galInstall(st, props, fieldId) {
	const nodes = Array.isArray(props.nodes) ? props.nodes : [];
	const edges = Array.isArray(props.edges) ? props.edges : [];
	const source = String(props.graphKey || "").split(":")[0];
	const keep = st.sim && st.source === source ? st.sim : null;
	const sim = createGalaxySim(nodes, edges, fieldId, { prev: keep, now: Date.now() });
	if (!keep) galSettle(sim, 90);
	st.sim = sim;
	st.nodeLinks = sim.nodes.map(() => []);
	sim.links.forEach((lk, i) => {
		st.nodeLinks[lk.a].push(i);
		st.nodeLinks[lk.b].push(i);
	});
	const eps = sim.nodes.filter((n) => n.kind === "episode").sort((a, b) => (Number(b.salience) || 0) - (Number(a.salience) || 0));
	st.topEpisodes = new Set(eps.slice(0, 6).map((n) => n.id));
	st.guides = galFieldGuides(sim);
	if (st.source !== source) {
		st.autoFit = true;
		st.follow = "";
		if (st.w) {
			const fit = galFitCamera(sim, st.w, st.h, st.w < 720 ? 40 : 90);
			st.cam.x = fit.x;
			st.cam.y = fit.y;
			st.cam.zoom = fit.zoom;
			st.target = fit;
		}
	}
	st.source = source;
	galRefocus(st);
}

function galRefocus(st) {
	const sim = st.sim;
	const id = st.hover || st.selected;
	if (!sim || !id || !sim.index.has(id)) {
		st.focusSet = null;
	} else {
		st.focusSet = new Set([id].concat(galNeighborIds(sim, id)));
	}
	st.laserTargets = sim && st.selected && sim.index.has(st.selected) ? galProvenanceTargets(sim, st.selected) : [];
}

function galFlyTo(st, id, minZoom) {
	const sim = st.sim;
	const n = sim ? sim.index.get(String(id)) : null;
	if (!n || !st.w) return false;
	st.autoFit = false;
	st.follow = n.id;
	st.momentum.x = 0;
	st.momentum.y = 0;
	st.target = galFlyTarget(n, st.w, st.h, Math.max(st.cam.zoom, minZoom || 1.15));
	return true;
}

function galZoomAt(st, factor, sx, sy) {
	const cam = st.cam;
	const nz = clampNum(cam.zoom * factor, GAL_ZOOM_MIN, GAL_ZOOM_MAX);
	const ax = sx == null ? st.w / 2 : sx;
	const ay = sy == null ? st.h / 2 : sy;
	const before = galToWorld(cam, st.w, st.h, ax, ay);
	cam.zoom = nz;
	cam.vz = 0;
	cam.x = before.x - (ax - st.w / 2) / nz;
	cam.y = before.y - (ay - st.h / 2) / nz;
	st.target = { x: cam.x, y: cam.y, zoom: nz };
	st.autoFit = false;
	st.follow = "";
}

function GalaxyControls(props) {
	const field = GAL_FIELDS.find((f) => f.id === props.field) || GAL_FIELDS[0];
	return h("div", { className: "fy-gc-controls" },
		h("div", { className: "fy-gc-fields", role: "radiogroup", "aria-label": "引力场" },
			GAL_FIELDS.map((f) => h("button", {
				key: f.id, type: "button", role: "radio", "aria-checked": props.field === f.id ? "true" : "false",
				className: "fy-gc-field" + (props.field === f.id ? " on" : ""), "data-field": f.id,
				onClick: () => props.onField(f.id),
			}, f.label)),
			h(Tip, { text: field.tip, label: "引力场说明", className: "fy-gc-tip" })),
		h("div", { className: "fy-gc-zoom" },
			h("button", { type: "button", className: "fy-gc-zbtn", "aria-label": "缩小", onClick: props.onZoomOut }, "−"),
			h("span", { className: "fy-gc-zval", "aria-live": "polite" }, props.zoomPct + "%"),
			h("button", { type: "button", className: "fy-gc-zbtn", "aria-label": "放大", onClick: props.onZoomIn }, "+"),
			h("button", { type: "button", className: "fy-gc-zbtn fy-gc-reset", onClick: props.onReset }, "⌖ 重置镜头")));
}

function GalaxyLegend() {
	return h("div", { className: "fy-gc-legend", "aria-hidden": "true" },
		MEM_PLATFORM_KEYS.map((k) => h("span", { className: "fy-gc-leg", key: k, "data-platform": k },
			h("i", { style: { background: "var(--fy-plat-" + k + ")" } }), MEM_PLATFORMS[k].label)),
		h("span", { className: "fy-gc-legsep" }),
		["topic", "fact", "entity", "dream"].map((kd) => h("span", { className: "fy-gc-leg", key: kd, "data-kind": kd },
			h("i", { className: "fy-gc-shape" }), MEM_KIND_LABEL[kd])));
}

// ── SVG 降级星图 ──────────────────────────────────────────────────────────
function galFmt(v) {
	return String(Math.round(Number(v) * 10) / 10);
}

function galPathOf(points, close) {
	let d = "";
	points.forEach((p, i) => { d += (i ? " L " : "M ") + galFmt(p[0]) + " " + galFmt(p[1]); });
	return close ? d + " Z" : d;
}

function GalaxySvgStar(props) {
	const n = props.node;
	const x = n.x;
	const y = n.y;
	const r = n.r;
	const plat = n.plat || "misc";
	const weak = n.strength != null && Number(n.strength) < 0.6;
	let body = null;
	if (n.kind === "topic") {
		body = [
			h("circle", { key: "g", className: "fy-gs-glow", cx: x, cy: y, r: r * 2.6 }),
			h("circle", { key: "o", className: "fy-gs-orbit", cx: x, cy: y, r: r * 1.5 }),
			h("circle", { key: "c", className: "fy-gs-core", cx: x, cy: y, r: r * 0.68 }),
		];
	} else if (n.kind === "episode") {
		body = [
			h("circle", { key: "g", className: "fy-gs-glow", cx: x, cy: y, r: r * 2.4, style: { fill: "var(--fy-plat-" + plat + ")" } }),
			n.due || weak ? h("circle", { key: "p", className: "fy-gs-pulse", cx: x, cy: y, r: r * 1.6 }) : null,
			h("circle", { key: "c", className: "fy-gs-dot", cx: x, cy: y, r: r, style: { fill: "var(--fy-plat-" + plat + ")" } }),
		];
	} else if (n.kind === "fact") {
		body = [
			h("path", { key: "g", className: "fy-gs-glow", d: galPathOf([[x, y - r * 2.1], [x + r * 2.1, y], [x, y + r * 2.1], [x - r * 2.1, y]], true) }),
			h("path", { key: "c", className: "fy-gs-fact", d: galPathOf([[x, y - r * 1.25], [x + r * 1.25, y], [x, y + r * 1.25], [x - r * 1.25, y]], true) }),
			n.disputed ? h("path", { key: "d", className: "fy-gs-disputed", d: galPathOf([[x, y - r * 1.8], [x + r * 1.8, y], [x, y + r * 1.8], [x - r * 1.8, y]], true) }) : null,
		];
	} else if (n.kind === "entity") {
		const pts = [];
		for (let i = 0; i < 6; i++) pts.push([x + Math.cos(Math.PI / 6 + (i * Math.PI) / 3) * r * 1.2, y + Math.sin(Math.PI / 6 + (i * Math.PI) / 3) * r * 1.2]);
		body = [
			h("path", { key: "c", className: "fy-gs-entity", d: galPathOf(pts, true) }),
			h("circle", { key: "i", className: "fy-gs-entity-dot", cx: x, cy: y, r: r * 0.3 }),
		];
	} else {
		body = [
			h("circle", { key: "g", className: "fy-gs-glow fy-gs-dream-glow", cx: x, cy: y, r: r * 2.5 }),
			h("circle", { key: "c", className: "fy-gs-dream", cx: x, cy: y, r: r }),
			h("path", { key: "m", className: "fy-gs-crescent", d: "M " + galFmt(x - r * 0.62) + " " + galFmt(y - r * 0.2) + " A " + galFmt(r * 0.68) + " " + galFmt(r * 0.68) + " 0 0 1 " + galFmt(x - r * 0.1) + " " + galFmt(y - r * 0.66) }),
		];
	}
	const showLabel = n.kind === "topic" || props.lit;
	return h("g", {
		className: "fy-gs-star", role: "button", tabIndex: 0, "data-kind": n.kind,
		"data-dim": props.dim ? "1" : undefined, "data-sel": props.selected ? "1" : undefined, "data-hit": props.hit ? "1" : undefined,
		"aria-label": (MEM_KIND_LABEL[n.kind] || "") + " " + n.label,
		onClick: () => props.onSelect(n.id),
		onMouseEnter: () => props.onHover(n.id),
		onMouseLeave: () => props.onHover(""),
		onFocus: () => props.onHover(n.id),
		onBlur: () => props.onHover(""),
		onKeyDown: (e) => {
			if (e && (e.key === "Enter" || e.key === " ")) {
				if (typeof e.preventDefault === "function") e.preventDefault();
				props.onSelect(n.id);
			}
		},
	}, body, showLabel ? h("text", { className: "fy-gs-label", x: x, y: y + r * (n.kind === "topic" ? 1.5 : 1.3) + 12, textAnchor: "middle" }, galClip(n.label, n.kind === "topic" ? 10 : 16)) : null);
}

function GalaxySvg(props) {
	const [hoverId, setHoverId] = useState("");
	const [zoom, setZoom] = useState(1);
	const cacheRef = useRef({ key: "", sim: null });
	const fieldId = galFieldId(props.field);
	const key = props.graphKey + "|" + fieldId;
	if (cacheRef.current.key !== key) {
		const keep = cacheRef.current.sim;
		const sim = createGalaxySim(props.nodes, props.edges, keep ? keep.field : fieldId, { prev: keep, now: Date.now() });
		if (keep && keep.field !== fieldId) setGalaxyField(sim, fieldId);
		galSettle(sim, 420);
		cacheRef.current = { key: key, sim: sim };
	}
	const sim = cacheRef.current.sim;
	const VW = 1000;
	const VH = 640;
	const fit = galFitCamera(sim, VW, VH, 70);
	const z = fit.zoom * zoom;
	const guides = galFieldGuides(sim);
	const focusId = hoverId || props.selectedId || "";
	const focusSet = focusId && sim.index.has(focusId) ? new Set([focusId].concat(galNeighborIds(sim, focusId))) : null;
	const matches = galSearchIds(sim, props.query);
	const laser = props.selectedId && sim.index.has(props.selectedId) ? galProvenanceTargets(sim, props.selectedId) : [];
	const sel = props.selectedId ? sim.index.get(props.selectedId) : null;
	const vb = [galFmt(fit.x - VW / 2 / z), galFmt(fit.y - VH / 2 / z), galFmt(VW / z), galFmt(VH / z)].join(" ");

	return h("div", { className: "fy-gc fy-gc-svgmode" },
		h("svg", { className: "fy-gc-svg", viewBox: vb, role: "group", "aria-label": "记忆星海", preserveAspectRatio: "xMidYMid meet" },
			h("g", { className: "fy-gs-guides" },
				guides.wells.map((w) => h("g", { key: w.key },
					h("circle", { className: "fy-gs-well", cx: w.x, cy: w.y, r: w.r, style: { stroke: "var(--fy-plat-" + w.key + ")" } }),
					h("text", { className: "fy-gs-guide-label", x: w.x, y: w.y - w.r - 8, textAnchor: "middle" }, MEM_PLATFORMS[w.key].label + " · " + MEM_PLATFORMS[w.key].sense))),
				guides.rings.map((rg) => h("g", { key: rg.label },
					h("circle", { className: "fy-gs-ring", cx: 0, cy: 0, r: rg.r }),
					h("text", { className: "fy-gs-guide-label", x: 0, y: -rg.r - 5, textAnchor: "middle" }, rg.label)))),
			h("g", { className: "fy-gs-edges" },
				sim.links.map((lk, i) => {
					const a = sim.nodes[lk.a];
					const b = sim.nodes[lk.b];
					const c = galEdgeControl(a.x, a.y, b.x, b.y, a.id + ">" + b.id);
					const lit = focusSet && (a.id === focusId || b.id === focusId);
					return h("path", {
						key: i, className: "fy-gs-edge", "data-kind": lk.kind, "data-lit": lit ? "1" : undefined,
						"data-dim": focusSet && !lit ? "1" : undefined,
						d: "M " + galFmt(a.x) + " " + galFmt(a.y) + " Q " + galFmt(c.x) + " " + galFmt(c.y) + " " + galFmt(b.x) + " " + galFmt(b.y),
					});
				})),
			sel ? h("g", { className: "fy-gs-laser" }, laser.map((tid) => {
				const b = sim.index.get(tid);
				if (!b) return null;
				const d = "M " + galFmt(sel.x) + " " + galFmt(sel.y) + " L " + galFmt(b.x) + " " + galFmt(b.y);
				return h("g", { key: tid },
					h("path", { className: "fy-gs-laser-a", d: d }),
					h("path", { className: "fy-gs-laser-b", d: d }));
			})) : null,
			h("g", { className: "fy-gs-stars" },
				sim.nodes.map((n) => {
					const dim = (focusSet && !focusSet.has(n.id)) || (matches.size > 0 && !matches.has(n.id));
					return h(GalaxySvgStar, {
						key: n.id, node: n, dim: dim, selected: n.id === props.selectedId, hit: matches.has(n.id),
						lit: n.id === hoverId || n.id === props.selectedId || matches.has(n.id),
						onSelect: props.onSelect, onHover: setHoverId,
					});
				}))),
		h(GalaxyLegend),
		h(GalaxyControls, {
			field: fieldId, onField: props.onField, zoomPct: Math.round(z * 100),
			onZoomIn: () => setZoom(clampNum(zoom * 1.25, 0.5, 3)),
			onZoomOut: () => setZoom(clampNum(zoom / 1.25, 0.5, 3)),
			onReset: () => setZoom(1),
		}));
}

// ── Canvas 主组件 ─────────────────────────────────────────────────────────
function GalaxyCanvas(props) {
	const [mode, setMode] = useState(galCanvasCapable() ? "canvas" : "svg");
	const [zoomPct, setZoomPct] = useState(100);
	const wrapRef = useRef(null);
	const canvasRef = useRef(null);
	const hoverRef = useRef(null);
	const stRef = useRef(null);
	if (!stRef.current) stRef.current = galNewState();
	const propsRef = useRef(props);
	propsRef.current = props;
	const st = stRef.current;
	const fieldId = galFieldId(props.field);

	// 画布生命周期：尺寸、事件、动画循环
	useEffect(() => {
		if (mode !== "canvas") return undefined;
		const wrap = wrapRef.current;
		const canvas = canvasRef.current;
		let ctx = null;
		try { ctx = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null; } catch { ctx = null; }
		if (!wrap || !canvas || !ctx || typeof window === "undefined") {
			setMode("svg");
			return undefined;
		}
		st.alive = true;
		st.ctx = ctx;
		st.canvas = canvas;
		st.wrap = wrap;
		st.dark = galThemeIsDark(wrap);
		st.onZoom = setZoomPct;

		const resize = () => {
			const rect = wrap.getBoundingClientRect();
			const w = Math.max(160, Math.round(rect.width));
			const h2 = Math.max(160, Math.round(rect.height));
			const dpr = Math.min(2, window.devicePixelRatio || 1);
			if (w === st.w && h2 === st.h && dpr === st.dpr) return;
			st.w = w;
			st.h = h2;
			st.dpr = dpr;
			canvas.width = Math.round(w * dpr);
			canvas.height = Math.round(h2 * dpr);
			canvas.style.width = w + "px";
			canvas.style.height = h2 + "px";
			if (st.sim && st.autoFit) st.target = galFitCamera(st.sim, w, h2, w < 720 ? 40 : 90);
		};
		let ro = null;
		if (typeof ResizeObserver !== "undefined") {
			ro = new ResizeObserver(resize);
			ro.observe(wrap);
		} else if (typeof window.addEventListener === "function") {
			window.addEventListener("resize", resize);
		}
		resize();
		if (st.sim && st.w) {
			const fit = galFitCamera(st.sim, st.w, st.h, st.w < 720 ? 40 : 90);
			st.cam.x = fit.x;
			st.cam.y = fit.y;
			st.cam.zoom = fit.zoom;
			st.target = fit;
		}

		const local = (e) => {
			const r = canvas.getBoundingClientRect();
			return { x: e.clientX - r.left, y: e.clientY - r.top };
		};
		const pick = (p) => {
			if (!st.sim) return null;
			const wp = galToWorld(st.cam, st.w, st.h, p.x, p.y);
			return hitTestGalaxyNode(st.sim, wp.x, wp.y, st.cam.zoom);
		};
		const showHover = (n, p) => {
			const el = hoverRef.current;
			if (!el) return;
			if (!n) {
				el.style.opacity = "0";
				return;
			}
			el.textContent = (MEM_KIND_LABEL[n.kind] || "") + " · " + galClip(n.label, 22);
			el.setAttribute("data-kind", n.kind);
			el.style.opacity = "1";
			el.style.transform = "translate(" + Math.round(Math.min(p.x + 14, st.w - 200)) + "px," + Math.round(Math.max(8, p.y - 34)) + "px)";
		};
		const setHover = (id, p) => {
			if (st.hover === id) {
				if (id && p) showHover(st.sim.index.get(id), p);
				return;
			}
			st.hover = id;
			galRefocus(st);
			canvas.style.cursor = id ? "pointer" : "grab";
			showHover(id ? st.sim.index.get(id) : null, p);
		};
		const onDown = (e) => {
			if (e.button != null && e.button !== 0) return;
			const p = local(e);
			const hit = pick(p);
			st.momentum.x = 0;
			st.momentum.y = 0;
			st.down = { sx: p.x, sy: p.y, lx: p.x, ly: p.y, id: hit ? hit.id : "", moved: false, panning: false, vx: 0, vy: 0, stamp: performance.now() };
			try { if (typeof canvas.setPointerCapture === "function" && e.pointerId != null) canvas.setPointerCapture(e.pointerId); } catch {}
		};
		const onMove = (e) => {
			const p = local(e);
			const d = st.down;
			if (!d) {
				const hit = pick(p);
				setHover(hit ? hit.id : "", p);
				return;
			}
			const dx = p.x - d.lx;
			const dy = p.y - d.ly;
			if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) > 4) d.moved = true;
			if (!d.moved) return;
			if (d.id) {
				const n = st.sim.index.get(d.id);
				if (n) {
					const wp = galToWorld(st.cam, st.w, st.h, p.x, p.y);
					n.fx = wp.x;
					n.fy = wp.y;
					galReheat(st.sim, 0.45);
					canvas.style.cursor = "grabbing";
				}
			} else {
				d.panning = true;
				st.autoFit = false;
				st.follow = "";
				st.cam.x -= dx / st.cam.zoom;
				st.cam.y -= dy / st.cam.zoom;
				st.target = { x: st.cam.x, y: st.cam.y, zoom: st.cam.zoom };
				const now = performance.now();
				const span = Math.max(8, now - d.stamp) / 1000;
				d.vx = d.vx * 0.7 + (dx / span) * 0.3;
				d.vy = d.vy * 0.7 + (dy / span) * 0.3;
				d.stamp = now;
				canvas.style.cursor = "grabbing";
			}
			d.lx = p.x;
			d.ly = p.y;
		};
		const onUp = (e) => {
			const d = st.down;
			st.down = null;
			try { if (typeof canvas.releasePointerCapture === "function" && e.pointerId != null) canvas.releasePointerCapture(e.pointerId); } catch {}
			if (!d) return;
			const pr = propsRef.current;
			if (d.id) {
				const n = st.sim.index.get(d.id);
				if (n) {
					n.fx = null;
					n.fy = null;
				}
				if (!d.moved) {
					st.selected = d.id;
					galRefocus(st);
					galFlyTo(st, d.id, 1.15);
					if (pr.onSelect) pr.onSelect(d.id);
				}
			} else if (!d.moved) {
				if (st.selected) {
					st.selected = "";
					st.follow = "";
					galRefocus(st);
					if (pr.onSelect) pr.onSelect("");
				}
			} else if (Math.hypot(d.vx, d.vy) > 140) {
				st.momentum.x = -d.vx / st.cam.zoom;
				st.momentum.y = -d.vy / st.cam.zoom;
			}
			canvas.style.cursor = st.hover ? "pointer" : "grab";
		};
		const onLeave = () => {
			if (!st.down) setHover("", null);
		};
		const onWheel = (e) => {
			if (typeof e.preventDefault === "function") e.preventDefault();
			const p = local(e);
			const unit = e.deltaMode === 1 ? 16 : 1;
			galZoomAt(st, Math.exp(-(Number(e.deltaY) || 0) * unit * 0.0016), p.x, p.y);
		};
		const onKey = (e) => {
			if (e.key === "+" || e.key === "=") galZoomAt(st, 1.2);
			else if (e.key === "-" || e.key === "_") galZoomAt(st, 1 / 1.2);
			else if (e.key === "0") { st.autoFit = true; st.follow = ""; }
		};
		canvas.addEventListener("pointerdown", onDown);
		canvas.addEventListener("pointermove", onMove);
		canvas.addEventListener("pointerup", onUp);
		canvas.addEventListener("pointercancel", onUp);
		canvas.addEventListener("pointerleave", onLeave);
		canvas.addEventListener("wheel", onWheel, { passive: false });
		canvas.addEventListener("keydown", onKey);
		canvas.style.cursor = "grab";

		let raf = 0;
		const loop = (ts) => {
			if (!st.alive) return;
			if (propsRef.current.active !== false && !(typeof document !== "undefined" && document.hidden)) galFrame(st, ts);
			else st.last = 0;
			raf = window.requestAnimationFrame(loop);
		};
		raf = window.requestAnimationFrame(loop);

		return () => {
			st.alive = false;
			st.ctx = null;
			st.onZoom = null;
			if (raf && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(raf);
			if (ro) ro.disconnect();
			else if (typeof window.removeEventListener === "function") window.removeEventListener("resize", resize);
			canvas.removeEventListener("pointerdown", onDown);
			canvas.removeEventListener("pointermove", onMove);
			canvas.removeEventListener("pointerup", onUp);
			canvas.removeEventListener("pointercancel", onUp);
			canvas.removeEventListener("pointerleave", onLeave);
			canvas.removeEventListener("wheel", onWheel);
			canvas.removeEventListener("keydown", onKey);
		};
	}, [mode]);

	// 图数据变化：重建模拟（保留同源旧位置）
	useEffect(() => {
		if (mode !== "canvas") return;
		galInstall(st, propsRef.current, fieldId);
	}, [mode, props.graphKey]);

	// 引力场切换：重新点燃 alpha，900ms 流体形变
	useEffect(() => {
		if (mode !== "canvas" || !st.sim) return;
		setGalaxyField(st.sim, fieldId);
		st.guides = galFieldGuides(st.sim);
		st.autoFit = st.autoFit || !st.selected;
	}, [mode, fieldId]);

	// 选中态 / 搜索 / 外部飞行请求
	useEffect(() => {
		if (mode !== "canvas") return;
		st.selected = props.selectedId || "";
		if (!st.selected) st.follow = "";
		galRefocus(st);
	}, [mode, props.selectedId, props.graphKey]);

	useEffect(() => {
		if (mode !== "canvas") return;
		st.matches = st.sim ? galSearchIds(st.sim, props.query) : new Set();
	}, [mode, props.query, props.graphKey]);

	const flyNonce = props.flyTo ? props.flyTo.nonce : 0;
	useEffect(() => {
		if (mode !== "canvas" || !props.flyTo || !props.flyTo.id) return;
		galFlyTo(st, props.flyTo.id, 1.15);
	}, [mode, flyNonce]);

	if (mode === "svg") {
		return h(GalaxySvg, {
			nodes: props.nodes, edges: props.edges, graphKey: props.graphKey, field: fieldId, onField: props.onField,
			selectedId: props.selectedId, onSelect: (id) => props.onSelect(id), query: props.query,
		});
	}

	const topics = (props.nodes || []).filter((n) => n && n.kind === "topic");
	return h("div", { className: "fy-gc", ref: wrapRef },
		h("canvas", { className: "fy-gc-canvas", ref: canvasRef, tabIndex: 0, role: "img", "aria-label": "记忆星海：拖动平移，滚轮缩放，点击星体查看溯源" }),
		h("ul", { className: "fy-sr-only" }, topics.map((n) => h("li", { key: n.id },
			h("button", { type: "button", onClick: () => props.onSelect(n.id) }, n.label)))),
		h("div", { className: "fy-gc-hover", ref: hoverRef, "aria-hidden": "true" }),
		h(GalaxyLegend),
		h(GalaxyControls, {
			field: fieldId, onField: props.onField, zoomPct: zoomPct,
			onZoomIn: () => galZoomAt(st, 1.25),
			onZoomOut: () => galZoomAt(st, 1 / 1.25),
			onReset: () => { st.autoFit = true; st.follow = ""; if (st.sim && st.w) st.target = galFitCamera(st.sim, st.w, st.h, st.w < 720 ? 40 : 90); },
		}));
}

__test.GalaxyCanvas = GalaxyCanvas;
__test.GalaxySvg = GalaxySvg;
__test.galPathOf = galPathOf;
__test.galClip = galClip;
__test.galRgba = galRgba;
