// ── 连接中心（契约：docs/2026-11-12-connection-center-contract.md）─────────
const CONN_API = {
	list: "/connections",
	check: "/connections/check",
	qrcode: "/qq/qrcode",
	douyinLogin: "/douyin/login",
	cookie: "/cookie",
};
const CONN_LABELS = { bilibili: "B站", douyin: "抖音", qq: "QQ", wechat: "微信", esp32: "ESP32" };

// 纯函数：契约 GET /connections → 每平台一行摘要。loggedIn:null = 未探测（unknown），不是未登录。
// platforms（可选）= 面板上的平台开关；ESP32 的开关态以它为准（连接接口里的 esp32.enabled 只作旧配置兜底）。
function deriveConnections(raw, platforms) {
	const r = raw && typeof raw === "object" ? raw : {};
	const row = (id, state, summary) => ({ id: id, label: CONN_LABELS[id], state: state, summary: summary });
	const out = [];

	const b = r.bilibili || {};
	if (b.loggedIn === true) out.push(row("bilibili", "ok", "已登录" + (b.name ? "：" + b.name : "") + (b.mid ? "（" + b.mid + "）" : "")));
	else if (b.loggedIn === false) out.push(row("bilibili", "warn", "未登录或 cookie 失效" + (b.error ? "：" + b.error : "")));
	else out.push(row("bilibili", "unknown", "未检测" + (b.configured === false ? "（还没填 cookie）" : "")));

	const d = r.douyin || {};
	const dl = d.login || {};
	if (dl.state === "waiting") out.push(row("douyin", "warn", "等待扫码登录"));
	else if (d.loggedIn === true) out.push(row("douyin", "ok", "已登录" + (d.nickname ? "：" + d.nickname : "")));
	else if (d.loggedIn === false) {
		const why = d.error || (dl.state === "error" ? dl.error : "");
		out.push(row("douyin", d.configured && why ? "warn" : "off", "未登录" + (why ? "：" + why : "")));
	} else out.push(row("douyin", "unknown", "未检测"));

	// 整段缺失（/connections 还没返回或读失败）= 未探测，灰点，不是「网关未启动 / 未运行」
	const q = r.qq || {};
	if (!r.qq) out.push(row("qq", "unknown", "未检测"));
	else if (!(q.gateway && q.gateway.ok)) out.push(row("qq", "off", "网关未启动"));
	else if (q.loggedIn === true) out.push(row("qq", "ok", "已登录：" + (q.nickname || "") + (q.uin ? "（" + q.uin + "）" : "")));
	else if (q.loggedIn === false) out.push(row("qq", "warn", "网关在线但未登录" + (q.error ? "：" + q.error : "")));
	else out.push(row("qq", "unknown", "未检测"));

	const w = r.wechat || {};
	out.push(!r.wechat ? row("wechat", "unknown", "未检测") : w.alive ? row("wechat", "ok", "运行中") : row("wechat", "off", "未运行"));

	// ESP32：开关态读 platforms.esp32（面板自己的开关），「没在跑」只进状态点的 title
	const e = r.esp32 || {};
	const espOn = platforms && typeof platforms.esp32 === "boolean" ? platforms.esp32 : e.enabled !== false;
	if (espOn === false) out.push(row("esp32", "off", "网关已停"));
	else if (e.running === true) out.push(row("esp32", "ok", "通道运行中" + (Array.isArray(e.devices) ? "，在线设备 " + e.devices.length : "")));
	else if (e.running === false || e.enabled !== undefined) out.push(row("esp32", "warn", "未运行"));
	else out.push(row("esp32", "unknown", "未检测"));
	return out;
}

// 抖音扫码登录状态机：start 后每 2s GET，ok/timeout/error 即停；stop()（卸载）即停。
// 依赖全部注入，纯逻辑可独立测试。
function createLoginFlow(opts) {
	const call = opts.call, onState = opts.onState;
	const schedule = opts.schedule || setTimeout, clear = opts.clear || clearTimeout;
	const intervalMs = opts.intervalMs || 2000;
	let timer = null, dead = false, gen = 0;
	const halt = () => { gen++; if (timer != null) { clear(timer); timer = null; } };
	const errState = (e) => ({ state: "error", error: (e && e.message) || String(e) });
	const arm = (g) => {
		timer = schedule(async () => {
			timer = null;
			if (dead || g !== gen) return;
			let r;
			try { r = await call(CONN_API.douyinLogin); } catch (e) { r = errState(e); }
			if (dead || g !== gen) return;
			onState(r);
			if (r.state === "waiting") arm(g);
		}, intervalMs);
	};
	return {
		watch() { if (dead) return; halt(); arm(gen); },
		async start() {
			if (dead) return;
			halt();
			const g = gen;
			let r;
			try { r = await call(CONN_API.douyinLogin, { method: "POST", body: JSON.stringify({ action: "start" }) }); } catch (e) { r = errState(e); }
			if (dead || g !== gen) return;
			onState(r);
			if (r.state === "waiting") arm(g);
		},
		async cancel() {
			halt();
			let r;
			try { r = await call(CONN_API.douyinLogin, { method: "POST", body: JSON.stringify({ action: "cancel" }) }); } catch (e) { r = errState(e); }
			if (!dead) onState(r);
		},
		stop() { dead = true; halt(); },
	};
}

// 连接状态 + 抖音扫码登录流程 + B站 cookie 表单：状态由 FeiyuSection 持有（原 ConnectionCenter 的 state/回调整体上提，逻辑未改），
// 以 cx 传给通道卡头/卡体（ConnTop / ChannelAction）与状态条。
function useConnections() {
	const [raw, setRaw] = useState(null);
	const [unavailable, setUnavailable] = useState(false);
	const [err, setErr] = useState("");
	const [busy, setBusy] = useState("");
	const [qr, setQr] = useState(null);
	const [login, setLogin] = useState(null);
	const [ck, setCk] = useState({ sessdata: "", bili_jct: "", buvid3: "" });
	const [ckOpen, setCkOpen] = useState(false);
	const [msg, setMsg] = useState(null);
	const flowRef = useRef(null);
	const alive = useRef(true);

	const fail = (e) => {
		const m = (e && e.message) || String(e);
		if ((e && (e.status === 404 || e.status === 405)) || /404|405|not found|no route/i.test(m)) setUnavailable(true);
		else setErr(m);
	};
	const loadQr = useCallback(async () => {
		try {
			const q = await api(CONN_API.qrcode);
			if (alive.current) setQr(q);
		} catch (e) { /* 二维码只是附属信息 */ }
	}, []);
	const load = useCallback(async () => {
		try {
			const j = await apiRetry(CONN_API.list);
			if (!alive.current) return;
			setRaw(j); setUnavailable(false); setErr("");
			const dl = j.douyin && j.douyin.login;
			if (dl) {
				setLogin(dl);
				if (dl.state === "waiting" && flowRef.current) flowRef.current.watch();
			}
			if (j.qq && j.qq.qr && j.qq.qr.exists) loadQr();
		} catch (e) { if (alive.current) fail(e); }
	}, []);

	if (!flowRef.current) {
		flowRef.current = createLoginFlow({
			call: api,
			onState: (r) => { if (alive.current) { setLogin(r); if (r && r.state === "ok") load(); } },
		});
	}
	useEffect(() => {
		alive.current = true;
		load();
		return () => { alive.current = false; flowRef.current.stop(); };
	}, []);

	const check = async (target) => {
		setBusy("check:" + target); setMsg(null);
		try {
			const j = await api(CONN_API.check, { method: "POST", body: JSON.stringify({ target: target }) });
			if (!alive.current) return;
			setRaw((prev) => Object.assign({}, prev || {}, { [target]: j.result || (prev || {})[target] }));
			if (target === "qq") loadQr();
		} catch (e) { if (alive.current) setMsg({ err: true, text: CONN_LABELS[target] + " 检测失败：" + ((e && e.message) || e) }); }
		finally { if (alive.current) setBusy(""); }
	};
	const saveCookie = async () => {
		setBusy("cookie"); setMsg(null);
		try {
			await api(CONN_API.cookie, { method: "POST", body: JSON.stringify({ sessdata: ck.sessdata.trim(), bili_jct: ck.bili_jct.trim(), buvid3: ck.buvid3.trim() }) });
			if (!alive.current) return;
			setCk({ sessdata: "", bili_jct: "", buvid3: "" });
			setCkOpen(false);
			setMsg({ text: "B站 cookie 已保存" });
			await load();
		} catch (e) { if (alive.current) setMsg({ err: true, text: "保存失败：" + ((e && e.message) || e) }); }
		finally { if (alive.current) setBusy(""); }
	};

	return {
		raw: raw, unavailable: unavailable, err: err, busy: busy, qr: qr, login: login, ck: ck, setCk: setCk,
		ckOpen: ckOpen, setCkOpen: setCkOpen, msg: msg, flow: flowRef.current,
		load: load, loadQr: loadQr, check: check, saveCookie: saveCookie,
	};
}

// 单个通道的连接摘要行（deriveConnections 的一行）
const connRow = (cx, id) => deriveConnections((cx && cx.raw) || {}).find((x) => x.id === id);

// 通道卡卡头右侧主动作：B站 = Cookie 登录；抖音 = 扫码登录/取消；QQ = 网关安装/拉起 + 重启；微信 = 重启
function ChannelAction(props) {
	const { id, cx, busy, status, startNapcat, restartService } = props;
	if (id === "bilibili") {
		return h("button", { className: "fy-btn", onClick: () => cx.setCkOpen(!cx.ckOpen) }, cx.ckOpen ? "收起 Cookie" : "Cookie 登录");
	}
	if (id === "douyin") {
		const waiting = ((cx.login && cx.login.state) || "idle") === "waiting";
		return waiting
			? h("button", { className: "fy-btn", onClick: () => cx.flow.cancel() }, "取消")
			: h("button", { className: "fy-btn primary", onClick: () => cx.flow.start() }, "扫码登录");
	}
	if (id === "qq") {
		const napcatOk = !!(status && status.qqChannel && status.qqChannel.napcat && status.qqChannel.napcat.ok);   // 通道是否真的通：进程活着不等于能收发
		const napcatQr = (status && status.napcatQr) || null;   // 网关在等扫码登录
		return h(react.Fragment, null,
			!napcatOk ? h(Tip, { id: "fy-tip-qq-gateway", trigger: false, text: "QQ 网关（NapCat）不通：需 UAC 授权一次（点「是」），网关随 DSH 启停" },
				h("button", {
					className: "fy-btn primary",
					"aria-describedby": "fy-tip-qq-gateway",
					disabled: busy === "svc:napcat",
					onClick: startNapcat,
				}, busy === "svc:napcat" ? "授权中…" : (napcatQr ? "重新拉网关" : "安装并启动 QQ 网关"))) : null,
			h("button", { className: "fy-btn", disabled: busy === "svc:qq", onClick: () => restartService("qq", "restart") },
				busy === "svc:qq" ? "重启中…" : "重启 QQ"));
	}
	if (id === "wechat") {
		return h("button", { className: "fy-btn", disabled: busy === "svc:wechat", onClick: () => restartService("wechat", "restart") },
			busy === "svc:wechat" ? "重启中…" : "重启微信");
	}
	return null;
}

// 通道卡体顶部：状态摘要行（+ 重新检测）与各通道的登录相关内容（cookie 表单 / 扫码等待 / QQ 二维码）
function ConnTop(props) {
	const { id, cx } = props;
	const row = connRow(cx, id);
	const recheck = id !== "wechat"
		? h("button", { className: "fy-btn", disabled: !!cx.busy, onClick: () => cx.check(id) }, cx.busy === "check:" + id ? "检测中…" : "重新检测")
		: null;

	if (id === "qq") {
		const qq = (cx.raw && cx.raw.qq) || {};
		const qr = cx.qr;
		return h(react.Fragment, null,
			h(Field, { label: "状态" },
				h("span", { className: "fy-conn-sum" }, row.summary),
				recheck,
				h("button", { className: "fy-btn", onClick: cx.loadQr }, "刷新二维码")),
			qq.qr && qq.qr.exists && qr && qr.dataUrl
				? h(Field, { label: "扫码登录" },
					h("img", { className: "fy-conn-qr", src: qr.dataUrl, alt: "QQ 登录二维码" }),
					h("span", { className: "fy-conn-cap" }, qr.expired ? "二维码已过期，点「刷新二维码」" : "用手机 QQ 扫码登录（二维码 " + (qr.ageSec != null ? qr.ageSec : "?") + " 秒前生成）"))
				: null);
	}

	const status = h(Field, { label: "状态" }, h("span", { className: "fy-conn-sum" }, row.summary), recheck);
	if (id === "bilibili") {
		const ck = cx.ck;
		const setField = (k) => (ev) => { const v = ev.target.value; cx.setCk((c) => Object.assign({}, c, { [k]: v })); };
		const pwd = (k, ph) => h("input", { className: "fy-input fy-w-md", type: "password", autoComplete: "off", placeholder: ph, value: ck[k], onChange: setField(k) });
		return h(react.Fragment, null, status,
			h("div", { className: "fy-row fy-conn-ck", style: { display: cx.ckOpen ? "flex" : "none" } },
				pwd("sessdata", "SESSDATA"), pwd("bili_jct", "bili_jct"), pwd("buvid3", "buvid3"),
				h("button", { className: "fy-btn primary", disabled: cx.busy === "cookie" || !(ck.sessdata.trim() && ck.bili_jct.trim()), onClick: cx.saveCookie },
					cx.busy === "cookie" ? "保存中…" : "保存 cookie")));
	}
	if (id === "douyin") {
		const login = cx.login;
		const ls = (login && login.state) || "idle";
		return h(react.Fragment, null, status,
			ls === "waiting" ? h("div", { className: "fy-notice", role: "status" }, "请在弹出的 Chrome 里扫码，剩余 " + (login.remainingSec != null ? login.remainingSec : "?") + " 秒") : null,
			ls === "timeout" ? h("div", { className: "fy-notice err", role: "alert" }, "扫码超时，请重新点「扫码登录」") : null,
			ls === "error" ? h("div", { className: "fy-notice err", role: "alert" }, "登录失败：" + ((login && login.error) || "未知错误")) : null);
	}
	return status;
}

// 测试注册表（见 00-shell.js）：连接中心的纯函数。
__test.CONN_API = CONN_API;
__test.deriveConnections = deriveConnections;
__test.createLoginFlow = createLoginFlow;
