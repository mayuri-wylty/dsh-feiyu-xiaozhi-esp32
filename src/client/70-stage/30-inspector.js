// ===== Living Stage: LatencyWaterfall & ChannelInspector (T05) =====
// 焦点通道检视舱：承载五通道实时热开关、通道专属动作、QQ 二维码预览、
// ESP32 分段发光延迟瀑布条 / 语音对话流 / 形象包一键推送，以及原地医生快修抽屉。
// 纯展示与回调分发：不直接发请求，全部经由 props（确保演示态零写守卫由上层统一拦截）。

const STAGE_SEV_LABEL = { blocker: "阻断", warn: "注意", info: "提示" };

function stageSevOf(entry) {
	const s = entry && entry.severity;
	return s === "blocker" || s === "warn" || s === "info" ? s : "warn";
}

const STAGE_WF_SEGS = [
	{ key: "vadMs", cls: "seg-vad", label: "VAD", tip: "端点检测（VAD）" },
	{ key: "asrMs", cls: "seg-asr", label: "ASR", tip: "语音识别（ASR）" },
	{ key: "llmFirstMs", cls: "seg-llm", label: "LLM", tip: "LLM 首字延迟" },
	{ key: "ttsFirstMs", cls: "seg-tts", label: "TTS", tip: "TTS 首帧延迟" },
];

function stageNumMs(raw) {
	if (raw === null || raw === undefined || raw === "") return null;
	const n = Number(raw);
	return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

// ===== LatencyWaterfall =====
// 分段发光延迟瀑布条：各段宽度按 vadMs / asrMs / llmFirstMs / ttsFirstMs 等比映射，
// 并以等宽数字图例展示各阶段毫秒值与总耗时；无采样时呈现克制空态。
function LatencyWaterfall(props) {
	const lat = props && props.latency && typeof props.latency === "object" ? props.latency : null;
	const segs = STAGE_WF_SEGS.map((s) => ({
		key: s.key,
		cls: s.cls,
		label: s.label,
		tip: s.tip,
		ms: lat ? stageNumMs(lat[s.key]) : null,
	}));
	const segSum = segs.reduce((acc, s) => acc + (s.ms != null ? s.ms : 0), 0);
	const rawTotal = lat ? stageNumMs(lat.totalMs) : null;
	const hasAny = segs.some((s) => s.ms != null) || rawTotal != null;
	const totalMs = rawTotal != null && rawTotal > 0 ? rawTotal : segSum;

	if (!hasAny) {
		return h("div", { className: "fy-wf-wrap is-empty" },
			h("div", { className: "fy-wf-head" },
				h("span", { className: "fy-wf-title" },
					"语音链路延迟",
					h(Tip, { label: "语音链路延迟说明", text: "展示最近一轮小智语音对话的 VAD → ASR → LLM 首字 → TTS 首帧分段耗时。" })),
				h("span", { className: "fy-wf-empty" }, "暂无采样")),
			h("div", { className: "fy-wf-bar is-empty", "aria-hidden": "true" }));
	}

	const denom = segSum > 0 ? segSum : 1;
	const tipText = segs
		.map((s) => s.tip + "：" + (s.ms != null ? s.ms + "ms" : "—"))
		.concat(["总耗时：" + totalMs + "ms"])
		.join("\n");

	return h("div", { className: "fy-wf-wrap" },
		h("div", { className: "fy-wf-head" },
			h("span", { className: "fy-wf-title" },
				"语音链路延迟",
				h(Tip, { label: "延迟瀑布详情", text: tipText })),
			h("span", { className: "fy-wf-total" }, "总计 " + totalMs + "ms")),
		h("div", { className: "fy-wf-bar", role: "img", "aria-label": "语音链路总耗时 " + totalMs + " 毫秒" },
			segs.map((s) => {
				const pct = s.ms != null && segSum > 0 ? Math.round((s.ms / denom) * 1000) / 10 : 0;
				return h("span", {
					key: s.key,
					className: "fy-wf-seg " + s.cls + (pct > 0 ? " has-val" : ""),
					"data-wf-seg": s.key,
					"data-ms": s.ms != null ? String(s.ms) : "",
					title: s.label + " " + (s.ms != null ? s.ms + "ms" : "—"),
					style: { width: pct + "%" },
				});
			})),
		h("div", { className: "fy-wf-legend" },
			segs.map((s) => h("span", { className: "fy-wf-item", key: s.key },
				h("i", { className: "fy-wf-swatch " + s.cls, "aria-hidden": "true" }),
				s.label + " ",
				h("b", null, s.ms != null ? s.ms + "ms" : "—"))),
			h("span", { className: "fy-wf-item is-total" },
				"总计 ",
				h("b", null, totalMs + "ms"))));
}

// ===== ChannelInspector =====
function ChannelInspector(props) {
	const m = props && props.model && typeof props.model === "object" ? props.model : {};
	const channels = Array.isArray(m.channels) ? m.channels : [];
	const ch = channels.find((c) => c && c.id === props.selectedId) || channels[0] || null;
	const doctor = m.doctor && typeof m.doctor === "object"
		? m.doctor
		: { blocker: 0, warn: 0, info: 0, entries: [], fixable: [] };
	const esp = m.esp32 && typeof m.esp32 === "object" ? m.esp32 : {};
	const qqQr = m.qqQr && typeof m.qqQr === "object" ? m.qqQr : null;
	const busy = props.busy || "";
	const doctorOpen = !!props.doctorOpen;
	const onTogglePlatform = props.onTogglePlatform;
	const onChannelAction = props.onChannelAction;
	const onPushAvatar = props.onPushAvatar;
	const onDoctorFix = props.onDoctorFix;
	const onToggleDoctor = props.onToggleDoctor;

	const cardAttrs = Object.assign({
		className: "fy-insp-card",
		"data-insp-mode": doctorOpen ? "doctor" : "channel",
		"data-insp-ch": doctorOpen ? "doctor" : (ch ? ch.id : "none"),
	}, spotlightProps());

	// ── 模式 1：原地医生快修视图 ──
	if (doctorOpen) {
		const entries = Array.isArray(doctor.entries)
			? doctor.entries.filter((e) => e && typeof e === "object" && e.id)
			: [];
		const fixable = Array.isArray(doctor.fixable) ? doctor.fixable : [];
		const blocker = Number(doctor.blocker) || 0;
		const warn = Number(doctor.warn) || 0;
		const docState = blocker > 0 ? "off" : warn > 0 ? "warn" : "ok";

		return h("section", cardAttrs,
			h("div", { className: "fy-insp-doctor" },
				h("div", { className: "fy-insp-head" },
					h("div", { className: "fy-insp-title" },
						h(StatusDot, { state: docState, tipId: "fy-insp-doc-dot" }),
						h("span", { className: "fy-insp-name" }, "诊断与快修"),
						entries.length
							? h("span", { className: "fy-chip fy-insp-chip" },
								"阻断 " + blocker + " · 注意 " + warn)
							: null),
					h("div", { className: "fy-insp-act" },
						h("button", {
							type: "button",
							className: "fy-btn fy-insp-close",
							"aria-label": "关闭诊断快修",
							onClick: () => onToggleDoctor && onToggleDoctor(false),
						}, "关闭"))),
				entries.length === 0
					? h("div", { className: "fy-insp-doc-ok" },
						h(StatusDot, { state: "ok" }),
						"一切正常")
					: h("div", { className: "fy-insp-doc-list" },
						entries.map((entry) => {
							const sev = stageSevOf(entry);
							const fx = entry.fix && typeof entry.fix === "object" ? entry.fix : null;
							const isListedFixable = fixable.indexOf(entry.id) >= 0;
							const canFix = isListedFixable && (!fx || fx.kind === "auto" || fx.kind === "elevated");
							const fixing = busy === ("fix:" + entry.id) || busy === entry.id;
							return h("div", {
								className: "fy-insp-doc-item sev-" + sev,
								key: entry.id,
								"data-doc-id": entry.id,
								"data-sev": sev,
							},
								h("div", { className: "fy-insp-doc-row" },
									h("span", { className: "fy-insp-doc-sev sev-" + sev }, STAGE_SEV_LABEL[sev]),
									h("span", { className: "fy-insp-doc-title" }, String(entry.title || entry.id)),
									canFix
										? h("button", {
											type: "button",
											className: "fy-btn primary fy-insp-fix-btn",
											disabled: !!busy,
											onClick: () => onDoctorFix && onDoctorFix(entry.id),
										}, fixing ? "修复中…" : "一键修复")
										: h("span", { className: "fy-insp-doc-manual" },
											"需手动：" + String((fx && fx.label) || "手动处理"),
											fx && fx.why ? h(Tip, { label: "手动处理说明", text: String(fx.why) }) : null)),
								entry.detail
									? h("div", { className: "fy-insp-doc-detail" }, short(entry.detail, 120))
									: null);
						}))));
	}

	// ── 模式 2：通道冷启动空态 ──
	if (!ch) {
		return h("section", cardAttrs,
			h("div", { className: "fy-insp-head" },
				h("div", { className: "fy-insp-title" },
					h("span", { className: "fy-insp-name" }, "通道检视"))),
			h("div", { className: "fy-insp-body" },
				h("div", { className: "fy-insp-empty-mini" }, "等待通道状态同步")));
	}

	const alertCount = (Number(doctor.blocker) || 0) + (Number(doctor.warn) || 0);
	const chLabel = ch.label || ch.id;
	const detailTip = ch.detail && ch.detail !== ch.summary ? String(ch.detail) : "";

	const renderBody = () => {
		if (ch.id === "bilibili") {
			return h(react.Fragment, null,
				h("div", { className: "fy-insp-meta" },
					h("span", { className: "fy-chip fy-insp-chip" }, ch.summary || "未检测"),
					detailTip ? h(Tip, { label: "B站状态详情", text: detailTip }) : null),
				h("div", { className: "fy-insp-actions" },
					h("button", {
						type: "button",
						className: "fy-btn primary",
						disabled: busy === "bili-watch",
						onClick: () => onChannelAction && onChannelAction("bili-watch"),
					}, busy === "bili-watch" ? "巡航中…" : "静默刷一轮"),
					h("button", {
						type: "button",
						className: "fy-btn",
						disabled: busy === "check:bilibili",
						onClick: () => onChannelAction && onChannelAction("check", "bilibili"),
					}, busy === "check:bilibili" ? "检测中…" : "重新检测"),
					h(Tip, { label: "B站操作说明", text: "静默刷一轮会按已配置策略浏览 B站，发弹幕/评论受底部「演练 / 真发」总闸控制。" })));
		}

		if (ch.id === "douyin") {
			return h(react.Fragment, null,
				h("div", { className: "fy-insp-meta" },
					h("span", { className: "fy-chip fy-insp-chip" }, ch.summary || "未检测"),
					detailTip ? h(Tip, { label: "抖音状态详情", text: detailTip }) : null),
				h("div", { className: "fy-insp-actions" },
					h("button", {
						type: "button",
						className: "fy-btn primary",
						disabled: busy === "douyin-watch",
						onClick: () => onChannelAction && onChannelAction("douyin-watch"),
					}, busy === "douyin-watch" ? "启动中…" : "开始看"),
					h("button", {
						type: "button",
						className: "fy-btn",
						disabled: busy === "check:douyin",
						onClick: () => onChannelAction && onChannelAction("check", "douyin"),
					}, busy === "check:douyin" ? "检测中…" : "重新检测"),
					h(Tip, { label: "抖音操作说明", text: "开始看会触发一轮抖音刷视频；扫码登录与条数上限可在「大肥鱼」设置页配置。" })));
		}

		if (ch.id === "qq") {
			return h(react.Fragment, null,
				h("div", { className: "fy-insp-meta" },
					h("span", { className: "fy-chip fy-insp-chip" }, ch.summary || "未检测"),
					detailTip ? h(Tip, { label: "QQ 状态详情", text: detailTip }) : null),
				h("div", { className: "fy-insp-actions" },
					h("button", {
						type: "button",
						className: "fy-btn primary",
						disabled: busy === "restart-qq",
						onClick: () => onChannelAction && onChannelAction("restart-qq"),
					}, busy === "restart-qq" ? "重启中…" : "重启 QQ"),
					h("button", {
						type: "button",
						className: "fy-btn",
						disabled: busy === "check:qq",
						onClick: () => onChannelAction && onChannelAction("check", "qq"),
					}, busy === "check:qq" ? "检测中…" : "重新检测")),
				qqQr && qqQr.dataUrl
					? h("div", { className: "fy-insp-qr-box" },
						h("img", { className: "fy-conn-qr fy-insp-qr", src: qqQr.dataUrl, alt: "QQ 登录二维码" }),
						h("div", { className: "fy-insp-qr-meta" },
							h("span", null, qqQr.expired ? "二维码已过期" : (qqQr.ageSec != null ? qqQr.ageSec + " 秒前生成" : "手机 QQ 扫码")),
							h(Tip, { label: "QQ 扫码说明", text: "使用手机 QQ 扫描此二维码完成网关登录；如已过期可点「重新检测」刷新。" })))
					: null);
		}

		if (ch.id === "wechat") {
			return h(react.Fragment, null,
				h("div", { className: "fy-insp-meta" },
					h("span", { className: "fy-chip fy-insp-chip" }, ch.summary || "未检测"),
					detailTip ? h(Tip, { label: "微信状态详情", text: detailTip }) : null),
				h("div", { className: "fy-insp-actions" },
					h("button", {
						type: "button",
						className: "fy-btn primary",
						disabled: busy === "restart-wechat",
						onClick: () => onChannelAction && onChannelAction("restart-wechat"),
					}, busy === "restart-wechat" ? "重启中…" : "重启微信"),
					h(Tip, { label: "微信说明", text: "重启微信通道进程以恢复收发心跳；回复节奏等精细参数位于「大肥鱼」设置页。" })));
		}

		if (ch.id === "esp32") {
			const devices = Array.isArray(esp.devices) ? esp.devices : [];
			const onlineCount = devices.length;
			const tokenSet = !!esp.tokenSet;
			const packs = Array.isArray(esp.packs) ? esp.packs : [];
			const okPacks = packs.filter((p) => p && p.ok);
			const firstPack = okPacks[0] || null;
			const firstDeviceId = devices[0] && devices[0].deviceId ? String(devices[0].deviceId) : undefined;
			const recent = Array.isArray(esp.recent) ? esp.recent.slice(-4) : [];
			const canPush = onlineCount > 0 && !!firstPack && busy !== "push-avatar";
			const pushTip = !firstPack
				? "尚未检测到可用形象包，请先构建可用形象资源后再推送。"
				: onlineCount === 0
					? "需要至少 1 台小智设备在线才能推送形象包，请先唤醒设备。"
					: ("推送「" + String(firstPack.name || firstPack.packId) + "」到在线设备；设备将重启两次完成写入。");

			return h(react.Fragment, null,
				h("div", { className: "fy-insp-esp-bar" },
					h("span", { className: "fy-chip fy-insp-chip" },
						h(StatusDot, { state: onlineCount > 0 ? "ok" : (esp.running ? "warn" : "off") }),
						"在线设备 ",
						h("b", null, String(onlineCount))),
					h("span", { className: "fy-chip fy-insp-chip", "data-token-set": tokenSet ? "1" : "0" },
						h(StatusDot, { state: tokenSet ? "ok" : "warn" }),
						tokenSet ? "Token 已配置" : "Token 未配置"),
					h("button", {
						type: "button",
						className: "fy-btn fy-insp-esp-chk",
						disabled: busy === "esp32-selfcheck",
						onClick: () => onChannelAction && onChannelAction("esp32-selfcheck"),
					}, busy === "esp32-selfcheck" ? "自检中…" : "自检")),
				h(LatencyWaterfall, { latency: esp.latency || null }),
				recent.length
					? h("div", { className: "fy-insp-chat", "aria-label": "最近语音对话" },
						recent.map((r, i) => {
							const role = r && r.role;
							const roleCls = role === "assistant" ? "assistant" : role === "user" ? "user" : "";
							const who = role === "assistant" ? "她" : role === "user" ? "用户" : String(role || "系统");
							return h("div", { className: "fy-bubble " + roleCls, key: i },
								h("b", null, who),
								short(r && r.text, 140));
						}))
					: h("div", { className: "fy-insp-empty-mini" }, "暂无语音对话记录"),
				h("div", { className: "fy-insp-avatar-bar" },
					h("span", { className: "fy-chip fy-insp-chip" },
						"形象包 ",
						h("b", null, String(okPacks.length)),
						firstPack && firstPack.name ? " · " + short(firstPack.name, 16) : ""),
					h("button", {
						type: "button",
						className: "fy-btn primary",
						disabled: !canPush,
						onClick: () => onPushAvatar && firstPack && onPushAvatar(firstPack.packId, firstDeviceId),
					}, busy === "push-avatar" ? "推送中…" : "推送形象"),
					h(Tip, { label: "推送形象说明", text: pushTip })),
				esp.lastError
					? h("div", { className: "fy-notice err fy-insp-err", role: "alert" }, short(esp.lastError, 120))
					: null);
		}

		return h("div", { className: "fy-insp-meta" },
			h("span", { className: "fy-chip fy-insp-chip" }, ch.summary || "未检测"),
			detailTip ? h(Tip, { label: "通道详情", text: detailTip }) : null);
	};

	return h("section", cardAttrs,
		h("div", { className: "fy-insp-head" },
			h("div", { className: "fy-insp-title" },
				h(StatusDot, { state: ch.state, tip: ch.detail || ch.summary || undefined, tipId: "fy-insp-dot-" + ch.id }),
				h("span", { className: "fy-insp-name" }, chLabel),
				ch.enabled === false ? h("span", { className: "fy-insp-off-tag" }, "已停用") : null),
			h("div", { className: "fy-insp-act" },
				h(Toggle, {
					on: ch.enabled !== false,
					name: "stage-" + ch.id,
					label: chLabel + " 通道开关",
					disabled: busy === ("plat:" + ch.id),
					onChange: (v) => onTogglePlatform && onTogglePlatform(ch.id, v),
				}),
				onToggleDoctor
					? h("button", {
						type: "button",
						className: "fy-btn fy-insp-doc-btn" + ((Number(doctor.blocker) || 0) > 0 ? " is-danger" : alertCount > 0 ? " is-warn" : ""),
						"aria-label": "打开诊断与快修",
						onClick: () => onToggleDoctor(true),
					}, alertCount > 0 ? ("诊断 " + alertCount) : "诊断")
					: null)),
		h("div", { className: "fy-insp-body" }, renderBody()));
}

__test.LatencyWaterfall = LatencyWaterfall;
__test.ChannelInspector = ChannelInspector;
