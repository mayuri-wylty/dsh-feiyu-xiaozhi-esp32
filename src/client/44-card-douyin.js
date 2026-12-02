// ===== DouyinCard =====
function DouyinCard(props) {
	const { draft, setDraft, save, busy, startWatch, restartService, toggleFreeRoam } = props;
	const set = (o) => setDraft(Object.assign({}, draft, o));

	// 抖音
	return h(ChannelCard, { id: "fy-ch-douyin", title: "抖音", state: props.state || "off", toggle: props.toggle, action: props.action },
		props.top || null,
		h(Field, { label: "自主观看" },
			h("button", { className: "fy-btn primary", disabled: busy === "watch", onClick: startWatch },
				busy === "watch" ? "启动中…" : "开始看（10 分钟）")),
		h(Field, { label: "静默模式" },
			h(Toggle, {
				on: draft.douyinSilent,
				name: "douyinSilent",
				label: "抖音 静默模式",
				onChange: (v) => {
					set({ douyinSilent: v });
					save({ douyin: { watch: { silent: v } } }, v ? "已开启静默：刷/看/分享都无头后台跑" : "已关闭静默（有头，可看操作过程）");
				},
			})),
		h(Field, { label: "分享给主人" },
			h(Toggle, {
				on: draft.douyinShare,
				name: "douyinShare",
				label: "抖音 分享给主人",
				onChange: (v) => {
					set({ douyinShare: v });
					save({ douyin: { shareToOwner: v } }, v ? "已开启：看到有意思的视频会抖音私信发你" : "已关闭分享给主人");
				},
			})),
		h(NumberField, {
			label: "分享上限", suffix: "条/天", value: draft.douyinShareDaily, min: 0, max: 50, dflt: 5,
			unlimited: isZeroNum(draft.douyinShareDaily),
			onUnlimited: (on) => { set({ douyinShareDaily: on ? 0 : 5 }); save({ douyin: { shareDaily: on ? 0 : 5 } }, "每天分享上限已保存"); },
			onCommit: (n) => { set({ douyinShareDaily: n }); save({ douyin: { shareDaily: n } }, "每天分享上限已保存"); },
		}),
		h(Field, { label: "自主评论" },
			h(Toggle, {
				on: draft.douyinAutoComment,
				name: "douyinAutoComment",
				label: "抖音 自主评论",
				onChange: (v) => {
					set({ douyinAutoComment: v });
					save({ douyin: { autoComment: v } }, v ? "已开启：刷到也会以自学习人格发评论" : "已关闭自主评论");
				},
			})),
		h(Field, { label: "私信陪聊" },
			h(Toggle, {
				on: draft.douyinDm,
				name: "douyinDm",
				label: "抖音 私信陪聊",
				onChange: (v) => {
					set({ douyinDm: v });
					save({ douyin: { dm: { enabled: v } } }, v ? "私信陪聊已开启" : "私信陪聊已关闭");
					restartService("douyin-dm", v ? "start" : "stop");
				},
			})),
		h(NumberField, {
			label: "每次条数", suffix: "条/轮", value: draft.douyinCount, min: 0, max: 5, dflt: 2,
			unlimited: isZeroNum(draft.douyinCount),
			onUnlimited: (on) => { set({ douyinCount: on ? 0 : 2 }); save({ douyin: { maxPerRun: on ? 0 : 2 } }, "抖音条数已保存"); },
			onCommit: (n) => { set({ douyinCount: n }); save({ douyin: { maxPerRun: n } }, "抖音条数已保存"); },
		}),
		h(Group, { sub: true, title: "自由刷", defaultOpen: true },
			h(FreeBrowse, { platform: "douyin", draft: draft, setDraft: setDraft, save: save, toggleFreeRoam: toggleFreeRoam })),
		h(DangerZone, { title: "风控风险", summary: "已开 " + (draft.douyinAt ? 1 : 0) + "/1" },
			h(Field, { label: "评论带 @" },
				h(Toggle, {
					danger: true,
					on: draft.douyinAt,
					name: "douyinAt",
					label: "抖音 评论带 @",
					onChange: (v) => {
						set({ douyinAt: v });
						save({ douyin: { atMention: v } }, v ? "已开启评论 @（风控风险高）" : "已关闭评论 @（推荐，防风控）");
					},
				}))));
}

// 测试注册表（见 00-shell.js）。
__test.DouyinCard = DouyinCard;
