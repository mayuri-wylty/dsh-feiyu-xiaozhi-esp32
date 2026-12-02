// ── 配置向导 · 第 3 步：测试 ──────────────────────────────────────────
// 测试结果只来自一次真实请求（/connections/check 或实时快照）。
// 失败不重置向导：父组件保留平台、表单与已保存的配置。
function WizardStepTest(props) {
	const t = props.test;
	const off = props.platformOn === false;
	return h("div", { className: "fy-wizard-body" },
		h("div", { className: "fy-wizard-row" },
			h("button", {
				type: "button", className: "fy-btn primary", disabled: !!props.busy,
				onClick: props.onTest,
			}, props.busy ? "测试中…" : "测试连接"),
			h("span", { className: "fy-wizard-tip" }, wizardTestHint(props.platform))),
		off
			? h("div", { className: "fy-wizard-tip" }, "这个平台的启用开关还关着：现在测试会跳过，启用后自动复测。")
			: null,
		t ? h("div", { className: "fy-wizard-test-note " + t.kind, role: "status", "aria-live": "polite" }, t.text) : null);
}

__test.WizardStepTest = WizardStepTest;
