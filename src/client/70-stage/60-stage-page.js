// ===== Living Sanctuary Page (feiyu-world) =====
// 会话侧栏「大肥鱼 · 世界」整页：水面画布 + 顶部功能带 + 左翼 / 中央水晶舱 / 右翼 + 底部陪伴坞 + 抽屉与命令舱。
// 零写守卫、分层 Esc、1–5 / E / F / / / Ctrl+K 快捷键；演示态下所有写动作被拦截并轻提示。

const STAGE_DEMO_REPORT = "# 今日日报（演示）\n\n- 评论 **14** 条，分享 **2** 条\n- 在 B站追了一部深海科普，顺手点赞\n- 帮主人记下周末水族馆的行程\n\n晚饭前心情最好，傍晚小睡了一会儿。";
const STAGE_DEMO_REVIEW = "今天最开心的是被夸了两次。\n\n复盘：深夜陪聊时语气可以再轻一点，明天少打断他。";
const STAGE_ACT_ORDER = { pet: 0, feed: 2, poke: 3, praise: 4, whisper: 1, emotion: 5, focus: 1, goodnight: 0 };

function stageRootPoint(rootEl, clientX, clientY) {
	try {
		if (!rootEl || typeof rootEl.getBoundingClientRect !== "function") return { x: 0, y: 0 };
		const r = rootEl.getBoundingClientRect();
		return { x: (Number(clientX) || 0) - r.left, y: (Number(clientY) || 0) - r.top };
	} catch { return { x: 0, y: 0 }; }
}

// 元素中心（相对根容器），用于粒子 / 彗星落点；缺 DOM 时给出稳妥的兜底坐标。
function stageCenterOf(rootEl, el, yRatio) {
	try {
		if (rootEl && el && typeof rootEl.getBoundingClientRect === "function" && typeof el.getBoundingClientRect === "function") {
			const rr = rootEl.getBoundingClientRect();
			const er = el.getBoundingClientRect();
			if (er.width || er.height) return { x: er.left - rr.left + er.width / 2, y: er.top - rr.top + er.height * (yRatio == null ? 0.5 : yRatio) };
		}
		if (rootEl && typeof rootEl.getBoundingClientRect === "function") {
			const rr = rootEl.getBoundingClientRect();
			return { x: rr.width / 2, y: rr.height * 0.45 };
		}
	} catch {}
	return { x: 0, y: 0 };
}

function stageHitVessel(vesselEl, clientX, clientY) {
	try {
		if (!vesselEl || typeof vesselEl.getBoundingClientRect !== "function") return false;
		const r = vesselEl.getBoundingClientRect();
		if (!r.width) return false;
		const dx = clientX - (r.left + r.width / 2);
		const dy = clientY - (r.top + r.height / 2);
		const rad = (Math.min(r.width, r.height) / 2) * 1.18;
		return dx * dx + dy * dy <= rad * rad;
	} catch { return false; }
}

function stageIsWater(target) {
	return !!(target && typeof target.getAttribute === "function" && target.getAttribute("data-water") === "1");
}

function LivingStagePage() {
	const data = useStageData();
	const model = data.model;
	const [nowMs, setNowMs] = useState(() => Date.now());
	const [zen, setZen] = useState(false);
	const [zoom, setZoom] = useState(false);
	const [audioOn, setAudioOn] = useState(false);
	const [cmdOpen, setCmdOpen] = useState(false);
	const [emotionOpen, setEmotionOpen] = useState(false);
	const [workOpen, setWorkOpen] = useState(false);
	const [drawer, setDrawer] = useState(null);
	const [preview, setPreview] = useState("");
	const [feeding, setFeeding] = useState(false);
	const [feedHot, setFeedHot] = useState(false);
	const [speech, setSpeech] = useState(null);
	const [notice, setNotice] = useState(null);
	const [reports, setReports] = useState({ report: "", review: "" });
	const [freedomOn, setFreedomOn] = useState(null);
	const [wtab, setWtab] = useState("a");
	const [busy, setBusy] = useState("");

	const rootRef = useRef(null);
	const canvasApi = useRef(null);
	const vesselRef = useRef(null);
	const tokenRef = useRef(null);
	const whisperRef = useRef(null);
	const synthRef = useRef(null);
	const aliveRef = useRef(true);
	const noticeTimer = useRef(0);
	const petPostAt = useRef(0);
	const lastFx = useRef(0);
	const hotRef = useRef(false);
	const latest = useRef(null);

	const shownEmotion = preview || data.activeEmotion;
	const pal = emotionPalette(shownEmotion);

	const synth = () => {
		if (!synthRef.current) synthRef.current = createHydroSynth();
		return synthRef.current;
	};
	const sfx = (name, arg) => {
		const s = synthRef.current;
		if (s && s.isEnabled()) s[name](arg);
	};
	const flash = (msg, err, demo) => {
		setNotice({ msg: String(msg || ""), err: !!err, demo: !!demo });
		clearTimeout(noticeTimer.current);
		noticeTimer.current = stageUnref(setTimeout(() => { if (aliveRef.current) setNotice(null); }, 3400));
	};
	const canvasCall = (name, ...args) => {
		const eng = canvasApi.current;
		if (eng && typeof eng[name] === "function") eng[name](...args);
	};

	useEffect(() => {
		aliveRef.current = true;
		const iv = stageUnref(setInterval(() => setNowMs(Date.now()), 20000));
		return () => {
			aliveRef.current = false;
			clearInterval(iv);
			clearTimeout(noticeTimer.current);
			if (synthRef.current) synthRef.current.destroy();
		};
	}, []);

	// 互动结果 → 粒子 / 彗星 / 台词 / 音效；演示与真实同一条路径。
	useEffect(() => {
		const f = data.fx;
		if (!f || f.id === lastFx.current) return undefined;
		lastFx.current = f.id;
		const at = stageCenterOf(rootRef.current, vesselRef.current, 0.5);
		if (f.source === "remote") {
			const rr = rootRef.current && rootRef.current.getBoundingClientRect ? rootRef.current.getBoundingClientRect() : null;
			canvasCall("comet", (rr ? rr.width : 400) * 0.14, 36, at.x, at.y, pal.accent, null);
		}
		canvasCall("burst", f.fx, at.x, at.y);
		setSpeech({ id: f.id, reply: f.reply, emotion: f.emotion, delta: f.delta });
		if (f.action === "pet") sfx("purr");
		else sfx("chime", STAGE_ACT_ORDER[f.action] || 0);
		return undefined;
	}, [data.fx]);

	useEffect(() => {
		if (!workOpen) return undefined;
		let live = true;
		Promise.resolve(data.loadFlags()).then((r) => { if (live && aliveRef.current && r) setFreedomOn(r.freedomOn); });
		return () => { live = false; };
	}, [workOpen]);

	// ── 动作 ──
	const act = async (kind, opts) => {
		const r = await data.runAction(kind, opts);
		if (r && r.blocked) { flash(STAGE_DEMO_NOTICE, false, true); return r; }
		if (r && r.message) flash(r.message, !r.ok);
		return r || { ok: false };
	};
	const doInteract = (kind, extra) => {
		const payload = Object.assign({ action: kind }, extra || {});
		sfx("pop");
		return data.interact(payload).then((r) => {
			if (r && r.ok === false && !data.demo) flash("互动失败：" + (r.error || "未知错误"), true);
			return r;
		});
	};
	const toggleAudio = (next) => {
		const on = synth().setEnabled(next);
		setAudioOn(!!on);
		if (next && !on) flash("此环境不支持水声", true);
		else if (on) synth().droplet();
	};
	const openChannel = (id, e) => {
		setDrawer({ type: "channel", id: id });
		setEmotionOpen(false);
		setWorkOpen(false);
		const root = rootRef.current;
		let sat = null;
		try { sat = root && typeof root.querySelector === "function" ? root.querySelector('[data-stage-ch="' + id + '"]') : null; } catch { sat = null; }
		const from = sat ? stageCenterOf(root, sat, 0.5) : (e ? stageRootPoint(root, e.clientX, e.clientY) : { x: 0, y: 0 });
		const to = stageCenterOf(root, vesselRef.current, 0.62);
		const idx = Math.max(0, STAGE_CHANNELS.findIndex((c) => c.id === id));
		canvasCall("comet", from.x, from.y, to.x, to.y, STAGE_FEED_COLORS[id] || pal.accent, () => sfx("chime", idx + 1));
		sfx("droplet");
	};
	const openReader = (tab) => {
		setDrawer({ type: "reader", tab: tab || "self" });
		setEmotionOpen(false);
		setWorkOpen(false);
	};
	const generate = async (kind) => {
		if (data.demo) {
			setReports((cur) => Object.assign({}, cur, { [kind]: kind === "report" ? STAGE_DEMO_REPORT : STAGE_DEMO_REVIEW }));
			flash(STAGE_DEMO_NOTICE, false, true);
			return;
		}
		setBusy(kind);
		const r = await act(kind);
		if (aliveRef.current) {
			setBusy("");
			if (r && r.ok && r.data) {
				const text = kind === "report" ? (r.data.markdown || "") : (r.data.text || "");
				setReports((cur) => Object.assign({}, cur, { [kind]: String(text) }));
			}
		}
	};
	const toggleZen = (next) => {
		setZen(typeof next === "boolean" ? next : !zen);
		setEmotionOpen(false);
		setWorkOpen(false);
	};
	const toggleDemo = (on) => {
		data.setDemo(!!on);
		setDrawer(null);
		flash(on ? "已进入演示（纯内存预览，写操作会被拦截）" : "已回到真实状态", false, !!on);
	};
	const handlePet = (combo) => {
		sfx("purr");
		const now = Date.now();
		if (now - petPostAt.current >= 700) {
			petPostAt.current = now;
			doInteract("pet", { combo: combo });
		} else {
			const at = stageCenterOf(rootRef.current, vesselRef.current, 0.3);
			canvasCall("burst", "hearts", at.x, at.y);
		}
	};
	const handlePoke = (count) => doInteract("poke", { combo: count });
	const handleFeedDrag = (phase, e) => {
		const tok = tokenRef.current;
		const x = Number(e && e.clientX) || 0;
		const y = Number(e && e.clientY) || 0;
		if (phase === "start") setFeeding(true);
		const pt = stageRootPoint(rootRef.current, x, y);
		if (tok && tok.style) {
			tok.style.transform = "translate(" + Math.round(pt.x - 14) + "px," + Math.round(pt.y - 14) + "px)";
			tok.style.opacity = phase === "end" ? "0" : "1";
		}
		const over = stageHitVessel(vesselRef.current, x, y);
		if (over !== hotRef.current) {
			hotRef.current = over;
			setFeedHot(over);
			setPreview(over ? "delicious" : "");
		}
		if (phase === "end") {
			setFeeding(false);
			setFeedHot(false);
			setPreview("");
			hotRef.current = false;
			if (over) doInteract("feed");
			else { canvasCall("ripple", pt.x, pt.y, 0.7); sfx("droplet"); }
		}
	};
	const pickEmotion = (emo) => {
		setPreview("");
		doInteract("emotion", { emotion: emo });
	};
	const switchFocus = (activity, min) => doInteract("focus", { activity: activity, min: min });
	const focusWhisper = () => {
		const el = whisperRef.current;
		if (el && typeof el.focus === "function") el.focus();
	};

	// ── 水面手势（只有落在 data-water 元素上才算水面）──
	const onWaterMove = (e) => {
		if (!stageIsWater(e && e.target)) { canvasCall("pointer", 0, 0, false); return; }
		const pt = stageRootPoint(rootRef.current, e.clientX, e.clientY);
		canvasCall("pointer", pt.x, pt.y, true);
	};
	const onWaterLeave = () => canvasCall("pointer", 0, 0, false);
	const onWaterDown = (e) => {
		if (!stageIsWater(e && e.target)) return;
		const pt = stageRootPoint(rootRef.current, e.clientX, e.clientY);
		canvasCall("splash", pt.x, pt.y);
		sfx("droplet");
		if (emotionOpen || workOpen) { setEmotionOpen(false); setWorkOpen(false); }
	};

	const layeredClose = (e) => {
		const stop = () => { if (e && typeof e.preventDefault === "function") e.preventDefault(); };
		if (cmdOpen) { stop(); setCmdOpen(false); return; }
		if (emotionOpen || workOpen) { stop(); setEmotionOpen(false); setWorkOpen(false); return; }
		if (drawer) { stop(); setDrawer(null); return; }
		if (zen) { stop(); setZen(false); }
	};
	latest.current = {
		cmdOpen: cmdOpen, doInteract: doInteract, layeredClose: layeredClose, toggleZen: toggleZen, focusWhisper: focusWhisper,
		toggleCmd: () => setCmdOpen((o) => !o), toggleEmotion: () => { setWorkOpen(false); setEmotionOpen((o) => !o); },
	};

	useEffect(() => {
		if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
		const onKey = (e) => {
			const L = latest.current;
			if (!L || !e || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
			const key = String(e.key || "");
			const mod = e.ctrlKey || e.metaKey;
			const stop = () => { if (typeof e.preventDefault === "function") e.preventDefault(); };
			if (mod && !e.altKey && (key === "k" || key === "K")) { stop(); L.toggleCmd(); return; }
			if (key === "Escape") { L.layeredClose(e); return; }
			if (L.cmdOpen || mod || e.altKey || stageIsEditableTarget(e.target)) return;
			if (key.length === 1 && key >= "1" && key <= "5") { stop(); L.doInteract(STAGE_PILLS[Number(key) - 1].kind); return; }
			if (key === "e" || key === "E") { stop(); L.toggleEmotion(); return; }
			if (key === "f" || key === "F") { stop(); L.toggleZen(); return; }
			if (key === "/") { stop(); L.focusWhisper(); }
		};
		window.addEventListener("keydown", onKey);
		return () => {
			if (typeof window !== "undefined" && typeof window.removeEventListener === "function") window.removeEventListener("keydown", onKey);
		};
	}, []);

	// ── 命令舱 ──
	const cmd = (id, group, title, run, extra) => Object.assign({ id: id, group: group, title: title, run: run }, extra || {});
	const commands = [
		cmd("pet", "互动", "摸摸头", () => doInteract("pet", { combo: 1 }), { shortcut: "1", keywords: ["pet", "摸头"] }),
		cmd("feed", "互动", "喂鱼干", () => doInteract("feed"), { shortcut: "2", keywords: ["feed", "喂食"] }),
		cmd("poke", "互动", "戳一戳", () => doInteract("poke", { combo: 1 }), { shortcut: "3", keywords: ["poke"] }),
		cmd("praise", "互动", "夸夸她", () => doInteract("praise", { combo: 1 }), { shortcut: "4", keywords: ["praise", "夸"] }),
		cmd("goodnight", "互动", "哄她睡觉", () => doInteract("goodnight"), { shortcut: "5", keywords: ["goodnight", "晚安"] }),
		cmd("wardrobe", "视图", emotionOpen ? "收起表情衣橱" : "打开 21 表情衣橱", () => { setWorkOpen(false); setEmotionOpen(!emotionOpen); }, { shortcut: "E", keywords: ["emotion", "表情"] }),
		cmd("zen", "视图", zen ? "退出禅模式" : "进入禅模式", () => toggleZen(), { shortcut: "F", keywords: ["zen", "禅", "沉浸"] }),
		cmd("demo", "视图", data.demo ? "退出演示" : "进入演示（只读）", () => toggleDemo(!data.demo), { badge: data.demo ? "演示中" : "只读", keywords: ["demo", "演示"] }),
		cmd("reader", "视图", "打开手账", () => openReader("self"), { keywords: ["diary", "手账", "日记"] }),
		cmd("galaxy", "跳转", "进入记忆星海", () => { if (!navigateToPanel("feiyu-memory")) flash("当前宿主不支持页面跳转", true); }, { keywords: ["memory", "记忆", "星海"] }),
		cmd("gate", "安全", model.stats.dryRun ? "切换为真发模式" : "切回演练模式", () => act("dryrun", { dryRun: !model.stats.dryRun }), { danger: !!model.stats.dryRun, badge: model.stats.dryRun ? "高危" : "安全", keywords: ["dryrun", "演练", "真发"] }),
		cmd("doctor", "安全", "打开诊断与快修", () => setDrawer({ type: "channel", id: "doctor" }), { badge: model.doctor.alerts > 0 ? model.doctor.alerts + " 项" : "正常", keywords: ["doctor", "诊断", "修复"] }),
		cmd("w-bili", "派活", "B站静默刷一轮", () => act("bili-watch"), { keywords: ["bili", "b站"] }),
		cmd("w-douyin", "派活", "抖音开始看 10m", () => act("douyin-watch", { duration: 10 }), { keywords: ["douyin", "抖音"] }),
		cmd("w-sing", "派活", "唱一首", () => act("sing"), { disabled: !model.stats.singEnabled, keywords: ["sing", "唱歌"] }),
		cmd("w-voice", "派活", "试听音色", () => act("voice-test"), { keywords: ["voice", "音色"] }),
	].concat(model.channels.map((ch) => cmd("ch-" + ch.id, "通道", "打开 " + ch.label + " 控制台", () => openChannel(ch.id, null), { keywords: [ch.id, ch.label], badge: ch.state === "ok" ? "在线" : ch.state === "warn" ? "注意" : ch.state === "off" ? "离线" : "待测" })));

	const channelDrawerOpen = !!(drawer && drawer.type === "channel");
	const readerOpen = !!(drawer && drawer.type === "reader");
	const caption = stageEmotionLabel(shownEmotion) + " · " + (model.focus.activity ? model.focus.label : "自由时间");

	return h("div", {
		className: "fy-stage fy-world" + (zen ? " is-zen" : "") + (data.demo ? " is-demo" : ""),
		ref: rootRef,
		"data-demo": data.demo ? "true" : "false", "data-zen": zen ? "true" : "false", "data-wtab": wtab, "data-link": data.link, "data-emotion": shownEmotion,
		style: { "--world-accent": pal.accent, "--world-glow": pal.glow, "--world-soft": pal.soft, "--world-hue": String(pal.h) },
	},
		h(SanctuaryCanvas, { emotion: shownEmotion, apiRef: canvasApi }),
		data.loading ? h("div", { className: "fy-world-loading", "aria-hidden": "true" }) : null,
		h(TopRibbon, {
			model: model, link: data.link, demo: data.demo, nowMs: nowMs, audioOn: audioOn, audioSupported: synth().supported(), zen: zen,
			error: data.error, onDryRun: (v) => act("dryrun", { dryRun: v }),
			onOpenDoctor: () => setDrawer({ type: "channel", id: "doctor" }), onAudio: toggleAudio, onZen: toggleZen, onDemo: toggleDemo, onCommand: () => setCmdOpen(true),
		}),
		notice
			? h("div", { className: "fy-stage-notice fy-notice" + (notice.err ? " err" : "") + (notice.demo ? " is-demo" : ""), role: notice.err ? "alert" : "status", "aria-live": "polite" },
				h("span", null, notice.msg),
				h("button", { type: "button", className: "fy-btn fy-icon-btn", "aria-label": "关闭提示", onClick: () => setNotice(null) }, "×"))
			: null,
		data.error && !data.demo && !data.loading
			? h("div", { className: "fy-world-error fy-notice err", role: "alert" },
				h("span", null, "无法读取栖境：" + short(data.error, 80)),
				h("button", { type: "button", className: "fy-btn", onClick: () => data.reload() }, "重试"))
			: null,
		h("div", { className: "fy-world-scroll", "data-water": "1", onPointerMove: onWaterMove, onPointerLeave: onWaterLeave, onPointerDown: onWaterDown },
			h("div", { className: "fy-wtabs", role: "tablist", "aria-label": "侧翼切换" },
				[["a", "作息"], ["b", "动态"]].map((t) => h("button", {
					key: t[0], type: "button", role: "tab", className: "fy-wtab" + (wtab === t[0] ? " on" : ""), "aria-selected": wtab === t[0] ? "true" : "false", "data-wtab": t[0], onClick: () => setWtab(t[0]),
				}, t[1]))),
			h("div", { className: "fy-world-grid", "data-water": "1" },
				h(StageWingLeft, { model: model, nowMs: nowMs, onSwitchFocus: switchFocus, onOpenReader: openReader }),
				h("main", { className: "fy-world-center", "data-water": "1" },
					h(SpeechBubble, { speech: speech }),
					h(CrystalVessel, {
						vesselRef: vesselRef, emotion: data.activeEmotion, previewEmotion: preview, available: model.emotions, phaseKey: model.clock.phaseKey,
						feeding: feeding, feedHot: feedHot, zoom: zoom, onZoom: setZoom, onPet: handlePet, onPoke: handlePoke,
					}),
					h("div", { className: "fy-world-caption" }, caption),
					h(ChannelArc, { channels: model.channels, activeId: channelDrawerOpen ? drawer.id : "", onOpen: openChannel })),
				h(StageWingRight, { model: model, nowMs: nowMs, onNavFail: () => flash("当前宿主不支持页面跳转", true) }))),
		h("div", { className: "fy-dock-wrap" },
			h(EmotionWardrobePopover, { open: emotionOpen, current: data.activeEmotion, preview: preview, available: model.emotions, onPreview: setPreview, onPick: pickEmotion }),
			h(WorkPopover, { open: workOpen, busy: busy, singEnabled: model.stats.singEnabled, freedomOn: freedomOn, onAction: (kind, opts) => act(kind, opts), onFreedom: async (v) => {
				const r = await act("freedom", { on: v });
				if (r && r.ok) setFreedomOn(v);
			} }),
			h(CompanionDock, {
				busy: busy, emotionOpen: emotionOpen, workOpen: workOpen, readerOpen: readerOpen, whisperRef: whisperRef,
				onInteract: (kind) => doInteract(kind, kind === "pet" || kind === "poke" || kind === "praise" ? { combo: 1 } : undefined),
				onFeedDrag: handleFeedDrag, onWhisper: (text) => doInteract("whisper", { text: text }),
				onToggleEmotion: () => { setWorkOpen(false); setEmotionOpen(!emotionOpen); }, onToggleWork: () => { setEmotionOpen(false); setWorkOpen(!workOpen); },
				onOpenReader: () => openReader("self"),
			})),
		h("div", { className: "fy-feed-token", ref: tokenRef, "aria-hidden": "true" }, h(StageIcon, { name: "cracker" })),
		h(ChannelConsoleDrawer, {
			key: channelDrawerOpen ? drawer.id : "none", open: channelDrawerOpen, channelId: channelDrawerOpen ? drawer.id : "", model: model, onClose: () => setDrawer(null),
			onAction: (kind, opts) => act(kind, opts), loadQqQr: data.loadQqQr,
		}),
		h(SanctuaryReaderDrawer, {
			open: readerOpen, tab: readerOpen ? drawer.tab : "self", model: model, reports: reports, onClose: () => setDrawer(null),
			onTab: (tab) => setDrawer({ type: "reader", tab: tab }), onGenerate: generate,
		}),
		h(CommandPalette, { open: cmdOpen, onClose: () => setCmdOpen(false), title: "大肥鱼 · 世界", placeholder: "搜索互动、通道、视图或派活…", commands: commands }));
}

function StageSection() {
	useStyles();
	return h(LivingStagePage);
}

const WorldSection = StageSection;

__test.LivingStagePage = LivingStagePage;
__test.StageSection = StageSection;
__test.WorldSection = WorldSection;
