// ===== PendingPanel =====
// 首屏「待处理」清单：数据只来自 GET /api/doctor（T05 诊断注册表）。
// 这里不新造状态：severity / title / detail / stale / fix 全部原样来自探针；
// 面板只负责展示、触发修复，并把 POST /api/doctor/fix 的结果如实说出来。
//
// 修复按钮只是 UI 骨架（完整向导是 T08）：
//   200 verified → 重新拉清单（条目应消失）
//   202 pending  → 提示在等 UAC，条目保留
//   400          → 请求不对（未知 id / 前置条件不满足）
//   409          → 执行了但重探没翻转，用响应里的 entry 更新这条的说明

const SEV_LABEL = { blocker: "阻断", warn: "注意", info: "提示" };

// 条目 severity 只认三档；其它值按 warn 处理（与 lib/doctor/index.js 的归一化一致）
function sevOf(entry) {
	const s = entry && entry.severity;
	return s === "blocker" || s === "warn" || s === "info" ? s : "warn";
}

// POST /api/doctor/fix：HTTP 状态本身就是结果，不能只靠 api() 抛出的 message
// （409 的响应体里带着更新后的 entry，抛错会把它丢掉）。返回 {status, data}；网络错误 status=0。
async function postDoctorFix(id) {
	let r;
	try {
		r = await fetch(API + "/doctor/fix", {
			method: "POST",
			cache: "no-store",
			credentials: "same-origin",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ id: id }),
		});
	} catch (e) {
		return { status: 0, data: { error: String((e && e.message) || e) } };
	}
	let text = "";
	try {
		text = await r.text();
	} catch (e) {
		return { status: r.status, data: { error: String((e && e.message) || e) } };
	}
	let data = {};
	if (text) {
		try { data = JSON.parse(text); } catch { data = { error: "非 JSON 响应：" + short(text, 120) }; }
	}
	return { status: r.status, data: data && typeof data === "object" ? data : {} };
}

// 把一次修复响应翻译成面板回执（纯函数，__test 直接断言）。
// 返回 {kind: ok|pending|manual|err, text, entry}；entry 只在需要就地更新时非空。
function fixReceipt(status, data) {
	const d = data && typeof data === "object" ? data : {};
	const fix = d.fix && typeof d.fix === "object" ? d.fix : {};
	const entry = d.entry && typeof d.entry === "object" ? d.entry : null;
	if (status === 202 || d.pending === true) {
		return {
			kind: "pending",
			text: String(d.error || fix.pendingNote || "已请求提权，请在系统弹窗里点「是」，然后重新检查"),
			entry: entry,
		};
	}
	if (status === 200 && (d.manual === true || d.code === "E_MANUAL_FIX")) {
		return {
			kind: "manual",
			text: "需要手动处理：" + String(fix.why || fix.label || d.error || "这一步得人来做"),
			entry: entry,
		};
	}
	if (status === 200 && d.verified === true) {
		return { kind: "ok", text: "已修复，重新探测通过", entry: null };
	}
	if (status === 400) {
		return {
			kind: "err",
			text: "无法修复：" + String(d.error || "请求不合法（未知 id 或前置条件不满足）"),
			entry: entry,
		};
	}
	if (status === 409) {
		return {
			kind: "err",
			text: String(d.error || "修复已执行，但重新探测后问题仍在"),
			entry: entry,
		};
	}
	if (status === 0) {
		return { kind: "err", text: "修复请求失败：" + String(d.error || "网络错误"), entry: null };
	}
	return {
		kind: "err",
		text: String(d.error || ("修复失败（HTTP " + status + "）")),
		entry: entry,
	};
}

function PendingPanel(props) {
	const [snap, setSnap] = useState(null);
	const [err, setErr] = useState("");
	const [busy, setBusy] = useState("");
	const [note, setNote] = useState(null);       // 最近一次修复回执：{id, kind, text}
	const [patched, setPatched] = useState({});   // 409 返回的新 entry：id → entry
	const alive = useRef(true);
	const seq = useRef(0);   // 刷新序号：只认最后一次请求的结果，防两次刷新乱序覆盖

	const load = useCallback(async () => {
		const my = ++seq.current;
		try {
			// allowNotOk：有 blocker 时后端回 200 {ok:false, entries, counts}。
			// 不放行的话 api() 会把「有待处理项」当成请求失败，面板只剩错误行。
			const j = await api("/doctor", undefined, { allowNotOk: true });
			if (!alive.current || my !== seq.current) return;
			setSnap(j && typeof j === "object" ? j : {});
			setPatched({});
			setErr("");
		} catch (e) {
			if (!alive.current || my !== seq.current) return;
			setErr(String((e && e.message) || e));
		}
	}, []);

	// refreshKey 由状态条的「↻」递增，让一次刷新同时覆盖状态点与待处理清单
	useEffect(() => {
		alive.current = true;
		load();
		return () => { alive.current = false; };
	}, [load, props.refreshKey]);

	const fix = async (id) => {
		setBusy(id);
		setNote(null);
		const r = await postDoctorFix(id);
		const receipt = fixReceipt(r.status, r.data);
		setBusy("");
		setNote({ id: id, kind: receipt.kind, text: receipt.text });
		if (receipt.kind === "ok") {
			await load();
			if (props.onFixed) props.onFixed();
		} else if (receipt.entry) {
			const key = receipt.entry.id || id;
			setPatched((prev) => Object.assign({}, prev, { [key]: receipt.entry }));
		}
	};

	const raw = snap && Array.isArray(snap.entries)
		? snap.entries.filter((e) => e && typeof e === "object" && e.id)
		: [];
	const entries = raw.map((e) => (patched[e.id] ? patched[e.id] : e));
	const counts = { blocker: 0, warn: 0, info: 0 };
	for (const e of entries) counts[sevOf(e)] += 1;
	const fixable = snap && Array.isArray(snap.fixable) ? snap.fixable : [];
	const checkedAt = snap ? clockOf(snap.checkedAt) : "";
	const loading = !snap && !err;
	const state = err ? "error" : loading ? "loading" : entries.length ? "issues" : "clear";

	return h("section", Object.assign({
		className: "fy-pending" + (state === "clear" ? " fy-pending-calm" : ""),
		"data-doctor": state,
		"data-wb-group": "always",
		"data-bento": "full",
	}, spotlightProps()),
		h("div", { className: "fy-pending-head" },
			h("div", { className: "fy-pending-title" }, "待处理",
				entries.length
					? h("span", { className: "fy-pending-counts" },
						"阻断 " + counts.blocker + " · 注意 " + counts.warn + " · 提示 " + counts.info)
					: null),
			h("div", { className: "fy-pending-act" },
				checkedAt ? h("span", { className: "fy-pending-checked", title: "诊断清单的生成时间" }, "检查于 " + checkedAt) : null,
				h("button", {
					type: "button", className: "fy-btn fy-icon-btn", title: "重新检查", "aria-label": "重新检查待处理项",
					onClick: load,
				}, "↻"))),
		loading ? h("div", { className: "fy-pending-empty" }, "正在检查…") : null,
		err ? h("div", { className: "fy-pending-note err", role: "status" }, "待处理清单读取失败：" + err) : null,
		!loading && !err && entries.length === 0 ? h("div", { className: "fy-pending-ok" }, "一切正常") : null,
		entries.map((e) => {
			const sev = sevOf(e);
			const fx = e && e.fix && typeof e.fix === "object" ? e.fix : null;
			const canFix = !!(fx && (fx.kind === "auto" || fx.kind === "elevated") && fixable.indexOf(e.id) >= 0);
			const n = note && note.id === e.id ? note : null;
			return h("div", { className: "fy-pending-item", key: e.id, "data-id": e.id, "data-sev": sev },
				h("div", { className: "fy-pending-item-head" },
					h("span", { className: "fy-pending-sev sev-" + sev }, SEV_LABEL[sev]),
					h("span", { className: "fy-pending-item-title" }, String(e.title || e.id)),
					e.stale === true
						? h("span", { className: "fy-pending-stale", title: "这条来自落盘产物（如体检报告），不是此刻的探测结果；具体时间见说明" }, "落盘报告")
						: null,
					e.source ? h("span", { className: "fy-pending-src" }, String(e.source)) : null,
					canFix
						? h("button", {
							type: "button", className: "fy-btn fy-pending-fix", disabled: !!busy,
							title: String(fx.why || ""),
							onClick: () => fix(e.id),
						}, busy === e.id ? "修复中…" : String(fx.label || "一键修复"))
						: fx
							? h("span", { className: "fy-pending-manual", title: String(fx.why || "") }, "需手动：" + String(fx.label || "处理"))
							: null),
				e.detail ? h("div", { className: "fy-pending-detail" }, String(e.detail)) : null,
				n ? h("div", { className: "fy-pending-note " + n.kind, role: "status", "aria-live": "polite" }, n.text) : null);
		}),
		snap && Array.isArray(snap.probeErrors) && snap.probeErrors.length
			? h("div", {
				className: "fy-pending-probe-err",
				title: snap.probeErrors.map((p) => String((p && p.probe) || "?") + "：" + String((p && p.error) || "")).join("\n"),
			}, "有 " + snap.probeErrors.length + " 项诊断执行失败，清单可能不完整")
			: null);
}

// 测试注册表（见 00-shell.js）。
__test.PendingPanel = PendingPanel;
__test.postDoctorFix = postDoctorFix;
__test.fixReceipt = fixReceipt;
__test.sevOf = sevOf;
