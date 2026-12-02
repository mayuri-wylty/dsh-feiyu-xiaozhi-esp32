// ── 配置向导（T08）：平台元数据与纯函数 ─────────────────────────────
// 四步固定：选平台 → 填必填 → 测试 → 启用。本文件只放数据与纯函数，
// 方便 __test 直接断言；界面在 62-pane-wizard.js 与同目录的步骤片段里。
//
// 与诊断的关系（T05 契约）：向导每一步都列出与本平台相关的医生条目；
// 修复按钮只触发 POST /api/doctor/fix，成不成一律以**重新 GET /api/doctor**
// 的结果为准 —— fix 响应里的 verified / ok 不作为「条目已消失」的依据。

const WIZARD_STEPS = ["选平台", "填必填", "测试", "启用"];

const WIZARD_PLATFORMS = [
	{
		key: "bilibili", label: "B站",
		need: "Cookie（SESSDATA / bili_jct）",
		tip: "Cookie 从浏览器登录 B站 后的开发者工具里复制；保存后输入框会清空，不会回显。",
	},
	{
		key: "douyin", label: "抖音",
		need: "扫码登录",
		tip: "点「扫码登录」会弹出 Chrome；在手机上确认后这里会显示已登录。",
	},
	{
		key: "qq", label: "QQ",
		need: "主人 QQ 号 + QQ 网关登录",
		tip: "主人 QQ 号用来认人和发闹钟。网关没起时，先用 QQ 卡头的「安装并启动 QQ 网关」。",
	},
	{
		key: "wechat", label: "微信",
		need: "微信客户端已登录",
		tip: "微信没有要填的配置；确认这台电脑上的微信客户端已登录。",
	},
	{
		key: "esp32", label: "小智 ESP32",
		need: "局域网地址（可留空自动探测）",
		tip: "局域网地址留空时网关会自动探测；医生提示设备连不上时再填这台电脑的局域网 IP。",
	},
];

const wizardPlatform = (key) => WIZARD_PLATFORMS.find((p) => p.key === key) || null;

// 平台相关的医生条目：带 platform 标记的只属于该平台；按 id 前缀兜底；
// 其余（config.* / dataDir.* / deps.* / selftest.* / doctor.probe.*）对所有平台都相关。
// platform 为空（还没选平台）时只返回全局条目：某个平台自己的阻断项不该拦住别人。
function wizardEntryRelevant(entry, platform) {
	if (!entry || !entry.id) return false;
	const id = String(entry.id);
	const tagged = entry.platform ? String(entry.platform) : "";
	if (tagged) return tagged === platform;
	if (!platform) return true;
	if (id.startsWith("bilibili.")) return platform === "bilibili";
	if (id.startsWith("channel.")) {
		const parts = id.split(".");
		return parts.length >= 2 && parts[1] === platform;
	}
	if (id.startsWith("esp32.")) return platform === "esp32";
	return true;
}

// 当前步骤要展示的条目（保持医生给的顺序）。
function wizardEntriesFor(entries, platform) {
	return (Array.isArray(entries) ? entries : []).filter((e) => e && e.id && wizardEntryRelevant(e, platform));
}

// 真正拦住「下一步」的只有 blocker。warn/info 照常展示，但不挡路。
function wizardBlockersFor(entries, platform) {
	return wizardEntriesFor(entries, platform).filter((e) => e.severity === "blocker");
}

// 必填校验：只校验本平台表单里的字段，返回 {ok, errors}；errors 的键与 form 的键一致。
function wizardValidate(platform, form) {
	const f = form && typeof form === "object" ? form : {};
	const errors = {};
	if (platform === "bilibili") {
		if (!String(f.biliSessdata || "").trim()) errors.biliSessdata = "SESSDATA 是必填项";
		if (!String(f.biliJct || "").trim()) errors.biliJct = "bili_jct 是必填项";
	} else if (platform === "qq") {
		const qq = String(f.ownerQQ || "").trim();
		if (!qq) errors.ownerQQ = "主人 QQ 号是必填项";
		else if (!/^\d{5,12}$/.test(qq)) errors.ownerQQ = "QQ 号应为 5–12 位数字";
	} else if (platform === "esp32") {
		const host = String(f.espHost || "").trim();
		if (host) {
			if (/^(127\.|localhost$|\[?::1\]?$)/i.test(host)) errors.espHost = "不能填本机回环地址，设备访问不到";
			else if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) errors.espHost = "请填 IPv4 地址（如 192.168.1.10），或留空自动探测";
		}
	}
	return { ok: Object.keys(errors).length === 0, errors };
}

// 表单初值：只从配置里带出非敏感字段；B站 cookie 永远不回填。
function wizardSeedForm(cfg) {
	const c = cfg && typeof cfg === "object" ? cfg : {};
	return {
		biliSessdata: "",
		biliJct: "",
		biliBuvid3: "",
		ownerQQ: String((c.owner && c.owner.qq) || ""),
		espHost: String((c.esp32 && c.esp32.publicHost) || ""),
	};
}

// 「测试」这一步请求哪个接口。bilibili / douyin / qq 走连接中心的一次性探测；
// 微信与 ESP32 没有 check 目标，读各自的实时快照。
function wizardTestRequest(platform) {
	if (platform === "bilibili" || platform === "douyin" || platform === "qq") {
		return { path: "/connections/check", init: { method: "POST", body: JSON.stringify({ target: platform }) } };
	}
	if (platform === "wechat") return { path: "/connections", init: undefined };
	if (platform === "esp32") return { path: "/esp32/status", init: undefined };
	return null;
}

const WIZARD_LOOPBACK = ["127.0.0.1", "localhost", "::1", "[::1]", ""];

// 把一次测试请求翻译成 {kind: ok|fail|skip, text}。
// skip 只用于「平台启用开关还关着，服务根本不会启动」的微信 / ESP32：
// 这时不是配置错了，而是还没到能测的时候；第 4 步启用后会自动复测。
function wizardTestVerdict(platform, status, data, opts) {
	const d = data && typeof data === "object" ? data : {};
	const on = !(opts && opts.platformOn === false);
	if (status === 0) return { kind: "fail", text: "测试请求失败：" + String(d.error || "网络错误") };
	if (platform === "wechat") {
		if (!on) return { kind: "skip", text: "平台启用开关还关着，微信服务不会启动；先完成第 4 步启用，再回来测试。" };
		if (status >= 400) return { kind: "fail", text: "读取连接状态失败：" + String(d.error || ("HTTP " + status)) };
		const alive = !!(d.wechat && d.wechat.alive);
		return alive
			? { kind: "ok", text: "微信服务在运行（心跳正常）" }
			: { kind: "fail", text: "微信服务没在运行：确认微信客户端已登录，然后到待处理清单重启微信通道。" };
	}
	if (platform === "esp32") {
		if (!on) return { kind: "skip", text: "平台启用开关还关着，网关不会启动；先完成第 4 步启用，再回来测试。" };
		if (status >= 400) return { kind: "fail", text: "读取网关状态失败：" + String(d.error || ("HTTP " + status)) };
		if (d.running !== true) return { kind: "fail", text: "网关没在运行：到待处理清单点「重启 ESP32 网关」，或检查端口是否被占用。" };
		if (d.tokenSet !== true) return { kind: "fail", text: "网关还没生成接入令牌：到待处理清单点「生成接入令牌」。" };
		const host = String(d.publicHost || "").trim();
		if (WIZARD_LOOPBACK.indexOf(host) >= 0) {
			return { kind: "fail", text: "网关对外地址是本机回环，设备访问不到；回「填必填」填这台电脑的局域网 IP。" };
		}
		return { kind: "ok", text: "网关在运行，令牌已配置，对外地址 " + host };
	}
	if (status >= 400 || d.ok === false) {
		return { kind: "fail", text: "测试失败：" + String(d.error || ("HTTP " + status)) };
	}
	const r = d.result && typeof d.result === "object" ? d.result : {};
	if (platform === "bilibili") {
		if (r.loggedIn === true) return { kind: "ok", text: "B站已登录" + (r.name ? "：" + r.name : "") };
		return { kind: "fail", text: "B站未登录：" + String(r.error || "cookie 可能已失效，重新填一次") };
	}
	if (platform === "douyin") {
		if (r.loggedIn === true) return { kind: "ok", text: "抖音已登录" + (r.nickname ? "：" + r.nickname : "") };
		return { kind: "fail", text: "抖音未登录：" + String(r.error || "回「填必填」点「扫码登录」") };
	}
	if (platform === "qq") {
		const gw = r.gateway && typeof r.gateway === "object" ? r.gateway : {};
		if (gw.ok !== true) return { kind: "fail", text: "QQ 网关没在监听：" + String(r.error || "先用 QQ 卡头的「安装并启动 QQ 网关」") };
		if (r.loggedIn !== true) return { kind: "fail", text: "网关在线但没登录：" + String(r.error || "在 QQ 卡扫码登录") };
		return { kind: "ok", text: "QQ 网关在线，已登录" + (r.nickname ? "：" + r.nickname : "") };
	}
	return { kind: "fail", text: "未知平台：" + String(platform || "") };
}

// 测试失败 / 通过 / 跳过能否进入「启用」：只有失败挡路。
const wizardTestPassed = (t) => !!(t && (t.kind === "ok" || t.kind === "skip"));

// 测试步骤的提示文案（放在按钮旁边，说明这一测会做什么）。
function wizardTestHint(platform) {
	if (platform === "douyin") return "抖音检测会启动 Chrome 读取登录态，约 10 秒。";
	if (platform === "qq") return "会查询 QQ 网关的登录状态（NapCat 必须已启动）。";
	if (platform === "bilibili") return "会带着已保存的 cookie 请求 B站 接口，确认登录是否有效。";
	if (platform === "wechat") return "读取微信服务的心跳；服务刚启用时可能要等几秒。";
	if (platform === "esp32") return "读取网关状态、令牌与对外地址；网关没跑时先在待处理清单里修。";
	return "";
}

// 测试注册表（见 00-shell.js）。
__test.WIZARD_STEPS = WIZARD_STEPS;
__test.WIZARD_PLATFORMS = WIZARD_PLATFORMS;
__test.wizardPlatform = wizardPlatform;
__test.wizardEntryRelevant = wizardEntryRelevant;
__test.wizardEntriesFor = wizardEntriesFor;
__test.wizardBlockersFor = wizardBlockersFor;
__test.wizardValidate = wizardValidate;
__test.wizardSeedForm = wizardSeedForm;
__test.wizardTestRequest = wizardTestRequest;
__test.wizardTestVerdict = wizardTestVerdict;
__test.wizardTestPassed = wizardTestPassed;
