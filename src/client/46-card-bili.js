// ===== BiliCard =====
// 活人感·写通道：on/max = draft 键；path/maxPath = 配置路径（bilibili.*）；dflt = 空值时默认额度，与改前一致
const BILI_DYK = [
	{ label: "弹幕", on: "dykDanmaku", max: "dykDanmakuMax", suffix: "条/天", cap: 99, dflt: 5, path: ["danmaku", "enabled"], maxPath: ["danmaku", "dailyMax"], onMsg: "弹幕已开（看视频时会发）", offMsg: "弹幕已关", maxMsg: "弹幕日上限已保存" },
	{ label: "动态", on: "dykDyn", max: "dykDynMax", suffix: "条/天", cap: 99, dflt: 2, path: ["dynamic", "enabled"], maxPath: ["dynamic", "dailyMax"], onMsg: "动态已开（早晚各一条潜水日志）", offMsg: "动态已关", maxMsg: "动态日上限已保存" },
	{ label: "点赞", on: "dykLike", path: ["react", "like"], onMsg: "点赞已开（看过的视频顺手点）", offMsg: "点赞已关" },
	{ label: "投币", on: "dykCoin", max: "dykCoinMax", suffix: "枚/天", cap: 99, dflt: 1, danger: true, path: ["react", "coin"], maxPath: ["react", "coinDaily"], onMsg: "投币已开（评分≥17 才投）", offMsg: "投币已关", maxMsg: "投币日上限已保存" },
	{ label: "图片评论", on: "dykImg", max: "dykImgMax", suffix: "条/天", cap: 99, dflt: 2, path: ["imageComment", "enabled"], maxPath: ["imageComment", "dailyMax"], onMsg: "图片评论已开（贴纸→B站图床）", offMsg: "图片评论已关", maxMsg: "图片评论日上限已保存" },
	{ label: "回评论", on: "dykReplies", max: "dykRepliesMax", suffix: "条/天", cap: 999, dflt: 10, path: ["replies", "enabled"], maxPath: ["replies", "dailyMax"], onMsg: "回评论已开（有人回我就接话）", offMsg: "回评论已关", maxMsg: "回评日上限已保存" },
	{ label: "鱼圈社交", on: "dykFish", path: ["fishCircle", "enabled"], onMsg: "鱼圈已开（选题混入大肥鱼相关视频）", offMsg: "鱼圈已关" },
	{ label: "关注UP", on: "dykFollow", path: ["follow", "enabled"], onMsg: "关注已开（好UP自己关注）", offMsg: "关注已关" },
];
function biliPatch(pathArr, v) {
	let o = v;
	for (let i = pathArr.length - 1; i >= 0; i--) o = { [pathArr[i]]: o };
	return { bilibili: o };
}
function BiliCard(props) {
	const { draft, setDraft, save, busy, startBiliWatch, toggleFreeRoam } = props;
	const set = (o) => setDraft(Object.assign({}, draft, o));
	const dykOn = BILI_DYK.filter((d) => draft[d.on]).length;

	// B站
	return h(ChannelCard, { id: "fy-ch-bili", title: "B站", state: props.state || "off", toggle: props.toggle, action: props.action },
		props.top || null,
		h(Field, { label: "分享（@ 你）" },
			h(Toggle, {
				on: draft.shareOn,
				name: "share",
				label: "B站 分享（@ 你）",
				onChange: (v) => {
					set({ shareOn: v });
					save({ share: { enabled: v } }, v ? "分享已开启" : "分享已关闭");
				},
			})),
		h(NumberField, {
			label: "最低分", suffix: "分", value: draft.shareMinScore, min: 0, max: 20,
			onCommit: (n) => { set({ shareMinScore: n }); save({ share: { minScore: n } }, "分享门槛已保存"); },
		}),
		h(NumberField, {
			label: "每天分享上限", suffix: "次/天", value: draft.shareDaily, min: 0, max: 10, dflt: 0,
			unlimited: isZeroNum(draft.shareDaily),
			onUnlimited: (on) => { set({ shareDaily: on ? 0 : 3 }); save({ quota: { shareDaily: on ? 0 : 3 } }, "分享上限已保存"); },
			onCommit: (n) => { set({ shareDaily: n }); save({ quota: { shareDaily: n } }, "分享上限已保存"); },
		}),
		h(Field, { label: "静默自助刷" },
			h("button", { className: "fy-btn", disabled: busy === "biliwatch", onClick: startBiliWatch },
				busy === "biliwatch" ? "启动中…" : "静默刷一轮")),
		h(Group, { sub: true, title: "自由刷", defaultOpen: true },
			h(FreeBrowse, { platform: "bili", draft: draft, setDraft: setDraft, save: save, toggleFreeRoam: toggleFreeRoam })),
		h(DangerZone, { title: "活人感 · 写通道", summary: "已开 " + dykOn + "/" + BILI_DYK.length },
			BILI_DYK.map((d) => {
				const toggle = (v) => {
					set({ [d.on]: v });
					save(biliPatch(d.path, v), v ? d.onMsg : d.offMsg);
				};
				if (!d.max) {
					return h(Field, { key: d.on, label: d.label },
						h(Toggle, { on: draft[d.on], name: d.on, label: d.label, danger: d.danger, onChange: toggle }));
				}
				return h(QuotaRow, {
					key: d.on, label: d.label, toggleLabel: d.on, on: draft[d.on], danger: d.danger, onToggle: toggle,
					value: draft[d.max], suffix: d.suffix, max: d.cap, dflt: d.dflt,
					onCommit: (n) => { set({ [d.max]: n }); save(biliPatch(d.maxPath, n), d.maxMsg); },
				});
			})));
}

// 测试注册表（见 00-shell.js）。
__test.BiliCard = BiliCard;
