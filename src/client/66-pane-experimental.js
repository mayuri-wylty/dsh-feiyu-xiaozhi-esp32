// ===== ExperimentalZone（T10）=====
// 高风险能力收进「实验」分组：唱歌/RVC、自我升级、自由上网、人格进化。
// 全部默认关闭；每次从关到开都要二次确认（文案写明风险）。关闭立刻落盘。
//
// 权限只有一处判定：tools/lib/config.mjs 的 selfUpgradeAllowed()（默认关）。
// 面板的「自我升级」开关写的就是它读的同一个字段 web.selfUpgrade.enabled，
// 提示词授权（persona.mjs）与执行闸门（web.mjs）都只调那个函数。
const EXP_ITEMS = [
	{
		key: "singOn", label: "唱歌 / RVC",
		risk: "用她的音色翻唱：需要本机 RVC / Python 环境，一首歌可能要几分钟并占满 CPU；生成的音频会发到主人 QQ。",
	},
	{
		key: "webSelfUp", label: "自我升级",
		risk: "她可以修改自己的代码。改前会自动备份，但改错仍可能让功能异常，需要你复核测试结果。",
	},
	{
		key: "webRoam", label: "自由上网",
		risk: "她会自行搜索、读网页、写东西，内容不受你控制。每次活动都写进上网日志，随时可以关掉。",
	},
	{
		key: "evoOn", label: "人格进化",
		risk: "她会定期复盘并改写「角色设定」里的自我迭代部分。改前自动存快照，但人设会随时间漂移。",
	},
];

// 唱歌/RVC 的入口（以前在「音色」卡里，默认开着）。只有解锁后才出现。
function SingAction(props) {
	const { busy, setBusy, flash } = props;
	return h(Field, { label: "唱歌 / RVC" },
		h("button", {
			className: "fy-btn", disabled: busy === "sing",
			onClick: async () => {
				setBusy("sing");
				try {
					const r = await api("/sing", { method: "POST", body: JSON.stringify({ theme: "白饭" }) });
					flash(r.ok ? "写词合成中，唱完发你 QQ 🎵" : "启动失败", !r.ok);
				} catch (e) { flash("唱歌失败：" + ((e && e.message) || e), true); }
				finally { setBusy(""); }
			},
		}, busy === "sing" ? "唱着呢…" : "唱一首"));
}

function ExperimentalZone(props) {
	const { draft, setDraft, save, setSvc, flash, busy, setBusy } = props;
	const { commitProps } = useSave({ save: save });
	const [pending, setPending] = useState("");   // 待二次确认的实验项（draft 键）

	const setKey = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }));
	const itemOf = (key) => EXP_ITEMS.find((x) => x.key === key) || { label: "", risk: "" };

	const applyOff = (key) => {
		setPending("");
		setKey(key, false);
		if (key === "singOn") { save({ qq: { sing: false } }, "唱歌已关"); return; }
		if (key === "webSelfUp") { save({ web: { selfUpgrade: { enabled: false } } }, "自我升级已关（只看只学不改）"); return; }
		if (key === "evoOn") { save({ personality: { evolve: { enabled: false } } }, "人格进化已关"); return; }
		if (key === "webRoam") {
			save({ web: { roam: { enabled: false } } }, "自由上网已关");
			(async () => {
				try {
					const r = await api("/services", { method: "POST", body: JSON.stringify({ target: "web-roam", action: "stop" }) });
					if (setSvc) setSvc(r.services || null);
				} catch (e) { if (flash) flash("自由上网服务操作失败：" + ((e && e.message) || e), true); }
			})();
		}
	};

	const applyOn = async (key) => {
		setPending("");
		setKey(key, true);
		if (key === "singOn") { await save({ qq: { sing: true } }, "唱歌已开：在实验区点「唱一首」试试"); return; }
		if (key === "webSelfUp") { await save({ web: { selfUpgrade: { enabled: true } } }, "自我升级已开：改代码前强制备份，改完强制测试+日志"); return; }
		if (key === "evoOn") { await save({ personality: { evolve: { enabled: true } } }, "人格进化已开：她定期复盘并更新自己的人设"); return; }
		if (key === "webRoam") {
			const ok = await save({ web: { roam: { enabled: true } } }, "自由上网已开");
			if (!ok) return;
			try {
				const r = await api("/services", { method: "POST", body: JSON.stringify({ target: "web-roam", action: "start" }) });
				if (setSvc) setSvc(r.services || null);
				if (flash) flash("她在网上了，去上网日志看她在干嘛");
			} catch (e) { if (flash) flash("自由上网服务操作失败：" + ((e && e.message) || e), true); }
		}
	};

	// 关 → 立刻落盘；开 → 先挂起，等确认。
	const onToggle = (key, on) => {
		if (!on) { applyOff(key); return; }
		setPending(key);
	};

	const pendingItem = pending ? itemOf(pending) : null;

	return h("section", Object.assign({
		className: "fy-card",
		id: "fy-card-experimental",
		"data-wb-group": "freedom",
		"data-bento": "half",
	}, spotlightProps()),
		h(DangerZone, { title: "实验功能" },
			EXP_ITEMS.map((it) => h(Field, { key: it.key, label: it.label },
				h(Tip, { label: it.label + " 风险说明", text: it.risk }),
				h(Toggle, {
					danger: true,
					on: !!draft[it.key],
					name: it.key,
					label: it.label,
					onChange: (v) => onToggle(it.key, v),
				}))),
			draft.webRoam ? h(Field, { label: "轮间休息", suffix: "分钟/轮", htmlFor: "fy-web-rest" },
				h("input", Object.assign({
					id: "fy-web-rest", type: "number", min: 1, max: 60, value: draft.webRestMin,
					onChange: (e) => setDraft(Object.assign({}, draft, { webRestMin: e.target.value })),
				}, commitProps("web.roam.restMin", "轮间休息已保存", { className: "fy-input fy-w-xs", parse: (v) => Math.max(1, Number(v) || 2) })))) : null,
			draft.evoOn ? h(Field, { label: "进化间隔", suffix: "天/次", htmlFor: "fy-evo-days" },
				h("input", Object.assign({
					id: "fy-evo-days", type: "number", min: 1, max: 30, value: draft.evoDays,
					onChange: (e) => setDraft(Object.assign({}, draft, { evoDays: e.target.value })),
				}, commitProps("personality.evolve.days", "进化间隔已保存", { className: "fy-input fy-w-xs", parse: (v) => Math.max(1, Number(v) || 2) })))) : null,
			draft.singOn ? h(SingAction, { busy: busy, setBusy: setBusy, flash: flash }) : null,
			pendingItem ? h("div", { className: "fy-exp-confirm", role: "group", "aria-label": "确认开启实验功能" },
				h("div", { className: "fy-exp-confirm-title" }, "确认开启「" + pendingItem.label + "」？"),
				h("div", { className: "fy-exp-confirm-risk" }, pendingItem.risk),
				h("div", { className: "fy-row" },
					h("button", { className: "fy-btn primary", onClick: () => applyOn(pending) }, "确认开启"),
					h("button", { className: "fy-btn", onClick: () => setPending("") }, "取消"))) : null));
}

// 测试注册表（见 00-shell.js）。
__test.EXP_ITEMS = EXP_ITEMS;
__test.ExperimentalZone = ExperimentalZone;
