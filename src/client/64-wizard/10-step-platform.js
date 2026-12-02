// ── 配置向导 · 第 1 步：选平台 ────────────────────────────────────────
// 平台卡片显示当前启用状态与该平台的阻断项数量；选中的卡片高亮。
function WizardStepPlatform(props) {
	const counts = props.blockerCounts && typeof props.blockerCounts === "object" ? props.blockerCounts : {};
	return h("div", { className: "fy-wizard-body" },
		h("div", { className: "fy-wizard-tip" }, "选一个平台开始。已经配好的平台也可以重走一遍检查。"),
		h("div", { className: "fy-wizard-grid" },
			WIZARD_PLATFORMS.map((p) => {
				const on = !(props.platforms && props.platforms[p.key] === false);
				const n = Number(counts[p.key] || 0);
				return h("button", {
					type: "button", key: p.key, "data-platform": p.key,
					className: "fy-wizard-plat" + (props.platform === p.key ? " on" : ""),
					"aria-pressed": props.platform === p.key ? "true" : "false",
					onClick: () => props.onSelect(p.key),
				},
					h("span", { className: "fy-wizard-plat-name" }, p.label,
						h("span", { className: "fy-wizard-plat-state" + (on ? " on" : "") }, on ? "已启用" : "未启用")),
					h("span", { className: "fy-wizard-plat-need" }, "需要：" + p.need),
					n ? h("span", { className: "fy-wizard-plat-badge" }, "阻断 " + n) : null);
			})));
}

__test.WizardStepPlatform = WizardStepPlatform;
