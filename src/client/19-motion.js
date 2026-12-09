// ===== Motion Primitives (T01) =====
// 纯数学动效与物理工具：指针光学追踪、减弱动态守卫、情绪色板映射。
// 零第三方依赖，零浏览器全局假定（在最小测试桩与无头 SSR 下均安全运行）。

function clampNum(v, min, max) {
	const n = Number(v);
	if (!Number.isFinite(n)) return min;
	return n < min ? min : n > max ? max : n;
}

function lerpNum(a, b, t) {
	const k = clampNum(t, 0, 1);
	return a + (b - a) * k;
}

function prefersReducedMotion() {
	try {
		if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
		const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
		return !!(mq && mq.matches);
	} catch {
		return false;
	}
}

// 指针光学高光：直接写入当前卡片 CSS 变量（--mx / --my / --spot-o），不触发 React 重渲染。
function spotlightProps() {
	return {
		onPointerMove: (e) => {
			try {
				const el = e && e.currentTarget;
				if (!el || typeof el.getBoundingClientRect !== "function" || !el.style || typeof el.style.setProperty !== "function") return;
				const r = el.getBoundingClientRect();
				const x = Math.round((Number(e.clientX) || 0) - r.left);
				const y = Math.round((Number(e.clientY) || 0) - r.top);
				el.style.setProperty("--mx", x + "px");
				el.style.setProperty("--my", y + "px");
				el.style.setProperty("--spot-o", "1");
			} catch {}
		},
		onPointerLeave: (e) => {
			try {
				const el = e && e.currentTarget;
				if (el && el.style && typeof el.style.setProperty === "function") {
					el.style.setProperty("--spot-o", "0");
				}
			} catch {}
		},
	};
}

// 真实情绪值 (0-100) 与饥饿度 (0-100) → 深海生物荧光色相、辉光与呼吸周期。
function moodPalette(value, hunger) {
	const v = clampNum(value == null ? 62 : value, 0, 100);
	const hg = clampNum(hunger == null ? 0 : hunger, 0, 100);
	// 低情绪深海靛紫(242°) → 平静深海蓝(212°) → 舒展荧光青(186°) → 雀跃碧蓝(168°)
	const hue = Math.round(lerpNum(242, 168, v / 100));
	const accent = "hsl(" + hue + " 86% 58%)";
	const glow = "hsla(" + hue + " 92% 58% / 0.36)";
	// 饥饿度越高呼吸越急促（2.1s），饱腹平静时舒缓呼吸（5.8s）
	const pulseSec = Math.round(lerpNum(5.8, 2.1, hg / 100) * 10) / 10;
	const label = v >= 80 ? "雀跃" : v >= 55 ? "舒展" : v >= 35 ? "平静" : "低落";
	return { hue: hue, accent: accent, glow: glow, pulseSec: pulseSec, label: label };
}

__test.clampNum = clampNum;
__test.lerpNum = lerpNum;
__test.prefersReducedMotion = prefersReducedMotion;
__test.spotlightProps = spotlightProps;
__test.moodPalette = moodPalette;