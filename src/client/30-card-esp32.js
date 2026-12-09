// ── ESP32 第五通道卡片（T24）──────────────────────────────────────────
// 数据源：GET /dsh-feiyu/api/esp32/status（T23 host.status()）
//         GET /dsh-feiyu/api/esp32/log?device=&limit=（T23 host.log()）
// 安全：token 只以「已配置 / 未配置」的状态点气泡呈现，绝不把明文渲染进 DOM。
const relTime = (ts) => {
	const n = Number(ts);
	if (!Number.isFinite(n) || n <= 0) return "—";
	const sec = Math.max(0, Math.round((Date.now() - n) / 1000));
	if (sec < 5) return "刚刚";
	if (sec < 60) return sec + " 秒前";
	if (sec < 3600) return Math.round(sec / 60) + " 分钟前";
	if (sec < 86400) return Math.round(sec / 3600) + " 小时前";
	return Math.round(sec / 86400) + " 天前";
};

const LATENCY_FIELDS = [
	["vadMs", "VAD"], ["asrMs", "ASR"], ["llmFirstMs", "LLM首字"],
	["ttsFirstMs", "TTS首帧"], ["totalMs", "总耗时"],
];

// ── ESP32 云端 ASR / TTS 配置（动态表单，来源 GET /esp32/providers）──
const PROV_KIND_LABEL = { asr: "语音识别（ASR）", tts: "语音合成（TTS）" };

function provInitForm(meta, saved) {
	const out = {};
	for (const f of meta.fields) {
		if (f.secret) { out[f.key] = ""; continue; }
		const v = saved && saved[f.key];
		out[f.key] = (v !== undefined && v !== null && v !== "") ? String(v) : (f.default !== undefined ? String(f.default) : "");
	}
	return out;
}

function buildProviderTestBody(kind, meta, form, persist) {
	const values = {};
	for (const f of meta.fields) {
		const raw = String(form[f.key] == null ? "" : form[f.key]).trim();
		if (raw === "") continue;
		if (f.type === "number") {
			const n = Number(raw);
			if (Number.isFinite(n)) values[f.key] = n;
		} else values[f.key] = raw;
	}
	return { kind: kind, id: meta.id, values: values, persist: !!persist };
}

function describeTestResult(r) {
	if (!r || r.ok !== true) return "测试失败：" + ((r && r.error) || "未知错误");
	let t = "连接成功 · " + r.ms + "ms";
	if (r.ttsFirstMs != null) t += " · 首包 " + r.ttsFirstMs + "ms";
	if (r.persisted) t += " · 已启用为主（" + r.primary + "，兜底 " + r.fallback + "）";
	else if (r.persistError) t += " · " + r.persistError;
	return t;
}

function describePipeline(p) {
	if (!p) return { text: "—", warn: "" };
	const part = (k, label) => {
		const x = p[k];
		if (!x) return "";
		return label + " " + (x.primary || "—") + (x.fallback ? "（兜底 " + x.fallback + "）" : "") + (x.ready === false ? " ✗" : "");
	};
	const text = [part("asr", "ASR"), part("tts", "TTS")].filter(Boolean).join(" · ") || "—";
	const warn = p.degraded ? ("已降级：" + (p.reason || [p.asr && p.asr.error, p.tts && p.tts.error].filter(Boolean).join("；") || "原因未知")) : "";
	return { text: text, warn: warn };
}

// 选中某 provider 后的 UI 状态（kind 级）
function provPick(data, kind, id) {
	const meta = data.providers.find((p) => p.kind === kind && p.id === id);
	const cur = data.current && data.current[kind];
	const saved = Object.assign({}, (cur && cur.values && cur.values[meta.configKey]) || {});
	return {
		id: meta.id, form: provInitForm(meta, saved), hasKey: !!saved.hasKey,
		preset: saved.preset || "", auto: true, res: null, busy: false,
	};
}

function Esp32Providers(props) {
	const [data, setData] = useState(null);
	const [ui, setUi] = useState({});
	const [err, setErr] = useState("");

	const load = useCallback(async (keep) => {
		try {
			const j = await apiRetry("/esp32/providers");
			setData(j);
			const next = {};
			for (const kind of ["asr", "tts"]) {
				const list = j.providers.filter((p) => p.kind === kind);
				const cur = j.current && j.current[kind];
				const primary = cur && list.find((p) => p.id === cur.primary && !p.local);
				const cloud = list.find((p) => !p.local);
				const pick = primary ? primary.id : (cloud ? cloud.id : (list[0] && list[0].id));
				if (pick) next[kind] = Object.assign(provPick(j, kind, pick), keep && keep[kind] ? { res: keep[kind] } : {});
			}
			setUi(next);
			setErr("");
		} catch (e) {
			setErr(String((e && e.message) || e));
		}
	}, []);

	useEffect(() => { load(); }, [load]);

	const patchKind = (kind, p) => setUi((u) => Object.assign({}, u, { [kind]: Object.assign({}, u[kind], p) }));

	const doTest = async (kind) => {
		const s = ui[kind];
		const meta = data.providers.find((p) => p.kind === kind && p.id === s.id);
		patchKind(kind, { busy: true, res: null });
		let r;
		try {
			r = await api("/esp32/providers/test", { method: "POST", body: JSON.stringify(buildProviderTestBody(kind, meta, s.form, s.auto)) });
		} catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
		const res = { ok: r.ok === true, text: describeTestResult(r) };
		if (r.ok && r.persisted) { await load({ [kind]: res }); if (props.onChanged) props.onChanged(); }
		else patchKind(kind, { busy: false, res: res });
	};

	const doSave = async (kind) => {
		const s = ui[kind];
		const meta = data.providers.find((p) => p.kind === kind && p.id === s.id);
		const body = buildProviderTestBody(kind, meta, s.form, false);
		patchKind(kind, { busy: true });
		try {
			await api("/config", { method: "POST", body: JSON.stringify({ esp32: { [kind]: { [meta.configKey]: body.values } } }) });
			await load({ [kind]: { ok: true, text: "已保存（未改变主选 provider）" } });
		} catch (e) { patchKind(kind, { busy: false, res: { ok: false, text: "保存失败：" + String((e && e.message) || e) } }); }
	};

	const renderKind = (kind) => {
		const s = ui[kind];
		if (!data || !s) return null;
		const list = data.providers.filter((p) => p.kind === kind);
		const meta = list.find((p) => p.id === s.id) || list[0];
		const providerId = "fy-esp32-" + kind + "-provider";
		const presetId = "fy-esp32-" + kind + "-preset";
		return h("div", { key: kind, className: "fy-esp32-kind" },
			h("div", { className: "fy-esp32-sec" }, PROV_KIND_LABEL[kind]),
			h(Field, { label: "服务商", htmlFor: providerId },
				h("select", {
					id: providerId, className: "fy-input", value: s.id,
					onChange: (e) => patchKind(kind, provPick(data, kind, e.target.value)),
				}, list.map((p) => h("option", { key: p.id, value: p.id }, p.label + (p.local ? "（本地）" : "")))),
				meta.presets && meta.presets.length
					? h("select", {
						id: presetId, className: "fy-input", value: s.preset, "aria-label": PROV_KIND_LABEL[kind] + "预设",
						onChange: (e) => {
							const pr = meta.presets.find((x) => x.id === e.target.value);
							const form = Object.assign({}, s.form);
							if (pr) for (const k of Object.keys(pr.values)) form[k] = String(pr.values[k]);
							patchKind(kind, { preset: e.target.value, form: form });
						},
					}, [h("option", { key: "", value: "" }, "选择预设…")].concat(meta.presets.map((x) => h("option", { key: x.id, value: x.id }, x.label))))
					: null),
			meta.fields.map((f) => {
				const fieldId = "fy-esp32-" + kind + "-" + f.key;
				return h(Field, { label: f.label + (f.required ? " *" : ""), key: f.key, htmlFor: fieldId },
					h("input", {
						id: fieldId,
						className: "fy-input fy-w-md", type: f.type === "password" ? "password" : (f.type === "number" ? "number" : "text"),
						autoComplete: "off", value: s.form[f.key] == null ? "" : s.form[f.key], title: f.hint || undefined,
						placeholder: f.secret ? (s.hasKey ? "已保存，留空保持不变" : "未配置") : (f.placeholder || ""),
						onChange: (e) => patchKind(kind, { form: Object.assign({}, s.form, { [f.key]: e.target.value }) }),
					}),
					f.hint ? h(Tip, { id: "fy-tip-" + kind + "-" + f.key, label: f.label + " 说明", text: f.hint }) : null);
			}),
			meta.testable || meta.fields.length ? h(Field, { label: "" },
				meta.testable ? h("button", { className: "fy-btn primary", disabled: s.busy, title: "通过后自动启用为主", onClick: () => doTest(kind) }, s.busy ? "测试中…" : "测试连接") : null,
				meta.testable ? h(Tip, { id: "fy-tip-" + kind + "-test", label: "测试连接说明", text: "通过后自动启用为主" }) : null,
				meta.fields.length ? h("button", { className: "fy-btn", disabled: s.busy, onClick: () => doSave(kind) }, "仅保存") : null) : null,
			s.res ? h("div", { className: "fy-notice" + (s.res.ok ? "" : " err"), role: s.res.ok ? "status" : "alert" }, s.res.text) : null);
	};

	const pd = describePipeline(data && data.pipeline);
	return h("div", { className: "fy-prov" },
		err ? h("div", { className: "fy-notice err", role: "alert" }, "云端 ASR/TTS 配置读取失败：" + err) : null,
		data ? h(Field, { label: "生效 provider" }, h("span", { className: "fy-mono" }, pd.text)) : null,
		pd.warn ? h("div", { className: "fy-notice err", role: "status" }, pd.warn) : null,
		renderKind("asr"),
		renderKind("tts"));
}

// 状态点取值：off < warn < ok，两个来源（状态接口 / 自检结果）取更差的
const STATE_RANK = { off: 0, warn: 1, ok: 2 };
const worseState = (a, b) => (a == null ? b : b == null ? a : (STATE_RANK[a] <= STATE_RANK[b] ? a : b));
const normDeviceId = (v) => String(v == null ? "" : v).trim().toLowerCase();
const SELFCHECK_ITEMS = [["gateway", "网关"], ["ota", "OTA"], ["ws", "握手"], ["token", "Token"]];
// 设备上报的原始 state 只进状态点气泡：界面上不再单独挂一行英文状态词
const DEV_STATE_LABEL = { idle: "空闲", listening: "正在听", speaking: "说话中", connecting: "连接中" };
const devStateText = (s) => {
	const raw = String(s || "idle");
	const label = DEV_STATE_LABEL[raw] || raw;
	return "设备状态：" + label + (label === raw ? "" : "（" + raw + "）");
};

function Esp32Card(props) {
	const [st, setSt] = useState(null);
	const [rows, setRows] = useState([]);
	const [err, setErr] = useState("");
	const [busy, setBusy] = useState(false);
	const [copied, setCopied] = useState(false);
	const [allow, setAllow] = useState([]);
	const [allowOk, setAllowOk] = useState(null);   // null = 读取中；true = 已读到；false = 读取失败（此时禁止增删，避免把"没读到"当空名单覆盖写回）
	const [allowErr, setAllowErr] = useState("");     // 白名单保存失败：只用输入框红边框表达，不混进 ESP32 状态读取失败的文案
	const allowRef = useRef([]);
	const allowQueue = useRef(Promise.resolve());
	const [allowText, setAllowText] = useState("");
	const [flashAllow, setFlashAllow] = useState(false);
	const [chk, setChk] = useState(null);
	const [chkBusy, setChkBusy] = useState(false);
	const [packs, setPacks] = useState(null);        // 形象包列表；null = 读取中
	const [packId, setPackId] = useState("");
	const [avDevice, setAvDevice] = useState("");     // 多设备在线时推送目标；空 = 第一台
	const [avBusy, setAvBusy] = useState(false);
	const [avNotice, setAvNotice] = useState(null);   // { ok, text }

	const load = useCallback(async () => {
		setBusy(true);
		setErr("");
		try {
			const s = await apiRetry("/esp32/status");
			setSt(s);
			const first = (s.devices || [])[0];
			if (first && first.deviceId) {
				const l = await apiRetry("/esp32/log?device=" + encodeURIComponent(first.deviceId) + "&limit=20");
				setRows(Array.isArray(l.rows) ? l.rows : []);
			} else {
				setRows([]);
			}
		} catch (e) {
			setErr(String((e && e.message) || e));
		} finally {
			setBusy(false);
		}
	}, []);

	const loadAllow = useCallback(async () => {
		try {
			const c = await apiRetry("/config");
			const list = c && c.config && c.config.esp32 && c.config.esp32.allowDevices;
			const next = Array.isArray(list) ? list.map(normDeviceId).filter(Boolean) : [];
			allowRef.current = next;
			setAllow(next);
			setAllowOk(true);
		} catch { setAllowOk(false); }
	}, []);

	// 形象包：只读 dist 目录；无产物时后端也回 ok:true + 空列表
	const loadAvatar = useCallback(async () => {
		try {
			const r = await apiRetry("/esp32/avatar");
			const list = Array.isArray(r.packs) ? r.packs : [];
			setPacks(list);
			setPackId((cur) => {
				if (cur && list.some((p) => p.packId === cur)) return cur;
				const usable = list.find((p) => p.ok) || list[0];
				return usable ? usable.packId : "";
			});
		} catch (e) {
			setPacks([]);
			setAvNotice({ ok: false, text: "形象包读取失败：" + String((e && e.message) || e) });
		}
	}, []);

	useEffect(() => { load(); loadAllow(); loadAvatar(); }, [load, loadAllow, loadAvatar]);

	const runCheck = async () => {
		setChkBusy(true);
		try {
			// 有失败项时后端可能给 ok:false 但带 checks：放行 ok:false，自行判定
			const r = await api("/esp32/selfcheck", undefined, { allowNotOk: true });
			if (!Array.isArray(r.checks)) throw new Error(r.error || "自检无结果");
			setChk({ ok: r.ok === true && r.checks.every((c) => c && c.ok), checks: r.checks });
		} catch (e) {
			setChk({ ok: false, checks: [], error: String((e && e.message) || e) });
		} finally {
			setChkBusy(false);
		}
		load();
	};

	// 白名单增删：串行排队，每次基于"最新已落盘值"（allowRef）算新名单，连续两次加入不会互相吞掉；
	// fn(list) 返回同一个数组引用 = 无变化，不发请求。返回 true = 已落盘（或无需落盘）。
	const mutateAllow = (fn) => {
		const run = async () => {
			const cur = allowRef.current;
			const next = fn(cur);
			if (next === cur) return true;
			try {
				await api("/config", { method: "POST", body: JSON.stringify({ esp32: { allowDevices: next } }) });
				allowRef.current = next;
				setAllow(next);
				setAllowErr("");
				setFlashAllow(true);
				setTimeout(() => setFlashAllow(false), 900);
				return true;
			} catch (e) {
				setAllowErr(String((e && e.message) || e) || "保存失败");
				return false;
			}
		};
		const p = allowQueue.current.then(run, run);
		allowQueue.current = p;
		return p;
	};
	const addAllow = async (raw) => {
		const id = normDeviceId(raw);
		if (!id || allowOk !== true) return;
		const ok = await mutateAllow((list) => (list.includes(id) ? list : list.concat(id)));
		if (ok) setAllowText("");
	};
	const removeAllow = (id) => (allowOk === true ? mutateAllow((list) => (list.includes(id) ? list.filter((x) => x !== id) : list)) : undefined);
	const refreshAll = () => { load(); loadAllow(); loadAvatar(); };

	// 一键在线推送：只有点了才动设备（契约 §5.3）
	const pushAvatar = async () => {
		const pack = (packs || []).find((p) => p.packId === packId);
		if (!pack || !pack.ok || avBusy) return;
		setAvBusy(true);
		setAvNotice(null);
		try {
			// 只有一台在线时不带 deviceId（后端按唯一设备处理）；多台必须显式指定，
			// 否则后端会拒绝（findDeviceEntry：省略 id 只在恰好一台时成立）。
			const onlineDevices = (st && st.devices) || [];
			let target = "";
			if (onlineDevices.length > 1) {
				target = onlineDevices.some((d) => String(d.deviceId || "") === avDevice)
					? avDevice
					: String(onlineDevices[0].deviceId || "");
			}
			const body = target ? { packId: pack.packId, deviceId: target } : { packId: pack.packId };
			const r = await api("/esp32/avatar/push", { method: "POST", body: JSON.stringify(body) }, { allowNotOk: true });
			setAvNotice(r.ok === true
				? { ok: true, text: "已推送，设备重启中（首次约 10 秒进度屏）" }
				: { ok: false, text: "推送失败（" + (r.stage || "?") + "）：" + (r.error || "未知错误") });
		} catch (e) {
			setAvNotice({ ok: false, text: "推送失败：" + String((e && e.message) || e) });
		} finally {
			setAvBusy(false);
		}
	};

	const copyOta = useCallback(async () => {
		const url = (st && st.otaUrl) || "";
		if (!url) return;
		try {
			if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
				await navigator.clipboard.writeText(url);
				setCopied(true);
				setTimeout(() => setCopied(false), 1600);
			}
		} catch { /* 剪贴板不可用就静默，URL 本身已可见可手抄 */ }
	}, [st]);

	const devices = (st && st.devices) || [];
	const tokenSet = !!(st && st.tokenSet);
	const lastError = st && st.lastError;
	// 最近一条带 latency 的日志行（T22 管线写入 meta.latency）
	let latency = null;
	for (let i = rows.length - 1; i >= 0; i--) {
		const m = rows[i] && rows[i].meta;
		if (m && m.latency && typeof m.latency === "object") { latency = m.latency; break; }
	}

	// 状态点：通道/网关/Token/ASR 的合并结论，自检失败时再降一级
	const baseState = !st ? null
		: !(st.enabled && st.running) ? "off"
		: (tokenSet && st.asrAvailable) ? "ok" : "warn";
	const chkState = !chk ? null : chk.error ? "off" : chk.ok ? "ok" : "warn";
	const state = worseState(baseState, chkState);

	// 分项：自检结果优先；没跑过自检时用状态接口能推出的部分，其余灰点
	const byId = {};
	((chk && chk.checks) || []).forEach((c) => { if (c && c.id) byId[c.id] = c; });
	const derived = {
		gateway: st ? (st.running ? "ok" : "off") : "idle",
		ota: "idle",
		ws: devices.length ? "ok" : "idle",
		token: st ? (tokenSet ? "ok" : "off") : "idle",
	};
	const dot = (s, reason, tipId) => h(StatusDot, { state: s, tip: reason, tipId: tipId });
	const checkItem = (id, label) => {
		const c = byId[id];
		const s = c ? (c.ok ? "ok" : "off") : (chk && !chk.error ? "idle" : derived[id]);
		// Token 的「已配置 / 未配置」不再当文字标签：收进状态点的可聚焦气泡，点仍在
		const reason = id === "token" && st ? (tokenSet ? "Token 已配置" : "Token 未配置") : (c && c.detail);
		return h("span", { className: "fy-esp32-chk", key: id, "data-chk": id, "data-state": s }, dot(s, reason, "fy-tip-chk-" + id), label);
	};
	const asrState = !st ? "idle" : st.asrAvailable ? "ok" : "off";
	// 「未运行」不再当文字标签：只作为卡头状态点的可聚焦气泡（开关本身已表达启停态）
	const stateTitle = st && !st.running ? "未运行" : undefined;

	// 形象包：当前选中项 + 推送条件（设备在线、包本身可用）
	const online = devices.length > 0;
	const multiOnline = devices.length > 1;
	// 选中的推送目标失效（设备下线/换了一批）时回落到第一台。
	// 选项值用设备上报的原始 deviceId（后端做大小写不敏感匹配），不要归一化后再发。
	const rawId = (d) => String((d && d.deviceId) || "");
	const avTarget = multiOnline && devices.some((d) => rawId(d) === avDevice)
		? avDevice
		: (multiOnline ? rawId(devices[0]) : "");
	const curPack = (packs || []).find((p) => p.packId === packId) || null;
	const avTitle = curPack
		? curPack.name + " · " + (curPack.sizeBytes / 1024 / 1024).toFixed(1) + " MB · " + curPack.emotions + "/21 情绪"
			+ (curPack.missing && curPack.missing.length ? "（缺 " + curPack.missing.length + " 个，固件回退字形）" : "")
			+ (curPack.warnings && curPack.warnings.length ? "\n" + curPack.warnings.join("\n") : "")
		: undefined;
	const pushTip = !online ? "设备需在线：先唤醒它"
		: (curPack && !curPack.ok) ? (curPack.error || "这个包不可用")
			: "推送后设备会重启两次：设置下载地址后一次，下载完成后一次；首次约 10 秒进度屏";

	return h(ChannelCard, {
		id: "fy-esp32",
		title: "小智 ESP32 通道",
		wbGroup: "channels",
		bento: "full",
		state: state || undefined,
		stateTitle: stateTitle,
		toggle: props.toggle,
		action: h(react.Fragment, null,
			h("button", { type: "button", className: "fy-btn fy-icon-btn", title: "刷新", "aria-label": "刷新", onClick: refreshAll, disabled: busy }, "↻"),
			h("button", { className: "fy-btn", onClick: runCheck, disabled: chkBusy || busy }, chkBusy ? "自检中…" : "自检")),
	},
		err ? h("div", { className: "fy-notice err", role: "alert" }, "ESP32 状态读取失败：" + err) : null,

		// 分项状态（颜色 + 可聚焦气泡；失败项的 detail 与 Token 配置态都在气泡里）
		h(Field, { label: "状态" },
			h("div", { className: "fy-esp32-checks" },
				SELFCHECK_ITEMS.map(([id, label]) => checkItem(id, label)),
				h("span", { className: "fy-esp32-chk", "data-asr": "1" },
					dot(asrState, st && !st.asrAvailable ? "ASR 不可用" : undefined, "fy-tip-asr"), "ASR"))),

		// 形象：选包 → 推送。设备离线置灰；包详情、重启与风险说明都进可聚焦气泡。
		h(Field, { label: "形象", htmlFor: "fy-avatar-pack" },
			packs === null ? null
				: packs.length === 0 ? h("span", { className: "fy-suffix" }, "还没有形象包")
					: h(react.Fragment, null,
						(() => {
							const packSelect = h("select", {
								id: "fy-avatar-pack", className: "fy-input", value: packId, "aria-label": "形象包",
								"aria-describedby": avTitle ? "fy-tip-avatar-pack" : undefined,
								onChange: (e) => { setPackId(e.target.value); if (avNotice) setAvNotice(null); },
							}, packs.map((p) => h("option", { key: p.packId, value: p.packId, disabled: !p.ok },
								p.name + (p.ok ? "" : "（不可用）"))));
							return avTitle
								? h(Tip, { id: "fy-tip-avatar-pack", trigger: false, text: avTitle }, packSelect)
								: packSelect;
						})(),
						// 多台在线才显示目标选择：一台时省略 deviceId，后端按唯一设备处理
						multiOnline ? h("select", {
							id: "fy-avatar-device", className: "fy-input", value: avTarget,
							"aria-label": "推送目标设备（多台在线时必须选）",
							onChange: (e) => { setAvDevice(String(e.target.value || "")); if (avNotice) setAvNotice(null); },
						}, devices.map((d, i) => {
							const did = String(d.deviceId || "");
							return h("option", { key: d.sessionId || did || i, value: did }, d.deviceId || "（未知设备）");
						})) : null,
						h("button", {
							type: "button", className: "fy-btn",
							disabled: avBusy || !online || !curPack || !curPack.ok,
							onClick: pushAvatar,
						}, avBusy ? "推送中…" : "推送到设备"),
						h(Tip, { id: "fy-tip-avatar-push", label: "推送说明", text: pushTip }))),
		avNotice ? h("div", { className: "fy-notice" + (avNotice.ok ? "" : " err"), role: avNotice.ok ? "status" : "alert" }, avNotice.text) : null,

		h(Field, { label: "OTA URL" },
			h("span", { className: "fy-mono" }, (st && st.otaUrl) || "—"),
			h("button", { className: "fy-btn", onClick: copyOta, disabled: !(st && st.otaUrl) },
				copied ? "已复制 ✓" : "复制")),

		// 设备白名单（空 = 不限制）
		h(Field, { label: "设备白名单", htmlFor: "fy-allow-input" },
			h("div", { className: "fy-esp32-allow" },
				allowOk === false ? h(StatusDot, { state: "off", tip: "白名单读取失败：读到之前不能增删（点卡头「刷新」重试）", tipId: "fy-tip-allow-read" }) : null,
				allow.map((id) => h("span", { className: "fy-esp32-wl", key: id },
					id,
					h("button", { type: "button", className: "fy-esp32-wl-x", "aria-label": "移除 " + id, disabled: allowOk !== true, onClick: () => removeAllow(id) }, "×"))),
				h("input", {
					id: "fy-allow-input",
					className: "fy-input fy-w-md" + (flashAllow ? " fy-flash" : "") + (allowErr ? " fy-input-err" : ""), type: "text", autoComplete: "off",
					value: allowText, placeholder: allow.length ? "添加 Device-Id" : "任意设备", "aria-label": "新设备标识",
					"aria-invalid": allowErr ? "true" : undefined,
					disabled: allowOk !== true,
					onChange: (e) => { setAllowText(e.target.value); if (allowErr) setAllowErr(""); },
					onKeyDown: (e) => { if (e.key === "Enter") { if (e.preventDefault) e.preventDefault(); addAllow(allowText); } },
				}),
				allowErr ? h(Tip, { id: "fy-tip-allow-error", label: "保存失败原因", text: allowErr }) : null,
				allowErr ? h("span", { className: "fy-sr-only", role: "alert" }, "保存失败：" + allowErr) : null,
				h("button", {
					type: "button", className: "fy-btn fy-icon-btn fy-esp32-add", "aria-label": "添加到白名单",
					disabled: allowOk !== true || !normDeviceId(allowText), onClick: () => addAllow(allowText),
				}, "＋"))),

		// 云端 ASR / TTS 配置
		h(Esp32Providers, { onChanged: load }),

		// 在线设备
		h("div", { className: "fy-esp32-sec", style: { marginTop: 10 } }, "在线设备"),
		h("div", { className: "fy-dev-list" },
			devices.map((d, i) => {
				const did = normDeviceId(d.deviceId);
				const added = !!did && allow.includes(did);
				return h("div", { className: "fy-dev", key: d.sessionId || d.deviceId || i },
					h(StatusDot, {
						state: d.state && d.state !== "idle" ? "ok" : "off", tip: devStateText(d.state),
						tipId: "fy-tip-dev-" + String(d.sessionId || d.deviceId || i).replace(/[^A-Za-z0-9_-]/g, "-"),
					}),
					h("b", null, d.deviceId || "（未知设备）"),
					h("span", { className: "fy-suffix" }, relTime(d.lastSeenAt)),
					did && !added ? h("button", {
						type: "button", className: "fy-btn fy-esp32-join",
						disabled: allowOk !== true, onClick: () => addAllow(did),
					}, "加入白名单") : null);
			})),

		// 耗时指标
		latency ? h("div", { className: "fy-stats", style: { marginTop: 10 } },
			LATENCY_FIELDS.filter(([k]) => latency[k] != null).map(([k, label]) =>
				h("div", { className: "fy-chip", key: k }, label + " ", h("b", null, latency[k] + "ms")))) : null,

		// 对话气泡
		h("div", { className: "fy-esp32-sec", style: { marginTop: 10 } }, "最近对话"),
		rows.length ? h("div", { className: "fy-mem" },
			rows.slice().reverse().map((r, i) => h("div", {
				className: "fy-bubble " + (r.role === "assistant" ? "assistant" : r.role === "user" ? "user" : ""),
				key: i,
			},
				h("b", null, r.role === "assistant" ? "她" : r.role === "user" ? "用户" : (r.role || "系统")),
				short(r.text, 200)))) : null,

		// 最近错误（后端已脱敏）
		lastError ? h("div", { className: "fy-notice err", role: "alert", style: { marginTop: 10 } }, "最近错误：" + lastError) : null);
}

// 测试注册表（见 00-shell.js）：云端 ASR/TTS 配置块的纯函数。
__test.provInitForm = provInitForm;
__test.buildProviderTestBody = buildProviderTestBody;
__test.describeTestResult = describeTestResult;
__test.describePipeline = describePipeline;
__test.provPick = provPick;
__test.Esp32Providers = Esp32Providers;
