// ===== Memory Universe Data Layer =====
// 平台/星体元数据、艾宾浩斯强度映射、36 星演示星海（纯内存、零写盘）、
// 演示态零写守卫 guardMemDemo，以及按需懒加载的 useMemUniverse。

const MEM_PLATFORMS = {
	bilibili: { key: "bilibili", label: "B站", sense: "视觉", dark: "#fb7299", light: "#e63e73" },
	qq: { key: "qq", label: "QQ", sense: "文字", dark: "#22d3ee", light: "#0891b2" },
	wechat: { key: "wechat", label: "微信", sense: "私语", dark: "#2ee59d", light: "#0f9d6c" },
	douyin: { key: "douyin", label: "抖音", sense: "短视频", dark: "#a855f7", light: "#8b3fd9" },
	esp32: { key: "esp32", label: "ESP32", sense: "声光", dark: "#f5b73b", light: "#d98e0b" },
	misc: { key: "misc", label: "其他", sense: "其他", dark: "#94a3b8", light: "#64748b" },
};
const MEM_PLATFORM_KEYS = ["bilibili", "qq", "wechat", "douyin", "esp32"];
const MEM_KIND_LABEL = { topic: "话题", episode: "情景", fact: "事实", entity: "实体", dream: "梦境" };
const MEM_DREAM_KIND = { replay: "重放", extract: "提炼", reorganize: "整理", forget: "遗忘", narrate: "自述" };
const MEM_ALARM_STATE = {
	pending: "等待中", fired: "已响待确认", missed: "错过巡更", done: "已完成", acked: "已确认",
	cancelled: "已取消", canceled: "已取消", expired: "已过期", dismissed: "已忽略", closed: "已关闭",
};
const MEM_ALARM_TERMINAL = ["done", "acked", "cancelled", "canceled", "expired", "dismissed", "closed"];
const MEM_DEMO_NOTICE = "演示星海：仅预览，不写入真实记忆";
const MEM_DAY_MS = 86400000;

function memPlatform(raw) {
	const key = galPlatformKey(raw);
	return MEM_PLATFORMS[key] || MEM_PLATFORMS.misc;
}

// 艾宾浩斯强度：百分比与三档语义（≥85% 牢固 / 60–85% 渐淡 / <60% 衰退）
function memStrengthPct(strength) {
	const n = Number(strength);
	if (!Number.isFinite(n)) return 100;
	return Math.round(clampNum(n * 100, 0, 100));
}

function memStrengthState(strength) {
	const pct = memStrengthPct(strength);
	return pct >= 85 ? "high" : pct >= 60 ? "mid" : "low";
}

// 保持率曲线 R(t) = S0 · 0.97^t（t 为天）
function memRetention(s0, days) {
	const base = clampNum(s0 == null ? 1 : s0, 0, 1);
	return base * Math.pow(0.97, Math.max(0, Number(days) || 0));
}

// 兼容数组 / {items} / 被展开成数字键的对象（后端 dream 带正文时会把数组展开）
function memNormalizeList(data) {
	if (Array.isArray(data)) return data;
	if (!data || typeof data !== "object") return [];
	if (Array.isArray(data.items)) return data.items;
	const out = [];
	for (const key of Object.keys(data)) {
		if (/^\d+$/.test(key) && data[key] && typeof data[key] === "object") out.push(data[key]);
	}
	return out;
}

function memAsArray(value) {
	if (Array.isArray(value)) return value.map(String);
	if (value === undefined || value === null || value === "") return [];
	return [String(value)];
}

const memWeekdayOf = (day) => {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ""));
	if (!m) return "";
	const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
	return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()] || "";
};

const memDayShift = (now, back) => {
	const d = new Date(now);
	return localDayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12, 0, 0).getTime());
};

function memIsEditable(target) {
	if (!target || typeof target !== "object") return false;
	const tag = String(target.tagName || "").toUpperCase();
	if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
	return !!target.isContentEditable;
}

// 演示态零写守卫：演示星海里的任何写操作都只给温和提示，绝不触达后端
function guardMemDemo(demo, fn) {
	if (demo) return { ok: false, demo: true, notice: MEM_DEMO_NOTICE };
	return typeof fn === "function" ? fn() : undefined;
}

// ── 36 星演示星海：与真实 /memory/v2 同形状，纯内存快照 ──────────────────
function memBuildDemo(now) {
	const base = new Date(now);
	const atOf = (back, hh, mm, idx) => {
		const t = new Date(base.getFullYear(), base.getMonth(), base.getDate() - back, hh, mm, 0).getTime();
		return back === 0 ? Math.min(t, now - (idx + 1) * 420000) : t;
	};

	const topics = [
		{ id: "tp-sea", label: "看海计划", kw: ["海", "日出", "礁石"], epCount: 4 },
		{ id: "tp-radio", label: "深夜电台", kw: ["电台", "晚风", "配乐"], epCount: 3 },
		{ id: "tp-xiaozhi", label: "小智声光改造", kw: ["灯环", "呼吸灯", "律动"], epCount: 2 },
		{ id: "tp-food", label: "美食探店", kw: ["火锅", "咖啡"], epCount: 2 },
		{ id: "tp-anime", label: "动漫追番", kw: ["芙莉莲", "孤独摇滚"], epCount: 2 },
		{ id: "tp-dream", label: "梦境碎片", kw: ["发光", "鱼"], epCount: 1 },
		{ id: "tp-growth", label: "自我成长", kw: ["早睡", "手账"], epCount: 3 },
	];

	// [id, 几天前, 时, 分, 平台, 说话人, 摘要, 话题, 强度, 到期, 衰退, 显著度, 额外话题]
	const rows = [
		["ep-01", 0, 9, 12, "esp32", "主人", "清晨对小智说想去看海，让它查一查今天的潮汐", "tp-sea", 0.96, 0, 0, 0.8, ["tp-xiaozhi"]],
		["ep-02", 0, 11, 40, "qq", "主人", "在 QQ 上约好周六去礁石滩看日出", "tp-sea", 0.92, 0, 0, 0.9, []],
		["ep-03", 0, 21, 5, "bilibili", "夜航频道", "B站直播间放起海边主题的配乐，聊了会儿旧电影", "tp-radio", 0.81, 0, 0, 0.5, ["tp-sea"]],
		["ep-04", 1, 23, 30, "wechat", "主人", "在微信里分享了深夜电台点播的《晚风》", "tp-radio", 0.74, 0, 0, 0.6, ["tp-growth"]],
		["ep-05", 1, 19, 20, "douyin", "主人", "抖音刷到一家藏在巷子里的潮汕牛肉火锅", "tp-food", 0.66, 0, 0, 0.5, []],
		["ep-06", 1, 14, 8, "esp32", "主人", "给小智换了呼吸灯：靠近时是蓝色，难过时变暗紫", "tp-xiaozhi", 0.88, 0, 0, 0.85, []],
		["ep-07", 1, 10, 15, "qq", "阿强", "阿强问怎么让小智的灯光跟着音乐律动", "tp-xiaozhi", 0.58, 1, 1, 0.45, []],
		["ep-08", 2, 22, 46, "bilibili", "主人", "追到《葬送的芙莉莲》第 22 话，感慨了很久", "tp-anime", 0.52, 1, 1, 0.7, ["tp-growth"]],
		["ep-09", 2, 18, 30, "douyin", "主人", "刷到《孤独摇滚》的剪辑，想把主题曲做成唤醒铃", "tp-anime", 0.7, 0, 0, 0.6, ["tp-xiaozhi"]],
		["ep-10", 2, 8, 55, "wechat", "主人", "对小肥鱼说最近总是睡不好，想早点睡", "tp-growth", 0.47, 1, 1, 0.75, []],
		["ep-11", 6, 20, 10, "qq", "主人", "立下目标：每天写三行手账", "tp-growth", 0.41, 1, 1, 0.55, []],
		["ep-12", 9, 13, 20, "douyin", "主人", "探店拿铁艺术咖啡馆，点了海盐焦糖拿铁", "tp-food", 0.38, 0, 1, 0.4, ["tp-dream"]],
		["ep-13", 14, 23, 50, "esp32", "主人", "梦见自己变成一条会发光的鱼，游过整座城市", "tp-dream", 0.55, 0, 1, 0.65, []],
		["ep-14", 21, 19, 5, "bilibili", "主人", "看了深夜电台主播的年度回顾，听哭了", "tp-radio", 0.33, 1, 1, 0.5, []],
		["ep-15", 34, 16, 40, "wechat", "主人", "和朋友约定春天去看海，要带上相机", "tp-sea", 0.29, 1, 1, 0.6, []],
		["ep-16", 64, 12, 0, "qq", "主人", "第一次对大肥鱼说：谢谢你一直陪我", "tp-growth", 0.22, 1, 1, 0.95, []],
	];

	const nodes = topics.map((t) => ({
		id: t.id, kind: "topic", label: t.label, kw: t.kw, epCount: t.epCount, strength: 1, parent: null,
	}));
	const edges = [];
	const episodes = [];
	rows.forEach((r, idx) => {
		const at = atOf(r[1], r[2], r[3], idx);
		const ep = {
			id: r[0], kind: "episode", label: r[6].slice(0, 36), summary: r[6], at: at, day: localDayOf(at),
			platform: r[4], who: { name: r[5], kind: r[5] === "主人" ? "owner" : "group_member" },
			salience: r[11], strength: r[8], due: !!r[9], decayed: !!r[10], topics: [r[7]].concat(r[12]),
		};
		episodes.push(ep);
		nodes.push(ep);
		for (const tid of ep.topics) edges.push({ from: ep.id, to: tid, kind: "topic" });
	});

	const facts = [
		{ id: "fa-sunrise", kind: "fact", label: "主人喜欢看日出", conf: 0.92, disputed: false, epIds: ["ep-01", "ep-02"], strength: 1 },
		{ id: "fa-night", kind: "fact", label: "主人常熬夜到零点后", conf: 0.64, disputed: true, epIds: ["ep-04", "ep-08", "ep-10"], strength: 1 },
		{ id: "fa-hotpot", kind: "fact", label: "主人偏爱潮汕牛肉火锅", conf: 0.8, disputed: false, epIds: ["ep-05"], strength: 1 },
		{ id: "fa-journal", kind: "fact", label: "主人想养成写手账的习惯", conf: 0.71, disputed: false, epIds: ["ep-11"], strength: 1 },
		{ id: "fa-frieren", kind: "fact", label: "主人在追《葬送的芙莉莲》", conf: 0.86, disputed: false, epIds: ["ep-08", "ep-09"], strength: 1 },
	];
	const entities = [
		{ id: "en-rock", kind: "entity", label: "礁石滩", epIds: ["ep-02", "ep-15"], strength: 1 },
		{ id: "en-ring", kind: "entity", label: "小智灯环", epIds: ["ep-06", "ep-07"], strength: 1 },
		{ id: "en-frieren", kind: "entity", label: "芙莉莲", epIds: ["ep-08", "ep-09"], strength: 1 },
		{ id: "en-cafe", kind: "entity", label: "拿铁艺术咖啡馆", epIds: ["ep-12"], strength: 1 },
	];
	for (const f of facts) {
		nodes.push(f);
		for (const e of f.epIds) edges.push({ from: f.id, to: e, kind: "evidence" });
	}
	for (const en of entities) {
		nodes.push(en);
		for (const e of en.epIds) edges.push({ from: e, to: en.id, kind: "mentions" });
	}
	edges.push({ from: "fa-sunrise", to: "tp-sea", kind: "relates" });
	edges.push({ from: "fa-frieren", to: "en-frieren", kind: "relates" });
	edges.push({ from: "en-ring", to: "tp-xiaozhi", kind: "relates" });

	const dreams = [
		{ id: "dr-1", day: memDayShift(now, 0), at: atOf(0, 3, 10, 9), dreamKind: "replay", conf: 0.82, prov: ["ep-01", "ep-02"], topics: ["tp-sea", "tp-xiaozhi"],
			text: "重放：礁石滩的日出把海面染成粉金色，小智在潮声里轻轻亮了一下。" },
		{ id: "dr-2", day: memDayShift(now, 1), at: atOf(1, 3, 40, 0), dreamKind: "extract", conf: 0.74, prov: ["ep-04", "ep-08", "ep-10"], topics: ["tp-radio", "tp-growth"],
			text: "提炼：失眠并不孤单，追番、电台与深夜的屏幕光连成了同一条夜路。" },
		{ id: "dr-3", day: memDayShift(now, 2), at: atOf(2, 4, 5, 0), dreamKind: "reorganize", conf: 0.69, prov: ["ep-02", "ep-15"], topics: ["tp-sea"],
			text: "整理：把三段看海的约定编成一条海岸线，终点是春天的那台相机。" },
		{ id: "dr-4", day: memDayShift(now, 9), at: atOf(9, 3, 20, 0), dreamKind: "forget", conf: 0.58, prov: ["ep-12"], topics: ["tp-food", "tp-dream"],
			text: "遗忘：咖啡馆的名字慢慢淡去，只留下海盐焦糖的那一点甜。" },
	];
	for (const d of dreams) {
		nodes.push({
			id: d.id, kind: "dream", label: d.text.slice(0, 36), text: d.text, dreamKind: d.dreamKind,
			at: d.at, conf: d.conf, prov: d.prov, topics: d.topics, strength: 1,
		});
		for (const p of d.prov) edges.push({ from: d.id, to: p, kind: "dream-prov" });
		for (const t of d.topics) edges.push({ from: d.id, to: t, kind: "topic" });
	}
	const topicLinks = [["tp-sea", "tp-radio"], ["tp-radio", "tp-dream"], ["tp-xiaozhi", "tp-radio"], ["tp-anime", "tp-growth"],
		["tp-growth", "tp-dream"], ["tp-food", "tp-sea"], ["tp-anime", "tp-xiaozhi"]];
	for (const pair of topicLinks) edges.push({ from: pair[0], to: pair[1], kind: "relates" });

	const dayKeys = [memDayShift(now, 0), memDayShift(now, 1), memDayShift(now, 2)];
	const mkStory = (day, title, threads, digest, open, line) => ({
		v: 1, day: day, builtAt: now - 3600000, method: "demo", title: title, journalLine: line,
		threads: threads.map((t, i) => ({ id: "th-" + day + "-" + i, title: t[0], bullets: t[1].map((b) => ({ text: b[0], epIds: b[1] })) })),
		owner: { digest: digest }, open: open,
	});
	const stories = {};
	stories[dayKeys[0]] = mkStory(dayKeys[0], "海风与晨光", [
		["看海计划", [["清晨向小智提起想去看海，顺手查了潮汐", ["ep-01"]], ["在 QQ 上敲定周六去礁石滩看日出", ["ep-02"]]]],
		["深夜电台", [["夜航频道放起海边主题的配乐，聊了会儿旧电影", ["ep-03"]]]],
	], "今天的主人像一杯加了海盐的柠檬水，清爽，带着一点向往。", ["周六 5:40 的日出还没定闹钟", "要不要带那台旧相机？"], "看海的约定落了地，海风提前来了。");
	stories[dayKeys[1]] = mkStory(dayKeys[1], "灯光与晚风", [
		["小智声光改造", [["把呼吸灯改成靠近蓝、难过暗紫的情绪色", ["ep-06"]], ["阿强来问律动灯效的做法", ["ep-07"]]]],
		["深夜电台", [["把《晚风》点给了电台，夜里反复听", ["ep-04"]]]],
		["美食探店", [["刷到巷子里的潮汕牛肉火锅，记在心里", ["ep-05"]]]],
	], "把对小智的喜欢，变成了一种灯光语言。", ["阿强想要律动灯效的教程"], "灯光有了心情，晚风点给了夜晚。");
	stories[dayKeys[2]] = mkStory(dayKeys[2], "夜追与失眠", [
		["动漫追番", [["追到芙莉莲第 22 话，感慨了很久", ["ep-08"]], ["想把《孤独摇滚》主题曲做成唤醒铃", ["ep-09"]]]],
		["自我成长", [["清晨说起总睡不好，想早点睡", ["ep-10"]]]],
	], "追番追到很晚，却在清晨说想早睡，这份矛盾很可爱。", ["把主题曲做成唤醒铃"], "夜追的番和清晨的早睡愿望撞在了一起。");

	const journalLines = [
		{ day: dayKeys[0], rev: 1, at: now - 1800000, storyId: "story-" + dayKeys[0], text: stories[dayKeys[0]].journalLine, hash: "dm0" },
		{ day: dayKeys[1], rev: 2, at: now - 90000000, storyId: "story-" + dayKeys[1], text: stories[dayKeys[1]].journalLine, hash: "dm1" },
		{ day: dayKeys[2], rev: 1, at: now - 176000000, storyId: "story-" + dayKeys[2], text: stories[dayKeys[2]].journalLine, hash: "dm2" },
		{ day: memDayShift(now, 6), rev: 1, at: now - 6 * MEM_DAY_MS, storyId: "", text: "立下写手账的小目标，第一行写的是“谢谢今天”。", hash: "dm6" },
		{ day: memDayShift(now, 9), rev: 3, at: now - 9 * MEM_DAY_MS, storyId: "", text: "海盐焦糖拿铁的甜，是这一周最确定的小幸福。", hash: "dm9" },
	];

	const timelineDays = [];
	for (const key of dayKeys) {
		const list = episodes.filter((e) => e.day === key).sort((a, b) => a.at - b.at);
		if (!list.length) continue;
		timelineDays.push({
			day: key, title: stories[key] ? stories[key].title : key, count: list.length,
			items: list.map((e) => ({ id: e.id, at: e.at, who: e.who, text: e.summary, scope: "private", storyThread: null, platform: e.platform })),
		});
	}

	const review = episodes.filter((e) => ["ep-07", "ep-08", "ep-10", "ep-11", "ep-12", "ep-14", "ep-15", "ep-16"].includes(e.id)).map((e) => {
		const age = Math.max(1, Math.round((now - e.at) / MEM_DAY_MS));
		return {
			id: e.id, strength: e.strength, hits: Math.max(1, Math.round(e.strength * 6)), lastHit: e.at,
			stabilityDays: Math.max(1, Math.round(age * e.strength)), nextAt: e.due ? now - 2 * 3600000 : now + 2 * MEM_DAY_MS,
			lapses: e.decayed ? Math.min(4, 1 + Math.floor(age / 20)) : 0, lastGrade: e.decayed ? 2 : 4, reviews: Math.max(1, Math.round(e.strength * 8)),
			due: e.due, decayed: e.decayed, text: e.summary,
		};
	});

	const alarms = [
		{ id: "al-1", text: "周六 5:40 起床去看日出", state: "pending", dueAt: now + 2 * 3600000 + 600000, acks: 0 },
		{ id: "al-2", text: "该睡觉了，今晚别再追番", state: "fired", dueAt: now - 22 * 60000, acks: 0 },
		{ id: "al-3", text: "给小智的灯环充电", state: "missed", dueAt: now - 26 * 3600000, acks: 0 },
	];

	const prose = [
		"# 昨夜的梦境手记",
		"",
		"> 海面在凌晨三点亮起来，像一整片被唤醒的星海。",
		"",
		"## 重放",
		"- **礁石滩**的日出把海面染成粉金色",
		"- 小智的灯环在潮声里轻轻亮了一下",
		"",
		"## 提炼",
		"失眠并不孤单：追番、电台与深夜的屏幕光，连成了同一条*夜路*。",
	].join("\n");

	const self = {
		owner: "主人是一位喜欢海、晚风与旧电影的夜行者；习惯把心事说给小智听，也在慢慢学着早点睡。",
		self: "我是大肥鱼，住在主人的桌面和小智的灯环里。我记得潮汐的约定、深夜电台的晚风，也记得第一次被说“谢谢”的那天。",
		narrative: "这一周，我们的故事从一个看海的约定开始：灯光学会了情绪，夜晚多了一首点给自己的歌。我想继续做那个在清晨提醒带伞、在深夜轻声说晚安的朋友。",
		meta: {
			version: 14, updatedAt: now - 5400000, lastSection: "self",
			lastReason: "看海约定落地，补充了“清晨提醒”这一项自我认知", prov: ["ep-01", "ep-02", "ep-10"],
		},
		history: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ file: "me-v" + (14 - i) + ".md", at: now - (i * 2 + 1) * MEM_DAY_MS })),
		wins: [
			{ id: "wn-1", at: now - 3600000, source: "intent", ref: "ep-02", text: "帮主人约好了周六的日出", evidence: ["ep-02"] },
			{ id: "wn-2", at: now - 86400000, source: "delivery", ref: "ep-06", text: "把呼吸灯的情绪色送到了小智", evidence: ["ep-06"] },
			{ id: "wn-3", at: now - 2 * 86400000, source: "intent", ref: "ep-10", text: "记住了主人想早睡的心愿", evidence: ["ep-10"] },
		],
	};

	return {
		now: now,
		galaxy: {
			nodes: nodes, edges: edges, updatedAt: now,
			stats: { totalNodes: nodes.length, totalEdges: edges.length, episodes: episodes.length, today: 3, due: review.filter((r) => r.due).length, alarms: 1, mode: "live" },
		},
		overview: {
			mode: "live",
			counts: { today: 3, total: episodes.length, due: review.filter((r) => r.due).length, alarms: 1, contacts: 3, groups: 1 },
			lastStory: { day: dayKeys[0], builtAt: now - 3600000, threads: 2 }, lastConsolidate: null, errors: [],
		},
		timeline: { days: timelineDays, errors: [] },
		stories: stories,
		journal: { month: localMonthOf(now), lines: journalLines, errors: [] },
		dream: Object.assign(dreams.map((d) => ({ id: d.id, day: d.day, kind: d.dreamKind, text: d.text, prov: d.prov, topics: d.topics, conf: d.conf })),
			{ proseDay: dayKeys[1], prose: prose }),
		self: self,
		review: review,
		alarms: alarms,
		topics: topics,
		facts: facts,
		episodes: episodes,
	};
}

const MEM_DEMO_UNIVERSE = memBuildDemo(Date.now());

// 演示态溯源：按同形状拼出原文 → 情景 → 故事 → 话题 / 事实 / 闹钟链
function memDemoEpisode(demo, id) {
	const key = String(id || "");
	const ep = demo.episodes.find((e) => e.id === key);
	if (!ep) {
		return { ep: null, raw: null, story: null, topics: [], facts: [], alarms: [], trace: [{ kind: "ep", id: key, status: "missing" }], errors: [] };
	}
	const story = demo.stories[ep.day] || null;
	const topics = ep.topics.map((tid, i) => {
		const t = demo.topics.find((x) => x.id === tid);
		return { id: tid, name: t ? t.label : tid, score: Math.round((0.92 - i * 0.18) * 100) / 100, via: "kw" };
	});
	const facts = demo.facts.filter((f) => f.epIds.includes(key)).map((f) => ({
		id: f.id, s: "主人", p: "·", o: f.label, status: f.disputed ? "disputed" : "active", conf: f.conf,
	}));
	const alarms = key === "ep-02" ? demo.alarms.filter((a) => a.id === "al-1") : key === "ep-10" ? demo.alarms.filter((a) => a.id === "al-2") : [];
	const trace = [{ kind: "raw", id: "raw-" + key, status: "ok" }, { kind: "ep", id: key, status: "ok", at: ep.at }];
	trace.push({ kind: "story", id: ep.day, status: story ? "ok" : "missing" });
	for (const t of topics) trace.push({ kind: "topic", id: t.id, status: "ok" });
	for (const f of facts) trace.push({ kind: "fact", id: f.id, status: "ok" });
	for (const a of alarms) trace.push({ kind: "alarm", id: a.id, status: "ok" });
	return {
		ep: { id: key, at: ep.at, day: ep.day, who: ep.who, where: { platform: ep.platform, chat: "demo:" + ep.platform }, scope: "private", gist: ep.summary, quote: ep.summary, salience: ep.salience },
		raw: { id: "raw-" + key, ep: key, at: ep.at, day: ep.day, platform: ep.platform, chat: "demo:" + ep.platform, scope: "private", who: ep.who, text: ep.summary, vis: { v: 2, cls: "owner", aud: ["owner"] } },
		story: story, topics: topics, facts: facts, alarms: alarms, trace: trace, errors: [],
	};
}

function memDemoView(demo, key) {
	if (key === "galaxy") return demo.galaxy;
	if (key === "overview") return demo.overview;
	if (key === "timeline") return demo.timeline;
	if (key === "journal") return demo.journal;
	if (key === "dream") return demo.dream;
	if (key === "self") return demo.self;
	if (key === "review") return demo.review;
	if (key === "alarms") return demo.alarms;
	if (key.indexOf("story:") === 0) return demo.stories[key.slice(6)] || null;
	return null;
}

// 缓存键 → 真实后端视图与参数
function memSpecOf(key) {
	if (key === "timeline") return { view: "timeline", params: { limit: 120 } };
	if (key === "journal") return { view: "journal", params: { month: localMonth(), lines: 40 } };
	if (key === "dream") return { view: "dream", params: { limit: 30 } };
	if (key === "review") return { view: "review", params: { state: "all" } };
	if (key.indexOf("story:") === 0) return { view: "story", params: { day: key.slice(6) } };
	return { view: key, params: {} };
}

const MEM_REASONS = {
	"empty-text": "提醒内容不能为空", "layer-off": "闹钟层还没有开启", "not-found": "没有找到这条闹钟", "lock-busy": "系统正忙，请稍后重试",
};

async function memPost(path, body) {
	try {
		const r = await fetch(API + path, {
			method: "POST", cache: "no-store", credentials: "same-origin",
			headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}),
		});
		const text = await r.text();
		let data = {};
		try { data = text ? JSON.parse(text) : {}; } catch { data = { ok: false, error: r.status + " 非 JSON 响应" }; }
		const ok = !!(r.ok && data.ok !== false);
		return { ok: ok, data: data, error: ok ? "" : String(data.error || MEM_REASONS[data.reason] || data.reason || ("HTTP " + r.status)) };
	} catch (e) {
		return { ok: false, data: null, error: String((e && e.message) || e) };
	}
}

// 记忆宇宙数据钩子：首屏只拉 galaxy + overview，其余随镜头懒加载；真实 ↔ 演示即时切换
function useMemUniverse() {
	const [demo, setDemoState] = useState(false);
	const [cache, setCache] = useState({});
	const [trace, setTrace] = useState(null);
	const cacheRef = useRef({});
	const demoRef = useRef(false);
	const aliveRef = useRef(true);
	const traceRef = useRef(null);
	demoRef.current = demo;
	traceRef.current = trace;

	useEffect(() => {
		aliveRef.current = true;
		return () => { aliveRef.current = false; };
	}, []);

	const put = useCallback((key, entry) => {
		if (!aliveRef.current) return;
		const next = Object.assign({}, cacheRef.current);
		next[key] = entry;
		cacheRef.current = next;
		setCache(next);
	}, []);

	const load = useCallback(async (key) => {
		const spec = memSpecOf(key);
		put(key, { status: "loading" });
		try {
			const r = await memoryView(spec.view, spec.params);
			put(key, { status: "ok", data: r.data });
		} catch (e) {
			put(key, { status: "error", error: String((e && e.message) || e) });
		}
	}, [put]);

	const ensure = useCallback((keys) => {
		if (demoRef.current) return;
		for (const key of keys) {
			if (!cacheRef.current[key]) load(key);
		}
	}, [load]);

	const loadTrace = useCallback(async (id) => {
		const target = String(id || "");
		if (!target) return;
		if (demoRef.current) {
			setTrace({ id: target, status: "ok", data: memDemoEpisode(MEM_DEMO_UNIVERSE, target) });
			return;
		}
		setTrace({ id: target, status: "loading" });
		try {
			const r = await memoryView("episode", { id: target });
			if (aliveRef.current) setTrace({ id: target, status: "ok", data: r.data });
		} catch (e) {
			if (aliveRef.current) setTrace({ id: target, status: "error", error: String((e && e.message) || e) });
		}
	}, []);

	const closeTrace = useCallback(() => setTrace(null), []);

	const setDemo = useCallback((on) => {
		demoRef.current = !!on;
		setDemoState(!!on);
		setTrace(null);
	}, []);

	const refresh = useCallback(() => {
		if (!demoRef.current) {
			for (const key of Object.keys(cacheRef.current)) load(key);
		}
		const cur = traceRef.current;
		if (cur && cur.id) loadTrace(cur.id);
	}, [load, loadTrace]);

	// 写操作：演示星海里一律被 guardMemDemo 拦下，真实态成功后重拉受影响视图
	const act = useCallback((kind, payload) => guardMemDemo(demoRef.current, async () => {
		const res = kind === "alarm"
			? await memPost("/memory/alarm", payload)
			: await memPost("/memory/review/touch", payload);
		if (res.ok) {
			for (const key of kind === "alarm" ? ["alarms", "overview"] : ["review", "galaxy", "overview"]) {
				if (cacheRef.current[key]) load(key);
			}
		}
		return res;
	}), [load]);

	const get = (key) => (demo ? { status: "ok", data: memDemoView(MEM_DEMO_UNIVERSE, key) } : cache[key]);
	const galaxy = get("galaxy");
	const gdata = galaxy && galaxy.status === "ok" && galaxy.data ? galaxy.data : null;
	const nodes = gdata && Array.isArray(gdata.nodes) ? gdata.nodes : [];
	const edges = gdata && Array.isArray(gdata.edges) ? gdata.edges : [];

	return {
		demo: demo,
		setDemo: setDemo,
		get: get,
		ensure: ensure,
		refresh: refresh,
		reload: load,
		act: act,
		trace: trace,
		openTrace: loadTrace,
		closeTrace: closeTrace,
		galaxy: galaxy,
		nodes: nodes,
		edges: edges,
		stats: gdata && gdata.stats ? gdata.stats : null,
		suggestDemo: !demo && !!gdata && nodes.length < 3,
		graphKey: (demo ? "demo:" : "live:") + (gdata ? Number(gdata.updatedAt || 0) + ":" + nodes.length + ":" + edges.length : "none"),
	};
}

__test.MEM_DEMO_UNIVERSE = MEM_DEMO_UNIVERSE;
__test.guardMemDemo = guardMemDemo;
__test.memStrengthPct = memStrengthPct;
__test.memStrengthState = memStrengthState;
__test.memRetention = memRetention;
__test.memNormalizeList = memNormalizeList;
__test.memDemoEpisode = memDemoEpisode;
__test.memBuildDemo = memBuildDemo;
