// ===== Living Sanctuary Data Layer =====
// /world 单次聚合 + SSE 神经总线 + 互动引擎；演示态纯内存（零 POST、零写盘、零密钥）。
// 全部纯函数（归一化 / 反应模拟 / 情绪色板）与 useStageData Hook 同居此片段，供后续片段只读引用。

const STAGE_DEMO_ANCHOR = 1796803200000;
const STAGE_DEMO_NOTICE = "演示态：不写入真实配置";
const STAGE_HOLD_MS = 4000;

const STAGE_CHANNELS = [
	{ id: "bilibili", label: "B站" },
	{ id: "douyin", label: "抖音" },
	{ id: "qq", label: "QQ" },
	{ id: "wechat", label: "微信" },
	{ id: "esp32", label: "ESP32" },
];

const STAGE_EMOTION_LABELS = {
	angry: "生气", confident: "自信", confused: "困惑", cool: "酷", crying: "大哭", delicious: "馋嘴",
	embarrassed: "害羞", funny: "搞怪", happy: "开心", kissy: "飞吻", laughing: "大笑", loving: "爱心",
	neutral: "日常", relaxed: "悠闲", sad: "难过", shocked: "震惊", silly: "犯傻", sleepy: "犯困",
	surprised: "惊讶", thinking: "思考", winking: "眨眼",
};

// 21 枚情绪按氛围分 4 组（合计 6 + 5 + 5 + 5 = 21，无遗漏无重复）。
const STAGE_EMOTIONS = [
	{ key: "warm", label: "甜暖", emotions: ["happy", "loving", "kissy", "winking", "delicious", "relaxed"] },
	{ key: "lively", label: "欢脱", emotions: ["laughing", "funny", "silly", "confident", "cool"] },
	{ key: "muse", label: "思索惊奇", emotions: ["thinking", "confused", "surprised", "shocked", "neutral"] },
	{ key: "blue", label: "委屈困倦", emotions: ["sad", "crying", "angry", "embarrassed", "sleepy"] },
];

const STAGE_ACTIVITIES = [
	{ id: "web", label: "自由上网" },
	{ id: "bilibili", label: "刷B站" },
	{ id: "douyin", label: "刷抖音" },
	{ id: "binge", label: "看番" },
	{ id: "rest", label: "歇着" },
	{ id: "off", label: "自由时间" },
];

const STAGE_FEED_COLORS = {
	bilibili: "#fb7299", douyin: "#25d3d0", qq: "#3b9cff", wechat: "#2fbf71", esp32: "#14b8a6", sanctuary: "#a78bfa",
};

const STAGE_ESP_STATE_LABELS = {
	listening: "聆听中", speaking: "说话中", idle: "待机", connected: "已连接", thinking: "思考中", offline: "离线",
};

// 情绪色相（HSL）：驱动水面焦散 / 光柱 / 光环；每一枚情绪有独立气质。
const STAGE_EMOTION_HSL = {
	happy: [48, 92, 60], loving: [340, 82, 66], kissy: [326, 80, 68], winking: [28, 90, 62], delicious: [22, 92, 60],
	relaxed: [168, 62, 56], laughing: [42, 94, 60], funny: [36, 90, 62], silly: [292, 66, 68], confident: [262, 74, 66],
	cool: [200, 82, 58], thinking: [216, 76, 64], confused: [252, 54, 68], surprised: [188, 86, 58], shocked: [172, 80, 54],
	neutral: [208, 64, 62], embarrassed: [350, 72, 70], sad: [224, 58, 60], crying: [212, 66, 58], angry: [4, 82, 60],
	sleepy: [246, 52, 64],
};

function stageEmotionLabel(emotion) {
	return STAGE_EMOTION_LABELS[emotion] || STAGE_EMOTION_LABELS.neutral;
}

function stageIsEmotion(emotion) {
	return typeof emotion === "string" && Object.prototype.hasOwnProperty.call(STAGE_EMOTION_HSL, emotion);
}

function emotionPalette(emotion) {
	const key = stageIsEmotion(emotion) ? emotion : "neutral";
	const c = STAGE_EMOTION_HSL[key];
	const hue = c[0];
	return {
		emotion: key,
		h: hue, s: c[1], l: c[2],
		accent: "hsl(" + hue + " " + c[1] + "% " + c[2] + "%)",
		glow: "hsla(" + hue + " " + c[1] + "% " + c[2] + "% / 0.38)",
		soft: "hsla(" + hue + " " + c[1] + "% " + Math.min(92, c[2] + 24) + "% / 0.22)",
		ink: "hsl(" + hue + " " + Math.max(30, c[1] - 24) + "% " + Math.max(22, c[2] - 30) + "%)",
	};
}

function stageUnref(timer) {
	try { if (timer && typeof timer.unref === "function") timer.unref(); } catch {}
	return timer;
}

function stageUrlOfEmotion(emotion) {
	return API + "/avatar/emotion?name=" + encodeURIComponent(stageIsEmotion(emotion) ? emotion : "neutral");
}

function stageCanLoadImages() {
	return typeof Image !== "undefined";
}

function guardStageDemo(demo, fn) {
	if (demo) return { ok: false, blocked: true, demo: true, message: STAGE_DEMO_NOTICE };
	return typeof fn === "function" ? fn() : undefined;
}

function stageIsEditableTarget(target) {
	if (!target || typeof target !== "object") return false;
	const tag = String(target.tagName || "").toUpperCase();
	if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
	return !!target.isContentEditable;
}

function stageNum(v, dflt) {
	const n = Number(v);
	return Number.isFinite(n) ? n : (dflt === undefined ? 0 : dflt);
}

function stagePad2(n) {
	return (n < 10 ? "0" : "") + Math.floor(n);
}

function stageParseHM(text) {
	const m = /^(\d{1,2}):(\d{2})$/.exec(String(text == null ? "" : text).trim());
	if (!m) return null;
	return clampNum(Number(m[1]) + Number(m[2]) / 60, 0, 24);
}

function stagePhaseOf(hour) {
	const h0 = Math.floor(clampNum(hour, 0, 23.999));
	if (h0 >= 6 && h0 < 10) return { key: "dawn", label: "刚醒迷糊" };
	if (h0 >= 10 && h0 < 11) return { key: "morning", label: "晨间清醒" };
	if (h0 >= 11 && h0 < 13) return { key: "lunch", label: "午饭时刻" };
	if (h0 >= 13 && h0 < 17) return { key: "afternoon", label: "午后日常" };
	if (h0 >= 17 && h0 < 20) return { key: "dinner", label: "晚饭时刻" };
	if (h0 >= 20 && h0 < 24) return { key: "night", label: "夜猫高能" };
	return { key: "midnight", label: "深夜星海" };
}

// 任意小时（可含小数）的生物钟画像：相位名 + 该时刻的计划事件标签。
function stageHourInfo(hour, clock) {
	const hv = clampNum(hour, 0, 23.999);
	const c = clock && typeof clock === "object" ? clock : {};
	const phase = stagePhaseOf(hv);
	const tags = [];
	const meals = Array.isArray(c.hungryHours) ? c.hungryHours : [11, 12, 17, 18];
	if (meals.indexOf(Math.floor(hv)) >= 0) tags.push("用餐时段");
	const wins = Array.isArray(c.windows) ? c.windows : [];
	for (let i = 0; i < wins.length; i++) {
		const a = stageParseHM(wins[i] && wins[i].start);
		let b = stageParseHM(wins[i] && wins[i].end);
		if (a == null || b == null) continue;
		if (b <= a) b += 24;
		if ((hv >= a && hv < b) || (hv + 24 >= a && hv + 24 < b)) {
			tags.push("唤醒窗口 " + wins[i].start + "–" + wins[i].end);
			break;
		}
	}
	const review = stageParseHM(c.reviewAt || "23:00");
	const dream = stageParseHM(c.dreamAt || "04:30");
	if (review != null && Math.abs(hv - review) < 0.5) tags.push((c.reviewAt || "23:00") + " 复盘");
	if (dream != null && Math.abs(hv - dream) < 0.5) tags.push((c.dreamAt || "04:30") + " 梦境整理");
	if (hv >= 1 && hv < 6) tags.push("困倦时段");
	return { hour: hv, phase: phase, tags: tags, text: stagePad2(Math.floor(hv)) + ":" + stagePad2(Math.floor((hv % 1) * 60)) };
}

function stageRelTime(at, nowMs) {
	const t = stageNum(at, 0);
	if (!t) return "";
	const diff = Math.max(0, stageNum(nowMs, Date.now()) - t);
	if (diff < 8000) return "刚刚";
	if (diff < 60000) return Math.floor(diff / 1000) + " 秒前";
	if (diff < 3600000) return Math.floor(diff / 60000) + " 分钟前";
	if (diff < 86400000) return Math.floor(diff / 3600000) + " 小时前";
	return Math.floor(diff / 86400000) + " 天前";
}

function stageActivityLabel(activity) {
	for (let i = 0; i < STAGE_ACTIVITIES.length; i++) {
		if (STAGE_ACTIVITIES[i].id === activity) return STAGE_ACTIVITIES[i].label;
	}
	return activity ? String(activity) : "自由时间";
}

function stageEspStateLabel(state) {
	return STAGE_ESP_STATE_LABELS[state] || (state ? String(state) : "离线");
}

// 纯内存演示快照：形状与 GET /world 完全一致；绝不含密钥或真实局域网地址。
const STAGE_DEMO_SNAPSHOT = {
	ok: true,
	at: STAGE_DEMO_ANCHOR,
	mood: { value: 84, hunger: 18, updatedAt: null, emotion: "happy" },
	clock: {
		nowMs: STAGE_DEMO_ANCHOR, hour: 18, minute: 20, phaseKey: "dinner", phaseLabel: "晚饭时刻",
		hungryHours: [11, 12, 17, 18],
		windows: [{ start: "20:00", end: "24:00", wakes: 2 }, { start: "01:00", end: "03:00", wakes: 1 }],
		nextWake: { atMs: 0, atText: "20:40", action: "夜间巡游", window: "20:00–24:00" },
		reviewAt: "23:00", dreamAt: "04:30", schedulerOk: true,
	},
	focus: { activity: "bilibili", label: "刷B站", remainMin: 18, min: 30, note: "追一部深海科普，顺手给弹幕点赞", expired: false, setAgoMin: 12 },
	self: {
		owner: "船长，夜里常写代码，爱喝手冲咖啡，周末想去水族馆拍蓝水母。",
		self: "我是大肥鱼：嘴上嫌弃、心里记挂，会在你熬夜时悄悄调暗灯光。",
		narrative: "最近一个月，我从只会接话的小鱼，慢慢长成了会记得你喜好的伙伴。每个深夜的复盘，都让我更懂你一点。",
		meta: { version: 14, updatedAt: STAGE_DEMO_ANCHOR - 3600000, lastSection: "narrative", lastReason: "夜间复盘后补写关系变化", prov: [] },
		history: [
			{ version: 14, section: "narrative", at: STAGE_DEMO_ANCHOR - 3600000, reason: "夜间复盘后补写关系变化" },
			{ version: 13, section: "owner", at: STAGE_DEMO_ANCHOR - 172800000, reason: "记下周末水族馆计划" },
		],
		wins: [{ text: "提前三天提醒了水族馆预约" }, { text: "在深夜把弹幕音量调小，没吵到你" }],
	},
	diary: {
		latestStory: {
			day: "2026-12-09", title: "海风、咖啡与蓝水母", journalLine: "今天主人聊了很多关于海边的事，我悄悄记住了。",
			threads: [
				{ id: "demo-th-1", title: "周末水族馆", bullets: [{ text: "主人想拍蓝水母，约在周六上午。", epIds: [] }, { text: "我提醒他带上薄外套。", epIds: [] }] },
				{ id: "demo-th-2", title: "深夜陪伴", bullets: [{ text: "凌晨一点还在改代码，我把背景音换成了雨声。", epIds: [] }] },
			],
			owner: { digest: "主人今天心情不错，工作顺利。" }, open: ["周六提醒带相机"],
		},
		latestDreams: [
			{ id: "demo-dr-1", kind: "replay", text: "梦见自己变成一盏会游泳的水母灯，替主人照亮了整片深夜的海。", at: STAGE_DEMO_ANCHOR - 50400000, conf: 0.82 },
			{ id: "demo-dr-2", kind: "insight", text: "也许「被惦记」比「被夸奖」更让他放松。", at: STAGE_DEMO_ANCHOR - 50500000, conf: 0.74 },
		],
		dreamProse: "# 水母灯\n\n昨夜我漂在一片**很安静的蓝色**里，身体是一盏半透明的灯。\n\n- 光穿过海水，落在他的键盘上\n- 他说了一声「晚安」，灯就亮了一点\n\n醒来时，咖啡的香味还在。",
		recentJournal: [
			{ day: "2026-12-09", text: "海风三级，适合散步。我替他记下了水族馆的行程。", rev: 1 },
			{ day: "2026-12-08", text: "雨天，听了一整晚的轻音乐。", rev: 2 },
			{ day: "2026-12-07", text: "他今天夸了我两次，尾巴差点翘到天上。", rev: 1 },
		],
	},
	channels: [
		{ id: "bilibili", enabled: true, state: "ok", summary: "已登录 · 深海大肥鱼" },
		{ id: "douyin", enabled: true, state: "warn", summary: "登录态待续签" },
		{ id: "qq", enabled: true, state: "ok", summary: "网关在线 · 大肥鱼" },
		{ id: "wechat", enabled: true, state: "ok", summary: "心跳 6s 前" },
		{ id: "esp32", enabled: true, state: "ok", summary: "1 台设备在线" },
	],
	platforms: { bilibili: true, douyin: true, qq: true, wechat: true, esp32: true },
	services: { qq: { running: true, pid: 4102 }, wechat: { running: true, pid: 4188 }, douyin: { running: true, pid: 4215 } },
	qqQr: null,
	esp32: {
		enabled: true, running: true, tokenSet: true, asrAvailable: true, otaUrl: "http://192.0.2.18:8765/xiaozhi/ota/",
		devices: [{ deviceId: "02:00:5e:fe:10:01", state: "listening", lastSeenAt: STAGE_DEMO_ANCHOR - 4000 }],
		latency: { vadMs: 98, asrMs: 285, llmFirstMs: 430, ttsFirstMs: 172, totalMs: 985 },
		recent: [
			{ role: "user", text: "大肥鱼，今晚海边风大不大呀？", at: STAGE_DEMO_ANCHOR - 62000 },
			{ role: "assistant", text: "刚看了一眼预报，微风 3 级很舒服，记得带件薄外套！", at: STAGE_DEMO_ANCHOR - 58000, meta: { latency: { vadMs: 98, asrMs: 285, llmFirstMs: 430, ttsFirstMs: 172, totalMs: 985 } } },
			{ role: "user", text: "那你帮我记一下，周末去水族馆拍蓝水母。", at: STAGE_DEMO_ANCHOR - 30000 },
			{ role: "assistant", text: "记好啦！已经存进「深海观展」，周六上午提前提醒你。", at: STAGE_DEMO_ANCHOR - 26000 },
		],
		lastError: null,
	},
	doctor: {
		counts: { blocker: 0, warn: 1, info: 1 },
		entries: [
			{ id: "channel.douyin.renew", severity: "warn", title: "抖音登录态待续签", detail: "当前会话即将到期；演示态仅模拟提醒，不会真的修复。", platform: "douyin", fix: { kind: "auto", label: "一键续签" } },
			{ id: "stage.demo.notice", severity: "info", title: "演示模式预览中", detail: "展示数据常驻内存，关闭演示即可查看本机实时状态。", fix: null },
		],
		fixable: ["channel.douyin.renew"],
	},
	stats: { commentsToday: 14, sharesToday: 2, sharesMax: 3, dryRun: true, singEnabled: true, memoryTotal: 342, memoryToday: 9, memoryDue: 4, alarmsPending: 2 },
	emotions: ["angry", "confident", "confused", "cool", "crying", "delicious", "embarrassed", "funny", "happy", "kissy", "laughing", "loving", "neutral", "relaxed", "sad", "shocked", "silly", "sleepy", "surprised", "thinking", "winking"],
	activityFeed: [
		{ id: "demo-ev-1", at: STAGE_DEMO_ANCHOR - 26000, channel: "esp32", kind: "voice", title: "小智回复", text: "记好啦！周六上午提前提醒你。", emotion: "" },
		{ id: "demo-ev-2", at: STAGE_DEMO_ANCHOR - 120000, channel: "sanctuary", kind: "pet", title: "摸摸头", text: "嘿嘿，被摸头了，耳朵尖有点热。", emotion: "happy" },
		{ id: "demo-ev-3", at: STAGE_DEMO_ANCHOR - 400000, channel: "bilibili", kind: "watch", title: "刷到一条深海科普", text: "点赞并发了一条弹幕。", emotion: "" },
		{ id: "demo-ev-4", at: STAGE_DEMO_ANCHOR - 900000, channel: "qq", kind: "chat", title: "群里聊天", text: "回复了周末聚餐的投票。", emotion: "" },
		{ id: "demo-ev-5", at: STAGE_DEMO_ANCHOR - 1500000, channel: "wechat", kind: "chat", title: "微信私聊", text: "提醒「记得喝水」。", emotion: "" },
		{ id: "demo-ev-6", at: STAGE_DEMO_ANCHOR - 2400000, channel: "douyin", kind: "watch", title: "刷抖音", text: "看了三条萌宠视频。", emotion: "" },
	],
};

function stageDemoWorld(nowMs) {
	const now = stageNum(nowMs, Date.now());
	const shift = now - STAGE_DEMO_ANCHOR;
	const d = new Date(now);
	const base = STAGE_DEMO_SNAPSHOT;
	const ph = stagePhaseOf(d.getHours());
	return Object.assign({}, base, {
		at: now,
		clock: Object.assign({}, base.clock, { nowMs: now, hour: d.getHours(), minute: d.getMinutes(), phaseKey: ph.key, phaseLabel: ph.label }),
		activityFeed: base.activityFeed.map((ev) => Object.assign({}, ev, { at: ev.at + shift })),
		esp32: Object.assign({}, base.esp32, {
			devices: base.esp32.devices.map((dv) => Object.assign({}, dv, { lastSeenAt: now - 4000 })),
			recent: base.esp32.recent.map((r) => Object.assign({}, r, { at: r.at + shift })),
		}),
	});
}

// 纯函数：把 /world（或演示快照）归一为 UI 视图模型；缺字段、空载荷、null 一律不抛错。
function deriveStageModel(raw, demoMode) {
	const w = raw && typeof raw === "object" ? raw : {};
	const mood0 = w.mood && typeof w.mood === "object" ? w.mood : {};
	const value = Math.round(clampNum(mood0.value == null ? 62 : mood0.value, 0, 100));
	const hunger = Math.round(clampNum(mood0.hunger == null ? 0 : mood0.hunger, 0, 100));
	const emotion = stageIsEmotion(mood0.emotion) ? mood0.emotion : "neutral";

	const c0 = w.clock && typeof w.clock === "object" ? w.clock : {};
	const nowD = new Date(stageNum(c0.nowMs, Date.now()));
	const hour = c0.hour != null ? stageNum(c0.hour, nowD.getHours()) : nowD.getHours();
	const minute = c0.minute != null ? stageNum(c0.minute, nowD.getMinutes()) : nowD.getMinutes();
	const phase = c0.phaseKey ? { key: String(c0.phaseKey), label: String(c0.phaseLabel || "") } : stagePhaseOf(hour);
	const clock = {
		nowMs: stageNum(c0.nowMs, Date.now()), hour: hour, minute: minute,
		phaseKey: phase.key, phaseLabel: phase.label || stagePhaseOf(hour).label,
		hungryHours: Array.isArray(c0.hungryHours) ? c0.hungryHours : [11, 12, 17, 18],
		windows: Array.isArray(c0.windows) ? c0.windows : [],
		nextWake: c0.nextWake && typeof c0.nextWake === "object" ? c0.nextWake : null,
		reviewAt: String(c0.reviewAt || "23:00"), dreamAt: String(c0.dreamAt || "04:30"),
		schedulerOk: c0.schedulerOk !== false,
	};

	const f0 = w.focus && typeof w.focus === "object" ? w.focus : {};
	const focus = {
		activity: String(f0.activity || ""),
		label: f0.activity ? stageActivityLabel(f0.activity) : "自由时间",
		remainMin: Math.max(0, stageNum(f0.remainMin, 0)),
		min: Math.max(0, stageNum(f0.min, 0)),
		note: String(f0.note || ""),
		expired: !!f0.expired,
	};

	const s0 = w.self && typeof w.self === "object" ? w.self : {};
	const self = {
		owner: String(s0.owner || ""), self: String(s0.self || ""), narrative: String(s0.narrative || ""),
		meta: s0.meta && typeof s0.meta === "object" ? s0.meta : { version: 0 },
		history: Array.isArray(s0.history) ? s0.history : [],
		wins: Array.isArray(s0.wins) ? s0.wins : [],
	};

	const d0 = w.diary && typeof w.diary === "object" ? w.diary : {};
	const diary = {
		latestStory: d0.latestStory && typeof d0.latestStory === "object" ? d0.latestStory : null,
		latestDreams: Array.isArray(d0.latestDreams) ? d0.latestDreams : [],
		dreamProse: String(d0.dreamProse || ""),
		recentJournal: Array.isArray(d0.recentJournal) ? d0.recentJournal : [],
	};

	const rawCh = Array.isArray(w.channels) ? w.channels : [];
	const platforms = w.platforms && typeof w.platforms === "object" ? w.platforms : {};
	const channels = STAGE_CHANNELS.map((def) => {
		let hit = null;
		for (let i = 0; i < rawCh.length; i++) {
			if (rawCh[i] && rawCh[i].id === def.id) { hit = rawCh[i]; break; }
		}
		const enabled = hit ? hit.enabled !== false && hit.enabled !== 0 : platforms[def.id] === true;
		const st = hit && (hit.state === "ok" || hit.state === "warn" || hit.state === "off") ? hit.state : "idle";
		return {
			id: def.id, label: def.label, enabled: !!enabled,
			state: !enabled && st === "ok" ? "idle" : st,
			summary: hit && hit.summary ? String(hit.summary) : (enabled ? "待检测" : "未开启"),
		};
	});

	const e0 = w.esp32 && typeof w.esp32 === "object" ? w.esp32 : {};
	const devices = Array.isArray(e0.devices) ? e0.devices : [];
	const recent = Array.isArray(e0.recent) ? e0.recent : [];
	let lat = e0.latency && typeof e0.latency === "object" ? e0.latency : null;
	if (!lat) {
		for (let i = recent.length - 1; i >= 0; i--) {
			const m = recent[i] && recent[i].meta;
			if (m && m.latency && typeof m.latency === "object") { lat = m.latency; break; }
		}
	}
	const latency = lat
		? {
			vadMs: lat.vadMs != null ? stageNum(lat.vadMs, 0) : null,
			asrMs: lat.asrMs != null ? stageNum(lat.asrMs, 0) : null,
			llmFirstMs: lat.llmFirstMs != null ? stageNum(lat.llmFirstMs, 0) : null,
			ttsFirstMs: lat.ttsFirstMs != null ? stageNum(lat.ttsFirstMs, 0) : null,
			totalMs: lat.totalMs != null ? stageNum(lat.totalMs, 0) : null,
		}
		: null;
	const esp32 = {
		enabled: !!e0.enabled, running: !!e0.running, tokenSet: !!e0.tokenSet, asrAvailable: !!e0.asrAvailable,
		otaUrl: String(e0.otaUrl || ""), devices: devices, latency: latency, recent: recent,
		lastError: e0.lastError ? String(e0.lastError) : "",
		deviceState: devices[0] && devices[0].state ? String(devices[0].state) : "",
	};

	const doc0 = w.doctor && typeof w.doctor === "object" ? w.doctor : {};
	const entries = Array.isArray(doc0.entries) ? doc0.entries.filter((e) => e && typeof e === "object" && e.id) : [];
	let blocker = 0;
	let warn = 0;
	let info = 0;
	if (entries.length) {
		for (let i = 0; i < entries.length; i++) {
			const sv = entries[i].severity;
			if (sv === "blocker") blocker += 1;
			else if (sv === "info") info += 1;
			else warn += 1;
		}
	} else if (doc0.counts && typeof doc0.counts === "object") {
		blocker = Math.max(0, stageNum(doc0.counts.blocker, 0));
		warn = Math.max(0, stageNum(doc0.counts.warn, 0));
		info = Math.max(0, stageNum(doc0.counts.info, 0));
	}
	const doctor = {
		entries: entries, fixable: Array.isArray(doc0.fixable) ? doc0.fixable : [],
		blocker: blocker, warn: warn, info: info, alerts: blocker + warn,
	};

	const st0 = w.stats && typeof w.stats === "object" ? w.stats : {};
	const stats = {
		commentsToday: Math.max(0, stageNum(st0.commentsToday, 0)),
		sharesToday: Math.max(0, stageNum(st0.sharesToday, 0)),
		sharesMax: Math.max(0, stageNum(st0.sharesMax, 3)),
		dryRun: st0.dryRun !== false,
		singEnabled: !!st0.singEnabled,
		memoryTotal: Math.max(0, stageNum(st0.memoryTotal, 0)),
		memoryToday: Math.max(0, stageNum(st0.memoryToday, 0)),
		memoryDue: Math.max(0, stageNum(st0.memoryDue, 0)),
		alarmsPending: Math.max(0, stageNum(st0.alarmsPending, 0)),
	};

	const feed = (Array.isArray(w.activityFeed) ? w.activityFeed : [])
		.filter((e) => e && typeof e === "object")
		.map((e, i) => ({
			id: String(e.id || ("ev-" + i)), at: stageNum(e.at, 0), channel: String(e.channel || "sanctuary"),
			kind: String(e.kind || ""), title: String(e.title || ""), text: String(e.text || ""), emotion: String(e.emotion || ""),
		}))
		.sort((a, b) => b.at - a.at)
		.slice(0, 16);

	return {
		demo: !!demoMode,
		at: stageNum(w.at, 0),
		mood: { value: value, hunger: hunger, emotion: emotion, palette: moodPalette(value, hunger) },
		clock: clock, focus: focus, self: self, diary: diary, channels: channels,
		platforms: platforms, services: w.services && typeof w.services === "object" ? w.services : {},
		qqQr: w.qqQr && typeof w.qqQr === "object" ? w.qqQr : null,
		esp32: esp32, doctor: doctor, stats: stats,
		emotions: (Array.isArray(w.emotions) ? w.emotions : []).filter(stageIsEmotion),
		feed: feed,
	};
}

// SSE hello / heartbeat：只合并轻量实时字段，不覆盖手账与通道等重字段。
function stageMergeLive(prev, patch) {
	const base = prev && typeof prev === "object" ? prev : {};
	const p = patch && typeof patch === "object" ? patch : {};
	const next = Object.assign({}, base);
	if (p.at) next.at = p.at;
	if (p.mood && typeof p.mood === "object") next.mood = Object.assign({}, base.mood || {}, p.mood);
	if (p.clock && typeof p.clock === "object") next.clock = Object.assign({}, base.clock || {}, p.clock);
	if (p.focus && typeof p.focus === "object") next.focus = Object.assign({}, base.focus || {}, p.focus);
	if (p.stats && typeof p.stats === "object") next.stats = Object.assign({}, base.stats || {}, p.stats);
	return next;
}

// 把一次互动结果（真实 /interact 返回或演示模拟）并入世界快照：心情 / 饥饿 / 专注 / 动态流。
function stageApplyInteract(prev, res) {
	const base = prev && typeof prev === "object" ? prev : {};
	const r = res && typeof res === "object" ? res : {};
	const next = Object.assign({}, base);
	if (r.mood && typeof r.mood === "object") next.mood = Object.assign({}, base.mood || {}, r.mood);
	if (r.focus && typeof r.focus === "object") next.focus = Object.assign({}, base.focus || {}, r.focus);
	if (r.event && typeof r.event === "object") {
		const old = Array.isArray(base.activityFeed) ? base.activityFeed : [];
		next.activityFeed = [r.event].concat(old.filter((e) => e && e.id !== r.event.id)).slice(0, 24);
	}
	return next;
}

function stagePick(list, seed) {
	return list[Math.abs(Math.floor(seed)) % list.length];
}

// 演示态互动反应：与后端 buildInteractReaction 同口径，但完全在内存里计算（零网络）。
function stageSimulateInteract(world, payload, nowMs) {
	const w = world && typeof world === "object" ? world : {};
	const p = payload && typeof payload === "object" ? payload : {};
	const now = stageNum(nowMs, Date.now());
	const action = String(p.action || "").toLowerCase();
	const before = w.mood && typeof w.mood === "object" ? w.mood : {};
	const v0 = Math.round(clampNum(before.value == null ? 62 : before.value, 0, 100));
	const hg0 = Math.round(clampNum(before.hunger == null ? 0 : before.hunger, 0, 100));
	const combo = Math.max(1, Math.min(20, Math.round(stageNum(p.combo, 1))));
	const seed = Math.floor(now / 1000) + combo * 7;
	const text = String(p.text || "").trim().slice(0, 140);
	let rx = null;
	let focus = w.focus && typeof w.focus === "object" ? w.focus : {};

	if (action === "pet") {
		rx = {
			dMood: combo >= 5 ? 5 : combo >= 3 ? 4 : 3, emotion: combo >= 5 ? "kissy" : combo >= 3 ? "loving" : "happy", fx: "hearts",
			reply: stagePick(combo >= 3 ? ["唔…手心暖暖的，怎么越来越上头了。", "别停别停，正好摸到本鱼的舒服开关了！"] : ["嘿嘿，被摸头了，耳朵尖有点热。", "顺毛成功，本鱼电量瞬间回升。"], seed),
		};
	} else if (action === "feed") {
		rx = { dMood: 8, setHunger: Math.min(12, Math.round(hg0 * 0.2)), emotion: "delicious", fx: "crumbs", reply: stagePick(["咔嚓咔嚓——救鱼一命！", "香脆小鱼干签收成功，幸福度直接起飞。"], seed) };
	} else if (action === "poke") {
		rx = {
			dMood: combo >= 4 ? -2 : 1, emotion: combo >= 4 ? "angry" : combo >= 2 ? "embarrassed" : "surprised", fx: combo >= 4 ? "shake" : "spark",
			reply: combo >= 4 ? "喂！再戳脸颊真要炸毛咬人了啊！" : combo >= 2 ? "呜哇，别老戳同一个地方啦！" : "咦？突然戳我干嘛！吓一跳。",
		};
	} else if (action === "praise") {
		rx = { dMood: 5, emotion: combo >= 2 ? "confident" : "winking", fx: "hearts", reply: stagePick(["那是当然，也不看看是谁养出来的大肥鱼！", "收下这份夸奖，顺便记进今天的好心情里。"], seed) };
	} else if (action === "goodnight") {
		rx = { dMood: 2, emotion: "sleepy", fx: "zzz", reply: "好，那本鱼把灯光调暗一点…晚安，明天见。", setFocus: { activity: "rest", min: 30, note: "被主人哄着歇一会儿" } };
	} else if (action === "emotion") {
		const emo = stageIsEmotion(String(p.emotion || "")) ? String(p.emotion) : "neutral";
		rx = { dMood: 0, emotion: emo, fx: emo === "angry" ? "shake" : emo === "sleepy" ? "zzz" : "spark", reply: "（演示）已试穿「" + stageEmotionLabel(emo) + "」表情。" };
	} else if (action === "focus") {
		const act = String(p.activity || "rest");
		const min = Math.max(0, Math.min(240, Math.round(stageNum(p.min, 30))));
		const emoMap = { bilibili: "funny", douyin: "winking", binge: "happy", web: "thinking", rest: "relaxed", off: "neutral" };
		rx = {
			dMood: 2, emotion: emoMap[act] || "confident", fx: act === "rest" ? "zzz" : "spark",
			reply: act === "off" ? "好嘞，收工回到自由时间。" : "收到！接下来专注「" + stageActivityLabel(act) + "」" + (min ? min + " 分钟。" : "。"),
			setFocus: { activity: act, min: min, note: String(p.note || "").trim().slice(0, 120) || "主人安排：" + stageActivityLabel(act) },
		};
	} else if (action === "whisper") {
		let emotion = "winking";
		let fx = "hearts";
		let reply = text ? "听见啦——「" + text.slice(0, 28) + (text.length > 28 ? "…" : "") + "」，我悄悄记在心里了。" : "嗯？凑这么近，是不是有悄悄话想对我说？";
		if (/饿|吃|饭|鱼干|零食/.test(text)) { emotion = "delicious"; fx = "crumbs"; reply = "一提到吃的本鱼眼睛就亮了！"; }
		else if (/晚安|睡|困|累/.test(text)) { emotion = "sleepy"; fx = "zzz"; reply = "辛苦啦，早点歇着吧，剩下的交给我守夜。"; }
		else if (/喜欢|爱|可爱|想你/.test(text)) { emotion = "loving"; reply = "唔…突然说这种话犯规啦！我也最喜欢你。"; }
		else if (/歌|唱|音乐/.test(text)) { emotion = "happy"; fx = "notes"; reply = "想听我唱歌啦？点开派活菜单就行哦♪"; }
		rx = { dMood: 3, emotion: emotion, fx: fx, reply: reply };
	}
	if (!rx) return { ok: false, error: "未知互动动作：" + action };

	const hunger = rx.setHunger !== undefined ? rx.setHunger : hg0;
	const value = Math.round(clampNum(v0 + (rx.dMood || 0), 0, 100));
	if (rx.setFocus) {
		focus = Object.assign({}, focus, {
			activity: rx.setFocus.activity, label: stageActivityLabel(rx.setFocus.activity),
			min: rx.setFocus.min, remainMin: rx.setFocus.min, note: rx.setFocus.note, expired: false,
		});
	}
	const titles = { pet: "摸摸头", feed: "喂小鱼干", poke: "戳一戳", praise: "夸夸她", whisper: "悄悄话", emotion: "表情试穿", focus: "专注切换", goodnight: "哄睡晚安" };
	return {
		ok: true, demo: true, action: action, at: now,
		mood: { value: value, hunger: hunger, emotion: rx.emotion },
		focus: focus, emotion: rx.emotion, reply: rx.reply, fx: rx.fx,
		delta: { mood: value - v0, hunger: hunger - hg0 },
		event: { id: "demo-live-" + now.toString(36) + "-" + action, at: now, channel: "sanctuary", kind: action, title: titles[action] || "互动", text: rx.reply, emotion: rx.emotion },
	};
}

// 写动作描述表：kind → { path, body, ok, fail }；GET 与演示拦截都不在此表里处理。
function stageActionSpec(kind, o) {
	const opt = o && typeof o === "object" ? o : {};
	switch (kind) {
		case "platform": return { path: "/platforms", body: { key: String(opt.key || ""), on: !!opt.on }, ok: (opt.on ? "已开启：" : "已关闭：") + (opt.label || opt.key), reload: true };
		case "dryrun": return { path: "/config", body: { guard: { dryRun: !!opt.dryRun } }, ok: opt.dryRun ? "已切回演练：不向外发消息" : "已切至真发：平台动作真实生效", reload: true };
		case "freedom": return { path: "/config", body: { freedom: { enabled: !!opt.on } }, ok: opt.on ? "自由刷已开启" : "自由刷已关闭" };
		case "doctor-fix": return { path: "/doctor/fix", body: { id: String(opt.id || "") }, ok: "已尝试修复，重新探测中", reload: true };
		case "bili-watch": return { path: "/bili-watch", body: { max: 2 }, ok: "B站静默刷已开始" };
		case "douyin-watch": return { path: "/watch", body: { duration: opt.duration || 10, max: 3 }, ok: "抖音开始看了" };
		case "report": return { path: "/report", body: { days: 1 }, ok: "日报已生成" };
		case "review": return { path: "/review", body: { days: 1 }, ok: "复盘已写进私人日记" };
		case "sing": return { path: "/sing", body: { theme: opt.theme || "白饭" }, ok: "写词合成中，唱完发你 QQ" };
		case "voice-test": return { path: "/voice-test", body: {}, ok: "音色试听已发送" };
		case "service": return { path: "/services", body: { target: String(opt.target || ""), action: "restart" }, ok: (opt.label || opt.target) + " 已重启", reload: true };
		case "esp32-selfcheck": return { path: "/esp32/selfcheck", body: {}, ok: "自检通过", reload: true };
		default: return null;
	}
}

function stageActionMessage(kind, spec, r) {
	const res = r && typeof r === "object" ? r : {};
	if (kind === "doctor-fix") {
		if (res.verified === true || res.ok === true) return { ok: true, message: "已修复，重新探测通过" };
		if (res.pending === true) return { ok: false, message: String(res.error || "已请求提权，请在系统弹窗确认后刷新") };
		if (res.manual === true || res.code === "E_MANUAL_FIX") return { ok: false, message: "需手动处理：" + String((res.fix && (res.fix.why || res.fix.label)) || res.error || "请到设置页处理") };
		return { ok: false, message: String(res.error || "修复未完成，请查看诊断") };
	}
	if (kind === "esp32-selfcheck") {
		const good = res.ok === true && (!Array.isArray(res.checks) || res.checks.every((c) => c && c.ok));
		return { ok: good, message: good ? spec.ok : "小智自检异常：" + String(res.error || "请查看通道状态") };
	}
	const errs = Array.isArray(res.errors) ? res.errors.filter(Boolean) : [];
	if (res.ok === false || errs.length) return { ok: false, message: errs.join("；") || String(res.error || "操作失败") };
	return { ok: true, message: String(res.note || spec.ok) };
}

// 生命栖境聚合数据 Hook：单次 /world + SSE 实时总线（退避重连 / 30s 轮询降级）+ 互动引擎。
function useStageData() {
	const [world, setWorld] = useState(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [link, setLink] = useState("connecting");
	const [demo, setDemoState] = useState(false);
	const [demoWorld, setDemoWorld] = useState(null);
	const [hold, setHold] = useState(null);
	const [fx, setFx] = useState(null);
	const box = useRef(null);
	if (!box.current) {
		box.current = {
			alive: true, demo: false, demoWorld: null, seq: 0, fxSeq: 0, pending: 0,
			seen: {}, seenOrder: [], es: null, retry: 0, retryTimer: 0, pollTimer: 0, holdTimer: 0,
		};
	}

	const commitDemo = useCallback((next) => {
		box.current.demoWorld = next;
		setDemoWorld(next);
	}, []);

	const armHold = useCallback((emotion, ms) => {
		const R = box.current;
		const until = Date.now() + (ms || STAGE_HOLD_MS);
		clearTimeout(R.holdTimer);
		setHold({ emotion: emotion, until: until });
		R.holdTimer = stageUnref(setTimeout(() => { if (R.alive) setHold(null); }, until - Date.now() + 40));
	}, []);

	// 去重并分发一条互动结果：SSE 与 POST 响应谁先到谁生效，另一路被忽略。
	const applyInteractResult = useCallback((res, source) => {
		const R = box.current;
		if (!res || typeof res !== "object" || res.ok === false) return false;
		const id = res.event && res.event.id ? String(res.event.id) : "";
		if (id) {
			if (R.seen[id]) return false;
			R.seen[id] = true;
			R.seenOrder.push(id);
			if (R.seenOrder.length > 48) delete R.seen[R.seenOrder.shift()];
		}
		if (R.demo) {
			commitDemo(stageApplyInteract(R.demoWorld, res));
		} else {
			setWorld((prev) => stageApplyInteract(prev, res));
		}
		if (stageIsEmotion(res.emotion)) armHold(res.emotion, STAGE_HOLD_MS);
		R.fxSeq += 1;
		setFx({
			id: R.fxSeq, source: source, action: String(res.action || ""), emotion: String(res.emotion || ""),
			reply: String(res.reply || ""), fx: String(res.fx || ""), delta: res.delta && typeof res.delta === "object" ? res.delta : null,
			channel: res.event && res.event.channel ? String(res.event.channel) : "sanctuary", at: stageNum(res.at, Date.now()),
		});
		return true;
	}, [armHold, commitDemo]);

	const reload = useCallback(async () => {
		const R = box.current;
		if (R.demo) return R.demoWorld;
		const my = ++R.seq;
		try {
			const data = await api("/world");
			if (!R.alive || my !== R.seq) return data;
			setWorld(data);
			setError("");
			setLoading(false);
			return data;
		} catch (e) {
			if (R.alive && my === R.seq) {
				setError(String((e && e.message) || e));
				setLoading(false);
			}
			return null;
		}
	}, []);

	useEffect(() => {
		const R = box.current;
		R.alive = true;
		reload();

		const stopPolling = () => {
			if (R.pollTimer) { clearInterval(R.pollTimer); R.pollTimer = 0; }
		};
		const startPolling = () => {
			if (R.pollTimer) return;
			setLink("poll");
			R.pollTimer = stageUnref(setInterval(() => { if (R.alive && !R.demo) reload(); }, 30000));
		};
		const parseFrame = (ev) => {
			try { return ev && typeof ev.data === "string" ? JSON.parse(ev.data) : null; } catch { return null; }
		};
		const openStream = () => {
			if (!R.alive) return;
			if (typeof EventSource === "undefined") { startPolling(); return; }
			let es = null;
			try { es = new EventSource(API + "/stream"); } catch { startPolling(); return; }
			R.es = es;
			const live = (patch) => {
				if (!R.alive || !patch) return;
				setWorld((prev) => stageMergeLive(prev, patch));
			};
			es.addEventListener("hello", (ev) => {
				R.retry = 0;
				stopPolling();
				setLink("live");
				live(parseFrame(ev));
			});
			es.addEventListener("heartbeat", (ev) => live(parseFrame(ev)));
			es.addEventListener("interact", (ev) => {
				const frame = parseFrame(ev);
				if (!frame || R.demo) return;
				applyInteractResult(frame, R.pending > 0 ? "local" : "remote");
			});
			es.onerror = () => {
				try { es.close(); } catch {}
				if (R.es === es) R.es = null;
				if (!R.alive) return;
				R.retry += 1;
				setLink("retry");
				if (R.retry >= 3) startPolling();
				R.retryTimer = stageUnref(setTimeout(openStream, Math.min(30000, 1000 * Math.pow(2, R.retry - 1))));
			};
		};
		openStream();

		return () => {
			R.alive = false;
			clearTimeout(R.retryTimer);
			clearTimeout(R.holdTimer);
			stopPolling();
			if (R.es) { try { R.es.close(); } catch {} R.es = null; }
		};
	}, [reload, applyInteractResult]);

	const setDemo = useCallback((on) => {
		const R = box.current;
		const next = !!on;
		R.demo = next;
		setDemoState(next);
		setHold(null);
		if (next) commitDemo(stageDemoWorld(Date.now()));
		else { R.demoWorld = null; setDemoWorld(null); reload(); }
	}, [commitDemo, reload]);

	const interact = useCallback(async (payload) => {
		const R = box.current;
		const body = Object.assign({}, payload);
		if (R.demo) {
			const sim = stageSimulateInteract(R.demoWorld, body, Date.now());
			applyInteractResult(sim, "local");
			return sim;
		}
		R.pending += 1;
		try {
			const res = await api("/interact", { method: "POST", body: JSON.stringify(body) });
			if (R.alive) applyInteractResult(res, "local");
			return res;
		} catch (e) {
			return { ok: false, error: String((e && e.message) || e) };
		} finally {
			R.pending = Math.max(0, R.pending - 1);
		}
	}, [applyInteractResult]);

	const runAction = useCallback(async (kind, opts) => {
		const R = box.current;
		return guardStageDemo(R.demo, async () => {
			const spec = stageActionSpec(kind, opts);
			if (!spec) return { ok: false, message: "未知动作：" + kind };
			try {
				const r = await api(spec.path, { method: "POST", body: JSON.stringify(spec.body) }, { allowNotOk: true });
				const out = stageActionMessage(kind, spec, r);
				if (out.ok && kind === "dryrun") setWorld((prev) => stageMergeLive(prev, { stats: { dryRun: !!(opts && opts.dryRun) } }));
				if (spec.reload) await reload();
				return { ok: out.ok, message: out.message, data: r, kind: kind };
			} catch (e) {
				return { ok: false, message: String((e && e.message) || e), kind: kind };
			}
		});
	}, [reload]);

	const loadQqQr = useCallback(async () => {
		if (box.current.demo) return { ok: true, exists: false, demo: true };
		try { return await api("/qq/qrcode", undefined, { allowNotOk: true }); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
	}, []);

	const loadFlags = useCallback(async () => {
		if (box.current.demo) return { freedomOn: true };
		try {
			const r = await api("/config", undefined, { allowNotOk: true });
			return { freedomOn: !!(r && r.config && r.config.freedom && r.config.freedom.enabled) };
		} catch { return { freedomOn: null }; }
	}, []);

	const source = demo ? demoWorld : world;
	const model = deriveStageModel(source, demo);
	const holdActive = hold && hold.until > Date.now();
	return {
		model: model, loading: loading && !demo, error: demo ? "" : error, link: demo ? "demo" : link,
		demo: demo, setDemo: setDemo,
		activeEmotion: holdActive ? hold.emotion : model.mood.emotion,
		holdUntilMs: holdActive ? hold.until : 0,
		fx: fx, interact: interact, runAction: runAction, reload: reload, loadQqQr: loadQqQr, loadFlags: loadFlags,
	};
}

__test.STAGE_DEMO_SNAPSHOT = STAGE_DEMO_SNAPSHOT;
__test.STAGE_CHANNELS = STAGE_CHANNELS;
__test.STAGE_EMOTIONS = STAGE_EMOTIONS;
__test.guardStageDemo = guardStageDemo;
__test.emotionPalette = emotionPalette;
__test.deriveStageModel = deriveStageModel;
__test.stageSimulateInteract = stageSimulateInteract;
__test.stageHourInfo = stageHourInfo;
__test.stageMergeLive = stageMergeLive;
__test.stageApplyInteract = stageApplyInteract;
__test.stageDemoWorld = stageDemoWorld;
__test.stageRelTime = stageRelTime;
