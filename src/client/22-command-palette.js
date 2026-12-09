// ===== CommandPalette (T02) =====
// 全局 Ctrl+K / ⌘K 瞬时命令舱：纯函数检索排序 + 无障碍光学玻璃模态面板。
// 严守 Hook 白名单（useState / useEffect / useCallback / useRef）与扁平 hookIndex 稳定性。

let __cmdUidSeq = 0;

function cmdScore(cmd, q, tokens) {
	const title = String(cmd.title == null ? "" : cmd.title).toLowerCase();
	const group = String(cmd.group == null ? "" : cmd.group).toLowerCase();
	const badge = String(cmd.badge == null ? "" : cmd.badge).toLowerCase();
	const rawKw = Array.isArray(cmd.keywords)
		? cmd.keywords
		: (typeof cmd.keywords === "string" && cmd.keywords ? [cmd.keywords] : []);
	const kws = [];
	for (let i = 0; i < rawKw.length; i++) {
		if (rawKw[i] != null && rawKw[i] !== "") kws.push(String(rawKw[i]).toLowerCase());
	}

	if (title === q) return 0;
	if (title.startsWith(q)) return 1;
	if (title.includes(q)) return 2;

	for (let i = 0; i < kws.length; i++) {
		if (kws[i] === q || kws[i].startsWith(q)) return 3;
	}
	if (group.startsWith(q) || badge.startsWith(q)) return 3;

	if (group.includes(q) || badge.includes(q)) return 4;
	for (let i = 0; i < kws.length; i++) {
		if (kws[i].includes(q)) return 4;
	}

	if (tokens.length > 1) {
		const hay = title + " " + group + " " + badge + (kws.length ? " " + kws.join(" ") : "");
		for (let i = 0; i < tokens.length; i++) {
			if (!hay.includes(tokens[i])) return -1;
		}
		let allInTitle = true;
		for (let i = 0; i < tokens.length; i++) {
			if (!title.includes(tokens[i])) {
				allInTitle = false;
				break;
			}
		}
		if (allInTitle) return title.startsWith(tokens[0]) ? 5 : 6;
		return 7;
	}

	return -1;
}

// 过滤并按相关度排序指令：标题精确/前缀命中 > 标题包含 > 分组/关键词/徽标命中；空查询保持原序。
function filterCommands(commands, query) {
	if (!Array.isArray(commands) || !commands.length) return [];
	const q = String(query == null ? "" : query).trim().toLowerCase();
	if (!q) {
		const out = [];
		for (let i = 0; i < commands.length; i++) {
			if (commands[i] && typeof commands[i] === "object") out.push(commands[i]);
		}
		return out;
	}
	const tokens = q.split(/\s+/).filter(Boolean);
	const scored = [];
	for (let i = 0; i < commands.length; i++) {
		const cmd = commands[i];
		if (!cmd || typeof cmd !== "object") continue;
		const s = cmdScore(cmd, q, tokens);
		if (s >= 0) scored.push({ cmd: cmd, score: s, idx: i });
	}
	scored.sort((a, b) => (a.score !== b.score ? a.score - b.score : a.idx - b.idx));
	const res = [];
	for (let i = 0; i < scored.length; i++) res.push(scored[i].cmd);
	return res;
}

// 按 group 归组并同步产出视觉顺序一致的扁平索引数组（确保键盘上下移动与视觉行序完全吻合）。
function cmdGroupList(items) {
	const groupMap = Object.create(null);
	const groups = [];
	for (let i = 0; i < items.length; i++) {
		const cmd = items[i];
		const gName = cmd && cmd.group ? String(cmd.group) : "通用";
		let bucket = groupMap[gName];
		if (!bucket) {
			bucket = { name: gName, items: [] };
			groupMap[gName] = bucket;
			groups.push(bucket);
		}
		bucket.items.push(cmd);
	}
	const flat = [];
	for (let gi = 0; gi < groups.length; gi++) {
		const list = groups[gi].items;
		for (let ii = 0; ii < list.length; ii++) {
			flat.push(list[ii]);
		}
	}
	return { groups: groups, flat: flat };
}

function cmdResolveActive(flat, activeIdx) {
	if (!flat.length) return -1;
	if (activeIdx >= 0 && activeIdx < flat.length && !flat[activeIdx].disabled) return activeIdx;
	for (let i = 0; i < flat.length; i++) {
		if (!flat[i].disabled) return i;
	}
	return -1;
}

function cmdStepIndex(flat, fromIdx, delta) {
	const n = flat.length;
	if (!n) return -1;
	const start = fromIdx < 0 ? (delta > 0 ? -1 : 0) : fromIdx;
	for (let step = 1; step <= n; step++) {
		const idx = ((start + delta * step) % n + n) % n;
		if (!flat[idx].disabled) return idx;
	}
	return -1;
}

function CommandPalette(props) {
	const open = !!(props && props.open);
	const onClose = props && typeof props.onClose === "function" ? props.onClose : null;
	const commands = props && Array.isArray(props.commands) ? props.commands : [];
	const placeholder = (props && props.placeholder) || "搜索指令、通道或快捷操作…";
	const dialogTitle = (props && props.title) || "快捷指令舱";

	// 所有 Hook 必须在 `if (!open) return null` 之前无条件调用，保证扁平 hookIndex 恒定。
	const [uid] = useState(() => "fy-cmd-" + (++__cmdUidSeq));
	const [query, setQuery] = useState("");
	const [activeIdx, setActiveIdx] = useState(0);
	const inputRef = useRef(null);
	const listRef = useRef(null);
	const backdropDownRef = useRef(null);

	const filtered = open ? filterCommands(commands, query) : [];
	const grouped = open ? cmdGroupList(filtered) : { groups: [], flat: [] };
	const flat = grouped.flat;
	const safeIdx = cmdResolveActive(flat, activeIdx);

	useEffect(() => {
		if (!open) {
			setQuery("");
			setActiveIdx(0);
			return undefined;
		}
		setActiveIdx(0);
		let rafId = 0;
		const focusInput = () => {
			try {
				const el = inputRef.current;
				if (el && typeof el.focus === "function") {
					try { el.focus({ preventScroll: true }); }
					catch { el.focus(); }
				}
			} catch {}
		};
		focusInput();
		if (typeof requestAnimationFrame === "function") {
			rafId = requestAnimationFrame(focusInput);
		}
		return () => {
			if (rafId && typeof cancelAnimationFrame === "function") {
				try { cancelAnimationFrame(rafId); } catch {}
			}
		};
	}, [open]);

	useEffect(() => {
		if (!open) return undefined;
		if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
		const onWinKey = (e) => {
			if (!e || e.defaultPrevented) return;
			if (e.key === "Escape") {
				if (typeof e.preventDefault === "function") e.preventDefault();
				if (onClose) onClose();
			}
		};
		window.addEventListener("keydown", onWinKey);
		return () => {
			if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
				window.removeEventListener("keydown", onWinKey);
			}
		};
	}, [open, onClose]);

	useEffect(() => {
		if (!open || safeIdx < 0) return undefined;
		try {
			const box = listRef.current;
			if (!box || typeof box.querySelector !== "function") return undefined;
			const row = box.querySelector('[data-cmd-idx="' + safeIdx + '"]');
			if (row && typeof row.scrollIntoView === "function") {
				row.scrollIntoView({ block: "nearest" });
			}
		} catch {}
		return undefined;
	}, [open, safeIdx]);

	if (!open) return null;

	const listId = uid + "-list";
	const activeOptId = safeIdx >= 0 ? (uid + "-opt-" + safeIdx) : undefined;

	const runItem = (cmd) => {
		if (!cmd || cmd.disabled) return;
		try {
			if (typeof cmd.run === "function") cmd.run();
		} finally {
			if (onClose) onClose();
		}
	};

	const stopEvt = (e) => {
		if (e && typeof e.preventDefault === "function") e.preventDefault();
		if (e && typeof e.stopPropagation === "function") e.stopPropagation();
	};

	const handleKeyDown = (e) => {
		if (!e || e.isComposing || e.keyCode === 229) return;
		const k = e.key;
		if (k === "Escape") {
			stopEvt(e);
			if (onClose) onClose();
			return;
		}
		if (k === "ArrowDown") {
			stopEvt(e);
			const next = cmdStepIndex(flat, safeIdx, 1);
			if (next >= 0) setActiveIdx(next);
			return;
		}
		if (k === "ArrowUp") {
			stopEvt(e);
			const prev = cmdStepIndex(flat, safeIdx, -1);
			if (prev >= 0) setActiveIdx(prev);
			return;
		}
		if (k === "Enter") {
			stopEvt(e);
			const cur = safeIdx >= 0 ? flat[safeIdx] : null;
			if (cur && !cur.disabled) runItem(cur);
		}
	};

	const handleBackdropMouseDown = (e) => {
		backdropDownRef.current = !!(e && e.target === e.currentTarget);
	};

	const handleBackdropClick = (e) => {
		const downOnBackdrop = backdropDownRef.current;
		backdropDownRef.current = null;
		if (!e) {
			if (onClose) onClose();
			return;
		}
		if (e.target === e.currentTarget && downOnBackdrop !== false) {
			if (onClose) onClose();
		}
	};

	const handleClear = () => {
		setQuery("");
		setActiveIdx(0);
		try {
			const el = inputRef.current;
			if (el && typeof el.focus === "function") el.focus();
		} catch {}
	};

	const boxAttrs = Object.assign({
		className: "fy-cmd-box",
		role: "dialog",
		"aria-modal": "true",
		"aria-label": dialogTitle,
		onKeyDown: handleKeyDown,
		onClick: (e) => { if (e && typeof e.stopPropagation === "function") e.stopPropagation(); },
	}, typeof spotlightProps === "function" ? spotlightProps() : {});

	let cursor = 0;
	const groupNodes = grouped.groups.map((grp) => h("div", {
		key: grp.name,
		className: "fy-cmd-group",
		role: "group",
		"aria-label": grp.name,
	},
		h("div", { className: "fy-cmd-group-label", "aria-hidden": "true" }, grp.name),
		grp.items.map((cmd) => {
			const idx = cursor++;
			const isDisabled = !!cmd.disabled;
			const isActive = !isDisabled && idx === safeIdx;
			const optId = uid + "-opt-" + idx;
			const cls = "fy-cmd-item"
				+ (isActive ? " active" : "")
				+ (cmd.danger ? " danger" : "")
				+ (isDisabled ? " disabled" : "");
			return h("button", {
				key: cmd.id != null ? String(cmd.id) : String(idx),
				id: optId,
				type: "button",
				role: "option",
				className: cls,
				"aria-selected": isActive ? "true" : "false",
				"aria-disabled": isDisabled ? "true" : undefined,
				disabled: isDisabled,
				"data-cmd-id": cmd.id != null ? String(cmd.id) : undefined,
				"data-cmd-idx": String(idx),
				onMouseEnter: () => { if (!isDisabled) setActiveIdx(idx); },
				onClick: () => runItem(cmd),
			},
				h("span", { className: "fy-cmd-item-main" },
					cmd.danger ? h("span", { className: "fy-cmd-danger-dot", "aria-hidden": "true" }) : null,
					h("span", { className: "fy-cmd-item-title" }, cmd.title || "")),
				(cmd.badge || cmd.shortcut) ? h("span", { className: "fy-cmd-item-meta" },
					cmd.badge ? h("span", { className: "fy-cmd-badge" }, String(cmd.badge)) : null,
					cmd.shortcut ? h("kbd", { className: "fy-cmd-kbd" }, String(cmd.shortcut)) : null) : null);
		})));

	return h("div", {
		className: "fy-cmd-backdrop",
		role: "presentation",
		onMouseDown: handleBackdropMouseDown,
		onClick: handleBackdropClick,
	},
		h("div", boxAttrs,
			h("div", { className: "fy-cmd-search" },
				h("svg", {
					className: "fy-cmd-search-icon",
					width: 16, height: 16, viewBox: "0 0 16 16",
					fill: "none", "aria-hidden": "true",
				},
					h("circle", { cx: "7", cy: "7", r: "4.8", stroke: "currentColor", strokeWidth: "1.6" }),
					h("path", { d: "M 10.7 10.7 L 14.2 14.2", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round" })),
				h("input", {
					ref: inputRef,
					type: "text",
					className: "fy-cmd-input",
					role: "combobox",
					"aria-expanded": "true",
					"aria-controls": listId,
					"aria-activedescendant": activeOptId,
					"aria-autocomplete": "list",
					"aria-label": placeholder,
					autoComplete: "off",
					spellCheck: false,
					value: query,
					placeholder: placeholder,
					onChange: (e) => {
						setQuery(e && e.target ? String(e.target.value || "") : "");
						setActiveIdx(0);
					},
					onKeyDown: handleKeyDown,
				}),
				query ? h("button", {
					type: "button",
					className: "fy-cmd-clear",
					"aria-label": "清空搜索",
					onClick: handleClear,
				}, "×") : null,
				h("button", {
					type: "button",
					className: "fy-cmd-esc",
					"aria-label": "关闭命令舱",
					onClick: () => { if (onClose) onClose(); },
				}, "Esc")),
			h("div", {
				ref: listRef,
				id: listId,
				className: "fy-cmd-list",
				role: "listbox",
				"aria-label": dialogTitle,
			},
				flat.length > 0
					? groupNodes
					: h("div", { className: "fy-cmd-empty", role: "status" },
						h("svg", {
							className: "fy-cmd-empty-icon",
							width: 28, height: 28, viewBox: "0 0 28 28",
							fill: "none", "aria-hidden": "true",
						},
							h("circle", { cx: "14", cy: "14", r: "10.5", stroke: "currentColor", strokeWidth: "1.4", strokeDasharray: "3 3", opacity: "0.55" }),
							h("circle", { cx: "14", cy: "14", r: "3.2", stroke: "currentColor", strokeWidth: "1.5" })),
						h("span", { className: "fy-cmd-empty-text" }, "没有匹配的指令"))),
			h("div", { className: "fy-cmd-foot", "aria-hidden": "true" },
				h("span", { className: "fy-cmd-foot-keys" },
					h("span", { className: "fy-cmd-foot-item" }, h("kbd", { className: "fy-cmd-kbd" }, "↑↓"), "切换"),
					h("span", { className: "fy-cmd-foot-item" }, h("kbd", { className: "fy-cmd-kbd" }, "Enter"), "执行"),
					h("span", { className: "fy-cmd-foot-item" }, h("kbd", { className: "fy-cmd-kbd" }, "Esc"), "关闭")),
				h("span", { className: "fy-cmd-foot-meta" },
					props && props.title ? h("span", { className: "fy-cmd-foot-scope" }, props.title) : null,
					h("span", { className: "fy-cmd-foot-count" }, flat.length + " 项")))));
}

__test.filterCommands = filterCommands;
__test.CommandPalette = CommandPalette;
