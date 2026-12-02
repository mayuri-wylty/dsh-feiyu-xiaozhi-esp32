// ── 少量工具 ──────────────────────────────────────────────────────────
// 深合并镜像后端 /api/config 的语义：面板状态不再丢同节其它嵌套字段（刷新恢复原状的根因）
const section = (prev, patch) => {
	const deep = (b, o) => {
		const next = Object.assign({}, b && typeof b === "object" && !Array.isArray(b) ? b : {});
		for (const k of Object.keys(o || {})) {
			next[k] = o[k] && typeof o[k] === "object" && !Array.isArray(o[k]) ? deep(next[k], o[k]) : o[k];
		}
		return next;
	};
	return deep(prev, patch);
};
const short = (s, n) => {
	const t = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
	return t.length > n ? t.slice(0, n) + "…" : t;
};

// ── 记忆页数据面（T20）：只读 v2 视图 + 本地日期/相对时间 ──────────────
// 所有页面数据都走这里，MemoryPage 自己按 tab 首次进入才 fetch（不预拉）。
const memoryQuery = (view, params) => {
	const qs = new URLSearchParams();
	qs.set("view", String(view));
	for (const k of Object.keys(params || {})) {
		const v = params[k];
		if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
	}
	return "/memory/v2?" + qs.toString();
};
const memoryView = (view, params) => api(memoryQuery(view, params));

const pad2 = (n) => (n < 10 ? "0" : "") + n;
const localDayOf = (ts) => {
	const d = new Date(Number(ts) || Date.now());
	return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
};
const localMonthOf = (ts) => {
	const d = new Date(Number(ts) || Date.now());
	return d.getFullYear() + "-" + pad2(d.getMonth() + 1);
};
const clockOf = (ts) => {
	const n = Number(ts);
	if (!Number.isFinite(n) || n <= 0) return "";
	const d = new Date(n);
	return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
};
// 正数=未来（闹钟/复习），负数=过去（记忆）
const whenText = (ts) => {
	const n = Number(ts);
	if (!Number.isFinite(n) || n <= 0) return "—";
	const diff = n - Date.now();
	const abs = Math.abs(diff);
	const unit = abs < 60_000 ? [Math.max(1, Math.round(abs / 1000)), "秒"]
		: abs < 3600_000 ? [Math.round(abs / 60_000), "分钟"]
			: abs < 86400_000 ? [Math.round(abs / 3600_000), "小时"]
				: [Math.round(abs / 86400_000), "天"];
	return diff > 0 ? unit[0] + " " + unit[1] + "后" : unit[0] + " " + unit[1] + "前";
};
const localToday = () => localDayOf(Date.now());
const localMonth = () => localMonthOf(Date.now());
