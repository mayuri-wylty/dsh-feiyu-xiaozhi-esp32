// ===== FreedomZone =====
// part: "schedule"（作息，在「平台」分组）| "freedom"（完全自由 + 自由上网 / 自我升级 / 人格进化，整体放进红色 DangerZone）。
function FreedomZone(props) {
	const { draft, setDraft, save, busy, setSvc, flash, commitNight, genReport, genReview, report } = props;
	const { commitProps } = useSave({ save: save });

	if (props.part === "schedule") {
		// 作息（B站和抖音共用的生物钟窗口）
		return h(Card, { title: "作息" },
			h(Field, { label: "醒来窗口", htmlFor: "fy-night-start" },
				h("input", {
					id: "fy-night-start", className: "fy-input fy-w-sm", value: draft.nightStart, placeholder: "20:00",
					onChange: (e) => setDraft(Object.assign({}, draft, { nightStart: e.target.value })),
					onBlur: commitNight,
				}),
				h("span", { className: "fy-suffix" }, "→"),
				h("input", {
					id: "fy-night-end", className: "fy-input fy-w-sm", value: draft.nightEnd, placeholder: "24:00",
					"aria-label": "醒来窗口结束",
					onChange: (e) => setDraft(Object.assign({}, draft, { nightEnd: e.target.value })),
					onBlur: commitNight,
				})),
			h(Field, { label: "醒来次数", suffix: "次", htmlFor: "fy-night-wakes" },
				h("input", {
					id: "fy-night-wakes", className: "fy-input fy-w-sm", type: "number", min: 1, max: 5, value: draft.nightWakes,
					onChange: (e) => setDraft(Object.assign({}, draft, { nightWakes: e.target.value })),
					onBlur: commitNight,
				})),
			h(Field, { label: "观看日报", htmlFor: "fy-report-btn" },
				h("button", { id: "fy-report-btn", className: "fy-btn", disabled: busy === "report", onClick: genReport },
					busy === "report" ? "生成中…" : "生成今日日报")),
			h(Field, { label: "复盘日记", htmlFor: "fy-review-btn" },
				h("button", { id: "fy-review-btn", className: "fy-btn", disabled: busy === "review", onClick: genReview },
					busy === "review" ? "生成中…" : "写今日复盘")),
			report ? h("pre", { className: "fy-report" }, report) : null);
	}

	return h("section", { className: "fy-card" },
		h(DangerZone, { title: "完全自由与进化" },
			// 完全自由（总开关）：自由上网进程 + B站自由刷自动拉起
			h(Field, { label: "完全自由" },
				h(Toggle, {
					danger: true,
					on: draft.freedomOn,
					name: "freedomOn",
					label: "完全自由",
					onChange: async (v) => {
						setDraft(Object.assign({}, draft, { freedomOn: v }));
						const ok = await save({ freedom: { enabled: v } }, v ? "完全自由已开：世界是她的了" : "完全自由已关");
						if (!ok) return;
						// 两个服务各自独立起停：以前第一个抛错就跳过第二个 → 配置已开、进程没起
						const errs = [];
						for (const body of [{ target: "web-roam", action: v ? "start" : "stop" },
							{ target: "free-roam", platform: "bilibili", action: v ? "start" : "stop" }]) {
							try {
								const r = await api("/services", { method: "POST", body: JSON.stringify(body) });
								setSvc(r.services || null);
							} catch (e) { errs.push(body.target + "：" + ((e && e.message) || e)); }
						}
						flash(errs.length ? "服务操作有失败：" + errs.join("；")
							: (v ? "已放她出去：自由上网+B站自由刷在跑，会话按她的意愿被唤醒" : "已收回：自由上网和 B站自由刷已停"), errs.length > 0);
					},
				})),

			// 自由上网
			h(Field, { label: "自由上网" },
				h(Toggle, {
					danger: true,
					on: draft.webRoam,
					name: "webRoam",
					label: "自由上网",
					onChange: async (v) => {
						setDraft(Object.assign({}, draft, { webRoam: v }));
						const ok = await save({ web: { roam: { enabled: v } } }, v ? "自由上网已开" : "自由上网已关");
						if (ok) {
							try {
								const r = await api("/services", { method: "POST", body: JSON.stringify({ target: "web-roam", action: v ? "start" : "stop" }) });
								setSvc(r.services || null);
								flash(v ? "她在网上了，去 web-log.md 看她在干嘛" : "自由上网已停");
							} catch (e) { flash("自由上网服务操作失败：" + ((e && e.message) || e), true); }
						}
					},
				})),
			h(Field, { label: "轮间休息", suffix: "分钟/轮", htmlFor: "fy-web-rest" },
				h("input", Object.assign({
					id: "fy-web-rest", type: "number", min: 1, max: 60, value: draft.webRestMin,
					onChange: (e) => setDraft(Object.assign({}, draft, { webRestMin: e.target.value })),
				}, commitProps("web.roam.restMin", "轮间休息已保存", { className: "fy-input fy-w-xs", parse: (v) => Math.max(1, Number(v) || 2) })))),

			// 自我升级
			h(Field, { label: "自我升级" },
				h(Toggle, {
					danger: true,
					on: draft.webSelfUp,
					name: "webSelfUp",
					label: "自我升级",
					onChange: (v) => { setDraft(Object.assign({}, draft, { webSelfUp: v })); save({ web: { selfUpgrade: { enabled: v } } }, v ? "自我升级已开：改代码前强制备份，改完强制测试+日志" : "自我升级已关（只看只学不改）"); },
				})),

			// 人格进化
			h(Field, { label: "人格进化" },
				h(Toggle, {
					danger: true,
					on: draft.evoOn,
					name: "evoOn",
					label: "人格进化",
					onChange: (v) => { setDraft(Object.assign({}, draft, { evoOn: v })); save({ personality: { evolve: { enabled: v } } }, v ? "人格进化已开：她定期复盘并更新自己的人设" : "人格进化已关"); },
				})),
			h(Field, { label: "进化间隔", suffix: "天/次", htmlFor: "fy-evo-days" },
				h("input", Object.assign({
					id: "fy-evo-days", type: "number", min: 1, max: 30, value: draft.evoDays,
					onChange: (e) => setDraft(Object.assign({}, draft, { evoDays: e.target.value })),
				}, commitProps("personality.evolve.days", "进化间隔已保存", { className: "fy-input fy-w-xs", parse: (v) => Math.max(1, Number(v) || 2) }))))));
}

// 测试注册表（见 00-shell.js）。
__test.FreedomZone = FreedomZone;
