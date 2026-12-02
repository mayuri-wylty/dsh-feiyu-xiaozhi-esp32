// ===== QuotaRow / isZeroNum（B站·抖音卡共用）=====
// 数值是否为"显式 0"（=不限）：空串不算（空串落到默认值）
function isZeroNum(v) { return v !== null && v !== undefined && String(v).trim() !== "" && Number(v) === 0; }

// 一行 = 标签 + 开关 + 日额度输入框(+单位后缀) + 同行"不限"小开关。输入本地缓冲，失焦才 onCommit(归一化数)。
// props: label, toggleLabel, on, danger, onToggle(v), value, suffix, dflt, max, onCommit(n)
function QuotaRow(props) {
	const [text, setText] = useState(null);
	const idRef = useRef("");
	if (!idRef.current) idRef.current = "fy-quota-" + (++__uidSeq);
	const zero = isZeroNum(props.value);
	const shown = text === null ? (props.value === null || props.value === undefined ? "" : props.value) : text;
	const commit = () => {
		if (text === null) return;
		let n = normNum(text, props.dflt);
		if (props.max !== undefined && n > props.max) n = props.max;
		setText(null);
		props.onCommit(n);
	};
	return h(Field, { label: props.label, htmlFor: idRef.current },
		h(Toggle, { on: props.on, name: props.toggleLabel, label: props.label, danger: props.danger, onChange: props.onToggle }),
		h("input", {
			id: idRef.current,
			className: "fy-input fy-w-xs", type: "number", min: 0, max: props.max, value: shown,
			disabled: zero, onChange: (e) => setText(e.target.value), onBlur: commit,
		}),
		props.suffix ? h("span", { className: "fy-suffix" }, props.suffix) : null,
		h("span", { className: "fy-unl" },
			h(Toggle, { on: zero, label: (props.label ? props.label + " " : "") + "不限", onChange: (v) => props.onCommit(v ? 0 : props.dflt) }),
			h("span", { className: "fy-unl-label" }, "不限")));
}

// 测试注册表（见 00-shell.js）。
__test.QuotaRow = QuotaRow;
__test.isZeroNum = isZeroNum;
