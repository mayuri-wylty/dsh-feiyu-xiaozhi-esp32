// ===== GeneralCards =====
// part: "base"（主人、大脑、音色）| "persona"（角色设定）。两段分处面板不同位置，所以拆成两个 part。

// 角色设定的编辑遥测：字数 = 非空白字符（按码点数，CJK / emoji 都算一个）；行数 = 文本行数（末尾换行不算多一行）。
function personaStats(text) {
	const s = String(text == null ? "" : text);
	if (!s) return { chars: 0, lines: 0 };
	return {
		chars: Array.from(s.replace(/\s+/g, "")).length,
		lines: s.replace(/\r?\n$/, "").split(/\r?\n/).length,
	};
}

function GeneralCards(props) {
	const { cfg, draft, setDraft, voices, busy, setBusy, save, flash, saveLlmKey, testVoice, persona, setPersona, savePersona } = props;
	const { commitProps } = useSave({ save: save });
	// 角色设定的「已保存基线」：首次读到非空文本（或父级传入 personaSaved）时定下，保存成功后前移；
	// 与当前文本不同就亮「未保存」琥珀点。基线只用来提示，不拦截保存按钮。
	const savedPersona = useRef(null);
	const trim = (v) => String(v == null ? "" : v).trim();
	const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
	// 输入框 id：由配置路径派生，稳定且可读；Field 的 <label for> 与控件共用它
	const fieldId = (path) => "fy-in-" + String(path).replace(/[^A-Za-z0-9]+/g, "-");
	// 文本框：受控值 + 失焦自动保存（commitProps 提供 className/onBlur，含闪色）；guardEmpty = 空值不保存
	const textProps = (draftKey, value, path, label, cls, placeholder, guardEmpty) => {
		const cp = commitProps(path, label, { className: cls, parse: trim });
		return {
			id: fieldId(path),
			className: cp.className, value: value, placeholder: placeholder,
			onChange: (e) => setDraft(Object.assign({}, draft, { [draftKey]: e.target.value })),
			onBlur: guardEmpty ? (e) => { if (trim(e.target.value)) return cp.onBlur(e); } : cp.onBlur,
		};
	};

	// 0–1 概率：触感滑条 + 精确数值框共用同一个 id / draft 键 / 失焦保存（clamp01），键盘与旧数值框路径完全一致
	const probSlider = (draftKey, path, label, msg) => {
		const cp = commitProps(path, msg, { className: "fy-input fy-w-xs", parse: clamp01 });
		return h(ProbabilitySlider, {
			id: fieldId(path), label: label, value: draft[draftKey],
			onChange: (e) => setDraft(Object.assign({}, draft, { [draftKey]: e.target.value })),
			onCommit: cp.onBlur, inputClassName: cp.className,
		});
	};

	if (props.part === "persona") {
		const text = typeof persona === "string" ? persona : "";
		if (savedPersona.current === null) {
			if (typeof props.personaSaved === "string") savedPersona.current = props.personaSaved;
			else if (text) savedPersona.current = text;
		}
		const dirty = text !== (savedPersona.current === null ? "" : savedPersona.current);
		const stats = personaStats(text);
		const onSavePersona = async () => {
			if (typeof savePersona !== "function") return;
			const r = await savePersona();
			if (r !== false) savedPersona.current = text;   // 保存失败（返回 false）时基线不动，未保存点继续亮
		};
		return h(Card, {
			id: "fy-card-persona",
			title: "角色设定",
			wbGroup: "core",
			bento: "full",
			extra: h("div", { className: "fy-persona-act" },
				h("span", { className: "fy-persona-count", "data-dirty": dirty ? "true" : undefined },
					dirty ? h("i", { className: "fy-persona-dirty", role: "img", "aria-label": "有未保存的修改", title: "有未保存的修改" }) : null,
					stats.chars + " 字 · " + stats.lines + " 行"),
				h("button", { className: "fy-btn primary", disabled: busy === "persona", onClick: onSavePersona },
					busy === "persona" ? "保存中…" : "保存角色设定")),
		},
			h("textarea", {
				className: "fy-input",
				id: "fy-persona",
				"aria-label": "角色设定",
				value: persona,
				placeholder: "写下她是谁、怎么说话、在意什么……",
				onChange: (e) => setPersona(e.target.value),
			}));
	}

	return h(react.Fragment, null,
		// 主人
		h(Card, { id: "fy-card-owner", title: "主人", wbGroup: "core", bento: "half" },
			h(Field, { label: "QQ 号", htmlFor: fieldId("owner.qq") },
				h("input", textProps("ownerQQ", draft.ownerQQ, "owner.qq", "主人 QQ 已保存", "fy-input fy-w-md", "3082864371"))),
			h(Field, { label: "称呼", htmlFor: fieldId("owner.name") },
				h("input", textProps("ownerName", draft.ownerName, "owner.name", "称呼已保存", "fy-input fy-w-md", "她怎么叫你"))),
			h(Field, { label: "B站 mid", htmlFor: fieldId("owner.mid") },
				h("input", textProps("ownerMid", draft.ownerMid, "owner.mid", "B站 mid 已保存", "fy-input fy-w-md", "B站数字 UID"))),
			h(Field, { label: "微信 wxid", htmlFor: fieldId("owner.wechat") },
				h("input", textProps("ownerWechat", draft.ownerWechat, "owner.wechat", "已保存", "fy-input fy-w-md", "（可选）"))),
			h(Field, { label: "抖音昵称", htmlFor: fieldId("douyin.owner.name") },
				h("input", textProps("douyinOwner", draft.douyinOwner, "douyin.owner.name", "主人抖音昵称已保存", "fy-input fy-w-md", "私信分享目标")))),

		// 大脑（LLM）
		h(Card, { id: "fy-card-llm", title: "大脑（LLM）", wbGroup: "core", bento: "half" },
			h(Field, { label: "API Key", htmlFor: fieldId("llm.api_key") },
				h("input", {
					id: fieldId("llm.api_key"),
					className: "fy-input fy-w-lg", type: "password", autoComplete: "off",
					value: draft.llmKey,
					placeholder: (cfg.llm && cfg.llm.hasKey) ? "已配置，留空则保持不变" : "sk-…（未配置）",
					onChange: (e) => setDraft(Object.assign({}, draft, { llmKey: e.target.value })),
				}),
				h(Tip, { id: "fy-tip-llm-key", label: "API Key 说明", text: "环境变量 DEEPSEEK_API_KEY / LLM_API_KEY 优先" }),
				h("button", {
					className: "fy-btn primary", onClick: saveLlmKey,
					disabled: !!busy || !String(draft.llmKey || "").trim(),
				}, busy === "llmkey" ? "保存中…" : "保存 Key")),
			h(Field, { label: "接口地址", htmlFor: fieldId("llm.base_url") },
				h("input", textProps("llmBaseUrl", draft.llmBaseUrl, "llm.base_url", "接口地址已保存", "fy-input fy-w-lg", "https://api.deepseek.com/v1", true))),
			h(Field, { label: "模型", htmlFor: fieldId("llm.model") },
				h("input", textProps("llmModel", draft.llmModel, "llm.model", "模型已保存", "fy-input fy-w-lg", "deepseek-chat", true)))),

		// 音色：语音 / 表情包 两个行组
		h(Card, { id: "fy-card-voice", title: "音色", wbGroup: "core", bento: "full" },
			h("div", { className: "fy-general-group" }, "语音"),
			h(Field, { label: "当前音色", htmlFor: fieldId("voice.ref_audio_path") },
				h("select", {
					id: fieldId("voice.ref_audio_path"),
					className: "fy-input",
					value: draft.voicePath,
					onChange: (e) => {
						const path = e.target.value;
						setDraft(Object.assign({}, draft, { voicePath: path }));
						const v = voices.find((x) => x.ref_audio_path === path);
						if (v) save({
							voice: { ref_audio_path: v.ref_audio_path, prompt_text: v.prompt_text || (cfg.voice && cfg.voice.prompt_text) || "" },
						}, "音色已切换为「" + v.name + "」");
					},
				},
					voices.length === 0 ? h("option", { value: "" }, "（没找到音色模型）") : null,
					voices.map((v) => h("option", { key: v.ref_audio_path, value: v.ref_audio_path },
						v.name + (v.has_prompt ? "" : "（缺参考文本）")))),
				h("button", {
					className: "fy-btn", disabled: busy === "voice",
					onClick: testVoice,
				}, busy === "voice" ? "合成中…" : "试听"),
				h("button", {
					className: "fy-btn fy-btn-compact", disabled: busy === "voiceall",
					onClick: async () => {
						setBusy("voiceall");
						try {
							const r = await api("/voice-tryall", { method: "POST", body: JSON.stringify({}) });
							flash(r.ok ? "全部音色逐个试听中，看 QQ 🎧" : "启动失败", !r.ok);
						} catch (e) { flash("试听失败：" + ((e && e.message) || e), true); }
						finally { setBusy(""); }
					},
				}, busy === "voiceall" ? "试听中…" : "全部试听")),
			h(Field, { label: "语音概率", suffix: "0–1", htmlFor: fieldId("qq.voice_chance") },
				probSlider("voiceChance", "qq.voice_chance", "语音概率", "语音概率已保存")),

			h("div", { className: "fy-general-group" }, "表情包"),
			h(Field, { label: "表情包概率", suffix: "0–1", htmlFor: fieldId("qq.stickerChance") },
				probSlider("stickerChance", "qq.stickerChance", "表情包概率", "表情包概率已保存")),
			h(Field, { label: "AI 表情包" },
				h(Toggle, {
					on: draft.aiSticker,
					name: "aiSticker",
					label: "AI 表情包",
					onChange: (v) => {
						setDraft(Object.assign({}, draft, { aiSticker: v }));
						save({ imageGen: Object.assign({ enabled: true, dailyMax: 30 }, cfg && cfg.imageGen, { enabled: v }) },
							v ? "AI表情包已开：图库里没有的她会自己画一张入库补发" : "AI表情包已关（自制表情退回文字贴纸）");
					},
				}))));
}

// 测试注册表（见 00-shell.js）。
__test.GeneralCards = GeneralCards;
__test.personaStats = personaStats;
