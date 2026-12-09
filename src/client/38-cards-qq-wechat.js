// ===== QqCard =====
// 通道卡：卡头 = 名称 + 状态点 + 启用开关槽(toggle) + 动作槽(action)；top = 卡体顶部槽（连接状态行等，由 FeiyuSection 传入）；QQ 主动搭话并入本卡
function QqCard(props) {
	const { draft, setDraft, saveProactive } = props;
	const maxUnlimited = Number(draft.qqProactiveMax) === 0;

	return h(ChannelCard, { id: "fy-qq", title: "QQ", channel: "qq", enabled: props.enabled, wbGroup: "channels", bento: "half", state: props.state || "off", toggle: props.toggle, action: props.action },
		props.top || null,
		h(Field, { label: "主动搭话" },
			h(Toggle, {
				on: draft.qqProactive,
				name: "qqProactive",
				label: "QQ 主动搭话",
				onChange: (v) => { setDraft(Object.assign({}, draft, { qqProactive: v })); saveProactive({ enabled: v }, v ? "主动搭话已开" : "主动搭话已关"); },
			})),
		h(NumberField, {
			label: "每日上限", suffix: "条/天", value: draft.qqProactiveMax, unlimited: maxUnlimited,
			onUnlimited: (v) => {
				const n = v ? 0 : 3;
				setDraft(Object.assign({}, draft, { qqProactiveMax: n }));
				saveProactive({ dailyMax: n }, "主动搭话日上限已保存");
			},
			onCommit: (n) => {
				const v = Math.max(0, n);
				setDraft(Object.assign({}, draft, { qqProactiveMax: v }));
				saveProactive({ dailyMax: v }, "主动搭话日上限已保存");
			},
		}),
		h(NumberField, {
			label: "最小间隔", suffix: "分钟", value: draft.qqProactiveGap, dflt: 150,
			onCommit: (n) => {
				const v = Math.max(1, n || 150);   // 落盘值；draft 同步成它，输入框不再显示 0 而实际存 150
				setDraft(Object.assign({}, draft, { qqProactiveGap: v }));
				saveProactive({ minGapMin: v }, "两次搭话最小间隔已保存");
			},
		}));
}

// ===== WechatCard =====
// 通道卡（微信是 UI 自动化）：节奏档 / 合并窗口 / 上下文条数 / 智能判断
function WechatCard(props) {
	const { draft, setDraft, save } = props;

	return h(ChannelCard, { id: "fy-wechat", title: "微信", channel: "wechat", enabled: props.enabled, wbGroup: "channels", bento: "half", state: props.state || "off", toggle: props.toggle, action: props.action },
		props.top || null,
		h(Field, { label: "节奏档位" },
			h(Segmented, {
				options: [
					{ value: "calm", label: "很慢" },
					{ value: "natural", label: "稳" },
					{ value: "fast", label: "快" },
					{ value: "off", label: "秒回", danger: true },
				],
				value: draft.wxRhythm,
				onChange: (v) => {
					setDraft(Object.assign({}, draft, { wxRhythm: v }));
					save({ wechat: { rhythm: v } }, "微信节奏已切到 " + v);
				},
			})),
		h(NumberField, {
			label: "合并窗口", suffix: "秒", value: draft.wxMerge, dflt: 3, min: 0,
			onCommit: (n) => {
				setDraft(Object.assign({}, draft, { wxMerge: n }));
				save({ wechat: { merge_window_sec: n } }, "合并窗口已保存");
			},
		}),
		h(NumberField, {
			label: "上下文条数", suffix: "条", value: draft.wxContext, dflt: 12, min: 0,
			onCommit: (n) => {
				setDraft(Object.assign({}, draft, { wxContext: n }));
				save({ wechat: { context_n: n } }, "上下文条数已保存");
			},
		}),
		h(Field, { label: "自己判断该不该接" },
			h(Toggle, {
				on: draft.wxSkip,
				name: "smart_skip",
				label: "微信 自己判断该不该接",
				onChange: (v) => {
					setDraft(Object.assign({}, draft, { wxSkip: v }));
					save({ wechat: { smart_skip: v } }, v ? "智能判断已开" : "每条都回");
				},
			})));
}

// 测试注册表（见 00-shell.js）。
__test.QqCard = QqCard;
__test.WechatCard = WechatCard;
