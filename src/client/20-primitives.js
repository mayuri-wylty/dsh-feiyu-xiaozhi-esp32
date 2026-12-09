function useStyles() {
	useEffect(() => {
		const id = "dsh-feiyu/client";
		if (document.getElementById(id)) return undefined;
		const tag = document.createElement("style");
		tag.id = id;
		tag.dataset.pluginCss = "dsh-feiyu/client";
		tag.textContent = CSS;
		document.head.appendChild(tag);
		return () => { try { tag.remove() } catch { /* ignore */ } };
	}, []);
}

// ── 可聚焦提示（T09）──────────────────────────────────────────────────
// 说明不再只靠原生 title：气泡常驻 DOM（role="tooltip"，触发元素用 aria-describedby 指向它），
// 显隐交给 CSS 的 :hover / :focus-within —— 鼠标悬停、键盘 Tab 聚焦都能看到，失焦即收起。
// 触发元素是真实按钮（Tip）或 tabIndex=0 的状态点，键盘可达。
let __uidSeq = 0;
function Tip(props) {
	const id = props.id || ("fy-tip-" + (++__uidSeq));
	const trigger = props.trigger !== false;
	return h("span", { className: "fy-tip" + (props.className ? " " + props.className : "") },
		props.children || null,
		trigger ? h("button", {
			type: "button", className: "fy-tip-btn", "aria-label": props.label || "说明", "aria-describedby": id,
		}, "?") : null,
		h("span", { className: "fy-tip-pop", role: "tooltip", id: id }, props.text));
}

// ── 原子组件 ──────────────────────────────────────────────────────────
function Card(props) {
	const attrs = Object.assign({ className: "fy-card" }, spotlightProps());
	if (props.id) attrs.id = props.id;
	if (props.wbGroup) attrs["data-wb-group"] = props.wbGroup;
	if (props.bento) attrs["data-bento"] = props.bento;
	return h("section", attrs,
		h("div", { className: "fy-card-head" },
			h("div", { className: "fy-card-title" }, props.title),
			props.extra || null),
		props.children);
}

// 可折叠分组（现仅用作通道卡内的 sub 子组）：内容始终挂在树里，仅 display 切换（开关/输入状态不受折叠影响）
function Group(props) {
	const [open, setOpen] = useState(!!props.defaultOpen);
	const bodyId = useRef("");
	if (!bodyId.current) bodyId.current = "fy-group-" + (++__uidSeq);
	return h("div", { className: "fy-group" + (props.sub ? " sub" : "") },
		h("button", { type: "button", className: "fy-group-head", "aria-expanded": open ? "true" : "false", "aria-controls": bodyId.current, onClick: () => setOpen(!open) },
			(open ? "▾ " : "▸ ") + props.title),
		h("div", { id: bodyId.current, className: "fy-group-body", style: { display: open ? "flex" : "none" } }, props.children));
}

// ── UI 原语（T2 新增；暂未接入任何卡片，旧 CSS 类/旧组件不动）────────────────

// ===== normNum =====
// 数字输入归一化：空串 → 默认值；其余 Math.max(0, Number(raw) || 0)（非数字→0，负数→0）。
// null/undefined 视作空。纯函数，经 exports.__test 暴露。
function normNum(raw, dflt) {
	const d = dflt === undefined ? 0 : dflt;
	if (raw === null || raw === undefined) return d;
	return String(raw).trim() === "" ? d : Math.max(0, Number(raw) || 0);
}

// ===== Field =====
// 一行 = 标签 + 控件 + 可选单位后缀（后缀在控件右侧同一行）
// htmlFor（可选）= 关联控件的 id；传了就用 <label for>，键盘/读屏能读到控件名称
function Field(props) {
	return h("div", { className: "fy-row fy-field" },
		props.label ? (props.htmlFor
			? h("label", { className: "fy-label", htmlFor: props.htmlFor }, props.label)
			: h("span", { className: "fy-label" }, props.label)) : null,
		props.children,
		props.suffix ? h("span", { className: "fy-suffix" }, props.suffix) : null);
}

// ===== Toggle =====
// 复用 .fy-switch；danger 时开启态为红色（.fy-danger）
function Toggle(props) {
	return h("button", {
		type: "button",
		className: "fy-switch" + (props.on ? " on" : "") + (props.danger ? " fy-danger" : ""),
		role: "switch",
		"aria-checked": props.on ? "true" : "false",
		"aria-label": props.label || "",
		"data-key": props.name,
		disabled: props.disabled,
		onClick: () => props.onChange(!props.on),
	}, h("i"));
}

// ===== NumberField =====
// 数值框（输入时本地缓冲，失焦才 onCommit(归一化后的数)）+ 可选同行"不限"小开关（开启时数值框 disabled）
// 额外可选 props：dflt（空值时的默认，缺省 0）、placeholder
function NumberField(props) {
	const [text, setText] = useState(null);
	const idRef = useRef("");
	if (!idRef.current) idRef.current = "fy-num-" + (++__uidSeq);
	const shown = text === null ? (props.value === null || props.value === undefined ? "" : props.value) : text;
	const commit = () => {
		if (text === null) return;
		let n = normNum(text, props.dflt);
		if (props.min !== undefined && n < props.min) n = props.min;
		if (props.max !== undefined && n > props.max) n = props.max;
		setText(null);
		if (props.onCommit) props.onCommit(n);
	};
	return h(Field, { label: props.label, suffix: props.suffix, htmlFor: idRef.current },
		h("input", {
			id: idRef.current,
			className: "fy-input fy-w-sm", type: "number", min: props.min, max: props.max,
			value: shown, placeholder: props.placeholder,
			disabled: !!props.unlimited,
			onChange: (e) => setText(e.target.value),
			onBlur: commit,
		}),
		props.onUnlimited
			? h("span", { className: "fy-unl" },
				h(Toggle, { on: !!props.unlimited, label: (props.label ? props.label + " " : "") + "不限", onChange: props.onUnlimited }),
				h("span", { className: "fy-unl-label" }, "不限"))
			: null);
}

// ── 定制几何图标（零外部依赖，替换通用齿轮，适配会话页与设置页侧边栏）──────
function KoiIcon(props) {
	const size = (props && props.size) || 18;
	const cls = props && props.className ? props.className : undefined;
	return h("svg", {
		width: size, height: size, viewBox: "0 0 24 24", fill: "none",
		stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round",
		className: cls, "aria-hidden": "true",
	},
		h("path", { d: "M 5 12 C 7.5 6.8 14 6.5 18.8 12 C 14 17.5 7.5 17.2 5 12 Z" }),
		h("path", { d: "M 5 12 L 2.2 8.4 M 5 12 L 2.2 15.6" }),
		h("path", { d: "M 11.4 8.2 Q 13.6 5.2 16 6.4" }),
		h("path", { d: "M 11.2 15.6 Q 13 18.2 15.2 17.3" }),
		h("circle", { cx: 14.8, cy: 11.3, r: 1.05, fill: "currentColor", stroke: "none" }));
}

function GalaxyIcon(props) {
	const size = (props && props.size) || 18;
	const cls = props && props.className ? props.className : undefined;
	return h("svg", {
		width: size, height: size, viewBox: "0 0 24 24", fill: "none",
		stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round",
		className: cls, "aria-hidden": "true",
	},
		h("circle", { cx: 12, cy: 12, r: 2.4, fill: "currentColor", stroke: "none" }),
		h("ellipse", { cx: 12, cy: 12, rx: 9.2, ry: 4.1, transform: "rotate(-28 12 12)" }),
		h("ellipse", { cx: 12, cy: 12, rx: 9.2, ry: 4.1, transform: "rotate(32 12 12)", opacity: 0.55 }),
		h("circle", { cx: 18.2, cy: 7.4, r: 1.2, fill: "currentColor", stroke: "none" }),
		h("circle", { cx: 5.8, cy: 16.4, r: 1.0, fill: "currentColor", stroke: "none" }));
}

function ArrowUpRightIcon(props) {
	const size = (props && props.size) || 14;
	return h("svg", {
		width: size, height: size, viewBox: "0 0 16 16", fill: "none",
		stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round",
		"aria-hidden": "true",
	},
		h("path", { d: "M 5 11 L 11 5" }),
		h("path", { d: "M 6 5 L 11 5 L 11 10" }));
}

function ChannelGlyph(props) {
	const ch = String((props && props.channel) || "");
	const size = (props && props.size) || 14;
	const common = {
		width: size, height: size, viewBox: "0 0 16 16", fill: "none",
		stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round",
		className: "fy-ch-glyph", "aria-hidden": "true",
	};
	if (ch === "bilibili") {
		return h("svg", common,
			h("rect", { x: 2, y: 4.5, width: 12, height: 9, rx: 2.2 }),
			h("path", { d: "M 5.5 2.3 L 7 4.5 M 10.5 2.3 L 9 4.5 M 6 8.3 L 6 9.8 M 10 8.3 L 10 9.8" }));
	}
	if (ch === "douyin") {
		return h("svg", common,
			h("path", { d: "M 9.6 2.5 L 9.6 10.4 A 2.6 2.6 0 1 1 7 7.8" }),
			h("path", { d: "M 9.6 3.2 C 10.6 4.8 11.9 5.5 13.4 5.7" }));
	}
	if (ch === "qq") {
		return h("svg", common,
			h("circle", { cx: 8, cy: 6.8, r: 3.6 }),
			h("path", { d: "M 4.2 13.4 C 4.8 10.8 11.2 10.8 11.8 13.4" }));
	}
	if (ch === "wechat") {
		return h("svg", common,
			h("path", { d: "M 6.5 3.2 C 3.8 3.2 2 5 2 7.2 C 2 8.5 2.7 9.6 3.9 10.3 L 3.3 12.2 L 5.4 11.1 C 5.8 11.2 6.1 11.2 6.5 11.2" }),
			h("ellipse", { cx: 10.4, cy: 9.8, rx: 3.6, ry: 2.9 }));
	}
	if (ch === "esp32") {
		return h("svg", common,
			h("rect", { x: 4.5, y: 4.5, width: 7, height: 7, rx: 1.5 }),
			h("path", { d: "M 6.5 2 L 6.5 4.5 M 9.5 2 L 9.5 4.5 M 6.5 11.5 L 6.5 14 M 9.5 11.5 L 9.5 14 M 2 6.5 L 4.5 6.5 M 2 9.5 L 4.5 9.5 M 11.5 6.5 L 14 6.5 M 11.5 9.5 L 14 9.5" }));
	}
	return null;
}

// ===== ProbabilitySlider =====
// 0–1 触感弹簧滑条 + 百分比胶囊 + 精确数值输入（完整兼容键盘与失焦保存）
function ProbabilitySlider(props) {
	const rawNum = Number(props.value);
	const clamped = Number.isFinite(rawNum) ? Math.max(0, Math.min(1, rawNum)) : 0;
	const pct = Math.round(clamped * 100);
	const commit = (v) => {
		if (props.onCommit) props.onCommit({ target: { value: v } });
	};
	return h("div", { className: "fy-prob" },
		h("div", { className: "fy-range-wrap" },
			h("input", {
				type: "range",
				className: "fy-range",
				min: 0, max: 1, step: 0.05,
				value: clamped,
				"aria-label": (props.label || "概率") + "滑条",
				style: { "--pct": pct + "%" },
				onChange: (e) => { if (props.onChange) props.onChange(e); },
				onPointerUp: (e) => commit(e.target.value),
				onKeyUp: (e) => {
					if (e && (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End")) {
						commit(e.target.value);
					}
				},
				onBlur: (e) => commit(e.target.value),
			})),
		h("span", { className: "fy-range-val" }, pct + "%"),
		h("input", {
			id: props.id,
			type: "number",
			min: 0, max: 1, step: 0.05,
			className: props.inputClassName || "fy-input fy-w-xs",
			value: props.value,
			onChange: props.onChange,
			onBlur: props.onCommit,
		}));
}

// ===== Segmented =====
// options: [{value,label,danger?}]；零 Hook 物理滑动光学滑块（真实浏览器经 ref 回调写 --seg-x/--seg-w，无 DOM 度量时无缝退化为实底选中态）
function Segmented(props) {
	const opts = props.options || [];
	const activeOpt = opts.find((o) => o.value === props.value) || null;
	const syncThumb = (el) => {
		if (!el || !el.parentNode || typeof el.offsetWidth !== "number" || el.offsetWidth <= 0) return;
		if (el.parentNode.style && typeof el.parentNode.style.setProperty === "function") {
			el.parentNode.style.setProperty("--seg-x", el.offsetLeft + "px");
			el.parentNode.style.setProperty("--seg-w", el.offsetWidth + "px");
		}
		if (el.parentNode.classList && typeof el.parentNode.classList.add === "function") {
			el.parentNode.classList.add("has-thumb");
		}
	};
	return h("div", { className: "fy-seg", role: "radiogroup" },
		h("span", {
			className: "fy-seg-thumb" + (activeOpt && activeOpt.danger ? " danger" : ""),
			"aria-hidden": "true",
		}),
		opts.map((o) => {
			const isOn = props.value === o.value;
			return h("button", {
				key: String(o.value),
				ref: isOn ? syncThumb : undefined,
				type: "button",
				role: "radio",
				"aria-checked": isOn ? "true" : "false",
				className: "fy-seg-opt" + (isOn ? " on" : "") + (o.danger ? " danger" : ""),
				onClick: () => props.onChange(o.value),
			}, o.label);
		}));
}

// ===== StatusDot =====
// state: 'ok' | 'warn' | 'off'（其余按 off）；'unknown' / 'idle' = 还没探测，灰点
// tip（可选）= 具体原因：传入后状态点变成可聚焦（tabIndex=0）的展示点，
// aria-describedby 指向常驻气泡，聚焦/悬停即显示；不传时保持纯展示 + 原生 title 兜底。
function StatusDot(props) {
	const s = props.state === "ok" || props.state === "warn" ? props.state
		: (props.state === "unknown" || props.state === "idle") ? "idle" : "off";
	const txt = { ok: "正常", warn: "注意", off: "异常", idle: "未检测" }[s];
	const reason = props.tip || "";
	if (!reason) {
		return h("span", { className: "fy-dot-" + s, role: "img", title: props.title || txt, "aria-label": txt });
	}
	const id = props.tipId || ("fy-tip-" + (++__uidSeq));
	return h("span", {
		className: "fy-dot-" + s, role: "img", tabIndex: 0,
		"aria-label": txt, "aria-describedby": id,
	}, h("span", { className: "fy-tip-pop", role: "tooltip", id: id }, reason));
}

// ===== ChannelCard =====
// 卡头 = 几何图标 + 名称 + StatusDot ｜ 右侧：启用开关槽(toggle) + 主动作槽(action)；root 带 id/data-channel/data-enabled
function ChannelCard(props) {
	const attrs = Object.assign({
		className: "fy-card fy-channel",
		id: props.id,
		"data-wb-group": props.wbGroup || "channels",
		"data-bento": props.bento || "half",
	}, spotlightProps());
	if (props.channel) attrs["data-channel"] = props.channel;
	if (props.enabled !== undefined) attrs["data-enabled"] = props.enabled ? "true" : "false";
	return h("section", attrs,
		h("div", { className: "fy-card-head" },
			h("div", { className: "fy-card-title" },
				props.channel ? h(ChannelGlyph, { channel: props.channel }) : null,
				props.title,
				props.state ? h(StatusDot, { state: props.state, tip: props.stateTitle, tipId: props.id ? props.id + "-state-tip" : undefined }) : null),
			props.toggle
				? h("div", { className: "fy-card-act" }, props.toggle, props.action || null)
				: (props.action || null)),
		props.children);
}

// ===== DangerZone =====
// 折叠头显示 summary（调用方传字符串）；内容始终挂在树里，仅 display 切换；active=true 时左轨脉冲警示
function DangerZone(props) {
	const [open, setOpen] = useState(!!props.defaultOpen);
	const bodyId = useRef("");
	if (!bodyId.current) bodyId.current = "fy-zone-" + (++__uidSeq);
	return h("div", { className: "fy-zone", "data-active": props.active ? "true" : undefined },
		h("button", { type: "button", className: "fy-zone-head", "aria-expanded": open ? "true" : "false", "aria-controls": bodyId.current, onClick: () => setOpen(!open) },
			h("span", null, (open ? "▾ " : "▸ ") + props.title),
			props.summary ? h("span", { className: "fy-zone-summary" }, props.summary) : null),
		h("div", { id: bodyId.current, className: "fy-zone-body", style: { display: open ? "flex" : "none" } }, props.children));
}

// ===== useSave =====
// useSave({save}) → { commitProps(path, label, opts?) }
//   path 如 "douyin.freeRoam.maxVideos"；返回 { onBlur, className }，onBlur 失焦时 save(嵌套补丁, label)，
//   成功后给该输入框短暂加 fy-flash（不弹"已保存"文字）。
//   opts.className = 基础类（会与 fy-flash 合并，返回对象可直接 spread）；opts.parse = 值转换（默认原样字符串）。
function useSave(opts) {
	const save = opts && opts.save;
	const [flashPath, setFlashPath] = useState("");
	const timer = useRef(0);
	useEffect(() => () => clearTimeout(timer.current), []);
	const commitProps = (path, label, o) => {
		const parse = (o && o.parse) || ((v) => v);
		const base = (o && o.className) || "";
		const cls = (base ? base + " " : "") + (flashPath === path ? "fy-flash" : "");
		return {
			className: cls.trim(),
			onBlur: async (e) => {
				let patch = parse(e && e.target ? e.target.value : undefined);
				const keys = String(path).split(".");
				for (let i = keys.length - 1; i >= 0; i--) patch = { [keys[i]]: patch };
				const ok = await save(patch, label);
				if (ok === false) return;
				setFlashPath(path);
				clearTimeout(timer.current);
				timer.current = setTimeout(() => setFlashPath(""), 900);
			},
		};
	};
	return { commitProps: commitProps };
}

// ===== FreeBrowse =====
// 抖音 / B站 共用的"自由刷"四行（启用、不限量、最大条数、最长时长）。外层标题/折叠由调用方决定。
// toggleFreeRoam(platform, on) 是旧代码里启停服务的回调（可选）。"不限量"开启时两个数值框置灰。
const FREE_BROWSE = {
	douyin: {
		cfgKey: "douyin", svc: "douyin", pre: "douyin",
		onMsg: "已开启抖音自由刷", offMsg: "已关闭抖音自由刷",
		videosMsg: "抖音自由刷条数已保存", minutesMsg: "抖音自由刷时长已保存",
	},
	bili: {
		cfgKey: "bilibili", svc: "bilibili", pre: "bili",
		onMsg: "已开启 B站自由刷", offMsg: "已关闭 B站自由刷",
		videosMsg: "B站自由刷条数已保存", minutesMsg: "B站自由刷时长已保存",
	},
};
function FreeBrowse(props) {
	const { draft, setDraft, save, toggleFreeRoam } = props;
	const c = FREE_BROWSE[props.platform];
	const kRoam = c.pre + "FreeRoam", kUnl = c.pre + "Unlimited", kVid = c.pre + "MaxVideos", kMin = c.pre + "MaxMinutes";
	const patch = (k, v) => ({ [c.cfgKey]: { freeRoam: { [k]: v } } });
	const set = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }));
	return h(react.Fragment, null,
		h(Field, { label: "启用" },
			h(Toggle, {
				on: draft[kRoam],
				name: kRoam,
				label: (props.platform === "bili" ? "B站" : "抖音") + "自由刷 启用",
				onChange: (v) => {
					set(kRoam, v);
					save(patch("enabled", v), v ? c.onMsg : c.offMsg);
					if (toggleFreeRoam) toggleFreeRoam(c.svc, v);
				},
			})),
		h(Field, { label: "不限量" },
			h(Toggle, {
				on: draft[kUnl],
				name: kUnl,
				label: (props.platform === "bili" ? "B站" : "抖音") + "自由刷 不限量",
				onChange: (v) => {
					set(kUnl, v);
					save(patch("unlimited", v), v ? "自由：不限条数/时长" : "按下面限度刷");
				},
			})),
		h(NumberField, {
			label: "最大条数", suffix: "条", value: draft[kVid], min: 0, unlimited: !!draft[kUnl],
			onCommit: (n) => { set(kVid, n); save(patch("maxVideos", n), c.videosMsg); },
		}),
		h(NumberField, {
			label: "最长时长", suffix: "分钟", value: draft[kMin], min: 0, unlimited: !!draft[kUnl],
			onCommit: (n) => { set(kMin, n); save(patch("maxMinutes", n), c.minutesMsg); },
		}));
}

// 测试注册表（见 00-shell.js）：本文件对外暴露的原语。
__test.Card = Card;
__test.normNum = normNum;
__test.Field = Field;
__test.NumberField = NumberField;
__test.Toggle = Toggle;
__test.Segmented = Segmented;
__test.StatusDot = StatusDot;
__test.Tip = Tip;
__test.ChannelCard = ChannelCard;
__test.DangerZone = DangerZone;
__test.FreeBrowse = FreeBrowse;
__test.useSave = useSave;
__test.KoiIcon = KoiIcon;
__test.GalaxyIcon = GalaxyIcon;
__test.ArrowUpRightIcon = ArrowUpRightIcon;
__test.ChannelGlyph = ChannelGlyph;
__test.ProbabilitySlider = ProbabilitySlider;
