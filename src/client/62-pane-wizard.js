// ===== WizardPanel =====
// 配置向导（T08）：选平台 → 填必填 → 测试 → 启用。挂在首屏待处理清单下方，
// 不替换 T07 的清单；收起时只是一行入口。
//
// 与医生（T05）的契约（别改）：
//   · 每一步都展示与本平台相关的 /api/doctor 条目；
//   · 修复只发 POST /api/doctor/fix，随后**重新 GET /api/doctor**；
//   · 只有重新检查后条目确实消失，才认为修好了、才允许「下一步」。
//     fix 响应里的 verified / ok 不作为判据（409 与「撒谎的 200」都要能识别）。
//   · 失败一律保留已填内容：平台、表单、测试结果与步骤都不整页重置。
const WIZARD_STEP_KEYS = ["platform", "fields", "test", "enable"];

function wizardLabelOf(platform) {
	const p = wizardPlatform(platform);
	return p ? p.label : String(platform || "");
}

function WizardPanel(props) {
	const [open, setOpen] = useState(false);
	const [step, setStep] = useState(0);
	const [platform, setPlatform] = useState("");
	const [form, setForm] = useState(() => wizardSeedForm(props.config));
	const [formErr, setFormErr] = useState({});
	const [stepNote, setStepNote] = useState(null);
	const [test, setTest] = useState(null);
	const [testBusy, setTestBusy] = useState(false);
	const [enabled, setEnabled] = useState(false);
	const [enableNote, setEnableNote] = useState(null);
	const [busy, setBusy] = useState("");
	const [doc, setDoc] = useState(null);
	const [docErr, setDocErr] = useState("");
	const [docLoading, setDocLoading] = useState(false);
	const [patched, setPatched] = useState({});
	const [fixBusy, setFixBusy] = useState("");
	const [fixNotes, setFixNotes] = useState({});
	const [docNote, setDocNote] = useState(null);
	const alive = useRef(true);
	const docSeq = useRef(0);

	const platformOn = (key) => !(props.platforms && props.platforms[key] === false);

	// 只认最后一次请求的结果：状态条「↻」与向导自己的「↻」可能同时触发。
	const loadDoctor = useCallback(async () => {
		const my = ++docSeq.current;
		setDocLoading(true);
		try {
			// allowNotOk：有 blocker 时后端回 200 {ok:false}，不能当成请求失败（同 T07）。
			const j = await api("/doctor", undefined, { allowNotOk: true });
			if (!alive.current) return null;
			const snap = j && typeof j === "object" ? j : {};
			// 被更新的请求取代：不覆盖界面状态，但把这次结果交回调用方
			// （修复后的判定需要「修复之后」的证据，不能被一次并发的刷新吞掉）。
			if (my !== docSeq.current) return snap;
			setDoc(snap);
			setDocErr("");
			setPatched({});
			return snap;
		} catch (e) {
			if (!alive.current || my !== docSeq.current) return null;
			setDocErr(String((e && e.message) || e));
			return null;
		} finally {
			if (alive.current && my === docSeq.current) setDocLoading(false);
		}
	}, []);

	useEffect(() => {
		alive.current = true;
		if (open) loadDoctor();
		return () => { alive.current = false; };
	}, [open, props.refreshKey, loadDoctor]);

	useEffect(() => {
		if (props.openSeq > 0) setOpen(true);
	}, [props.openSeq]);

	const resetRun = () => {
		setStep(0);
		setTest(null);
		setTestBusy(false);
		setEnabled(false);
		setEnableNote(null);
		setStepNote(null);
		setFormErr({});
		setDocNote(null);
		setFixNotes({});
	};

	// 选平台只选中、不自动前进：第 0 步的「下一步」和阻断项门槛保持同一套语义
	// （有阻断项时不能进入第 2 步）。点卡片即选中，再点「下一步」。
	const selectPlatform = (key) => {
		if (!key) return;
		if (key !== platform) {
			setTest(null);
			setEnabled(false);
			setEnableNote(null);
			setStepNote(null);
			setFormErr({});
		}
		setPlatform(key);
	};

	const onField = (key, value) => {
		setForm((prev) => Object.assign({}, prev || {}, { [key]: value }));
		setFormErr((prev) => {
			if (!prev || prev[key] === undefined) return prev || {};
			const next = Object.assign({}, prev);
			delete next[key];
			return next;
		});
		setTest(null);   // 配置变了，上一次测试结果作废
		setStepNote(null);
	};

	// 第 2 步的「保存并下一步」：校验 → 落盘（/cookie 或 /config）→ 才前进。
	// 失败留在原步骤，form 一动不动。
	const saveFields = async () => {
		const v = wizardValidate(platform, form);
		if (!v.ok) {
			setFormErr(v.errors);
			setStepNote({ kind: "err", text: "还有必填项没填对，已填内容都保留着。" });
			return;
		}
		setFormErr({});
		setBusy("fields");
		setStepNote(null);
		try {
			if (platform === "bilibili") {
				await api("/cookie", {
					method: "POST",
					body: JSON.stringify({
						sessdata: String(form.biliSessdata || "").trim(),
						bili_jct: String(form.biliJct || "").trim(),
						buvid3: String(form.biliBuvid3 || "").trim(),
					}),
				});
				// 保存成功后清空密码框（不回显）；失败路径不会走到这里，已填内容保留。
				setForm((prev) => Object.assign({}, prev || {}, { biliSessdata: "", biliJct: "", biliBuvid3: "" }));
				if (props.onReloadConnections) props.onReloadConnections();
			} else if (platform === "qq") {
				const patch = { owner: { qq: String(form.ownerQQ || "").trim() } };
				await api("/config", { method: "POST", body: JSON.stringify(patch) });
				if (props.onConfigSaved) props.onConfigSaved(patch);
			} else if (platform === "esp32") {
				const host = String(form.espHost || "").trim();
				if (host) {
					const patch = { esp32: { publicHost: host } };
					await api("/config", { method: "POST", body: JSON.stringify(patch) });
					if (props.onConfigSaved) props.onConfigSaved(patch);
				}
			}
			setTest(null);
			setStep(2);
		} catch (e) {
			setStepNote({ kind: "err", text: "保存失败：" + String((e && e.message) || e) + "（已填内容已保留）" });
		} finally {
			setBusy("");
		}
	};

	const runTest = async (assumeOn) => {
		if (!platform) return;
		const spec = wizardTestRequest(platform);
		if (!spec) return;
		setTestBusy(true);
		setTest(null);
		let status = 0;
		let data = {};
		try {
			data = await api(spec.path, spec.init, { allowNotOk: true });
			status = 200;
		} catch (e) {
			status = Number(e && e.status) || 0;
			data = { ok: false, error: String((e && e.message) || e) };
		}
		const on = assumeOn === true ? true : platformOn(platform);
		setTest(Object.assign({ at: Date.now() }, wizardTestVerdict(platform, status, data, { platformOn: on })));
		setTestBusy(false);
		if (props.onReloadConnections && (platform === "qq" || platform === "wechat" || platform === "bilibili")) {
			props.onReloadConnections();
		}
	};

	const enable = async () => {
		if (!platform) return;
		setBusy("enable");
		setEnableNote(null);
		let r;
		try {
			r = await props.enablePlatform(platform);
		} catch (e) {
			r = { ok: false, error: String((e && e.message) || e) };
		}
		setBusy("");
		if (!r || r.ok === false) {
			const why = r && (r.error || (Array.isArray(r.errors) && r.errors.join("；")));
			setEnableNote({ kind: "err", text: "启用失败：" + String(why || "未知错误") });
			return;
		}
		setEnabled(true);
		const errs = r.errors && r.errors.length ? "（" + r.errors.join("；") + "）" : "";
		setEnableNote({ kind: errs ? "pending" : "ok", text: "已启用 " + wizardLabelOf(platform) + errs });
		await loadDoctor();
		if (props.onChanged) props.onChanged();
		// 启用后自动复测；assumeOn 因为 props.platforms 这一刻可能还是旧值。
		await runTest(true);
	};

	// 修复：只认重新 GET /doctor 的结果。409 / 400 / 202 / manual 原样回报。
	const fix = async (id) => {
		setFixBusy(id);
		setDocNote(null);
		setFixNotes((prev) => {
			if (!prev || prev[id] === undefined) return prev || {};
			const next = Object.assign({}, prev);
			delete next[id];
			return next;
		});
		const r = await postDoctorFix(id);
		const receipt = fixReceipt(r.status, r.data);
		if (receipt.kind === "ok") {
			const snap = await loadDoctor();
			const still = !!(snap && Array.isArray(snap.entries) && snap.entries.some((e) => e && e.id === id));
			if (!snap) {
				setFixNotes((prev) => Object.assign({}, prev, { [id]: { kind: "err", text: "修复已执行，但重新检查失败；条目先按未修复显示" } }));
			} else if (still) {
				// 修复接口说通过了，重新检查却还在 —— 以重新检查为准。
				setFixNotes((prev) => Object.assign({}, prev, { [id]: { kind: "err", text: "修复接口回报已通过，但重新检查后条目仍在（以重新检查为准）" } }));
			} else {
				setDocNote({ kind: "ok", text: "已修复，重新检查通过" });
				if (props.onFixed) props.onFixed(id);
			}
		} else {
			setFixNotes((prev) => Object.assign({}, prev, { [id]: { kind: receipt.kind, text: receipt.text } }));
			if (receipt.entry) setPatched((prev) => Object.assign({}, prev, { [receipt.entry.id || id]: receipt.entry }));
		}
		setFixBusy("");
	};

	const finish = () => {
		setOpen(false);
		resetRun();
		if (props.onChanged) props.onChanged();
	};

	const rawEntries = doc && Array.isArray(doc.entries)
		? doc.entries.filter((e) => e && typeof e === "object" && e.id)
		: [];
	const allEntries = rawEntries.map((e) => (patched[e.id] ? patched[e.id] : e));
	const entries = wizardEntriesFor(allEntries, platform);
	const blockers = wizardBlockersFor(allEntries, platform);
	const blockerCounts = {};
	for (const p of WIZARD_PLATFORMS) blockerCounts[p.key] = wizardBlockersFor(allEntries, p.key).length;

	const gate = blockers.length
		? "先处理上面的 " + blockers.length + " 个阻断项"
		: step === 0 && !platform
			? "点一个平台选中，再点「下一步」"
			: step === 2 && !wizardTestPassed(test)
				? (test ? "测试未通过，修好后重测" : "先点「测试连接」")
				: step === 3 && !enabled
					? "启用后完成"
					: "";

	const nextLabel = step === 1 ? "保存并下一步" : step === 2 ? "下一步：启用" : "下一步";
	const canNext = !gate && !(step === 1 && busy === "fields");

	let body = null;
	if (step === 0) {
		body = h(WizardStepPlatform, {
			platform: platform, platforms: props.platforms, blockerCounts: blockerCounts,
			onSelect: selectPlatform,
		});
	} else if (step === 1) {
		body = h(WizardStepFields, {
			platform: platform, form: form, errors: formErr, onField: onField,
			login: props.login, qq: props.qq, wechat: props.wechat,
			onLoginStart: props.onLoginStart, onLoginCancel: props.onLoginCancel,
			onReloadConn: props.onReloadConnections,
		});
	} else if (step === 2) {
		body = h(WizardStepTest, {
			platform: platform, test: test, busy: testBusy, platformOn: platformOn(platform),
			onTest: () => runTest(false),
		});
	} else {
		body = h(WizardStepEnable, {
			platform: platform, platformOn: platformOn(platform), enabled: enabled,
			busy: busy === "enable", test: test, testBusy: testBusy, note: enableNote,
			blocked: blockers.length > 0,
			onEnable: enable, onTest: () => runTest(true),
		});
	}

	const stepChips = WIZARD_STEPS.map((label, i) => h("span", {
		key: WIZARD_STEP_KEYS[i],
		className: "fy-wizard-step" + (i === step ? " on" : "") + (i < step ? " done" : ""),
		"data-step": i,
	}, (i + 1) + ". " + label));

	return h("section", Object.assign({
		className: "fy-wizard",
		"data-wizard": open ? "open" : "closed",
		"data-step": open ? step : undefined,
		"data-wb-group": "always",
		"data-bento": "full",
	}, spotlightProps()),
		h("div", { className: "fy-wizard-head" },
			h("div", { className: "fy-wizard-title" }, "配置向导",
				open && platform ? h("span", { className: "fy-wizard-sub" }, " · " + wizardLabelOf(platform)) : null),
			h("div", { className: "fy-wizard-act" },
				open
					? h("button", { type: "button", className: "fy-btn fy-icon-btn", title: "收起向导", "aria-label": "收起向导", onClick: () => setOpen(false) }, "✕")
					: h("button", { type: "button", className: "fy-btn primary", onClick: () => setOpen(true) }, "按向导配置"))),
		!open ? h("div", { className: "fy-wizard-tip" }, "按四步配置一个平台：选平台 → 填必填 → 测试 → 启用。每一步都会列出医生发现的相关条目，可就地修复。") : null,
		open ? h("div", { className: "fy-wizard-steps", role: "list" }, stepChips) : null,
		open
			? h(WizardDoctor, {
				entries: entries, loading: docLoading, err: docErr, checkedAt: doc && doc.checkedAt,
				fixable: doc && Array.isArray(doc.fixable) ? doc.fixable : [],
				busyId: fixBusy, notes: fixNotes, note: docNote,
				onFix: fix, onReload: loadDoctor,
			})
			: null,
		open ? body : null,
		open && stepNote ? h("div", { className: "fy-wizard-note " + stepNote.kind, role: "status", "aria-live": "polite" }, stepNote.text) : null,
		open
			? h("div", { className: "fy-wizard-foot" },
				h("span", { className: "fy-wizard-gate" }, gate),
				h("div", { className: "fy-wizard-nav" },
					step > 0 ? h("button", { type: "button", className: "fy-btn", onClick: () => setStep(step - 1) }, "上一步") : null,
					step < 3
						? h("button", {
							type: "button", className: "fy-btn primary", disabled: !canNext,
							title: gate || undefined,
							onClick: () => {
								if (step === 0) setStep(1);
								else if (step === 1) return saveFields();
								else if (step === 2) setStep(3);
								return undefined;
							},
						}, nextLabel)
						: enabled
							? h("button", { type: "button", className: "fy-btn primary", onClick: finish }, "完成")
							: null))
			: null);
}

// 测试注册表（见 00-shell.js）。
__test.WizardPanel = WizardPanel;
