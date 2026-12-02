// ── 配置向导 · 第 4 步：启用 ──────────────────────────────────────────
// 复用父面板的 /platforms 开关（开关即持久）。启用后自动复测一次，
// 结果如实显示；服务刚起来时可能还没就绪，可点「重新测试」。
function WizardStepEnable(props) {
	const p = wizardPlatform(props.platform) || { label: props.platform || "" };
	return h("div", { className: "fy-wizard-body" },
		h("div", { className: "fy-wizard-tip" },
			props.platformOn
				? "这个平台的启用开关已经是开的；可以再点一次，确保服务按当前配置起来。"
				: "启用后开关保持开启，桌面端重启也不会关。"),
		h("div", { className: "fy-wizard-row" },
			h("button", {
				type: "button", className: "fy-btn primary",
				disabled: !!props.busy || !!props.enabled || !!props.blocked,
				title: props.blocked ? "先处理医生列出的阻断项" : undefined,
				onClick: props.onEnable,
			}, props.enabled ? "已启用" : (props.busy ? "启用中…" : "启用 " + p.label)),
			props.enabled || props.platformOn
				? h("button", { type: "button", className: "fy-btn", disabled: !!props.testBusy, onClick: props.onTest },
					props.testBusy ? "测试中…" : "重新测试")
				: null),
		props.test ? h("div", { className: "fy-wizard-test-note " + props.test.kind, role: "status", "aria-live": "polite" },
			"启用后测试：" + props.test.text) : null,
		props.note ? h("div", { className: "fy-wizard-note " + props.note.kind, role: "status", "aria-live": "polite" }, props.note.text) : null);
}

__test.WizardStepEnable = WizardStepEnable;
