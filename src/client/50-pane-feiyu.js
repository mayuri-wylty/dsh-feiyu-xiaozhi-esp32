// ===== FeiyuSection =====
// ── 主面板 ────────────────────────────────────────────────────────────
// 配置 → 草稿（纯函数，模块级：面板初始化与测试共用同一份映射）
const toDraft = (c) => {
	const n = (c.night && c.night.windows && c.night.windows[0]) || {};
	return {
		ownerQQ: (c.owner && c.owner.qq) || "",
		ownerMid: (c.owner && c.owner.mid) || "",
		ownerName: (c.owner && c.owner.name) || "",
		ownerWechat: (c.owner && c.owner.wechat) || "",
		douyinOwner: (c.douyin && c.douyin.owner && c.douyin.owner.name) || "",
		nightStart: n.start || "20:00",
		nightEnd: n.end || "24:00",
		nightWakes: (n.wakes != null) ? n.wakes : 1,
		shareDaily: (c.quota && c.quota.shareDaily != null) ? c.quota.shareDaily : 3,
		shareOn: !!(c.share && c.share.enabled),
		shareMinScore: (c.share && c.share.minScore != null) ? c.share.minScore : 13,
		douyinCount: (c.douyin && c.douyin.maxPerRun != null) ? c.douyin.maxPerRun : 2,
		douyinShareDaily: (c.douyin && c.douyin.shareDaily != null) ? c.douyin.shareDaily : 5,
		douyinAt: !!(c.douyin && c.douyin.atMention),
		douyinShare: !!(c.douyin && c.douyin.shareToOwner),
		douyinAutoComment: !!(c.douyin && c.douyin.autoComment),
		douyinDm: !!(c.douyin && c.douyin.dm && c.douyin.dm.enabled),
		douyinSilent: !!(c.douyin && c.douyin.watch && c.douyin.watch.silent),
		douyinFreeRoam: !!(c.douyin && c.douyin.freeRoam && c.douyin.freeRoam.enabled),
		douyinUnlimited: (c.douyin && c.douyin.freeRoam && c.douyin.freeRoam.unlimited) !== false,
		douyinMaxVideos: (c.douyin && c.douyin.freeRoam && c.douyin.freeRoam.maxVideos) || 0,
		douyinMaxMinutes: (c.douyin && c.douyin.freeRoam && c.douyin.freeRoam.maxMinutes) || 0,
		biliFreeRoam: !!(c.bilibili && c.bilibili.freeRoam && c.bilibili.freeRoam.enabled),
		biliUnlimited: (c.bilibili && c.bilibili.freeRoam && c.bilibili.freeRoam.unlimited) !== false,
		biliMaxVideos: (c.bilibili && c.bilibili.freeRoam && c.bilibili.freeRoam.maxVideos) || 0,
		biliMaxMinutes: (c.bilibili && c.bilibili.freeRoam && c.bilibili.freeRoam.maxMinutes) || 0,
		dykDanmaku: !!(c.bilibili && c.bilibili.danmaku && c.bilibili.danmaku.enabled),
		dykDanmakuMax: (c.bilibili && c.bilibili.danmaku && c.bilibili.danmaku.dailyMax != null) ? c.bilibili.danmaku.dailyMax : 5,
		dykDyn: !!(c.bilibili && c.bilibili.dynamic && c.bilibili.dynamic.enabled),
		dykDynMax: (c.bilibili && c.bilibili.dynamic && c.bilibili.dynamic.dailyMax != null) ? c.bilibili.dynamic.dailyMax : 2,
		dykLike: !!(c.bilibili && c.bilibili.react && c.bilibili.react.like),
		dykCoin: !!(c.bilibili && c.bilibili.react && c.bilibili.react.coin),
		dykCoinMax: (c.bilibili && c.bilibili.react && c.bilibili.react.coinDaily != null) ? c.bilibili.react.coinDaily : 1,
		dykImg: !!(c.bilibili && c.bilibili.imageComment && c.bilibili.imageComment.enabled),
		dykImgMax: (c.bilibili && c.bilibili.imageComment && c.bilibili.imageComment.dailyMax != null) ? c.bilibili.imageComment.dailyMax : 2,
		dykReplies: !!(c.bilibili && c.bilibili.replies && c.bilibili.replies.enabled),
		dykRepliesMax: (c.bilibili && c.bilibili.replies && c.bilibili.replies.dailyMax != null) ? c.bilibili.replies.dailyMax : 10,
		dykFish: !!(c.bilibili && c.bilibili.fishCircle && c.bilibili.fishCircle.enabled),
		dykFollow: !!(c.bilibili && c.bilibili.follow && c.bilibili.follow.enabled),
		voiceChance: (c.qq && c.qq.voice_chance != null) ? c.qq.voice_chance : 0.15,   // 跟 config.mjs 默认值一致（以前显示 0）
		stickerChance: (c.qq && c.qq.stickerChance != null) ? c.qq.stickerChance : 0.5,
		qqProactive: !!(c.qq && c.qq.proactive && c.qq.proactive.enabled),
		qqProactiveMax: (c.qq && c.qq.proactive && c.qq.proactive.dailyMax != null) ? c.qq.proactive.dailyMax : 3,
		qqProactiveGap: (c.qq && c.qq.proactive && c.qq.proactive.minGapMin != null) ? c.qq.proactive.minGapMin : 150,
		aiSticker: (c.imageGen && c.imageGen.enabled) !== false,
		webRoam: !!(c.web && c.web.roam && c.web.roam.enabled),
		webRestMin: (c.web && c.web.roam && c.web.roam.restMin != null) ? c.web.roam.restMin : 2,
		webSelfUp: !!(c.web && c.web.selfUpgrade && c.web.selfUpgrade.enabled),
		singOn: !!(c.qq && c.qq.sing === true),
		evoOn: !!(c.personality && c.personality.evolve && c.personality.evolve.enabled),
		evoDays: (c.personality && c.personality.evolve && c.personality.evolve.days != null) ? c.personality.evolve.days : 2,
		freedomOn: !!(c.freedom && c.freedom.enabled),
		voicePath: (c.voice && c.voice.ref_audio_path) || "",
		// 大脑：后端 /config 对 llm 段脱敏（删 api_key、加 hasKey），明文永不回显
		llmBaseUrl: (c.llm && c.llm.base_url) || "",
		llmModel: (c.llm && c.llm.model) || "",
		llmKey: "",
		wxRhythm: (c.wechat && c.wechat.rhythm) || "fast",
		wxMerge: (c.wechat && c.wechat.merge_window_sec != null) ? c.wechat.merge_window_sec : 3,
		wxContext: (c.wechat && c.wechat.context_n != null) ? c.wechat.context_n : 12,
		wxSkip: !(c.wechat && c.wechat.smart_skip === false),
	};
};

// 工作台分类坞元数据（顺序固定：全部 / 通道 / 核心 / 自由与作息）
const WB_CATS = [
	{ id: "all", label: "全部" },
	{ id: "channels", label: "通道", count: 5 },
	{ id: "core", label: "核心", count: 4 },
	{ id: "freedom", label: "自由与作息", count: 3 },
];
const WB_CH_STATE_LABEL = { ok: "正常", warn: "注意", off: "异常", unknown: "未检测" };

// props.close：DSH 设置弹窗的关闭回调（跳去会话页侧栏的「大肥鱼 · 世界 / 记忆」前要先收起设置弹窗）。
function FeiyuSection(props) {
	useStyles();

	const [cfg, setCfg] = useState(null);
	const [draft, setDraft] = useState(null);
	const [voices, setVoices] = useState([]);
	const [cfgPath, setCfgPath] = useState("");
	const [persona, setPersona] = useState("");
	const [status, setStatus] = useState(null);
	const [svc, setSvc] = useState(null);
	const [selftest, setSelftest] = useState(null);
	const [doctorKey, setDoctorKey] = useState(0);   // 递增时待处理面板重读 /api/doctor
	const [softErr, setSoftErr] = useState({});   // /status、/services 读失败的原因（状态条上的红点 + title），不再弹带「点刷新」的 toast
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState("");
	const [platBusy, setPlatBusy] = useState({});   // 平台开关请求中：key → true（该开关禁用，防连点）
	const [error, setError] = useState("");
	// 配置文件损坏（后端 GET /config 回 200 {ok:false, code:'E_CONFIG_CORRUPT'}）：
	// 存下来渲染「从备份恢复」入口，而不是落进 catch 显示一句「载入失败」。
	const [corrupt, setCorrupt] = useState(null);
	const [notice, setNotice] = useState(null);
	const [wbCat, setWbCat] = useState("all");
	const [cmdOpen, setCmdOpen] = useState(false);
	const [wizardOpenSeq, setWizardOpenSeq] = useState(0);
	const timer = useRef(0);
	const locateTimer = useRef(0);
	const locateRaf = useRef(0);
	const locateEl = useRef(null);
	const cfgRef = useRef(null);   // 最近一次成功落盘的配置（保存失败时草稿回滚到它）
	const cx = useConnections();

	const flash = useCallback((msg, isErr) => {
		setNotice({ msg: msg, err: !!isErr });
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setNotice(null), 2600);
	}, []);

	// proactive 保存：宿主侧 /api/config 是**深合并**（lib/index.js deepMerge），
	// 只发自己那一个字段就够了。以前这里维护"完整 proactive 镜像"全量发，
	// 结果面板开着旧值时会把别处刚改的值冲回去（10-25 20:37 实测：minGapMin 25 被改回 10）。

	// 软数据读取：失败重试一次，还失败就亮出来。key 非空 = 记进状态条的错误点；否则 toast（不再提及不存在的按钮）
	const soft = (path, set, label, key) => {
		const once = (left) => api(path).then((r) => {
			set(r);
			if (key) setSoftErr((prev) => { if (!prev[key]) return prev; const n = Object.assign({}, prev); delete n[key]; return n; });
		}).catch((e) => {
			if (left > 0) { setTimeout(() => once(left - 1), 1500); return; }
			const text = label + "读取失败：" + ((e && e.message) || e);
			if (key) setSoftErr((prev) => Object.assign({}, prev, { [key]: text }));
			else flash(text, true);
		});
		once(1);
	};
	// 状态条「刷新」：重读 /status、/services、/connections（不动配置草稿）
	const loadLive = () => {
		soft("/status", setStatus, "运行状态", "status");
		soft("/services", (r) => setSvc(r.services || null), "服务", "services");
		cx.load();
	};
	// 首屏刷新：状态点 + 待处理清单一起重读（待处理面板自己也有「↻」）
	const refreshAll = () => {
		loadLive();
		setDoctorKey((k) => k + 1);
	};

	const load = useCallback(async () => {
		setLoading(true);
		setError("");
		try {
			// allowNotOk：坏配置时后端回 200 {ok:false, code:'E_CONFIG_CORRUPT', bakAvailable}。
			// 不放行的话 api() 会直接 throw，面板就只剩一句「载入失败」，渲染不出修复入口（T04）。
			const j = await api("/config", undefined, { allowNotOk: true });
			if (j && j.ok === false) {
				setCorrupt({
					code: j.code || "E_CONFIG_CORRUPT",
					error: j.error || "配置文件损坏",
					configPath: j.configPath || "",
					bakAvailable: !!j.bakAvailable,
				});
				setLoading(false);
				return;
			}
			setCorrupt(null);
			const c = j.config || {};
			cfgRef.current = c;
			setCfg(c);
			setDraft(toDraft(c));
			setVoices(j.voices || []);
			setCfgPath(j.configPath || "");
		} catch (e) {
			setError(String((e && e.message) || e));
			setLoading(false);
			return;
		}
		setLoading(false);
		// 角色设定/状态/服务是"软数据"：读失败不该挡住面板，但也不能静默 ——
		// 以前是 .catch(() => {})，宿主刚重启时这一下读失败，面板就永远显示"还没读到"，
		// 主人只能猜她到底在干嘛（10-25 实锤）。现在失败重试一次，还失败就亮出来。
		soft("/persona", (r) => setPersona(r.text || ""), "角色设定");
		loadLive();
	}, []);

	useEffect(() => { load(); }, [load]);

	// 全局 Ctrl+K / ⌘K 快捷键与卸载清理（宿主最小桩下安全守卫 window.addEventListener）
	useEffect(() => {
		const onKeyDown = (e) => {
			if (!e || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
			if (!cfgRef.current) return;
			if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || "").toLowerCase() === "k") {
				if (typeof e.preventDefault === "function") e.preventDefault();
				setCmdOpen((v) => !v);
			}
		};
		if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
			window.addEventListener("keydown", onKeyDown);
		}
		return () => {
			if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
				window.removeEventListener("keydown", onKeyDown);
			}
			clearTimeout(locateTimer.current);
			locateTimer.current = 0;
			if (locateRaf.current && typeof cancelAnimationFrame === "function") {
				try { cancelAnimationFrame(locateRaf.current); } catch {}
				locateRaf.current = 0;
			}
			if (locateEl.current && locateEl.current.classList && typeof locateEl.current.classList.remove === "function") {
				locateEl.current.classList.remove("fy-card-locate");
			}
			locateEl.current = null;
		};
	}, []);

	const closeCmd = useCallback(() => setCmdOpen(false), []);

	// 命令舱卡片定位：始终先切回「全部」视图（防止目标卡被分类过滤隐藏），再平滑滚入并脉冲高亮 1.4s
	const jumpToCard = useCallback((id) => {
		setWbCat("all");
		const focusEl = () => {
			if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
			const el = document.getElementById(id);
			if (!el) return;
			if (typeof el.scrollIntoView === "function") {
				try { el.scrollIntoView({ behavior: "smooth", block: "center" }); }
				catch { try { el.scrollIntoView(); } catch {} }
			}
			if (locateEl.current && locateEl.current !== el && locateEl.current.classList && typeof locateEl.current.classList.remove === "function") {
				locateEl.current.classList.remove("fy-card-locate");
			}
			clearTimeout(locateTimer.current);
			if (el.classList && typeof el.classList.add === "function") {
				if (typeof el.classList.remove === "function") el.classList.remove("fy-card-locate");
				if (typeof el.offsetWidth === "number") void el.offsetWidth;
				el.classList.add("fy-card-locate");
				locateEl.current = el;
				locateTimer.current = setTimeout(() => {
					if (el.classList && typeof el.classList.remove === "function") el.classList.remove("fy-card-locate");
					if (locateEl.current === el) locateEl.current = null;
					locateTimer.current = 0;
				}, 1400);
			}
		};
		if (locateRaf.current && typeof cancelAnimationFrame === "function") {
			try { cancelAnimationFrame(locateRaf.current); } catch {}
			locateRaf.current = 0;
		}
		if (typeof requestAnimationFrame === "function") {
			locateRaf.current = requestAnimationFrame(() => {
				locateRaf.current = 0;
				focusEl();
			});
		} else {
			focusEl();
		}
	}, []);

	// 一键修复：从 .bak 恢复 → 重新载入。失败（没有备份 / 备份也坏）如实显示，不假装成功。
	const repairConfig = useCallback(async () => {
		setBusy("repair");
		try {
			await api("/config/repair", { method: "POST" });
			flash("已从备份恢复配置");
			setCorrupt(null);
			await load();
		} catch (e) {
			flash("恢复失败：" + ((e && e.message) || e), true);
		} finally { setBusy(""); }
	}, [flash, load]);

	// 向导保存的配置字段（主人 QQ / esp32.publicHost）并进父状态：
	// 只合并向导写过的键，不整页 load()，避免冲掉主人正在其它卡片里编辑的草稿。
	const wizardSaved = (patch) => {
		if (!patch || typeof patch !== "object") return;
		setCfg((prev) => {
			const next = section(prev || {}, patch);
			cfgRef.current = next;
			return next;
		});
		setDraft((prev) => {
			const next = Object.assign({}, prev || {});
			if (patch.owner && patch.owner.qq !== undefined) next.ownerQQ = String(patch.owner.qq || "");
			return next;
		});
	};
	// 向导里的修复成功后：刷新状态点/服务；配置类修复（config.*）要重读配置。
	const wizardFixed = (id) => {
		loadLive();
		if (String(id || "").indexOf("config.") === 0) load();
	};

	const save = useCallback(async (patch, msg) => {
		try {
			await api("/config", { method: "POST", body: JSON.stringify(patch) });
			setCfg((prev) => {
				const next = Object.assign({}, prev || {});
				for (const k of Object.keys(patch)) next[k] = section(prev && prev[k], patch[k]);
				cfgRef.current = next;
				return next;
			});
			flash(msg || "已保存");
			return true;
		} catch (e) {
			// 保存失败要把草稿退回盘上的值：草稿留着没落盘的错值，主人会以为已经生效了。
			// 只回滚这份 patch 真正影响的字段（把 patch 合进 cfg 后 toDraft 变了的那些），
			// 不碰别的字段 —— 否则会把主人正在输入的内容一起抹掉。
			try {
				const before = toDraft(cfgRef.current || {});
				const after = toDraft(section(cfgRef.current || {}, patch));
				const keys = Object.keys(before).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
				if (keys.length) {
					setDraft((prev) => {
						const next = Object.assign({}, prev || {});
						for (const k of keys) next[k] = before[k];
						return next;
					});
				}
			} catch {}
			flash("保存失败：" + ((e && e.message) || e), true);
			return false;
		}
	}, [flash]);

	// 主动搭话专用保存：把单字段补丁并进完整 proactive 镜像再全量发（防字段被浅合并冲掉）
	const saveProactive = useCallback(async (patch, msg) => save({ qq: { proactive: patch } }, msg), [save]);

	// LLM Key 单独保存：明文只上行一次，成功后镜像里只留 hasKey，绝不进 DOM/状态
	const saveLlmKey = useCallback(async () => {
		const key = String(draft.llmKey || "").trim();
		if (!key) { flash("Key 留空表示保持不变", true); return; }
		setBusy("llmkey");
		try {
			await api("/config", { method: "POST", body: JSON.stringify({ llm: { api_key: key } }) });
			setCfg((prev) => {
				const next = Object.assign({}, prev || {});
				next.llm = Object.assign({}, (prev && prev.llm) || {}, { hasKey: true });
				cfgRef.current = next;
				return next;
			});
			setDraft((prev) => Object.assign({}, prev, { llmKey: "" }));
			flash("LLM Key 已保存（下次对话生效）");
		} catch (e) {
			flash("保存失败：" + ((e && e.message) || e), true);
		} finally { setBusy(""); }
	}, [draft, flash]);

	// 运行时动作（静默刷 / 自主观看 / 日报 / 复盘 / 唱歌）已迁到「大肥鱼 · 世界」，设置页只保留配置。

	const toggleFreeRoam = useCallback(async (platform, on) => {
		setBusy("freeroam:" + platform);
		try {
			const r = await api("/services", { method: "POST", body: JSON.stringify({ target: "free-roam", platform: platform, action: on ? "start" : "stop" }) });
			setSvc(r.services || null);
			if (r.ok) flash(on ? (platform === "douyin" ? "抖音自由刷已启动（大肥鱼自己去逛了）" : "B站自由刷已启动（大肥鱼自己去逛了）") : "自由刷已停止");
			else flash((r.errors || []).join("；") || "操作失败", true);
		} catch (e) {
			flash("自由刷操作失败：" + ((e && e.message) || e), true);
		} finally { setBusy(""); }
	}, [flash]);

	const restartService = useCallback(async (target, action) => {
		setBusy("svc:" + target);
		try {
			const r = await api("/services", { method: "POST", body: JSON.stringify({ target: target, action: action }) });
			setSvc(r.services || null);
			if (r.ok) flash(target === "wechat" ? "微信服务已就绪" : "QQ 服务已就绪");
			else flash((r.errors || []).join("；") || "服务启动失败", true);
		} catch (e) {
			flash("服务操作失败：" + ((e && e.message) || e), true);
		} finally { setBusy(""); }
	}, [flash]);

	// 平台开关：只发一次 POST /platforms，用响应里的 platforms / services 覆盖本地状态。
	// 开关即持久（写盘由后端负责）；请求期间锁住该开关防连点，请求失败回滚到点击前的显示值。
	// 返回 {ok, errors?, error?}：向导第 4 步要据此判断启用是否成功（普通开关忽略返回值）。
	const togglePlatform = useCallback(async (key, on) => {
		const label = (PLATFORMS.find((p) => p[0] === key) || [key, key])[1];
		const prevOn = !(cfg && cfg.platforms && cfg.platforms[key] === false);
		setPlatBusy((m) => Object.assign({}, m, { [key]: true }));
		setCfg((prev) => {
			const next = Object.assign({}, prev || {}, {
				platforms: Object.assign({}, (prev && prev.platforms) || {}, { [key]: on }),
			});
			cfgRef.current = next;
			return next;
		});
		try {
			const r = await api("/platforms", { method: "POST", body: JSON.stringify({ key: key, on: on }) });
			if (r && r.platforms && typeof r.platforms === "object") {
				setCfg((prev) => {
					const next = Object.assign({}, prev || {}, {
						platforms: Object.assign({}, (prev && prev.platforms) || {}, r.platforms),
					});
					cfgRef.current = next;
					return next;
				});
			}
			if (r && r.services && typeof r.services === "object") setSvc(r.services);
			// ok:true 但拉起失败时原因在 errors（开关本身仍算成功，看门狗会退避重试）
			const errs = r && Array.isArray(r.errors) ? r.errors.filter(Boolean) : [];
			flash((on ? "已开启：" : "已关闭：") + label + (errs.length ? "（" + errs.join("；") + "）" : ""), errs.length > 0);
			return { ok: true, errors: errs };
		} catch (e) {
			setCfg((prev) => {
				const next = Object.assign({}, prev || {}, {
					platforms: Object.assign({}, (prev && prev.platforms) || {}, { [key]: prevOn }),
				});
				cfgRef.current = next;
				return next;
			});
			flash((on ? "开启失败：" : "关闭失败：") + label + "：" + ((e && e.message) || e), true);
			return { ok: false, error: String((e && e.message) || e) };
		} finally {
			setPlatBusy((m) => { const n = Object.assign({}, m); delete n[key]; return n; });
		}
	}, [cfg, flash]);

	// 作息落盘。无参 = 读草稿（输入框失焦）；带 {start,end,wakes}（可只给其中几项）= 用覆盖值 ——
	// 时间轴拖拽松手 / 预设 / 步进器刚 setDraft，闭包里的 draft 还是上一帧，必须以覆盖值为准。
	// 时间格式不合法就不落盘（后端 night-plan 解析不了会直接抛错），并如实提示。
	const commitNight = useCallback(async (over) => {
		const o = over && typeof over === "object" && ("start" in over || "end" in over || "wakes" in over) ? over : {};
		const rawStart = (o.start != null ? String(o.start) : String(draft.nightStart || "")).trim() || "20:00";
		const rawEnd = (o.end != null ? String(o.end) : String(draft.nightEnd || "")).trim() || "24:00";
		const rawWakes = o.wakes != null ? o.wakes : draft.nightWakes;
		const sMin = parseClockMin(rawStart);
		const eMin = parseClockMin(rawEnd);
		if (!Number.isFinite(sMin) || !Number.isFinite(eMin)) {
			flash("作息时间格式应为 HH:MM，例如 20:00（24:00 表示午夜）", true);
			return false;
		}
		const start = formatClockMin(sMin);
		const end = formatClockMin(eMin);
		const wakes = clampWakes(rawWakes);   // 后端 night-plan 上限是 12，以前夹到 5
		// 只改第一个窗口：以前整组替换成单元素，多窗口配置一编辑就丢
		const wins = ((cfg && cfg.night && Array.isArray(cfg.night.windows)) ? cfg.night.windows : []).slice();
		const first = Object.assign({}, wins[0] || {}, { start: start, end: end, wakes: wakes });
		wins[0] = first;
		const ok = await save({ night: { windows: wins } },
			"作息已保存：" + start + " → " + end + "，醒 " + wakes + " 次");
		// 落盘后把输入框里的写法归一成落盘值（"8:30" → "08:30"、超界次数 → 12）；用户已经改去别的内容就不动它
		if (ok) {
			setDraft((prev) => {
				const next = Object.assign({}, prev);
				if (String(prev.nightStart || "").trim() === rawStart) next.nightStart = start;
				if (String(prev.nightEnd || "").trim() === rawEnd) next.nightEnd = end;
				if (String(prev.nightWakes).trim() === String(rawWakes).trim()) next.nightWakes = wakes;
				return next;
			});
		}
		return ok;
	}, [cfg, draft, save, flash]);

	const startNapcat = useCallback(async () => {
		setBusy("svc:napcat");
		try {
			const r = await api("/services", { method: "POST", body: JSON.stringify({ target: "napcat", action: "install" }) });
			flash(r.ok ? (r.note || "已请求启动 QQ 网关，请在 UAC 窗口点「是」") : (r.errors || []).join("；") || "启动失败", !r.ok);
			if (r.ok) setTimeout(load, 8000);
		} catch (e) {
			flash("启动 QQ 网关失败：" + ((e && e.message) || e), true);
		} finally { setBusy(""); }
	}, [flash]);

	const runSelftest = useCallback(async () => {
		setBusy("selftest");
		setSelftest(null);
		try {
			const r = await api("/selftest", { method: "POST" }, { allowNotOk: true });   // 有红项时 ok=false 但 items 才是内容，不能当请求失败丢掉
			setSelftest(r);
			flash(r.ok ? "体检通过 ✓" : "体检有红项，看下面明细", !r.ok);
		} catch (e) {
			flash("体检失败：" + ((e && e.message) || e), true);
		} finally { setBusy(""); }
	}, [flash]);

	const testVoice = useCallback(async () => {
		setBusy("voice");
		try {
			await api("/voice-test", { method: "POST", body: JSON.stringify({ ref_audio_path: draft.voicePath || "" }) });
			flash("合成完成，已发到你 QQ（看手机）");
		} catch (e) {
			flash("试听失败：" + ((e && e.message) || e), true);
		} finally { setBusy(""); }
	}, [draft, flash]);

	// 返回是否落盘成功：角色设定卡据此决定要不要把「未保存」基线前移。
	const savePersona = useCallback(async () => {
		setBusy("persona");
		try {
			await api("/persona", { method: "POST", body: JSON.stringify({ text: persona }) });
			flash("角色设定已保存，她下次醒来就照这个活");
			return true;
		} catch (e) {
			flash("保存失败：" + ((e && e.message) || e), true);
			return false;
		} finally { setBusy(""); }
	}, [persona, flash]);

	if (loading && !cfg) {
		return h("div", { className: "fy-panel" }, h("div", { className: "fy-notice" }, "读取大肥鱼配置…"));
	}

	// 坏配置：不是「载入失败」（请求是成功的），而是盘上的配置坏了。
	// 有 .bak 就给一键恢复；没有就如实说清楚要手动修哪个文件 —— 绝不显示一份空配置让人误以为全丢了。
	if (corrupt && !cfg) {
		// 坏 JSON 与「读盘失败」（权限等）分开说：修复方式不一样，混成一句会让主人白点恢复。
		const isBroken = corrupt.code === "E_CONFIG_CORRUPT";
		return h("div", { className: "fy-panel", "data-corrupt": corrupt.code },
			h("div", { className: "fy-notice err" }, (isBroken ? "配置文件损坏：" : "配置读不出来：") + corrupt.error),
			h("div", { className: "fy-notice" },
				"文件：" + (corrupt.configPath || "~/.dsh/feiyu.config.json") +
				(corrupt.bakAvailable ? "。有上一份合法备份可以恢复。" : "。没有可用的备份，需要手动修好这个文件。")),
			h("div", { className: "fy-row" },
				h("button", {
					className: "fy-btn primary",
					disabled: !!busy || !corrupt.bakAvailable,
					onClick: repairConfig,
				}, busy === "repair" ? "恢复中…" : "从备份恢复"),
				h("button", { className: "fy-btn", onClick: load }, "重新读取")));
	}

	if (error && !cfg) {
		return h("div", { className: "fy-panel" },
			h("div", { className: "fy-notice err" }, "载入失败：" + error),
			h("div", { className: "fy-notice" },
				"确认插件已在 DSH 里加载（宿主半边 dsh-feiyu 活着），然后点这里重试。"),
			h("div", { className: "fy-row" }, h("button", { className: "fy-btn primary", onClick: load }, "重试")));
	}

	const platforms = (cfg && cfg.platforms) || {};
	// 平台开关：放进各通道卡头；开关即持久，点一下只发一次 POST /platforms（请求中该开关禁用）
	const platToggle = (key) => {
		const p = PLATFORMS.find((x) => x[0] === key) || [key, key];
		return h(Toggle, {
			on: platforms[key] !== false,
			label: p[1],
			disabled: !!platBusy[key],
			onChange: (v) => togglePlatform(key, v),
		});
	};
	const chState = (id) => connRow(cx, id).state;
	const chAction = (id) => h(ChannelAction, { id: id, cx: cx, busy: busy, status: status, startNapcat: startNapcat, restartService: restartService });
	const chTop = (id) => h(ConnTop, { id: id, cx: cx, svc: svc });

	const connRows = deriveConnections(cx.raw || {}, platforms);
	const channelAlerts = connRows.filter((r) => r.state === "off" || r.state === "warn").length;
	const chBadge = (id) => {
		const row = connRows.find((x) => x.id === id);
		return row ? (WB_CH_STATE_LABEL[row.state] || "未检测") : "未检测";
	};
	const curDry = status ? !!status.dryRun : null;
	const nextDry = curDry === true ? false : true;

	// 跳去会话页侧栏的另一页（世界 / 记忆）：成功后收起设置弹窗；宿主 layout 不可用时只给一句温和提示，不报错。
	const goPanel = (panelId, label) => {
		if (navigateToPanel(panelId)) {
			if (props && typeof props.close === "function") props.close();
			return true;
		}
		flash("暂时跳不过去：请从会话页左侧栏打开「" + label + "」");
		return false;
	};
	const goWorld = () => goPanel("feiyu-world", "大肥鱼 · 世界");
	const goMemory = () => goPanel("feiyu-memory", "大肥鱼 · 记忆");

	// 分类坞滑动光学胶囊：零 Hook 的 ref 回调 —— 选中的胶囊挂载 / 重渲染时把自己的几何写到 .fy-wb-pills 的 CSS 变量上，
	// 并给容器加 .has-slider（此后选中态由 .fy-wb-slider 承担）。没有 DOM 度量（SSR / 测试桩）时什么都不做，退化为胶囊自带的实底选中态。
	const syncPill = (el) => {
		if (!el || !el.parentNode || typeof el.offsetWidth !== "number" || el.offsetWidth <= 0) return;
		const box = el.parentNode;
		if (box.style && typeof box.style.setProperty === "function") {
			box.style.setProperty("--pill-x", el.offsetLeft + "px");
			box.style.setProperty("--pill-y", el.offsetTop + "px");
			box.style.setProperty("--pill-w", el.offsetWidth + "px");
			box.style.setProperty("--pill-h", el.offsetHeight + "px");
		}
		if (box.classList && typeof box.classList.add === "function") box.classList.add("has-slider");
	};

	const workbenchCommands = [
		// 通道卡片跳转
		{ id: "jump-bili", title: "前往 B站 通道", group: "通道", keywords: ["b站", "bilibili", "bili", "弹幕", "动态", "cookie", "自由刷"], badge: chBadge("bilibili"), run: () => jumpToCard("fy-ch-bili") },
		{ id: "jump-douyin", title: "前往 抖音 通道", group: "通道", keywords: ["抖音", "douyin", "dy", "扫码", "私信", "观看", "自由刷"], badge: chBadge("douyin"), run: () => jumpToCard("fy-ch-douyin") },
		{ id: "jump-qq", title: "前往 QQ 通道", group: "通道", keywords: ["qq", "napcat", "网关", "主动搭话", "二维码"], badge: chBadge("qq"), run: () => jumpToCard("fy-qq") },
		{ id: "jump-wechat", title: "前往 微信 通道", group: "通道", keywords: ["微信", "wechat", "wx", "节奏", "合并窗口"], badge: chBadge("wechat"), run: () => jumpToCard("fy-wechat") },
		{ id: "jump-esp32", title: "前往 小智 ESP32 通道", group: "通道", keywords: ["esp32", "小智", "硬件", "ota", "白名单", "形象包", "asr", "tts"], badge: chBadge("esp32"), run: () => jumpToCard("fy-esp32") },
		// 核心卡片跳转
		{ id: "jump-owner", title: "前往 主人 资料", group: "核心", keywords: ["主人", "owner", "qq号", "称呼", "mid", "wxid", "抖音昵称"], run: () => jumpToCard("fy-card-owner") },
		{ id: "jump-llm", title: "前往 大脑（LLM）", group: "核心", keywords: ["大脑", "llm", "api", "key", "deepseek", "模型", "接口地址"], run: () => jumpToCard("fy-card-llm") },
		{ id: "jump-voice", title: "前往 音色与表情包", group: "核心", keywords: ["音色", "语音", "voice", "sovits", "表情包", "贴纸", "试听"], run: () => jumpToCard("fy-card-voice") },
		{ id: "jump-persona", title: "前往 角色设定", group: "核心", keywords: ["角色设定", "persona", "人设", "性格"], run: () => jumpToCard("fy-card-persona") },
		// 自由与作息跳转
		{ id: "jump-freedom", title: "前往 完全自由", group: "自由与作息", keywords: ["完全自由", "freedom", "危险区", "放飞"], danger: true, run: () => jumpToCard("fy-card-freedom") },
		{ id: "jump-experimental", title: "前往 实验功能", group: "自由与作息", keywords: ["实验功能", "实验", "唱歌", "rvc", "自我升级", "自由上网", "人格进化"], danger: true, run: () => jumpToCard("fy-card-experimental") },
		{ id: "jump-schedule", title: "前往 生物钟作息", group: "自由与作息", keywords: ["作息", "schedule", "醒来窗口", "醒来次数", "生物钟", "时间轴", "夜猫"], run: () => jumpToCard("fy-card-schedule") },
		// 会话页侧栏的另外两页：运行时动作（静默刷 / 自主观看 / 日报 / 复盘 / 唱歌 / 语音对话记录）都在世界里
		{ id: "nav-world", title: "前往大肥鱼世界 ↗", group: "前往世界", keywords: ["世界", "world", "生命中枢", "舞台", "活动台", "静默刷", "自主观看", "开始看", "唱一首", "唱歌", "日报", "复盘", "对话记录"], run: () => goWorld() },
		{ id: "nav-memory", title: "打开大肥鱼 · 记忆 ↗", group: "前往世界", keywords: ["记忆", "memory", "八层记忆", "图谱", "回忆", "atlas"], run: () => goMemory() },
		// 快捷操作
		{ id: "act-wizard", title: "展开配置向导", group: "快捷操作", keywords: ["向导", "wizard", "引导", "配置", "初始化"], run: () => setWizardOpenSeq((n) => n + 1) },
		{ id: "act-refresh", title: "刷新全部状态", group: "快捷操作", keywords: ["刷新", "refresh", "同步", "重检", "状态"], run: () => refreshAll() },
		{ id: "act-selftest", title: "立即体检", group: "快捷操作", keywords: ["体检", "selftest", "诊断", "自检"], disabled: busy === "selftest", run: () => runSelftest() },
		{
			id: "act-dryrun",
			title: curDry === true ? "切换为真发模式" : "切换为演练模式",
			group: "快捷操作",
			keywords: ["演练", "真发", "干跑", "dryrun", "切换", "guard"],
			badge: curDry === true ? "当前演练" : (curDry === false ? "当前真发" : "演练"),
			danger: curDry === true,
			run: async () => {
				const ok = await save({ guard: { dryRun: nextDry } }, nextDry ? "已切干跑：所有对外动作只演练不发送" : "已切真发：弹幕/动态/点赞/评论/群聊/说说/音频都会真的发出去");
				if (ok) setStatus((prev) => Object.assign({}, prev || {}, { dryRun: nextDry }));
			},
		},
		{ id: "act-voice-test", title: "试听当前音色", group: "快捷操作", keywords: ["音色", "试听", "语音", "voice"], disabled: busy === "voice", run: () => testVoice() },
	];

	const onWbNavKeyDown = (e) => {
		if (!e) return;
		const idx = WB_CATS.findIndex((c) => c.id === wbCat);
		if (idx < 0) return;
		let nextIdx = -1;
		if (e.key === "ArrowRight") nextIdx = (idx + 1) % WB_CATS.length;
		else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + WB_CATS.length) % WB_CATS.length;
		else if (e.key === "Home") nextIdx = 0;
		else if (e.key === "End") nextIdx = WB_CATS.length - 1;
		if (nextIdx >= 0) {
			if (typeof e.preventDefault === "function") e.preventDefault();
			setWbCat(WB_CATS[nextIdx].id);
		}
	};

	// 设置有独立左栏入口，这里只挂设置卡片（记忆页是另一个 section，不在后台预拉数据）。
	const S = (node) => node;

	return h("div", { className: "fy-panel", "data-wb-cat": wbCat },

		// 抬头（配置文件路径放 title，不占版面；右侧提供命令舱入口与前往「大肥鱼世界」的发光入口）
		h("div", {
			className: "fy-hero",
			"data-wb-group": "always",
			"data-bento": "full",
			title: "配置文件：" + (cfgPath || "~/.dsh/feiyu.config.json") + "（面板改动即时写入，下次唤醒/重启生效）",
		},
			h("div", { className: "fy-hero-meta" },
				h("div", { className: "fy-avatar" }, h(KoiIcon, { size: 20, className: "fy-koi-glyph" })),
				h("div", { className: "fy-h1" }, "大肥鱼 · 私享版")),
			h("div", { className: "fy-hero-act" },
				h("button", {
					type: "button",
					className: "fy-btn fy-wb-kbd-btn",
					"aria-label": "打开快捷命令舱",
					onClick: () => setCmdOpen(true),
				}, "指令", h("kbd", { className: "fy-cmd-kbd" }, "Ctrl K")),
				// 状态点跟随生物钟：运行中 = 绿光，停着 = 琥珀，还没读到 = 灰
				h("button", {
					type: "button",
					className: "fy-btn fy-portal-btn",
					"data-state": !status ? "idle" : (status.scheduler && status.scheduler.ok ? "ok" : "warn"),
					onClick: goWorld,
				}, h("span", { className: "fy-portal-dot", "aria-hidden": "true" }), "前往大肥鱼世界", h(ArrowUpRightIcon, { size: 13 })))),

		// 黏性工作台分类坞（仅 CSS data-wb-cat 过滤，零卸载，未保存草稿完整保留）
		h("div", {
			className: "fy-wb-nav",
			role: "tablist",
			"aria-label": "设置分组",
			"data-wb-group": "always",
			"data-bento": "full",
			onKeyDown: onWbNavKeyDown,
		},
			h("div", { className: "fy-wb-pills", role: "presentation" },
				h("span", { className: "fy-wb-slider", "aria-hidden": "true" }),
				WB_CATS.map((cat) => {
					const active = wbCat === cat.id;
					const isCh = cat.id === "channels";
					const badgeVal = isCh ? (channelAlerts > 0 ? channelAlerts : cat.count) : cat.count;
					const isWarn = isCh && channelAlerts > 0;
					return h("button", {
						key: cat.id,
						ref: active ? syncPill : undefined,
						type: "button",
						role: "tab",
						className: "fy-wb-pill" + (active ? " on" : ""),
						"aria-selected": active ? "true" : "false",
						"data-wb-pill": cat.id,
						onClick: () => setWbCat(cat.id),
					},
						cat.label,
						badgeVal != null
							? h("span", {
								className: "fy-wb-badge" + (isWarn ? " warn" : ""),
								title: isWarn ? (channelAlerts + " 个通道待关注") : undefined,
							}, String(badgeVal))
							: null);
				}))),

		// 首屏「待处理」：唯一数据源 /api/doctor；无待处理时显示「一切正常」
		S(h(PendingPanel, { refreshKey: doctorKey, onFixed: loadLive })),

		// 配置向导：挂在待处理清单下方，不替换清单；收起时只有一行入口。
		// 第 4 步复用 togglePlatform 的启用开关；修复结果只认向导自己的重新检查。
		S(h(WizardPanel, {
			config: cfg, platforms: platforms, refreshKey: doctorKey, openSeq: wizardOpenSeq,
			enablePlatform: (key) => togglePlatform(key, true),
			onConfigSaved: wizardSaved, onFixed: wizardFixed, onChanged: refreshAll,
			onReloadConnections: cx.load,
			login: cx.login, qq: cx.raw && cx.raw.qq, wechat: cx.raw && cx.raw.wechat,
			onLoginStart: () => cx.flow.start(), onLoginCancel: () => cx.flow.cancel(),
		})),

		// 状态条：5 通道状态点 | 演练·真发 | 体检；ESP32 的开关态直接读 platforms.esp32
		S(h(StatusBar, {
			raw: cx.raw, platforms: platforms, status: status, selftest: selftest, busy: busy,
			runSelftest: runSelftest, save: save, setStatus: setStatus, onJump: jumpToCard,
			refresh: refreshAll, errs: Object.keys(softErr).map((k) => softErr[k]).concat(cx.err ? ["连接状态读取失败：" + cx.err] : []),
		})),

		S(notice ? h("div", { className: "fy-notice" + (notice.err ? " err" : ""), role: notice.err ? "alert" : "status", "data-wb-group": "always", "data-bento": "full" }, notice.msg) : null),
		S(cx.unavailable ? h("div", { className: "fy-notice err", role: "alert", "data-wb-group": "always", "data-bento": "full" }, "后端未提供，请重启 DSH") : null),
		S(cx.err ? h("div", { className: "fy-notice err", role: "alert", "data-wb-group": "always", "data-bento": "full" }, "连接状态读取失败：" + cx.err) : null),
		S(cx.msg ? h("div", { className: "fy-notice" + (cx.msg.err ? " err" : ""), role: cx.msg.err ? "alert" : "status", "data-wb-group": "always", "data-bento": "full" }, cx.msg.text) : null),

		// 通道卡：B站、抖音、QQ、微信、小智ESP32
		// enabled = 平台启用开关的当前态（缺省按开）：卡片据此给 data-enabled，关着的通道整卡淡出
		S(h(BiliCard, {
			draft: draft, setDraft: setDraft, save: save, toggleFreeRoam: toggleFreeRoam,
			state: chState("bilibili"), toggle: platToggle("bilibili"), action: chAction("bilibili"), top: chTop("bilibili"),
			enabled: platforms.bilibili !== false,
		})),
		S(h(DouyinCard, {
			draft: draft, setDraft: setDraft, save: save,
			restartService: restartService, toggleFreeRoam: toggleFreeRoam,
			state: chState("douyin"), toggle: platToggle("douyin"), action: chAction("douyin"), top: chTop("douyin"),
			enabled: platforms.douyin !== false,
		})),
		S(h(QqCard, {
			draft: draft, setDraft: setDraft, saveProactive: saveProactive,
			state: chState("qq"), toggle: platToggle("qq"), action: chAction("qq"), top: chTop("qq"),
			enabled: platforms.qq !== false,
		})),
		S(h(WechatCard, {
			draft: draft, setDraft: setDraft, save: save,
			state: chState("wechat"), toggle: platToggle("wechat"), action: chAction("wechat"), top: chTop("wechat"),
			enabled: platforms.wechat !== false,
		})),
		S(h(Esp32Card, { toggle: platToggle("esp32"), enabled: platforms.esp32 !== false })),

		// 通用区：主人 / 大脑 / 音色
		S(h(GeneralCards, {
			part: "base", cfg: cfg, draft: draft, setDraft: setDraft, voices: voices, busy: busy, setBusy: setBusy,
			save: save, flash: flash, saveLlmKey: saveLlmKey, testVoice: testVoice,
		})),

		// 角色设定（旧「记忆库」卡已并入上面的「记忆」tab）
		S(h(GeneralCards, {
			part: "persona", persona: persona, setPersona: setPersona, savePersona: savePersona,
			busy: busy,
		})),

		// 自由度区：完全自由（DangerZone，默认折叠）+ 实验功能 + 作息
		S(h(FreedomZone, {
			part: "freedom", draft: draft, setDraft: setDraft, save: save, setSvc: setSvc, flash: flash,
		})),
		// 实验功能（T10）：唱歌/RVC、自我升级、自由上网、人格进化，默认关闭、开启需确认
		S(h(ExperimentalZone, {
			draft: draft, setDraft: setDraft, save: save, setSvc: setSvc, flash: flash,
		})),
		S(h(FreedomZone, {
			part: "schedule", draft: draft, setDraft: setDraft, commitNight: commitNight,
		})),

		// 尾部挂载全局命令舱（保持前面所有直属子序与扁平 hookIndex 恒定）
		h(CommandPalette, {
			open: cmdOpen,
			onClose: closeCmd,
			commands: workbenchCommands,
			title: "大肥鱼 · 设置工作台",
			placeholder: "搜索卡片、通道或快捷操作…",
		}));
}

// 测试注册表（见 00-shell.js）。
__test.toDraft = toDraft;
__test.WB_CATS = WB_CATS;
