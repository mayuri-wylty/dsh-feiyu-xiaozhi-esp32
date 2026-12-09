// ===== Living Stage Data Layer (T04) =====
// 聚合只读拉取、纯内存高拟真体验快照（零写盘、零密钥）、纯派生模型 deriveStageModel。

const STAGE_DEMO_ANCHOR = 1796803200000;

const STAGE_CHANNEL_ORDER = ["bilibili", "douyin", "qq", "wechat", "esp32"];

const STAGE_CHANNEL_LABELS = {
	bilibili: "B站",
	douyin: "抖音",
	qq: "QQ",
	wechat: "微信",
	esp32: "小智 ESP32",
};

// 纯内存演示快照：供生命中枢「演示态」展示完整生命体征，绝不写入任何配置、绝不含任何密钥或真实局域网地址。
const STAGE_DEMO_SNAPSHOT = {
	config: {
		ok: true,
		config: {
			platforms: { bilibili: true, douyin: true, qq: true, wechat: true, esp32: true },
			quota: { shareDaily: 3 },
			guard: { dryRun: true },
			owner: { name: "船长" },
			brain: { mode: "active" },
		},
	},
	status: {
		ok: true,
		today: "2026-12-09",
		scheduler: { ok: true, reason: "已启动（每 60 秒 tick）" },
		sharesToday: 2,
		sharesMax: 3,
		commentsToday: 14,
		mood: { value: 84, hunger: 18 },
		dryRun: true,
		selftestPassed: true,
		ownerSet: true,
		rvcVoice: "feiyu-coral-v2",
		qqChannel: { napcat: { ok: true, online: true } },
	},
	services: {
		ok: true,
		services: {
			qq: { running: true, pid: 4102 },
			wechat: { running: true, pid: 4188 },
			douyin: { running: true, pid: 4215 },
		},
	},
	connections: {
		ok: true,
		checkedAt: STAGE_DEMO_ANCHOR - 12000,
		bilibili: { configured: true, loggedIn: true, mid: "204880", name: "深海大肥鱼", checkedAt: STAGE_DEMO_ANCHOR - 12000, error: null },
		douyin: { configured: true, loggedIn: false, nickname: "大肥鱼游呀游", secUid: "", cookieAgeSec: 86400, checkedAt: STAGE_DEMO_ANCHOR - 12000, error: "登录态待续签", login: { state: "waiting", remainingSec: 95 } },
		qq: { gateway: { ok: true, url: "http://127.0.0.1:3000" }, loggedIn: true, uin: "20261209", nickname: "大肥鱼", qr: { exists: false, ageSec: null, expired: false }, error: null },
		wechat: { alive: true, ageSec: 6 },
		esp32: {
			enabled: true,
			running: true,
			devices: [{ deviceId: "02:00:5e:fe:10:01", state: "listening" }],
		},
	},
	qqQr: null,
	doctor: {
		ok: true,
		checkedAt: STAGE_DEMO_ANCHOR - 18000,
		counts: { blocker: 0, warn: 1, info: 1 },
		entries: [
			{
				id: "channel.douyin.renew",
				source: "channels",
				severity: "warn",
				title: "抖音登录态待续签",
				detail: "当前会话即将到期，演示态仅模拟提醒，不写入真实配置。",
				checkedAt: STAGE_DEMO_ANCHOR - 18000,
				stale: false,
				platform: "douyin",
				fix: { kind: "manual", label: "扫码续签", why: "在通道检视舱扫码登录即可恢复。" },
			},
			{
				id: "stage.demo.notice",
				source: "stage",
				severity: "info",
				title: "演示模式预览中",
				detail: "展示数据常驻内存，切回真实态即可查看本机实时遥测。",
				checkedAt: STAGE_DEMO_ANCHOR - 18000,
				stale: false,
				fix: null,
			},
		],
		fixable: [],
	},
	esp32: {
		ok: true,
		enabled: true,
		running: true,
		publicHost: "192.0.2.18",
		otaUrl: "http://192.0.2.18:8765/xiaozhi/ota/",
		tokenSet: true,
		asrAvailable: true,
		devices: [
			{
				deviceId: "02:00:5e:fe:10:01",
				clientId: "demo-c1",
				sessionId: "demo-s1",
				state: "listening",
				connectedAt: STAGE_DEMO_ANCHOR - 480000,
				lastSeenAt: STAGE_DEMO_ANCHOR - 4000,
				remoteAddress: "192.0.2.51",
			},
		],
		lastError: "",
	},
	esp32Log: {
		ok: true,
		device: "02:00:5e:fe:10:01",
		limit: 20,
		rows: [
			{ deviceId: "02:00:5e:fe:10:01", role: "user", text: "大肥鱼，今晚海边风大不大呀？", meta: {} },
			{
				deviceId: "02:00:5e:fe:10:01",
				role: "assistant",
				text: "刚看了一眼预报，微风 3 级很舒服，记得顺手带件薄外套！",
				meta: { latency: { vadMs: 98, asrMs: 285, llmFirstMs: 430, ttsFirstMs: 172, totalMs: 985 } },
			},
			{ deviceId: "02:00:5e:fe:10:01", role: "user", text: "那你帮我记一下，周末去水族馆拍蓝水母。", meta: {} },
			{
				deviceId: "02:00:5e:fe:10:01",
				role: "assistant",
				text: "记好啦！已经存进「深海观展」记忆星云，周六上午提前提醒你。",
				meta: { latency: { vadMs: 92, asrMs: 268, llmFirstMs: 410, ttsFirstMs: 165, totalMs: 935 } },
			},
		],
	},
	avatar: {
		ok: true,
		packs: [
			{
				packId: "demo-pack-abyssal",
				name: "深海荧光鱼 · 典藏版",
				sizeBytes: 2457600,
				emotions: 21,
				missing: [],
				createdAt: STAGE_DEMO_ANCHOR - 86400000,
				ok: true,
				warnings: [],
			},
			{
				packId: "demo-pack-pixel",
				name: "像素气泡鱼 · 轻巧版",
				sizeBytes: 1572864,
				emotions: 21,
				missing: [],
				createdAt: STAGE_DEMO_ANCHOR - 172800000,
				ok: true,
				warnings: [],
			},
		],
	},
	memoryOverview: {
		ok: true,
		view: "overview",
		data: {
			mode: "active",
			counts: { today: 9, total: 342, due: 4, alarms: 2, contacts: 6, groups: 2 },
			lastStory: { day: "2026-12-09", builtAt: STAGE_DEMO_ANCHOR - 3600000, threads: 4 },
			lastConsolidate: { lastRunAt: STAGE_DEMO_ANCHOR - 1800000, processed: 68 },
			errors: [],
		},
	},
	topics: {
		ok: true,
		view: "topics",
		data: [
			{ id: "demo-tp-01", name: "深海观展", parent: null, kw: ["水母", "蓝光", "水族馆"], weight: 4.8, epCount: 24 },
			{ id: "demo-tp-02", name: "晚安歌单", parent: null, kw: ["轻音乐", "雨声", "助眠"], weight: 4.2, epCount: 19 },
			{ id: "demo-tp-03", name: "小智语音", parent: null, kw: ["ESP32", "唤醒", "形象包"], weight: 3.9, epCount: 17 },
			{ id: "demo-tp-04", name: "B站追番", parent: null, kw: ["弹幕", "科普", "深海鱼"], weight: 3.5, epCount: 15 },
			{ id: "demo-tp-05", name: "海边散步", parent: "demo-tp-01", kw: ["海风", "日落", "薄外套"], weight: 3.2, epCount: 13 },
			{ id: "demo-tp-06", name: "咖啡手冲", parent: null, kw: ["耶加雪菲", "滤杯", "午后"], weight: 2.9, epCount: 11 },
			{ id: "demo-tp-07", name: "夜间复盘", parent: "demo-tp-02", kw: ["日记", "心情", "复盘"], weight: 2.7, epCount: 10 },
			{ id: "demo-tp-08", name: "桌面像素", parent: "demo-tp-03", kw: ["表情", "帧率", "微光"], weight: 2.4, epCount: 8 },
			{ id: "demo-tp-09", name: "抖音发现", parent: "demo-tp-04", kw: ["美食", "猫咪", "萌宠"], weight: 2.1, epCount: 7 },
			{ id: "demo-tp-10", name: "雨天书单", parent: "demo-tp-06", kw: ["科幻", "长夜", "摘抄"], weight: 1.9, epCount: 6 },
			{ id: "demo-tp-11", name: "周末野餐", parent: "demo-tp-05", kw: ["草坪", "柠檬茶", "晴天"], weight: 1.6, epCount: 5 },
			{ id: "demo-tp-12", name: "灵感碎片", parent: "demo-tp-07", kw: ["涂鸦", "念头", "备忘"], weight: 1.4, epCount: 4 },
		],
	},
	brain: {
		ok: true,
		mode: "active",
		episodes: 342,
		facts: { total: 48, active: 42, noProv: 0 },
		intents: { total: 5, byState: { pending: 2, done: 3 } },
		consolidation: { lastRunAt: STAGE_DEMO_ANCHOR - 1800000, processed: 68 },
		derived: { schemata: 4, competence: 7 },
		tasks: { queued: 1, leased: 0 },
		today: { episodes: 9, recalls: 16 },
	},
};

function stageDataSevOf(entry) {
	const s = entry && entry.severity;
	return s === "blocker" || s === "warn" || s === "info" ? s : "warn";
}

function stageExtractLatency(rows) {
	if (!Array.isArray(rows)) return null;
	for (let i = rows.length - 1; i >= 0; i--) {
		const m = rows[i] && rows[i].meta;
		if (m && m.latency && typeof m.latency === "object") {
			const l = m.latency;
			return {
				vadMs: l.vadMs != null ? Number(l.vadMs) : null,
				asrMs: l.asrMs != null ? Number(l.asrMs) : null,
				llmFirstMs: l.llmFirstMs != null ? Number(l.llmFirstMs) : null,
				ttsFirstMs: l.ttsFirstMs != null ? Number(l.ttsFirstMs) : null,
				totalMs: l.totalMs != null ? Number(l.totalMs) : null,
			};
		}
	}
	return null;
}

// 纯函数：将原始后端聚合态或演示快照归一为生命中枢完整视图模型（空态/部分缺失永不抛错）。
function deriveStageModel(rawState, demoMode) {
	const isDemo = !!demoMode;
	const src = isDemo
		? STAGE_DEMO_SNAPSHOT
		: (rawState && typeof rawState === "object" ? rawState : {});

	const cfgWrap = src.config && typeof src.config === "object" ? src.config : {};
	const cfgObj = cfgWrap.config && typeof cfgWrap.config === "object"
		? cfgWrap.config
		: (!("ok" in cfgWrap) ? cfgWrap : {});
	const platforms = Object.assign(
		{},
		cfgObj.platforms && typeof cfgObj.platforms === "object" ? cfgObj.platforms : {},
		src.platforms && typeof src.platforms === "object" ? src.platforms : {}
	);

	const status = src.status && typeof src.status === "object" ? src.status : {};
	const svcWrap = src.services && typeof src.services === "object" ? src.services : {};
	const services = svcWrap.services && typeof svcWrap.services === "object" ? svcWrap.services : svcWrap;
	const connRaw = src.connections && typeof src.connections === "object" ? src.connections : {};
	const espStatus = src.esp32 && typeof src.esp32 === "object" ? src.esp32 : {};
	const espLog = src.esp32Log && typeof src.esp32Log === "object" ? src.esp32Log : {};
	const avatarRaw = src.avatar && typeof src.avatar === "object" ? src.avatar : {};
	const docRaw = src.doctor && typeof src.doctor === "object" ? src.doctor : {};

	const memOvWrap = src.memoryOverview && typeof src.memoryOverview === "object" ? src.memoryOverview : {};
	const memOv = memOvWrap.data && typeof memOvWrap.data === "object" ? memOvWrap.data : memOvWrap;
	const topicsArr = Array.isArray(src.topics)
		? src.topics
		: (src.topics && Array.isArray(src.topics.data) ? src.topics.data : []);
	const brainRaw = src.brain && typeof src.brain === "object" ? src.brain : null;

	// 1. 情绪与生物钟
	const rawMood = status.mood && typeof status.mood === "object" ? status.mood : {};
	const moodVal = rawMood.value != null ? Math.round(clampNum(rawMood.value, 0, 100)) : 62;
	const moodHunger = rawMood.hunger != null ? Math.round(clampNum(rawMood.hunger, 0, 100)) : 0;
	const palette = moodPalette(moodVal, moodHunger);
	const schedulerOk = !!(status.scheduler && status.scheduler.ok);
	const dryRun = typeof status.dryRun === "boolean"
		? status.dryRun
		: (cfgObj.guard && typeof cfgObj.guard.dryRun === "boolean" ? cfgObj.guard.dryRun : true);

	const todayStats = {
		comments: Math.max(0, Number(status.commentsToday) || 0),
		shares: Math.max(0, Number(status.sharesToday) || 0),
		sharesMax: status.sharesMax != null
			? Math.max(0, Number(status.sharesMax) || 0)
			: (cfgObj.quota && cfgObj.quota.shareDaily != null ? Math.max(0, Number(cfgObj.quota.shareDaily) || 0) : 3),
	};

	// 2. 五感通道归一化（若 /connections 里的 esp32 为空对象，则用 /esp32/status 补齐）
	const mergedConn = Object.assign({}, connRaw);
	const connEsp = mergedConn.esp32 && typeof mergedConn.esp32 === "object" ? mergedConn.esp32 : {};
	if (connEsp.running === undefined && (espStatus.running !== undefined || espStatus.enabled !== undefined || Array.isArray(espStatus.devices))) {
		mergedConn.esp32 = Object.assign({}, connEsp, {
			enabled: espStatus.enabled,
			running: espStatus.running,
			devices: Array.isArray(espStatus.devices) ? espStatus.devices : connEsp.devices,
		});
	}
	const connRows = deriveConnections(mergedConn, platforms);
	const rowById = {};
	for (let i = 0; i < connRows.length; i++) {
		if (connRows[i] && connRows[i].id) rowById[connRows[i].id] = connRows[i];
	}

	const channels = STAGE_CHANNEL_ORDER.map((id) => {
		const r = rowById[id] || { id: id, label: STAGE_CHANNEL_LABELS[id] || id, state: "unknown", summary: "未检测" };
		const enabled = typeof platforms[id] === "boolean"
			? platforms[id]
			: (id === "esp32" && typeof espStatus.enabled === "boolean" ? espStatus.enabled : false);
		const rawStateNorm = r.state === "ok" || r.state === "warn" || r.state === "off" ? r.state : "idle";
		const normState = !enabled && rawStateNorm === "ok" ? "idle" : rawStateNorm;
		const parts = [r.summary || "未检测"];
		if (id === "qq" && services.qq && services.qq.running) parts.push("服务运行中");
		if (id === "douyin" && services.douyin && services.douyin.running) parts.push("私信服务运行中");
		if (id === "wechat" && connRaw.wechat && connRaw.wechat.ageSec != null) parts.push("心跳 " + connRaw.wechat.ageSec + "s 前");
		if (id === "esp32" && espStatus.otaUrl) parts.push("OTA 就绪");
		if (id === "esp32" && espStatus.lastError) parts.push(short(espStatus.lastError, 64));
		if (!enabled && normState !== "off") parts.unshift("开关未启");
		return {
			id: id,
			label: STAGE_CHANNEL_LABELS[id] || r.label || id,
			enabled: enabled,
			state: normState,
			summary: r.summary || "未检测",
			detail: parts.filter(Boolean).join(" · "),
		};
	});

	// 3. QQ 二维码预览
	const qrRaw = src.qqQr && typeof src.qqQr === "object" ? src.qqQr : null;
	const qqLoggedIn = !!(connRaw.qq && connRaw.qq.loggedIn === true);
	const qqQr = (!qqLoggedIn && qrRaw && qrRaw.dataUrl && qrRaw.exists !== false)
		? {
			dataUrl: String(qrRaw.dataUrl),
			ageSec: qrRaw.ageSec != null ? Number(qrRaw.ageSec) : null,
		}
		: null;

	// 4. 医生诊断待处理
	const docEntries = Array.isArray(docRaw.entries)
		? docRaw.entries.filter((e) => e && typeof e === "object" && e.id)
		: [];
	const docFixable = Array.isArray(docRaw.fixable) ? docRaw.fixable.slice() : [];
	let blocker = 0;
	let warn = 0;
	let info = 0;
	if (docEntries.length) {
		for (let i = 0; i < docEntries.length; i++) {
			const s = stageDataSevOf(docEntries[i]);
			if (s === "blocker") blocker += 1;
			else if (s === "warn") warn += 1;
			else info += 1;
		}
	} else if (docRaw.counts && typeof docRaw.counts === "object") {
		blocker = Math.max(0, Number(docRaw.counts.blocker) || 0);
		warn = Math.max(0, Number(docRaw.counts.warn) || 0);
		info = Math.max(0, Number(docRaw.counts.info) || 0);
	}

	// 5. ESP32 实体声光链路
	const rawDevices = Array.isArray(espStatus.devices) ? espStatus.devices : [];
	const nowTs = Date.now();
	const devices = isDemo
		? rawDevices.map((d) => Object.assign({}, d, {
			connectedAt: nowTs - 480000,
			lastSeenAt: nowTs - 4000,
		}))
		: rawDevices.slice();
	const recent = Array.isArray(espLog.rows) ? espLog.rows.slice() : [];
	const latency = stageExtractLatency(recent);
	const packs = Array.isArray(avatarRaw.packs) ? avatarRaw.packs.slice() : [];

	const esp32 = {
		running: !!espStatus.running,
		devices: devices,
		latency: latency,
		recent: recent,
		packs: packs,
		otaUrl: String(espStatus.otaUrl || ""),
		tokenSet: !!espStatus.tokenSet,
		lastError: String(espStatus.lastError || ""),
	};

	// 6. 记忆脉动与脑状态
	const cSrc = memOv.counts && typeof memOv.counts === "object" ? memOv.counts : {};
	const counts = {
		today: Math.max(0, Number(cSrc.today) || 0),
		total: Math.max(0, Number(cSrc.total) || 0),
		due: Math.max(0, Number(cSrc.due) || 0),
		alarms: Math.max(0, Number(cSrc.alarms) || 0),
		contacts: Math.max(0, Number(cSrc.contacts) || 0),
		groups: Math.max(0, Number(cSrc.groups) || 0),
	};
	const mode = String(memOv.mode || (brainRaw && brainRaw.mode) || (cfgObj.brain && cfgObj.brain.mode) || "shadow");
	const topics = topicsArr
		.filter((t) => t && typeof t === "object" && (t.id || t.name))
		.map((t, idx) => ({
			id: String(t.id || ("tp-" + idx)),
			name: String(t.name || t.id || ("话题 " + (idx + 1))),
			parent: t.parent ? String(t.parent) : null,
			kw: Array.isArray(t.kw) ? t.kw.map((k) => String(k || "")).filter(Boolean) : [],
			weight: Number.isFinite(Number(t.weight)) ? Number(t.weight) : 1,
			epCount: Math.max(0, Number(t.epCount) || 0),
		}));
	const brain = brainRaw
		? {
			mode: String(brainRaw.mode || mode),
			episodes: Math.max(0, Number(brainRaw.episodes) || 0),
			facts: brainRaw.facts && typeof brainRaw.facts === "object"
				? {
					total: Math.max(0, Number(brainRaw.facts.total) || 0),
					active: Math.max(0, Number(brainRaw.facts.active) || 0),
					noProv: Math.max(0, Number(brainRaw.facts.noProv) || 0),
				}
				: { total: 0, active: 0, noProv: 0 },
			intents: brainRaw.intents && typeof brainRaw.intents === "object"
				? {
					total: Math.max(0, Number(brainRaw.intents.total) || 0),
					byState: brainRaw.intents.byState && typeof brainRaw.intents.byState === "object" ? brainRaw.intents.byState : {},
				}
				: { total: 0, byState: {} },
			consolidation: brainRaw.consolidation && typeof brainRaw.consolidation === "object"
				? {
					lastRunAt: Number(brainRaw.consolidation.lastRunAt) || 0,
					processed: Math.max(0, Number(brainRaw.consolidation.processed) || 0),
				}
				: { lastRunAt: 0, processed: 0 },
			derived: brainRaw.derived && typeof brainRaw.derived === "object"
				? {
					schemata: Math.max(0, Number(brainRaw.derived.schemata) || 0),
					competence: Math.max(0, Number(brainRaw.derived.competence) || 0),
				}
				: { schemata: 0, competence: 0 },
			tasks: brainRaw.tasks && typeof brainRaw.tasks === "object"
				? {
					queued: Math.max(0, Number(brainRaw.tasks.queued) || 0),
					leased: Math.max(0, Number(brainRaw.tasks.leased) || 0),
				}
				: { queued: 0, leased: 0 },
			today: brainRaw.today && typeof brainRaw.today === "object" ? brainRaw.today : {},
		}
		: null;

	return {
		demoMode: isDemo,
		mood: { value: moodVal, hunger: moodHunger, palette: palette },
		schedulerOk: schedulerOk,
		dryRun: dryRun,
		todayStats: todayStats,
		channels: channels,
		qqQr: qqQr,
		doctor: { blocker: blocker, warn: warn, info: info, entries: docEntries, fixable: docFixable },
		esp32: esp32,
		memory: { mode: mode, counts: counts, topics: topics, brain: brain },
	};
}

// 生命中枢聚合数据 Hook：10 路主数据并发软读 + 2 路按需条件读取，单项失败独立记录 errs[key] 绝不白屏。
function useStageData() {
	const [raw, setRaw] = useState({});
	const [loading, setLoading] = useState(true);
	const [errs, setErrs] = useState({});
	const alive = useRef(true);
	const seq = useRef(0);

	const reload = useCallback(async () => {
		const my = ++seq.current;
		setLoading(true);
		const nextRaw = {};
		const nextErrs = {};

		const grab = async (key, fn) => {
			try {
				const data = await fn();
				nextRaw[key] = data;
				return data;
			} catch (e) {
				nextErrs[key] = String((e && e.message) || e);
				return null;
			}
		};

		const tasks = [
			grab("config", () => api("/config", undefined, { allowNotOk: true })),
			grab("status", () => api("/status")),
			grab("services", () => api("/services")),
			grab("connections", () => api("/connections")).then(async (conn) => {
				if (conn && conn.qq && conn.qq.qr && conn.qq.qr.exists) {
					await grab("qqQr", () => api("/qq/qrcode"));
				} else {
					nextRaw.qqQr = null;
				}
			}),
			grab("doctor", () => api("/doctor", undefined, { allowNotOk: true })),
			grab("esp32", () => api("/esp32/status")).then(async (st) => {
				const first = st && Array.isArray(st.devices) ? st.devices[0] : null;
				if (first && first.deviceId) {
					await grab("esp32Log", () => api("/esp32/log?device=" + encodeURIComponent(first.deviceId) + "&limit=20"));
				} else {
					nextRaw.esp32Log = { ok: true, rows: [] };
				}
			}),
			grab("avatar", () => api("/esp32/avatar")),
			grab("memoryOverview", () => memoryView("overview")),
			grab("topics", () => memoryView("topics", { limit: 50 })),
			grab("brain", () => api("/brain")),
		];

		await Promise.all(tasks);
		if (!alive.current || my !== seq.current) return;
		setRaw((prev) => Object.assign({}, prev || {}, nextRaw));
		setErrs(nextErrs);
		setLoading(false);
	}, []);

	const reloadDoctor = useCallback(async () => {
		try {
			const doc = await api("/doctor", undefined, { allowNotOk: true });
			if (!alive.current) return doc;
			setRaw((prev) => Object.assign({}, prev || {}, { doctor: doc }));
			setErrs((prev) => {
				if (!prev || !prev.doctor) return prev;
				const next = Object.assign({}, prev);
				delete next.doctor;
				return next;
			});
			return doc;
		} catch (e) {
			if (alive.current) {
				setErrs((prev) => Object.assign({}, prev || {}, { doctor: String((e && e.message) || e) }));
			}
			return null;
		}
	}, []);

	const applyLocalPatch = useCallback((patch) => {
		if (!patch) return;
		setRaw((prev) => {
			const base = prev && typeof prev === "object" ? prev : {};
			if (typeof patch === "function") return patch(base);
			return section(base, patch);
		});
	}, []);

	useEffect(() => {
		alive.current = true;
		reload();
		return () => { alive.current = false; };
	}, [reload]);

	return {
		raw: raw,
		loading: loading,
		errs: errs,
		reload: reload,
		reloadDoctor: reloadDoctor,
		applyLocalPatch: applyLocalPatch,
	};
}

__test.STAGE_DEMO_SNAPSHOT = STAGE_DEMO_SNAPSHOT;
__test.deriveStageModel = deriveStageModel;
