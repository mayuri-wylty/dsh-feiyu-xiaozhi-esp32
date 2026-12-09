// ===== Slide-over Drawers & Emotion Wardrobe =====
// 通道控制台抽屉（热开关 / 快捷动作 / QQ 二维码 / ESP32 自检与延迟 / Doctor 一键修复）、
// 栖境手账阅读器（自我画像 / 日报 / 复盘 / 梦境与故事）、21 表情衣橱气泡。
// 纯展示 + 回调分发：写请求全部经 props.onAction（页面统一接入演示态零写守卫）。

const STAGE_SEV_LABEL = { blocker: "阻断", warn: "注意", info: "提示" };

const STAGE_WF_SEGS = [
	{ key: "vadMs", cls: "seg-vad", label: "VAD", tip: "端点检测（VAD）" },
	{ key: "asrMs", cls: "seg-asr", label: "ASR", tip: "语音识别（ASR）" },
	{ key: "llmFirstMs", cls: "seg-llm", label: "LLM", tip: "LLM 首字延迟" },
	{ key: "ttsFirstMs", cls: "seg-tts", label: "TTS", tip: "TTS 首帧延迟" },
];

const STAGE_READER_TABS = [
	{ id: "self", label: "自我画像" },
	{ id: "report", label: "今日日报" },
	{ id: "review", label: "复盘日记" },
	{ id: "dream", label: "梦境与故事" },
];

function stageNumMs(raw) {
	if (raw === null || raw === undefined || raw === "") return null;
	const n = Number(raw);
	return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

// 4 段分发光延迟瀑布条：各段宽度按毫秒等比，总耗时单独读数；无采样时呈现克制空态。
function LatencyWaterfall(props) {
	const lat = props && props.latency && typeof props.latency === "object" ? props.latency : null;
	const segs = STAGE_WF_SEGS.map((s) => ({ key: s.key, cls: s.cls, label: s.label, tip: s.tip, ms: lat ? stageNumMs(lat[s.key]) : null }));
	const segSum = segs.reduce((acc, s) => acc + (s.ms != null ? s.ms : 0), 0);
	const rawTotal = lat ? stageNumMs(lat.totalMs) : null;
	const hasAny = segs.some((s) => s.ms != null) || rawTotal != null;
	const totalMs = rawTotal != null && rawTotal > 0 ? rawTotal : segSum;

	if (!hasAny) {
		return h("div", { className: "fy-wf-wrap is-empty" },
			h("div", { className: "fy-wf-head" },
				h("span", { className: "fy-wf-title" }, "语音链路延迟"),
				h("span", { className: "fy-wf-empty" }, "暂无采样")),
			h("div", { className: "fy-wf-bar is-empty", "aria-hidden": "true" }));
	}
	const denom = segSum > 0 ? segSum : 1;
	const tipText = segs.map((s) => s.tip + "：" + (s.ms != null ? s.ms + "ms" : "—")).concat(["总耗时：" + totalMs + "ms"]).join("\n");
	return h("div", { className: "fy-wf-wrap" },
		h("div", { className: "fy-wf-head" },
			h("span", { className: "fy-wf-title" }, "语音链路延迟", h(Tip, { label: "延迟瀑布详情", text: tipText })),
			h("span", { className: "fy-wf-total" }, "总计 " + totalMs + "ms")),
		h("div", { className: "fy-wf-bar", role: "img", "aria-label": "语音链路总耗时 " + totalMs + " 毫秒" },
			segs.map((s) => {
				const pct = s.ms != null && segSum > 0 ? Math.round((s.ms / denom) * 1000) / 10 : 0;
				return h("span", {
					key: s.key, className: "fy-wf-seg " + s.cls + (pct > 0 ? " has-val" : ""),
					"data-wf-seg": s.key, "data-ms": s.ms != null ? String(s.ms) : "", title: s.label + " " + (s.ms != null ? s.ms + "ms" : "—"),
					style: { width: pct + "%" },
				});
			})),
		h("div", { className: "fy-wf-legend" },
			segs.map((s) => h("span", { className: "fy-wf-item", key: s.key },
				h("i", { className: "fy-wf-swatch " + s.cls, "aria-hidden": "true" }), s.label + " ", h("b", null, s.ms != null ? s.ms + "ms" : "—")))));
}

// 内联 Markdown（双星号粗体 / 反引号行内代码），手写扫描；不使用 dangerouslySetInnerHTML。
function stageInlineMd(text, keyBase) {
	const src = String(text == null ? "" : text);
	const tick = String.fromCharCode(96);
	const parts = [];
	let buf = "";
	let i = 0;
	let n = 0;
	const flush = () => {
		if (buf) { parts.push(buf); buf = ""; }
	};
	while (i < src.length) {
		if (src.startsWith("**", i)) {
			const end = src.indexOf("**", i + 2);
			if (end > i + 2) {
				flush();
				parts.push(h("b", { key: keyBase + "-" + n }, src.slice(i + 2, end)));
				n += 1;
				i = end + 2;
				continue;
			}
		}
		if (src.charAt(i) === tick) {
			const end = src.indexOf(tick, i + 1);
			if (end > i + 1) {
				flush();
				parts.push(h("code", { key: keyBase + "-" + n }, src.slice(i + 1, end)));
				n += 1;
				i = end + 1;
				continue;
			}
		}
		buf += src.charAt(i);
		i += 1;
	}
	flush();
	return parts;
}

function stageRenderMarkdown(source) {
	const lines = String(source == null ? "" : source).replace(/\r/g, "").split("\n");
	const out = [];
	let para = [];
	let list = null;
	let k = 0;
	const flushPara = () => {
		if (para.length) { out.push(h("p", { key: "p" + (k++) }, stageInlineMd(para.join(" "), "p" + k))); para = []; }
	};
	const flushList = () => {
		if (list) {
			const idx = k++;
			out.push(h("ul", { key: "u" + idx }, list.map((it, i) => h("li", { key: i }, stageInlineMd(it, "u" + idx + "-" + i)))));
			list = null;
		}
	};
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i].trim();
		const hm = /^(#{1,4})\s+(.*)$/.exec(line);
		const lm = /^(?:[-*+]|\d+[.])\s+(.*)$/.exec(line);
		if (!line) { flushPara(); flushList(); continue; }
		if (hm) { flushPara(); flushList(); out.push(h("h5", { key: "h" + (k++), className: "fy-md-h" }, stageInlineMd(hm[2], "h" + k))); continue; }
		if (lm) { flushPara(); if (!list) list = []; list.push(lm[1]); continue; }
		flushList();
		para.push(line);
	}
	flushPara();
	flushList();
	return out;
}

function StageMarkdown(props) {
	const nodes = stageRenderMarkdown(props && props.text);
	if (!nodes.length) return null;
	return h("div", { className: "fy-md" }, nodes);
}

function stageSevOf(entry) {
	const s = entry && entry.severity;
	return s === "blocker" || s === "warn" || s === "info" ? s : "warn";
}

function stageEntryMatches(entry, channelId) {
	if (!entry || !channelId) return false;
	const id = String(entry.id || "");
	return entry.platform === channelId || id.indexOf("." + channelId + ".") >= 0 || id.indexOf("channel." + channelId) === 0;
}

function DrawerHead(props) {
	return h("div", { className: "fy-drw-head" },
		h("div", { className: "fy-drw-title" }, props.icon || null, h("span", null, props.title), props.state ? h(StatusDot, { state: props.state }) : null),
		h("div", { className: "fy-drw-act" }, props.extra || null,
			h("button", { type: "button", className: "fy-btn fy-icon-btn fy-drw-close", "aria-label": "关闭", onClick: props.onClose }, "×")));
}

function DoctorList(props) {
	const entries = Array.isArray(props.entries) ? props.entries : [];
	const fixable = Array.isArray(props.fixable) ? props.fixable : [];
	const channelId = props.channelId || "";
	const sorted = entries.slice().sort((a, b) => (stageEntryMatches(b, channelId) ? 1 : 0) - (stageEntryMatches(a, channelId) ? 1 : 0));
	if (!sorted.length) {
		return h("div", { className: "fy-drw-ok" }, h(StatusDot, { state: "ok" }), "一切正常，没有待处理的问题");
	}
	return h("div", { className: "fy-doc-list" },
		sorted.map((entry) => {
			const sev = stageSevOf(entry);
			const fx = entry.fix && typeof entry.fix === "object" ? entry.fix : null;
			const canFix = fixable.indexOf(entry.id) >= 0 && (!fx || fx.kind === "auto" || fx.kind === "elevated");
			const fixing = props.busyKey === "fix:" + entry.id;
			return h("div", { className: "fy-doc-item sev-" + sev + (stageEntryMatches(entry, channelId) ? " is-mine" : ""), key: entry.id, "data-doc-id": entry.id, "data-sev": sev },
				h("div", { className: "fy-doc-row" },
					h("span", { className: "fy-doc-sev sev-" + sev }, STAGE_SEV_LABEL[sev]),
					h("span", { className: "fy-doc-title" }, String(entry.title || entry.id)),
					canFix
						? h("button", {
							type: "button", className: "fy-btn primary fy-doc-fix", disabled: !!props.busyKey,
							onClick: () => props.onFix && props.onFix(entry.id),
						}, fixing ? "修复中…" : "一键修复")
						: (fx ? h("span", { className: "fy-doc-manual" }, "需手动：" + String(fx.label || "处理"), fx.why ? h(Tip, { label: "手动处理说明", text: String(fx.why) }) : null) : null)),
				entry.detail ? h("div", { className: "fy-doc-detail" }, short(entry.detail, 140)) : null);
		}));
}

// ===== 通道控制台抽屉 =====
function ChannelConsoleDrawer(props) {
	const p = props || {};
	const model = p.model && typeof p.model === "object" ? p.model : {};
	const channelId = String(p.channelId || "");
	const open = !!p.open;
	const [busyKey, setBusyKey] = useState("");
	const [qr, setQr] = useState({ status: "idle", dataUrl: "", ageSec: null, expired: false });
	const [check, setCheck] = useState(null);
	const aliveRef = useRef(true);
	useEffect(() => {
		aliveRef.current = true;
		return () => { aliveRef.current = false; };
	}, []);

	const loadQr = () => {
		if (!p.loadQqQr) return;
		setQr((cur) => Object.assign({}, cur, { status: "loading" }));
		Promise.resolve(p.loadQqQr()).then((r) => {
			if (!aliveRef.current) return;
			const ok = r && r.exists !== false && r.dataUrl;
			setQr({ status: ok ? "ready" : "none", dataUrl: ok ? String(r.dataUrl) : "", ageSec: r && r.ageSec != null ? Number(r.ageSec) : null, expired: !!(r && r.expired) });
		}).catch(() => { if (aliveRef.current) setQr({ status: "none", dataUrl: "", ageSec: null, expired: false }); });
	};
	useEffect(() => {
		if (open && channelId === "qq") loadQr();
		return undefined;
	}, [open, channelId]);

	if (!open) return null;
	const channels = Array.isArray(model.channels) ? model.channels : [];
	const ch = channels.find((c) => c && c.id === channelId) || null;
	const doctor = model.doctor && typeof model.doctor === "object" ? model.doctor : { entries: [], fixable: [], blocker: 0, warn: 0, alerts: 0 };
	const esp = model.esp32 && typeof model.esp32 === "object" ? model.esp32 : {};
	const isDoctor = channelId === "doctor";

	const run = async (kind, opts, key) => {
		if (!p.onAction) return;
		setBusyKey(key || kind);
		try {
			const r = await p.onAction(kind, opts);
			if (aliveRef.current && kind === "esp32-selfcheck" && r && r.data) setCheck(Array.isArray(r.data.checks) ? r.data.checks : []);
		} finally {
			if (aliveRef.current) setBusyKey("");
		}
	};
	const btn = (kind, label, opts, primary, key) => {
		const k = key || kind;
		return h("button", {
			key: k, type: "button", className: "fy-btn" + (primary ? " primary" : ""), disabled: !!busyKey, "data-act": kind,
			onClick: () => run(kind, opts, k),
		}, busyKey === k ? label + "…" : label);
	};

	const body = [];
	if (ch && !isDoctor) {
		const actions = [];
		if (ch.id === "bilibili") actions.push(btn("bili-watch", "B站静默刷一轮", {}, true));
		if (ch.id === "douyin") actions.push(btn("douyin-watch", "抖音开始看 10m", { duration: 10 }, true));
		if (ch.id === "qq") actions.push(btn("service", "重启 QQ", { target: "qq", label: "QQ" }, true, "svc:qq"));
		if (ch.id === "wechat") actions.push(btn("service", "重启微信", { target: "wechat", label: "微信" }, true, "svc:wechat"));
		if (ch.id === "esp32") actions.push(btn("esp32-selfcheck", "自检", {}, true));
		body.push(h("section", { className: "fy-drw-sec", key: "sum" },
			h("div", { className: "fy-drw-meta" },
				h("span", { className: "fy-chip" }, ch.summary || "未检测"),
				h(Tip, { label: "通道详情", text: ch.id === "qq" && model.services && model.services.qq && model.services.qq.running ? "QQ 服务进程运行中" : ch.summary }, null)),
			h("div", { className: "fy-drw-actions" }, actions)));

		if (ch.id === "qq") {
			body.push(h("section", { className: "fy-drw-sec", key: "qr" },
				h("div", { className: "fy-drw-sec-head" }, h("span", null, "登录二维码"),
					h("button", { type: "button", className: "fy-btn", disabled: qr.status === "loading", onClick: loadQr }, qr.status === "loading" ? "加载中…" : "刷新")),
				qr.status === "ready"
					? h("div", { className: "fy-qr-box" },
						h("img", { className: "fy-qr-img", src: qr.dataUrl, alt: "QQ 登录二维码" }),
						h("span", { className: "fy-qr-meta" }, qr.expired ? "已过期" : (qr.ageSec != null ? qr.ageSec + " 秒前生成" : "手机 QQ 扫码")))
					: h("div", { className: "fy-drw-empty" }, qr.status === "loading" ? "正在读取…" : "当前没有待扫的二维码")));
		}
		if (ch.id === "esp32") {
			const devs = Array.isArray(esp.devices) ? esp.devices : [];
			const recent = Array.isArray(esp.recent) ? esp.recent.slice(-5) : [];
			body.push(h("section", { className: "fy-drw-sec", key: "esp" },
				h("div", { className: "fy-drw-meta" },
					h("span", { className: "fy-chip" }, h(StatusDot, { state: devs.length ? "ok" : (esp.running ? "warn" : "off") }), "在线设备 ", h("b", null, String(devs.length))),
					h("span", { className: "fy-chip", "data-token-set": esp.tokenSet ? "1" : "0" }, h(StatusDot, { state: esp.tokenSet ? "ok" : "warn" }), esp.tokenSet ? "Token 已配置" : "Token 未配置"),
					h("span", { className: "fy-chip" }, h(StatusDot, { state: esp.asrAvailable ? "ok" : "warn" }), esp.asrAvailable ? "ASR 就绪" : "ASR 未就绪")),
				h(LatencyWaterfall, { latency: esp.latency }),
				check
					? h("div", { className: "fy-checks" }, check.length
						? check.map((c, i) => h("div", { className: "fy-check " + (c && c.ok ? "ok" : "bad"), key: i }, h(StatusDot, { state: c && c.ok ? "ok" : "off" }), String((c && (c.name || c.label || c.id)) || "检查项"), c && (c.detail || c.msg) ? h("span", { className: "fy-check-d" }, short(c.detail || c.msg, 60)) : null))
						: h("div", { className: "fy-drw-empty" }, "自检没有返回明细"))
					: null,
				recent.length
					? h("div", { className: "fy-drw-chat", "aria-label": "最近对话" }, recent.map((r, i) => h("div", { className: "fy-drw-bubble " + (r && r.role === "assistant" ? "assistant" : "user"), key: i },
						h("b", null, r && r.role === "assistant" ? "她" : "你"), short(r && r.text, 140))))
					: h("div", { className: "fy-drw-empty" }, "暂无语音对话"),
				esp.lastError ? h("div", { className: "fy-notice err", role: "alert" }, short(esp.lastError, 120)) : null));
		}
	}

	body.push(h("section", { className: "fy-drw-sec", key: "doc" },
		h("div", { className: "fy-drw-sec-head" }, h("span", null, "Doctor 问题与修复"),
			doctor.alerts > 0 ? h("span", { className: "fy-chip" }, "阻断 " + doctor.blocker + " · 注意 " + doctor.warn) : null),
		h(DoctorList, { entries: doctor.entries, fixable: doctor.fixable, channelId: isDoctor ? "" : channelId, busyKey: busyKey, onFix: (id) => run("doctor-fix", { id: id }, "fix:" + id) })));

	const title = isDoctor ? "诊断与快修" : (ch ? ch.label + " 通道控制台" : "通道控制台");
	return h("aside", { className: "fy-drawer fy-drawer-channel", role: "dialog", "aria-label": title, "data-drawer": "channel", "data-channel": channelId },
		h(DrawerHead, {
			title: title, state: ch && !isDoctor ? ch.state : (doctor.blocker > 0 ? "off" : doctor.warn > 0 ? "warn" : "ok"),
			icon: ch && !isDoctor ? h(ChannelGlyph, { channel: ch.id, size: 16 }) : null, onClose: p.onClose,
			extra: ch && !isDoctor
				? h(Toggle, { on: ch.enabled, name: "stage-" + ch.id, label: ch.label + " 通道开关", disabled: !!busyKey, onChange: (v) => run("platform", { key: ch.id, on: v, label: ch.label }, "plat") })
				: null,
		}),
		h("div", { className: "fy-drw-body" }, body));
}

// ===== 栖境手账阅读器 =====
function SanctuaryReaderDrawer(props) {
	const p = props || {};
	const open = !!p.open;
	const tab = STAGE_READER_TABS.some((t) => t.id === p.tab) ? p.tab : "self";
	const [busyKey, setBusyKey] = useState("");
	const aliveRef = useRef(true);
	useEffect(() => {
		aliveRef.current = true;
		return () => { aliveRef.current = false; };
	}, []);
	if (!open) return null;

	const model = p.model && typeof p.model === "object" ? p.model : {};
	const self = model.self || { owner: "", self: "", narrative: "", meta: {}, history: [], wins: [] };
	const diary = model.diary || { latestStory: null, latestDreams: [], dreamProse: "", recentJournal: [] };
	const reports = p.reports && typeof p.reports === "object" ? p.reports : {};
	const gen = async (kind) => {
		if (!p.onGenerate) return;
		setBusyKey(kind);
		try { await p.onGenerate(kind); } finally { if (aliveRef.current) setBusyKey(""); }
	};
	const genBtn = (kind, label) => h("button", {
		type: "button", className: "fy-btn primary", "data-act": kind, disabled: !!busyKey, onClick: () => gen(kind),
	}, busyKey === kind ? label + "…" : label);

	let content = null;
	if (tab === "self") {
		const sections = [["我是谁", self.self], ["主人", self.owner], ["叙事", self.narrative]].filter((s) => s[1]);
		const history = Array.isArray(self.history) ? self.history.slice(0, 5) : [];
		const wins = Array.isArray(self.wins) ? self.wins.slice(0, 5) : [];
		content = h("div", { className: "fy-rd-pane" },
			h("div", { className: "fy-drw-meta" },
				h("span", { className: "fy-chip" }, "版本 v" + (self.meta && self.meta.version != null ? self.meta.version : 0)),
				self.meta && self.meta.updatedAt ? h("span", { className: "fy-chip" }, "更新 " + stageRelTime(self.meta.updatedAt, Date.now())) : null),
			sections.length
				? sections.map((s) => h("section", { className: "fy-rd-card", key: s[0] }, h("div", { className: "fy-rd-label" }, s[0]), h(StageMarkdown, { text: s[1] })))
				: h("div", { className: "fy-drw-empty" }, "她还没有写下关于自己的话"),
			wins.length ? h("section", { className: "fy-rd-card" }, h("div", { className: "fy-rd-label" }, "小确幸"),
				h("ul", { className: "fy-rd-list" }, wins.map((w, i) => h("li", { key: i }, short(typeof w === "string" ? w : (w && (w.text || w.title)) || "", 100))))) : null,
			history.length ? h("section", { className: "fy-rd-card" }, h("div", { className: "fy-rd-label" }, "修订记录"),
				h("ul", { className: "fy-rd-list" }, history.map((x, i) => h("li", { key: i },
					h("b", null, "v" + (x && x.version != null ? x.version : "?")), " ", short((x && (x.reason || x.section)) || "", 80))))) : null);
	} else if (tab === "report") {
		content = h("div", { className: "fy-rd-pane" },
			h("div", { className: "fy-drw-actions" }, genBtn("report", "生成今日日报")),
			reports.report ? h("section", { className: "fy-rd-card" }, h(StageMarkdown, { text: reports.report })) : h("div", { className: "fy-drw-empty" }, "还没有生成今天的日报"));
	} else if (tab === "review") {
		const lines = Array.isArray(diary.recentJournal) ? diary.recentJournal : [];
		content = h("div", { className: "fy-rd-pane" },
			h("div", { className: "fy-drw-actions" }, genBtn("review", "写今日复盘")),
			reports.review ? h("section", { className: "fy-rd-card" }, h(StageMarkdown, { text: reports.review })) : null,
			lines.length
				? h("section", { className: "fy-rd-card" }, h("div", { className: "fy-rd-label" }, "最近的日记"),
					lines.map((ln, i) => h("div", { className: "fy-rd-line", key: i }, h("span", { className: "fy-rd-day" }, String((ln && ln.day) || "")), h("span", null, short((ln && ln.text) || "", 160)))))
				: h("div", { className: "fy-drw-empty" }, "日记本还是空白的"));
	} else {
		const story = diary.latestStory && typeof diary.latestStory === "object" ? diary.latestStory : null;
		const threads = story && Array.isArray(story.threads) ? story.threads : [];
		const dreams = Array.isArray(diary.latestDreams) ? diary.latestDreams : [];
		content = h("div", { className: "fy-rd-pane" },
			dreams.length
				? h("section", { className: "fy-rd-card" }, h("div", { className: "fy-rd-label" }, "最近的梦"),
					dreams.map((d, i) => h("div", { className: "fy-rd-dream", key: (d && d.id) || i }, h("span", { className: "fy-tag" }, String((d && d.kind) || "梦")), short((d && (d.text || d.summary)) || "", 160))))
				: null,
			diary.dreamProse ? h("section", { className: "fy-rd-card" }, h(StageMarkdown, { text: diary.dreamProse })) : null,
			story
				? h("section", { className: "fy-rd-card" }, h("div", { className: "fy-rd-label" }, "今日故事" + (story.day ? " · " + story.day : "")),
					story.title ? h("div", { className: "fy-rd-story-title" }, short(story.title, 100)) : null,
					threads.map((th, i) => h("div", { className: "fy-rd-thread", key: (th && th.id) || i },
						h("b", null, short((th && th.title) || "线索 " + (i + 1), 40)),
						(Array.isArray(th && th.bullets) ? th.bullets : []).slice(0, 4).map((b, bi) => h("div", { className: "fy-rd-bullet", key: bi }, short((b && b.text) || "", 140))))))
				: null,
			!dreams.length && !diary.dreamProse && !story ? h("div", { className: "fy-drw-empty" }, "还没有梦境与故事") : null);
	}

	return h("aside", { className: "fy-drawer fy-drawer-reader", role: "dialog", "aria-label": "栖境手账", "data-drawer": "reader", "data-tab": tab },
		h(DrawerHead, { title: "手账", icon: h(KoiIcon, { size: 16 }), onClose: p.onClose }),
		h("div", { className: "fy-rd-tabs", role: "tablist" },
			STAGE_READER_TABS.map((t) => h("button", {
				key: t.id, type: "button", role: "tab", "aria-selected": tab === t.id ? "true" : "false", "data-tab-id": t.id,
				className: "fy-rd-tab" + (tab === t.id ? " on" : ""), onClick: () => p.onTab && p.onTab(t.id),
			}, t.label))),
		h("div", { className: "fy-drw-body" }, content));
}

// ===== 21 表情衣橱 =====
function EmotionWardrobePopover(props) {
	const p = props || {};
	const [group, setGroup] = useState("all");
	if (!p.open) return null;
	const available = Array.isArray(p.available) ? p.available : [];
	const groups = STAGE_EMOTIONS.filter((g) => group === "all" || g.key === group);
	const imgs = stageCanLoadImages();
	return h("div", { className: "fy-ward", role: "dialog", "aria-label": "21 表情衣橱", "data-popover": "wardrobe", onPointerLeave: () => p.onPreview && p.onPreview("") },
		h("div", { className: "fy-ward-chips", role: "tablist" },
			[{ key: "all", label: "全部" }].concat(STAGE_EMOTIONS).map((g) => h("button", {
				key: g.key, type: "button", role: "tab", className: "fy-ward-chip" + (group === g.key ? " on" : ""), "aria-selected": group === g.key ? "true" : "false",
				"data-group": g.key, onClick: () => setGroup(g.key),
			}, g.label))),
		h("div", { className: "fy-ward-grid" },
			groups.map((g) => g.emotions.map((emo) => {
				const pal = emotionPalette(emo);
				const hasGif = imgs && available.indexOf(emo) >= 0;
				return h("button", {
					key: emo, type: "button", className: "fy-ward-cell" + (p.current === emo ? " on" : "") + (p.preview === emo ? " is-preview" : ""),
					"data-emotion": emo, "aria-pressed": p.current === emo ? "true" : "false", "aria-label": stageEmotionLabel(emo),
					style: { "--cell-accent": pal.accent },
					onMouseEnter: () => p.onPreview && p.onPreview(emo), onFocus: () => p.onPreview && p.onPreview(emo),
					onBlur: () => p.onPreview && p.onPreview(""), onClick: () => p.onPick && p.onPick(emo),
				},
					h("span", { className: "fy-ward-thumb" },
						hasGif ? h("img", { src: stageUrlOfEmotion(emo), alt: "", loading: "lazy", draggable: false }) : h("i", { className: "fy-ward-dot" })),
					h("span", { className: "fy-ward-name" }, stageEmotionLabel(emo)));
			}))));
}

__test.LatencyWaterfall = LatencyWaterfall;
__test.ChannelConsoleDrawer = ChannelConsoleDrawer;
__test.SanctuaryReaderDrawer = SanctuaryReaderDrawer;
__test.EmotionWardrobePopover = EmotionWardrobePopover;
__test.stageRenderMarkdown = stageRenderMarkdown;
