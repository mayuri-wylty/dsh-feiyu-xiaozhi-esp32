// ===== Galaxy Physics (记忆星海 · 纯数学内核) =====
// 零 DOM、零 Math.random（全部走确定性哈希种子），整段可在 Node 里单测。
// 世界坐标以 (0,0) 为星海中心；速度 Verlet 积分 + 80px 空间网格斥力（无 O(N²) 全对遍历）。

const GAL_FIELDS = [
	{ id: "constellation", label: "星座凝聚", tip: "沿关联边的弹簧牵引加上温和的中心引力，同一话题的记忆自然抱团成星座。" },
	{ id: "platforms", label: "五感星域", tip: "五个平台各自拥有一口引力井，情景记忆按来源落入对应星域。" },
	{ id: "spiral", label: "时光螺旋", tip: "阿基米德螺线：最新的记忆在核心，越久远越向外盘旋；同心光环标出 1 / 7 / 30 天。" },
	{ id: "ebbinghaus", label: "遗忘潮汐", tip: "按艾宾浩斯保持率分层：牢固的记忆亮在中心，衰退或到期的漂向外缘琥珀与珊瑚色暮光带。" },
];

const GAL_PLATFORM_ORDER = ["bilibili", "qq", "wechat", "douyin", "esp32"];
const GAL_EDGE_LEN = { parent: 122, topic: 96, "dream-prov": 128, evidence: 84, mentions: 88, relates: 108 };
const GAL_DEFAULT_EDGE_LEN = 100;
const GAL_DAY_MS = 86400000;
const GAL_REPEL_CELL = 80;
const GAL_ALPHA_MIN = 0.0025;
const GAL_ALPHA_TAU = 0.8;
const GAL_MORPH_SEC = 0.9;
const GAL_WELL_RADIUS = 300;
const GAL_K = { spring: 7.5, field: 15, center: 0.3, repel: 3400, damp: 5.6, vmax: 900 };
const GAL_ZOOM_MIN = 0.35;
const GAL_ZOOM_MAX = 3.2;

function galHash(input) {
	let acc = 2166136261;
	const s = String(input);
	for (let i = 0; i < s.length; i++) {
		acc ^= s.charCodeAt(i);
		acc = Math.imul(acc, 16777619);
	}
	return acc >>> 0;
}

// 0..1 的确定性伪随机：同一 (seed, salt) 永远同一结果
function galUnit(seed, salt) {
	let t = (galHash(String(seed) + "|" + String(salt || 0)) + 0x6d2b79f5) >>> 0;
	t = Math.imul(t ^ (t >>> 15), t | 1);
	t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
	return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function galFieldId(field) {
	const raw = field && typeof field === "object" ? field.id : field;
	for (const f of GAL_FIELDS) if (f.id === raw) return f.id;
	return "constellation";
}

function galPlatformKey(raw) {
	const s = String(raw == null ? "" : raw).trim().toLowerCase();
	if (!s) return "";
	if (s === "bilibili" || s === "bili" || s === "b站" || s === "bz") return "bilibili";
	if (s === "qq" || s === "napcat") return "qq";
	if (s === "wechat" || s === "weixin" || s === "wx" || s === "微信") return "wechat";
	if (s === "douyin" || s === "dy" || s === "tiktok" || s === "抖音") return "douyin";
	if (s === "esp32" || s === "xiaozhi" || s === "小智" || s === "voice" || s === "esp") return "esp32";
	return "";
}

function galNodeRadius(n) {
	const kind = n && n.kind;
	if (kind === "topic") {
		const ep = Math.max(0, Number(n.epCount) || 0);
		return Math.round(clampNum(15 + Math.sqrt(ep) * 3, 15, 30) * 10) / 10;
	}
	if (kind === "episode") {
		const sal = n.salience == null ? 0.5 : clampNum(n.salience, 0, 1);
		return Math.round((5.5 + sal * 3.5) * 10) / 10;
	}
	if (kind === "fact") return 8.5;
	if (kind === "entity") return 8;
	if (kind === "dream") return 11;
	return 6;
}

function galNodeMass(kind) {
	return kind === "topic" ? 3.2 : kind === "dream" ? 1.6 : kind === "fact" || kind === "entity" ? 1.3 : 1;
}

// 保持率 → 艾宾浩斯半径：strength 越高越靠近中心，到期/衰退再往外推一截
function galRetentionRadius(strength, due) {
	const s = clampNum(strength == null ? 1 : strength, 0, 1);
	return 96 + 360 * Math.pow(1 - s, 0.85) + (due ? 34 : 0);
}

function galPlatformWells() {
	const out = {};
	for (let i = 0; i < GAL_PLATFORM_ORDER.length; i++) {
		const angle = -Math.PI / 2 + (i * Math.PI * 2) / GAL_PLATFORM_ORDER.length;
		out[GAL_PLATFORM_ORDER[i]] = {
			key: GAL_PLATFORM_ORDER[i],
			angle: angle,
			x: Math.round(Math.cos(angle) * GAL_WELL_RADIUS * 10) / 10,
			y: Math.round(Math.sin(angle) * GAL_WELL_RADIUS * 10) / 10,
		};
	}
	return out;
}

// 时光螺旋的年龄 → 极坐标（对数年龄，近期记忆舒展、远古记忆收敛）
function galSpiralPoint(ageDays, maxAge) {
	const t = clampNum(Math.log1p(Math.max(0, ageDays)) / Math.log1p(Math.max(1, maxAge)), 0, 1);
	const r = 46 + 330 * t;
	const theta = -Math.PI / 2 + Math.PI * 2 * 2.4 * t;
	return { r: r, theta: theta, x: Math.cos(theta) * r, y: Math.sin(theta) * r };
}

function galSmooth(t) {
	const k = clampNum(t, 0, 1);
	return k * k * (3 - 2 * k);
}

function galEdgeLen(kind) {
	const v = GAL_EDGE_LEN[String(kind)];
	return v == null ? GAL_DEFAULT_EDGE_LEN : v;
}

// 每个星体的目标位置/半径与引力强度（切换引力场时重算）
function galComputeTargets(sim) {
	const nodes = sim.nodes;
	const field = sim.field;
	const now = sim.now;
	sim.radial = field === "ebbinghaus";
	sim.maxAge = 7;

	if (field === "platforms") {
		const wells = galPlatformWells();
		for (const n of nodes) {
			const w = n.plat ? wells[n.plat] : null;
			const a = galUnit(n.id, "pa") * Math.PI * 2;
			if (n.kind === "episode" && w) {
				const rad = 14 + galUnit(n.id, "pr") * 34;
				n.tx = w.x + Math.cos(a) * rad;
				n.ty = w.y + Math.sin(a) * rad;
				n.kf = 1.25;
			} else if (n.kind === "topic") {
				const ang = -Math.PI / 2 + ((n.tidx || 0) / Math.max(1, sim.topicCount)) * Math.PI * 2;
				n.tx = Math.cos(ang) * 64;
				n.ty = Math.sin(ang) * 64;
				n.kf = 1;
			} else if (w) {
				n.tx = w.x * 0.52 + Math.cos(a) * 18;
				n.ty = w.y * 0.52 + Math.sin(a) * 18;
				n.kf = 0.7;
			} else {
				n.tx = Math.cos(a) * 140;
				n.ty = Math.sin(a) * 140;
				n.kf = 0.5;
			}
		}
		return;
	}

	if (field === "spiral") {
		let maxAge = 7;
		for (const n of nodes) {
			n.age = Number(n.at) > 0 ? Math.max(0, (now - Number(n.at)) / GAL_DAY_MS) : -1;
			if (n.age > maxAge) maxAge = n.age;
		}
		sim.maxAge = maxAge;
		for (const n of nodes) {
			if (n.age >= 0) {
				const p = galSpiralPoint(n.age, maxAge);
				n.tx = p.x;
				n.ty = p.y;
				n.kf = 1.3;
			}
		}
		for (const n of nodes) {
			if (n.age >= 0) continue;
			let sx = 0;
			let sy = 0;
			let cnt = 0;
			for (const j of sim.adj[n.idx]) {
				const m = nodes[j];
				if (m.age >= 0) { sx += m.tx; sy += m.ty; cnt++; }
			}
			if (cnt) {
				n.tx = (sx / cnt) * 0.8;
				n.ty = (sy / cnt) * 0.8;
			} else {
				const a = galUnit(n.id, "sa") * Math.PI * 2;
				n.tx = Math.cos(a) * 34;
				n.ty = Math.sin(a) * 34;
			}
			n.kf = n.kind === "topic" ? 1.1 : 0.8;
		}
		return;
	}

	if (field === "ebbinghaus") {
		for (const n of nodes) {
			if (n.kind === "episode") {
				n.rt = galRetentionRadius(n.strength, !!(n.due || n.decayed));
				n.kf = 1.15;
			} else {
				n.rt = n.kind === "topic" ? 54 : n.kind === "dream" ? 186 : 128;
				n.kf = n.kind === "topic" ? 1.1 : 0.7;
			}
			const a = galUnit(n.id, "ea") * Math.PI * 2;
			n.tx = Math.cos(a) * n.rt;
			n.ty = Math.sin(a) * n.rt;
		}
		return;
	}

	for (const n of nodes) {
		n.tx = 0;
		n.ty = 0;
		n.kf = n.kind === "topic" ? 0.09 : 0.05;
	}
}

// 新建星海：星体、边、引力场；opts.prev 复用旧模拟的位置（刷新数据不重洗牌）
function createGalaxySim(nodes, edges, field, opts) {
	const o = opts || {};
	const now = Number.isFinite(Number(o.now)) ? Number(o.now) : Date.now();
	const prev = o.prev && o.prev.index ? o.prev : null;
	const list = [];
	const index = new Map();

	for (const src of Array.isArray(nodes) ? nodes : []) {
		if (!src || src.id == null || src.id === "") continue;
		const id = String(src.id);
		if (index.has(id)) continue;
		const n = Object.assign({}, src);
		n.id = id;
		n.kind = String(src.kind || "episode");
		n.idx = list.length;
		n.label = String(src.label == null ? id : src.label);
		n.r = galNodeRadius(n);
		n.m = galNodeMass(n.kind);
		n.plat = galPlatformKey(src.platform);
		n.vx = 0;
		n.vy = 0;
		n.ax = 0;
		n.ay = 0;
		n.nax = 0;
		n.nay = 0;
		n.fx = null;
		n.fy = null;
		n.tx = 0;
		n.ty = 0;
		n.ox = 0;
		n.oy = 0;
		n.kf = 0.5;
		n.rt = 0;
		n.age = -1;
		index.set(id, n);
		list.push(n);
	}

	const links = [];
	const adj = list.map(() => []);
	const seenLink = new Set();
	for (const e of Array.isArray(edges) ? edges : []) {
		if (!e || e.from == null || e.to == null) continue;
		const a = index.get(String(e.from));
		const b = index.get(String(e.to));
		if (!a || !b || a === b) continue;
		const kind = String(e.kind || "relates");
		const key = a.idx + ">" + b.idx + ">" + kind;
		if (seenLink.has(key)) continue;
		seenLink.add(key);
		links.push({ a: a.idx, b: b.idx, kind: kind, len: galEdgeLen(kind) });
		adj[a.idx].push(b.idx);
		adj[b.idx].push(a.idx);
	}

	// 非情景节点的来源平台：取其证据情景的平台
	for (const n of list) {
		if (n.plat) continue;
		const refs = [].concat(Array.isArray(n.epIds) ? n.epIds : [], Array.isArray(n.prov) ? n.prov : []);
		for (const ref of refs) {
			const m = index.get(String(ref));
			if (m && m.plat) { n.plat = m.plat; break; }
		}
		if (!n.plat) {
			for (const j of adj[n.idx]) {
				if (list[j].plat && list[j].kind === "episode") { n.plat = list[j].plat; break; }
			}
		}
	}

	// 初始布局：话题在环上，其余围着所属话题（确定性、可复现）
	const topics = list.filter((n) => n.kind === "topic");
	topics.forEach((n, i) => { n.tidx = i; });
	const topicCount = topics.length;
	for (const n of list) {
		const old = prev ? prev.index.get(n.id) : null;
		if (old && Number.isFinite(old.x) && Number.isFinite(old.y)) {
			n.x = old.x;
			n.y = old.y;
			n.vx = old.vx || 0;
			n.vy = old.vy || 0;
			continue;
		}
		if (n.kind === "topic") {
			const a = -Math.PI / 2 + (n.tidx / Math.max(1, topicCount)) * Math.PI * 2 + (galUnit(n.id, "j") - 0.5) * 0.3;
			const r = 190 + galUnit(n.id, "r") * 50;
			n.x = Math.cos(a) * r;
			n.y = Math.sin(a) * r;
		}
	}
	for (const n of list) {
		if (Number.isFinite(n.x)) continue;
		let anchor = null;
		for (const j of adj[n.idx]) {
			if (list[j].kind === "topic" && Number.isFinite(list[j].x)) { anchor = list[j]; break; }
		}
		if (!anchor) {
			for (const j of adj[n.idx]) {
				if (Number.isFinite(list[j].x)) { anchor = list[j]; break; }
			}
		}
		const a = galUnit(n.id, "ia") * Math.PI * 2;
		if (anchor) {
			const d = 56 + galUnit(n.id, "id") * 70;
			n.x = anchor.x + Math.cos(a) * d;
			n.y = anchor.y + Math.sin(a) * d;
		} else {
			const d = 280 + galUnit(n.id, "id") * 90;
			n.x = Math.cos(a) * d;
			n.y = Math.sin(a) * d;
		}
	}

	const sim = {
		nodes: list,
		index: index,
		links: links,
		adj: adj,
		field: galFieldId(field),
		now: now,
		alpha: 1,
		asleep: false,
		morphT: 1,
		time: 0,
		topicCount: topicCount,
		radial: false,
		maxAge: 7,
		version: 1,
	};
	galComputeTargets(sim);
	if (list.length === 0) sim.asleep = true;
	return sim;
}

function galReheat(sim, alpha) {
	if (!sim) return sim;
	sim.alpha = Math.max(sim.alpha || 0, clampNum(alpha == null ? 0.4 : alpha, 0.05, 1));
	sim.asleep = false;
	return sim;
}

// 切换引力场：每颗星以「当前位置」为起点，沿缓动曲线在 900ms 内滑向新家园
function setGalaxyField(sim, field) {
	if (!sim || !Array.isArray(sim.nodes)) return sim;
	const id = galFieldId(field);
	if (id === sim.field) return galReheat(sim, 0.25);
	sim.field = id;
	for (const n of sim.nodes) {
		n.ox = n.x;
		n.oy = n.y;
	}
	galComputeTargets(sim);
	sim.morphT = 0;
	sim.alpha = 1;
	sim.asleep = false;
	sim.version = (sim.version || 0) + 1;
	return sim;
}

function galAccumulate(sim, scale) {
	const nodes = sim.nodes;
	const K = GAL_K;
	const springScale = sim.field === "constellation" ? 1 : sim.field === "platforms" ? 0.45 : 0.22;
	const ease = galSmooth(sim.morphT);
	for (const n of nodes) {
		n.nax = 0;
		n.nay = 0;
	}

	// 空间网格斥力：只比较相邻 3×3 格
	const grid = new Map();
	for (const n of nodes) {
		const key = (Math.floor(n.x / GAL_REPEL_CELL) + 512) * 1024 + (Math.floor(n.y / GAL_REPEL_CELL) + 512);
		const bucket = grid.get(key);
		if (bucket) bucket.push(n.idx);
		else grid.set(key, [n.idx]);
	}
	for (const a of nodes) {
		const cx = Math.floor(a.x / GAL_REPEL_CELL) + 512;
		const cy = Math.floor(a.y / GAL_REPEL_CELL) + 512;
		for (let gx = -1; gx <= 1; gx++) {
			for (let gy = -1; gy <= 1; gy++) {
				const bucket = grid.get((cx + gx) * 1024 + (cy + gy));
				if (!bucket) continue;
				for (const j of bucket) {
					if (j <= a.idx) continue;
					const b = nodes[j];
					let dx = b.x - a.x;
					let dy = b.y - a.y;
					const reach = Math.min(GAL_REPEL_CELL, 28 + (a.r + b.r) * 1.2);
					let d2 = dx * dx + dy * dy;
					if (d2 >= reach * reach) continue;
					if (d2 < 0.0001) {
						const ang = galUnit(a.id + b.id, "nudge") * Math.PI * 2;
						dx = Math.cos(ang) * 0.1;
						dy = Math.sin(ang) * 0.1;
						d2 = 0.01;
					}
					const d = Math.sqrt(d2);
					const fall = 1 - d / reach;
					const push = K.repel * fall * fall * scale;
					const fx = (dx / d) * push;
					const fy = (dy / d) * push;
					a.nax -= fx / a.m;
					a.nay -= fy / a.m;
					b.nax += fx / b.m;
					b.nay += fy / b.m;
				}
			}
		}
	}

	for (const lk of sim.links) {
		const a = nodes[lk.a];
		const b = nodes[lk.b];
		const dx = b.x - a.x;
		const dy = b.y - a.y;
		const d = Math.sqrt(dx * dx + dy * dy);
		if (d < 0.01) continue;
		const f = K.spring * springScale * scale * (d - lk.len);
		const fx = (dx / d) * f;
		const fy = (dy / d) * f;
		a.nax += fx / a.m;
		a.nay += fy / a.m;
		b.nax -= fx / b.m;
		b.nay -= fy / b.m;
	}

	for (const n of nodes) {
		let tx = n.tx;
		let ty = n.ty;
		if (sim.radial) {
			const dist = Math.sqrt(n.x * n.x + n.y * n.y);
			const ang = dist > 1 ? Math.atan2(n.y, n.x) : galUnit(n.id, "ea") * Math.PI * 2;
			tx = Math.cos(ang) * n.rt;
			ty = Math.sin(ang) * n.rt;
		}
		const ex = n.ox + (tx - n.ox) * ease;
		const ey = n.oy + (ty - n.oy) * ease;
		const kf = n.kf * K.field * scale;
		n.nax += (kf * (ex - n.x)) / n.m - K.center * n.x * scale / n.m;
		n.nay += (kf * (ey - n.y)) / n.m - K.center * n.y * scale / n.m;
	}
}

// 速度 Verlet 一步；alpha 自然冷却，静止后进入睡眠（stepGalaxySim 立即返回）
function stepGalaxySim(sim, dt) {
	if (!sim || !Array.isArray(sim.nodes)) return { moved: false, asleep: true, alpha: 0, maxSpeed: 0 };
	if (sim.asleep) return { moved: false, asleep: true, alpha: sim.alpha, maxSpeed: 0 };
	let step = Number(dt);
	if (!(step > 0)) step = 1 / 60;
	step = Math.min(step, 1 / 20);
	const nodes = sim.nodes;
	const K = GAL_K;
	const half = 0.5 * step * step;

	for (const n of nodes) {
		if (n.fx != null && n.fy != null) {
			n.x = n.fx;
			n.y = n.fy;
			n.vx = 0;
			n.vy = 0;
			continue;
		}
		n.x += n.vx * step + n.ax * half;
		n.y += n.vy * step + n.ay * half;
		if (n.x > 20000) n.x = 20000;
		else if (n.x < -20000) n.x = -20000;
		if (n.y > 20000) n.y = 20000;
		else if (n.y < -20000) n.y = -20000;
	}
	sim.time += step;
	if (sim.morphT < 1) sim.morphT = Math.min(1, sim.morphT + step / GAL_MORPH_SEC);

	galAccumulate(sim, 0.25 + 0.75 * sim.alpha);

	// 冷却末段加大摩擦，睡眠前缓缓收住，不出现突兀的急停
	const damp = Math.exp(-K.damp * (1 + 5 * (1 - Math.min(1, sim.alpha * 8))) * step);
	let maxSpeed = 0;
	for (const n of nodes) {
		if (n.fx != null && n.fy != null) {
			n.ax = 0;
			n.ay = 0;
			continue;
		}
		n.vx += 0.5 * (n.ax + n.nax) * step;
		n.vy += 0.5 * (n.ay + n.nay) * step;
		n.ax = n.nax;
		n.ay = n.nay;
		n.vx *= damp;
		n.vy *= damp;
		const sp = Math.sqrt(n.vx * n.vx + n.vy * n.vy);
		if (sp > K.vmax) {
			n.vx *= K.vmax / sp;
			n.vy *= K.vmax / sp;
		}
		if (sp > maxSpeed) maxSpeed = sp;
	}

	sim.alpha *= Math.exp(-step / GAL_ALPHA_TAU);
	if (sim.morphT >= 1 && (sim.alpha < GAL_ALPHA_MIN || (sim.alpha < 0.03 && maxSpeed < 6))) {
		sim.asleep = true;
		sim.alpha = 0;
		for (const n of nodes) {
			n.vx = 0;
			n.vy = 0;
		}
	}
	return { moved: true, asleep: sim.asleep, alpha: sim.alpha, maxSpeed: maxSpeed };
}

// 同步预演到静止（SVG 降级与单测用）；返回步数
function galSettle(sim, maxSteps, dt) {
	const limit = Math.max(1, Math.floor(Number(maxSteps) || 420));
	const step = Number(dt) > 0 ? Number(dt) : 1 / 60;
	let n = 0;
	while (n < limit && sim && !sim.asleep) {
		stepGalaxySim(sim, step);
		n++;
	}
	return n;
}

// 临界阻尼飞行镜头（SmoothDamp 闭式近似：任意 dt 稳定、无过冲）
function stepCamera(cam, target, dt) {
	if (!cam) return cam;
	const tg = target || cam;
	const step = clampNum(dt, 0, 0.1);
	const omega = 8.6;
	if (step <= 0) return cam;
	const keys = [["x", "vx"], ["y", "vy"], ["zoom", "vz"]];
	const decay = 1 / (1 + omega * step + 0.48 * omega * omega * step * step + 0.235 * omega * omega * omega * step * step * step);
	for (const pair of keys) {
		const k = pair[0];
		const v = pair[1];
		const goal = k === "zoom" ? clampNum(tg[k], GAL_ZOOM_MIN, GAL_ZOOM_MAX) : Number(tg[k]) || 0;
		const vel = Number(cam[v]) || 0;
		const change = (Number(cam[k]) || 0) - goal;
		const temp = (vel + omega * change) * step;
		cam[v] = (vel - omega * temp) * decay;
		cam[k] = goal + (change + temp) * decay;
	}
	cam.zoom = clampNum(cam.zoom, GAL_ZOOM_MIN, GAL_ZOOM_MAX);
	return cam;
}

function galCameraSettled(cam, target) {
	if (!cam || !target) return true;
	return Math.abs(cam.x - target.x) < 0.25 && Math.abs(cam.y - target.y) < 0.25
		&& Math.abs(cam.zoom - clampNum(target.zoom, GAL_ZOOM_MIN, GAL_ZOOM_MAX)) < 0.002
		&& Math.abs(cam.vx || 0) < 0.5 && Math.abs(cam.vy || 0) < 0.5 && Math.abs(cam.vz || 0) < 0.01;
}

function galToWorld(cam, vw, vh, sx, sy) {
	return { x: cam.x + (sx - vw / 2) / cam.zoom, y: cam.y + (sy - vh / 2) / cam.zoom };
}

function galToScreen(cam, vw, vh, wx, wy) {
	return { x: (wx - cam.x) * cam.zoom + vw / 2, y: (wy - cam.y) * cam.zoom + vh / 2 };
}

// 取景：把全体星体框进视口
function galFitCamera(sim, vw, vh, pad) {
	const nodes = sim && sim.nodes ? sim.nodes : [];
	if (!nodes.length) return { x: 0, y: 0, zoom: 1 };
	let x0 = Infinity;
	let y0 = Infinity;
	let x1 = -Infinity;
	let y1 = -Infinity;
	for (const n of nodes) {
		if (n.x - n.r < x0) x0 = n.x - n.r;
		if (n.x + n.r > x1) x1 = n.x + n.r;
		if (n.y - n.r < y0) y0 = n.y - n.r;
		if (n.y + n.r > y1) y1 = n.y + n.r;
	}
	const p = pad == null ? 80 : pad;
	const bw = Math.max(80, x1 - x0);
	const bh = Math.max(80, y1 - y0);
	const z = Math.min((Math.max(120, vw) - p * 2) / bw, (Math.max(120, vh) - p * 2) / bh);
	return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom: clampNum(z, GAL_ZOOM_MIN, 1.35) };
}

// 点击飞行：让星体落在视口左侧 38%（窄屏则居上，给底部检视面板让位）
function galFlyTarget(node, vw, vh, zoom) {
	const z = clampNum(zoom, GAL_ZOOM_MIN, GAL_ZOOM_MAX);
	const wide = vw >= 760;
	const ax = wide ? 0.38 : 0.5;
	const ay = wide ? 0.5 : 0.34;
	return { x: node.x - (vw * ax - vw / 2) / z, y: node.y - (vh * ay - vh / 2) / z, zoom: z };
}

// 命中检测：世界坐标 + 当前缩放，保证屏幕上至少 10px 的可点区域
function hitTestGalaxyNode(sim, worldX, worldY, zoom) {
	if (!sim || !Array.isArray(sim.nodes)) return null;
	const z = clampNum(zoom == null ? 1 : zoom, GAL_ZOOM_MIN, GAL_ZOOM_MAX);
	let best = null;
	let bestScore = Infinity;
	for (const n of sim.nodes) {
		const reach = Math.max(n.r + 3, 10 / z);
		const dx = n.x - worldX;
		const dy = n.y - worldY;
		const d = Math.sqrt(dx * dx + dy * dy);
		if (d > reach) continue;
		const score = d - n.r * 0.35 + (n.kind === "topic" ? 4 : 0);
		if (score < bestScore) {
			bestScore = score;
			best = n;
		}
	}
	return best;
}

function galNeighborIds(sim, id) {
	const n = sim && sim.index ? sim.index.get(String(id)) : null;
	if (!n) return [];
	const out = [];
	for (const j of sim.adj[n.idx]) out.push(sim.nodes[j].id);
	return out;
}

// 溯源目标：直接邻居 ∪ 声明的 prov / epIds / topics（仅限星海中真实存在的星体）
function galProvenanceTargets(sim, id) {
	const n = sim && sim.index ? sim.index.get(String(id)) : null;
	if (!n) return [];
	const seen = new Set();
	const out = [];
	const add = (raw) => {
		const key = String(raw);
		if (key === n.id || seen.has(key) || !sim.index.has(key)) return;
		seen.add(key);
		out.push(key);
	};
	for (const j of sim.adj[n.idx]) add(sim.nodes[j].id);
	for (const field of ["prov", "epIds", "topics"]) {
		if (Array.isArray(n[field])) n[field].forEach(add);
	}
	return out;
}

// 边的二次贝塞尔控制点（偏移方向由端点哈希决定，稳定不抖动）
function galEdgeControl(ax, ay, bx, by, seed) {
	const mx = (ax + bx) / 2;
	const my = (ay + by) / 2;
	const dx = bx - ax;
	const dy = by - ay;
	const len = Math.sqrt(dx * dx + dy * dy) || 1;
	const sign = galUnit(seed == null ? "e" : seed, "bend") > 0.5 ? 1 : -1;
	const bend = len * 0.16 * sign;
	return { x: mx - (dy / len) * bend, y: my + (dx / len) * bend };
}

function galBezierPoint(ax, ay, cx, cy, bx, by, t) {
	const u = 1 - t;
	return { x: u * u * ax + 2 * u * t * cx + t * t * bx, y: u * u * ay + 2 * u * t * cy + t * t * by };
}

// 当前引力场的背景导引几何（画布与 SVG 降级共用）
function galFieldGuides(sim) {
	const field = sim ? sim.field : "constellation";
	if (field === "platforms") {
		const wells = galPlatformWells();
		return { field: field, wells: GAL_PLATFORM_ORDER.map((k) => Object.assign({ r: 148 }, wells[k])), rings: [] };
	}
	if (field === "spiral") {
		const maxAge = sim.maxAge || 7;
		const rings = [];
		for (const age of [1, 7, 30, 90]) {
			if (age > maxAge * 1.04) continue;
			rings.push({ r: galSpiralPoint(age, maxAge).r, label: age + " 天", age: age });
		}
		rings.unshift({ r: galSpiralPoint(0, maxAge).r, label: "今天", age: 0 });
		return { field: field, wells: [], rings: rings, maxAge: maxAge };
	}
	if (field === "ebbinghaus") {
		const r85 = galRetentionRadius(0.85, false);
		const r60 = galRetentionRadius(0.6, false);
		return {
			field: field,
			wells: [],
			rings: [{ r: r85, label: "85%", level: 0.85 }, { r: r60, label: "60%", level: 0.6 }],
			band: { r0: r60, r1: r60 + 170 },
		};
	}
	return { field: field, wells: [], rings: [] };
}

function galMatchNode(n, query) {
	const q = String(query == null ? "" : query).trim().toLowerCase();
	if (!q) return false;
	const hay = [n.label, n.summary, n.text, n.day, n.platform, n.dreamKind, Array.isArray(n.kw) ? n.kw.join(" ") : ""]
		.filter(Boolean).join(" ").toLowerCase();
	return hay.includes(q);
}

function galSearchIds(sim, query) {
	const out = new Set();
	if (!sim || !String(query || "").trim()) return out;
	for (const n of sim.nodes) if (galMatchNode(n, query)) out.add(n.id);
	return out;
}

function galStats(sim) {
	const nodes = sim && sim.nodes ? sim.nodes : [];
	let extent = 0;
	let finite = true;
	for (const n of nodes) {
		if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) finite = false;
		const d = Math.sqrt(n.x * n.x + n.y * n.y);
		if (d > extent) extent = d;
	}
	return { nodes: nodes.length, links: sim && sim.links ? sim.links.length : 0, alpha: sim ? sim.alpha : 0, asleep: !!(sim && sim.asleep), extent: extent, finite: finite };
}

__test.GAL_FIELDS = GAL_FIELDS;
__test.createGalaxySim = createGalaxySim;
__test.stepGalaxySim = stepGalaxySim;
__test.setGalaxyField = setGalaxyField;
__test.stepCamera = stepCamera;
__test.hitTestGalaxyNode = hitTestGalaxyNode;
__test.galSettle = galSettle;
__test.galReheat = galReheat;
__test.galFitCamera = galFitCamera;
__test.galFlyTarget = galFlyTarget;
__test.galFieldGuides = galFieldGuides;
__test.galRetentionRadius = galRetentionRadius;
__test.galSpiralPoint = galSpiralPoint;
__test.galProvenanceTargets = galProvenanceTargets;
__test.galNeighborIds = galNeighborIds;
__test.galSearchIds = galSearchIds;
__test.galStats = galStats;
__test.galToWorld = galToWorld;
__test.galToScreen = galToScreen;
__test.galEdgeControl = galEdgeControl;
__test.galPlatformKey = galPlatformKey;
__test.galUnit = galUnit;
