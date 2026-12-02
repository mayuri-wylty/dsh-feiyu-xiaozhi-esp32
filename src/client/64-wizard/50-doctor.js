// ── 配置向导：医生条目列表（每步共用）────────────────────────────────
// 只负责展示与触发；成不成由父组件的重新 GET /api/doctor 决定（见 62-pane-wizard.js）。
const WIZARD_SEV_LABEL = { blocker: "阻断", warn: "注意", info: "提示" };

function wizardSevOf(entry) {
	const s = entry && entry.severity;
	return s === "blocker" || s === "warn" || s === "info" ? s : "warn";
}

function WizardDoctor(props) {
	const entries = Array.isArray(props.entries) ? props.entries : [];
	const counts = { blocker: 0, warn: 0, info: 0 };
	for (const e of entries) counts[wizardSevOf(e)] += 1;
	const fixable = Array.isArray(props.fixable) ? props.fixable : [];
	const notes = props.notes && typeof props.notes === "object" ? props.notes : {};
	const checkedAt = clockOf(props.checkedAt);

	return h("div", { className: "fy-wizard-doctor", "data-count": entries.length },
		h("div", { className: "fy-wizard-doc-head" },
			h("span", { className: "fy-wizard-doc-title" }, "医生 · 相关待处理项"),
			entries.length
				? h("span", { className: "fy-wizard-doc-counts" },
					"阻断 " + counts.blocker + " · 注意 " + counts.warn + " · 提示 " + counts.info)
				: null,
			checkedAt ? h("span", { className: "fy-wizard-doc-checked", title: "诊断清单的生成时间" }, "检查于 " + checkedAt) : null,
			h("button", {
				type: "button", className: "fy-btn fy-icon-btn", title: "重新检查", "aria-label": "重新检查向导里的诊断项",
				disabled: !!props.loading, onClick: props.onReload,
			}, "↻")),
		props.loading && !entries.length ? h("div", { className: "fy-wizard-doc-empty" }, "正在检查…") : null,
		props.err ? h("div", { className: "fy-wizard-note err", role: "status" }, "诊断清单读取失败：" + props.err) : null,
		!props.loading && !props.err && !entries.length
			? h("div", { className: "fy-wizard-doc-ok" }, "没有与本步相关的待处理项")
			: null,
		entries.map((e) => {
			const sev = wizardSevOf(e);
			const fx = e.fix && typeof e.fix === "object" ? e.fix : null;
			const canFix = !!(fx && (fx.kind === "auto" || fx.kind === "elevated") && fixable.indexOf(e.id) >= 0);
			const note = notes[e.id];
			return h("div", { className: "fy-wizard-doc-item", key: e.id, "data-id": e.id, "data-sev": sev },
				h("div", { className: "fy-wizard-doc-item-head" },
					h("span", { className: "fy-wizard-sev sev-" + sev }, WIZARD_SEV_LABEL[sev]),
					h("span", { className: "fy-wizard-doc-item-title" }, String(e.title || e.id)),
					e.stale === true
						? h("span", { className: "fy-wizard-stale", title: "来自落盘产物（如体检报告），不是此刻的探测结果" }, "落盘报告")
						: null,
					canFix
						? h("button", {
							type: "button", className: "fy-btn fy-wizard-fix", disabled: !!props.busyId,
							title: String(fx.why || ""),
							onClick: () => props.onFix(e.id),
						}, props.busyId === e.id ? "修复中…" : String(fx.label || "一键修复"))
						: fx
							? h("span", { className: "fy-wizard-manual", title: String(fx.why || "") }, "需手动：" + String(fx.label || "处理"))
							: null),
				e.detail ? h("div", { className: "fy-wizard-doc-detail" }, String(e.detail)) : null,
				note ? h("div", { className: "fy-wizard-note " + note.kind, role: "status", "aria-live": "polite" }, note.text) : null);
		}),
		props.note ? h("div", { className: "fy-wizard-note " + props.note.kind, role: "status", "aria-live": "polite" }, props.note.text) : null);
}

__test.WizardDoctor = WizardDoctor;
__test.wizardSevOf = wizardSevOf;
