// ===== StatusBar =====
// 单行状态条（置顶）：5 个通道状态点（取自 deriveConnections，点击滚到对应通道卡）｜ 右端：干跑总闸 演练|真发 + 体检。
// 体检明细（fy-check）紧贴状态条下方。原「运行状态」卡的其余统计压成状态条的 title 提示。
// 点状态点优先走 props.onJump(anchorId)：由面板负责先把分类坞切回「全部」再滚动 + 脉冲高亮
// （否则按分类过滤时目标卡是 display:none，点了没反应）；没传 onJump 才退回直接 scrollIntoView。
const CHANNEL_ANCHORS = { bilibili: "fy-ch-bili", douyin: "fy-ch-douyin", qq: "fy-qq", wechat: "fy-wechat", esp32: "fy-esp32" };
const BAR_LABELS = { esp32: "小智ESP32" };
function StatusBar(props) {
	const { raw, platforms, status, selftest, busy, runSelftest, save, setStatus, refresh, errs } = props;
	const rows = deriveConnections(raw || {}, platforms);
	// status 还没读到 = 无选中态（中性），不能把「没读到」显示成红色「真发」
	const dryRun = status ? !!status.dryRun : null;
	const mood = (status && status.mood) || { value: 0, hunger: 0 };
	const info = status
		? "生物钟 " + (status.scheduler && status.scheduler.ok ? "运行中" : "停着")
			+ " · 今日评论 " + (status.commentsToday || 0) + " 条"
			+ " · 今日分享 " + (status.sharesToday || 0) + "/" + (status.sharesMax || 0)
			+ " · 情绪 " + mood.value + " · 饿 " + mood.hunger
			+ " · 唱歌音色 " + (status.rvcVoice || "未训（RVC）")
		: undefined;
	const jump = (id) => {
		const anchor = CHANNEL_ANCHORS[id];
		if (!anchor) return;
		if (typeof props.onJump === "function") { props.onJump(anchor); return; }
		if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
		const el = document.getElementById(anchor);
		if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
	};

	return h(react.Fragment, null,
		h("div", Object.assign({ className: "fy-statusbar", title: info, "data-wb-group": "always", "data-bento": "full" }, spotlightProps()),
			h("div", { className: "fy-sb-dots" },
				rows.map((r) => h("button", {
					type: "button", className: "fy-sb-dot", key: r.id, "data-conn": r.id, title: r.summary,
					onClick: () => jump(r.id),
				}, h(StatusDot, { state: r.state }), BAR_LABELS[r.id] || r.label))),
			h("div", { className: "fy-sb-right", title: "演练 = 只打印不发送（她照常思考、算分、写日记）；真发 = 真的发出去。douyin.dryRun 只管抖音，与这个总闸无关。" },
				// 干跑总闸：改它以前只能手动编辑 feiyu.config.json
				h(Segmented, {
					options: [{ value: true, label: "演练" }, { value: false, label: "真发", danger: true }],
					value: dryRun,
					onChange: async (v) => {
						const ok = await save({ guard: { dryRun: v } }, v ? "已切干跑：所有对外动作只演练不发送" : "已切真发：弹幕/动态/点赞/评论/群聊/说说/音频都会真的发出去");
						if (ok) setStatus((prev) => Object.assign({}, prev || {}, { dryRun: v }));
					},
				}),
				errs && errs.length ? h(StatusDot, { state: "off", title: errs.join("；") }) : null,
				h("button", { type: "button", className: "fy-btn fy-icon-btn", title: "刷新", "aria-label": "刷新", onClick: refresh }, "↻"),
				h("button", { className: "fy-btn" + (busy === "selftest" ? " fy-selftest-busy" : ""), onClick: runSelftest, disabled: busy === "selftest" },
					busy === "selftest" ? "体检中…" : "体检"))),
		selftest ? h("div", { className: "fy-check", "data-wb-group": "always", "data-bento": "full" },
			(selftest.items || []).map((it, i) => h("div", { key: i },
				h("span", { className: it.ok ? "ok" : "no" }, it.ok ? "✓ " : "✗ "),
				it.name,
				it.detail ? h("span", { className: "fy-tag", style: { marginLeft: 6 } }, short(it.detail, 60)) : null))) : null);
}

// 测试注册表（见 00-shell.js）。
__test.StatusBar = StatusBar;
__test.CHANNEL_ANCHORS = CHANNEL_ANCHORS;
