// ── 接口层 ────────────────────────────────────────────────────────────
const API = "/dsh-feiyu/api";

async function api(path, init, opts) {
	const r = await fetch(API + path, Object.assign({
		cache: "no-store",
		credentials: "same-origin",
		headers: { "content-type": "application/json" },
	}, init || {}));
	const text = await r.text();
	let data = {};
	try { data = text ? JSON.parse(text) : {}; } catch {
		throw new Error(r.status + " 非 JSON 响应：" + text.slice(0, 120));
	}
	if (!r.ok || (data.ok === false && !(opts && opts.allowNotOk))) {
		const err = new Error(data.error
			|| (Array.isArray(data.errors) && data.errors.length ? data.errors.join("；") : "")
			|| ("HTTP " + r.status));   // 后端 /services 把原因放在 errors 数组，别吞成"HTTP 200"（10-25 实测坑）
		err.status = r.status;   // 429 退避要用
		throw err;
	}
	return data;
}

// 429 限流：指数退避（1s,2s,4s,8s,16s）最多 5 次，不中止（ESP32 状态/日志轮询用）
const RETRY_DELAYS = [1000, 2000, 4000, 8000, 16000];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function apiRetry(path, init) {
	for (let attempt = 0; ; attempt++) {
		try {
			return await api(path, init);
		} catch (e) {
			if (!e || e.status !== 429 || attempt >= RETRY_DELAYS.length) throw e;
			await sleep(RETRY_DELAYS[attempt]);
		}
	}
}

// 五个平台各一个开关（顺序与 tools/lib/platforms.mjs 一致）；开关即持久，不再有 restart 标记
const PLATFORMS = [
	["bilibili", "B站"],
	["qq", "QQ"],
	["wechat", "微信"],
	["douyin", "抖音"],
	["esp32", "小智 ESP32"],
];
