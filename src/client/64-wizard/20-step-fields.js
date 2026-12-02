// ── 配置向导 · 第 2 步：填必填 ────────────────────────────────────────
// 每个平台只收它真正需要的那几个字段；校验失败时错误挂在对应输入框下，
// 已填内容保留（父组件的 form 状态不重置）。
const WIZARD_LOGIN_TEXT = {
	idle: "未登录",
	waiting: "等待扫码",
	ok: "已登录",
	timeout: "扫码超时",
	error: "登录失败",
};

function WizardStepFields(props) {
	const p = wizardPlatform(props.platform) || { key: props.platform, label: props.platform || "", tip: "" };
	const form = props.form && typeof props.form === "object" ? props.form : {};
	const err = props.errors && typeof props.errors === "object" ? props.errors : {};

	const field = (key, label, opts) => {
		const o = opts || {};
		return h("label", { className: "fy-wizard-field", key: key },
			h("span", { className: "fy-wizard-field-label" }, label),
			h("input", {
				className: "fy-input fy-w-md" + (err[key] ? " fy-input-err" : ""),
				type: o.type || "text",
				autoComplete: "off",
				inputMode: o.inputMode,
				placeholder: o.placeholder || "",
				"aria-label": o.aria || label,
				value: form[key] == null ? "" : form[key],
				onChange: (e) => props.onField(key, e.target.value),
			}),
			err[key] ? h("span", { className: "fy-wizard-field-err", role: "alert" }, err[key]) : null);
	};

	let body = null;
	if (p.key === "bilibili") {
		body = h("div", { className: "fy-wizard-fields" },
			field("biliSessdata", "SESSDATA（必填）", { type: "password", placeholder: "SESSDATA", aria: "SESSDATA" }),
			field("biliJct", "bili_jct（必填）", { type: "password", placeholder: "bili_jct", aria: "bili_jct" }),
			field("biliBuvid3", "buvid3（可选）", { type: "password", placeholder: "buvid3", aria: "buvid3" }));
	} else if (p.key === "qq") {
		body = h("div", { className: "fy-wizard-fields" },
			field("ownerQQ", "主人 QQ 号（必填）", { inputMode: "numeric", placeholder: "123456789", aria: "主人 QQ 号" }),
			h("div", { className: "fy-wizard-row" },
				h("span", { className: "fy-wizard-tip" }, "当前网关：" + qqState(props.qq)),
				h("button", { type: "button", className: "fy-btn", onClick: props.onReloadConn }, "刷新状态")));
	} else if (p.key === "esp32") {
		body = h("div", { className: "fy-wizard-fields" },
			field("espHost", "局域网地址（可留空）", { placeholder: "留空自动探测，如 192.168.1.10", aria: "局域网地址" }),
			h("div", { className: "fy-wizard-tip" }, "令牌由网关自动生成，不需要手填；面板只显示「已配置 / 未配置」。"));
	} else if (p.key === "douyin") {
		const login = props.login && typeof props.login === "object" ? props.login : {};
		const state = WIZARD_LOGIN_TEXT[login.state] ? login.state : "idle";
		const detail = state === "waiting" && login.remainingSec != null
			? "（剩余 " + login.remainingSec + " 秒）"
			: state === "error" && login.error ? "：" + login.error : "";
		body = h("div", { className: "fy-wizard-fields" },
			h("div", { className: "fy-wizard-row" },
				h("span", { className: "fy-wizard-tip" }, "当前登录状态：" + WIZARD_LOGIN_TEXT[state] + detail),
				state === "waiting"
					? h("button", { type: "button", className: "fy-btn", onClick: props.onLoginCancel }, "取消扫码")
					: h("button", { type: "button", className: "fy-btn primary", onClick: props.onLoginStart }, "扫码登录"),
				h("button", { type: "button", className: "fy-btn", onClick: props.onReloadConn }, "刷新状态")));
	} else if (p.key === "wechat") {
		body = h("div", { className: "fy-wizard-fields" },
			h("div", { className: "fy-wizard-row" },
				h("span", { className: "fy-wizard-tip" }, "微信服务：" + wechatState(props.wechat)),
				h("button", { type: "button", className: "fy-btn", onClick: props.onReloadConn }, "刷新状态")));
	}

	return h("div", { className: "fy-wizard-body" },
		body,
		p.tip ? h("div", { className: "fy-wizard-tip" }, p.tip) : null);
}

// QQ 网关摘要（cx.raw.qq 的形状见 lib/connections-qq.js 的 probe）。
function qqState(qq) {
	const q = qq && typeof qq === "object" ? qq : {};
	const gw = q.gateway && typeof q.gateway === "object" ? q.gateway : {};
	if (!gw.ok) return "网关未启动" + (q.error ? "（" + q.error + "）" : "");
	if (q.loggedIn === true) return "网关在线，已登录" + (q.nickname ? "：" + q.nickname : "");
	if (q.loggedIn === false) return "网关在线，未登录" + (q.error ? "（" + q.error + "）" : "");
	return "网关在线，登录状态未知";
}

function wechatState(wx) {
	const w = wx && typeof wx === "object" ? wx : {};
	if (w.alive) return "在运行（心跳 " + (w.ageSec != null ? w.ageSec + " 秒前" : "正常") + "）";
	return "没在运行";
}

__test.WizardStepFields = WizardStepFields;
__test.qqState = qqState;
__test.wechatState = wechatState;
