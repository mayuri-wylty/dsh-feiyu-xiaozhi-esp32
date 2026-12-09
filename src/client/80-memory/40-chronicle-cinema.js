// ===== Chronicle Cinema (时光胶片) =====
// 月记丝带 · 日故事胶片卡 · 全息梦境卡 · 跨平台情景胶卷，织在一根发光的时间脊线上，
// 右缘 44px 日期刻度轨支持悬停放大镜与点击平滑跳转。

const MEM_CC_FILTERS = [
	{ id: "all", label: "全部" },
	{ id: "story", label: "日故事" },
	{ id: "dream", label: "梦境" },
	{ id: "journal", label: "月记" },
	{ id: "ep", label: "对话情景" },
];

const memDayLabel = (day) => {
	const key = String(day || "");
	const today = localToday();
	const back = Math.round((Date.parse(today + "T12:00:00") - Date.parse(key + "T12:00:00")) / 86400000);
	const tag = back === 0 ? "今天" : back === 1 ? "昨天" : back === 2 ? "前天" : "";
	return { md: key.slice(5).replace("-", "月") + "日", week: memWeekdayOf(key), tag: tag };
};

// 查询词高亮：返回字符串与 <mark> 交织的子节点
function memHighlight(text, query) {
	const src = String(text == null ? "" : text);
	const q = String(query || "").trim();
	if (!q) return src;
	const lower = src.toLowerCase();
	const needle = q.toLowerCase();
	const out = [];
	let from = 0;
	let at = lower.indexOf(needle, from);
	let n = 0;
	while (at >= 0 && n < 12) {
		if (at > from) out.push(src.slice(from, at));
		out.push(h("mark", { className: "fy-cc-mark", key: "m" + n }, src.slice(at, at + needle.length)));
		from = at + needle.length;
		at = lower.indexOf(needle, from);
		n++;
	}
	if (from < src.length) out.push(src.slice(from));
	return out.length ? out : src;
}

const memHasText = (text, query) => {
	const q = String(query || "").trim().toLowerCase();
	return !!q && String(text == null ? "" : text).toLowerCase().includes(q);
};

// 极简 Markdown：标题 / 引用 / 列表 / 粗体 / 斜体 / 行内代码
function memInlineMarkdown(text, keyBase) {
	const parts = String(text).split(/(\*\*[^*]+\*\*|\*[^*]+\*|\x60[^\x60]+\x60)/);
	return parts.filter((p) => p !== "").map((part, i) => {
		const key = keyBase + "-" + i;
		if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return h("strong", { key: key }, part.slice(2, -2));
		if (part.startsWith("\x60") && part.endsWith("\x60") && part.length > 2) return h("code", { key: key }, part.slice(1, -1));
		if (part.startsWith("*") && part.endsWith("*") && part.length > 2) return h("em", { key: key }, part.slice(1, -1));
		return part;
	});
}

function memRenderMarkdown(text) {
	const lines = String(text == null ? "" : text).replace(/\r\n/g, "\n").split("\n");
	const out = [];
	let list = null;
	const flush = () => {
		if (list) {
			out.push(h("ul", { key: "ul" + out.length }, list));
			list = null;
		}
	};
	lines.forEach((raw, i) => {
		const line = raw.trimEnd();
		const key = "md" + i;
		if (!line.trim()) { flush(); return; }
		const heading = /^(#{1,3})\s+(.*)$/.exec(line);
		const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
		const quote = /^>\s?(.*)$/.exec(line);
		if (bullet) {
			if (!list) list = [];
			list.push(h("li", { key: key }, memInlineMarkdown(bullet[1], key)));
			return;
		}
		flush();
		if (heading) out.push(h("h" + (heading[1].length + 3), { key: key, className: "fy-cc-md-h" }, memInlineMarkdown(heading[2], key)));
		else if (quote) out.push(h("blockquote", { key: key }, memInlineMarkdown(quote[1], key)));
		else out.push(h("p", { key: key }, memInlineMarkdown(line, key)));
	});
	flush();
	return out;
}

// 把四个视图编织成按日期倒序的分区（纯函数，便于单测）
function memBuildChronicle(src) {
	const days = new Map();
	const get = (day) => {
		if (!days.has(day)) days.set(day, { day: day, episodes: [], story: null, dreams: [], density: 0 });
		return days.get(day);
	};
	const platformById = src.platformById || {};
	const timeline = src.timeline && Array.isArray(src.timeline.days) ? src.timeline.days : [];
	for (const d of timeline) {
		if (!d || !d.day || d.day === "unknown") continue;
		for (const it of d.items || []) {
			const plat = galPlatformKey(it.platform) || platformById[it.id] || "";
			get(d.day).episodes.push(Object.assign({}, it, { plat: plat }));
		}
	}
	for (const day of Object.keys(src.stories || {})) {
		const story = src.stories[day];
		if (story && typeof story === "object" && !Array.isArray(story)) get(day).story = story;
	}
	for (const dr of memNormalizeList(src.dreams)) {
		if (dr && dr.day) get(String(dr.day)).dreams.push(dr);
	}
	const sections = Array.from(days.values()).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
	let maxDensity = 1;
	for (const s of sections) {
		s.density = s.episodes.length + s.dreams.length * 2 + (s.story ? 2 : 0);
		if (s.density > maxDensity) maxDensity = s.density;
	}
	return { sections: sections, maxDensity: maxDensity };
}

function ChronicleRibbon(props) {
	const journal = props.journal;
	const lines = journal && Array.isArray(journal.lines) ? journal.lines.slice().sort((a, b) => (a.day < b.day ? 1 : -1)) : [];
	if (!lines.length) return null;
	return h("section", Object.assign({ className: "fy-cc-ribbon", "data-dim": props.dim ? "1" : undefined }, spotlightProps()),
		h("header", { className: "fy-cc-ribbon-head" },
			h("span", { className: "fy-cc-ribbon-month" }, (journal.month || "") + " 月记"),
			h("span", { className: "fy-tag" }, lines.length + " 行")),
		h("div", { className: "fy-cc-ribbon-lines" }, lines.map((line, i) => h("button", {
			type: "button", className: "fy-cc-ribbon-line", key: (line.day || "") + i, onClick: () => props.onDay(line.day),
		},
			h("span", { className: "fy-mp-time" }, String(line.day || "").slice(5)),
			h("span", { className: "fy-cc-ribbon-text" }, memHighlight(short(line.text, 160), props.query)),
			line.rev > 1 ? h("span", { className: "fy-tag fy-cc-rev" }, "第 " + line.rev + " 版") : null))));
}

function ChronicleStory(props) {
	const story = props.story;
	const threads = Array.isArray(story.threads) ? story.threads : [];
	const opens = Array.isArray(story.open) ? story.open : [];
	const dim = props.query && !memHasText(JSON.stringify(story), props.query);
	return h("article", Object.assign({ className: "fy-cc-card fy-cc-story", "data-dim": dim ? "1" : undefined }, spotlightProps()),
		h("div", { className: "fy-cc-kind" }, h("i"), "日故事"),
		story.title || story.journalLine
			? h("h3", { className: "fy-cc-title" }, memHighlight(short(story.title || story.journalLine, 80), props.query)) : null,
		threads.length ? h("div", { className: "fy-cc-threads" }, threads.map((thread, i) => {
			const bullets = Array.isArray(thread && thread.bullets) ? thread.bullets : [];
			const name = (thread && (thread.title || thread.name || thread.topic || thread.label)) || "第" + (i + 1) + "段";
			return h("div", { className: "fy-cc-thread", key: (thread && thread.id) || i },
				h("div", { className: "fy-cc-thread-title" }, memHighlight(String(name), props.query)),
				bullets.map((b, bi) => h("div", { className: "fy-cc-bullet", key: bi },
					h("span", null, memHighlight(short(b && b.text, 240), props.query)),
					h("span", { className: "fy-mp-kw" }, memAsArray(b && b.epIds).map((id) =>
						h("button", { type: "button", className: "fy-mp-id", key: id, onClick: () => props.onOpen(id) }, id))))));
		})) : null,
		story.owner && story.owner.digest
			? h("blockquote", { className: "fy-cc-digest" }, memHighlight(short(story.owner.digest, 240), props.query)) : null,
		opens.length ? h("div", { className: "fy-cc-opens" }, opens.map((item, i) => h("div", { className: "fy-cc-open", key: i },
			h("i", { "aria-hidden": "true" }),
			memHighlight(short(typeof item === "string" ? item : (item && (item.text || item.title)) || "", 200), props.query)))) : null);
}

function ChronicleDream(props) {
	const [open, setOpen] = useState(false);
	const dream = props.dream;
	const conf = Math.round(clampNum(Number(dream.conf) * 100, 0, 100));
	const dim = props.query && !memHasText(dream.text, props.query);
	return h("article", Object.assign({ className: "fy-cc-card fy-cc-dream", "data-dim": dim ? "1" : undefined }, spotlightProps()),
		h("div", { className: "fy-cc-kind" }, h("i"), "梦境",
			h("span", { className: "fy-tag fy-cc-dreamtag" }, MEM_DREAM_KIND[dream.kind] || dream.kind || "梦")),
		h("p", { className: "fy-cc-dream-text" }, memHighlight(short(dream.text, 300), props.query)),
		h("div", { className: "fy-cc-confrow" },
			h("span", null, "置信"),
			h("span", { className: "fy-cc-conf" }, h("i", { style: { width: conf + "%" } })),
			h("b", null, conf + "%")),
		h("div", { className: "fy-cc-dream-foot" },
			h("span", { className: "fy-mp-kw" },
				memAsArray(dream.prov).map((id) => h("button", { type: "button", className: "fy-mp-id", key: id, onClick: () => props.onOpen(id) }, id)),
				memAsArray(dream.topics).map((id) => h("span", { className: "fy-tag", key: id }, props.topicName(id)))),
			h("span", { className: "fy-cc-dream-actions" },
				props.prose ? h("button", { type: "button", className: "fy-btn", "aria-expanded": open ? "true" : "false", onClick: () => setOpen(!open) }, open ? "收起梦境记述" : "展开梦境记述") : null,
				props.hasNode(dream.id) ? h("button", { type: "button", className: "fy-btn fy-cc-locate", onClick: () => props.onLocate(dream.id) }, "在星海定位 ✦") : null)),
		open && props.prose ? h("div", { className: "fy-cc-prose" }, memRenderMarkdown(props.prose)) : null);
}

function ChronicleFilm(props) {
	const eps = props.episodes;
	if (!eps.length) return null;
	return h("div", { className: "fy-cc-film" },
		h("div", { className: "fy-cc-kind" }, h("i"), "对话情景", h("span", { className: "fy-tag" }, eps.length + " 条")),
		h("div", { className: "fy-cc-film-strip" }, eps.map((ep) => {
			const dim = props.query && !memHasText(ep.text, props.query);
			const meta = MEM_PLATFORMS[ep.plat] || MEM_PLATFORMS.misc;
			return h("button", {
				type: "button", className: "fy-mp-item fy-cc-ep", key: ep.id, "data-platform": ep.plat || "misc",
				"data-dim": dim ? "1" : undefined, onClick: () => props.onOpen(ep.id),
			},
				h("span", { className: "fy-mp-time" }, clockOf(ep.at)),
				h("span", { className: "fy-cc-beacon", title: meta.label }, ep.plat ? h(ChannelGlyph, { channel: ep.plat, size: 12 }) : null),
				h("span", { className: "fy-mp-who" }, (ep.who && (ep.who.name || ep.who.kind)) || "?"),
				h("span", { className: "fy-mp-text fy-cc-ep-text" }, memHighlight(short(ep.text, 200), props.query)));
		})));
}

function ChronicleRail(props) {
	const [loupe, setLoupe] = useState(null);
	const sections = props.sections;
	if (!sections.length) return null;
	return h("nav", { className: "fy-cc-rail", "aria-label": "日期刻度", onMouseLeave: () => setLoupe(null) },
		sections.map((s, i) => {
			const pct = Math.round(18 + (s.density / props.maxDensity) * 82);
			return h("button", {
				type: "button", className: "fy-cc-tick", key: s.day, "data-active": props.activeDay === s.day ? "1" : undefined,
				"aria-label": s.day + "，" + s.density + " 条记忆", onClick: () => props.onJump(s.day),
				onMouseEnter: () => setLoupe({ day: s.day, i: i, count: s.density, dream: s.dreams.length }),
				onFocus: () => setLoupe({ day: s.day, i: i, count: s.density, dream: s.dreams.length }),
				onBlur: () => setLoupe(null),
			},
				h("i", { className: "fy-cc-tick-bar", style: { width: pct + "%" } }),
				s.dreams.length ? h("i", { className: "fy-cc-tick-dream" }) : null);
		}),
		loupe ? h("div", { className: "fy-cc-loupe", style: { top: Math.round(((loupe.i + 0.5) / sections.length) * 100) + "%" } },
			h("b", null, memDayLabel(loupe.day).md),
			h("span", null, memDayLabel(loupe.day).week),
			h("em", null, loupe.count + " 条" + (loupe.dream ? " · 梦" : ""))) : null);
}

function ChronicleCinema(props) {
	const U = props.U;
	const [filter, setFilter] = useState("all");
	const [plats, setPlats] = useState([]);
	const [activeDay, setActiveDay] = useState("");
	const scrollRef = useRef(null);
	const activeRef = useRef("");

	const tlEntry = U.get("timeline");
	const dreamEntry = U.get("dream");
	const journalEntry = U.get("journal");
	const tlData = tlEntry && tlEntry.status === "ok" ? tlEntry.data : null;
	const days = tlData && Array.isArray(tlData.days) ? tlData.days.map((d) => d.day).filter((d) => d && d !== "unknown").slice(0, 7) : [];
	const dayKey = days.join("|");

	useEffect(() => { U.ensure(["timeline", "journal", "dream"]); }, [U.demo]);
	useEffect(() => {
		if (dayKey) U.ensure(days.map((d) => "story:" + d));
	}, [dayKey, U.demo]);

	const stories = {};
	for (const d of days) {
		const e = U.get("story:" + d);
		if (e && e.status === "ok") stories[d] = e.data;
	}
	const platformById = {};
	const topicNames = {};
	for (const n of U.nodes) {
		if (n.kind === "episode") platformById[n.id] = galPlatformKey(n.platform);
		if (n.kind === "topic") topicNames[n.id] = n.label;
	}
	const nodeIds = {};
	for (const n of U.nodes) nodeIds[n.id] = true;
	const dreamData = dreamEntry && dreamEntry.status === "ok" ? dreamEntry.data : null;
	const prose = dreamData && typeof dreamData.prose === "string" ? dreamData.prose : "";
	const proseDay = dreamData && dreamData.proseDay ? String(dreamData.proseDay) : "";
	const journal = journalEntry && journalEntry.status === "ok" ? journalEntry.data : null;

	const chron = memBuildChronicle({ timeline: tlData, stories: stories, dreams: dreamData, platformById: platformById });
	const query = String(props.query || "").trim();
	const showAll = filter === "all";
	const visible = [];
	for (const s of chron.sections) {
		const eps = (showAll || filter === "ep")
			? s.episodes.filter((e) => !plats.length || plats.includes(e.plat))
			: [];
		const story = showAll || filter === "story" ? s.story : null;
		const dreams = showAll || filter === "dream" ? s.dreams : [];
		if (eps.length || story || dreams.length) visible.push({ day: s.day, eps: eps, story: story, dreams: dreams, density: s.density, all: s });
	}
	const ribbonVisible = (showAll || filter === "journal") && journal && Array.isArray(journal.lines) && journal.lines.length > 0;

	const scrollToDay = useCallback((day) => {
		const root = scrollRef.current;
		if (!root || typeof root.querySelector !== "function") return;
		const el = root.querySelector('[data-day="' + day + '"]');
		if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "start" });
	}, []);

	const focusNonce = props.focusDay ? props.focusDay.nonce : 0;
	useEffect(() => {
		if (!props.focusDay || !props.focusDay.day) return undefined;
		setFilter("all");
		setPlats([]);
		const timer = setTimeout(() => scrollToDay(props.focusDay.day), 80);
		return () => clearTimeout(timer);
	}, [focusNonce]);

	const onScroll = () => {
		const root = scrollRef.current;
		if (!root || typeof root.querySelectorAll !== "function" || typeof root.getBoundingClientRect !== "function") return;
		const top = root.getBoundingClientRect().top;
		let pick = "";
		const nodes = root.querySelectorAll("[data-day]");
		for (let i = 0; i < nodes.length; i++) {
			if (nodes[i].getBoundingClientRect().top - top < 140) pick = nodes[i].getAttribute("data-day");
			else break;
		}
		if (pick && pick !== activeRef.current) {
			activeRef.current = pick;
			setActiveDay(pick);
		}
	};

	const togglePlat = (key) => setPlats(plats.includes(key) ? plats.filter((k) => k !== key) : plats.concat(key));
	const status = !tlEntry || tlEntry.status === "loading" ? "loading" : tlEntry.status === "error" ? "error" : "ok";
	let matchCount = 0;
	if (query) {
		for (const v of visible) {
			for (const e of v.eps) if (memHasText(e.text, query)) matchCount++;
			if (v.story && memHasText(JSON.stringify(v.story), query)) matchCount++;
			for (const d of v.dreams) if (memHasText(d.text, query)) matchCount++;
		}
	}

	let content = null;
	if (status === "loading") content = h(MemSkeleton);
	else if (status === "error") {
		content = h("div", { className: "fy-notice err" }, "读取失败：" + tlEntry.error + " ",
			h("button", { type: "button", className: "fy-btn", onClick: () => U.reload("timeline") }, "重试"));
	} else if (!visible.length && !ribbonVisible) {
		content = h("div", { className: "fy-mp-empty" }, "还没有记录");
	} else {
		content = h("div", { className: "fy-cc-flow" },
			ribbonVisible ? h(ChronicleRibbon, {
				journal: journal, query: query, onDay: (day) => { if (day) scrollToDay(day); },
			}) : null,
			visible.map((v) => {
				const meta = memDayLabel(v.day);
				return h("section", { className: "fy-cc-day", key: v.day, "data-day": v.day },
					h("header", { className: "fy-cc-day-head" },
						h("span", { className: "fy-cc-node", "aria-hidden": "true" }),
						h("b", null, meta.md),
						h("span", { className: "fy-cc-week" }, meta.week),
						meta.tag ? h("span", { className: "fy-tag fy-cc-today" }, meta.tag) : null),
					v.story ? h(ChronicleStory, { story: v.story, query: query, onOpen: props.onOpenTrace }) : null,
					v.dreams.map((d) => h(ChronicleDream, {
						key: d.id || d.text, dream: d, query: query, onOpen: props.onOpenTrace, onLocate: props.onLocate,
						hasNode: (id) => !!nodeIds[id], topicName: (id) => topicNames[id] || id,
						prose: proseDay && d.day === proseDay ? prose : "",
					})),
					h(ChronicleFilm, { episodes: v.eps, query: query, onOpen: props.onOpenTrace }));
			}));
	}

	return h("div", { className: "fy-cc" },
		h("div", { className: "fy-cc-bar" },
			h("div", { className: "fy-cc-pills", role: "tablist", "aria-label": "胶片筛选" },
				MEM_CC_FILTERS.map((f) => h("button", {
					type: "button", role: "tab", key: f.id, className: "fy-cc-pill" + (filter === f.id ? " on" : ""),
					"aria-selected": filter === f.id ? "true" : "false", onClick: () => setFilter(f.id),
				}, f.label))),
			h("div", { className: "fy-cc-plats", role: "group", "aria-label": "平台筛选" },
				MEM_PLATFORM_KEYS.map((k) => h("button", {
					type: "button", key: k, className: "fy-cc-platdot", "data-platform": k, "aria-pressed": plats.includes(k) ? "true" : "false",
					onClick: () => togglePlat(k), title: MEM_PLATFORMS[k].label,
				}, h("i"), h("span", null, MEM_PLATFORMS[k].label)))),
			query ? h("span", { className: "fy-chip fy-cc-matches" }, "匹配 ", h("b", null, matchCount)) : null),
		h("div", { className: "fy-cc-scroll", ref: scrollRef, onScroll: onScroll }, content),
		status === "ok" ? h(ChronicleRail, { sections: visible.map((v) => v.all), maxDensity: chron.maxDensity, activeDay: activeDay, onJump: scrollToDay }) : null);
}

__test.ChronicleCinema = ChronicleCinema;
__test.memBuildChronicle = memBuildChronicle;
__test.memRenderMarkdown = memRenderMarkdown;
__test.memHighlight = memHighlight;
