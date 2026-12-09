// ===== LivingStagePage & StageSection (T08) =====
// 「大肥鱼 · 生命中枢」总装页：整合 VitalHeader、BioCoreCanvas、OrbitTopology、
// ChannelInspector、MemoryNebula、CommandDock 与尾部 CommandPalette。
// 支持窗口内沉浸全屏（F / Esc）与纯前端只读「演示态」零写守卫（demoMode === true 时零 POST）。

const STAGE_CMD_KEYWORDS = {
	bilibili: ["bilibili", "b站", "弹幕", "巡航"],
	douyin: ["douyin", "抖音", "刷视频", "扫码"],
	qq: ["qq", "napcat", "网关", "二维码"],
	wechat: ["wechat", "微信", "心跳"],
	esp32: ["esp32", "小智", "语音", "延迟", "形象"],
};

function stageIsEditableTarget(target) {
	if (!target || typeof target !== "object") return false;
	const tag = String(target.tagName || "").toUpperCase();
	if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
	return !!target.isContentEditable;
}

function LivingStagePage() {
	const data = useStageData();
	const [selectedId, setSelectedId] = useState("esp32");
	const [selectedTopicId, setSelectedTopicId] = useState("");
	const [demoMode, setDemoMode] = useState(false);
	const [fullscreen, setFullscreen] = useState(false);
	const [doctorOpen, setDoctorOpen] = useState(false);
	const [cmdOpen, setCmdOpen] = useState(false);
	const [busy, setBusy] = useState("");
	const [notice, setNotice] = useState(null);
	const [pulseCount, setPulseCount] = useState(0);

	const aliveRef = useRef(true);
	const noticeTimerRef = useRef(0);
	const demoRef = useRef(false);
	const cmdOpenRef = useRef(false);
	const fullscreenRef = useRef(false);

	demoRef.current = demoMode;
	cmdOpenRef.current = cmdOpen;
	fullscreenRef.current = fullscreen;

	const model = deriveStageModel(data.raw, demoMode);

	useEffect(() => {
		aliveRef.current = true;
		return () => {
			aliveRef.current = false;
			clearTimeout(noticeTimerRef.current);
		};
	}, []);

	const flash = useCallback((msg, isErr, isDemo) => {
		setNotice({ msg: String(msg || ""), err: !!isErr, demo: !!isDemo });
		clearTimeout(noticeTimerRef.current);
		noticeTimerRef.current = setTimeout(() => {
			if (aliveRef.current) setNotice(null);
		}, 3200);
	}, []);

	// 演示态零写守卫（Review Focus #1）：demoMode === true 时拦截一切写动作，确保零 POST 调用。
	const guardDemo = useCallback(() => {
		if (!demoRef.current) return false;
		flash("演示态：不写入真实配置", false, true);
		return true;
	}, [flash]);

	// 全局快捷键：Ctrl/⌘+K 开关命令舱；Esc 先关命令舱再退全屏；F（非输入态）切换全屏。
	useEffect(() => {
		if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
		const onKeyDown = (e) => {
			if (!e || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
			const key = String(e.key || "");
			if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === "k" || key === "K")) {
				if (typeof e.preventDefault === "function") e.preventDefault();
				setCmdOpen((open) => !open);
				return;
			}
			if (key === "Escape") {
				if (cmdOpenRef.current) {
					if (typeof e.preventDefault === "function") e.preventDefault();
					setCmdOpen(false);
				} else if (fullscreenRef.current) {
					if (typeof e.preventDefault === "function") e.preventDefault();
					setFullscreen(false);
				}
				return;
			}
			if (!cmdOpenRef.current && !e.ctrlKey && !e.metaKey && !e.altKey && (key === "f" || key === "F")) {
				if (stageIsEditableTarget(e.target)) return;
				if (typeof e.preventDefault === "function") e.preventDefault();
				setFullscreen((fs) => !fs);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => {
			if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
				window.removeEventListener("keydown", onKeyDown);
			}
		};
	}, []);

	const handleToggleDemo = useCallback((next) => {
		const on = !!next;
		setDemoMode(on);
		if (on) flash("已进入体验演示态（纯内存预览）", false, true);
		else setNotice(null);
	}, [flash]);

	const onToggleDryRun = useCallback(async (v) => {
		if (guardDemo()) return;
		const nextDry = !!v;
		setBusy("dryrun");
		try {
			await api("/config", { method: "POST", body: JSON.stringify({ guard: { dryRun: nextDry } }) });
			data.applyLocalPatch((prev) => {
				const base = prev && typeof prev === "object" ? prev : {};
				const cfgWrap = base.config && typeof base.config === "object" ? base.config : {};
				const nextCfg = "config" in cfgWrap
					? section(cfgWrap, { config: { guard: { dryRun: nextDry } } })
					: section(cfgWrap, { guard: { dryRun: nextDry } });
				const nextStatus = Object.assign({}, base.status && typeof base.status === "object" ? base.status : {}, {
					dryRun: nextDry,
				});
				return Object.assign({}, base, { config: nextCfg, status: nextStatus });
			});
			flash(nextDry ? "已切回演练模式（不向外发消息）" : "已切至真发模式（平台与硬件真实生效）");
		} catch (e) {
			flash("切换演练/真发失败：" + ((e && e.message) || e), true);
		} finally {
			if (aliveRef.current) setBusy("");
		}
	}, [guardDemo, data.applyLocalPatch, flash]);

	const onTogglePlatform = useCallback(async (key, on) => {
		if (guardDemo()) return;
		const label = STAGE_CHANNEL_LABELS[key] || key;
		const nextOn = !!on;
		setBusy("plat:" + key);
		try {
			const r = await api("/platforms", { method: "POST", body: JSON.stringify({ key: key, on: nextOn }) });
			data.applyLocalPatch((prev) => {
				const base = prev && typeof prev === "object" ? prev : {};
				const platPatch = r && r.platforms && typeof r.platforms === "object"
					? r.platforms
					: { [key]: nextOn };
				const cfgWrap = base.config && typeof base.config === "object" ? base.config : {};
				const nextCfg = "config" in cfgWrap
					? section(cfgWrap, { config: { platforms: platPatch } })
					: section(cfgWrap, { platforms: platPatch });
				const next = Object.assign({}, base, {
					config: nextCfg,
					platforms: Object.assign({}, base.platforms && typeof base.platforms === "object" ? base.platforms : {}, platPatch),
				});
				if (r && r.services && typeof r.services === "object") {
					next.services = { ok: true, services: r.services };
				}
				if (key === "esp32" && base.esp32 && typeof base.esp32 === "object") {
					next.esp32 = Object.assign({}, base.esp32, { enabled: nextOn });
				}
				return next;
			});
			const errs = r && Array.isArray(r.errors) ? r.errors.filter(Boolean) : [];
			flash((nextOn ? "已开启：" : "已关闭：") + label + (errs.length ? "（" + errs.join("；") + "）" : ""), errs.length > 0);
		} catch (e) {
			flash((nextOn ? "开启失败：" : "关闭失败：") + label + "：" + ((e && e.message) || e), true);
		} finally {
			if (aliveRef.current) setBusy("");
		}
	}, [guardDemo, data.applyLocalPatch, flash]);

	const onChannelAction = useCallback(async (kind, target) => {
		if (guardDemo()) return;
		if (kind === "bili-watch") {
			setBusy("bili-watch");
			try {
				const r = await api("/bili-watch", { method: "POST", body: JSON.stringify({ max: 2 }) });
				flash(r && r.ok !== false ? (r.note || "B站静默刷已开始") : ((r && r.errors) || []).join("；") || "启动失败", !(r && r.ok !== false));
			} catch (e) {
				flash("启动 B站静默刷失败：" + ((e && e.message) || e), true);
			} finally {
				if (aliveRef.current) setBusy("");
			}
			return;
		}
		if (kind === "douyin-watch") {
			setBusy("douyin-watch");
			try {
				const r = await api("/watch", { method: "POST", body: JSON.stringify({ duration: 10, max: 3 }) });
				flash(r && r.ok !== false ? (r.note || "抖音自主观看已开始") : ((r && r.errors) || []).join("；") || "启动失败", !(r && r.ok !== false));
			} catch (e) {
				flash("启动抖音自主观看失败：" + ((e && e.message) || e), true);
			} finally {
				if (aliveRef.current) setBusy("");
			}
			return;
		}
		if (kind === "check") {
			const t = String(target || "");
			setBusy("check:" + t);
			try {
				await api("/connections/check", { method: "POST", body: JSON.stringify({ target: t }) });
				await data.reload();
				flash((STAGE_CHANNEL_LABELS[t] || t || "通道") + " 已重新检测");
			} catch (e) {
				flash((STAGE_CHANNEL_LABELS[t] || t || "通道") + " 检测失败：" + ((e && e.message) || e), true);
			} finally {
				if (aliveRef.current) setBusy("");
			}
			return;
		}
		if (kind === "restart-qq" || kind === "restart-wechat") {
			const svcTarget = kind === "restart-qq" ? "qq" : "wechat";
			setBusy(kind);
			try {
				const r = await api("/services", { method: "POST", body: JSON.stringify({ target: svcTarget, action: "restart" }) });
				await data.reload();
				flash(r && r.ok !== false
					? (svcTarget === "qq" ? "QQ 服务已重启" : "微信服务已重启")
					: (((r && r.errors) || []).join("；") || "重启失败"), !(r && r.ok !== false));
			} catch (e) {
				flash((svcTarget === "qq" ? "QQ" : "微信") + " 重启失败：" + ((e && e.message) || e), true);
			} finally {
				if (aliveRef.current) setBusy("");
			}
			return;
		}
		if (kind === "esp32-selfcheck") {
			setBusy("esp32-selfcheck");
			try {
				const r = await api("/esp32/selfcheck", { method: "POST" }, { allowNotOk: true });
				const ok = !!(r && r.ok === true && (!Array.isArray(r.checks) || r.checks.every((c) => c && c.ok)));
				await data.reload();
				flash(ok ? "小智 ESP32 自检通过 ✓" : ("小智自检异常：" + ((r && r.error) || "请查看通道状态")), !ok);
			} catch (e) {
				flash("小智自检失败：" + ((e && e.message) || e), true);
			} finally {
				if (aliveRef.current) setBusy("");
			}
		}
	}, [guardDemo, data.reload, flash]);

	const onPushAvatar = useCallback(async (packId, deviceId) => {
		if (guardDemo()) return;
		if (!packId) return;
		setBusy("push-avatar");
		try {
			const body = { packId: packId };
			if (deviceId) body.deviceId = deviceId;
			const r = await api("/esp32/avatar/push", { method: "POST", body: JSON.stringify(body) }, { allowNotOk: true });
			const ok = !!(r && r.ok !== false);
			flash(ok ? "形象包已推送，设备重启中" : ("推送失败：" + ((r && r.error) || "未知错误")), !ok);
		} catch (e) {
			flash("推送形象失败：" + ((e && e.message) || e), true);
		} finally {
			if (aliveRef.current) setBusy("");
		}
	}, [guardDemo, flash]);

	const onDoctorFix = useCallback(async (id) => {
		if (guardDemo()) return;
		if (!id) return;
		setBusy("fix:" + id);
		try {
			const r = await api("/doctor/fix", { method: "POST", body: JSON.stringify({ id: id }) }, { allowNotOk: true });
			await data.reloadDoctor();
			await data.reload();
			if (r && (r.verified === true || r.ok === true)) {
				flash("已修复，重新探测通过");
			} else if (r && r.pending === true) {
				flash(String(r.error || "已请求提权，请在系统弹窗确认后刷新"));
			} else if (r && (r.manual === true || r.code === "E_MANUAL_FIX")) {
				const why = (r.fix && (r.fix.why || r.fix.label)) || r.error || "需手动处理";
				flash("需手动处理：" + String(why), true);
			} else {
				flash(String((r && r.error) || "已尝试修复，请查看诊断结果"), true);
			}
		} catch (e) {
			flash("修复失败：" + ((e && e.message) || e), true);
		} finally {
			if (aliveRef.current) setBusy("");
		}
	}, [guardDemo, data.reloadDoctor, data.reload, flash]);

	const onQuickAction = useCallback(async (kind) => {
		if (guardDemo()) return;
		if (kind === "bili-watch" || kind === "douyin-watch") {
			return onChannelAction(kind);
		}
		if (kind === "report") {
			setBusy("report");
			try {
				const r = await api("/report", { method: "POST", body: JSON.stringify({ days: 1 }) });
				flash(r && r.ok !== false ? ("日报已生成" + (r.path ? "：" + r.path : "")) : (((r && r.errors) || []).join("；") || "生成失败"), !(r && r.ok !== false));
			} catch (e) {
				flash("生成日报失败：" + ((e && e.message) || e), true);
			} finally {
				if (aliveRef.current) setBusy("");
			}
			return;
		}
		if (kind === "review") {
			setBusy("review");
			try {
				const r = await api("/review", { method: "POST", body: JSON.stringify({ days: 1 }) });
				flash(r && r.ok !== false ? "复盘已写进私人日记" : (((r && r.errors) || []).join("；") || "复盘失败"), !(r && r.ok !== false));
			} catch (e) {
				flash("复盘失败：" + ((e && e.message) || e), true);
			} finally {
				if (aliveRef.current) setBusy("");
			}
			return;
		}
		if (kind === "voice-test") {
			setBusy("voice-test");
			try {
				await api("/voice-test", { method: "POST", body: JSON.stringify({}) });
				flash("音色试听已发送");
			} catch (e) {
				flash("试听失败：" + ((e && e.message) || e), true);
			} finally {
				if (aliveRef.current) setBusy("");
			}
		}
	}, [guardDemo, onChannelAction, flash]);

	const onSelftest = useCallback(async () => {
		if (guardDemo()) return;
		setBusy("selftest");
		try {
			const r = await api("/selftest", { method: "POST" }, { allowNotOk: true });
			const ok = !!(r && r.ok);
			flash(ok ? "体检通过 ✓" : "体检存在异常项，可在设置页查看明细", !ok);
		} catch (e) {
			flash("体检失败：" + ((e && e.message) || e), true);
		} finally {
			if (aliveRef.current) setBusy("");
		}
	}, [guardDemo, flash]);

	const onRefresh = useCallback(async () => {
		if (demoRef.current) {
			flash("演示态：当前展示内置快照", false, true);
			return;
		}
		setBusy("refresh");
		try {
			await data.reload();
			flash("生命中枢状态已刷新");
		} finally {
			if (aliveRef.current) setBusy("");
		}
	}, [data.reload, flash]);

	const docAlerts = (Number(model.doctor && model.doctor.blocker) || 0) + (Number(model.doctor && model.doctor.warn) || 0);
	const stageCommands = model.channels.map((ch) => ({
		id: "stage-ch-" + ch.id,
		group: "五感通道",
		title: "检视 " + ch.label + " 通道",
		keywords: STAGE_CMD_KEYWORDS[ch.id] || [ch.id, ch.label],
		badge: ch.state === "ok" ? "在线" : ch.state === "warn" ? "注意" : ch.state === "off" ? "离线" : "待测",
		run: () => {
			setSelectedId(ch.id);
			setDoctorOpen(false);
		},
	})).concat([
		{
			id: "stage-fullscreen",
			group: "舞台视图",
			title: fullscreen ? "退出沉浸全屏" : "进入沉浸全屏",
			keywords: ["fullscreen", "全屏", "沉浸", "f"],
			shortcut: "F",
			run: () => setFullscreen((v) => !v),
		},
		{
			id: "stage-demo",
			group: "舞台视图",
			title: demoMode ? "退出体验演示态" : "切入体验演示态（只读）",
			keywords: ["demo", "演示", "预览", "沙盒"],
			badge: demoMode ? "演示中" : "只读",
			run: () => handleToggleDemo(!demoMode),
		},
		{
			id: "stage-doctor",
			group: "舞台视图",
			title: "打开诊断与快修",
			keywords: ["doctor", "诊断", "修复", "待处理", "告警"],
			badge: docAlerts > 0 ? (docAlerts + " 项") : "正常",
			run: () => setDoctorOpen(true),
		},
		{
			id: "stage-refresh",
			group: "舞台视图",
			title: "刷新生命中枢状态",
			keywords: ["refresh", "刷新", "同步", "重试"],
			run: () => onRefresh(),
		},
		{
			id: "stage-dryrun",
			group: "安全与体检",
			title: model.dryRun ? "切换为真发模式" : "切回演练模式",
			keywords: ["dryrun", "演练", "真发", "安全"],
			danger: !!model.dryRun,
			badge: model.dryRun ? "高危" : "安全",
			run: () => onToggleDryRun(!model.dryRun),
		},
		{
			id: "stage-selftest",
			group: "安全与体检",
			title: "执行全链路体检",
			keywords: ["selftest", "体检", "自检"],
			run: () => onSelftest(),
		},
		{
			id: "stage-act-bili",
			group: "快捷行动",
			title: "刷 B站（静默一轮）",
			keywords: ["bili", "b站", "刷"],
			run: () => onQuickAction("bili-watch"),
		},
		{
			id: "stage-act-douyin",
			group: "快捷行动",
			title: "看抖音（开始一轮）",
			keywords: ["douyin", "抖音", "看"],
			run: () => onQuickAction("douyin-watch"),
		},
		{
			id: "stage-act-report",
			group: "快捷行动",
			title: "生成今日日报",
			keywords: ["report", "日报"],
			run: () => onQuickAction("report"),
		},
		{
			id: "stage-act-review",
			group: "快捷行动",
			title: "写今日复盘",
			keywords: ["review", "复盘", "日记"],
			run: () => onQuickAction("review"),
		},
		{
			id: "stage-act-voice",
			group: "快捷行动",
			title: "试听音色",
			keywords: ["voice", "音色", "试听"],
			run: () => onQuickAction("voice-test"),
		},
	]);

	return h("div", {
		className: "fy-stage" + (fullscreen ? " fy-stage-fullscreen" : "") + (demoMode ? " is-demo" : ""),
		"data-demo": demoMode ? "true" : "false",
		"data-fullscreen": fullscreen ? "true" : "false",
		"data-pulse": String(pulseCount),
	},
		h("div", { className: "fy-stage-shell" },
			h(VitalHeader, {
				model: model,
				errs: demoMode ? null : data.errs,
				fullscreen: fullscreen,
				demoMode: demoMode,
				onOpenDoctor: () => setDoctorOpen(true),
				onOpenCommand: () => setCmdOpen(true),
				onToggleFullscreen: (v) => setFullscreen(!!v),
				onToggleDemo: handleToggleDemo,
			}),
			notice
				? h("div", {
					className: "fy-stage-notice fy-notice"
						+ (notice.err ? " err" : "")
						+ (notice.demo ? " is-demo" : ""),
					role: notice.err ? "alert" : "status",
					"aria-live": "polite",
				},
					h("span", null, notice.msg),
					h("button", {
						type: "button",
						className: "fy-btn",
						"aria-label": "关闭提示",
						style: { padding: "2px 8px", fontSize: 11.5 },
						onClick: () => setNotice(null),
					}, "×"))
				: null,
			h("div", { className: "fy-stage-main" },
				h("div", { className: "fy-stage-hero-col" },
					h(BioCoreCanvas, {
						mood: model.mood,
						schedulerOk: model.schedulerOk,
						dryRun: model.dryRun,
						demoMode: demoMode,
						activeChannel: selectedId,
						onPulse: () => setPulseCount((c) => c + 1),
					}),
					h(OrbitTopology, {
						channels: model.channels,
						selectedId: selectedId,
						dryRun: model.dryRun,
						onSelect: (id) => {
							setSelectedId(id);
							setDoctorOpen(false);
						},
					})),
				h("div", { className: "fy-stage-side-col" },
					h(ChannelInspector, {
						model: model,
						selectedId: selectedId,
						busy: busy,
						doctorOpen: doctorOpen,
						onTogglePlatform: onTogglePlatform,
						onChannelAction: onChannelAction,
						onPushAvatar: onPushAvatar,
						onDoctorFix: onDoctorFix,
						onToggleDoctor: (open) => setDoctorOpen(!!open),
					}),
					h(MemoryNebula, {
						memory: model.memory,
						selectedTopicId: selectedTopicId,
						onPickTopic: (node) => setSelectedTopicId((cur) => (node && node.id ? (cur === node.id ? "" : node.id) : "")),
					}))),
			h(CommandDock, {
				model: model,
				busy: busy,
				onToggleDryRun: onToggleDryRun,
				onSelftest: onSelftest,
				onQuickAction: onQuickAction,
				onRefresh: onRefresh,
				onOpenCommand: () => setCmdOpen(true),
			})),
		h(CommandPalette, {
			open: cmdOpen,
			onClose: () => setCmdOpen(false),
			title: "生命中枢 · 快捷命令舱",
			placeholder: "搜索通道、全屏、演示态或快捷指令…",
			commands: stageCommands,
		}));
}

function StageSection() {
	useStyles();
	return h(LivingStagePage);
}

__test.LivingStagePage = LivingStagePage;
__test.StageSection = StageSection;
