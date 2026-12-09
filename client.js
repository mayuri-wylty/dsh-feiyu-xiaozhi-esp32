/**
 * dsh-feiyu —— 浏览器半边（DSH 原生设置页）
 *
 * 和 dsh-purge / 官方 dsh-client-ui-* 同一套契约：
 *   · 本文件由 dsh-client-modules 通过 package.json 的 exports["./client"] +
 *     dsh.client 声明发现，用 window.__ModuleLoader__ 包装成客户端模块；
 *   · inject: ["slots"] —— 等 slots 服务就绪再 apply；
 *   · 注册两个槽位 settings.section：「大肥鱼」（设置）与「大肥鱼 · 记忆」（只读记忆页）。
 *
 * 所有请求走同源 /dsh-feiyu/api/*，凭据由宿主会话自带，不需要任何 token。
 */
window.__ModuleLoader__.load({
	id: "dsh-feiyu",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		const react = require("react");
		const h = react.createElement;
		const { useState, useEffect, useCallback, useRef } = react;

		const name = "dsh-feiyu";
		const inject = ["slots"];

		// 测试注册表：各片段在自己末尾把要暴露的纯函数/组件挂上来（`__test.X = X;`），
		// footer 统一 `exports.__test = __test`。这样每条泳道只改自己的片段，不用抢同一段字面量。
		const __test = {};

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

		// ── 少量工具 ──────────────────────────────────────────────────────────
		// 深合并镜像后端 /api/config 的语义：面板状态不再丢同节其它嵌套字段（刷新恢复原状的根因）
		const section = (prev, patch) => {
			const deep = (b, o) => {
				const next = Object.assign({}, b && typeof b === "object" && !Array.isArray(b) ? b : {});
				for (const k of Object.keys(o || {})) {
					next[k] = o[k] && typeof o[k] === "object" && !Array.isArray(o[k]) ? deep(next[k], o[k]) : o[k];
				}
				return next;
			};
			return deep(prev, patch);
		};
		const short = (s, n) => {
			const t = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
			return t.length > n ? t.slice(0, n) + "…" : t;
		};

		// ── 记忆页数据面（T20）：只读 v2 视图 + 本地日期/相对时间 ──────────────
		// 所有页面数据都走这里，MemoryPage 自己按 tab 首次进入才 fetch（不预拉）。
		const memoryQuery = (view, params) => {
			const qs = new URLSearchParams();
			qs.set("view", String(view));
			for (const k of Object.keys(params || {})) {
				const v = params[k];
				if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
			}
			return "/memory/v2?" + qs.toString();
		};
		const memoryView = (view, params) => api(memoryQuery(view, params));

		const pad2 = (n) => (n < 10 ? "0" : "") + n;
		const localDayOf = (ts) => {
			const d = new Date(Number(ts) || Date.now());
			return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
		};
		const localMonthOf = (ts) => {
			const d = new Date(Number(ts) || Date.now());
			return d.getFullYear() + "-" + pad2(d.getMonth() + 1);
		};
		const clockOf = (ts) => {
			const n = Number(ts);
			if (!Number.isFinite(n) || n <= 0) return "";
			const d = new Date(n);
			return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
		};
		// 正数=未来（闹钟/复习），负数=过去（记忆）
		const whenText = (ts) => {
			const n = Number(ts);
			if (!Number.isFinite(n) || n <= 0) return "—";
			const diff = n - Date.now();
			const abs = Math.abs(diff);
			const unit = abs < 60_000 ? [Math.max(1, Math.round(abs / 1000)), "秒"]
				: abs < 3600_000 ? [Math.round(abs / 60_000), "分钟"]
					: abs < 86400_000 ? [Math.round(abs / 3600_000), "小时"]
						: [Math.round(abs / 86400_000), "天"];
			return diff > 0 ? unit[0] + " " + unit[1] + "后" : unit[0] + " " + unit[1] + "前";
		};
		const localToday = () => localDayOf(Date.now());
		const localMonth = () => localMonthOf(Date.now());

		// ── 设计系统 Token · 动效物理曲线 · 光学基础原语（Abyssal Bioluminescence × Optical Glass）──
		const CSS_TOKENS = `
:root{
  --fy-ease-spring:cubic-bezier(0.34,1.56,0.64,1);
  --fy-ease-expo:cubic-bezier(0.16,1,0.3,1);
  --fy-ease-snappy:cubic-bezier(0.2,0,0,1);
  --fy-accent:#3b6cf6;
  --fy-accent-2:#0891b2;
  --fy-accent-glow:rgba(59,108,246,.22);
  --fy-cyan-glow:rgba(8,145,178,.18);
  --fy-ok:#16a374;
  --fy-ok-glow:rgba(22,163,116,.28);
  --fy-warn:#d9941e;
  --fy-warn-glow:rgba(217,148,30,.24);
  --fy-danger:#d94848;
  --fy-danger-glow:rgba(217,72,72,.26);
  --fy-surface-0:var(--dsw-alias-bg-l1,#f6f8fc);
  --fy-surface-glass:color-mix(in srgb,var(--dsw-alias-bg-l1,#ffffff) 86%,rgba(59,108,246,.04));
  --fy-surface-elevated:color-mix(in srgb,var(--dsw-alias-bg-l1,#ffffff) 94%,transparent);
  --fy-surface-well:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 5.5%,transparent));
  --fy-border-subtle:color-mix(in srgb,var(--dsw-alias-border-l2,#d6dce8) 88%,rgba(59,108,246,.12));
  --fy-border-strong:color-mix(in srgb,var(--dsw-alias-border-l2,#c2ccde) 92%,rgba(59,108,246,.26));
  --fy-spot-color:rgba(59,108,246,.11);
  --fy-spot-border:rgba(59,108,246,.38);
  --fy-shadow-card:0 1px 2px rgba(15,23,42,.04),0 6px 20px -10px rgba(15,23,42,.08),inset 0 1px 0 rgba(255,255,255,.72);
  --fy-shadow-hover:0 2px 6px rgba(15,23,42,.06),0 14px 32px -14px rgba(37,99,235,.16),inset 0 1px 0 rgba(255,255,255,.85);
  --fy-shadow-pop:0 12px 36px -8px rgba(15,23,42,.18),0 2px 8px rgba(15,23,42,.06);
  --fy-blur:blur(14px) saturate(140%);
  --fy-radius-lg:16px;
  --fy-radius-md:12px;
  --fy-radius-sm:9px;
}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){
  --fy-accent:#5b93ff;
  --fy-accent-2:#22d3ee;
  --fy-accent-glow:rgba(91,147,255,.32);
  --fy-cyan-glow:rgba(34,211,238,.26);
  --fy-ok:#2ee59d;
  --fy-ok-glow:rgba(46,229,157,.34);
  --fy-warn:#f5b73b;
  --fy-warn-glow:rgba(245,183,59,.30);
  --fy-danger:#ff6464;
  --fy-danger-glow:rgba(255,100,100,.34);
  --fy-surface-0:var(--dsw-alias-bg-l1,#141821);
  --fy-surface-glass:color-mix(in srgb,var(--dsw-alias-bg-l1,#1b202b) 84%,rgba(34,211,238,.05));
  --fy-surface-elevated:color-mix(in srgb,var(--dsw-alias-bg-l1,#1f2533) 92%,rgba(91,147,255,.06));
  --fy-surface-well:color-mix(in srgb,var(--dsw-alias-bg-l2,#252b38) 86%,rgba(255,255,255,.02));
  --fy-border-subtle:color-mix(in srgb,var(--dsw-alias-border-l2,#323a4a) 82%,rgba(34,211,238,.14));
  --fy-border-strong:color-mix(in srgb,var(--dsw-alias-border-l2,#434f66) 86%,rgba(91,147,255,.34));
  --fy-spot-color:rgba(34,211,238,.11);
  --fy-spot-border:rgba(34,211,238,.44);
  --fy-shadow-card:0 2px 8px rgba(0,0,0,.28),0 10px 28px -14px rgba(0,0,0,.46),inset 0 1px 0 rgba(255,255,255,.06);
  --fy-shadow-hover:0 4px 14px rgba(0,0,0,.36),0 18px 40px -14px rgba(34,211,238,.20),inset 0 1px 0 rgba(255,255,255,.11);
  --fy-shadow-pop:0 18px 48px -8px rgba(0,0,0,.62),0 0 0 1px rgba(255,255,255,.06);
}}
html[data-theme=dark],.dark{
  --fy-accent:#5b93ff;
  --fy-accent-2:#22d3ee;
  --fy-accent-glow:rgba(91,147,255,.32);
  --fy-cyan-glow:rgba(34,211,238,.26);
  --fy-ok:#2ee59d;
  --fy-ok-glow:rgba(46,229,157,.34);
  --fy-warn:#f5b73b;
  --fy-warn-glow:rgba(245,183,59,.30);
  --fy-danger:#ff6464;
  --fy-danger-glow:rgba(255,100,100,.34);
  --fy-surface-0:var(--dsw-alias-bg-l1,#141821);
  --fy-surface-glass:color-mix(in srgb,var(--dsw-alias-bg-l1,#1b202b) 84%,rgba(34,211,238,.05));
  --fy-surface-elevated:color-mix(in srgb,var(--dsw-alias-bg-l1,#1f2533) 92%,rgba(91,147,255,.06));
  --fy-surface-well:color-mix(in srgb,var(--dsw-alias-bg-l2,#252b38) 86%,rgba(255,255,255,.02));
  --fy-border-subtle:color-mix(in srgb,var(--dsw-alias-border-l2,#323a4a) 82%,rgba(34,211,238,.14));
  --fy-border-strong:color-mix(in srgb,var(--dsw-alias-border-l2,#434f66) 86%,rgba(91,147,255,.34));
  --fy-spot-color:rgba(34,211,238,.11);
  --fy-spot-border:rgba(34,211,238,.44);
  --fy-shadow-card:0 2px 8px rgba(0,0,0,.28),0 10px 28px -14px rgba(0,0,0,.46),inset 0 1px 0 rgba(255,255,255,.06);
  --fy-shadow-hover:0 4px 14px rgba(0,0,0,.36),0 18px 40px -14px rgba(34,211,238,.20),inset 0 1px 0 rgba(255,255,255,.11);
  --fy-shadow-pop:0 18px 48px -8px rgba(0,0,0,.62),0 0 0 1px rgba(255,255,255,.06);
}

/* ── 全局关键帧动效库 ── */
@keyframes fy-enter{from{opacity:.94;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}
@keyframes fy-pulse-ring{0%{box-shadow:0 0 0 0 var(--fy-ok-glow)}70%{box-shadow:0 0 0 6px transparent}100%{box-shadow:0 0 0 0 transparent}}
@keyframes fy-pulse-danger{0%{box-shadow:0 0 0 0 var(--fy-danger-glow)}70%{box-shadow:0 0 0 7px transparent}100%{box-shadow:0 0 0 0 transparent}}
@keyframes fy-pulse-warn{0%{box-shadow:0 0 0 0 var(--fy-warn-glow)}70%{box-shadow:0 0 0 6px transparent}100%{box-shadow:0 0 0 0 transparent}}
@keyframes fy-flash{0%{border-color:var(--fy-ok);box-shadow:0 0 0 3px var(--fy-ok-glow)}100%{box-shadow:0 0 0 0 transparent}}
@keyframes fy-tip-in{from{opacity:0;transform:translateY(-3px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
@keyframes fy-radar{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}
@keyframes fy-flow-dash{to{stroke-dashoffset:-28}}
@keyframes fy-breathe{0%,100%{transform:scale(1);opacity:.92}50%{transform:scale(1.04);opacity:1}}

/* ── 光学卡片与指针高光 ── */
.fy-card{position:relative;border:1px solid var(--fy-border-subtle);border-radius:var(--fy-radius-lg);
  background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  padding:15px 17px;box-shadow:var(--fy-shadow-card);
  transition:border-color .22s var(--fy-ease-snappy),box-shadow .26s var(--fy-ease-expo),transform .24s var(--fy-ease-expo);
  animation:fy-enter .32s var(--fy-ease-expo) backwards}
.fy-card::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy)}
.fy-card:hover{border-color:var(--fy-border-strong);box-shadow:var(--fy-shadow-hover)}
.fy-card-head{position:relative;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 10px;margin-bottom:10px}
.fy-card-title{font-size:13.5px;font-weight:600;letter-spacing:-.01em}
.fy-row{position:relative;display:flex;align-items:center;gap:10px;margin:8px 0;flex-wrap:wrap}
.fy-label{min-width:96px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#8b95a5)}

/* ── 表单输入框与按钮（光学微触感）── */
.fy-input,input.fy-input,select.fy-input,textarea.fy-input{background:var(--fy-surface-well);
  border:1px solid var(--fy-border-subtle);color:inherit;border-radius:var(--fy-radius-sm);
  padding:6px 10px;font:inherit;font-size:13px;min-width:0;outline:none;font-variant-numeric:tabular-nums;
  transition:border-color .18s var(--fy-ease-snappy),box-shadow .22s var(--fy-ease-expo),background .18s}
input.fy-input:hover,select.fy-input:hover,textarea.fy-input:hover{border-color:var(--fy-border-strong)}
input.fy-input:focus,select.fy-input:focus,textarea.fy-input:focus{border-color:var(--fy-accent);box-shadow:0 0 0 3px var(--fy-accent-glow)}
input.fy-input{width:190px}
input.fy-w-lg{width:340px}
input.fy-w-md{width:248px}
input.fy-w-sm{width:84px}
input.fy-w-xs{width:64px}
select.fy-input{width:250px;min-width:0;max-width:100%}
textarea.fy-input{width:100%;min-height:136px;resize:vertical;line-height:1.65;font-family:inherit}

.fy-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:5px;
  background:color-mix(in srgb,var(--fy-surface-well) 60%,transparent);
  border:1px solid var(--fy-border-subtle);
  color:var(--dsw-alias-label-primary,inherit);border-radius:var(--fy-radius-sm);
  padding:5px 12px;font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;
  transition:background .18s var(--fy-ease-snappy),border-color .18s,color .18s,transform .16s var(--fy-ease-spring),box-shadow .2s}
.fy-btn:hover:not(:disabled){background:var(--fy-surface-well);border-color:var(--fy-border-strong);box-shadow:0 2px 10px -4px var(--fy-accent-glow);transform:translateY(-1px)}
.fy-btn:active:not(:disabled){transform:translateY(0) scale(.97)}
.fy-btn:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px}
.fy-btn:disabled{opacity:.48;cursor:default}
.fy-btn.primary{background:linear-gradient(135deg,var(--fy-accent),color-mix(in srgb,var(--fy-accent) 78%,var(--fy-accent-2)));
  border-color:transparent;color:#fff;font-weight:600;
  box-shadow:0 2px 10px -2px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.26)}
.fy-btn.primary:hover:not(:disabled){filter:brightness(1.07);color:#fff;box-shadow:0 6px 18px -4px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.35)}

/* ── 弹簧阻尼开关与分段控制器 ── */
.fy-switch{position:relative;flex:none;width:40px;height:22px;padding:0;border-radius:999px;cursor:pointer;
  border:1px solid var(--fy-border-subtle);background:var(--fy-surface-well);
  transition:background .24s var(--fy-ease-expo),border-color .22s,box-shadow .24s}
.fy-switch i{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;
  background:var(--dsw-alias-label-tertiary,#9aa4b2);box-shadow:0 1px 3px rgba(0,0,0,.22);
  transition:left .28s var(--fy-ease-spring),width .16s var(--fy-ease-snappy),background .2s,transform .2s var(--fy-ease-spring)}
.fy-switch:active:not(:disabled) i{width:20px}
.fy-switch.on{background:linear-gradient(135deg,var(--fy-accent),var(--fy-accent-2));border-color:transparent;box-shadow:0 0 12px -2px var(--fy-accent-glow)}
.fy-switch.on i{left:20px;background:#fff}
.fy-switch.on:active:not(:disabled) i{left:16px;width:20px}
.fy-switch:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px}
.fy-switch:disabled{opacity:.5;cursor:default}
.fy-danger{--fy-danger-local:var(--fy-danger);color:var(--fy-danger)}
.fy-switch.fy-danger.on{background:linear-gradient(135deg,var(--fy-danger),#f07167);border-color:transparent;box-shadow:0 0 14px -2px var(--fy-danger-glow)}

.fy-seg{display:inline-flex;padding:2px;gap:2px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);border-radius:10px;overflow:hidden}
.fy-seg-opt{background:transparent;border:0;border-radius:7px;
  color:var(--dsw-alias-label-secondary,#6b7480);padding:4px 13px;font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;
  transition:background .22s var(--fy-ease-expo),color .18s,box-shadow .22s,transform .16s var(--fy-ease-spring)}
.fy-seg-opt:hover:not(.on){color:var(--dsw-alias-label-primary,inherit);background:color-mix(in srgb,currentColor 6%,transparent)}
.fy-seg-opt:active{transform:scale(.96)}
.fy-seg-opt.on{background:linear-gradient(135deg,var(--fy-accent),color-mix(in srgb,var(--fy-accent) 82%,var(--fy-accent-2)));color:#fff;box-shadow:0 2px 8px -2px var(--fy-accent-glow)}
.fy-seg-opt.danger.on{background:linear-gradient(135deg,var(--fy-danger),#e85d5d);color:#fff;box-shadow:0 2px 10px -2px var(--fy-danger-glow)}

/* ── 呼吸状态点与光学胶囊 ── */
.fy-dot-ok,.fy-dot-warn,.fy-dot-off,.fy-dot-idle{position:relative;display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:6px;vertical-align:1px;flex:none}
.fy-dot-ok{background:var(--fy-ok);box-shadow:0 0 8px var(--fy-ok-glow);animation:fy-pulse-ring 2.8s var(--fy-ease-expo) infinite}
.fy-dot-warn{background:var(--fy-warn);box-shadow:0 0 8px var(--fy-warn-glow);animation:fy-pulse-warn 2.4s var(--fy-ease-expo) infinite}
.fy-dot-off{background:var(--fy-danger);box-shadow:0 0 8px var(--fy-danger-glow)}
.fy-dot-idle{background:var(--dsw-alias-label-tertiary,#9aa4b2);opacity:.55}
.fy-dot-ok[tabindex],.fy-dot-warn[tabindex],.fy-dot-off[tabindex],.fy-dot-idle[tabindex]{cursor:help}
.fy-dot-ok[tabindex]:focus-visible,.fy-dot-warn[tabindex]:focus-visible,.fy-dot-off[tabindex]:focus-visible,.fy-dot-idle[tabindex]:focus-visible{
  outline:2px solid var(--fy-accent);outline-offset:2px;border-radius:50%}

.fy-stats{display:flex;flex-wrap:wrap;gap:8px}
.fy-chip{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:4px 10px;border-radius:999px;font-variant-numeric:tabular-nums;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);
  transition:border-color .18s,background .18s}
.fy-chip b{font-weight:600}
.fy-tag{display:inline-flex;align-items:center;font-size:10.5px;padding:1px 7px;border-radius:6px;margin-right:5px;font-variant-numeric:tabular-nums;
  background:var(--fy-surface-well);border:1px solid color-mix(in srgb,var(--fy-border-subtle) 70%,transparent);color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-notice{font-size:12px;line-height:1.55;padding:9px 13px;border-radius:10px;border:1px solid color-mix(in srgb,var(--fy-accent) 26%,transparent);
  background:color-mix(in srgb,var(--fy-accent) 11%,var(--fy-surface-glass));color:var(--dsw-alias-label-primary,inherit);
  animation:fy-enter .22s var(--fy-ease-expo)}
.fy-notice.err{border-color:color-mix(in srgb,var(--fy-danger) 36%,transparent);background:color-mix(in srgb,var(--fy-danger) 12%,var(--fy-surface-glass))}
.fy-suffix{font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5);white-space:nowrap}
.fy-input-err,input.fy-input.fy-input-err{border-color:var(--fy-danger);box-shadow:0 0 0 3px var(--fy-danger-glow)}
.fy-icon-btn{padding:5px 9px;line-height:1}
.fy-unl{display:inline-flex;align-items:center;gap:6px;margin-left:6px}
.fy-unl-label{font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5);white-space:nowrap}
.fy-flash{animation:fy-flash 0.9s var(--fy-ease-expo)}
.fy-mono{font-family:ui-monospace,Consolas,"Courier New",monospace;font-size:12px;word-break:break-all;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}

/* ── 可聚焦光学气泡 Tooltip（display:none 隐藏态防 360px 溢出）── */
.fy-tip{position:relative;display:inline-flex;align-items:center}
.fy-tip-btn{width:17px;height:17px;padding:0;border-radius:50%;border:1px solid var(--fy-border-subtle);
  background:var(--fy-surface-well);color:var(--dsw-alias-label-tertiary,#98a2b3);font:inherit;font-size:10px;font-weight:600;line-height:1;cursor:help;flex:none;
  transition:color .16s,border-color .16s,transform .18s var(--fy-ease-spring),box-shadow .18s}
.fy-tip-btn:hover,.fy-tip-btn:focus-visible{color:var(--fy-accent);border-color:var(--fy-accent);box-shadow:0 0 0 3px var(--fy-accent-glow);transform:scale(1.08);outline:none}
.fy-tip-pop{position:absolute;z-index:60;left:0;top:calc(100% + 7px);min-width:180px;max-width:320px;padding:8px 11px;border-radius:10px;
  border:1px solid var(--fy-border-strong);background:var(--fy-surface-elevated);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-pop);font-size:12px;font-weight:400;line-height:1.55;color:var(--dsw-alias-label-primary,inherit);
  white-space:pre-line;text-align:left;display:none}
.fy-tip:hover>.fy-tip-pop,.fy-tip:focus-within>.fy-tip-pop{display:block;animation:fy-tip-in .16s var(--fy-ease-expo)}
@media (max-width:640px){.fy-tip-pop{left:auto;right:0;max-width:calc(100vw - 24px)}}
.fy-dot-ok:hover>.fy-tip-pop,.fy-dot-warn:hover>.fy-tip-pop,.fy-dot-off:hover>.fy-tip-pop,.fy-dot-idle:hover>.fy-tip-pop,
.fy-dot-ok:focus-within>.fy-tip-pop,.fy-dot-warn:focus-within>.fy-tip-pop,.fy-dot-off:focus-within>.fy-tip-pop,.fy-dot-idle:focus-within>.fy-tip-pop{
  display:block;animation:fy-tip-in .16s var(--fy-ease-expo)}
.fy-dot-ok>.fy-tip-pop,.fy-dot-warn>.fy-tip-pop,.fy-dot-off>.fy-tip-pop,.fy-dot-idle>.fy-tip-pop{left:-8px;top:13px}
@media (max-width:640px){.fy-dot-ok>.fy-tip-pop,.fy-dot-warn>.fy-tip-pop,.fy-dot-off>.fy-tip-pop,.fy-dot-idle>.fy-tip-pop{left:auto;right:-8px}}
.fy-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}

@media (prefers-reduced-motion: reduce){
  *,*::before,*::after{animation-duration:0.01ms !important;animation-iteration-count:1 !important;transition-duration:0.01ms !important;scroll-behavior:auto !important}
}
`;

		// ── 全局 Ctrl+K / ⌘K 光学玻璃命令舱（Abyssal Bioluminescence × Raycast/Linear）──
		const CSS_COMMAND = `
:root{
  --fy-cmd-veil:rgba(15,23,42,.26);
  --fy-cmd-veil-glow:radial-gradient(640px circle at 50% 16%,rgba(59,108,246,.08),transparent 70%);
  --fy-cmd-panel-bg:color-mix(in srgb,var(--dsw-alias-bg-l1,#ffffff) 93%,rgba(238,244,255,.98));
  --fy-cmd-panel-border:color-mix(in srgb,var(--fy-border-strong) 84%,rgba(59,108,246,.28));
  --fy-cmd-panel-shadow:0 24px 64px -14px rgba(15,23,42,.24),0 8px 20px -6px rgba(15,23,42,.10),0 0 0 1px rgba(59,108,246,.08),inset 0 1px 0 rgba(255,255,255,.94);
  --fy-cmd-active-bg:color-mix(in srgb,var(--fy-accent) 11%,var(--dsw-alias-bg-l1,#ffffff));
  --fy-cmd-active-border:color-mix(in srgb,var(--fy-accent) 28%,transparent);
  --fy-cmd-active-shadow:0 2px 12px -4px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.72);
  --fy-cmd-danger-bg:color-mix(in srgb,var(--fy-danger) 11%,var(--dsw-alias-bg-l1,#ffffff));
  --fy-cmd-danger-border:color-mix(in srgb,var(--fy-danger) 32%,transparent);
  --fy-cmd-kbd-bg:linear-gradient(180deg,rgba(255,255,255,.98),color-mix(in srgb,var(--fy-surface-well) 82%,#e2e8f0));
  --fy-cmd-kbd-border:color-mix(in srgb,var(--fy-border-strong) 92%,rgba(15,23,42,.14));
  --fy-cmd-kbd-shadow:0 1px 0 rgba(15,23,42,.08),inset 0 1px 0 rgba(255,255,255,.92);
  --fy-cmd-foot-bg:color-mix(in srgb,var(--fy-surface-well) 62%,transparent);
}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){
  --fy-cmd-veil:rgba(4,8,18,.64);
  --fy-cmd-veil-glow:radial-gradient(680px circle at 50% 16%,rgba(34,211,238,.11),transparent 70%);
  --fy-cmd-panel-bg:color-mix(in srgb,var(--dsw-alias-bg-l1,#141925) 90%,rgba(12,22,36,.96));
  --fy-cmd-panel-border:color-mix(in srgb,var(--fy-border-strong) 78%,rgba(34,211,238,.38));
  --fy-cmd-panel-shadow:0 30px 84px -14px rgba(0,0,0,.78),0 0 46px -18px rgba(34,211,238,.24),0 0 0 1px rgba(255,255,255,.06),inset 0 1px 0 rgba(255,255,255,.13);
  --fy-cmd-active-bg:color-mix(in srgb,var(--fy-accent) 19%,rgba(34,211,238,.08));
  --fy-cmd-active-border:color-mix(in srgb,var(--fy-accent-2) 36%,transparent);
  --fy-cmd-active-shadow:0 4px 16px -6px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.09);
  --fy-cmd-danger-bg:color-mix(in srgb,var(--fy-danger) 17%,rgba(30,14,18,.35));
  --fy-cmd-danger-border:color-mix(in srgb,var(--fy-danger) 42%,transparent);
  --fy-cmd-kbd-bg:linear-gradient(180deg,rgba(255,255,255,.10),rgba(255,255,255,.03));
  --fy-cmd-kbd-border:color-mix(in srgb,var(--fy-border-strong) 82%,rgba(255,255,255,.16));
  --fy-cmd-kbd-shadow:0 1px 2px rgba(0,0,0,.48),inset 0 1px 0 rgba(255,255,255,.13);
  --fy-cmd-foot-bg:color-mix(in srgb,var(--fy-surface-well) 48%,rgba(6,10,18,.42));
}}
html[data-theme=dark],.dark{
  --fy-cmd-veil:rgba(4,8,18,.64);
  --fy-cmd-veil-glow:radial-gradient(680px circle at 50% 16%,rgba(34,211,238,.11),transparent 70%);
  --fy-cmd-panel-bg:color-mix(in srgb,var(--dsw-alias-bg-l1,#141925) 90%,rgba(12,22,36,.96));
  --fy-cmd-panel-border:color-mix(in srgb,var(--fy-border-strong) 78%,rgba(34,211,238,.38));
  --fy-cmd-panel-shadow:0 30px 84px -14px rgba(0,0,0,.78),0 0 46px -18px rgba(34,211,238,.24),0 0 0 1px rgba(255,255,255,.06),inset 0 1px 0 rgba(255,255,255,.13);
  --fy-cmd-active-bg:color-mix(in srgb,var(--fy-accent) 19%,rgba(34,211,238,.08));
  --fy-cmd-active-border:color-mix(in srgb,var(--fy-accent-2) 36%,transparent);
  --fy-cmd-active-shadow:0 4px 16px -6px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.09);
  --fy-cmd-danger-bg:color-mix(in srgb,var(--fy-danger) 17%,rgba(30,14,18,.35));
  --fy-cmd-danger-border:color-mix(in srgb,var(--fy-danger) 42%,transparent);
  --fy-cmd-kbd-bg:linear-gradient(180deg,rgba(255,255,255,.10),rgba(255,255,255,.03));
  --fy-cmd-kbd-border:color-mix(in srgb,var(--fy-border-strong) 82%,rgba(255,255,255,.16));
  --fy-cmd-kbd-shadow:0 1px 2px rgba(0,0,0,.48),inset 0 1px 0 rgba(255,255,255,.13);
  --fy-cmd-foot-bg:color-mix(in srgb,var(--fy-surface-well) 48%,rgba(6,10,18,.42));
}

@keyframes fy-cmd-fade{from{opacity:0}to{opacity:1}}
@keyframes fy-cmd-pop{from{opacity:0;transform:translateY(-10px) scale(.965)}to{opacity:1;transform:translateY(0) scale(1)}}

.fy-cmd-backdrop{position:fixed;inset:0;z-index:10050;box-sizing:border-box;
  display:flex;align-items:flex-start;justify-content:center;
  padding:min(14vh,108px) 12px 24px;
  background-color:var(--fy-cmd-veil);background-image:var(--fy-cmd-veil-glow);
  backdrop-filter:blur(11px) saturate(135%);-webkit-backdrop-filter:blur(11px) saturate(135%);
  animation:fy-cmd-fade .16s var(--fy-ease-snappy)}

.fy-cmd-box,.fy-cmd-box *{box-sizing:border-box}
.fy-cmd-box{position:relative;width:100%;max-width:min(560px,calc(100vw - 24px));max-height:min(74vh,520px);
  display:flex;flex-direction:column;overflow:hidden;border-radius:18px;
  color:var(--dsw-alias-label-primary,inherit);
  background:var(--fy-cmd-panel-bg);border:1px solid var(--fy-cmd-panel-border);
  backdrop-filter:blur(22px) saturate(160%);-webkit-backdrop-filter:blur(22px) saturate(160%);
  box-shadow:var(--fy-cmd-panel-shadow);
  animation:fy-cmd-pop .22s var(--fy-ease-spring)}
.fy-cmd-box::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(280px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy)}
.fy-cmd-box::after{content:"";position:absolute;left:12%;right:12%;top:0;height:1px;pointer-events:none;
  background:linear-gradient(90deg,transparent,var(--fy-accent-glow) 34%,var(--fy-cyan-glow) 66%,transparent)}

.fy-cmd-search{position:relative;display:flex;align-items:center;gap:10px;padding:13px 15px;min-width:0;
  border-bottom:1px solid var(--fy-border-subtle)}
.fy-cmd-search::after{content:"";position:absolute;left:16px;right:16px;bottom:-1px;height:1.5px;pointer-events:none;
  background:linear-gradient(90deg,transparent,var(--fy-accent),var(--fy-accent-2),transparent);
  opacity:0;transform:scaleX(.24);
  transition:opacity .22s var(--fy-ease-snappy),transform .28s var(--fy-ease-expo)}
.fy-cmd-search:focus-within::after{opacity:1;transform:scaleX(1)}

.fy-cmd-search-icon{flex:none;color:var(--dsw-alias-label-tertiary,#8b95a5);
  transition:color .18s var(--fy-ease-snappy),filter .2s}
.fy-cmd-search:focus-within .fy-cmd-search-icon{color:var(--fy-accent);filter:drop-shadow(0 0 6px var(--fy-accent-glow))}

.fy-cmd-input{flex:1 1 auto;min-width:0;width:100%;border:0;margin:0;padding:2px 0;background:transparent;
  color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:14.5px;font-weight:450;line-height:1.4;
  outline:none;caret-color:var(--fy-accent)}
.fy-cmd-input::placeholder{color:var(--dsw-alias-label-tertiary,#8b95a5);opacity:.85}

.fy-cmd-clear{flex:none;display:inline-flex;align-items:center;justify-content:center;width:21px;height:21px;padding:0;
  border-radius:50%;border:1px solid var(--fy-border-subtle);background:var(--fy-surface-well);
  color:var(--dsw-alias-label-secondary,#6b7480);font:inherit;font-size:13px;line-height:1;cursor:pointer;
  transition:background .16s,color .16s,border-color .16s,transform .16s var(--fy-ease-spring)}
.fy-cmd-clear:hover{color:var(--dsw-alias-label-primary,inherit);border-color:var(--fy-border-strong);transform:scale(1.06)}
.fy-cmd-clear:active{transform:scale(.94)}
.fy-cmd-clear:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px}

.fy-cmd-esc{flex:none;display:inline-flex;align-items:center;justify-content:center;height:22px;padding:0 7px;
  border-radius:6px;background:var(--fy-cmd-kbd-bg);border:1px solid var(--fy-cmd-kbd-border);border-bottom-width:2px;
  box-shadow:var(--fy-cmd-kbd-shadow);color:var(--dsw-alias-label-secondary,#6b7480);
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;font-weight:600;line-height:1;
  cursor:pointer;transition:border-color .16s,color .16s,transform .14s var(--fy-ease-spring)}
.fy-cmd-esc:hover{border-color:var(--fy-accent);color:var(--fy-accent)}
.fy-cmd-esc:active{transform:translateY(1px)}
.fy-cmd-esc:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px}

.fy-cmd-list{position:relative;flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;
  padding:8px;overscroll-behavior:contain;scrollbar-width:thin}
.fy-cmd-group+.fy-cmd-group{margin-top:6px;padding-top:6px;
  border-top:1px solid color-mix(in srgb,var(--fy-border-subtle) 58%,transparent)}
.fy-cmd-group-label{padding:4px 10px 4px 12px;font-size:10.5px;font-weight:600;letter-spacing:.06em;
  color:var(--dsw-alias-label-tertiary,#8b95a5);user-select:none}

.fy-cmd-item{position:relative;display:flex;align-items:center;justify-content:space-between;gap:10px;
  width:100%;min-width:0;margin:1px 0;padding:9px 11px 9px 14px;text-align:left;
  border:1px solid transparent;border-radius:10px;background:transparent;
  color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;line-height:1.35;cursor:pointer;
  transition:background .14s var(--fy-ease-snappy),border-color .14s var(--fy-ease-snappy),box-shadow .18s var(--fy-ease-expo),transform .14s var(--fy-ease-spring)}
.fy-cmd-item::before{content:"";position:absolute;left:4px;top:50%;width:3px;height:18px;border-radius:99px;
  background:linear-gradient(180deg,var(--fy-accent),var(--fy-accent-2));
  opacity:0;transform:translateY(-50%) scaleY(0);
  transition:transform .2s var(--fy-ease-spring),opacity .14s var(--fy-ease-snappy)}
.fy-cmd-item:focus-visible{outline:2px solid var(--fy-accent);outline-offset:-1px}
.fy-cmd-item.active{background:var(--fy-cmd-active-bg);border-color:var(--fy-cmd-active-border);box-shadow:var(--fy-cmd-active-shadow)}
.fy-cmd-item.active::before{opacity:1;transform:translateY(-50%) scaleY(1);box-shadow:0 0 10px var(--fy-accent-glow)}
.fy-cmd-item:active:not(.disabled){transform:scale(.992)}

.fy-cmd-item.danger .fy-cmd-item-title{color:var(--fy-danger)}
.fy-cmd-item.danger::before{background:linear-gradient(180deg,var(--fy-danger),#f07167)}
.fy-cmd-item.danger.active{background:var(--fy-cmd-danger-bg);border-color:var(--fy-cmd-danger-border);
  box-shadow:0 3px 14px -5px var(--fy-danger-glow)}
.fy-cmd-item.danger.active::before{box-shadow:0 0 10px var(--fy-danger-glow)}
.fy-cmd-item.disabled{opacity:.42;cursor:not-allowed}

.fy-cmd-item-main{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:8px}
.fy-cmd-danger-dot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--fy-danger);
  box-shadow:0 0 7px var(--fy-danger-glow)}
.fy-cmd-item-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;letter-spacing:-.005em}

.fy-cmd-item-meta{flex:none;display:inline-flex;align-items:center;gap:6px;max-width:48%;min-width:0}
.fy-cmd-badge{display:inline-flex;align-items:center;max-width:116px;padding:2px 7px;border-radius:999px;
  font-size:11px;line-height:1.25;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);color:var(--dsw-alias-label-secondary,#6b7480)}
.fy-cmd-item.danger .fy-cmd-badge{color:var(--fy-danger);border-color:color-mix(in srgb,var(--fy-danger) 30%,transparent);
  background:color-mix(in srgb,var(--fy-danger) 10%,transparent)}

.fy-cmd-kbd{display:inline-flex;align-items:center;justify-content:center;min-width:21px;height:21px;padding:0 6px;
  border-radius:6px;background:var(--fy-cmd-kbd-bg);border:1px solid var(--fy-cmd-kbd-border);border-bottom-width:2px;
  box-shadow:var(--fy-cmd-kbd-shadow);color:var(--dsw-alias-label-secondary,#6b7480);
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;font-weight:600;line-height:1;
  letter-spacing:.02em;font-variant-numeric:tabular-nums;white-space:nowrap;
  transition:border-color .16s,color .16s}
.fy-cmd-item.active .fy-cmd-kbd{border-color:color-mix(in srgb,var(--fy-accent) 55%,var(--fy-cmd-kbd-border));color:var(--fy-accent)}
.fy-cmd-item.danger.active .fy-cmd-kbd{border-color:color-mix(in srgb,var(--fy-danger) 55%,var(--fy-cmd-kbd-border));color:var(--fy-danger)}

.fy-cmd-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
  padding:34px 16px;text-align:center;color:var(--dsw-alias-label-tertiary,#8b95a5)}
.fy-cmd-empty-icon{opacity:.72;color:var(--fy-accent-2)}
.fy-cmd-empty-text{font-size:13px;font-weight:500}

.fy-cmd-foot{position:relative;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;
  padding:8px 14px;border-top:1px solid var(--fy-border-subtle);background:var(--fy-cmd-foot-bg);
  font-size:11px;color:var(--dsw-alias-label-tertiary,#8b95a5);user-select:none}
.fy-cmd-foot-keys{display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0}
.fy-cmd-foot-item{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.fy-cmd-foot .fy-cmd-kbd{min-width:18px;height:18px;padding:0 5px;font-size:10px}
.fy-cmd-foot-meta{display:inline-flex;align-items:center;gap:8px;margin-left:auto;font-variant-numeric:tabular-nums;white-space:nowrap}
.fy-cmd-foot-scope{padding:1px 7px;border-radius:999px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);
  color:var(--dsw-alias-label-secondary,#6b7480);font-size:10.5px;max-width:140px;overflow:hidden;text-overflow:ellipsis}
.fy-cmd-foot-count{font-variant-numeric:tabular-nums}

@media (max-width:440px){
  .fy-cmd-backdrop{padding:min(10vh,64px) 10px 16px}
  .fy-cmd-box{max-width:calc(100vw - 20px);border-radius:15px}
  .fy-cmd-search{padding:11px 12px;gap:8px}
  .fy-cmd-input{font-size:14px}
  .fy-cmd-list{padding:6px}
  .fy-cmd-item{padding:8px 9px 8px 12px;gap:8px}
  .fy-cmd-badge{max-width:86px}
  .fy-cmd-foot{padding:7px 12px}
  .fy-cmd-foot-keys{gap:6px}
  .fy-cmd-foot-item:first-child{display:none}
}

@media (prefers-reduced-motion: reduce){
  .fy-cmd-backdrop,.fy-cmd-box{animation:none !important}
  .fy-cmd-item,.fy-cmd-item::before,.fy-cmd-search::after{transition:none !important}
}
`;

		// ── 设置工作台 Bento 网格 · 黏性分类坞 · 光学诊断/向导/通道/安全区样式（T03）──
		const CSS_SETTINGS = `
/* ── Bento 工作台根容器与响应式双列（严禁外层包裹 div，直属子序不变）── */
.fy-panel{container-type:inline-size;container-name:fy-panel;min-width:0;max-width:100%;display:grid;
  grid-template-columns:minmax(0,1fr);gap:14px;padding:4px 0 56px;
  color:var(--dsw-alias-label-primary,inherit);font-size:13px;box-sizing:border-box}
.fy-panel *,.fy-panel *::before,.fy-panel *::after{box-sizing:border-box}
.fy-panel > *{grid-column:1 / -1;min-width:0;max-width:100%}
.fy-panel > [id]{scroll-margin-top:68px}
.fy-panel input.fy-input,.fy-panel select.fy-input,.fy-panel textarea.fy-input{max-width:100%}
/* 轻量首屏渐入：零空白首帧，长页不隐藏视口外卡片 */
.fy-panel > .fy-card:nth-of-type(2){animation-delay:.02s}
.fy-panel > .fy-card:nth-of-type(3){animation-delay:.04s}

/* 桌面端非对称双列 Bento（768px 仍单列防挤压，820px+ 成对并排） */
@media (min-width:820px){
  .fy-panel{grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch}
  .fy-panel > [data-bento="half"]{grid-column:span 1}
  .fy-panel > [data-bento="half"] .fy-label{min-width:76px}
  .fy-panel > [data-bento="half"] .fy-field input.fy-input:not(.fy-w-sm):not(.fy-w-xs){flex:1 1 110px;width:auto;min-width:0;max-width:100%}
  .fy-panel > [data-bento="half"] .fy-field select.fy-input{flex:1 1 130px;width:auto;min-width:0;max-width:100%}
  .fy-panel > [data-bento="half"] .fy-seg-opt{padding:4px 10px}
  .fy-panel > [data-bento="half"] .fy-conn-ck input.fy-input{flex:1 1 100px;width:auto;min-width:0;max-width:100%}
}

/* 分类过滤：仅切换显隐，零卸载，表单未保存草稿完整保留 */
.fy-panel[data-wb-cat="channels"] > [data-wb-group]:not([data-wb-group="channels"]):not([data-wb-group="always"]){display:none}
.fy-panel[data-wb-cat="core"] > [data-wb-group]:not([data-wb-group="core"]):not([data-wb-group="always"]){display:none}
.fy-panel[data-wb-cat="freedom"] > [data-wb-group]:not([data-wb-group="freedom"]):not([data-wb-group="always"]){display:none}

/* 命令舱跳转定位脉冲高亮 */
@keyframes fy-card-locate{
  0%{border-color:var(--fy-accent-2);box-shadow:0 0 0 0 var(--fy-cyan-glow),var(--fy-shadow-hover)}
  28%{border-color:var(--fy-accent);box-shadow:0 0 0 5px var(--fy-accent-glow),0 0 28px -4px var(--fy-cyan-glow)}
  100%{border-color:var(--fy-border-subtle);box-shadow:var(--fy-shadow-card)}
}
.fy-card-locate{animation:fy-card-locate 1.35s var(--fy-ease-expo) !important;scroll-margin-top:68px}

/* ── Hero 抬头与呼吸光学徽标 ── */
.fy-hero{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px 14px;padding:2px 2px 0}
.fy-hero-meta{display:flex;align-items:center;gap:12px;min-width:0}
.fy-hero-act{display:flex;align-items:center;gap:8px;margin-left:auto;flex-wrap:wrap}
.fy-avatar{position:relative;width:42px;height:42px;border-radius:13px;flex:none;
  display:flex;align-items:center;justify-content:center;font-size:21px;
  background:radial-gradient(circle at 28% 24%,color-mix(in srgb,var(--fy-accent-2) 22%,var(--fy-surface-elevated)),color-mix(in srgb,var(--fy-accent) 14%,var(--fy-surface-well)));
  border:1px solid color-mix(in srgb,var(--fy-accent) 28%,var(--fy-border-subtle));
  box-shadow:0 6px 20px -6px var(--fy-accent-glow),0 0 0 1px color-mix(in srgb,var(--fy-accent-2) 14%,transparent),inset 0 1px 0 rgba(255,255,255,.42);
  transition:transform .24s var(--fy-ease-spring),box-shadow .26s var(--fy-ease-expo)}
.fy-avatar:hover{transform:translateY(-1px) scale(1.04);box-shadow:0 10px 24px -6px var(--fy-accent-glow),0 0 16px -4px var(--fy-cyan-glow),inset 0 1px 0 rgba(255,255,255,.55)}
.fy-h1{font-size:16px;font-weight:700;letter-spacing:-.02em;line-height:1.25}

/* ── 黏性工作台分类导航坞（供 T07 总装与设置页共用）── */
.fy-wb-nav{position:sticky;top:6px;z-index:30;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 10px;
  padding:6px 8px;border-radius:14px;border:1px solid var(--fy-border-subtle);
  background:color-mix(in srgb,var(--fy-surface-elevated) 84%,transparent);
  backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);transition:border-color .2s var(--fy-ease-snappy),box-shadow .24s var(--fy-ease-expo)}
.fy-wb-nav:hover{border-color:var(--fy-border-strong)}
.fy-wb-pills{display:flex;align-items:center;flex-wrap:wrap;gap:4px;min-width:0}
.fy-wb-pill{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;
  border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary,#6b7480);
  font:inherit;font-size:12.5px;font-weight:500;line-height:1.25;cursor:pointer;white-space:nowrap;
  transition:background .2s var(--fy-ease-expo),color .18s,border-color .18s,box-shadow .22s,transform .16s var(--fy-ease-spring)}
.fy-wb-pill:hover:not(.on){color:var(--dsw-alias-label-primary,inherit);background:var(--fy-surface-well);border-color:var(--fy-border-subtle)}
.fy-wb-pill:active{transform:scale(.97)}
.fy-wb-pill:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px}
.fy-wb-pill.on{background:linear-gradient(135deg,var(--fy-accent),color-mix(in srgb,var(--fy-accent) 76%,var(--fy-accent-2)));
  color:#fff;font-weight:600;border-color:transparent;
  box-shadow:0 3px 12px -3px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.28)}
.fy-wb-badge{display:inline-flex;align-items:center;justify-content:center;min-width:18px;padding:1px 6px;border-radius:999px;
  font-size:10.5px;font-weight:600;line-height:1.3;font-variant-numeric:tabular-nums;
  background:var(--fy-surface-well);color:var(--dsw-alias-label-secondary,#6b7480);
  transition:background .18s,color .18s}
.fy-wb-pill.on .fy-wb-badge{background:rgba(255,255,255,.22);color:#fff}
.fy-wb-badge.warn{background:color-mix(in srgb,var(--fy-danger) 16%,transparent);color:var(--fy-danger);
  box-shadow:0 0 0 1px color-mix(in srgb,var(--fy-danger) 30%,transparent)}
.fy-wb-pill.on .fy-wb-badge.warn{background:var(--fy-danger);color:#fff;box-shadow:0 0 10px -1px var(--fy-danger-glow)}
.fy-wb-kbd-btn{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;
  border:1px solid var(--fy-border-subtle);background:var(--fy-surface-well);
  color:var(--dsw-alias-label-secondary,#6b7480);font:inherit;font-size:12px;font-weight:500;cursor:pointer;white-space:nowrap;
  transition:border-color .18s var(--fy-ease-snappy),color .18s,background .18s,box-shadow .2s,transform .16s var(--fy-ease-spring)}
.fy-wb-kbd-btn:hover{color:var(--dsw-alias-label-primary,inherit);border-color:var(--fy-border-strong);
  background:var(--fy-surface-elevated);box-shadow:0 3px 12px -4px var(--fy-accent-glow);transform:translateY(-1px)}
.fy-wb-kbd-btn:active{transform:scale(.97)}
.fy-wb-kbd-btn:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px}
.fy-wb-kbd{display:inline-flex;align-items:center;padding:1px 5px;border-radius:5px;
  font-family:ui-monospace,Consolas,"Courier New",monospace;font-size:10.5px;font-weight:600;line-height:1.35;
  color:var(--dsw-alias-label-primary,inherit);background:var(--fy-surface-elevated);
  border:1px solid var(--fy-border-strong);box-shadow:0 1px 0 var(--fy-border-subtle)}

/* ── 折叠子组与通用行组 ── */
.fy-group{display:flex;flex-direction:column;gap:10px}
.fy-group-head{align-self:flex-start;background:transparent;border:0;padding:3px 0;font:inherit;font-size:13px;font-weight:600;
  color:inherit;cursor:pointer;transition:color .16s}
.fy-group-head:hover{color:var(--fy-accent)}
.fy-group-head:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px;border-radius:6px}
.fy-group-body{flex-direction:column;gap:14px}
.fy-group.sub{margin-top:8px;padding-top:6px;border-top:1px dashed color-mix(in srgb,var(--fy-border-subtle) 78%,transparent)}
.fy-group.sub .fy-group-head{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#8b95a5);margin-top:0}
.fy-group.sub .fy-group-body{gap:0}
.fy-general-group{font-size:11.5px;font-weight:600;letter-spacing:.03em;color:var(--dsw-alias-label-secondary,#8b95a5);
  margin:14px 0 4px;padding-top:10px;border-top:1px dashed color-mix(in srgb,var(--fy-border-subtle) 75%,transparent)}
.fy-general-group:first-of-type{margin-top:0;padding-top:0;border-top:0}

/* ── 通道卡头 · 连接摘要 · 二维码 · 日报与对话气泡 ── */
.fy-channel .fy-card-head{align-items:center;min-height:30px;padding-bottom:10px;margin-bottom:10px;
  border-bottom:1px solid color-mix(in srgb,var(--fy-border-subtle) 65%,transparent)}
.fy-channel .fy-card-title{display:flex;align-items:center;gap:2px}
.fy-channel .fy-card-title .fy-dot-ok,.fy-channel .fy-card-title .fy-dot-warn,
.fy-channel .fy-card-title .fy-dot-off,.fy-channel .fy-card-title .fy-dot-idle{margin:0 0 0 8px}
.fy-card-act{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:6px 8px}
.fy-conn-sum{font-size:12.5px;flex:1 1 130px;min-width:0;overflow-wrap:anywhere}
.fy-field:has(.fy-conn-sum){flex-wrap:wrap}
.fy-field .fy-btn,.fy-field .fy-tag{white-space:nowrap;flex:none}
.fy-conn-cap{font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-conn-qr{width:160px;height:160px;max-width:100%;padding:6px;border-radius:12px;background:#fff;object-fit:contain;
  border:1px solid var(--fy-border-subtle);box-shadow:0 6px 20px -8px rgba(15,23,42,.22)}
.fy-conn-ck{padding:8px 10px;border-radius:var(--fy-radius-md);background:color-mix(in srgb,var(--fy-surface-well) 68%,transparent);
  border:1px solid color-mix(in srgb,var(--fy-border-subtle) 80%,transparent)}
.fy-mem{max-height:232px;overflow:auto;margin-top:8px;font-size:12px;line-height:1.7;padding-right:2px}
.fy-report{max-height:260px;overflow:auto;margin-top:10px;font-size:12px;line-height:1.7;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);border-radius:10px;
  padding:10px 12px;white-space:pre-wrap;word-break:break-word}
.fy-mem-item{padding:4px 0;border-bottom:1px dashed var(--fy-border-subtle);color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-mem-item b{color:var(--dsw-alias-label-primary,inherit);font-weight:500;margin-right:6px}

/* ── 危险安全区（发光珊瑚左边界）与实验区二次确认 ── */
.fy-zone{display:flex;flex-direction:column;gap:6px;margin-top:6px;
  border-left:3px solid var(--fy-danger);border-radius:0 var(--fy-radius-sm) var(--fy-radius-sm) 0;
  padding:6px 6px 6px 12px;
  background:linear-gradient(90deg,color-mix(in srgb,var(--fy-danger) 7.5%,transparent),transparent 68%);
  box-shadow:-3px 0 12px -5px var(--fy-danger-glow)}
.fy-card > .fy-zone:first-child{margin-top:0}
.fy-zone-head{display:flex;align-items:center;gap:10px;align-self:flex-start;background:transparent;border:0;
  padding:2px 0;font:inherit;font-size:13px;font-weight:600;color:inherit;cursor:pointer;transition:color .16s}
.fy-zone-head:hover{color:var(--fy-danger)}
.fy-zone-head:focus-visible{outline:2px solid var(--fy-danger);outline-offset:2px;border-radius:6px}
.fy-zone-summary{font-size:11.5px;font-weight:400;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-zone-body{flex-direction:column;gap:0}
.fy-exp-confirm{display:flex;flex-direction:column;gap:5px;margin:8px 0 2px;padding:11px 13px;border-radius:11px;
  border:1px solid color-mix(in srgb,var(--fy-danger) 55%,transparent);
  background:linear-gradient(135deg,color-mix(in srgb,var(--fy-danger) 11%,var(--fy-surface-elevated)),color-mix(in srgb,var(--fy-danger) 5%,var(--fy-surface-glass)));
  box-shadow:0 6px 20px -10px var(--fy-danger-glow);animation:fy-enter .2s var(--fy-ease-expo)}
.fy-exp-confirm-title{font-size:13px;font-weight:600;color:var(--fy-danger)}
.fy-exp-confirm-risk{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#6b7480)}
.fy-exp-confirm .fy-row{margin:4px 0 0}

/* ── ESP32 遥测胶囊 · 耗时指标 · 白名单与云端管线子卡 ── */
.fy-esp32-checks{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;font-size:12px;min-width:0}
.fy-esp32-chk{display:inline-flex;align-items:center;white-space:nowrap;padding:3px 9px;border-radius:999px;
  font-size:11.5px;font-weight:500;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);
  transition:border-color .18s,background .18s}
.fy-esp32-chk[data-state="ok"]{border-color:color-mix(in srgb,var(--fy-ok) 32%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--fy-ok) 7%,var(--fy-surface-well))}
.fy-esp32-chk[data-state="off"]{border-color:color-mix(in srgb,var(--fy-danger) 36%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--fy-danger) 8%,var(--fy-surface-well))}
.fy-esp32-allow{display:flex;flex-wrap:wrap;align-items:center;gap:6px;flex:1 1 200px;min-width:0;max-width:100%}
.fy-esp32-allow input.fy-input{flex:1 1 140px;width:auto;min-width:0;max-width:100%}
.fy-esp32-wl{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;
  font-family:ui-monospace,Consolas,"Courier New",monospace;font-variant-numeric:tabular-nums;
  padding:2px 5px 2px 10px;border-radius:999px;max-width:100%;overflow-wrap:anywhere;
  background:color-mix(in srgb,var(--fy-accent) 8%,var(--fy-surface-well));
  border:1px solid color-mix(in srgb,var(--fy-accent) 22%,var(--fy-border-subtle))}
.fy-esp32-wl-x{background:transparent;border:0;padding:0 5px;font:inherit;font-size:14px;line-height:1;
  color:var(--dsw-alias-label-tertiary,#98a2b3);cursor:pointer;border-radius:50%;transition:color .15s,background .15s}
.fy-esp32-wl-x:hover{color:var(--fy-danger);background:color-mix(in srgb,var(--fy-danger) 12%,transparent)}
.fy-esp32-join{margin-left:auto;padding:2px 10px;font-size:11.5px}
.fy-esp32-sec{font-size:12px;font-weight:600;letter-spacing:.01em;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-esp32-kind{margin-top:12px;padding:11px 13px;border-radius:var(--fy-radius-md);
  background:color-mix(in srgb,var(--fy-surface-well) 54%,transparent);
  border:1px solid color-mix(in srgb,var(--fy-border-subtle) 80%,transparent)}
.fy-prov .fy-field input.fy-input{flex:1 1 180px;width:auto;min-width:0;max-width:100%}
.fy-dev-list{display:flex;flex-direction:column;gap:4px;margin-top:4px}
.fy-dev{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;padding:7px 9px;border-radius:9px;font-size:12px;
  background:color-mix(in srgb,var(--fy-surface-well) 52%,transparent);border:1px solid color-mix(in srgb,var(--fy-border-subtle) 65%,transparent);
  transition:border-color .16s,background .16s}
.fy-dev:hover{border-color:var(--fy-border-strong);background:var(--fy-surface-well)}
.fy-dev b{font-family:ui-monospace,Consolas,"Courier New",monospace;font-weight:600;overflow-wrap:anywhere}
.fy-card .fy-stats .fy-chip{border-color:color-mix(in srgb,var(--fy-accent-2) 26%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--fy-accent-2) 7%,var(--fy-surface-well))}
.fy-card .fy-stats .fy-chip b{color:var(--fy-accent-2)}
.fy-bubble{font-size:12px;line-height:1.6;padding:6px 10px;border-radius:10px;margin:5px 0;word-break:break-word;
  background:var(--fy-surface-well);border:1px solid color-mix(in srgb,var(--fy-border-subtle) 65%,transparent)}
.fy-bubble b{font-weight:600;margin-right:6px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-bubble.user{background:color-mix(in srgb,var(--fy-accent) 10%,var(--fy-surface-well));
  border-color:color-mix(in srgb,var(--fy-accent) 22%,transparent)}
.fy-bubble.assistant{background:color-mix(in srgb,var(--fy-ok) 10%,var(--fy-surface-well));
  border-color:color-mix(in srgb,var(--fy-ok) 24%,transparent)}

/* ── 顶部光学状态条与体检明细 ── */
.fy-statusbar{position:relative;display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;padding:9px 13px;
  border-radius:var(--fy-radius-lg);border:1px solid var(--fy-border-subtle);
  background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);transition:border-color .2s var(--fy-ease-snappy),box-shadow .24s var(--fy-ease-expo)}
.fy-statusbar::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(220px circle at var(--mx,50%) var(--my,50%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy)}
.fy-statusbar:hover{border-color:var(--fy-border-strong)}
.fy-sb-dots{position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:3px 6px;min-width:0}
.fy-sb-dot{display:inline-flex;align-items:center;background:transparent;border:1px solid transparent;border-radius:999px;
  padding:4px 9px;font:inherit;font-size:12.5px;font-weight:500;color:inherit;cursor:pointer;white-space:nowrap;
  transition:color .16s,background .18s var(--fy-ease-snappy),border-color .18s,transform .16s var(--fy-ease-spring)}
.fy-sb-dot:hover{color:var(--fy-accent);background:var(--fy-surface-well);border-color:var(--fy-border-subtle);transform:translateY(-1px)}
.fy-sb-dot:active{transform:scale(.97)}
.fy-sb-dot:focus-visible{outline:2px solid var(--fy-accent);outline-offset:1px}
.fy-sb-right{position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-left:auto}
.fy-selftest-busy{border-color:var(--fy-accent) !important;box-shadow:0 0 0 3px var(--fy-accent-glow);
  animation:fy-breathe 1.2s ease-in-out infinite}
.fy-check{font-size:12px;line-height:1.85;max-height:220px;overflow:auto;padding:10px 14px;
  border-radius:var(--fy-radius-md);border:1px solid var(--fy-border-subtle);
  background:var(--fy-surface-glass);box-shadow:var(--fy-shadow-card);animation:fy-enter .22s var(--fy-ease-expo)}
.fy-check span.ok{color:var(--fy-ok);font-weight:600}
.fy-check span.no{color:var(--fy-danger);font-weight:600}

/* ── 待处理诊断面板与空闲光学呼吸脉搏条 ── */
.fy-pending{position:relative;display:flex;flex-direction:column;gap:8px;padding:12px 15px;
  border-radius:var(--fy-radius-lg);border:1px solid var(--fy-border-subtle);
  background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);transition:border-color .22s var(--fy-ease-snappy),box-shadow .24s var(--fy-ease-expo)}
.fy-pending::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy)}
.fy-pending:hover{border-color:var(--fy-border-strong)}
.fy-pending[data-doctor="issues"]{border-left:3px solid var(--fy-warn)}
.fy-pending[data-doctor="issues"]:has(.sev-blocker){border-left-color:var(--fy-danger)}
.fy-pending[data-doctor="error"]{border-left:3px solid var(--fy-danger)}

/* 全清闲态：单行翠绿光学呼吸脉搏条（保留全部原文本与 DOM 结构） */
.fy-pending.fy-pending-calm{flex-direction:row;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:9px 14px;
  border-color:color-mix(in srgb,var(--fy-ok) 32%,var(--fy-border-subtle));
  background:linear-gradient(90deg,color-mix(in srgb,var(--fy-ok) 8%,var(--fy-surface-glass)),var(--fy-surface-glass) 58%)}
.fy-pending.fy-pending-calm .fy-pending-head{display:contents}
.fy-pending.fy-pending-calm .fy-pending-title{order:1}
.fy-pending.fy-pending-calm .fy-pending-ok{order:2;display:inline-flex;align-items:center;gap:7px;padding:3px 11px;
  border-radius:999px;font-size:12px;font-weight:600;color:var(--fy-ok);
  background:color-mix(in srgb,var(--fy-ok) 12%,transparent);
  border:1px solid color-mix(in srgb,var(--fy-ok) 28%,transparent)}
.fy-pending.fy-pending-calm .fy-pending-ok::before{content:"";width:7px;height:7px;border-radius:50%;flex:none;
  background:var(--fy-ok);box-shadow:0 0 9px var(--fy-ok-glow);animation:fy-pulse-ring 2.6s var(--fy-ease-expo) infinite}
.fy-pending.fy-pending-calm .fy-pending-act{order:3;margin-left:auto}

.fy-pending-head{position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px}
.fy-pending-title{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:13px;font-weight:600}
.fy-pending-counts{font-size:11.5px;font-weight:500;font-variant-numeric:tabular-nums;
  padding:2px 8px;border-radius:999px;background:var(--fy-surface-well);
  color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-act{display:flex;align-items:center;gap:8px;margin-left:auto}
.fy-pending-checked{font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap}
.fy-pending-empty,.fy-pending-ok{position:relative;padding:4px 0 2px;font-size:12.5px}
.fy-pending-ok{color:var(--fy-ok)}
.fy-pending-item{position:relative;padding:9px 11px 9px 12px;border-radius:10px;
  background:color-mix(in srgb,var(--fy-surface-well) 60%,transparent);
  border:1px solid color-mix(in srgb,var(--fy-border-subtle) 72%,transparent);
  border-left:3px solid var(--fy-border-strong)}
.fy-pending-item[data-sev="blocker"]{border-left-color:var(--fy-danger);
  background:linear-gradient(90deg,color-mix(in srgb,var(--fy-danger) 8%,var(--fy-surface-well)),color-mix(in srgb,var(--fy-surface-well) 55%,transparent) 55%)}
.fy-pending-item[data-sev="warn"]{border-left-color:var(--fy-warn);
  background:linear-gradient(90deg,color-mix(in srgb,var(--fy-warn) 8%,var(--fy-surface-well)),color-mix(in srgb,var(--fy-surface-well) 55%,transparent) 55%)}
.fy-pending-item[data-sev="info"]{border-left-color:var(--fy-accent-2)}
.fy-pending-item-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px}
.fy-pending-sev{flex:none;font-size:10.5px;font-weight:600;padding:1px 8px;border-radius:999px}
.fy-pending-sev.sev-blocker{background:color-mix(in srgb,var(--fy-danger) 16%,transparent);color:var(--fy-danger);
  border:1px solid color-mix(in srgb,var(--fy-danger) 28%,transparent)}
.fy-pending-sev.sev-warn{background:color-mix(in srgb,var(--fy-warn) 18%,transparent);color:var(--fy-warn);
  border:1px solid color-mix(in srgb,var(--fy-warn) 30%,transparent)}
.fy-pending-sev.sev-info{background:var(--fy-surface-elevated);color:var(--dsw-alias-label-secondary,#8b95a5);
  border:1px solid var(--fy-border-subtle)}
.fy-pending-item-title{font-size:12.5px;font-weight:600;min-width:0;overflow-wrap:anywhere}
.fy-pending-stale,.fy-pending-src{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap}
.fy-pending-stale{border:1px dashed var(--fy-border-strong);border-radius:5px;padding:0 5px}
.fy-pending-fix{margin-left:auto}
.fy-pending-manual{margin-left:auto;font-size:11.5px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-detail{margin-top:4px;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-pending-note{margin-top:4px;font-size:11.5px;line-height:1.5;overflow-wrap:anywhere}
.fy-pending-note.ok{color:var(--fy-ok)}
.fy-pending-note.pending{color:var(--fy-warn)}
.fy-pending-note.err{color:var(--fy-danger)}
.fy-pending-note.manual{color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-probe-err{margin-top:2px;font-size:11.5px;color:var(--fy-warn)}

/* ── 四步配置向导与光轨步进器 ── */
.fy-wizard{position:relative;display:flex;flex-direction:column;gap:10px;padding:12px 15px;
  border-radius:var(--fy-radius-lg);border:1px solid var(--fy-border-subtle);
  background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);transition:border-color .22s var(--fy-ease-snappy),box-shadow .24s var(--fy-ease-expo)}
.fy-wizard::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy)}
.fy-wizard:hover{border-color:var(--fy-border-strong)}
.fy-wizard[data-wizard="open"]{border-color:color-mix(in srgb,var(--fy-accent) 32%,var(--fy-border-subtle));box-shadow:var(--fy-shadow-hover)}
.fy-wizard-head{position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px}
.fy-wizard-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:13px;font-weight:600}
.fy-wizard-sub{font-size:11.5px;font-weight:500;color:var(--fy-accent)}
.fy-wizard-act{display:flex;align-items:center;gap:8px;margin-left:auto}
.fy-wizard-tip{position:relative;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-wizard-steps{position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:2px 0}
.fy-wizard-step{position:relative;display:inline-flex;align-items:center;font-size:11.5px;font-weight:500;
  padding:4px 11px;border-radius:999px;white-space:nowrap;
  border:1px solid var(--fy-border-subtle);background:var(--fy-surface-well);
  color:var(--dsw-alias-label-secondary,#8b95a5);
  transition:background .22s var(--fy-ease-expo),border-color .2s,color .2s,box-shadow .22s}
.fy-wizard-step.on{background:linear-gradient(135deg,var(--fy-accent),color-mix(in srgb,var(--fy-accent) 76%,var(--fy-accent-2)));
  border-color:transparent;color:#fff;font-weight:600;
  box-shadow:0 3px 12px -3px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.26)}
.fy-wizard-step.done{color:var(--fy-ok);background:color-mix(in srgb,var(--fy-ok) 11%,var(--fy-surface-well));
  border-color:color-mix(in srgb,var(--fy-ok) 44%,transparent)}
@media (min-width:560px){
  .fy-wizard-steps{gap:20px}
  .fy-wizard-step:not(:last-child)::after{content:"";position:absolute;left:calc(100% + 3px);top:50%;
    width:14px;height:2px;border-radius:2px;background:var(--fy-border-strong);transform:translateY(-50%);pointer-events:none}
  .fy-wizard-step.done:not(:last-child)::after{background:linear-gradient(90deg,var(--fy-ok),var(--fy-accent-2));
    box-shadow:0 0 6px var(--fy-ok-glow)}
}
.fy-wizard-doctor{position:relative;display:flex;flex-direction:column;gap:5px;padding:10px 12px;border-radius:11px;
  background:color-mix(in srgb,var(--fy-surface-well) 74%,transparent);border:1px solid var(--fy-border-subtle)}
.fy-wizard-doc-head{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px}
.fy-wizard-doc-title{font-size:12px;font-weight:600}
.fy-wizard-doc-counts{font-size:11px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-doc-checked{font-size:10.5px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap}
.fy-wizard-doc-head .fy-btn{margin-left:auto}
.fy-wizard-doc-empty{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-wizard-doc-ok{font-size:11.5px;font-weight:500;color:var(--fy-ok)}
.fy-wizard-doc-item{padding:6px 8px;border-radius:8px;border-left:2px solid var(--fy-border-strong);
  background:color-mix(in srgb,var(--fy-surface-elevated) 65%,transparent)}
.fy-wizard-doc-item[data-sev="blocker"]{border-left-color:var(--fy-danger)}
.fy-wizard-doc-item[data-sev="warn"]{border-left-color:var(--fy-warn)}
.fy-wizard-doc-item[data-sev="info"]{border-left-color:var(--fy-accent-2)}
.fy-wizard-doc-item-head{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px}
.fy-wizard-sev{flex:none;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px}
.fy-wizard-sev.sev-blocker{background:color-mix(in srgb,var(--fy-danger) 16%,transparent);color:var(--fy-danger)}
.fy-wizard-sev.sev-warn{background:color-mix(in srgb,var(--fy-warn) 20%,transparent);color:var(--fy-warn)}
.fy-wizard-sev.sev-info{background:var(--fy-surface-well);color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-doc-item-title{font-size:12px;font-weight:600;min-width:0;overflow-wrap:anywhere}
.fy-wizard-stale{font-size:10px;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap;border:1px dashed var(--fy-border-strong);border-radius:5px;padding:0 5px}
.fy-wizard-fix{margin-left:auto}
.fy-wizard-manual{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-doc-detail{margin-top:2px;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-wizard-note{margin-top:2px;font-size:11.5px;line-height:1.5;overflow-wrap:anywhere}
.fy-wizard-note.ok{color:var(--fy-ok)}
.fy-wizard-note.err{color:var(--fy-danger)}
.fy-wizard-note.pending{color:var(--fy-warn)}
.fy-wizard-note.manual{color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-body{position:relative;display:flex;flex-direction:column;gap:8px;min-width:0}
.fy-wizard-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:8px}
.fy-wizard-plat{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0;
  background:color-mix(in srgb,var(--fy-surface-well) 45%,transparent);border:1px solid var(--fy-border-subtle);
  border-radius:11px;padding:9px 11px;font:inherit;color:inherit;text-align:left;cursor:pointer;
  transition:border-color .18s var(--fy-ease-snappy),background .18s,transform .2s var(--fy-ease-spring),box-shadow .22s}
.fy-wizard-plat:hover{background:var(--fy-surface-well);border-color:var(--fy-border-strong);
  transform:translateY(-2px);box-shadow:0 6px 18px -10px var(--fy-accent-glow)}
.fy-wizard-plat:active{transform:translateY(0) scale(.98)}
.fy-wizard-plat:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px}
.fy-wizard-plat.on{border-color:var(--fy-accent);
  background:color-mix(in srgb,var(--fy-accent) 10%,var(--fy-surface-elevated));
  box-shadow:inset 0 0 0 1px var(--fy-accent),0 6px 20px -8px var(--fy-accent-glow)}
.fy-wizard-plat-name{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:12.5px;font-weight:600}
.fy-wizard-plat-state{font-size:10px;font-weight:500;padding:1px 6px;border-radius:999px;background:var(--fy-surface-well);color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-wizard-plat-state.on{color:var(--fy-ok);background:color-mix(in srgb,var(--fy-ok) 12%,transparent)}
.fy-wizard-plat-need{font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-wizard-plat-badge{font-size:10.5px;font-weight:600;padding:1px 6px;border-radius:999px;
  color:var(--fy-danger);background:color-mix(in srgb,var(--fy-danger) 14%,transparent)}
.fy-wizard-fields{display:flex;flex-direction:column;gap:7px;min-width:0}
.fy-wizard-field{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;min-width:0}
.fy-wizard-field-label{min-width:120px;font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-field .fy-input{flex:1 1 220px;width:auto;max-width:100%}
.fy-wizard-field-err{flex-basis:100%;font-size:11px;color:var(--fy-danger);overflow-wrap:anywhere}
.fy-wizard-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;min-width:0}
.fy-wizard-test-note{font-size:12px;line-height:1.5;padding:7px 10px;border-radius:9px;overflow-wrap:anywhere}
.fy-wizard-test-note.ok{background:color-mix(in srgb,var(--fy-ok) 12%,transparent);color:var(--fy-ok);border:1px solid color-mix(in srgb,var(--fy-ok) 25%,transparent)}
.fy-wizard-test-note.fail{background:color-mix(in srgb,var(--fy-danger) 12%,transparent);color:var(--fy-danger);border:1px solid color-mix(in srgb,var(--fy-danger) 25%,transparent)}
.fy-wizard-test-note.skip{background:color-mix(in srgb,var(--fy-warn) 14%,transparent);color:var(--fy-warn);border:1px solid color-mix(in srgb,var(--fy-warn) 28%,transparent)}
.fy-wizard-foot{position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;padding-top:9px;border-top:1px dashed var(--fy-border-subtle)}
.fy-wizard-gate{font-size:11.5px;color:var(--dsw-alias-label-secondary,#8b95a5);min-width:0;overflow-wrap:anywhere}
.fy-wizard-nav{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-left:auto}

/* ── 窄屏与容器自适应（360 / 420 / 640px 零横向溢出保障）── */
@container fy-panel (max-width:520px){
  .fy-card{padding:13px 14px}
  .fy-label{min-width:72px}
  .fy-field input.fy-input:not(.fy-w-sm):not(.fy-w-xs){flex:1 1 130px;width:auto;min-width:0;max-width:100%}
  .fy-seg-opt{padding:4px 10px}
}
@media (max-width:640px){
  .fy-panel .fy-label{min-width:72px}
  .fy-panel input.fy-input:not(.fy-w-sm):not(.fy-w-xs){flex:1 1 140px;width:auto;min-width:0;max-width:100%}
  .fy-sb-right{margin-left:0;width:100%}
  .fy-pending:not(.fy-pending-calm) .fy-pending-act{margin-left:0;width:100%}
  .fy-pending-fix,.fy-pending-manual{margin-left:0}
  .fy-wizard-act{margin-left:0;width:100%}
  .fy-wizard-nav{margin-left:0;width:100%}
  .fy-wizard-field-label{min-width:0}
  .fy-wizard-field .fy-input{flex-basis:100%}
  .fy-wb-nav{top:4px;padding:6px}
  .fy-wb-pill{padding:5px 10px;font-size:12px}
}
`;

		// ── 生命中枢（Living Stage）光学玻璃样式（T05：完整覆盖 T04 + T05，浅/深双主题与全屏沉浸）──
		const CSS_STAGE = `
/* ── 生命中枢画布与双主题生物荧光环境光 ── */
.fy-stage{
  position:relative;min-width:0;max-width:100%;box-sizing:border-box;
  container-type:inline-size;container-name:fy-stage;
  color:var(--dsw-alias-label-primary,inherit);font-size:13px;
  padding:14px 14px 20px;border-radius:20px;overflow-x:clip;
  border:1px solid var(--fy-border-subtle);
  background:
    radial-gradient(620px 360px at 14% 6%,rgba(8,145,178,.09),transparent 66%),
    radial-gradient(540px 340px at 88% 12%,rgba(59,108,246,.08),transparent 64%),
    radial-gradient(460px 280px at 52% 96%,rgba(22,163,116,.06),transparent 68%),
    var(--fy-surface-0);
  box-shadow:var(--fy-shadow-card);
}
.fy-stage *,.fy-stage *::before,.fy-stage *::after{box-sizing:border-box}
.fy-stage.is-demo,.fy-stage[data-demo="true"]{
  border-color:color-mix(in srgb,var(--fy-warn) 52%,var(--fy-border-subtle));
  box-shadow:0 0 0 1px color-mix(in srgb,var(--fy-warn) 22%,transparent),var(--fy-shadow-card);
}

@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .fy-stage{
  background:
    radial-gradient(640px 380px at 14% 6%,rgba(34,211,238,.13),transparent 65%),
    radial-gradient(560px 360px at 88% 10%,rgba(91,147,255,.12),transparent 64%),
    radial-gradient(500px 300px at 52% 96%,rgba(46,229,157,.07),transparent 68%),
    var(--fy-surface-0);
}}
html[data-theme=dark] .fy-stage,.dark .fy-stage{
  background:
    radial-gradient(640px 380px at 14% 6%,rgba(34,211,238,.13),transparent 65%),
    radial-gradient(560px 360px at 88% 10%,rgba(91,147,255,.12),transparent 64%),
    radial-gradient(500px 300px at 52% 96%,rgba(46,229,157,.07),transparent 68%),
    var(--fy-surface-0);
}

/* ── 窗口内全屏沉浸态（严禁在自身使用 transform / filter，避免劫持 fixed 包含块）── */
.fy-stage-fullscreen{
  position:fixed;inset:0;z-index:9999;overflow:auto;
  padding:20px 28px 96px;border-radius:0;border:0;box-shadow:none;
  background-color:var(--fy-surface-0);
}
.fy-stage-fullscreen .fy-stage-shell{max-width:1320px}
.fy-stage-fullscreen .fy-dock{
  position:fixed;left:20px;right:20px;bottom:16px;
  max-width:1240px;margin:0 auto;z-index:10000;
}

.fy-stage-shell{
  position:relative;z-index:1;width:100%;max-width:1240px;margin:0 auto;
  display:flex;flex-direction:column;gap:14px;min-width:0;
}
.fy-stage-notice{
  display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;
  padding:8px 13px;border-radius:12px;font-size:12px;line-height:1.5;
  border:1px solid color-mix(in srgb,var(--fy-accent) 32%,transparent);
  background:color-mix(in srgb,var(--fy-accent) 11%,var(--fy-surface-elevated));
  backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  animation:fy-enter .22s var(--fy-ease-expo);
}
.fy-stage-notice.is-demo,.fy-stage-notice.warn{
  border-color:color-mix(in srgb,var(--fy-warn) 44%,transparent);
  background:color-mix(in srgb,var(--fy-warn) 13%,var(--fy-surface-elevated));
}
.fy-stage-notice.err,.fy-stage-notice.is-err{
  border-color:color-mix(in srgb,var(--fy-danger) 42%,transparent);
  background:color-mix(in srgb,var(--fy-danger) 12%,var(--fy-surface-elevated));
}

/* ── 主舞台双列自适应结构（820px 以下优雅单列，全视口零溢出）── */
.fy-stage-main{
  display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start;min-width:0;
}
@media (min-width:820px){
  .fy-stage-main{grid-template-columns:minmax(0,1.12fr) minmax(0,0.88fr);gap:16px}
}
.fy-stage-hero-col,.fy-stage-side-col{
  display:flex;flex-direction:column;gap:14px;min-width:0;max-width:100%;
}

/* ── 顶部生命体征脉搏条（VitalHeader）── */
.fy-stage-vhead{
  position:relative;z-index:10;display:flex;align-items:center;justify-content:space-between;
  flex-wrap:wrap;gap:8px 12px;padding:10px 14px;border-radius:var(--fy-radius-lg);
  border:1px solid var(--fy-border-subtle);background:var(--fy-surface-glass);
  backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);min-width:0;
}
.fy-stage-brand{display:flex;align-items:center;gap:9px;min-width:0;flex:none}
.fy-stage-emblem{
  width:30px;height:30px;border-radius:10px;flex:none;
  display:inline-flex;align-items:center;justify-content:center;
  color:var(--emblem-accent,var(--fy-accent-2));
  background:radial-gradient(circle at 30% 25%,color-mix(in srgb,var(--emblem-accent,var(--fy-accent-2)) 22%,transparent),var(--fy-surface-well) 78%);
  border:1px solid color-mix(in srgb,var(--emblem-accent,var(--fy-accent-2)) 34%,var(--fy-border-subtle));
  box-shadow:0 0 16px -4px color-mix(in srgb,var(--emblem-accent,var(--fy-accent-2)) 42%,transparent);
  animation:fy-breathe 4.2s var(--fy-ease-expo) infinite;
}
.fy-stage-title{font-size:14px;font-weight:650;letter-spacing:-.015em;white-space:nowrap}

.fy-stage-vitals{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0;flex:1 1 auto}
.fy-stage-vact{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-left:auto;min-width:0}
.fy-stage-vact .fy-tip-pop{left:auto;right:0}

.fy-vital-pill{
  display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:999px;
  font-size:12px;line-height:1.35;font-variant-numeric:tabular-nums;white-space:nowrap;
  border:1px solid var(--fy-border-subtle);background:var(--fy-surface-well);
  color:var(--dsw-alias-label-primary,inherit);
  transition:border-color .18s var(--fy-ease-snappy),background .18s,color .18s,transform .18s var(--fy-ease-spring),box-shadow .22s;
}
.fy-vital-pill:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px}
.fy-vital-pill b{font-weight:650}
.fy-vital-pill .fy-dot-ok,.fy-vital-pill .fy-dot-warn,.fy-vital-pill .fy-dot-off,.fy-vital-pill .fy-dot-idle{margin-right:1px}
.fy-vital-tag{font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-vital-pill.is-mood{
  border-color:color-mix(in srgb,var(--vital-accent,var(--fy-accent-2)) 34%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--vital-accent,var(--fy-accent-2)) 10%,var(--fy-surface-well));
}
.fy-vital-wave{color:var(--vital-accent,var(--fy-accent-2));flex:none}
.fy-vital-arc{color:var(--fy-accent-2);flex:none}
.fy-vital-pill.is-degraded{
  border-color:color-mix(in srgb,var(--fy-warn) 38%,var(--fy-border-subtle));
  color:var(--fy-warn);
}

.fy-vital-btn{cursor:pointer;font:inherit;font-size:12px;font-weight:500}
.fy-vital-btn:hover{border-color:var(--fy-border-strong);background:var(--fy-surface-elevated);transform:translateY(-1px);box-shadow:0 4px 12px -6px var(--fy-accent-glow)}
.fy-vital-btn:active{transform:translateY(0) scale(.97)}
.fy-vital-cmd{font-family:ui-monospace,Consolas,"Courier New",monospace;font-size:11.5px;letter-spacing:.01em}
.fy-vital-fs.is-active{
  border-color:color-mix(in srgb,var(--fy-accent) 55%,transparent);
  background:color-mix(in srgb,var(--fy-accent) 14%,var(--fy-surface-elevated));
  color:var(--fy-accent);font-weight:600;
}
.fy-vital-pill.is-alert{
  border-color:color-mix(in srgb,var(--fy-warn) 46%,transparent);
  background:color-mix(in srgb,var(--fy-warn) 14%,var(--fy-surface-well));
  color:var(--fy-warn);font-weight:600;
}
.fy-vital-pill.is-alert.is-blocker{
  border-color:color-mix(in srgb,var(--fy-danger) 54%,transparent);
  background:color-mix(in srgb,var(--fy-danger) 15%,var(--fy-surface-well));
  color:var(--fy-danger);animation:fy-pulse-danger 2.3s var(--fy-ease-expo) infinite;
}
.fy-vital-pill.is-demo{
  border-color:var(--fy-warn);color:var(--fy-warn);font-weight:600;
  background:color-mix(in srgb,var(--fy-warn) 16%,var(--fy-surface-elevated));
  box-shadow:0 0 0 1px color-mix(in srgb,var(--fy-warn) 28%,transparent);
  animation:fy-pulse-warn 2.1s var(--fy-ease-expo) infinite;
}

/* ── 流体生命核（T04 BioCoreCanvas + SVG 回退核）── */
.fy-biocore,.fy-biocore-card,.fy-biocore-wrap{
  position:relative;min-width:0;max-width:100%;overflow:hidden;
  border-radius:var(--fy-radius-lg);border:1px solid var(--fy-border-subtle);
  background:
    radial-gradient(280px 240px at 50% 44%,color-mix(in srgb,var(--core-accent,var(--fy-accent-2)) 14%,transparent),transparent 72%),
    var(--fy-surface-glass);
  backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);padding:16px;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;
  transition:border-color .24s var(--fy-ease-snappy),box-shadow .26s var(--fy-ease-expo);
  animation:fy-enter .32s var(--fy-ease-expo) backwards;
}
.fy-biocore::before,.fy-biocore-card::before,.fy-biocore-wrap::before{
  content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(260px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy);
}
.fy-biocore:hover,.fy-biocore-card:hover,.fy-biocore-wrap:hover{
  border-color:var(--fy-border-strong);box-shadow:var(--fy-shadow-hover);
}
.fy-biocore.is-live,.fy-biocore-card.is-live,.fy-biocore[data-dry="false"]{
  border-color:color-mix(in srgb,var(--fy-danger) 42%,var(--fy-border-subtle));
}
.fy-biocore-stage,.fy-biocore-box,.fy-biocore-visual{
  position:relative;width:100%;max-width:300px;height:228px;
  display:flex;align-items:center;justify-content:center;min-width:0;
}
.fy-biocore-canvas{
  display:block;width:100%;height:100%;max-width:100%;cursor:pointer;touch-action:manipulation;
}
.fy-biocore-svg{
  display:block;width:210px;max-width:100%;height:auto;overflow:visible;cursor:pointer;
  filter:drop-shadow(0 0 22px var(--fy-cyan-glow));
  animation:fy-breathe 4.4s var(--fy-ease-expo) infinite;
}
.fy-biocore-hud,.fy-biocore-meta,.fy-biocore-foot,.fy-biocore-badges,.fy-biocore-stats{
  position:relative;z-index:1;display:flex;align-items:center;justify-content:center;
  flex-wrap:wrap;gap:6px 8px;width:100%;font-size:12px;font-variant-numeric:tabular-nums;
}
.fy-biocore-mood,.fy-biocore-pill,.fy-biocore-badge,.fy-biocore-state{
  display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;
  font-size:11.5px;border:1px solid var(--fy-border-subtle);background:var(--fy-surface-well);
}
.fy-biocore-val{font-weight:700;font-variant-numeric:tabular-nums}
.fy-biocore-label{color:var(--dsw-alias-label-secondary,#8b95a5)}

/* ── 五感轨道拓扑（T04 OrbitTopology）── */
.fy-orbit,.fy-orbit-card,.fy-orbit-wrap{
  position:relative;min-width:0;max-width:100%;overflow:hidden;
  border-radius:var(--fy-radius-lg);border:1px solid var(--fy-border-subtle);
  background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);padding:14px 16px;
  transition:border-color .22s var(--fy-ease-snappy),box-shadow .26s var(--fy-ease-expo);
  animation:fy-enter .34s var(--fy-ease-expo) backwards;
}
.fy-orbit::before,.fy-orbit-card::before,.fy-orbit-wrap::before{
  content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy);
}
.fy-orbit:hover,.fy-orbit-card:hover,.fy-orbit-wrap:hover{
  border-color:var(--fy-border-strong);box-shadow:var(--fy-shadow-hover);
}
.fy-orbit-head{
  position:relative;display:flex;align-items:center;justify-content:space-between;
  flex-wrap:wrap;gap:6px 10px;margin-bottom:10px;
}
.fy-orbit-title{font-size:13px;font-weight:600;letter-spacing:-.01em}
.fy-orbit-stage,.fy-orbit-canvas{position:relative;width:100%;min-width:0}
.fy-orbit-svg{display:block;width:100%;height:auto;max-width:100%;overflow:visible}
.fy-orbit-ring,.fy-orbit-track{
  fill:none;stroke:var(--fy-border-subtle);stroke-width:1;stroke-dasharray:3 5;opacity:.82;
}
.fy-orbit-arc{
  fill:none;stroke:var(--fy-accent-2);stroke-width:1.65;stroke-linecap:round;
  stroke-dasharray:5 5;animation:fy-flow-dash 1.8s linear infinite;
  transition:stroke .22s,stroke-width .22s,opacity .22s;
}
.fy-orbit-arc.is-ok,.fy-orbit-arc.ok,.fy-orbit-arc[data-state="ok"]{
  stroke:var(--fy-ok);filter:drop-shadow(0 0 4px var(--fy-ok-glow));
}
.fy-orbit-arc.is-warn,.fy-orbit-arc.warn,.fy-orbit-arc.is-dry,.fy-orbit-arc[data-state="warn"]{
  stroke:var(--fy-warn);animation-duration:2.5s;
}
.fy-orbit-arc.is-off,.fy-orbit-arc.off,.fy-orbit-arc[data-state="off"]{
  stroke:var(--fy-danger);opacity:.68;animation-duration:1.1s;
}
.fy-orbit-arc.is-idle,.fy-orbit-arc.idle,.fy-orbit-arc[data-state="idle"],.fy-orbit-arc[data-state="unknown"]{
  stroke:var(--fy-border-strong);opacity:.45;animation:none;
}
.fy-orbit-arc.on,.fy-orbit-arc.is-selected,.fy-orbit-arc.active{stroke-width:2.35;opacity:1}

.fy-orbit-nodes,.fy-orbit-dock,.fy-orbit-list,.fy-orbit-bar{
  position:relative;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;
  gap:8px;margin-top:8px;min-width:0;
}
@media (min-width:560px){
  .fy-orbit-nodes{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:7px;align-items:stretch}
  .fy-orbit-nodes > .fy-tip{display:flex;min-width:0}
  .fy-orbit-nodes .fy-orbit-node{width:100%;flex-direction:column;justify-content:center;text-align:center;
    gap:3px;padding:8px 5px;border-radius:12px}
  .fy-orbit-nodes .fy-orbit-node .fy-dot-ok,
  .fy-orbit-nodes .fy-orbit-node .fy-dot-warn,
  .fy-orbit-nodes .fy-orbit-node .fy-dot-off,
  .fy-orbit-nodes .fy-orbit-node .fy-dot-idle{margin-right:0}
}
.fy-orbit-node{
  display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;
  border:1px solid var(--fy-border-subtle);background:var(--fy-surface-elevated);
  color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12.5px;font-weight:500;
  cursor:pointer;white-space:nowrap;max-width:100%;min-width:0;
  box-shadow:0 1px 3px rgba(15,23,42,.05);
  transition:border-color .18s var(--fy-ease-snappy),background .18s,transform .2s var(--fy-ease-spring),box-shadow .22s var(--fy-ease-expo);
}
.fy-orbit-node:hover{
  border-color:var(--fy-border-strong);transform:translateY(-2px);
  box-shadow:0 8px 18px -10px var(--fy-accent-glow);
}
.fy-orbit-node:active{transform:translateY(0) scale(.97)}
.fy-orbit-node:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px}
.fy-orbit-node.on,.fy-orbit-node.active,.fy-orbit-node.is-selected,.fy-orbit-node[aria-pressed="true"]{
  border-color:var(--fy-accent);font-weight:600;
  background:color-mix(in srgb,var(--fy-accent) 13%,var(--fy-surface-elevated));
  box-shadow:0 0 0 2px var(--fy-accent-glow),0 10px 22px -12px var(--fy-accent-glow);
}
.fy-orbit-node.is-off,.fy-orbit-node[data-enabled="false"]{opacity:.72}
.fy-orbit-node-label,.fy-orbit-node-name{overflow:hidden;text-overflow:ellipsis}
.fy-orbit-node-meta{font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5)}

/* ── 记忆脉动微星云（T04 MemoryNebula）── */
.fy-nebula,.fy-nebula-card,.fy-nebula-wrap{
  position:relative;min-width:0;max-width:100%;overflow:hidden;
  border-radius:var(--fy-radius-lg);border:1px solid var(--fy-border-subtle);
  background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);padding:15px 17px;
  display:flex;flex-direction:column;gap:10px;
  transition:border-color .22s var(--fy-ease-snappy),box-shadow .26s var(--fy-ease-expo);
  animation:fy-enter .36s var(--fy-ease-expo) backwards;
}
.fy-nebula::before,.fy-nebula-card::before,.fy-nebula-wrap::before{
  content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy);
}
.fy-nebula:hover,.fy-nebula-card:hover,.fy-nebula-wrap:hover{
  border-color:var(--fy-border-strong);box-shadow:var(--fy-shadow-hover);
}
.fy-nebula-head{
  position:relative;display:flex;align-items:center;justify-content:space-between;
  flex-wrap:wrap;gap:6px 10px;
}
.fy-nebula-title{font-size:13.5px;font-weight:600;letter-spacing:-.01em}
.fy-nebula-stats,.fy-nebula-pills{
  display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-variant-numeric:tabular-nums;
}
.fy-nebula-stage,.fy-nebula-box,.fy-nebula-canvas{
  position:relative;width:100%;border-radius:var(--fy-radius-md);overflow:hidden;
  border:1px solid color-mix(in srgb,var(--fy-border-subtle) 75%,transparent);
  background:radial-gradient(ellipse at 50% 48%,color-mix(in srgb,var(--fy-accent-2) 11%,transparent),var(--fy-surface-well) 74%);
}
.fy-nebula-svg{display:block;width:100%;height:auto;max-width:100%}
.fy-nebula-edge,.fy-nebula-link,.fy-nebula-line{
  stroke:color-mix(in srgb,var(--fy-accent-2) 28%,var(--fy-border-subtle));
  stroke-width:1;transition:stroke .2s,stroke-width .2s,opacity .2s;
}
.fy-nebula-edge.on,.fy-nebula-edge.is-active,.fy-nebula-link.on,.fy-nebula-link.is-active{
  stroke:var(--fy-accent-2);stroke-width:1.65;
}
.fy-nebula-node,.fy-nebula-star{
  cursor:pointer;transition:transform .2s var(--fy-ease-spring),filter .2s,opacity .2s;
}
.fy-nebula-node:hover,.fy-nebula-node.on,.fy-nebula-node.is-selected{
  filter:drop-shadow(0 0 8px var(--fy-cyan-glow));
}
.fy-nebula-label{
  font-size:11px;fill:var(--dsw-alias-label-primary,currentColor);pointer-events:none;user-select:none;
}
.fy-nebula-empty{
  padding:26px 14px;text-align:center;font-size:12px;
  color:var(--dsw-alias-label-secondary,#8b95a5);
}
.fy-nebula-foot,.fy-nebula-detail,.fy-nebula-kws{
  display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:11.5px;
}
.fy-nebula-kw{
  padding:2px 8px;border-radius:999px;font-size:11px;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);
  color:var(--dsw-alias-label-secondary,#8b95a5);
}

/* ── 焦点通道检视舱（T05 ChannelInspector）── */
.fy-insp-card{
  position:relative;min-width:0;max-width:100%;
  border:1px solid var(--fy-border-subtle);border-radius:var(--fy-radius-lg);
  background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  padding:15px 17px;box-shadow:var(--fy-shadow-card);
  transition:border-color .22s var(--fy-ease-snappy),box-shadow .26s var(--fy-ease-expo);
  animation:fy-enter .3s var(--fy-ease-expo) backwards;
}
.fy-insp-card::before{
  content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy);
}
.fy-insp-card:hover{border-color:var(--fy-border-strong);box-shadow:var(--fy-shadow-hover)}

.fy-insp-head{
  position:relative;display:flex;align-items:center;justify-content:space-between;
  flex-wrap:wrap;gap:8px 10px;padding-bottom:11px;margin-bottom:12px;
  border-bottom:1px solid color-mix(in srgb,var(--fy-border-subtle) 75%,transparent);
}
.fy-insp-title{display:flex;align-items:center;flex-wrap:wrap;gap:7px;font-size:14px;font-weight:600;min-width:0}
.fy-insp-title .fy-dot-ok,.fy-insp-title .fy-dot-warn,.fy-insp-title .fy-dot-off,.fy-insp-title .fy-dot-idle{margin-right:0}
.fy-insp-name{letter-spacing:-.01em}
.fy-insp-off-tag{
  font-size:10.5px;font-weight:500;padding:1px 7px;border-radius:999px;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);
  color:var(--dsw-alias-label-tertiary,#98a2b3);
}
.fy-insp-act{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-left:auto}
.fy-insp-doc-btn{padding:4px 10px;font-size:12px}
.fy-insp-doc-btn.is-warn{border-color:color-mix(in srgb,var(--fy-warn) 45%,transparent);color:var(--fy-warn)}
.fy-insp-doc-btn.is-danger{border-color:color-mix(in srgb,var(--fy-danger) 50%,transparent);color:var(--fy-danger)}

.fy-insp-body{position:relative;display:flex;flex-direction:column;gap:11px;min-width:0}
.fy-insp-meta{display:flex;align-items:center;flex-wrap:wrap;gap:7px;min-width:0}
.fy-insp-chip{max-width:100%;overflow-wrap:anywhere}
.fy-insp-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}
.fy-insp-empty-mini{font-size:12px;color:var(--dsw-alias-label-tertiary,#98a2b3);padding:3px 2px}

.fy-insp-qr-box{
  display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:10px 12px;
  border-radius:var(--fy-radius-md);background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);
}
.fy-insp-qr{
  width:128px;height:128px;padding:6px;border-radius:10px;background:#fff;object-fit:contain;flex:none;
  box-shadow:0 6px 18px -8px rgba(15,23,42,.28);
}
.fy-insp-qr-meta{
  display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:12px;
  color:var(--dsw-alias-label-secondary,#8b95a5);min-width:0;
}

.fy-insp-esp-bar{display:flex;align-items:center;flex-wrap:wrap;gap:7px;min-width:0}
.fy-insp-esp-chk{margin-left:auto}
.fy-insp-chat{
  display:flex;flex-direction:column;gap:5px;max-height:186px;overflow-y:auto;
  padding:8px 10px;border-radius:var(--fy-radius-md);
  background:color-mix(in srgb,var(--fy-surface-well) 74%,transparent);
  border:1px solid color-mix(in srgb,var(--fy-border-subtle) 65%,transparent);
}
.fy-insp-chat .fy-bubble{margin:0;border:1px solid color-mix(in srgb,var(--fy-border-subtle) 55%,transparent)}
.fy-insp-avatar-bar{
  display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding-top:9px;
  border-top:1px dashed color-mix(in srgb,var(--fy-border-subtle) 82%,transparent);
}
.fy-insp-err{margin-top:2px}

/* ── 检视舱原地医生快修抽屉 ── */
.fy-insp-doctor{position:relative;display:flex;flex-direction:column;gap:8px;min-width:0}
.fy-insp-doc-ok{
  display:flex;align-items:center;gap:6px;padding:10px 12px;border-radius:var(--fy-radius-md);
  font-size:12.5px;font-weight:500;color:var(--fy-ok);
  background:color-mix(in srgb,var(--fy-ok) 10%,var(--fy-surface-well));
  border:1px solid color-mix(in srgb,var(--fy-ok) 30%,transparent);
}
.fy-insp-doc-list{display:flex;flex-direction:column;gap:8px;min-width:0}
.fy-insp-doc-item{
  display:flex;flex-direction:column;gap:4px;padding:9px 11px;border-radius:var(--fy-radius-md);
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);
  border-left:3px solid var(--fy-border-strong);min-width:0;
}
.fy-insp-doc-item.sev-blocker{border-left-color:var(--fy-danger)}
.fy-insp-doc-item.sev-warn{border-left-color:var(--fy-warn)}
.fy-insp-doc-item.sev-info{border-left-color:var(--fy-accent)}
.fy-insp-doc-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px;min-width:0}
.fy-insp-doc-sev{
  flex:none;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px;
}
.fy-insp-doc-sev.sev-blocker{background:color-mix(in srgb,var(--fy-danger) 16%,transparent);color:var(--fy-danger)}
.fy-insp-doc-sev.sev-warn{background:color-mix(in srgb,var(--fy-warn) 20%,transparent);color:var(--fy-warn)}
.fy-insp-doc-sev.sev-info{background:color-mix(in srgb,var(--fy-accent) 14%,transparent);color:var(--fy-accent)}
.fy-insp-doc-title{font-size:12.5px;font-weight:600;min-width:0;overflow-wrap:anywhere}
.fy-insp-fix-btn{margin-left:auto;padding:4px 10px;font-size:12px}
.fy-insp-doc-manual{
  margin-left:auto;display:inline-flex;align-items:center;gap:5px;
  font-size:11.5px;color:var(--dsw-alias-label-secondary,#8b95a5);
}
.fy-insp-doc-detail{
  font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere;
}

/* ── ESP32 分段发光延迟瀑布条（LatencyWaterfall）── */
.fy-wf-wrap{
  display:flex;flex-direction:column;gap:7px;padding:10px 12px;border-radius:var(--fy-radius-md);
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);min-width:0;
}
.fy-wf-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:12px}
.fy-wf-title{
  display:inline-flex;align-items:center;gap:5px;font-weight:600;
  color:var(--dsw-alias-label-secondary,#8b95a5);
}
.fy-wf-total{font-size:12px;font-weight:650;font-variant-numeric:tabular-nums}
.fy-wf-empty{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-wf-bar{
  display:flex;align-items:stretch;gap:2px;width:100%;height:11px;padding:2px;
  border-radius:999px;overflow:hidden;
  background:color-mix(in srgb,currentColor 8%,transparent);
}
.fy-wf-bar.is-empty{height:7px;opacity:.45}
.fy-wf-seg{
  height:100%;border-radius:999px;min-width:0;
  transition:width .42s var(--fy-ease-expo),filter .2s;
}
.fy-wf-seg.has-val{min-width:4px}
.fy-wf-seg.seg-vad{
  background:linear-gradient(90deg,#06b6d4,#22d3ee);
  box-shadow:0 0 10px rgba(34,211,238,.45);
}
.fy-wf-seg.seg-asr{
  background:linear-gradient(90deg,#3b82f6,#60a5fa);
  box-shadow:0 0 10px rgba(59,130,246,.45);
}
.fy-wf-seg.seg-llm{
  background:linear-gradient(90deg,#6366f1,#818cf8);
  box-shadow:0 0 10px rgba(99,102,241,.45);
}
.fy-wf-seg.seg-tts{
  background:linear-gradient(90deg,#10b981,#34d399);
  box-shadow:0 0 10px rgba(16,185,129,.45);
}
.fy-wf-legend{
  display:flex;align-items:center;flex-wrap:wrap;gap:5px 11px;
  font-size:11.5px;font-variant-numeric:tabular-nums;
  color:var(--dsw-alias-label-secondary,#8b95a5);
}
.fy-wf-item{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.fy-wf-item b{color:var(--dsw-alias-label-primary,inherit);font-weight:600}
.fy-wf-item.is-total{margin-left:auto}
.fy-wf-swatch{width:7px;height:7px;border-radius:50%;flex:none}
.fy-wf-swatch.seg-vad{background:#06b6d4}
.fy-wf-swatch.seg-asr{background:#3b82f6}
.fy-wf-swatch.seg-llm{background:#6366f1}
.fy-wf-swatch.seg-tts{background:#10b981}

/* ── 底部悬浮玻璃触控控制坞（CommandDock）── */
.fy-dock{
  position:sticky;bottom:10px;z-index:20;
  display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;
  padding:9px 13px;border-radius:18px;min-width:0;max-width:100%;
  border:1px solid var(--fy-border-strong);
  background:color-mix(in srgb,var(--fy-surface-elevated) 90%,transparent);
  backdrop-filter:blur(18px) saturate(155%);-webkit-backdrop-filter:blur(18px) saturate(155%);
  box-shadow:0 12px 32px -12px rgba(15,23,42,.20),0 0 0 1px color-mix(in srgb,var(--fy-accent) 9%,transparent),inset 0 1px 0 rgba(255,255,255,.55);
  transition:border-color .22s var(--fy-ease-snappy),box-shadow .26s var(--fy-ease-expo);
}
.fy-dock::before{
  content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(260px circle at var(--mx,50%) var(--my,50%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy);
}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .fy-dock{
  box-shadow:0 16px 42px -10px rgba(0,0,0,.62),0 0 0 1px rgba(34,211,238,.12),inset 0 1px 0 rgba(255,255,255,.10);
}}
html[data-theme=dark] .fy-dock,.dark .fy-dock{
  box-shadow:0 16px 42px -10px rgba(0,0,0,.62),0 0 0 1px rgba(34,211,238,.12),inset 0 1px 0 rgba(255,255,255,.10);
}

.fy-dock-left,.fy-dock-mid,.fy-dock-right{
  position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0;
}
.fy-dock-mid{flex:1 1 auto;justify-content:center}
.fy-dock-seg-wrap{display:inline-flex;align-items:center}
.fy-dock-pill{border-radius:999px;padding:5px 11px;font-size:12px;white-space:nowrap}
.fy-dock-pill.is-busy{border-color:var(--fy-accent);color:var(--fy-accent)}
.fy-dock-btn{border-radius:10px;padding:5px 12px;font-size:12.5px;white-space:nowrap}
.fy-dock-btn.scanning{
  position:relative;overflow:hidden;border-color:var(--fy-accent-2);color:var(--fy-accent-2);
  box-shadow:0 0 0 2px var(--fy-cyan-glow),0 0 16px -4px var(--fy-cyan-glow);
}
.fy-dock-btn.scanning::before{
  content:"";position:absolute;inset:-75%;pointer-events:none;
  background:conic-gradient(from 0deg,transparent 0deg 255deg,color-mix(in srgb,var(--fy-accent-2) 38%,transparent) 338deg,transparent 360deg);
  animation:fy-radar 1.15s linear infinite;
}
.fy-dock-kbd{
  font-family:ui-monospace,Consolas,"Courier New",monospace;font-size:11.5px;
  padding:5px 9px;border-radius:9px;white-space:nowrap;
}
.fy-dock-icon.is-spinning{animation:fy-radar .9s linear infinite}

/* ── 窄屏与移动视口响应式保护（360px / 420px / 768px 零横向溢出）── */
@media (max-width:640px){
  .fy-stage{padding:10px 9px 16px;border-radius:16px}
  .fy-stage-fullscreen{padding:12px 10px 108px}
  .fy-stage-fullscreen .fy-dock{left:10px;right:10px;bottom:10px}
  .fy-stage-vhead{padding:9px 11px;gap:8px}
  .fy-stage-vact{margin-left:0;width:100%}
  .fy-stage-vact .fy-tip-pop{left:0;right:auto;max-width:calc(100vw - 24px)}
  .fy-insp-card,.fy-orbit,.fy-orbit-card,.fy-nebula,.fy-nebula-card{padding:12px 13px}
  .fy-insp-esp-chk,.fy-insp-fix-btn,.fy-insp-doc-manual,.fy-wf-item.is-total{margin-left:0}
  .fy-dock{padding:8px 10px;border-radius:14px;gap:7px}
  .fy-dock-mid{justify-content:flex-start;width:100%}
  .fy-dock-right{margin-left:auto}
}

@media (prefers-reduced-motion:reduce){
  .fy-stage-emblem,.fy-biocore-svg,.fy-orbit-arc,.fy-vital-pill.is-demo,
  .fy-vital-pill.is-alert.is-blocker,.fy-dock-btn.scanning::before,.fy-dock-icon.is-spinning{
    animation:none !important;
  }
}
`;

		// ── 记忆页光学图谱样式（T06 全面升维；严格保留移动端 3 条压缩契约）──
		const CSS_MEMORY = `
.fy-mp{display:flex;flex-direction:column;gap:12px;min-width:0;max-width:100%;box-sizing:border-box}
.fy-mp *,.fy-mp *::before,.fy-mp *::after{box-sizing:border-box}

/* ── 顶部光学指标抬头 ── */
.fy-mp-head{position:relative;overflow:hidden;display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px;
  padding:12px 14px;border-radius:var(--fy-radius-lg,16px);border:1px solid var(--fy-border-subtle);
  background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);transition:border-color .22s var(--fy-ease-snappy),box-shadow .24s var(--fy-ease-expo)}
.fy-mp-head::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy)}
.fy-mp-head:hover{border-color:var(--fy-border-strong)}
.fy-mp-title{position:relative;display:inline-flex;align-items:center;gap:8px;font-size:15.5px;font-weight:700;letter-spacing:-.015em}
.fy-mp-title::before{content:"";width:8px;height:8px;border-radius:50%;flex:none;
  background:linear-gradient(135deg,var(--fy-accent),var(--fy-accent-2));box-shadow:0 0 10px var(--fy-accent-glow)}
.fy-mp-chips{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0}
.fy-mp-head .fy-btn{position:relative;margin-left:auto}
.fy-mp-head .fy-btn:hover:not(:disabled){transform:translateY(-1px) rotate(24deg)}
.fy-mp-head .fy-chip[data-mode]::before{content:"";width:6px;height:6px;border-radius:50%;flex:none;background:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-mp-head .fy-chip[data-mode="live"]{border-color:color-mix(in srgb,var(--fy-ok) 36%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--fy-ok) 10%,var(--fy-surface-well))}
.fy-mp-head .fy-chip[data-mode="live"]::before{background:var(--fy-ok);box-shadow:0 0 8px var(--fy-ok-glow);animation:fy-pulse-ring 2.8s var(--fy-ease-expo) infinite}
.fy-mp-head .fy-chip[data-mode="shadow"]{border-color:color-mix(in srgb,var(--fy-warn) 38%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--fy-warn) 10%,var(--fy-surface-well))}
.fy-mp-head .fy-chip[data-mode="shadow"]::before{background:var(--fy-warn);box-shadow:0 0 8px var(--fy-warn-glow)}
.fy-mp-head .fy-chip[data-alert="1"]{border-color:color-mix(in srgb,var(--fy-warn) 44%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--fy-warn) 10%,var(--fy-surface-well))}
.fy-ma-legacy-bar{padding:6px 10px;border-radius:10px;border:1px solid var(--fy-border-subtle);
  background:color-mix(in srgb,var(--fy-surface-well) 56%,transparent)}
.fy-ma-legacy-bar .fy-tag{margin-right:0}

/* ── 发光胶囊 Tab 栏 ── */
.fy-mp-tabs{display:flex;flex-wrap:wrap;gap:4px;padding:5px 6px 7px;border-radius:12px;min-width:0;max-width:100%;
  border:1px solid var(--fy-border-subtle);background:color-mix(in srgb,var(--fy-surface-well) 68%,transparent);
  scrollbar-width:none}
.fy-mp-tabs::-webkit-scrollbar{display:none}
.fy-mp-tab{position:relative;background:transparent;border:1px solid transparent;border-radius:999px;padding:5px 12px;
  font:inherit;font-size:12.5px;font-weight:500;color:var(--dsw-alias-label-secondary,#8b95a5);cursor:pointer;white-space:nowrap;
  transition:background .18s var(--fy-ease-snappy),color .18s,border-color .18s,box-shadow .22s var(--fy-ease-expo),transform .16s var(--fy-ease-spring)}
.fy-mp-tab:hover{background:color-mix(in srgb,var(--fy-surface-elevated) 72%,transparent);color:var(--dsw-alias-label-primary,inherit)}
.fy-mp-tab:active{transform:scale(.96)}
.fy-mp-tab:focus-visible{outline:2px solid var(--fy-accent);outline-offset:1px}
.fy-mp-tab.on{background:linear-gradient(135deg,color-mix(in srgb,var(--fy-accent) 16%,var(--fy-surface-elevated)),color-mix(in srgb,var(--fy-accent-2) 12%,var(--fy-surface-elevated)));
  border-color:color-mix(in srgb,var(--fy-accent) 44%,var(--fy-border-strong));color:var(--dsw-alias-label-primary,inherit);font-weight:600;
  box-shadow:0 2px 12px -4px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.22)}
.fy-mp-tab.on::after{content:"";position:absolute;left:16px;right:16px;bottom:-2px;height:2px;border-radius:999px;
  background:linear-gradient(90deg,var(--fy-accent),var(--fy-accent-2));box-shadow:0 0 8px var(--fy-accent-glow)}
.fy-mp-body{min-width:0;max-width:100%}

/* ── 时间线光学日卡与脊线 ── */
.fy-mp-day{position:relative;border:1px solid var(--fy-border-subtle);border-radius:14px;overflow:hidden;
  background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);transition:border-color .22s var(--fy-ease-snappy),box-shadow .24s var(--fy-ease-expo)}
.fy-mp-day::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);
  transition:opacity .28s var(--fy-ease-snappy)}
.fy-mp-day:hover{border-color:var(--fy-border-strong);box-shadow:var(--fy-shadow-hover)}
.fy-mp-day+.fy-mp-day{margin-top:10px}
.fy-mp-day-head{position:relative;display:flex;align-items:center;gap:9px;width:100%;padding:10px 12px;background:transparent;
  border:0;font:inherit;color:inherit;text-align:left;cursor:pointer;transition:background .16s var(--fy-ease-snappy)}
.fy-mp-day-head::before{content:"";width:6px;height:6px;flex:none;margin-right:1px;border-right:1.6px solid var(--fy-accent);
  border-bottom:1.6px solid var(--fy-accent);transform:rotate(-45deg);transition:transform .24s var(--fy-ease-spring)}
.fy-mp-day-head[aria-expanded="true"]::before{transform:rotate(45deg)}
.fy-mp-day-head:hover{background:color-mix(in srgb,var(--fy-accent) 6%,var(--fy-surface-well))}
.fy-mp-day-head:focus-visible{outline:2px solid var(--fy-accent);outline-offset:-2px}
.fy-mp-day-head b{font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.fy-mp-day-count{margin-left:auto;font-size:11px;font-weight:500;font-variant-numeric:tabular-nums;padding:1px 8px;border-radius:999px;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);color:var(--dsw-alias-label-secondary,#8b95a5);flex:none}
.fy-mp-day-body{position:relative;border-top:1px solid var(--fy-border-subtle);padding:6px 12px 10px}
.fy-mp-day-body .fy-mp-thread{position:relative;padding:6px 0 4px 15px}
.fy-mp-day-body .fy-mp-thread::before{content:"";position:absolute;left:4px;top:11px;bottom:8px;width:2px;border-radius:2px;
  background:linear-gradient(180deg,color-mix(in srgb,var(--fy-accent-2) 62%,transparent),color-mix(in srgb,var(--fy-accent) 16%,transparent))}
.fy-mp-thread{padding:6px 0 3px}
.fy-mp-thread+.fy-mp-thread{border-top:1px dashed var(--fy-border-subtle)}
.fy-mp-thread-title{position:relative;display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;
  color:var(--dsw-alias-label-secondary,#8b95a5);margin:2px 0 5px}
.fy-mp-day-body .fy-mp-thread-title::before{content:"";position:absolute;left:-14px;width:8px;height:8px;border-radius:50%;
  background:var(--fy-accent-2);box-shadow:0 0 8px var(--fy-cyan-glow)}
.fy-mp-item{display:flex;align-items:baseline;gap:8px;width:100%;min-width:0;padding:6px 8px;background:transparent;border:1px solid transparent;
  border-radius:9px;font:inherit;color:inherit;text-align:left;cursor:pointer;
  transition:background .16s var(--fy-ease-snappy),border-color .16s,transform .18s var(--fy-ease-expo)}
.fy-mp-item:hover{background:color-mix(in srgb,var(--fy-accent) 7%,var(--fy-surface-well));
  border-color:color-mix(in srgb,var(--fy-accent) 22%,var(--fy-border-subtle));transform:translateX(2px)}
.fy-mp-item:focus-visible{outline:2px solid var(--fy-accent);outline-offset:1px}
.fy-mp-time{font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#98a2b3);flex:none}
.fy-mp-who{font-weight:600;flex:none;color:var(--dsw-alias-label-primary,inherit)}
.fy-mp-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fy-mp-wrap{white-space:normal;overflow:visible;overflow-wrap:anywhere}
.fy-mp-meta{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-left:auto;flex:none;min-width:0;max-width:100%}
.fy-mp-row{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 10px;padding:8px 10px;border-bottom:1px dashed var(--fy-border-subtle);
  transition:background .16s var(--fy-ease-snappy),border-color .16s}
.fy-mp-row:last-child{border-bottom:0}
.fy-mp-rowbtn{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 10px;width:100%;min-width:0;background:transparent;border:0;
  border-bottom:1px dashed var(--fy-border-subtle);padding:9px 10px;font:inherit;color:inherit;text-align:left;cursor:pointer;
  transition:background .16s var(--fy-ease-snappy)}
.fy-mp-rowbtn:last-child{border-bottom:0}
.fy-mp-rowbtn:hover{background:color-mix(in srgb,var(--fy-accent) 7%,var(--fy-surface-well))}
.fy-mp-rowbtn:focus-visible{outline:2px solid var(--fy-accent);outline-offset:-2px}
.fy-mp-sub{font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5);min-width:0;overflow-wrap:anywhere}
.fy-mp-kw{display:flex;flex-wrap:wrap;gap:4px;min-width:0}
.fy-mp-kw .fy-tag{margin-right:0}

/* ── 空态与加载骨架 ── */
.fy-mp-empty{display:flex;align-items:center;justify-content:center;gap:8px;padding:26px 14px;border-radius:14px;
  border:1px dashed var(--fy-border-subtle);background:color-mix(in srgb,var(--fy-surface-well) 52%,transparent);
  font-size:12.5px;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-mp-empty::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--fy-accent-2);opacity:.55;box-shadow:0 0 8px var(--fy-cyan-glow)}
.fy-mp-skel{display:flex;flex-direction:column;gap:9px;padding:12px;border-radius:14px;border:1px solid var(--fy-border-subtle);background:var(--fy-surface-glass)}
.fy-mp-skel i{display:block;height:12px;border-radius:999px;
  background:linear-gradient(90deg,var(--fy-surface-well),color-mix(in srgb,var(--fy-accent) 14%,var(--fy-surface-elevated)),var(--fy-surface-well));
  background-size:220% 100%;animation:fy-mp-shimmer 1.3s linear infinite}
.fy-mp-skel i:nth-child(2){width:84%}
.fy-mp-skel i:nth-child(3){width:62%}
@keyframes fy-mp-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
.fy-mp-controls{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px}
.fy-mp-controls .fy-input{width:auto;max-width:100%}

/* ── 日故事光学胶片卡片流 ── */
.fy-mp-story{display:flex;flex-direction:column;gap:10px;min-width:0}
.fy-mp-story-banner{position:relative;overflow:hidden;padding:11px 14px;border-radius:14px;border:1px solid var(--fy-border-subtle);
  background:linear-gradient(135deg,color-mix(in srgb,var(--fy-accent) 9%,var(--fy-surface-glass)),color-mix(in srgb,var(--fy-accent-2) 6%,var(--fy-surface-glass)));
  box-shadow:var(--fy-shadow-card)}
.fy-mp-story-banner::after{content:"";position:absolute;left:0;right:0;top:0;height:2px;
  background:linear-gradient(90deg,var(--fy-accent),var(--fy-accent-2),transparent)}
.fy-mp-story-banner .fy-mp-legacy-title{margin:0;font-size:13.5px;color:var(--dsw-alias-label-primary,inherit)}
.fy-mp-story-strip{display:flex;flex-direction:column;gap:10px;min-width:0}
.fy-mp-story-card{position:relative;overflow:hidden;padding:11px 13px;border-radius:14px;border:1px solid var(--fy-border-subtle);
  border-left:3px solid var(--fy-accent);background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);transition:border-color .2s,box-shadow .24s var(--fy-ease-expo)}
.fy-mp-story-card::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);transition:opacity .28s}
.fy-mp-story-card:hover{border-color:var(--fy-border-strong);border-left-color:var(--fy-accent-2);box-shadow:var(--fy-shadow-hover)}
.fy-mp-story-card+.fy-mp-story-card{border-top:1px solid var(--fy-border-subtle)}
.fy-mp-story-card .fy-mp-thread-title{color:var(--dsw-alias-label-primary,inherit);font-size:13px;margin:0 0 6px}
.fy-mp-story-card .fy-mp-row{padding:6px 0}
.fy-mp-story-digest{padding:9px 13px;border-radius:12px;border:1px solid color-mix(in srgb,var(--fy-accent-2) 28%,var(--fy-border-subtle));
  border-left:3px solid var(--fy-accent-2);background:color-mix(in srgb,var(--fy-accent-2) 7%,var(--fy-surface-glass));
  color:var(--dsw-alias-label-primary,inherit);line-height:1.55}
.fy-mp-story-open{padding:8px 12px;border-radius:12px;border:1px dashed color-mix(in srgb,var(--fy-warn) 44%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--fy-warn) 6%,var(--fy-surface-glass))}
.fy-mp-story-open .fy-mp-row{padding:5px 0}

/* ── 通用光学列表容器 ── */
.fy-ma-list{border:1px solid var(--fy-border-subtle);border-radius:14px;overflow:hidden;
  background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);box-shadow:var(--fy-shadow-card)}
.fy-ma-journal-row{align-items:center}
.fy-ma-journal-row .fy-mp-time{padding:2px 7px;border-radius:6px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle)}

/* ── 话题径向星图（MemTopicAtlas）── */
.fy-ma-topics{display:flex;flex-direction:column;gap:10px;min-width:0}
.fy-ma-atlas-wrap{position:relative;overflow:hidden;border:1px solid var(--fy-border-subtle);border-radius:15px;
  background:radial-gradient(ellipse 72% 78% at 50% 42%,color-mix(in srgb,var(--fy-accent-2) 10%,var(--fy-surface-glass)),var(--fy-surface-glass) 76%);
  backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);box-shadow:var(--fy-shadow-card)}
.fy-ma-atlas-wrap::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);transition:opacity .28s}
.fy-ma-atlas{display:block;width:100%;height:auto;max-width:100%;overflow:hidden}
.fy-ma-orbit{fill:none;stroke:var(--fy-border-strong);stroke-width:.85;stroke-dasharray:3 5;opacity:.58}
.fy-ma-orbit-in{stroke-dasharray:2 4;opacity:.46}
.fy-ma-axis{stroke:var(--fy-border-subtle);stroke-width:.7;opacity:.45}
.fy-ma-hub{fill:var(--fy-accent-2);opacity:.72}
.fy-ma-ray{stroke:var(--fy-accent);stroke-width:.85;stroke-opacity:.16;transition:stroke-opacity .22s,stroke-width .22s}
.fy-ma-ray[data-lit="1"]{stroke:var(--fy-accent-2);stroke-opacity:.78;stroke-width:1.45}
.fy-ma-edge{stroke:var(--fy-accent);stroke-width:.9;stroke-opacity:.22;stroke-dasharray:2.5 3.5;transition:stroke-opacity .22s,stroke-width .22s}
.fy-ma-edge[data-shared="1"]{stroke:var(--fy-accent-2);stroke-opacity:.42;stroke-dasharray:none}
.fy-ma-edge[data-lit="1"]{stroke:var(--fy-accent-2);stroke-opacity:.92;stroke-width:1.6;stroke-dasharray:none}
.fy-ma-star{cursor:pointer;outline:none;transition:opacity .22s var(--fy-ease-snappy)}
.fy-ma-star[data-dim="1"]{opacity:.38}
.fy-ma-star-halo{fill:var(--fy-accent-2);fill-opacity:.13;transition:fill-opacity .22s,transform .24s var(--fy-ease-spring);transform-box:fill-box;transform-origin:center}
.fy-ma-star[data-tone="blue"] .fy-ma-star-halo{fill:var(--fy-accent)}
.fy-ma-star[data-tone="emerald"] .fy-ma-star-halo{fill:var(--fy-ok)}
.fy-ma-star[data-tone="indigo"] .fy-ma-star-halo{fill:#6366f1}
.fy-ma-star-ring{fill:none;stroke:var(--fy-accent-2);stroke-width:.95;stroke-opacity:.36;transition:stroke-opacity .22s,stroke-width .22s,transform .24s var(--fy-ease-spring);transform-box:fill-box;transform-origin:center}
.fy-ma-star-core{stroke:rgba(255,255,255,.55);stroke-width:.8;transition:transform .22s var(--fy-ease-spring);transform-box:fill-box;transform-origin:center}
.fy-ma-star-label{font-size:10.5px;font-weight:500;fill:var(--dsw-alias-label-primary,currentColor);opacity:.86;pointer-events:none;transition:opacity .18s}
.fy-ma-star:hover .fy-ma-star-halo,.fy-ma-star:focus-visible .fy-ma-star-halo,.fy-ma-star[data-lit="1"] .fy-ma-star-halo{fill-opacity:.32;transform:scale(1.25)}
.fy-ma-star:hover .fy-ma-star-ring,.fy-ma-star:focus-visible .fy-ma-star-ring,.fy-ma-star[data-lit="1"] .fy-ma-star-ring{stroke-opacity:.95;stroke-width:1.45;transform:scale(1.12)}
.fy-ma-star:hover .fy-ma-star-core,.fy-ma-star:focus-visible .fy-ma-star-core,.fy-ma-star[data-lit="1"] .fy-ma-star-core{transform:scale(1.1)}
.fy-ma-star:hover .fy-ma-star-label,.fy-ma-star:focus-visible .fy-ma-star-label,.fy-ma-star[data-lit="1"] .fy-ma-star-label{opacity:1;font-weight:600}
.fy-ma-atlas-bar{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:7px 12px;border-top:1px solid var(--fy-border-subtle);
  background:color-mix(in srgb,var(--fy-surface-well) 60%,transparent);min-height:32px}
.fy-ma-atlas-bar .fy-tag{margin-right:0}
.fy-ma-atlas-name{font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-primary,inherit)}
.fy-ma-kw-lit{border-color:color-mix(in srgb,var(--fy-accent-2) 48%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--fy-accent-2) 14%,var(--fy-surface-well));color:var(--dsw-alias-label-primary,inherit)}
.fy-ma-topic-row{cursor:pointer;border-left:2.5px solid transparent}
.fy-ma-topic-row:hover,.fy-ma-topic-row[data-active="1"]{background:color-mix(in srgb,var(--fy-accent-2) 9%,var(--fy-surface-well));
  border-left-color:var(--fy-accent-2)}
.fy-ma-topic-row[data-active="1"] .fy-mp-kw .fy-tag{border-color:color-mix(in srgb,var(--fy-accent-2) 48%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--fy-accent-2) 14%,var(--fy-surface-elevated));color:var(--dsw-alias-label-primary,inherit)}

/* ── 联想发光树 ── */
.fy-ma-links{padding:4px 6px}
.fy-ma-tree-node{position:relative}
.fy-ma-tree-row{padding:7px 8px}
.fy-mp-tree-children{position:relative;margin-left:16px;padding-left:14px;
  border-left:1.5px solid color-mix(in srgb,var(--fy-accent) 44%,var(--fy-accent-2))}
.fy-mp-tree-children>.fy-ma-tree>.fy-ma-tree-node::before{content:"";position:absolute;left:-14px;top:17px;width:12px;height:1.5px;
  background:linear-gradient(90deg,color-mix(in srgb,var(--fy-accent) 52%,var(--fy-accent-2)),transparent)}
.fy-mp-tree-children>.fy-ma-tree>.fy-ma-tree-node::after{content:"";position:absolute;left:-17px;top:14px;width:5px;height:5px;border-radius:50%;
  background:var(--fy-accent-2);box-shadow:0 0 6px var(--fy-cyan-glow)}

/* ── 艾宾浩斯复习发光强度条 ── */
.fy-ma-review{flex-direction:column;align-items:stretch;gap:7px;padding:10px 12px;border-left:2.5px solid transparent}
.fy-ma-review[data-due="1"]{border-left-color:var(--fy-warn)}
.fy-ma-review[data-tier="low"]{border-left-color:var(--fy-danger)}
.fy-ma-review[data-tier="high"]{border-left-color:var(--fy-ok)}
.fy-ma-review-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 10px;width:100%;min-width:0}
.fy-ma-strength{display:block;position:relative;width:100%;height:6px;border-radius:999px;overflow:hidden;
  background:color-mix(in srgb,var(--fy-surface-well) 92%,transparent);
  border:1px solid color-mix(in srgb,var(--fy-border-subtle) 75%,transparent);
  background-image:repeating-linear-gradient(90deg,transparent 0,transparent calc(25% - 1px),color-mix(in srgb,var(--fy-border-subtle) 55%,transparent) calc(25% - 1px),color-mix(in srgb,var(--fy-border-subtle) 55%,transparent) 25%)}
.fy-ma-strength-fill{display:block;height:100%;border-radius:999px;min-width:0;transition:width .38s var(--fy-ease-expo)}
.fy-ma-strength-fill[data-tier="high"]{background:linear-gradient(90deg,var(--fy-ok),var(--fy-accent-2));box-shadow:0 0 10px var(--fy-ok-glow)}
.fy-ma-strength-fill[data-tier="mid"]{background:linear-gradient(90deg,var(--fy-warn),var(--fy-accent));box-shadow:0 0 10px var(--fy-warn-glow)}
.fy-ma-strength-fill[data-tier="low"]{background:linear-gradient(90deg,var(--fy-danger),var(--fy-warn));box-shadow:0 0 10px var(--fy-danger-glow)}
.fy-ma-tag-due{border-color:color-mix(in srgb,var(--fy-danger) 42%,transparent);background:color-mix(in srgb,var(--fy-danger) 12%,var(--fy-surface-well));
  color:var(--fy-danger);gap:4px}
.fy-ma-tag-due::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--fy-danger);box-shadow:0 0 6px var(--fy-danger-glow)}
.fy-ma-tag-decay,.fy-ma-tag-warn{border-color:color-mix(in srgb,var(--fy-warn) 42%,transparent);
  background:color-mix(in srgb,var(--fy-warn) 12%,var(--fy-surface-well));color:var(--fy-warn)}

/* ── 梦境与闹钟语义色带 ── */
.fy-ma-dream-row{border-left:2.5px solid color-mix(in srgb,var(--fy-accent) 45%,transparent)}
.fy-ma-dream-row[data-kind="extract"]{border-left-color:var(--fy-accent-2)}
.fy-ma-dream-row[data-kind="reorganize"]{border-left-color:var(--fy-ok)}
.fy-ma-dream-row[data-kind="forget"]{border-left-color:var(--fy-warn)}
.fy-ma-dream-tag{border-color:color-mix(in srgb,var(--fy-accent) 34%,var(--fy-border-subtle));
  background:color-mix(in srgb,var(--fy-accent) 10%,var(--fy-surface-well));color:var(--dsw-alias-label-primary,inherit)}
.fy-ma-alarm-row{border-left:2.5px solid var(--fy-accent-2)}
.fy-ma-alarm-row[data-state="fired"],.fy-ma-alarm-row[data-state="done"],.fy-ma-alarm-row[data-state="acked"]{border-left-color:var(--fy-ok)}
.fy-ma-alarm-row[data-state="missed"],.fy-ma-alarm-row[data-state="expired"]{border-left-color:var(--fy-danger)}
.fy-ma-alarm-row[data-state="cancelled"],.fy-ma-alarm-row[data-state="canceled"],.fy-ma-alarm-row[data-state="dismissed"],.fy-ma-alarm-row[data-state="closed"]{border-left-color:var(--fy-border-strong)}

/* ── 荧光脊线溯源抽屉（MemDrawer）── */
@keyframes fy-ma-drawer-in{from{opacity:0;transform:translateX(14px) scale(.985)}to{opacity:1;transform:translateX(0) scale(1)}}
.fy-mp-drawer{position:fixed;z-index:40;top:72px;right:16px;bottom:16px;width:min(436px,calc(100vw - 32px));max-width:100%;overflow:auto;padding:15px 16px;
  border:1px solid var(--fy-border-strong);border-radius:16px;
  background:var(--fy-surface-elevated);backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-pop);animation:fy-ma-drawer-in .24s var(--fy-ease-expo)}
.fy-mp-drawer-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;padding-bottom:8px;
  border-bottom:1px solid var(--fy-border-subtle)}
.fy-mp-drawer-head .fy-card-title{display:inline-flex;align-items:center;gap:7px}
.fy-mp-drawer-head .fy-card-title::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--fy-accent-2);box-shadow:0 0 8px var(--fy-cyan-glow)}
.fy-mp-trace{position:relative;display:flex;flex-direction:column;gap:8px;padding-left:14px}
.fy-mp-trace::before{content:"";position:absolute;left:5px;top:12px;bottom:12px;width:2px;border-radius:2px;
  background:linear-gradient(180deg,var(--fy-accent-2),var(--fy-accent) 42%,#818cf8 72%,var(--fy-ok));
  box-shadow:0 0 8px var(--fy-accent-glow)}
.fy-mp-trace-row{position:relative;padding:8px 10px;border:1px solid var(--fy-border-subtle);border-radius:11px;
  background:color-mix(in srgb,var(--fy-surface-glass) 88%,transparent);min-width:0;
  transition:border-color .18s,background .18s}
.fy-mp-trace-row:hover{border-color:var(--fy-border-strong);background:var(--fy-surface-glass)}
.fy-mp-trace-row::before{content:"";position:absolute;left:-12px;top:14px;width:8px;height:8px;border-radius:50%;
  background:var(--fy-accent-2);box-shadow:0 0 8px var(--fy-cyan-glow);border:1.5px solid var(--fy-surface-elevated)}
.fy-mp-trace-row::after{content:"";position:absolute;left:-4px;top:17.5px;width:4px;height:1px;
  background:color-mix(in srgb,var(--fy-accent-2) 56%,transparent)}
.fy-mp-trace-ep{margin-left:14px}
.fy-mp-trace-ep::before{left:-26px;background:var(--fy-accent);box-shadow:0 0 8px var(--fy-accent-glow)}
.fy-mp-trace-ep::after{left:-18px;width:17px;background:color-mix(in srgb,var(--fy-accent) 52%,transparent)}
.fy-mp-trace-story{margin-left:28px}
.fy-mp-trace-story::before{left:-40px;background:#6366f1;box-shadow:0 0 8px rgba(99,102,241,.42)}
.fy-mp-trace-story::after{left:-32px;width:31px;background:rgba(99,102,241,.44)}
.fy-mp-trace-topic,.fy-mp-trace-fact,.fy-mp-trace-alarm{margin-left:42px}
.fy-mp-trace-topic::before,.fy-mp-trace-fact::before,.fy-mp-trace-alarm::before{left:-54px}
.fy-mp-trace-topic::after,.fy-mp-trace-fact::after,.fy-mp-trace-alarm::after{left:-46px;width:45px}
.fy-mp-trace-row[data-kind="topic"]::before{background:var(--fy-ok);box-shadow:0 0 8px var(--fy-ok-glow)}
.fy-mp-trace-row[data-kind="topic"]::after{background:color-mix(in srgb,var(--fy-ok) 48%,transparent)}
.fy-mp-trace-row[data-kind="fact"]::before{background:var(--fy-warn);box-shadow:0 0 8px var(--fy-warn-glow)}
.fy-mp-trace-row[data-kind="fact"]::after{background:color-mix(in srgb,var(--fy-warn) 48%,transparent)}
.fy-mp-trace-row[data-kind="alarm"]::before{background:var(--fy-danger);box-shadow:0 0 8px var(--fy-danger-glow)}
.fy-mp-trace-row[data-kind="alarm"]::after{background:color-mix(in srgb,var(--fy-danger) 48%,transparent)}
.fy-mp-trace-row[data-missing="1"]::before{background:var(--fy-surface-elevated);border-color:var(--fy-warn);box-shadow:none}
.fy-mp-trace-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.fy-mp-trace-head .fy-tag{margin-right:0}
.fy-mp-trace-bullet{font-size:12px;line-height:1.6;margin-top:4px;overflow-wrap:anywhere}
.fy-mp-id{background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);border-radius:6px;padding:1px 6px;font:inherit;font-size:11px;
  font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#8b95a5);cursor:pointer;overflow-wrap:anywhere;text-align:left;
  transition:color .16s,border-color .16s,background .16s,box-shadow .18s}
button.fy-mp-id:hover{color:var(--dsw-alias-label-primary,inherit);border-color:var(--fy-accent);
  background:color-mix(in srgb,var(--fy-accent) 12%,var(--fy-surface-well));box-shadow:0 0 8px -2px var(--fy-accent-glow)}
button.fy-mp-id:focus-visible{outline:2px solid var(--fy-accent);outline-offset:1px}
span.fy-mp-id{cursor:default}

/* ── 旧库区块 ── */
.fy-mp-legacy{margin-top:14px;padding:10px 12px;border-radius:14px;border:1px solid var(--fy-border-subtle);
  background:color-mix(in srgb,var(--fy-surface-glass) 82%,transparent)}
.fy-mp-legacy-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#8b95a5);margin-bottom:4px}

/* ── 深色主题局部光学深度微调 ── */
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .fy-ma-atlas-wrap{
  background:radial-gradient(ellipse 74% 80% at 50% 42%,rgba(34,211,238,.11),rgba(17,22,33,.72) 78%)}}
html[data-theme=dark] .fy-ma-atlas-wrap,.dark .fy-ma-atlas-wrap{
  background:radial-gradient(ellipse 74% 80% at 50% 42%,rgba(34,211,238,.11),rgba(17,22,33,.72) 78%)}

/* ── 窄屏适配（严格保留 client-memory.mjs 断言的 3 条压缩规则）── */
@media (max-width:640px){
  .fy-mp-tabs{flex-wrap:nowrap;overflow-x:auto;padding-bottom:4px}
  .fy-mp-tab{flex:0 0 auto}
  .fy-mp-head{align-items:flex-start;padding:10px 11px}
  .fy-mp-head .fy-btn{margin-left:0}
  .fy-mp-item{flex-wrap:wrap}
  .fy-mp-text{white-space:normal;overflow:visible;overflow-wrap:anywhere}
  .fy-mp-meta{margin-left:0}
  .fy-mp-drawer{position:static;width:auto;max-height:none;margin-top:12px;box-shadow:none}
  .fy-mp-trace-story{margin-left:14px}
  .fy-mp-trace-story::before{left:-26px}
  .fy-mp-trace-story::after{left:-18px;width:17px}
  .fy-mp-trace-topic,.fy-mp-trace-fact,.fy-mp-trace-alarm{margin-left:28px}
  .fy-mp-trace-topic::before,.fy-mp-trace-fact::before,.fy-mp-trace-alarm::before{left:-40px}
  .fy-mp-trace-topic::after,.fy-mp-trace-fact::after,.fy-mp-trace-alarm::after{left:-32px;width:31px}
  .fy-mp-tree-children{margin-left:10px;padding-left:10px}
  .fy-mp-tree-children>.fy-ma-tree>.fy-ma-tree-node::before{left:-10px;width:8px}
  .fy-mp-tree-children>.fy-ma-tree>.fy-ma-tree-node::after{left:-13px}
}
`;

		// ── 样式聚合（useStyles 唯一归属保留在 20-primitives.js）──
		const CSS = [CSS_TOKENS, CSS_COMMAND, CSS_SETTINGS, CSS_MEMORY, CSS_STAGE].join("\n");

		// ===== Motion Primitives (T01) =====
		// 纯数学动效与物理工具：指针光学追踪、减弱动态守卫、情绪色板映射。
		// 零第三方依赖，零浏览器全局假定（在最小测试桩与无头 SSR 下均安全运行）。

		function clampNum(v, min, max) {
			const n = Number(v);
			if (!Number.isFinite(n)) return min;
			return n < min ? min : n > max ? max : n;
		}

		function lerpNum(a, b, t) {
			const k = clampNum(t, 0, 1);
			return a + (b - a) * k;
		}

		function prefersReducedMotion() {
			try {
				if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
				const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
				return !!(mq && mq.matches);
			} catch {
				return false;
			}
		}

		// 指针光学高光：直接写入当前卡片 CSS 变量（--mx / --my / --spot-o），不触发 React 重渲染。
		function spotlightProps() {
			return {
				onPointerMove: (e) => {
					try {
						const el = e && e.currentTarget;
						if (!el || typeof el.getBoundingClientRect !== "function" || !el.style || typeof el.style.setProperty !== "function") return;
						const r = el.getBoundingClientRect();
						const x = Math.round((Number(e.clientX) || 0) - r.left);
						const y = Math.round((Number(e.clientY) || 0) - r.top);
						el.style.setProperty("--mx", x + "px");
						el.style.setProperty("--my", y + "px");
						el.style.setProperty("--spot-o", "1");
					} catch {}
				},
				onPointerLeave: (e) => {
					try {
						const el = e && e.currentTarget;
						if (el && el.style && typeof el.style.setProperty === "function") {
							el.style.setProperty("--spot-o", "0");
						}
					} catch {}
				},
			};
		}

		// 真实情绪值 (0-100) 与饥饿度 (0-100) → 深海生物荧光色相、辉光与呼吸周期。
		function moodPalette(value, hunger) {
			const v = clampNum(value == null ? 62 : value, 0, 100);
			const hg = clampNum(hunger == null ? 0 : hunger, 0, 100);
			// 低情绪深海靛紫(242°) → 平静深海蓝(212°) → 舒展荧光青(186°) → 雀跃碧蓝(168°)
			const hue = Math.round(lerpNum(242, 168, v / 100));
			const accent = "hsl(" + hue + " 86% 58%)";
			const glow = "hsla(" + hue + " 92% 58% / 0.36)";
			// 饥饿度越高呼吸越急促（2.1s），饱腹平静时舒缓呼吸（5.8s）
			const pulseSec = Math.round(lerpNum(5.8, 2.1, hg / 100) * 10) / 10;
			const label = v >= 80 ? "雀跃" : v >= 55 ? "舒展" : v >= 35 ? "平静" : "低落";
			return { hue: hue, accent: accent, glow: glow, pulseSec: pulseSec, label: label };
		}

		__test.clampNum = clampNum;
		__test.lerpNum = lerpNum;
		__test.prefersReducedMotion = prefersReducedMotion;
		__test.spotlightProps = spotlightProps;
		__test.moodPalette = moodPalette;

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

		// ===== Segmented =====
		// options: [{value,label,danger?}]；danger 选项选中时红底
		function Segmented(props) {
			return h("div", { className: "fy-seg", role: "radiogroup" },
				(props.options || []).map((o) => h("button", {
					key: String(o.value),
					type: "button",
					role: "radio",
					"aria-checked": props.value === o.value ? "true" : "false",
					className: "fy-seg-opt" + (props.value === o.value ? " on" : "") + (o.danger ? " danger" : ""),
					onClick: () => props.onChange(o.value),
				}, o.label)));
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
		// 卡头 = 名称 + StatusDot ｜ 右侧：启用开关槽(toggle) + 主动作槽(action)；root 带 id 供状态条锚点滚动；无 hint/footer 槽
		// stateTitle（可选）= 状态点的具体原因（如「未运行」）：只进可聚焦气泡，不额外显示文字
		function ChannelCard(props) {
			const attrs = Object.assign({
				className: "fy-card fy-channel",
				id: props.id,
				"data-wb-group": props.wbGroup || "channels",
				"data-bento": props.bento || "half",
			}, spotlightProps());
			return h("section", attrs,
				h("div", { className: "fy-card-head" },
					h("div", { className: "fy-card-title" }, props.title,
						props.state ? h(StatusDot, { state: props.state, tip: props.stateTitle, tipId: props.id ? props.id + "-state-tip" : undefined }) : null),
					props.toggle
						? h("div", { className: "fy-card-act" }, props.toggle, props.action || null)
						: (props.action || null)),
				props.children);
		}

		// ===== DangerZone =====
		// 折叠头显示 summary（调用方传字符串，如"已开 2 项"）；内容始终挂在树里，仅 display 切换
		function DangerZone(props) {
			const [open, setOpen] = useState(!!props.defaultOpen);
			const bodyId = useRef("");
			if (!bodyId.current) bodyId.current = "fy-zone-" + (++__uidSeq);
			return h("div", { className: "fy-zone" },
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

		// ── 连接中心（契约：docs/2026-11-12-connection-center-contract.md）─────────
		const CONN_API = {
			list: "/connections",
			check: "/connections/check",
			qrcode: "/qq/qrcode",
			douyinLogin: "/douyin/login",
			cookie: "/cookie",
		};
		const CONN_LABELS = { bilibili: "B站", douyin: "抖音", qq: "QQ", wechat: "微信", esp32: "ESP32" };

		// 纯函数：契约 GET /connections → 每平台一行摘要。loggedIn:null = 未探测（unknown），不是未登录。
		// platforms（可选）= 面板上的平台开关；ESP32 的开关态以它为准（连接接口里的 esp32.enabled 只作旧配置兜底）。
		function deriveConnections(raw, platforms) {
			const r = raw && typeof raw === "object" ? raw : {};
			const row = (id, state, summary) => ({ id: id, label: CONN_LABELS[id], state: state, summary: summary });
			const out = [];

			const b = r.bilibili || {};
			if (b.loggedIn === true) out.push(row("bilibili", "ok", "已登录" + (b.name ? "：" + b.name : "") + (b.mid ? "（" + b.mid + "）" : "")));
			else if (b.loggedIn === false) out.push(row("bilibili", "warn", "未登录或 cookie 失效" + (b.error ? "：" + b.error : "")));
			else out.push(row("bilibili", "unknown", "未检测" + (b.configured === false ? "（还没填 cookie）" : "")));

			const d = r.douyin || {};
			const dl = d.login || {};
			if (dl.state === "waiting") out.push(row("douyin", "warn", "等待扫码登录"));
			else if (d.loggedIn === true) out.push(row("douyin", "ok", "已登录" + (d.nickname ? "：" + d.nickname : "")));
			else if (d.loggedIn === false) {
				const why = d.error || (dl.state === "error" ? dl.error : "");
				out.push(row("douyin", d.configured && why ? "warn" : "off", "未登录" + (why ? "：" + why : "")));
			} else out.push(row("douyin", "unknown", "未检测"));

			// 整段缺失（/connections 还没返回或读失败）= 未探测，灰点，不是「网关未启动 / 未运行」
			const q = r.qq || {};
			if (!r.qq) out.push(row("qq", "unknown", "未检测"));
			else if (!(q.gateway && q.gateway.ok)) out.push(row("qq", "off", "网关未启动"));
			else if (q.loggedIn === true) out.push(row("qq", "ok", "已登录：" + (q.nickname || "") + (q.uin ? "（" + q.uin + "）" : "")));
			else if (q.loggedIn === false) out.push(row("qq", "warn", "网关在线但未登录" + (q.error ? "：" + q.error : "")));
			else out.push(row("qq", "unknown", "未检测"));

			const w = r.wechat || {};
			out.push(!r.wechat ? row("wechat", "unknown", "未检测") : w.alive ? row("wechat", "ok", "运行中") : row("wechat", "off", "未运行"));

			// ESP32：开关态读 platforms.esp32（面板自己的开关），「没在跑」只进状态点的 title
			const e = r.esp32 || {};
			const espOn = platforms && typeof platforms.esp32 === "boolean" ? platforms.esp32 : e.enabled !== false;
			if (espOn === false) out.push(row("esp32", "off", "网关已停"));
			else if (e.running === true) out.push(row("esp32", "ok", "通道运行中" + (Array.isArray(e.devices) ? "，在线设备 " + e.devices.length : "")));
			else if (e.running === false || e.enabled !== undefined) out.push(row("esp32", "warn", "未运行"));
			else out.push(row("esp32", "unknown", "未检测"));
			return out;
		}

		// 抖音扫码登录状态机：start 后每 2s GET，ok/timeout/error 即停；stop()（卸载）即停。
		// 依赖全部注入，纯逻辑可独立测试。
		function createLoginFlow(opts) {
			const call = opts.call, onState = opts.onState;
			const schedule = opts.schedule || setTimeout, clear = opts.clear || clearTimeout;
			const intervalMs = opts.intervalMs || 2000;
			let timer = null, dead = false, gen = 0;
			const halt = () => { gen++; if (timer != null) { clear(timer); timer = null; } };
			const errState = (e) => ({ state: "error", error: (e && e.message) || String(e) });
			const arm = (g) => {
				timer = schedule(async () => {
					timer = null;
					if (dead || g !== gen) return;
					let r;
					try { r = await call(CONN_API.douyinLogin); } catch (e) { r = errState(e); }
					if (dead || g !== gen) return;
					onState(r);
					if (r.state === "waiting") arm(g);
				}, intervalMs);
			};
			return {
				watch() { if (dead) return; halt(); arm(gen); },
				async start() {
					if (dead) return;
					halt();
					const g = gen;
					let r;
					try { r = await call(CONN_API.douyinLogin, { method: "POST", body: JSON.stringify({ action: "start" }) }); } catch (e) { r = errState(e); }
					if (dead || g !== gen) return;
					onState(r);
					if (r.state === "waiting") arm(g);
				},
				async cancel() {
					halt();
					let r;
					try { r = await call(CONN_API.douyinLogin, { method: "POST", body: JSON.stringify({ action: "cancel" }) }); } catch (e) { r = errState(e); }
					if (!dead) onState(r);
				},
				stop() { dead = true; halt(); },
			};
		}

		// 连接状态 + 抖音扫码登录流程 + B站 cookie 表单：状态由 FeiyuSection 持有（原 ConnectionCenter 的 state/回调整体上提，逻辑未改），
		// 以 cx 传给通道卡头/卡体（ConnTop / ChannelAction）与状态条。
		function useConnections() {
			const [raw, setRaw] = useState(null);
			const [unavailable, setUnavailable] = useState(false);
			const [err, setErr] = useState("");
			const [busy, setBusy] = useState("");
			const [qr, setQr] = useState(null);
			const [login, setLogin] = useState(null);
			const [ck, setCk] = useState({ sessdata: "", bili_jct: "", buvid3: "" });
			const [ckOpen, setCkOpen] = useState(false);
			const [msg, setMsg] = useState(null);
			const flowRef = useRef(null);
			const alive = useRef(true);

			const fail = (e) => {
				const m = (e && e.message) || String(e);
				if ((e && (e.status === 404 || e.status === 405)) || /404|405|not found|no route/i.test(m)) setUnavailable(true);
				else setErr(m);
			};
			const loadQr = useCallback(async () => {
				try {
					const q = await api(CONN_API.qrcode);
					if (alive.current) setQr(q);
				} catch (e) { /* 二维码只是附属信息 */ }
			}, []);
			const load = useCallback(async () => {
				try {
					const j = await apiRetry(CONN_API.list);
					if (!alive.current) return;
					setRaw(j); setUnavailable(false); setErr("");
					const dl = j.douyin && j.douyin.login;
					if (dl) {
						setLogin(dl);
						if (dl.state === "waiting" && flowRef.current) flowRef.current.watch();
					}
					if (j.qq && j.qq.qr && j.qq.qr.exists) loadQr();
				} catch (e) { if (alive.current) fail(e); }
			}, []);

			if (!flowRef.current) {
				flowRef.current = createLoginFlow({
					call: api,
					onState: (r) => { if (alive.current) { setLogin(r); if (r && r.state === "ok") load(); } },
				});
			}
			useEffect(() => {
				alive.current = true;
				load();
				return () => { alive.current = false; flowRef.current.stop(); };
			}, []);

			const check = async (target) => {
				setBusy("check:" + target); setMsg(null);
				try {
					const j = await api(CONN_API.check, { method: "POST", body: JSON.stringify({ target: target }) });
					if (!alive.current) return;
					setRaw((prev) => Object.assign({}, prev || {}, { [target]: j.result || (prev || {})[target] }));
					if (target === "qq") loadQr();
				} catch (e) { if (alive.current) setMsg({ err: true, text: CONN_LABELS[target] + " 检测失败：" + ((e && e.message) || e) }); }
				finally { if (alive.current) setBusy(""); }
			};
			const saveCookie = async () => {
				setBusy("cookie"); setMsg(null);
				try {
					await api(CONN_API.cookie, { method: "POST", body: JSON.stringify({ sessdata: ck.sessdata.trim(), bili_jct: ck.bili_jct.trim(), buvid3: ck.buvid3.trim() }) });
					if (!alive.current) return;
					setCk({ sessdata: "", bili_jct: "", buvid3: "" });
					setCkOpen(false);
					setMsg({ text: "B站 cookie 已保存" });
					await load();
				} catch (e) { if (alive.current) setMsg({ err: true, text: "保存失败：" + ((e && e.message) || e) }); }
				finally { if (alive.current) setBusy(""); }
			};

			return {
				raw: raw, unavailable: unavailable, err: err, busy: busy, qr: qr, login: login, ck: ck, setCk: setCk,
				ckOpen: ckOpen, setCkOpen: setCkOpen, msg: msg, flow: flowRef.current,
				load: load, loadQr: loadQr, check: check, saveCookie: saveCookie,
			};
		}

		// 单个通道的连接摘要行（deriveConnections 的一行）
		const connRow = (cx, id) => deriveConnections((cx && cx.raw) || {}).find((x) => x.id === id);

		// 通道卡卡头右侧主动作：B站 = Cookie 登录；抖音 = 扫码登录/取消；QQ = 网关安装/拉起 + 重启；微信 = 重启
		function ChannelAction(props) {
			const { id, cx, busy, status, startNapcat, restartService } = props;
			if (id === "bilibili") {
				return h("button", { className: "fy-btn", onClick: () => cx.setCkOpen(!cx.ckOpen) }, cx.ckOpen ? "收起 Cookie" : "Cookie 登录");
			}
			if (id === "douyin") {
				const waiting = ((cx.login && cx.login.state) || "idle") === "waiting";
				return waiting
					? h("button", { className: "fy-btn", onClick: () => cx.flow.cancel() }, "取消")
					: h("button", { className: "fy-btn primary", onClick: () => cx.flow.start() }, "扫码登录");
			}
			if (id === "qq") {
				const napcatOk = !!(status && status.qqChannel && status.qqChannel.napcat && status.qqChannel.napcat.ok);   // 通道是否真的通：进程活着不等于能收发
				const napcatQr = (status && status.napcatQr) || null;   // 网关在等扫码登录
				return h(react.Fragment, null,
					!napcatOk ? h(Tip, { id: "fy-tip-qq-gateway", trigger: false, text: "QQ 网关（NapCat）不通：需 UAC 授权一次（点「是」），网关随 DSH 启停" },
						h("button", {
							className: "fy-btn primary",
							"aria-describedby": "fy-tip-qq-gateway",
							disabled: busy === "svc:napcat",
							onClick: startNapcat,
						}, busy === "svc:napcat" ? "授权中…" : (napcatQr ? "重新拉网关" : "安装并启动 QQ 网关"))) : null,
					h("button", { className: "fy-btn", disabled: busy === "svc:qq", onClick: () => restartService("qq", "restart") },
						busy === "svc:qq" ? "重启中…" : "重启 QQ"));
			}
			if (id === "wechat") {
				return h("button", { className: "fy-btn", disabled: busy === "svc:wechat", onClick: () => restartService("wechat", "restart") },
					busy === "svc:wechat" ? "重启中…" : "重启微信");
			}
			return null;
		}

		// 通道卡体顶部：状态摘要行（+ 重新检测）与各通道的登录相关内容（cookie 表单 / 扫码等待 / QQ 二维码）
		function ConnTop(props) {
			const { id, cx } = props;
			const row = connRow(cx, id);
			const recheck = id !== "wechat"
				? h("button", { className: "fy-btn", disabled: !!cx.busy, onClick: () => cx.check(id) }, cx.busy === "check:" + id ? "检测中…" : "重新检测")
				: null;

			if (id === "qq") {
				const qq = (cx.raw && cx.raw.qq) || {};
				const qr = cx.qr;
				return h(react.Fragment, null,
					h(Field, { label: "状态" },
						h("span", { className: "fy-conn-sum" }, row.summary),
						recheck,
						h("button", { className: "fy-btn", onClick: cx.loadQr }, "刷新二维码")),
					qq.qr && qq.qr.exists && qr && qr.dataUrl
						? h(Field, { label: "扫码登录" },
							h("img", { className: "fy-conn-qr", src: qr.dataUrl, alt: "QQ 登录二维码" }),
							h("span", { className: "fy-conn-cap" }, qr.expired ? "二维码已过期，点「刷新二维码」" : "用手机 QQ 扫码登录（二维码 " + (qr.ageSec != null ? qr.ageSec : "?") + " 秒前生成）"))
						: null);
			}

			const status = h(Field, { label: "状态" }, h("span", { className: "fy-conn-sum" }, row.summary), recheck);
			if (id === "bilibili") {
				const ck = cx.ck;
				const setField = (k) => (ev) => { const v = ev.target.value; cx.setCk((c) => Object.assign({}, c, { [k]: v })); };
				const pwd = (k, ph) => h("input", { className: "fy-input fy-w-md", type: "password", autoComplete: "off", placeholder: ph, value: ck[k], onChange: setField(k) });
				return h(react.Fragment, null, status,
					h("div", { className: "fy-row fy-conn-ck", style: { display: cx.ckOpen ? "flex" : "none" } },
						pwd("sessdata", "SESSDATA"), pwd("bili_jct", "bili_jct"), pwd("buvid3", "buvid3"),
						h("button", { className: "fy-btn primary", disabled: cx.busy === "cookie" || !(ck.sessdata.trim() && ck.bili_jct.trim()), onClick: cx.saveCookie },
							cx.busy === "cookie" ? "保存中…" : "保存 cookie")));
			}
			if (id === "douyin") {
				const login = cx.login;
				const ls = (login && login.state) || "idle";
				return h(react.Fragment, null, status,
					ls === "waiting" ? h("div", { className: "fy-notice", role: "status" }, "请在弹出的 Chrome 里扫码，剩余 " + (login.remainingSec != null ? login.remainingSec : "?") + " 秒") : null,
					ls === "timeout" ? h("div", { className: "fy-notice err", role: "alert" }, "扫码超时，请重新点「扫码登录」") : null,
					ls === "error" ? h("div", { className: "fy-notice err", role: "alert" }, "登录失败：" + ((login && login.error) || "未知错误")) : null);
			}
			return status;
		}

		// 测试注册表（见 00-shell.js）：连接中心的纯函数。
		__test.CONN_API = CONN_API;
		__test.deriveConnections = deriveConnections;
		__test.createLoginFlow = createLoginFlow;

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

		// ===== StatusBar =====
		// 单行状态条（置顶）：5 个通道状态点（取自 deriveConnections，点击滚到对应通道卡）｜ 右端：干跑总闸 演练|真发 + 体检。
		// 体检明细（fy-check）紧贴状态条下方。原「运行状态」卡的其余统计压成状态条的 title 提示。
		const CHANNEL_ANCHORS = { bilibili: "fy-ch-bili", douyin: "fy-ch-douyin", qq: "fy-qq", wechat: "fy-wechat", esp32: "fy-esp32" };
		const BAR_LABELS = { esp32: "小智ESP32" };
		function StatusBar(props) {
			const { raw, platforms, status, selftest, busy, runSelftest, save, setStatus, refresh, errs } = props;
			const rows = deriveConnections(raw || {}, platforms);
			// status 还没读到 = 无选中态（中性），不能把「没读到」显示成红色「真发」
			const dryRun = status ? !!status.dryRun : null;
			const mood = (status && status.mood) || { value: 0, hunger: 0 };
			const info = status
				? "生物钟 " + (status.scheduler && status.scheduler.ok ? "运行中" : "停着")
					+ " · 今日评论 " + (status.commentsToday || 0) + " 条"
					+ " · 今日分享 " + (status.sharesToday || 0) + "/" + (status.sharesMax || 0)
					+ " · 情绪 " + mood.value + " · 饿 " + mood.hunger
					+ " · 唱歌音色 " + (status.rvcVoice || "未训（RVC）")
				: undefined;
			const jump = (id) => {
				const el = document.getElementById(CHANNEL_ANCHORS[id]);
				if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
			};

			return h(react.Fragment, null,
				h("div", Object.assign({ className: "fy-statusbar", title: info, "data-wb-group": "always", "data-bento": "full" }, spotlightProps()),
					h("div", { className: "fy-sb-dots" },
						rows.map((r) => h("button", {
							type: "button", className: "fy-sb-dot", key: r.id, "data-conn": r.id, title: r.summary,
							onClick: () => jump(r.id),
						}, h(StatusDot, { state: r.state }), BAR_LABELS[r.id] || r.label))),
					h("div", { className: "fy-sb-right", title: "演练 = 只打印不发送（她照常思考、算分、写日记）；真发 = 真的发出去。douyin.dryRun 只管抖音，与这个总闸无关。" },
						// 干跑总闸：改它以前只能手动编辑 feiyu.config.json
						h(Segmented, {
							options: [{ value: true, label: "演练" }, { value: false, label: "真发", danger: true }],
							value: dryRun,
							onChange: async (v) => {
								const ok = await save({ guard: { dryRun: v } }, v ? "已切干跑：所有对外动作只演练不发送" : "已切真发：弹幕/动态/点赞/评论/群聊/说说/音频都会真的发出去");
								if (ok) setStatus((prev) => Object.assign({}, prev || {}, { dryRun: v }));
							},
						}),
						errs && errs.length ? h(StatusDot, { state: "off", title: errs.join("；") }) : null,
						h("button", { type: "button", className: "fy-btn fy-icon-btn", title: "刷新", "aria-label": "刷新", onClick: refresh }, "↻"),
						h("button", { className: "fy-btn" + (busy === "selftest" ? " fy-selftest-busy" : ""), onClick: runSelftest, disabled: busy === "selftest" },
							busy === "selftest" ? "体检中…" : "体检"))),
				selftest ? h("div", { className: "fy-check", "data-wb-group": "always", "data-bento": "full" },
					(selftest.items || []).map((it, i) => h("div", { key: i },
						h("span", { className: it.ok ? "ok" : "no" }, it.ok ? "✓ " : "✗ "),
						it.name,
						it.detail ? h("span", { className: "fy-tag", style: { marginLeft: 6 } }, short(it.detail, 60)) : null))) : null);
		}

		// ===== GeneralCards =====
		// part: "base"（主人、大脑、音色）| "persona"（角色设定）。两段分处面板不同位置，所以拆成两个 part。
		function GeneralCards(props) {
			const { cfg, draft, setDraft, voices, busy, setBusy, save, flash, saveLlmKey, testVoice, persona, setPersona, savePersona } = props;
			const { commitProps } = useSave({ save: save });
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

			if (props.part === "persona") {
				return h(Card, {
					id: "fy-card-persona",
					title: "角色设定",
					wbGroup: "core",
					bento: "full",
					extra: h("button", { className: "fy-btn primary", disabled: busy === "persona", onClick: savePersona },
						busy === "persona" ? "保存中…" : "保存角色设定"),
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
						}, busy === "voice" ? "合成中…" : "试听")),
					h(Field, { label: "语音概率", suffix: "0–1", htmlFor: fieldId("qq.voice_chance") },
						h("input", Object.assign({
							id: fieldId("qq.voice_chance"),
							type: "number", min: 0, max: 1, step: 0.05,
							value: draft.voiceChance,
							onChange: (e) => setDraft(Object.assign({}, draft, { voiceChance: e.target.value })),
						}, commitProps("qq.voice_chance", "语音概率已保存", { className: "fy-input fy-w-sm", parse: clamp01 })))),
					h(Field, { label: "音色工坊" },
						h("button", {
							className: "fy-btn", disabled: busy === "voiceall",
							onClick: async () => {
								setBusy("voiceall");
								try {
									const r = await api("/voice-tryall", { method: "POST", body: JSON.stringify({}) });
									flash(r.ok ? "全部音色逐个试听中，看 QQ 🎧" : "启动失败", !r.ok);
								} catch (e) { flash("试听失败：" + ((e && e.message) || e), true); }
								finally { setBusy(""); }
							},
						}, busy === "voiceall" ? "试听中…" : "全部试听")),

					h("div", { className: "fy-general-group" }, "表情包"),
					h(Field, { label: "表情包概率", suffix: "0–1", htmlFor: fieldId("qq.stickerChance") },
						h("input", Object.assign({
							id: fieldId("qq.stickerChance"),
							type: "number", min: 0, max: 1, step: 0.05,
							value: draft.stickerChance,
							onChange: (e) => setDraft(Object.assign({}, draft, { stickerChance: e.target.value })),
						}, commitProps("qq.stickerChance", "表情包概率已保存", { className: "fy-input fy-w-sm", parse: clamp01 })))),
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

		// ===== MemoryPage =====
		// 八层记忆只读页：页内顶部 tab（时间线 / 日故事 / 月记 / 话题 / 联想 / 复习 / 梦 / 闹钟）。
		// 数据每个 tab 首次进入才拉；空态说「还没有记录」，加载是骨架行，失败留在行内并可重试。
		const MEM_TABS = [
			{ id: "timeline", label: "时间线" },
			{ id: "story", label: "日故事" },
			{ id: "journal", label: "月记" },
			{ id: "topics", label: "话题" },
			{ id: "links", label: "联想", tip: "联想：话题之间的父子关系" },
			{ id: "review", label: "复习" },
			{ id: "dream", label: "梦" },
			{ id: "alarms", label: "闹钟" },
		];

		function memorySpec(tab, day, month) {
			switch (tab) {
				case "story": return { key: "story:" + day, view: "story", params: { day: day } };
				case "journal": return { key: "journal:" + month, view: "journal", params: { month: month, lines: 40 } };
				case "topics": return { key: "topics", view: "topics", params: { limit: 50 } };
				case "links": return { key: "links", view: "topics", params: { depth: 3, limit: 200 } };
				case "review": return { key: "review", view: "review", params: { state: "all" } };
				case "dream": return { key: "dream", view: "dream", params: { limit: 30 } };
				case "alarms": return { key: "alarms", view: "alarms", params: {} };
				default: return { key: "timeline", view: "timeline", params: { limit: 100 } };
			}
		}

		const MEM_SCOPE = { private: "私聊", group: "群聊", public: "公开" };
		const MEM_ALARM_STATE = {
			pending: "等待", fired: "已响", missed: "错过", done: "完成", acked: "已确认",
			cancelled: "取消", canceled: "取消", expired: "过期", dismissed: "忽略", closed: "关闭",
		};
		const MEM_DREAM_KIND = { replay: "重放", extract: "提炼", reorganize: "整理", forget: "遗忘", narrate: "自述" };
		const MEM_TRACE = { raw: "原文", ep: "情景", story: "故事", topic: "话题", fact: "事实", alarm: "闹钟" };
		const MEM_ATLAS_TONES = ["cyan", "blue", "emerald", "indigo"];
		const memTraceLevel = (kind) => kind === "raw" ? ""
			: kind === "ep" ? " fy-mp-trace-ep"
				: kind === "story" ? " fy-mp-trace-story" : " fy-mp-trace-topic";

		const memTopicKey = (node, idx) => String((node && (node.id || node.name)) || ("t-" + idx));

		const memThreadTitle = (thread, i) => {
			for (const key of ["title", "name", "topic", "label"]) {
				const v = thread && thread[key];
				if (typeof v === "string" && v.trim()) return v;
			}
			return "第" + (i + 1) + "段";
		};
		const memEpIds = (value) => {
			if (Array.isArray(value)) return value.map(String);
			if (value === undefined || value === null || value === "") return [];
			return [String(value)];
		};

		// 艾宾浩斯记忆强度映射（0~100% 与高/中/低语义分级）
		function memStrengthTier(strength) {
			const pct = Math.round(clampNum(Number(strength || 0) * 100, 0, 100));
			const tier = pct >= 75 ? "high" : pct >= 40 ? "mid" : "low";
			return { pct: pct, tier: tier };
		}

		// 确定性径向话题星图排布（零随机，保证截图与测试逐字节可复现）
		function memAtlasLayout(topics, width, height) {
			const w = Number(width) > 0 ? Number(width) : 460;
			const h = Number(height) > 0 ? Number(height) : 176;
			const src = Array.isArray(topics) ? topics : [];
			const cx = Math.round(w / 2);
			const cy = Math.round(h / 2);
			if (!src.length) return { width: w, height: h, cx: cx, cy: cy, nodes: [], edges: [] };

			const ranked = src
				.map((item, idx) => ({
					idx: idx,
					id: memTopicKey(item, idx),
					name: String((item && (item.name || item.id)) || "?"),
					epCount: Math.max(0, Number(item && item.epCount) || 0),
					weight: Math.max(0, Number(item && item.weight) || 0),
					kw: Array.isArray(item && item.kw) ? item.kw.map(String).filter(Boolean) : [],
				}))
				.sort((a, b) => (b.epCount - a.epCount) || (b.weight - a.weight) || (a.idx - b.idx))
				.slice(0, 14);

			let maxEp = 1;
			for (const item of ranked) {
				if (item.epCount > maxEp) maxEp = item.epCount;
			}

			const n = ranked.length;
			const nodes = [];
			for (let i = 0; i < n; i++) {
				const item = ranked[i];
				const ratio = maxEp > 0 ? clampNum(item.epCount / maxEp, 0, 1) : 0.5;
				const r = Math.round((n === 1 ? 13 : lerpNum(6.5, 14.5, Math.sqrt(ratio))) * 10) / 10;
				let x = cx;
				let y = cy;
				if (n === 1) {
					x = cx;
					y = cy - 6;
				} else if (n === 2) {
					const dx = Math.round(w * 0.215);
					const dy = Math.round(h * 0.09);
					x = i === 0 ? cx - dx : cx + dx;
					y = i === 0 ? cy - dy : cy + dy;
				} else {
					const innerCount = Math.min(5, Math.ceil(n * 0.44));
					const isInner = i < innerCount;
					const ringCount = isInner ? innerCount : (n - innerCount);
					const pos = isInner ? i : (i - innerCount);
					const phase = isInner ? -0.45 : (-0.45 + Math.PI / Math.max(1, ringCount));
					const angle = phase + (Math.PI * 2 * pos) / Math.max(1, ringCount);
					const rx = isInner ? w * 0.205 : w * 0.39;
					const ry = isInner ? h * 0.24 : h * 0.365;
					x = Math.round(clampNum(cx + Math.cos(angle) * rx, 44, w - 44));
					y = Math.round(clampNum(cy + Math.sin(angle) * ry, 28, h - 30));
				}
				nodes.push({
					id: item.id,
					name: item.name,
					label: short(item.name, 7),
					epCount: item.epCount,
					weight: item.weight,
					kw: item.kw,
					x: x,
					y: y,
					r: r,
					tone: MEM_ATLAS_TONES[i % MEM_ATLAS_TONES.length],
				});
			}

			const edges = [];
			const seen = new Set();
			const addEdge = (a, b, shared) => {
				const k = a.id < b.id ? a.id + "::" + b.id : b.id + "::" + a.id;
				if (seen.has(k)) return;
				seen.add(k);
				edges.push({ key: k, from: a.id, to: b.id, x1: a.x, y1: a.y, x2: b.x, y2: b.y, shared: !!shared });
			};
			for (let i = 0; i < nodes.length; i++) {
				if (!nodes[i].kw.length) continue;
				const kwSet = new Set(nodes[i].kw);
				for (let j = i + 1; j < nodes.length; j++) {
					if (nodes[j].kw.some((k) => kwSet.has(k))) addEdge(nodes[i], nodes[j], true);
				}
			}
			for (let i = 0; i < nodes.length; i++) {
				if (nodes.length === 2 && i === 0) addEdge(nodes[0], nodes[1], false);
				else if (nodes.length >= 3) addEdge(nodes[i], nodes[(i + 1) % nodes.length], false);
			}

			return { width: w, height: h, cx: cx, cy: cy, nodes: nodes, edges: edges };
		}

		// 找到故事里引用该情景的 bullet（用于 drawer 里「故事」这一跳）
		function storyBulletsFor(story, epId) {
			const out = [];
			const want = String(epId || "");
			const seen = new Set();
			const walk = (node, thread, depth) => {
				if (!node || depth > 8 || out.length > 30) return;
				if (Array.isArray(node)) { for (const item of node) walk(item, thread, depth + 1); return; }
				if (typeof node !== "object") return;
				const ids = [].concat(memEpIds(node.epIds), memEpIds(node.epId));
				const text = node.text || node.quote;
				if (ids.includes(want) && typeof text === "string" && text.trim() && !seen.has(text)) {
					seen.add(text);
					out.push({ text: text, thread: thread, epIds: ids });
					return;
				}
				const nextThread = typeof node.title === "string" ? node.title : thread;
				for (const value of Object.values(node)) {
					if (value && typeof value === "object") walk(value, nextThread, depth + 1);
				}
			};
			walk(story && story.threads, "", 0);
			return out;
		}

		function MemSkeleton() {
			return h("div", { className: "fy-mp-skel", "aria-label": "读取中" }, h("i"), h("i"), h("i"));
		}

		function MemState(props) {
			const entry = props.entry;
			if (!entry || entry.status === "loading") return h(MemSkeleton);
			if (entry.status === "error") {
				return h("div", { className: "fy-notice err" },
					"读取失败：" + entry.error + " ",
					h("button", { type: "button", className: "fy-btn", onClick: props.onRetry }, "重试"));
			}
			const data = entry.data;
			if (props.empty && props.empty(data)) return h("div", { className: "fy-mp-empty" }, "还没有记录");
			return props.render(data);
		}

		function MemDay(props) {
			const [open, setOpen] = useState(!!props.defaultOpen);
			const items = (props.day && props.day.items) || [];
			const groups = [];
			const index = {};
			for (const item of items) {
				const name = item.storyThread || "未入故事";
				if (!(name in index)) { index[name] = groups.length; groups.push({ name: name, items: [] }); }
				groups[index[name]].items.push(item);
			}
			return h("div", Object.assign({ className: "fy-mp-day", "data-open": open ? "1" : "0" }, spotlightProps()),
				h("button", {
					type: "button", className: "fy-mp-day-head", "aria-expanded": open ? "true" : "false",
					onClick: () => setOpen(!open),
				},
					h("b", null, String((props.day && props.day.day) || "")),
					props.day && props.day.title && props.day.title !== props.day.day
						? h("span", { className: "fy-mp-sub" }, props.day.title) : null,
					h("span", { className: "fy-mp-day-count" },
						(props.day && props.day.count != null ? props.day.count : items.length) + " 条")),
				h("div", { className: "fy-mp-day-body", style: { display: open ? "block" : "none" } },
					groups.map((group) => h("div", { className: "fy-mp-thread", key: group.name },
						h("div", { className: "fy-mp-thread-title" }, group.name),
						group.items.map((item, i) => h("button", {
							type: "button", className: "fy-mp-item", "data-scope": item.scope || "private", key: item.id || i,
							onClick: () => props.onOpen(item.id),
						},
							h("span", { className: "fy-mp-time" }, clockOf(item.at)),
							h("span", { className: "fy-mp-who" }, (item.who && (item.who.name || item.who.kind)) || "?"),
							h("span", { className: "fy-mp-text" }, short(item.text, 200)),
							h("span", { className: "fy-mp-meta" },
								item.scope && item.scope !== "private"
									? h("span", { className: "fy-tag" }, MEM_SCOPE[item.scope] || item.scope) : null)))))));
		}

		function MemLegacy(props) {
			if (props.error) {
				return h("div", { className: "fy-notice err" }, "旧库读取失败：" + props.error + " ",
					h("button", { type: "button", className: "fy-btn", onClick: props.onRetry }, "重试"));
			}
			if (!props.legacy) return null;
			const recent = Array.isArray(props.legacy.recent) ? props.legacy.recent.slice().reverse() : [];
			return h("div", { className: "fy-mp-legacy" },
				h("div", { className: "fy-mp-legacy-title" }, "旧库最近"),
				recent.length
					? h("div", { className: "fy-mem" }, recent.map((row, i) => h("div", { className: "fy-mem-item", key: i },
						h("b", null, row.role === "assistant" ? "她" : "对方"),
						h("span", { className: "fy-tag" }, String(row.chatId || "").split(":")[0] || row.platform || "?"),
						short(row.text, 96))))
					: h("div", { className: "fy-mp-empty" }, "还没有记录"));
		}

		function MemTimeline(props) {
			const legacyHas = !!(props.legacy && Array.isArray(props.legacy.recent) && props.legacy.recent.length);
			const legacyPending = !props.legacy && !props.legacyError;
			return h("div", null,
				h(MemState, {
					entry: props.entry, onRetry: props.onRetry,
					// 新时间线空了、但旧库还有最近记忆/还在读时，不显示「还没有记录」——旧库列表就在下面。
					empty: (data) => !legacyHas && !legacyPending
						&& (!data || !Array.isArray(data.days) || data.days.length === 0),
					render: (data) => h("div", null, ((data && data.days) || []).map((day, i) => h(MemDay, {
						key: day.day || i, day: day, defaultOpen: i === 0, onOpen: props.onOpen,
					}))),
				}),
				h(MemLegacy, { legacy: props.legacy, error: props.legacyError, onRetry: props.onLegacyRetry }));
		}

		function MemStoryDoc(props) {
			const doc = props.doc || {};
			const opens = Array.isArray(doc.open) ? doc.open : [];
			return h("div", { className: "fy-mp-story" },
				doc.title || doc.journalLine
					? h("div", Object.assign({ className: "fy-mp-story-banner" }, spotlightProps()),
						h("div", { className: "fy-mp-legacy-title" }, short(doc.title || doc.journalLine, 160)))
					: null,
				h("div", { className: "fy-mp-story-strip" },
					(doc.threads || []).map((thread, i) => {
						const bullets = Array.isArray(thread && thread.bullets) ? thread.bullets : [];
						return h("div", Object.assign({ className: "fy-mp-thread fy-mp-story-card", key: (thread && thread.id) || i }, spotlightProps()),
							h("div", { className: "fy-mp-thread-title" }, memThreadTitle(thread, i)),
							bullets.map((bullet, bi) => h("div", { className: "fy-mp-row", key: bi },
								h("span", { className: "fy-mp-text fy-mp-wrap" }, short(bullet && bullet.text, 240)),
								h("span", { className: "fy-mp-kw" }, memEpIds(bullet && bullet.epIds).map((id) =>
									h("button", { type: "button", className: "fy-mp-id", key: id, onClick: () => props.onOpen(id) }, id))))));
					})),
				doc.owner && doc.owner.digest ? h("div", { className: "fy-mp-sub fy-mp-story-digest" }, short(doc.owner.digest, 240)) : null,
				opens.length ? h("div", { className: "fy-mp-thread fy-mp-story-open" },
					opens.map((item, i) => h("div", { className: "fy-mp-row", key: i },
						h("span", { className: "fy-mp-text fy-mp-wrap" },
							short(typeof item === "string" ? item : (item && (item.text || item.title)) || "", 200))))) : null);
		}

		function MemJournal(props) {
			return h(MemState, {
				entry: props.entry, onRetry: props.onRetry,
				empty: (data) => !data || !Array.isArray(data.lines) || data.lines.length === 0,
				render: (data) => h("div", { className: "fy-ma-list fy-ma-journal" }, (data.lines || []).map((line, i) => h("button", {
					type: "button", className: "fy-mp-rowbtn fy-ma-journal-row", key: i, onClick: () => props.onDay(line.day),
				},
					h("span", { className: "fy-mp-time" }, String(line.day || "")),
					h("span", { className: "fy-mp-text" }, short(line.text, 240)),
					line.rev > 1 ? h("span", { className: "fy-mp-meta" }, h("span", { className: "fy-tag" }, "第 " + line.rev + " 版")) : null))),
			});
		}

		function MemTopicAtlas(props) {
			const atlas = memAtlasLayout(props.topics, 460, 176);
			if (!atlas.nodes.length) return null;
			const activeId = props.activeId || "";
			const pinnedId = props.pinnedId || "";
			const focusNode = activeId ? atlas.nodes.find((n) => n.id === activeId) : null;
			let totalEp = 0;
			for (const node of atlas.nodes) totalEp += node.epCount;

			return h("div", Object.assign({ className: "fy-ma-atlas-wrap" }, spotlightProps()),
				h("svg", {
					className: "fy-ma-atlas",
					viewBox: "0 0 460 176",
					role: "img",
					"aria-label": "话题星图",
				},
					h("defs", null,
						h("radialGradient", { id: "fy-ma-aura", cx: "50%", cy: "50%", r: "50%" },
							h("stop", { offset: "0%", stopColor: "var(--fy-accent-2)", stopOpacity: "0.24" }),
							h("stop", { offset: "58%", stopColor: "var(--fy-accent)", stopOpacity: "0.08" }),
							h("stop", { offset: "100%", stopColor: "var(--fy-accent)", stopOpacity: "0" })),
						h("radialGradient", { id: "fy-ma-star-cyan", cx: "35%", cy: "30%", r: "70%" },
							h("stop", { offset: "0%", stopColor: "#e0f7ff" }),
							h("stop", { offset: "52%", stopColor: "var(--fy-accent-2)" }),
							h("stop", { offset: "100%", stopColor: "var(--fy-accent)" })),
						h("radialGradient", { id: "fy-ma-star-blue", cx: "35%", cy: "30%", r: "70%" },
							h("stop", { offset: "0%", stopColor: "#dbeafe" }),
							h("stop", { offset: "54%", stopColor: "var(--fy-accent)" }),
							h("stop", { offset: "100%", stopColor: "#4f46e5" })),
						h("radialGradient", { id: "fy-ma-star-emerald", cx: "35%", cy: "30%", r: "70%" },
							h("stop", { offset: "0%", stopColor: "#d1fae5" }),
							h("stop", { offset: "55%", stopColor: "var(--fy-ok)" }),
							h("stop", { offset: "100%", stopColor: "var(--fy-accent-2)" })),
						h("radialGradient", { id: "fy-ma-star-indigo", cx: "35%", cy: "30%", r: "70%" },
							h("stop", { offset: "0%", stopColor: "#e0e7ff" }),
							h("stop", { offset: "55%", stopColor: "#6366f1" }),
							h("stop", { offset: "100%", stopColor: "var(--fy-accent)" }))),
					h("ellipse", { className: "fy-ma-aura-bg", cx: atlas.cx, cy: atlas.cy, rx: 196, ry: 74, fill: "url(#fy-ma-aura)" }),
					h("ellipse", { className: "fy-ma-orbit", cx: atlas.cx, cy: atlas.cy, rx: 178, ry: 66 }),
					h("ellipse", { className: "fy-ma-orbit fy-ma-orbit-in", cx: atlas.cx, cy: atlas.cy, rx: 96, ry: 42 }),
					h("line", { className: "fy-ma-axis", x1: 24, y1: atlas.cy, x2: 436, y2: atlas.cy }),
					h("line", { className: "fy-ma-axis", x1: atlas.cx, y1: 14, x2: atlas.cx, y2: 162 }),
					h("circle", { className: "fy-ma-hub", cx: atlas.cx, cy: atlas.cy, r: 3.5 }),
					atlas.nodes.map((node) => h("line", {
						key: "ray-" + node.id,
						className: "fy-ma-ray",
						"data-lit": activeId === node.id ? "1" : undefined,
						x1: atlas.cx, y1: atlas.cy, x2: node.x, y2: node.y,
					})),
					atlas.edges.map((edge) => {
						const lit = !!(activeId && (edge.from === activeId || edge.to === activeId));
						return h("line", {
							key: edge.key,
							className: "fy-ma-edge",
							"data-shared": edge.shared ? "1" : undefined,
							"data-lit": lit ? "1" : undefined,
							x1: edge.x1, y1: edge.y1, x2: edge.x2, y2: edge.y2,
						});
					}),
					atlas.nodes.map((node) => {
						const isLit = activeId === node.id;
						const isPinned = pinnedId === node.id;
						const dim = !!(activeId && !isLit);
						const labelY = node.y > 142 ? node.y - node.r - 6 : node.y + node.r + 13;
						return h("g", {
							key: node.id,
							className: "fy-ma-star",
							role: "button",
							tabIndex: 0,
							"aria-label": node.name + " " + node.epCount + " 条情景",
							"aria-pressed": isPinned ? "true" : "false",
							"data-tone": node.tone,
							"data-lit": isLit ? "1" : undefined,
							"data-dim": dim ? "1" : undefined,
							onMouseEnter: () => props.onHover && props.onHover(node.id),
							onMouseLeave: () => props.onHover && props.onHover(""),
							onFocus: () => props.onHover && props.onHover(node.id),
							onBlur: () => props.onHover && props.onHover(""),
							onClick: () => props.onToggle && props.onToggle(node.id),
							onKeyDown: (e) => {
								if (e && (e.key === "Enter" || e.key === " ")) {
									if (typeof e.preventDefault === "function") e.preventDefault();
									if (props.onToggle) props.onToggle(node.id);
								}
							},
						},
							h("circle", { className: "fy-ma-star-halo", cx: node.x, cy: node.y, r: Math.round((node.r + 7) * 10) / 10 }),
							h("circle", { className: "fy-ma-star-ring", cx: node.x, cy: node.y, r: Math.round((node.r + 3) * 10) / 10 }),
							h("circle", { className: "fy-ma-star-core", cx: node.x, cy: node.y, r: node.r, fill: "url(#fy-ma-star-" + node.tone + ")" }),
							h("text", { className: "fy-ma-star-label", x: node.x, y: labelY, textAnchor: "middle" }, node.label));
					})),
				h("div", { className: "fy-ma-atlas-bar" },
					focusNode
						? [
							h("b", { className: "fy-ma-atlas-name", key: "n" }, focusNode.name),
							h("span", { className: "fy-tag", key: "c" }, focusNode.epCount + " 情景"),
							focusNode.kw.slice(0, 5).map((kw, ki) => h("span", { className: "fy-tag fy-ma-kw-lit", key: "k-" + ki + "-" + kw }, kw)),
						]
						: [
							h("span", { className: "fy-tag", key: "tc" }, atlas.nodes.length + " 话题"),
							h("span", { className: "fy-tag", key: "ec" }, totalEp + " 情景"),
						]));
		}

		function MemTopics(props) {
			const [hoverId, setHoverId] = useState("");
			const [pinnedId, setPinnedId] = useState("");
			const activeId = hoverId || pinnedId;
			const togglePin = useCallback((id) => {
				setPinnedId((prev) => (prev === id ? "" : id));
			}, []);
			return h(MemState, {
				entry: props.entry, onRetry: props.onRetry,
				empty: (data) => !Array.isArray(data) || data.length === 0,
				render: (data) => h("div", { className: "fy-ma-topics" },
					h(MemTopicAtlas, {
						topics: data,
						activeId: activeId,
						pinnedId: pinnedId,
						onHover: setHoverId,
						onToggle: togglePin,
					}),
					h("div", { className: "fy-ma-list" }, data.map((node, idx) => {
						const nid = memTopicKey(node, idx);
						const isOn = activeId === nid;
						return h("div", {
							className: "fy-mp-row fy-ma-topic-row",
							key: nid,
							"data-active": isOn ? "1" : undefined,
							onMouseEnter: () => setHoverId(nid),
							onMouseLeave: () => setHoverId(""),
							onClick: () => togglePin(nid),
						},
							h("b", null, node.name || node.id),
							Array.isArray(node.kw) && node.kw.length
								? h("span", { className: "fy-mp-kw" }, node.kw.map((kw) => h("span", { className: "fy-tag", key: kw }, kw))) : null,
							h("span", { className: "fy-mp-meta" },
								h("span", { className: "fy-chip" }, "情景 ", h("b", null, node.epCount || 0)),
								node.weight ? h("span", { className: "fy-chip" }, "权重 ", h("b", null, node.weight)) : null));
					}))),
			});
		}

		function MemTree(props) {
			return h("div", { className: "fy-ma-tree" }, (props.nodes || []).map((node) => h("div", { className: "fy-ma-tree-node", key: node.id || node.name },
				h("div", { className: "fy-mp-row fy-ma-tree-row" },
					h("b", null, node.name || node.id),
					h("span", { className: "fy-mp-meta" }, h("span", { className: "fy-chip" }, "情景 ", h("b", null, node.epCount || 0)))),
				Array.isArray(node.children) && node.children.length
					? h("div", { className: "fy-mp-tree-children" }, h(MemTree, { nodes: node.children })) : null)));
		}

		function MemLinks(props) {
			return h(MemState, {
				entry: props.entry, onRetry: props.onRetry,
				empty: (data) => !Array.isArray(data) || data.length === 0,
				render: (data) => h("div", { className: "fy-ma-list fy-ma-links" }, h(MemTree, { nodes: data })),
			});
		}

		function MemReview(props) {
			return h(MemState, {
				entry: props.entry, onRetry: props.onRetry,
				empty: (data) => !Array.isArray(data) || data.length === 0,
				render: (data) => h("div", { className: "fy-ma-list fy-ma-reviews" }, data.map((row) => {
					const st = memStrengthTier(row.strength);
					return h("button", {
						type: "button",
						className: "fy-mp-rowbtn fy-ma-review",
						key: row.id,
						"data-tier": st.tier,
						"data-due": row.due ? "1" : undefined,
						onClick: () => props.onOpen(row.id),
					},
						h("span", { className: "fy-ma-review-head" },
							h("span", { className: "fy-mp-text" }, short(row.text, 200)),
							h("span", { className: "fy-mp-meta" },
								row.due ? h("span", { className: "fy-tag fy-ma-tag-due" }, "到期") : null,
								row.decayed ? h("span", { className: "fy-tag fy-ma-tag-decay" }, "衰退") : null,
								h("span", { className: "fy-chip" }, "强度 ", h("b", null, st.pct + "%")),
								h("span", { className: "fy-chip", title: "复习间隔：按艾宾浩斯节奏安排下次复习" },
									"间隔 ", h("b", null, (row.stabilityDays || 0) + " 天")),
								row.nextAt ? h("span", { className: "fy-chip" }, "下次 ", h("b", null, whenText(row.nextAt))) : null,
								row.lapses ? h("span", { className: "fy-tag fy-ma-tag-warn" }, "忘 " + row.lapses + " 次") : null)),
						h("span", { className: "fy-ma-strength", "data-tier": st.tier, "aria-hidden": "true" },
							h("span", { className: "fy-ma-strength-fill", "data-tier": st.tier, style: { width: st.pct + "%" } })));
				})),
			});
		}

		function MemDream(props) {
			return h(MemState, {
				entry: props.entry, onRetry: props.onRetry,
				empty: (data) => !Array.isArray(data) || data.length === 0,
				render: (data) => h("div", { className: "fy-ma-list fy-ma-dreams" }, data.map((row, i) => h("div", {
					className: "fy-mp-row fy-ma-dream-row", "data-kind": row.kind || "dream", key: row.id || i,
				},
					h("span", { className: "fy-mp-time" }, String(row.day || "")),
					h("span", { className: "fy-tag fy-ma-dream-tag" }, MEM_DREAM_KIND[row.kind] || row.kind || "梦"),
					h("span", { className: "fy-mp-text fy-mp-wrap" }, short(row.text, 300)),
					h("span", { className: "fy-mp-meta" },
						memEpIds(row.prov).map((id) => h("button", { type: "button", className: "fy-mp-id", key: id, onClick: () => props.onOpen(id) }, id)),
						memEpIds(row.topics).map((id) => h("span", { className: "fy-tag", key: id }, id)),
						row.conf ? h("span", { className: "fy-chip" }, "置信 ", h("b", null, row.conf)) : null)))),
			});
		}

		function MemAlarms(props) {
			return h(MemState, {
				entry: props.entry, onRetry: props.onRetry,
				empty: (data) => !Array.isArray(data) || data.length === 0,
				render: (data) => h("div", { className: "fy-ma-list fy-ma-alarms" }, data.map((row) => h("div", {
					className: "fy-mp-row fy-ma-alarm-row", "data-state": row.state || "pending", key: row.id,
				},
					h("span", { className: "fy-tag fy-ma-alarm-tag" }, MEM_ALARM_STATE[row.state] || row.state || ""),
					h("b", null, short(row.text, 200)),
					h("span", { className: "fy-mp-meta" },
						row.dueAt ? h("span", { className: "fy-chip" }, "到点 ", h("b", null, whenText(row.dueAt))) : null,
						row.acks != null ? h("span", { className: "fy-tag" }, "确认 " + row.acks) : null)))),
			});
		}

		function MemTraceRow(props) {
			const step = props.step || {};
			const data = props.data || {};
			const kind = step.kind;
			const id = step.id ? String(step.id) : "";
			const missing = step.status === "missing";
			let body = null;
			let extra = null;

			if (kind === "raw") {
				const raw = data.raw;
				body = raw ? short(raw.text, 400) : "缺失";
				extra = raw
					? h("span", { className: "fy-mp-meta" },
						raw.vis && raw.vis.cls ? h("span", { className: "fy-tag" }, raw.vis.cls) : null,
						raw.platform || raw.chat ? h("span", { className: "fy-tag" }, [raw.platform, raw.chat].filter(Boolean).join(" ")) : null)
					: null;
			} else if (kind === "ep") {
				const ep = data.ep;
				body = ep ? (ep.gist || ep.quote || "") : "缺失";
				extra = ep
					? h("span", { className: "fy-mp-meta" },
						ep.who && (ep.who.name || ep.who.kind) ? h("span", { className: "fy-tag" }, ep.who.name || ep.who.kind) : null,
						ep.day ? h("span", { className: "fy-tag" }, ep.day) : null)
					: null;
			} else if (kind === "story") {
				const story = data.story;
				const epId = data.ep && data.ep.id;
				const bullets = storyBulletsFor(story, epId);
				body = story
					? h("div", null,
						story.title ? h("div", { className: "fy-mp-sub" }, short(story.title, 160)) : null,
						bullets.map((bullet, i) => h("div", { className: "fy-mp-trace-bullet", key: i },
							short(bullet.text, 240),
							h("span", { className: "fy-mp-kw" }, bullet.epIds.map((ep) =>
								h("button", { type: "button", className: "fy-mp-id", key: ep, onClick: () => props.onOpen(ep) }, ep))))))
					: "缺失";
			} else if (kind === "topic") {
				const topic = (data.topics || []).find((x) => String(x.id) === id);
				body = topic ? topic.name || topic.id : id;
				extra = topic && topic.score != null
					? h("span", { className: "fy-mp-meta" }, h("span", { className: "fy-tag" }, "分 " + topic.score),
						topic.via ? h("span", { className: "fy-tag" }, topic.via) : null) : null;
			} else if (kind === "fact") {
				const fact = (data.facts || []).find((x) => String(x.id) === id);
				body = fact ? [fact.s, fact.p, fact.o].filter(Boolean).join(" ") : id;
				extra = fact
					? h("span", { className: "fy-mp-meta" },
						fact.status ? h("span", { className: "fy-tag" }, fact.status) : null,
						fact.conf ? h("span", { className: "fy-tag" }, "置信 " + fact.conf) : null) : null;
			} else if (kind === "alarm") {
				const alarm = (data.alarms || []).find((x) => String(x.id) === id);
				body = alarm ? alarm.text : id;
				extra = alarm
					? h("span", { className: "fy-mp-meta" },
						alarm.state ? h("span", { className: "fy-tag" }, MEM_ALARM_STATE[alarm.state] || alarm.state) : null,
						alarm.dueAt ? h("span", { className: "fy-tag" }, whenText(alarm.dueAt)) : null) : null;
			}

			const jump = kind === "story" && id ? () => props.onJump("story", id)
				: kind === "topic" && id ? () => props.onJump("topics", id)
					: kind === "alarm" && id ? () => props.onJump("alarms", id)
						: kind === "ep" && id ? () => props.onOpen(id) : null;
			const idNode = id
				? (jump
					? h("button", { type: "button", className: "fy-mp-id", onClick: jump }, id)
					: h("span", { className: "fy-mp-id" }, id))
				: null;

			return h("div", {
				className: "fy-mp-trace-row" + memTraceLevel(kind),
				"data-kind": kind || "raw",
				"data-missing": missing ? "1" : undefined,
			},
				h("div", { className: "fy-mp-trace-head" },
					h("span", { className: "fy-tag fy-ma-kind" }, MEM_TRACE[kind] || kind || "?"),
					idNode,
					missing ? h("span", { className: "fy-tag fy-ma-tag-warn" }, "缺失") : null,
					extra),
				body ? h("div", { className: "fy-mp-trace-bullet" }, body) : null);
		}

		function MemDrawer(props) {
			const trace = props.trace;
			const onClose = props.onClose;
			useEffect(() => {
				if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
				const onKey = (e) => { if (e && e.key === "Escape" && onClose) onClose(); };
				window.addEventListener("keydown", onKey);
				return () => {
					if (typeof window.removeEventListener === "function") window.removeEventListener("keydown", onKey);
				};
			}, [onClose]);

			return h("aside", { className: "fy-mp-drawer", role: "dialog", "aria-label": "溯源" },
				h("div", { className: "fy-mp-drawer-head" },
					h("div", { className: "fy-card-title" }, "溯源"),
					h("button", { type: "button", className: "fy-btn fy-icon-btn", onClick: onClose, "aria-label": "关闭溯源" }, "×")),
				!trace || trace.status === "loading"
					? h(MemSkeleton)
					: trace.status === "error"
						? h("div", { className: "fy-notice err" }, "读取失败：" + trace.error + " ",
							h("button", { type: "button", className: "fy-btn", onClick: () => props.onRetry(trace.id) }, "重试"))
						: h("div", { className: "fy-mp-trace" },
							((trace.data && trace.data.trace) || []).map((step, i) =>
								h(MemTraceRow, {
									key: step.kind + ":" + (step.id || i) + ":" + i,
									step: step, data: trace.data, onOpen: props.onOpen, onJump: props.onJump,
								}))));
		}

		function MemoryPage() {
			const [tab, setTab] = useState("timeline");
			const [storyDay, setStoryDay] = useState(localToday);
			const [month, setMonth] = useState(localMonth);
			const [cache, setCache] = useState({});
			const cacheRef = useRef({});
			const [overview, setOverview] = useState(null);
			const [overviewErr, setOverviewErr] = useState("");
			const [legacy, setLegacy] = useState(null);
			const [legacyErr, setLegacyErr] = useState("");
			const [trace, setTrace] = useState(null);

			const closeTrace = useCallback(() => setTrace(null), []);

			const put = useCallback((key, entry) => {
				const next = Object.assign({}, cacheRef.current);
				next[key] = entry;
				cacheRef.current = next;
				setCache(next);
			}, []);

			const load = useCallback(async (key, view, params) => {
				put(key, { status: "loading" });
				try {
					const r = await memoryView(view, params);
					put(key, { status: "ok", data: r.data });
				} catch (e) {
					put(key, { status: "error", error: String((e && e.message) || e) });
				}
			}, [put]);

			const ensure = useCallback((spec) => {
				if (cacheRef.current[spec.key]) return;
				load(spec.key, spec.view, spec.params);
			}, [load]);

			const loadOverview = useCallback(async () => {
				setOverviewErr("");
				try {
					const r = await memoryView("overview");
					setOverview(r.data);
				} catch (e) {
					setOverviewErr(String((e && e.message) || e));
				}
			}, []);

			const loadLegacy = useCallback(async () => {
				setLegacyErr("");
				try {
					setLegacy(await api("/memory"));
				} catch (e) {
					setLegacyErr(String((e && e.message) || e));
				}
			}, []);

			const openTrace = useCallback(async (id) => {
				const target = String(id || "");
				if (!target) return;
				setTrace({ id: target, status: "loading" });
				try {
					const r = await memoryView("episode", { id: target });
					setTrace({ id: target, status: "ok", data: r.data });
				} catch (e) {
					setTrace({ id: target, status: "error", error: String((e && e.message) || e) });
				}
			}, []);

			useEffect(() => { loadOverview(); loadLegacy(); }, [loadOverview, loadLegacy]);
			useEffect(() => {
				ensure(memorySpec(tab, storyDay, month));
			}, [tab, storyDay, month, ensure]);

			const spec = memorySpec(tab, storyDay, month);
			const entry = cache[spec.key];
			const retry = () => load(spec.key, spec.view, spec.params);
			const jump = (kind, id) => {
				setTrace(null);
				if (kind === "story") { setStoryDay(id); setTab("story"); }
				else if (kind === "topics") setTab("topics");
				else if (kind === "alarms") setTab("alarms");
			};
			const refresh = () => {
				loadOverview();
				loadLegacy();
				load(spec.key, spec.view, spec.params);
				if (trace && trace.id) openTrace(trace.id);
			};

			const counts = (overview && overview.counts) || {};
			const mode = (overview && overview.mode) || "";
			const modeLabel = mode === "live" ? "实时" : mode === "shadow" ? "影子模式" : mode === "off" ? "关闭" : "—";
			const modeTip = mode === "shadow" ? "影子模式：记忆照常写入，但还不参与对话；切到实时后才用于回忆" : undefined;
			const countChip = (label, value, metric, alert) => h("span", {
				className: "fy-chip",
				"data-metric": metric,
				"data-alert": alert ? "1" : undefined,
			}, label + " ", h("b", null, value == null ? "—" : value));

			const legacyTags = [];
			if (legacy && legacy.stats) {
				const st = legacy.stats;
				const bp = st.byPlatform || {};
				const add = (label, value) => { if (value !== null && value !== undefined) legacyTags.push([label, value]); };
				add("对话", st.episodes);
				add("世界设定", st.lore);
				add("主人事实", st.facts);
				add("上网", bp.web);
				add("QQ", bp.qq);
				add("抖音", bp.douyin);
				add("B站", bp.bilibili);
			}

			let body = null;
			if (tab === "timeline") {
				body = h(MemTimeline, {
					entry: entry, onRetry: retry, onOpen: openTrace,
					legacy: legacy, legacyError: legacyErr, onLegacyRetry: loadLegacy,
				});
			} else if (tab === "story") {
				body = h("div", null,
					h("div", { className: "fy-mp-controls" },
						h("input", {
							className: "fy-input", type: "date", value: storyDay, "aria-label": "故事日期",
							onChange: (e) => setStoryDay(e.target.value),
						}),
						h("button", { type: "button", className: "fy-btn", onClick: () => setStoryDay(localToday()) }, "今天")),
					h(MemState, {
						entry: entry, onRetry: retry,
						empty: (doc) => !doc,
						render: (doc) => h(MemStoryDoc, { doc: doc, onOpen: openTrace }),
					}));
			} else if (tab === "journal") {
				body = h("div", null,
					h("div", { className: "fy-mp-controls" },
						h("input", {
							className: "fy-input", type: "month", value: month, "aria-label": "月记月份",
							onChange: (e) => setMonth(e.target.value),
						})),
					h(MemJournal, {
						entry: entry, onRetry: retry,
						onDay: (day) => { if (day) { setStoryDay(day); setTab("story"); } },
					}));
			} else if (tab === "topics") {
				body = h(MemTopics, { entry: entry, onRetry: retry });
			} else if (tab === "links") {
				body = h(MemLinks, { entry: entry, onRetry: retry });
			} else if (tab === "review") {
				body = h(MemReview, { entry: entry, onRetry: retry, onOpen: openTrace });
			} else if (tab === "dream") {
				body = h(MemDream, { entry: entry, onRetry: retry, onOpen: openTrace });
			} else {
				body = h(MemAlarms, { entry: entry, onRetry: retry });
			}

			return h("div", { className: "fy-mp" },
				h("div", Object.assign({ className: "fy-mp-head" }, spotlightProps()),
					h("div", { className: "fy-mp-title" }, "记忆"),
					h("div", { className: "fy-mp-chips" },
						h("span", { className: "fy-chip", "data-mode": mode || "none", title: modeTip }, modeLabel),
						countChip("今天", overview ? counts.today : null, "today", false),
						countChip("全部", overview ? counts.total : null, "total", false),
						countChip("待复习", overview ? counts.due : null, "due", !!(overview && counts.due > 0)),
						countChip("闹钟", overview ? counts.alarms : null, "alarms", false)),
					h("button", { type: "button", className: "fy-btn fy-icon-btn", onClick: refresh, "aria-label": "刷新记忆" }, "↻")),
				overviewErr ? h("div", { className: "fy-notice err" }, "概览读取失败：" + overviewErr + " ",
					h("button", { type: "button", className: "fy-btn", onClick: loadOverview }, "重试")) : null,
				legacyTags.length ? h("div", { className: "fy-mp-chips fy-ma-legacy-bar" },
					legacyTags.map((pair) => h("span", { className: "fy-tag", key: pair[0] }, pair[0] + " " + pair[1]))) : null,
				h("div", { className: "fy-mp-tabs", role: "tablist" },
					MEM_TABS.map((item) => h("button", {
						key: item.id, type: "button", role: "tab",
						"aria-selected": tab === item.id ? "true" : "false",
						className: "fy-mp-tab" + (tab === item.id ? " on" : ""),
						title: item.tip,
						onClick: () => { setTab(item.id); setTrace(null); },
					}, item.label))),
				h("div", { className: "fy-mp-body", role: "tabpanel" }, body),
				trace ? h(MemDrawer, {
					trace: trace, onClose: closeTrace, onRetry: openTrace,
					onOpen: openTrace, onJump: jump,
				}) : null);
		}

		// 测试注册表（见 00-shell.js）。
		__test.MemoryPage = MemoryPage;
		__test.memAtlasLayout = memAtlasLayout;
		__test.memStrengthTier = memStrengthTier;
		__test.MemTopicAtlas = MemTopicAtlas;

		// ===== PendingPanel =====
		// 首屏「待处理」清单：数据只来自 GET /api/doctor（T05 诊断注册表）。
		// 这里不新造状态：severity / title / detail / stale / fix 全部原样来自探针；
		// 面板只负责展示、触发修复，并把 POST /api/doctor/fix 的结果如实说出来。
		//
		// 修复按钮只是 UI 骨架（完整向导是 T08）：
		//   200 verified → 重新拉清单（条目应消失）
		//   202 pending  → 提示在等 UAC，条目保留
		//   400          → 请求不对（未知 id / 前置条件不满足）
		//   409          → 执行了但重探没翻转，用响应里的 entry 更新这条的说明

		const SEV_LABEL = { blocker: "阻断", warn: "注意", info: "提示" };

		// 条目 severity 只认三档；其它值按 warn 处理（与 lib/doctor/index.js 的归一化一致）
		function sevOf(entry) {
			const s = entry && entry.severity;
			return s === "blocker" || s === "warn" || s === "info" ? s : "warn";
		}

		// POST /api/doctor/fix：HTTP 状态本身就是结果，不能只靠 api() 抛出的 message
		// （409 的响应体里带着更新后的 entry，抛错会把它丢掉）。返回 {status, data}；网络错误 status=0。
		async function postDoctorFix(id) {
			let r;
			try {
				r = await fetch(API + "/doctor/fix", {
					method: "POST",
					cache: "no-store",
					credentials: "same-origin",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ id: id }),
				});
			} catch (e) {
				return { status: 0, data: { error: String((e && e.message) || e) } };
			}
			let text = "";
			try {
				text = await r.text();
			} catch (e) {
				return { status: r.status, data: { error: String((e && e.message) || e) } };
			}
			let data = {};
			if (text) {
				try { data = JSON.parse(text); } catch { data = { error: "非 JSON 响应：" + short(text, 120) }; }
			}
			return { status: r.status, data: data && typeof data === "object" ? data : {} };
		}

		// 把一次修复响应翻译成面板回执（纯函数，__test 直接断言）。
		// 返回 {kind: ok|pending|manual|err, text, entry}；entry 只在需要就地更新时非空。
		function fixReceipt(status, data) {
			const d = data && typeof data === "object" ? data : {};
			const fix = d.fix && typeof d.fix === "object" ? d.fix : {};
			const entry = d.entry && typeof d.entry === "object" ? d.entry : null;
			if (status === 202 || d.pending === true) {
				return {
					kind: "pending",
					text: String(d.error || fix.pendingNote || "已请求提权，请在系统弹窗里点「是」，然后重新检查"),
					entry: entry,
				};
			}
			if (status === 200 && (d.manual === true || d.code === "E_MANUAL_FIX")) {
				return {
					kind: "manual",
					text: "需要手动处理：" + String(fix.why || fix.label || d.error || "这一步得人来做"),
					entry: entry,
				};
			}
			if (status === 200 && d.verified === true) {
				return { kind: "ok", text: "已修复，重新探测通过", entry: null };
			}
			if (status === 400) {
				return {
					kind: "err",
					text: "无法修复：" + String(d.error || "请求不合法（未知 id 或前置条件不满足）"),
					entry: entry,
				};
			}
			if (status === 409) {
				return {
					kind: "err",
					text: String(d.error || "修复已执行，但重新探测后问题仍在"),
					entry: entry,
				};
			}
			if (status === 0) {
				return { kind: "err", text: "修复请求失败：" + String(d.error || "网络错误"), entry: null };
			}
			return {
				kind: "err",
				text: String(d.error || ("修复失败（HTTP " + status + "）")),
				entry: entry,
			};
		}

		function PendingPanel(props) {
			const [snap, setSnap] = useState(null);
			const [err, setErr] = useState("");
			const [busy, setBusy] = useState("");
			const [note, setNote] = useState(null);       // 最近一次修复回执：{id, kind, text}
			const [patched, setPatched] = useState({});   // 409 返回的新 entry：id → entry
			const alive = useRef(true);
			const seq = useRef(0);   // 刷新序号：只认最后一次请求的结果，防两次刷新乱序覆盖

			const load = useCallback(async () => {
				const my = ++seq.current;
				try {
					// allowNotOk：有 blocker 时后端回 200 {ok:false, entries, counts}。
					// 不放行的话 api() 会把「有待处理项」当成请求失败，面板只剩错误行。
					const j = await api("/doctor", undefined, { allowNotOk: true });
					if (!alive.current || my !== seq.current) return;
					setSnap(j && typeof j === "object" ? j : {});
					setPatched({});
					setErr("");
				} catch (e) {
					if (!alive.current || my !== seq.current) return;
					setErr(String((e && e.message) || e));
				}
			}, []);

			// refreshKey 由状态条的「↻」递增，让一次刷新同时覆盖状态点与待处理清单
			useEffect(() => {
				alive.current = true;
				load();
				return () => { alive.current = false; };
			}, [load, props.refreshKey]);

			const fix = async (id) => {
				setBusy(id);
				setNote(null);
				const r = await postDoctorFix(id);
				const receipt = fixReceipt(r.status, r.data);
				setBusy("");
				setNote({ id: id, kind: receipt.kind, text: receipt.text });
				if (receipt.kind === "ok") {
					await load();
					if (props.onFixed) props.onFixed();
				} else if (receipt.entry) {
					const key = receipt.entry.id || id;
					setPatched((prev) => Object.assign({}, prev, { [key]: receipt.entry }));
				}
			};

			const raw = snap && Array.isArray(snap.entries)
				? snap.entries.filter((e) => e && typeof e === "object" && e.id)
				: [];
			const entries = raw.map((e) => (patched[e.id] ? patched[e.id] : e));
			const counts = { blocker: 0, warn: 0, info: 0 };
			for (const e of entries) counts[sevOf(e)] += 1;
			const fixable = snap && Array.isArray(snap.fixable) ? snap.fixable : [];
			const checkedAt = snap ? clockOf(snap.checkedAt) : "";
			const loading = !snap && !err;
			const state = err ? "error" : loading ? "loading" : entries.length ? "issues" : "clear";

			return h("section", Object.assign({
				className: "fy-pending" + (state === "clear" ? " fy-pending-calm" : ""),
				"data-doctor": state,
				"data-wb-group": "always",
				"data-bento": "full",
			}, spotlightProps()),
				h("div", { className: "fy-pending-head" },
					h("div", { className: "fy-pending-title" }, "待处理",
						entries.length
							? h("span", { className: "fy-pending-counts" },
								"阻断 " + counts.blocker + " · 注意 " + counts.warn + " · 提示 " + counts.info)
							: null),
					h("div", { className: "fy-pending-act" },
						checkedAt ? h("span", { className: "fy-pending-checked", title: "诊断清单的生成时间" }, "检查于 " + checkedAt) : null,
						h("button", {
							type: "button", className: "fy-btn fy-icon-btn", title: "重新检查", "aria-label": "重新检查待处理项",
							onClick: load,
						}, "↻"))),
				loading ? h("div", { className: "fy-pending-empty" }, "正在检查…") : null,
				err ? h("div", { className: "fy-pending-note err", role: "status" }, "待处理清单读取失败：" + err) : null,
				!loading && !err && entries.length === 0 ? h("div", { className: "fy-pending-ok" }, "一切正常") : null,
				entries.map((e) => {
					const sev = sevOf(e);
					const fx = e && e.fix && typeof e.fix === "object" ? e.fix : null;
					const canFix = !!(fx && (fx.kind === "auto" || fx.kind === "elevated") && fixable.indexOf(e.id) >= 0);
					const n = note && note.id === e.id ? note : null;
					return h("div", { className: "fy-pending-item", key: e.id, "data-id": e.id, "data-sev": sev },
						h("div", { className: "fy-pending-item-head" },
							h("span", { className: "fy-pending-sev sev-" + sev }, SEV_LABEL[sev]),
							h("span", { className: "fy-pending-item-title" }, String(e.title || e.id)),
							e.stale === true
								? h("span", { className: "fy-pending-stale", title: "这条来自落盘产物（如体检报告），不是此刻的探测结果；具体时间见说明" }, "落盘报告")
								: null,
							e.source ? h("span", { className: "fy-pending-src" }, String(e.source)) : null,
							canFix
								? h("button", {
									type: "button", className: "fy-btn fy-pending-fix", disabled: !!busy,
									title: String(fx.why || ""),
									onClick: () => fix(e.id),
								}, busy === e.id ? "修复中…" : String(fx.label || "一键修复"))
								: fx
									? h("span", { className: "fy-pending-manual", title: String(fx.why || "") }, "需手动：" + String(fx.label || "处理"))
									: null),
						e.detail ? h("div", { className: "fy-pending-detail" }, String(e.detail)) : null,
						n ? h("div", { className: "fy-pending-note " + n.kind, role: "status", "aria-live": "polite" }, n.text) : null);
				}),
				snap && Array.isArray(snap.probeErrors) && snap.probeErrors.length
					? h("div", {
						className: "fy-pending-probe-err",
						title: snap.probeErrors.map((p) => String((p && p.probe) || "?") + "：" + String((p && p.error) || "")).join("\n"),
					}, "有 " + snap.probeErrors.length + " 项诊断执行失败，清单可能不完整")
					: null);
		}

		// 测试注册表（见 00-shell.js）。
		__test.PendingPanel = PendingPanel;
		__test.postDoctorFix = postDoctorFix;
		__test.fixReceipt = fixReceipt;
		__test.sevOf = sevOf;

		// ===== QqCard =====
		// 通道卡：卡头 = 名称 + 状态点 + 启用开关槽(toggle) + 动作槽(action)；top = 卡体顶部槽（连接状态行等，由 FeiyuSection 传入）；QQ 主动搭话并入本卡
		function QqCard(props) {
			const { draft, setDraft, saveProactive } = props;
			const maxUnlimited = Number(draft.qqProactiveMax) === 0;

			return h(ChannelCard, { id: "fy-qq", title: "QQ", wbGroup: "channels", bento: "half", state: props.state || "off", toggle: props.toggle, action: props.action },
				props.top || null,
				h(Field, { label: "主动搭话" },
					h(Toggle, {
						on: draft.qqProactive,
						name: "qqProactive",
						label: "QQ 主动搭话",
						onChange: (v) => { setDraft(Object.assign({}, draft, { qqProactive: v })); saveProactive({ enabled: v }, v ? "主动搭话已开" : "主动搭话已关"); },
					})),
				h(NumberField, {
					label: "每日上限", suffix: "条/天", value: draft.qqProactiveMax, unlimited: maxUnlimited,
					onUnlimited: (v) => {
						const n = v ? 0 : 3;
						setDraft(Object.assign({}, draft, { qqProactiveMax: n }));
						saveProactive({ dailyMax: n }, "主动搭话日上限已保存");
					},
					onCommit: (n) => {
						const v = Math.max(0, n);
						setDraft(Object.assign({}, draft, { qqProactiveMax: v }));
						saveProactive({ dailyMax: v }, "主动搭话日上限已保存");
					},
				}),
				h(NumberField, {
					label: "最小间隔", suffix: "分钟", value: draft.qqProactiveGap, dflt: 150,
					onCommit: (n) => {
						const v = Math.max(1, n || 150);   // 落盘值；draft 同步成它，输入框不再显示 0 而实际存 150
						setDraft(Object.assign({}, draft, { qqProactiveGap: v }));
						saveProactive({ minGapMin: v }, "两次搭话最小间隔已保存");
					},
				}));
		}

		// ===== WechatCard =====
		// 通道卡（微信是 UI 自动化）：节奏档 / 合并窗口 / 上下文条数 / 智能判断
		function WechatCard(props) {
			const { draft, setDraft, save } = props;

			return h(ChannelCard, { id: "fy-wechat", title: "微信", wbGroup: "channels", bento: "half", state: props.state || "off", toggle: props.toggle, action: props.action },
				props.top || null,
				h(Field, { label: "节奏档位" },
					h(Segmented, {
						options: [
							{ value: "calm", label: "很慢" },
							{ value: "natural", label: "稳" },
							{ value: "fast", label: "快" },
							{ value: "off", label: "秒回", danger: true },
						],
						value: draft.wxRhythm,
						onChange: (v) => {
							setDraft(Object.assign({}, draft, { wxRhythm: v }));
							save({ wechat: { rhythm: v } }, "微信节奏已切到 " + v);
						},
					})),
				h(NumberField, {
					label: "合并窗口", suffix: "秒", value: draft.wxMerge, dflt: 3, min: 0,
					onCommit: (n) => {
						setDraft(Object.assign({}, draft, { wxMerge: n }));
						save({ wechat: { merge_window_sec: n } }, "合并窗口已保存");
					},
				}),
				h(NumberField, {
					label: "上下文条数", suffix: "条", value: draft.wxContext, dflt: 12, min: 0,
					onCommit: (n) => {
						setDraft(Object.assign({}, draft, { wxContext: n }));
						save({ wechat: { context_n: n } }, "上下文条数已保存");
					},
				}),
				h(Field, { label: "自己判断该不该接" },
					h(Toggle, {
						on: draft.wxSkip,
						name: "smart_skip",
						label: "微信 自己判断该不该接",
						onChange: (v) => {
							setDraft(Object.assign({}, draft, { wxSkip: v }));
							save({ wechat: { smart_skip: v } }, v ? "智能判断已开" : "每条都回");
						},
					})));
		}

		// 测试注册表（见 00-shell.js）。
		__test.QqCard = QqCard;
		__test.WechatCard = WechatCard;

		// ===== FreedomZone =====
		// part: "schedule"（作息，在「平台」分组）| "freedom"（完全自由总开关，整体放进红色 DangerZone）。
		// T10：自由上网 / 自我升级 / 人格进化 / 唱歌已移入「实验功能」区（66-pane-experimental.js），这里只剩总开关。
		function FreedomZone(props) {
			const { draft, setDraft, save, busy, setSvc, flash, commitNight, genReport, genReview, report } = props;
			const { commitProps } = useSave({ save: save });

			if (props.part === "schedule") {
				// 作息（B站和抖音共用的生物钟窗口）
				return h(Card, { id: "fy-card-schedule", title: "作息", wbGroup: "freedom", bento: "full" },
					h(Field, { label: "醒来窗口", htmlFor: "fy-night-start" },
						h("input", {
							id: "fy-night-start", className: "fy-input fy-w-sm", value: draft.nightStart, placeholder: "20:00",
							onChange: (e) => setDraft(Object.assign({}, draft, { nightStart: e.target.value })),
							onBlur: commitNight,
						}),
						h("span", { className: "fy-suffix" }, "→"),
						h("input", {
							id: "fy-night-end", className: "fy-input fy-w-sm", value: draft.nightEnd, placeholder: "24:00",
							"aria-label": "醒来窗口结束",
							onChange: (e) => setDraft(Object.assign({}, draft, { nightEnd: e.target.value })),
							onBlur: commitNight,
						})),
					h(Field, { label: "醒来次数", suffix: "次", htmlFor: "fy-night-wakes" },
						h("input", {
							id: "fy-night-wakes", className: "fy-input fy-w-sm", type: "number", min: 1, max: 5, value: draft.nightWakes,
							onChange: (e) => setDraft(Object.assign({}, draft, { nightWakes: e.target.value })),
							onBlur: commitNight,
						})),
					h(Field, { label: "观看日报", htmlFor: "fy-report-btn" },
						h("button", { id: "fy-report-btn", className: "fy-btn", disabled: busy === "report", onClick: genReport },
							busy === "report" ? "生成中…" : "生成今日日报")),
					h(Field, { label: "复盘日记", htmlFor: "fy-review-btn" },
						h("button", { id: "fy-review-btn", className: "fy-btn", disabled: busy === "review", onClick: genReview },
							busy === "review" ? "生成中…" : "写今日复盘")),
					report ? h("pre", { className: "fy-report" }, report) : null);
			}

			return h("section", Object.assign({
				className: "fy-card",
				id: "fy-card-freedom",
				"data-wb-group": "freedom",
				"data-bento": "half",
			}, spotlightProps()),
				h(DangerZone, { title: "完全自由" },
					// 完全自由（总开关）：自由上网进程 + B站自由刷自动拉起
					h(Field, { label: "完全自由" },
						h(Toggle, {
							danger: true,
							on: draft.freedomOn,
							name: "freedomOn",
							label: "完全自由",
							onChange: async (v) => {
								setDraft(Object.assign({}, draft, { freedomOn: v }));
								const ok = await save({ freedom: { enabled: v } }, v ? "完全自由已开：世界是她的了" : "完全自由已关");
								if (!ok) return;
								// 两个服务各自独立起停：以前第一个抛错就跳过第二个 → 配置已开、进程没起
								const errs = [];
								for (const body of [{ target: "web-roam", action: v ? "start" : "stop" },
									{ target: "free-roam", platform: "bilibili", action: v ? "start" : "stop" }]) {
									try {
										const r = await api("/services", { method: "POST", body: JSON.stringify(body) });
										setSvc(r.services || null);
									} catch (e) { errs.push(body.target + "：" + ((e && e.message) || e)); }
								}
								flash(errs.length ? "服务操作有失败：" + errs.join("；")
									: (v ? "已放她出去：自由上网+B站自由刷在跑，会话按她的意愿被唤醒" : "已收回：自由上网和 B站自由刷已停"), errs.length > 0);
							},
						}))));
		}

		// 测试注册表（见 00-shell.js）。
		__test.FreedomZone = FreedomZone;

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

		// ===== DouyinCard =====
		function DouyinCard(props) {
			const { draft, setDraft, save, busy, startWatch, restartService, toggleFreeRoam } = props;
			const set = (o) => setDraft(Object.assign({}, draft, o));

			// 抖音
			return h(ChannelCard, { id: "fy-ch-douyin", title: "抖音", wbGroup: "channels", bento: "half", state: props.state || "off", toggle: props.toggle, action: props.action },
				props.top || null,
				h(Field, { label: "自主观看" },
					h("button", { className: "fy-btn primary", disabled: busy === "watch", onClick: startWatch },
						busy === "watch" ? "启动中…" : "开始看（10 分钟）")),
				h(Field, { label: "静默模式" },
					h(Toggle, {
						on: draft.douyinSilent,
						name: "douyinSilent",
						label: "抖音 静默模式",
						onChange: (v) => {
							set({ douyinSilent: v });
							save({ douyin: { watch: { silent: v } } }, v ? "已开启静默：刷/看/分享都无头后台跑" : "已关闭静默（有头，可看操作过程）");
						},
					})),
				h(Field, { label: "分享给主人" },
					h(Toggle, {
						on: draft.douyinShare,
						name: "douyinShare",
						label: "抖音 分享给主人",
						onChange: (v) => {
							set({ douyinShare: v });
							save({ douyin: { shareToOwner: v } }, v ? "已开启：看到有意思的视频会抖音私信发你" : "已关闭分享给主人");
						},
					})),
				h(NumberField, {
					label: "分享上限", suffix: "条/天", value: draft.douyinShareDaily, min: 0, max: 50, dflt: 5,
					unlimited: isZeroNum(draft.douyinShareDaily),
					onUnlimited: (on) => { set({ douyinShareDaily: on ? 0 : 5 }); save({ douyin: { shareDaily: on ? 0 : 5 } }, "每天分享上限已保存"); },
					onCommit: (n) => { set({ douyinShareDaily: n }); save({ douyin: { shareDaily: n } }, "每天分享上限已保存"); },
				}),
				h(Field, { label: "自主评论" },
					h(Toggle, {
						on: draft.douyinAutoComment,
						name: "douyinAutoComment",
						label: "抖音 自主评论",
						onChange: (v) => {
							set({ douyinAutoComment: v });
							save({ douyin: { autoComment: v } }, v ? "已开启：刷到也会以自学习人格发评论" : "已关闭自主评论");
						},
					})),
				h(Field, { label: "私信陪聊" },
					h(Toggle, {
						on: draft.douyinDm,
						name: "douyinDm",
						label: "抖音 私信陪聊",
						onChange: (v) => {
							set({ douyinDm: v });
							save({ douyin: { dm: { enabled: v } } }, v ? "私信陪聊已开启" : "私信陪聊已关闭");
							restartService("douyin-dm", v ? "start" : "stop");
						},
					})),
				h(NumberField, {
					label: "每次条数", suffix: "条/轮", value: draft.douyinCount, min: 0, max: 5, dflt: 2,
					unlimited: isZeroNum(draft.douyinCount),
					onUnlimited: (on) => { set({ douyinCount: on ? 0 : 2 }); save({ douyin: { maxPerRun: on ? 0 : 2 } }, "抖音条数已保存"); },
					onCommit: (n) => { set({ douyinCount: n }); save({ douyin: { maxPerRun: n } }, "抖音条数已保存"); },
				}),
				h(Group, { sub: true, title: "自由刷", defaultOpen: true },
					h(FreeBrowse, { platform: "douyin", draft: draft, setDraft: setDraft, save: save, toggleFreeRoam: toggleFreeRoam })),
				h(DangerZone, { title: "风控风险" },
					h(Field, { label: "评论带 @" },
						h(Toggle, {
							danger: true,
							on: draft.douyinAt,
							name: "douyinAt",
							label: "抖音 评论带 @",
							onChange: (v) => {
								set({ douyinAt: v });
								save({ douyin: { atMention: v } }, v ? "已开启评论 @（风控风险高）" : "已关闭评论 @（推荐，防风控）");
							},
						}))));
		}

		// 测试注册表（见 00-shell.js）。
		__test.DouyinCard = DouyinCard;

		// ===== BiliCard =====
		// 活人感·写通道：on/max = draft 键；path/maxPath = 配置路径（bilibili.*）；dflt = 空值时默认额度，与改前一致
		const BILI_DYK = [
			{ label: "弹幕", on: "dykDanmaku", max: "dykDanmakuMax", suffix: "条/天", cap: 99, dflt: 5, path: ["danmaku", "enabled"], maxPath: ["danmaku", "dailyMax"], onMsg: "弹幕已开（看视频时会发）", offMsg: "弹幕已关", maxMsg: "弹幕日上限已保存" },
			{ label: "动态", on: "dykDyn", max: "dykDynMax", suffix: "条/天", cap: 99, dflt: 2, path: ["dynamic", "enabled"], maxPath: ["dynamic", "dailyMax"], onMsg: "动态已开（早晚各一条潜水日志）", offMsg: "动态已关", maxMsg: "动态日上限已保存" },
			{ label: "点赞", on: "dykLike", path: ["react", "like"], onMsg: "点赞已开（看过的视频顺手点）", offMsg: "点赞已关" },
			{ label: "投币", on: "dykCoin", max: "dykCoinMax", suffix: "枚/天", cap: 99, dflt: 1, danger: true, path: ["react", "coin"], maxPath: ["react", "coinDaily"], onMsg: "投币已开（评分≥17 才投）", offMsg: "投币已关", maxMsg: "投币日上限已保存" },
			{ label: "图片评论", on: "dykImg", max: "dykImgMax", suffix: "条/天", cap: 99, dflt: 2, path: ["imageComment", "enabled"], maxPath: ["imageComment", "dailyMax"], onMsg: "图片评论已开（贴纸→B站图床）", offMsg: "图片评论已关", maxMsg: "图片评论日上限已保存" },
			{ label: "回评论", on: "dykReplies", max: "dykRepliesMax", suffix: "条/天", cap: 999, dflt: 10, path: ["replies", "enabled"], maxPath: ["replies", "dailyMax"], onMsg: "回评论已开（有人回我就接话）", offMsg: "回评论已关", maxMsg: "回评日上限已保存" },
			{ label: "鱼圈社交", on: "dykFish", path: ["fishCircle", "enabled"], onMsg: "鱼圈已开（选题混入大肥鱼相关视频）", offMsg: "鱼圈已关" },
			{ label: "关注UP", on: "dykFollow", path: ["follow", "enabled"], onMsg: "关注已开（好UP自己关注）", offMsg: "关注已关" },
		];
		function biliPatch(pathArr, v) {
			let o = v;
			for (let i = pathArr.length - 1; i >= 0; i--) o = { [pathArr[i]]: o };
			return { bilibili: o };
		}
		function BiliCard(props) {
			const { draft, setDraft, save, busy, startBiliWatch, toggleFreeRoam } = props;
			const set = (o) => setDraft(Object.assign({}, draft, o));

			// B站
			return h(ChannelCard, { id: "fy-ch-bili", title: "B站", wbGroup: "channels", bento: "half", state: props.state || "off", toggle: props.toggle, action: props.action },
				props.top || null,
				h(Field, { label: "分享（@ 你）" },
					h(Toggle, {
						on: draft.shareOn,
						name: "share",
						label: "B站 分享（@ 你）",
						onChange: (v) => {
							set({ shareOn: v });
							save({ share: { enabled: v } }, v ? "分享已开启" : "分享已关闭");
						},
					})),
				h(NumberField, {
					label: "最低分", suffix: "分", value: draft.shareMinScore, min: 0, max: 20,
					onCommit: (n) => { set({ shareMinScore: n }); save({ share: { minScore: n } }, "分享门槛已保存"); },
				}),
				h(NumberField, {
					label: "每天分享上限", suffix: "次/天", value: draft.shareDaily, min: 0, max: 10, dflt: 0,
					unlimited: isZeroNum(draft.shareDaily),
					onUnlimited: (on) => { set({ shareDaily: on ? 0 : 3 }); save({ quota: { shareDaily: on ? 0 : 3 } }, "分享上限已保存"); },
					onCommit: (n) => { set({ shareDaily: n }); save({ quota: { shareDaily: n } }, "分享上限已保存"); },
				}),
				h(Field, { label: "静默自助刷" },
					h("button", { className: "fy-btn", disabled: busy === "biliwatch", onClick: startBiliWatch },
						busy === "biliwatch" ? "启动中…" : "静默刷一轮")),
				h(Group, { sub: true, title: "自由刷", defaultOpen: true },
					h(FreeBrowse, { platform: "bili", draft: draft, setDraft: setDraft, save: save, toggleFreeRoam: toggleFreeRoam })),
				h(DangerZone, { title: "活人感 · 写通道" },
					BILI_DYK.map((d) => {
						const toggle = (v) => {
							set({ [d.on]: v });
							save(biliPatch(d.path, v), v ? d.onMsg : d.offMsg);
						};
						if (!d.max) {
							return h(Field, { key: d.on, label: d.label },
								h(Toggle, { on: draft[d.on], name: d.on, label: d.label, danger: d.danger, onChange: toggle }));
						}
						return h(QuotaRow, {
							key: d.on, label: d.label, toggleLabel: d.on, on: draft[d.on], danger: d.danger, onToggle: toggle,
							value: draft[d.max], suffix: d.suffix, max: d.cap, dflt: d.dflt,
							onCommit: (n) => { set({ [d.max]: n }); save(biliPatch(d.maxPath, n), d.maxMsg); },
						});
					})));
		}

		// 测试注册表（见 00-shell.js）。
		__test.BiliCard = BiliCard;

		// ===== FeiyuSection =====
		// ── 主面板 ────────────────────────────────────────────────────────────
		// 配置 → 草稿（纯函数，模块级：面板初始化与测试共用同一份映射）
		const toDraft = (c) => {
			const n = (c.night && c.night.windows && c.night.windows[0]) || {};
			return {
				ownerQQ: (c.owner && c.owner.qq) || "",
				ownerMid: (c.owner && c.owner.mid) || "",
				ownerName: (c.owner && c.owner.name) || "",
				ownerWechat: (c.owner && c.owner.wechat) || "",
				douyinOwner: (c.douyin && c.douyin.owner && c.douyin.owner.name) || "",
				nightStart: n.start || "20:00",
				nightEnd: n.end || "24:00",
				nightWakes: (n.wakes != null) ? n.wakes : 1,
				shareDaily: (c.quota && c.quota.shareDaily != null) ? c.quota.shareDaily : 3,
				shareOn: !!(c.share && c.share.enabled),
				shareMinScore: (c.share && c.share.minScore != null) ? c.share.minScore : 13,
				douyinCount: (c.douyin && c.douyin.maxPerRun != null) ? c.douyin.maxPerRun : 2,
				douyinShareDaily: (c.douyin && c.douyin.shareDaily != null) ? c.douyin.shareDaily : 5,
				douyinAt: !!(c.douyin && c.douyin.atMention),
				douyinShare: !!(c.douyin && c.douyin.shareToOwner),
				douyinAutoComment: !!(c.douyin && c.douyin.autoComment),
				douyinDm: !!(c.douyin && c.douyin.dm && c.douyin.dm.enabled),
				douyinSilent: !!(c.douyin && c.douyin.watch && c.douyin.watch.silent),
				douyinFreeRoam: !!(c.douyin && c.douyin.freeRoam && c.douyin.freeRoam.enabled),
				douyinUnlimited: (c.douyin && c.douyin.freeRoam && c.douyin.freeRoam.unlimited) !== false,
				douyinMaxVideos: (c.douyin && c.douyin.freeRoam && c.douyin.freeRoam.maxVideos) || 0,
				douyinMaxMinutes: (c.douyin && c.douyin.freeRoam && c.douyin.freeRoam.maxMinutes) || 0,
				biliFreeRoam: !!(c.bilibili && c.bilibili.freeRoam && c.bilibili.freeRoam.enabled),
				biliUnlimited: (c.bilibili && c.bilibili.freeRoam && c.bilibili.freeRoam.unlimited) !== false,
				biliMaxVideos: (c.bilibili && c.bilibili.freeRoam && c.bilibili.freeRoam.maxVideos) || 0,
				biliMaxMinutes: (c.bilibili && c.bilibili.freeRoam && c.bilibili.freeRoam.maxMinutes) || 0,
				dykDanmaku: !!(c.bilibili && c.bilibili.danmaku && c.bilibili.danmaku.enabled),
				dykDanmakuMax: (c.bilibili && c.bilibili.danmaku && c.bilibili.danmaku.dailyMax != null) ? c.bilibili.danmaku.dailyMax : 5,
				dykDyn: !!(c.bilibili && c.bilibili.dynamic && c.bilibili.dynamic.enabled),
				dykDynMax: (c.bilibili && c.bilibili.dynamic && c.bilibili.dynamic.dailyMax != null) ? c.bilibili.dynamic.dailyMax : 2,
				dykLike: !!(c.bilibili && c.bilibili.react && c.bilibili.react.like),
				dykCoin: !!(c.bilibili && c.bilibili.react && c.bilibili.react.coin),
				dykCoinMax: (c.bilibili && c.bilibili.react && c.bilibili.react.coinDaily != null) ? c.bilibili.react.coinDaily : 1,
				dykImg: !!(c.bilibili && c.bilibili.imageComment && c.bilibili.imageComment.enabled),
				dykImgMax: (c.bilibili && c.bilibili.imageComment && c.bilibili.imageComment.dailyMax != null) ? c.bilibili.imageComment.dailyMax : 2,
				dykReplies: !!(c.bilibili && c.bilibili.replies && c.bilibili.replies.enabled),
				dykRepliesMax: (c.bilibili && c.bilibili.replies && c.bilibili.replies.dailyMax != null) ? c.bilibili.replies.dailyMax : 10,
				dykFish: !!(c.bilibili && c.bilibili.fishCircle && c.bilibili.fishCircle.enabled),
				dykFollow: !!(c.bilibili && c.bilibili.follow && c.bilibili.follow.enabled),
				voiceChance: (c.qq && c.qq.voice_chance != null) ? c.qq.voice_chance : 0.15,   // 跟 config.mjs 默认值一致（以前显示 0）
				stickerChance: (c.qq && c.qq.stickerChance != null) ? c.qq.stickerChance : 0.5,
				qqProactive: !!(c.qq && c.qq.proactive && c.qq.proactive.enabled),
				qqProactiveMax: (c.qq && c.qq.proactive && c.qq.proactive.dailyMax != null) ? c.qq.proactive.dailyMax : 3,
				qqProactiveGap: (c.qq && c.qq.proactive && c.qq.proactive.minGapMin != null) ? c.qq.proactive.minGapMin : 150,
				aiSticker: (c.imageGen && c.imageGen.enabled) !== false,
				webRoam: !!(c.web && c.web.roam && c.web.roam.enabled),
				webRestMin: (c.web && c.web.roam && c.web.roam.restMin != null) ? c.web.roam.restMin : 2,
				webSelfUp: !!(c.web && c.web.selfUpgrade && c.web.selfUpgrade.enabled),
				singOn: !!(c.qq && c.qq.sing === true),
				evoOn: !!(c.personality && c.personality.evolve && c.personality.evolve.enabled),
				evoDays: (c.personality && c.personality.evolve && c.personality.evolve.days != null) ? c.personality.evolve.days : 2,
				freedomOn: !!(c.freedom && c.freedom.enabled),
				voicePath: (c.voice && c.voice.ref_audio_path) || "",
				// 大脑：后端 /config 对 llm 段脱敏（删 api_key、加 hasKey），明文永不回显
				llmBaseUrl: (c.llm && c.llm.base_url) || "",
				llmModel: (c.llm && c.llm.model) || "",
				llmKey: "",
				wxRhythm: (c.wechat && c.wechat.rhythm) || "fast",
				wxMerge: (c.wechat && c.wechat.merge_window_sec != null) ? c.wechat.merge_window_sec : 3,
				wxContext: (c.wechat && c.wechat.context_n != null) ? c.wechat.context_n : 12,
				wxSkip: !(c.wechat && c.wechat.smart_skip === false),
			};
		};

		// 工作台分类坞元数据（顺序固定：全部 / 通道 / 核心 / 自由与作息）
		const WB_CATS = [
			{ id: "all", label: "全部" },
			{ id: "channels", label: "通道", count: 5 },
			{ id: "core", label: "核心", count: 4 },
			{ id: "freedom", label: "自由与作息", count: 3 },
		];
		const WB_CH_STATE_LABEL = { ok: "正常", warn: "注意", off: "异常", unknown: "未检测" };

		function FeiyuSection() {
			useStyles();

			const [cfg, setCfg] = useState(null);
			const [draft, setDraft] = useState(null);
			const [voices, setVoices] = useState([]);
			const [cfgPath, setCfgPath] = useState("");
			const [persona, setPersona] = useState("");
			const [status, setStatus] = useState(null);
			const [svc, setSvc] = useState(null);
			const [selftest, setSelftest] = useState(null);
			const [doctorKey, setDoctorKey] = useState(0);   // 递增时待处理面板重读 /api/doctor
			const [softErr, setSoftErr] = useState({});   // /status、/services 读失败的原因（状态条上的红点 + title），不再弹带「点刷新」的 toast
			const [loading, setLoading] = useState(true);
			const [busy, setBusy] = useState("");
			const [platBusy, setPlatBusy] = useState({});   // 平台开关请求中：key → true（该开关禁用，防连点）
			const [error, setError] = useState("");
			// 配置文件损坏（后端 GET /config 回 200 {ok:false, code:'E_CONFIG_CORRUPT'}）：
			// 存下来渲染「从备份恢复」入口，而不是落进 catch 显示一句「载入失败」。
			const [corrupt, setCorrupt] = useState(null);
			const [notice, setNotice] = useState(null);
			const [report, setReport] = useState("");
			const [wbCat, setWbCat] = useState("all");
			const [cmdOpen, setCmdOpen] = useState(false);
			const [wizardOpenSeq, setWizardOpenSeq] = useState(0);
			const timer = useRef(0);
			const locateTimer = useRef(0);
			const locateRaf = useRef(0);
			const locateEl = useRef(null);
			const cfgRef = useRef(null);   // 最近一次成功落盘的配置（保存失败时草稿回滚到它）
			const cx = useConnections();

			const flash = useCallback((msg, isErr) => {
				setNotice({ msg: msg, err: !!isErr });
				clearTimeout(timer.current);
				timer.current = setTimeout(() => setNotice(null), 2600);
			}, []);

			// proactive 保存：宿主侧 /api/config 是**深合并**（lib/index.js deepMerge），
			// 只发自己那一个字段就够了。以前这里维护"完整 proactive 镜像"全量发，
			// 结果面板开着旧值时会把别处刚改的值冲回去（10-25 20:37 实测：minGapMin 25 被改回 10）。

			// 软数据读取：失败重试一次，还失败就亮出来。key 非空 = 记进状态条的错误点；否则 toast（不再提及不存在的按钮）
			const soft = (path, set, label, key) => {
				const once = (left) => api(path).then((r) => {
					set(r);
					if (key) setSoftErr((prev) => { if (!prev[key]) return prev; const n = Object.assign({}, prev); delete n[key]; return n; });
				}).catch((e) => {
					if (left > 0) { setTimeout(() => once(left - 1), 1500); return; }
					const text = label + "读取失败：" + ((e && e.message) || e);
					if (key) setSoftErr((prev) => Object.assign({}, prev, { [key]: text }));
					else flash(text, true);
				});
				once(1);
			};
			// 状态条「刷新」：重读 /status、/services、/connections（不动配置草稿）
			const loadLive = () => {
				soft("/status", setStatus, "运行状态", "status");
				soft("/services", (r) => setSvc(r.services || null), "服务", "services");
				cx.load();
			};
			// 首屏刷新：状态点 + 待处理清单一起重读（待处理面板自己也有「↻」）
			const refreshAll = () => {
				loadLive();
				setDoctorKey((k) => k + 1);
			};

			const load = useCallback(async () => {
				setLoading(true);
				setError("");
				try {
					// allowNotOk：坏配置时后端回 200 {ok:false, code:'E_CONFIG_CORRUPT', bakAvailable}。
					// 不放行的话 api() 会直接 throw，面板就只剩一句「载入失败」，渲染不出修复入口（T04）。
					const j = await api("/config", undefined, { allowNotOk: true });
					if (j && j.ok === false) {
						setCorrupt({
							code: j.code || "E_CONFIG_CORRUPT",
							error: j.error || "配置文件损坏",
							configPath: j.configPath || "",
							bakAvailable: !!j.bakAvailable,
						});
						setLoading(false);
						return;
					}
					setCorrupt(null);
					const c = j.config || {};
					cfgRef.current = c;
					setCfg(c);
					setDraft(toDraft(c));
					setVoices(j.voices || []);
					setCfgPath(j.configPath || "");
				} catch (e) {
					setError(String((e && e.message) || e));
					setLoading(false);
					return;
				}
				setLoading(false);
				// 角色设定/状态/服务是"软数据"：读失败不该挡住面板，但也不能静默 ——
				// 以前是 .catch(() => {})，宿主刚重启时这一下读失败，面板就永远显示"还没读到"，
				// 主人只能猜她到底在干嘛（10-25 实锤）。现在失败重试一次，还失败就亮出来。
				soft("/persona", (r) => setPersona(r.text || ""), "角色设定");
				loadLive();
			}, []);

			useEffect(() => { load(); }, [load]);

			// 全局 Ctrl+K / ⌘K 快捷键与卸载清理（宿主最小桩下安全守卫 window.addEventListener）
			useEffect(() => {
				const onKeyDown = (e) => {
					if (!e || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
					if (!cfgRef.current) return;
					if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || "").toLowerCase() === "k") {
						if (typeof e.preventDefault === "function") e.preventDefault();
						setCmdOpen((v) => !v);
					}
				};
				if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
					window.addEventListener("keydown", onKeyDown);
				}
				return () => {
					if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
						window.removeEventListener("keydown", onKeyDown);
					}
					clearTimeout(locateTimer.current);
					locateTimer.current = 0;
					if (locateRaf.current && typeof cancelAnimationFrame === "function") {
						try { cancelAnimationFrame(locateRaf.current); } catch {}
						locateRaf.current = 0;
					}
					if (locateEl.current && locateEl.current.classList && typeof locateEl.current.classList.remove === "function") {
						locateEl.current.classList.remove("fy-card-locate");
					}
					locateEl.current = null;
				};
			}, []);

			const closeCmd = useCallback(() => setCmdOpen(false), []);

			// 命令舱卡片定位：始终先切回「全部」视图（防止目标卡被分类过滤隐藏），再平滑滚入并脉冲高亮 1.4s
			const jumpToCard = useCallback((id) => {
				setWbCat("all");
				const focusEl = () => {
					if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
					const el = document.getElementById(id);
					if (!el) return;
					if (typeof el.scrollIntoView === "function") {
						try { el.scrollIntoView({ behavior: "smooth", block: "center" }); }
						catch { try { el.scrollIntoView(); } catch {} }
					}
					if (locateEl.current && locateEl.current !== el && locateEl.current.classList && typeof locateEl.current.classList.remove === "function") {
						locateEl.current.classList.remove("fy-card-locate");
					}
					clearTimeout(locateTimer.current);
					if (el.classList && typeof el.classList.add === "function") {
						if (typeof el.classList.remove === "function") el.classList.remove("fy-card-locate");
						if (typeof el.offsetWidth === "number") void el.offsetWidth;
						el.classList.add("fy-card-locate");
						locateEl.current = el;
						locateTimer.current = setTimeout(() => {
							if (el.classList && typeof el.classList.remove === "function") el.classList.remove("fy-card-locate");
							if (locateEl.current === el) locateEl.current = null;
							locateTimer.current = 0;
						}, 1400);
					}
				};
				if (locateRaf.current && typeof cancelAnimationFrame === "function") {
					try { cancelAnimationFrame(locateRaf.current); } catch {}
					locateRaf.current = 0;
				}
				if (typeof requestAnimationFrame === "function") {
					locateRaf.current = requestAnimationFrame(() => {
						locateRaf.current = 0;
						focusEl();
					});
				} else {
					focusEl();
				}
			}, []);

			// 一键修复：从 .bak 恢复 → 重新载入。失败（没有备份 / 备份也坏）如实显示，不假装成功。
			const repairConfig = useCallback(async () => {
				setBusy("repair");
				try {
					await api("/config/repair", { method: "POST" });
					flash("已从备份恢复配置");
					setCorrupt(null);
					await load();
				} catch (e) {
					flash("恢复失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [flash, load]);

			// 向导保存的配置字段（主人 QQ / esp32.publicHost）并进父状态：
			// 只合并向导写过的键，不整页 load()，避免冲掉主人正在其它卡片里编辑的草稿。
			const wizardSaved = (patch) => {
				if (!patch || typeof patch !== "object") return;
				setCfg((prev) => {
					const next = section(prev || {}, patch);
					cfgRef.current = next;
					return next;
				});
				setDraft((prev) => {
					const next = Object.assign({}, prev || {});
					if (patch.owner && patch.owner.qq !== undefined) next.ownerQQ = String(patch.owner.qq || "");
					return next;
				});
			};
			// 向导里的修复成功后：刷新状态点/服务；配置类修复（config.*）要重读配置。
			const wizardFixed = (id) => {
				loadLive();
				if (String(id || "").indexOf("config.") === 0) load();
			};

			const save = useCallback(async (patch, msg) => {
				try {
					await api("/config", { method: "POST", body: JSON.stringify(patch) });
					setCfg((prev) => {
						const next = Object.assign({}, prev || {});
						for (const k of Object.keys(patch)) next[k] = section(prev && prev[k], patch[k]);
						cfgRef.current = next;
						return next;
					});
					flash(msg || "已保存");
					return true;
				} catch (e) {
					// 保存失败要把草稿退回盘上的值：草稿留着没落盘的错值，主人会以为已经生效了。
					// 只回滚这份 patch 真正影响的字段（把 patch 合进 cfg 后 toDraft 变了的那些），
					// 不碰别的字段 —— 否则会把主人正在输入的内容一起抹掉。
					try {
						const before = toDraft(cfgRef.current || {});
						const after = toDraft(section(cfgRef.current || {}, patch));
						const keys = Object.keys(before).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
						if (keys.length) {
							setDraft((prev) => {
								const next = Object.assign({}, prev || {});
								for (const k of keys) next[k] = before[k];
								return next;
							});
						}
					} catch {}
					flash("保存失败：" + ((e && e.message) || e), true);
					return false;
				}
			}, [flash]);

			// 主动搭话专用保存：把单字段补丁并进完整 proactive 镜像再全量发（防字段被浅合并冲掉）
			const saveProactive = useCallback(async (patch, msg) => save({ qq: { proactive: patch } }, msg), [save]);

			// LLM Key 单独保存：明文只上行一次，成功后镜像里只留 hasKey，绝不进 DOM/状态
			const saveLlmKey = useCallback(async () => {
				const key = String(draft.llmKey || "").trim();
				if (!key) { flash("Key 留空表示保持不变", true); return; }
				setBusy("llmkey");
				try {
					await api("/config", { method: "POST", body: JSON.stringify({ llm: { api_key: key } }) });
					setCfg((prev) => {
						const next = Object.assign({}, prev || {});
						next.llm = Object.assign({}, (prev && prev.llm) || {}, { hasKey: true });
						cfgRef.current = next;
						return next;
					});
					setDraft((prev) => Object.assign({}, prev, { llmKey: "" }));
					flash("LLM Key 已保存（下次对话生效）");
				} catch (e) {
					flash("保存失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [draft, flash]);

			const genReport = useCallback(async () => {
				setBusy("report");
				try {
					const r = await api("/report", { method: "POST", body: JSON.stringify({ days: 1 }) });
					if (r.ok) { setReport(r.markdown || ""); flash("日报已生成：" + (r.path || "")); }
					else flash((r.errors || []).join("；") || "生成失败", true);
				} catch (e) {
					flash("生成日报失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [flash]);

			const startWatch = useCallback(async () => {
				setBusy("watch");
				try {
					const r = await api("/watch", { method: "POST", body: JSON.stringify({ duration: 10, max: 3 }) });
					flash(r.ok ? (r.note || "自主观看已开始") : (r.errors || []).join("；") || "启动失败", !r.ok);
				} catch (e) {
					flash("启动自主观看失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [flash]);

			const genReview = useCallback(async () => {
				setBusy("review");
				try {
					const r = await api("/review", { method: "POST", body: JSON.stringify({ days: 1 }) });
					if (r.ok) { setReport(r.text || ""); flash("复盘已写进私人日记"); }
					else flash((r.errors || []).join("；") || "复盘失败", true);
				} catch (e) {
					flash("复盘失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [flash]);

			const startBiliWatch = useCallback(async () => {
				setBusy("biliwatch");
				try {
					const r = await api("/bili-watch", { method: "POST", body: JSON.stringify({ max: 2 }) });
					flash(r.ok ? (r.note || "B站静默刷已开始") : (r.errors || []).join("；") || "启动失败", !r.ok);
				} catch (e) {
					flash("启动 B站静默刷失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [flash]);

			const toggleFreeRoam = useCallback(async (platform, on) => {
				setBusy("freeroam:" + platform);
				try {
					const r = await api("/services", { method: "POST", body: JSON.stringify({ target: "free-roam", platform: platform, action: on ? "start" : "stop" }) });
					setSvc(r.services || null);
					if (r.ok) flash(on ? (platform === "douyin" ? "抖音自由刷已启动（大肥鱼自己去逛了）" : "B站自由刷已启动（大肥鱼自己去逛了）") : "自由刷已停止");
					else flash((r.errors || []).join("；") || "操作失败", true);
				} catch (e) {
					flash("自由刷操作失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [flash]);

			const restartService = useCallback(async (target, action) => {
				setBusy("svc:" + target);
				try {
					const r = await api("/services", { method: "POST", body: JSON.stringify({ target: target, action: action }) });
					setSvc(r.services || null);
					if (r.ok) flash(target === "wechat" ? "微信服务已就绪" : "QQ 服务已就绪");
					else flash((r.errors || []).join("；") || "服务启动失败", true);
				} catch (e) {
					flash("服务操作失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [flash]);

			// 平台开关：只发一次 POST /platforms，用响应里的 platforms / services 覆盖本地状态。
			// 开关即持久（写盘由后端负责）；请求期间锁住该开关防连点，请求失败回滚到点击前的显示值。
			// 返回 {ok, errors?, error?}：向导第 4 步要据此判断启用是否成功（普通开关忽略返回值）。
			const togglePlatform = useCallback(async (key, on) => {
				const label = (PLATFORMS.find((p) => p[0] === key) || [key, key])[1];
				const prevOn = !(cfg && cfg.platforms && cfg.platforms[key] === false);
				setPlatBusy((m) => Object.assign({}, m, { [key]: true }));
				setCfg((prev) => {
					const next = Object.assign({}, prev || {}, {
						platforms: Object.assign({}, (prev && prev.platforms) || {}, { [key]: on }),
					});
					cfgRef.current = next;
					return next;
				});
				try {
					const r = await api("/platforms", { method: "POST", body: JSON.stringify({ key: key, on: on }) });
					if (r && r.platforms && typeof r.platforms === "object") {
						setCfg((prev) => {
							const next = Object.assign({}, prev || {}, {
								platforms: Object.assign({}, (prev && prev.platforms) || {}, r.platforms),
							});
							cfgRef.current = next;
							return next;
						});
					}
					if (r && r.services && typeof r.services === "object") setSvc(r.services);
					// ok:true 但拉起失败时原因在 errors（开关本身仍算成功，看门狗会退避重试）
					const errs = r && Array.isArray(r.errors) ? r.errors.filter(Boolean) : [];
					flash((on ? "已开启：" : "已关闭：") + label + (errs.length ? "（" + errs.join("；") + "）" : ""), errs.length > 0);
					return { ok: true, errors: errs };
				} catch (e) {
					setCfg((prev) => {
						const next = Object.assign({}, prev || {}, {
							platforms: Object.assign({}, (prev && prev.platforms) || {}, { [key]: prevOn }),
						});
						cfgRef.current = next;
						return next;
					});
					flash((on ? "开启失败：" : "关闭失败：") + label + "：" + ((e && e.message) || e), true);
					return { ok: false, error: String((e && e.message) || e) };
				} finally {
					setPlatBusy((m) => { const n = Object.assign({}, m); delete n[key]; return n; });
				}
			}, [cfg, flash]);

			const commitNight = useCallback(() => {
				const start = String(draft.nightStart || "").trim() || "20:00";
				const end = String(draft.nightEnd || "").trim() || "24:00";
				const wakes = Math.max(1, Math.min(12, Number(draft.nightWakes) || 1));   // 后端 night-plan 上限是 12，以前夹到 5
				// 只改第一个窗口：以前整组替换成单元素，多窗口配置一编辑就丢
				const wins = ((cfg && cfg.night && Array.isArray(cfg.night.windows)) ? cfg.night.windows : []).slice();
				const first = Object.assign({}, wins[0] || {}, { start: start, end: end, wakes: wakes });
				wins[0] = first;
				save({ night: { windows: wins } },
					"作息已保存：" + start + " → " + end + "，醒 " + wakes + " 次");
			}, [cfg, draft, save]);

			const startNapcat = useCallback(async () => {
				setBusy("svc:napcat");
				try {
					const r = await api("/services", { method: "POST", body: JSON.stringify({ target: "napcat", action: "install" }) });
					flash(r.ok ? (r.note || "已请求启动 QQ 网关，请在 UAC 窗口点「是」") : (r.errors || []).join("；") || "启动失败", !r.ok);
					if (r.ok) setTimeout(load, 8000);
				} catch (e) {
					flash("启动 QQ 网关失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [flash]);

			const runSelftest = useCallback(async () => {
				setBusy("selftest");
				setSelftest(null);
				try {
					const r = await api("/selftest", { method: "POST" }, { allowNotOk: true });   // 有红项时 ok=false 但 items 才是内容，不能当请求失败丢掉
					setSelftest(r);
					flash(r.ok ? "体检通过 ✓" : "体检有红项，看下面明细", !r.ok);
				} catch (e) {
					flash("体检失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [flash]);

			const testVoice = useCallback(async () => {
				setBusy("voice");
				try {
					await api("/voice-test", { method: "POST", body: JSON.stringify({ ref_audio_path: draft.voicePath || "" }) });
					flash("合成完成，已发到你 QQ（看手机）");
				} catch (e) {
					flash("试听失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [draft, flash]);

			const savePersona = useCallback(async () => {
				setBusy("persona");
				try {
					await api("/persona", { method: "POST", body: JSON.stringify({ text: persona }) });
					flash("角色设定已保存，她下次醒来就照这个活");
				} catch (e) {
					flash("保存失败：" + ((e && e.message) || e), true);
				} finally { setBusy(""); }
			}, [persona, flash]);

			if (loading && !cfg) {
				return h("div", { className: "fy-panel" }, h("div", { className: "fy-notice" }, "读取大肥鱼配置…"));
			}

			// 坏配置：不是「载入失败」（请求是成功的），而是盘上的配置坏了。
			// 有 .bak 就给一键恢复；没有就如实说清楚要手动修哪个文件 —— 绝不显示一份空配置让人误以为全丢了。
			if (corrupt && !cfg) {
				// 坏 JSON 与「读盘失败」（权限等）分开说：修复方式不一样，混成一句会让主人白点恢复。
				const isBroken = corrupt.code === "E_CONFIG_CORRUPT";
				return h("div", { className: "fy-panel", "data-corrupt": corrupt.code },
					h("div", { className: "fy-notice err" }, (isBroken ? "配置文件损坏：" : "配置读不出来：") + corrupt.error),
					h("div", { className: "fy-notice" },
						"文件：" + (corrupt.configPath || "~/.dsh/feiyu.config.json") +
						(corrupt.bakAvailable ? "。有上一份合法备份可以恢复。" : "。没有可用的备份，需要手动修好这个文件。")),
					h("div", { className: "fy-row" },
						h("button", {
							className: "fy-btn primary",
							disabled: !!busy || !corrupt.bakAvailable,
							onClick: repairConfig,
						}, busy === "repair" ? "恢复中…" : "从备份恢复"),
						h("button", { className: "fy-btn", onClick: load }, "重新读取")));
			}

			if (error && !cfg) {
				return h("div", { className: "fy-panel" },
					h("div", { className: "fy-notice err" }, "载入失败：" + error),
					h("div", { className: "fy-notice" },
						"确认插件已在 DSH 里加载（宿主半边 dsh-feiyu 活着），然后点这里重试。"),
					h("div", { className: "fy-row" }, h("button", { className: "fy-btn primary", onClick: load }, "重试")));
			}

			const platforms = (cfg && cfg.platforms) || {};
			// 平台开关：放进各通道卡头；开关即持久，点一下只发一次 POST /platforms（请求中该开关禁用）
			const platToggle = (key) => {
				const p = PLATFORMS.find((x) => x[0] === key) || [key, key];
				return h(Toggle, {
					on: platforms[key] !== false,
					label: p[1],
					disabled: !!platBusy[key],
					onChange: (v) => togglePlatform(key, v),
				});
			};
			const chState = (id) => connRow(cx, id).state;
			const chAction = (id) => h(ChannelAction, { id: id, cx: cx, busy: busy, status: status, startNapcat: startNapcat, restartService: restartService });
			const chTop = (id) => h(ConnTop, { id: id, cx: cx, svc: svc });

			const connRows = deriveConnections(cx.raw || {}, platforms);
			const channelAlerts = connRows.filter((r) => r.state === "off" || r.state === "warn").length;
			const chBadge = (id) => {
				const row = connRows.find((x) => x.id === id);
				return row ? (WB_CH_STATE_LABEL[row.state] || "未检测") : "未检测";
			};
			const curDry = status ? !!status.dryRun : null;
			const nextDry = curDry === true ? false : true;

			const workbenchCommands = [
				// 通道卡片跳转
				{ id: "jump-bili", title: "前往 B站 通道", group: "通道", keywords: ["b站", "bilibili", "bili", "弹幕", "动态", "cookie", "自由刷"], badge: chBadge("bilibili"), run: () => jumpToCard("fy-ch-bili") },
				{ id: "jump-douyin", title: "前往 抖音 通道", group: "通道", keywords: ["抖音", "douyin", "dy", "扫码", "私信", "观看", "自由刷"], badge: chBadge("douyin"), run: () => jumpToCard("fy-ch-douyin") },
				{ id: "jump-qq", title: "前往 QQ 通道", group: "通道", keywords: ["qq", "napcat", "网关", "主动搭话", "二维码"], badge: chBadge("qq"), run: () => jumpToCard("fy-qq") },
				{ id: "jump-wechat", title: "前往 微信 通道", group: "通道", keywords: ["微信", "wechat", "wx", "节奏", "合并窗口"], badge: chBadge("wechat"), run: () => jumpToCard("fy-wechat") },
				{ id: "jump-esp32", title: "前往 小智 ESP32 通道", group: "通道", keywords: ["esp32", "小智", "硬件", "ota", "白名单", "形象包", "asr", "tts"], badge: chBadge("esp32"), run: () => jumpToCard("fy-esp32") },
				// 核心卡片跳转
				{ id: "jump-owner", title: "前往 主人 资料", group: "核心", keywords: ["主人", "owner", "qq号", "称呼", "mid", "wxid", "抖音昵称"], run: () => jumpToCard("fy-card-owner") },
				{ id: "jump-llm", title: "前往 大脑（LLM）", group: "核心", keywords: ["大脑", "llm", "api", "key", "deepseek", "模型", "接口地址"], run: () => jumpToCard("fy-card-llm") },
				{ id: "jump-voice", title: "前往 音色与表情包", group: "核心", keywords: ["音色", "语音", "voice", "sovits", "表情包", "贴纸", "试听"], run: () => jumpToCard("fy-card-voice") },
				{ id: "jump-persona", title: "前往 角色设定", group: "核心", keywords: ["角色设定", "persona", "人设", "性格"], run: () => jumpToCard("fy-card-persona") },
				// 自由与作息跳转
				{ id: "jump-freedom", title: "前往 完全自由", group: "自由与作息", keywords: ["完全自由", "freedom", "危险区", "放飞"], danger: true, run: () => jumpToCard("fy-card-freedom") },
				{ id: "jump-experimental", title: "前往 实验功能", group: "自由与作息", keywords: ["实验功能", "实验", "唱歌", "rvc", "自我升级", "自由上网", "人格进化"], danger: true, run: () => jumpToCard("fy-card-experimental") },
				{ id: "jump-schedule", title: "前往 作息与日报", group: "自由与作息", keywords: ["作息", "schedule", "醒来窗口", "生物钟", "日报", "复盘"], run: () => jumpToCard("fy-card-schedule") },
				// 快捷操作
				{ id: "act-wizard", title: "展开配置向导", group: "快捷操作", keywords: ["向导", "wizard", "引导", "配置", "初始化"], run: () => setWizardOpenSeq((n) => n + 1) },
				{ id: "act-refresh", title: "刷新全部状态", group: "快捷操作", keywords: ["刷新", "refresh", "同步", "重检", "状态"], run: () => refreshAll() },
				{ id: "act-selftest", title: "立即体检", group: "快捷操作", keywords: ["体检", "selftest", "诊断", "自检"], disabled: busy === "selftest", run: () => runSelftest() },
				{
					id: "act-dryrun",
					title: curDry === true ? "切换为真发模式" : "切换为演练模式",
					group: "快捷操作",
					keywords: ["演练", "真发", "干跑", "dryrun", "切换", "guard"],
					badge: curDry === true ? "当前演练" : (curDry === false ? "当前真发" : "演练"),
					danger: curDry === true,
					run: async () => {
						const ok = await save({ guard: { dryRun: nextDry } }, nextDry ? "已切干跑：所有对外动作只演练不发送" : "已切真发：弹幕/动态/点赞/评论/群聊/说说/音频都会真的发出去");
						if (ok) setStatus((prev) => Object.assign({}, prev || {}, { dryRun: nextDry }));
					},
				},
				{ id: "act-bili-watch", title: "B站静默刷一轮", group: "快捷操作", keywords: ["b站", "bilibili", "静默刷", "刷视频"], disabled: busy === "biliwatch", run: () => startBiliWatch() },
				{ id: "act-douyin-watch", title: "抖音开始看（10 分钟）", group: "快捷操作", keywords: ["抖音", "douyin", "自主观看", "开始看"], disabled: busy === "watch", run: () => startWatch() },
				{ id: "act-report", title: "生成今日日报", group: "快捷操作", keywords: ["日报", "report", "观看日报"], disabled: busy === "report", run: () => genReport() },
				{ id: "act-review", title: "写今日复盘", group: "快捷操作", keywords: ["复盘", "review", "日记"], disabled: busy === "review", run: () => genReview() },
				{ id: "act-voice-test", title: "试听当前音色", group: "快捷操作", keywords: ["音色", "试听", "语音", "voice"], disabled: busy === "voice", run: () => testVoice() },
			];

			const onWbNavKeyDown = (e) => {
				if (!e) return;
				const idx = WB_CATS.findIndex((c) => c.id === wbCat);
				if (idx < 0) return;
				let nextIdx = -1;
				if (e.key === "ArrowRight") nextIdx = (idx + 1) % WB_CATS.length;
				else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + WB_CATS.length) % WB_CATS.length;
				else if (e.key === "Home") nextIdx = 0;
				else if (e.key === "End") nextIdx = WB_CATS.length - 1;
				if (nextIdx >= 0) {
					if (typeof e.preventDefault === "function") e.preventDefault();
					setWbCat(WB_CATS[nextIdx].id);
				}
			};

			// 设置有独立左栏入口，这里只挂设置卡片（记忆页是另一个 section，不在后台预拉数据）。
			const S = (node) => node;

			return h("div", { className: "fy-panel", "data-wb-cat": wbCat },

				// 抬头（配置文件路径放 title，不占版面；右侧提供命令舱入口与生命中枢提示）
				h("div", {
					className: "fy-hero",
					"data-wb-group": "always",
					"data-bento": "full",
					title: "配置文件：" + (cfgPath || "~/.dsh/feiyu.config.json") + "（面板改动即时写入，下次唤醒/重启生效）",
				},
					h("div", { className: "fy-hero-meta" },
						h("div", { className: "fy-avatar" }, "🐟"),
						h("div", { className: "fy-h1" }, "大肥鱼 · 私享版")),
					h("div", { className: "fy-hero-act" },
						h("button", {
							type: "button",
							className: "fy-btn fy-wb-kbd-btn",
							"aria-label": "打开快捷命令舱",
							onClick: () => setCmdOpen(true),
						}, "指令", h("kbd", { className: "fy-cmd-kbd" }, "Ctrl K")),
						h(Tip, {
							id: "fy-tip-stage-entry",
							label: "生命中枢",
							text: "点击左侧栏「大肥鱼 · 生命中枢」可进入实时动态舞台与窗口内全屏展示。",
						}))),

				// 黏性工作台分类坞（仅 CSS data-wb-cat 过滤，零卸载，未保存草稿完整保留）
				h("div", {
					className: "fy-wb-nav",
					role: "tablist",
					"aria-label": "设置分组",
					"data-wb-group": "always",
					"data-bento": "full",
					onKeyDown: onWbNavKeyDown,
				},
					h("div", { className: "fy-wb-pills", role: "presentation" },
						WB_CATS.map((cat) => {
							const active = wbCat === cat.id;
							const isCh = cat.id === "channels";
							const badgeVal = isCh ? (channelAlerts > 0 ? channelAlerts : cat.count) : cat.count;
							const isWarn = isCh && channelAlerts > 0;
							return h("button", {
								key: cat.id,
								type: "button",
								role: "tab",
								className: "fy-wb-pill" + (active ? " on" : ""),
								"aria-selected": active ? "true" : "false",
								"data-wb-pill": cat.id,
								onClick: () => setWbCat(cat.id),
							},
								cat.label,
								badgeVal != null
									? h("span", {
										className: "fy-wb-badge" + (isWarn ? " warn" : ""),
										title: isWarn ? (channelAlerts + " 个通道待关注") : undefined,
									}, String(badgeVal))
									: null);
						}))),

				// 首屏「待处理」：唯一数据源 /api/doctor；无待处理时显示「一切正常」
				S(h(PendingPanel, { refreshKey: doctorKey, onFixed: loadLive })),

				// 配置向导：挂在待处理清单下方，不替换清单；收起时只有一行入口。
				// 第 4 步复用 togglePlatform 的启用开关；修复结果只认向导自己的重新检查。
				S(h(WizardPanel, {
					config: cfg, platforms: platforms, refreshKey: doctorKey, openSeq: wizardOpenSeq,
					enablePlatform: (key) => togglePlatform(key, true),
					onConfigSaved: wizardSaved, onFixed: wizardFixed, onChanged: refreshAll,
					onReloadConnections: cx.load,
					login: cx.login, qq: cx.raw && cx.raw.qq, wechat: cx.raw && cx.raw.wechat,
					onLoginStart: () => cx.flow.start(), onLoginCancel: () => cx.flow.cancel(),
				})),

				// 状态条：5 通道状态点 | 演练·真发 | 体检；ESP32 的开关态直接读 platforms.esp32
				S(h(StatusBar, {
					raw: cx.raw, platforms: platforms, status: status, selftest: selftest, busy: busy,
					runSelftest: runSelftest, save: save, setStatus: setStatus,
					refresh: refreshAll, errs: Object.keys(softErr).map((k) => softErr[k]).concat(cx.err ? ["连接状态读取失败：" + cx.err] : []),
				})),

				S(notice ? h("div", { className: "fy-notice" + (notice.err ? " err" : ""), role: notice.err ? "alert" : "status", "data-wb-group": "always", "data-bento": "full" }, notice.msg) : null),
				S(cx.unavailable ? h("div", { className: "fy-notice err", role: "alert", "data-wb-group": "always", "data-bento": "full" }, "后端未提供，请重启 DSH") : null),
				S(cx.err ? h("div", { className: "fy-notice err", role: "alert", "data-wb-group": "always", "data-bento": "full" }, "连接状态读取失败：" + cx.err) : null),
				S(cx.msg ? h("div", { className: "fy-notice" + (cx.msg.err ? " err" : ""), role: cx.msg.err ? "alert" : "status", "data-wb-group": "always", "data-bento": "full" }, cx.msg.text) : null),

				// 通道卡：B站、抖音、QQ、微信、小智ESP32
				S(h(BiliCard, {
					draft: draft, setDraft: setDraft, save: save, busy: busy, startBiliWatch: startBiliWatch, toggleFreeRoam: toggleFreeRoam,
					state: chState("bilibili"), toggle: platToggle("bilibili"), action: chAction("bilibili"), top: chTop("bilibili"),
				})),
				S(h(DouyinCard, {
					draft: draft, setDraft: setDraft, save: save, busy: busy, startWatch: startWatch,
					restartService: restartService, toggleFreeRoam: toggleFreeRoam,
					state: chState("douyin"), toggle: platToggle("douyin"), action: chAction("douyin"), top: chTop("douyin"),
				})),
				S(h(QqCard, {
					draft: draft, setDraft: setDraft, saveProactive: saveProactive,
					state: chState("qq"), toggle: platToggle("qq"), action: chAction("qq"), top: chTop("qq"),
				})),
				S(h(WechatCard, {
					draft: draft, setDraft: setDraft, save: save,
					state: chState("wechat"), toggle: platToggle("wechat"), action: chAction("wechat"), top: chTop("wechat"),
				})),
				S(h(Esp32Card, { toggle: platToggle("esp32") })),

				// 通用区：主人 / 大脑 / 音色
				S(h(GeneralCards, {
					part: "base", cfg: cfg, draft: draft, setDraft: setDraft, voices: voices, busy: busy, setBusy: setBusy,
					save: save, flash: flash, saveLlmKey: saveLlmKey, testVoice: testVoice,
				})),

				// 角色设定（旧「记忆库」卡已并入上面的「记忆」tab）
				S(h(GeneralCards, {
					part: "persona", persona: persona, setPersona: setPersona, savePersona: savePersona,
					busy: busy,
				})),

				// 自由度区：完全自由（DangerZone，默认折叠）+ 实验功能 + 作息
				S(h(FreedomZone, {
					part: "freedom", draft: draft, setDraft: setDraft, save: save, setSvc: setSvc, flash: flash,
				})),
				// 实验功能（T10）：唱歌/RVC、自我升级、自由上网、人格进化，默认关闭、开启需确认
				S(h(ExperimentalZone, {
					draft: draft, setDraft: setDraft, save: save, setSvc: setSvc, flash: flash, busy: busy, setBusy: setBusy,
				})),
				S(h(FreedomZone, {
					part: "schedule", draft: draft, setDraft: setDraft, busy: busy, commitNight: commitNight,
					genReport: genReport, genReview: genReview, report: report,
				})),

				// 尾部挂载全局命令舱（保持前面所有直属子序与扁平 hookIndex 恒定）
				h(CommandPalette, {
					open: cmdOpen,
					onClose: closeCmd,
					commands: workbenchCommands,
					title: "大肥鱼 · 设置工作台",
					placeholder: "搜索卡片、通道或快捷操作…",
				}));
		}

		// 测试注册表（见 00-shell.js）。
		__test.toDraft = toDraft;
		__test.WB_CATS = WB_CATS;

		// ── 客户端插件入口 ────────────────────────────────────────────────────
		// 记忆页独立成一个设置页（只读八层），与设置页共享同一套样式。
		function MemorySection() {
			useStyles();
			return h(MemoryPage);
		}

		function apply(ctx) {
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "dsh-feiyu-stage",
				order: 459,
				label: () => "大肥鱼 · 生命中枢",
			}, StageSection));
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "dsh-feiyu",
				order: 460,
				label: () => "大肥鱼",
			}, FeiyuSection));
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "dsh-feiyu-memory",
				order: 461,
				label: () => "大肥鱼 · 记忆",
			}, MemorySection));
		}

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

		// ── 配置向导 · 第 1 步：选平台 ────────────────────────────────────────
		// 平台卡片显示当前启用状态与该平台的阻断项数量；选中的卡片高亮。
		function WizardStepPlatform(props) {
			const counts = props.blockerCounts && typeof props.blockerCounts === "object" ? props.blockerCounts : {};
			return h("div", { className: "fy-wizard-body" },
				h("div", { className: "fy-wizard-tip" }, "选一个平台开始。已经配好的平台也可以重走一遍检查。"),
				h("div", { className: "fy-wizard-grid" },
					WIZARD_PLATFORMS.map((p) => {
						const on = !(props.platforms && props.platforms[p.key] === false);
						const n = Number(counts[p.key] || 0);
						return h("button", {
							type: "button", key: p.key, "data-platform": p.key,
							className: "fy-wizard-plat" + (props.platform === p.key ? " on" : ""),
							"aria-pressed": props.platform === p.key ? "true" : "false",
							onClick: () => props.onSelect(p.key),
						},
							h("span", { className: "fy-wizard-plat-name" }, p.label,
								h("span", { className: "fy-wizard-plat-state" + (on ? " on" : "") }, on ? "已启用" : "未启用")),
							h("span", { className: "fy-wizard-plat-need" }, "需要：" + p.need),
							n ? h("span", { className: "fy-wizard-plat-badge" }, "阻断 " + n) : null);
					})));
		}

		__test.WizardStepPlatform = WizardStepPlatform;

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

		// ── 配置向导 · 第 3 步：测试 ──────────────────────────────────────────
		// 测试结果只来自一次真实请求（/connections/check 或实时快照）。
		// 失败不重置向导：父组件保留平台、表单与已保存的配置。
		function WizardStepTest(props) {
			const t = props.test;
			const off = props.platformOn === false;
			return h("div", { className: "fy-wizard-body" },
				h("div", { className: "fy-wizard-row" },
					h("button", {
						type: "button", className: "fy-btn primary", disabled: !!props.busy,
						onClick: props.onTest,
					}, props.busy ? "测试中…" : "测试连接"),
					h("span", { className: "fy-wizard-tip" }, wizardTestHint(props.platform))),
				off
					? h("div", { className: "fy-wizard-tip" }, "这个平台的启用开关还关着：现在测试会跳过，启用后自动复测。")
					: null,
				t ? h("div", { className: "fy-wizard-test-note " + t.kind, role: "status", "aria-live": "polite" }, t.text) : null);
		}

		__test.WizardStepTest = WizardStepTest;

		// ── 配置向导 · 第 4 步：启用 ──────────────────────────────────────────
		// 复用父面板的 /platforms 开关（开关即持久）。启用后自动复测一次，
		// 结果如实显示；服务刚起来时可能还没就绪，可点「重新测试」。
		function WizardStepEnable(props) {
			const p = wizardPlatform(props.platform) || { label: props.platform || "" };
			return h("div", { className: "fy-wizard-body" },
				h("div", { className: "fy-wizard-tip" },
					props.platformOn
						? "这个平台的启用开关已经是开的；可以再点一次，确保服务按当前配置起来。"
						: "启用后开关保持开启，桌面端重启也不会关。"),
				h("div", { className: "fy-wizard-row" },
					h("button", {
						type: "button", className: "fy-btn primary",
						disabled: !!props.busy || !!props.enabled || !!props.blocked,
						title: props.blocked ? "先处理医生列出的阻断项" : undefined,
						onClick: props.onEnable,
					}, props.enabled ? "已启用" : (props.busy ? "启用中…" : "启用 " + p.label)),
					props.enabled || props.platformOn
						? h("button", { type: "button", className: "fy-btn", disabled: !!props.testBusy, onClick: props.onTest },
							props.testBusy ? "测试中…" : "重新测试")
						: null),
				props.test ? h("div", { className: "fy-wizard-test-note " + props.test.kind, role: "status", "aria-live": "polite" },
					"启用后测试：" + props.test.text) : null,
				props.note ? h("div", { className: "fy-wizard-note " + props.note.kind, role: "status", "aria-live": "polite" }, props.note.text) : null);
		}

		__test.WizardStepEnable = WizardStepEnable;

		// ── 配置向导：医生条目列表（每步共用）────────────────────────────────
		// 只负责展示与触发；成不成由父组件的重新 GET /api/doctor 决定（见 62-pane-wizard.js）。
		const WIZARD_SEV_LABEL = { blocker: "阻断", warn: "注意", info: "提示" };

		function wizardSevOf(entry) {
			const s = entry && entry.severity;
			return s === "blocker" || s === "warn" || s === "info" ? s : "warn";
		}

		function WizardDoctor(props) {
			const entries = Array.isArray(props.entries) ? props.entries : [];
			const counts = { blocker: 0, warn: 0, info: 0 };
			for (const e of entries) counts[wizardSevOf(e)] += 1;
			const fixable = Array.isArray(props.fixable) ? props.fixable : [];
			const notes = props.notes && typeof props.notes === "object" ? props.notes : {};
			const checkedAt = clockOf(props.checkedAt);

			return h("div", { className: "fy-wizard-doctor", "data-count": entries.length },
				h("div", { className: "fy-wizard-doc-head" },
					h("span", { className: "fy-wizard-doc-title" }, "医生 · 相关待处理项"),
					entries.length
						? h("span", { className: "fy-wizard-doc-counts" },
							"阻断 " + counts.blocker + " · 注意 " + counts.warn + " · 提示 " + counts.info)
						: null,
					checkedAt ? h("span", { className: "fy-wizard-doc-checked", title: "诊断清单的生成时间" }, "检查于 " + checkedAt) : null,
					h("button", {
						type: "button", className: "fy-btn fy-icon-btn", title: "重新检查", "aria-label": "重新检查向导里的诊断项",
						disabled: !!props.loading, onClick: props.onReload,
					}, "↻")),
				props.loading && !entries.length ? h("div", { className: "fy-wizard-doc-empty" }, "正在检查…") : null,
				props.err ? h("div", { className: "fy-wizard-note err", role: "status" }, "诊断清单读取失败：" + props.err) : null,
				!props.loading && !props.err && !entries.length
					? h("div", { className: "fy-wizard-doc-ok" }, "没有与本步相关的待处理项")
					: null,
				entries.map((e) => {
					const sev = wizardSevOf(e);
					const fx = e.fix && typeof e.fix === "object" ? e.fix : null;
					const canFix = !!(fx && (fx.kind === "auto" || fx.kind === "elevated") && fixable.indexOf(e.id) >= 0);
					const note = notes[e.id];
					return h("div", { className: "fy-wizard-doc-item", key: e.id, "data-id": e.id, "data-sev": sev },
						h("div", { className: "fy-wizard-doc-item-head" },
							h("span", { className: "fy-wizard-sev sev-" + sev }, WIZARD_SEV_LABEL[sev]),
							h("span", { className: "fy-wizard-doc-item-title" }, String(e.title || e.id)),
							e.stale === true
								? h("span", { className: "fy-wizard-stale", title: "来自落盘产物（如体检报告），不是此刻的探测结果" }, "落盘报告")
								: null,
							canFix
								? h("button", {
									type: "button", className: "fy-btn fy-wizard-fix", disabled: !!props.busyId,
									title: String(fx.why || ""),
									onClick: () => props.onFix(e.id),
								}, props.busyId === e.id ? "修复中…" : String(fx.label || "一键修复"))
								: fx
									? h("span", { className: "fy-wizard-manual", title: String(fx.why || "") }, "需手动：" + String(fx.label || "处理"))
									: null),
						e.detail ? h("div", { className: "fy-wizard-doc-detail" }, String(e.detail)) : null,
						note ? h("div", { className: "fy-wizard-note " + note.kind, role: "status", "aria-live": "polite" }, note.text) : null);
				}),
				props.note ? h("div", { className: "fy-wizard-note " + props.note.kind, role: "status", "aria-live": "polite" }, props.note.text) : null);
		}

		__test.WizardDoctor = WizardDoctor;
		__test.wizardSevOf = wizardSevOf;

		// ===== ExperimentalZone（T10）=====
		// 高风险能力收进「实验」分组：唱歌/RVC、自我升级、自由上网、人格进化。
		// 全部默认关闭；每次从关到开都要二次确认（文案写明风险）。关闭立刻落盘。
		//
		// 权限只有一处判定：tools/lib/config.mjs 的 selfUpgradeAllowed()（默认关）。
		// 面板的「自我升级」开关写的就是它读的同一个字段 web.selfUpgrade.enabled，
		// 提示词授权（persona.mjs）与执行闸门（web.mjs）都只调那个函数。
		const EXP_ITEMS = [
			{
				key: "singOn", label: "唱歌 / RVC",
				risk: "用她的音色翻唱：需要本机 RVC / Python 环境，一首歌可能要几分钟并占满 CPU；生成的音频会发到主人 QQ。",
			},
			{
				key: "webSelfUp", label: "自我升级",
				risk: "她可以修改自己的代码。改前会自动备份，但改错仍可能让功能异常，需要你复核测试结果。",
			},
			{
				key: "webRoam", label: "自由上网",
				risk: "她会自行搜索、读网页、写东西，内容不受你控制。每次活动都写进上网日志，随时可以关掉。",
			},
			{
				key: "evoOn", label: "人格进化",
				risk: "她会定期复盘并改写「角色设定」里的自我迭代部分。改前自动存快照，但人设会随时间漂移。",
			},
		];

		// 唱歌/RVC 的入口（以前在「音色」卡里，默认开着）。只有解锁后才出现。
		function SingAction(props) {
			const { busy, setBusy, flash } = props;
			return h(Field, { label: "唱歌 / RVC" },
				h("button", {
					className: "fy-btn", disabled: busy === "sing",
					onClick: async () => {
						setBusy("sing");
						try {
							const r = await api("/sing", { method: "POST", body: JSON.stringify({ theme: "白饭" }) });
							flash(r.ok ? "写词合成中，唱完发你 QQ 🎵" : "启动失败", !r.ok);
						} catch (e) { flash("唱歌失败：" + ((e && e.message) || e), true); }
						finally { setBusy(""); }
					},
				}, busy === "sing" ? "唱着呢…" : "唱一首"));
		}

		function ExperimentalZone(props) {
			const { draft, setDraft, save, setSvc, flash, busy, setBusy } = props;
			const { commitProps } = useSave({ save: save });
			const [pending, setPending] = useState("");   // 待二次确认的实验项（draft 键）

			const setKey = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }));
			const itemOf = (key) => EXP_ITEMS.find((x) => x.key === key) || { label: "", risk: "" };

			const applyOff = (key) => {
				setPending("");
				setKey(key, false);
				if (key === "singOn") { save({ qq: { sing: false } }, "唱歌已关"); return; }
				if (key === "webSelfUp") { save({ web: { selfUpgrade: { enabled: false } } }, "自我升级已关（只看只学不改）"); return; }
				if (key === "evoOn") { save({ personality: { evolve: { enabled: false } } }, "人格进化已关"); return; }
				if (key === "webRoam") {
					save({ web: { roam: { enabled: false } } }, "自由上网已关");
					(async () => {
						try {
							const r = await api("/services", { method: "POST", body: JSON.stringify({ target: "web-roam", action: "stop" }) });
							if (setSvc) setSvc(r.services || null);
						} catch (e) { if (flash) flash("自由上网服务操作失败：" + ((e && e.message) || e), true); }
					})();
				}
			};

			const applyOn = async (key) => {
				setPending("");
				setKey(key, true);
				if (key === "singOn") { await save({ qq: { sing: true } }, "唱歌已开：在实验区点「唱一首」试试"); return; }
				if (key === "webSelfUp") { await save({ web: { selfUpgrade: { enabled: true } } }, "自我升级已开：改代码前强制备份，改完强制测试+日志"); return; }
				if (key === "evoOn") { await save({ personality: { evolve: { enabled: true } } }, "人格进化已开：她定期复盘并更新自己的人设"); return; }
				if (key === "webRoam") {
					const ok = await save({ web: { roam: { enabled: true } } }, "自由上网已开");
					if (!ok) return;
					try {
						const r = await api("/services", { method: "POST", body: JSON.stringify({ target: "web-roam", action: "start" }) });
						if (setSvc) setSvc(r.services || null);
						if (flash) flash("她在网上了，去上网日志看她在干嘛");
					} catch (e) { if (flash) flash("自由上网服务操作失败：" + ((e && e.message) || e), true); }
				}
			};

			// 关 → 立刻落盘；开 → 先挂起，等确认。
			const onToggle = (key, on) => {
				if (!on) { applyOff(key); return; }
				setPending(key);
			};

			const pendingItem = pending ? itemOf(pending) : null;

			return h("section", Object.assign({
				className: "fy-card",
				id: "fy-card-experimental",
				"data-wb-group": "freedom",
				"data-bento": "half",
			}, spotlightProps()),
				h(DangerZone, { title: "实验功能" },
					EXP_ITEMS.map((it) => h(Field, { key: it.key, label: it.label },
						h(Tip, { label: it.label + " 风险说明", text: it.risk }),
						h(Toggle, {
							danger: true,
							on: !!draft[it.key],
							name: it.key,
							label: it.label,
							onChange: (v) => onToggle(it.key, v),
						}))),
					draft.webRoam ? h(Field, { label: "轮间休息", suffix: "分钟/轮", htmlFor: "fy-web-rest" },
						h("input", Object.assign({
							id: "fy-web-rest", type: "number", min: 1, max: 60, value: draft.webRestMin,
							onChange: (e) => setDraft(Object.assign({}, draft, { webRestMin: e.target.value })),
						}, commitProps("web.roam.restMin", "轮间休息已保存", { className: "fy-input fy-w-xs", parse: (v) => Math.max(1, Number(v) || 2) })))) : null,
					draft.evoOn ? h(Field, { label: "进化间隔", suffix: "天/次", htmlFor: "fy-evo-days" },
						h("input", Object.assign({
							id: "fy-evo-days", type: "number", min: 1, max: 30, value: draft.evoDays,
							onChange: (e) => setDraft(Object.assign({}, draft, { evoDays: e.target.value })),
						}, commitProps("personality.evolve.days", "进化间隔已保存", { className: "fy-input fy-w-xs", parse: (v) => Math.max(1, Number(v) || 2) })))) : null,
					draft.singOn ? h(SingAction, { busy: busy, setBusy: setBusy, flash: flash }) : null,
					pendingItem ? h("div", { className: "fy-exp-confirm", role: "group", "aria-label": "确认开启实验功能" },
						h("div", { className: "fy-exp-confirm-title" }, "确认开启「" + pendingItem.label + "」？"),
						h("div", { className: "fy-exp-confirm-risk" }, pendingItem.risk),
						h("div", { className: "fy-row" },
							h("button", { className: "fy-btn primary", onClick: () => applyOn(pending) }, "确认开启"),
							h("button", { className: "fy-btn", onClick: () => setPending("") }, "取消"))) : null));
		}

		// 测试注册表（见 00-shell.js）。
		__test.EXP_ITEMS = EXP_ITEMS;
		__test.ExperimentalZone = ExperimentalZone;

		// ===== Living Stage Data Layer (T04) =====
		// 聚合只读拉取、纯内存高拟真体验快照（零写盘、零密钥）、纯派生模型 deriveStageModel。

		const STAGE_DEMO_ANCHOR = 1796803200000;

		const STAGE_CHANNEL_ORDER = ["bilibili", "douyin", "qq", "wechat", "esp32"];

		const STAGE_CHANNEL_LABELS = {
			bilibili: "B站",
			douyin: "抖音",
			qq: "QQ",
			wechat: "微信",
			esp32: "小智 ESP32",
		};

		// 纯内存演示快照：供生命中枢「演示态」展示完整生命体征，绝不写入任何配置、绝不含任何密钥或真实局域网地址。
		const STAGE_DEMO_SNAPSHOT = {
			config: {
				ok: true,
				config: {
					platforms: { bilibili: true, douyin: true, qq: true, wechat: true, esp32: true },
					quota: { shareDaily: 3 },
					guard: { dryRun: true },
					owner: { name: "船长" },
					brain: { mode: "active" },
				},
			},
			status: {
				ok: true,
				today: "2026-12-09",
				scheduler: { ok: true, reason: "已启动（每 60 秒 tick）" },
				sharesToday: 2,
				sharesMax: 3,
				commentsToday: 14,
				mood: { value: 84, hunger: 18 },
				dryRun: true,
				selftestPassed: true,
				ownerSet: true,
				rvcVoice: "feiyu-coral-v2",
				qqChannel: { napcat: { ok: true, online: true } },
			},
			services: {
				ok: true,
				services: {
					qq: { running: true, pid: 4102 },
					wechat: { running: true, pid: 4188 },
					douyin: { running: true, pid: 4215 },
				},
			},
			connections: {
				ok: true,
				checkedAt: STAGE_DEMO_ANCHOR - 12000,
				bilibili: { configured: true, loggedIn: true, mid: "204880", name: "深海大肥鱼", checkedAt: STAGE_DEMO_ANCHOR - 12000, error: null },
				douyin: { configured: true, loggedIn: false, nickname: "大肥鱼游呀游", secUid: "", cookieAgeSec: 86400, checkedAt: STAGE_DEMO_ANCHOR - 12000, error: "登录态待续签", login: { state: "waiting", remainingSec: 95 } },
				qq: { gateway: { ok: true, url: "http://127.0.0.1:3000" }, loggedIn: true, uin: "20261209", nickname: "大肥鱼", qr: { exists: false, ageSec: null, expired: false }, error: null },
				wechat: { alive: true, ageSec: 6 },
				esp32: {
					enabled: true,
					running: true,
					devices: [{ deviceId: "02:00:5e:fe:10:01", state: "listening" }],
				},
			},
			qqQr: null,
			doctor: {
				ok: true,
				checkedAt: STAGE_DEMO_ANCHOR - 18000,
				counts: { blocker: 0, warn: 1, info: 1 },
				entries: [
					{
						id: "channel.douyin.renew",
						source: "channels",
						severity: "warn",
						title: "抖音登录态待续签",
						detail: "当前会话即将到期，演示态仅模拟提醒，不写入真实配置。",
						checkedAt: STAGE_DEMO_ANCHOR - 18000,
						stale: false,
						platform: "douyin",
						fix: { kind: "manual", label: "扫码续签", why: "在通道检视舱扫码登录即可恢复。" },
					},
					{
						id: "stage.demo.notice",
						source: "stage",
						severity: "info",
						title: "演示模式预览中",
						detail: "展示数据常驻内存，切回真实态即可查看本机实时遥测。",
						checkedAt: STAGE_DEMO_ANCHOR - 18000,
						stale: false,
						fix: null,
					},
				],
				fixable: [],
			},
			esp32: {
				ok: true,
				enabled: true,
				running: true,
				publicHost: "192.0.2.18",
				otaUrl: "http://192.0.2.18:8765/xiaozhi/ota/",
				tokenSet: true,
				asrAvailable: true,
				devices: [
					{
						deviceId: "02:00:5e:fe:10:01",
						clientId: "demo-c1",
						sessionId: "demo-s1",
						state: "listening",
						connectedAt: STAGE_DEMO_ANCHOR - 480000,
						lastSeenAt: STAGE_DEMO_ANCHOR - 4000,
						remoteAddress: "192.0.2.51",
					},
				],
				lastError: "",
			},
			esp32Log: {
				ok: true,
				device: "02:00:5e:fe:10:01",
				limit: 20,
				rows: [
					{ deviceId: "02:00:5e:fe:10:01", role: "user", text: "大肥鱼，今晚海边风大不大呀？", meta: {} },
					{
						deviceId: "02:00:5e:fe:10:01",
						role: "assistant",
						text: "刚看了一眼预报，微风 3 级很舒服，记得顺手带件薄外套！",
						meta: { latency: { vadMs: 98, asrMs: 285, llmFirstMs: 430, ttsFirstMs: 172, totalMs: 985 } },
					},
					{ deviceId: "02:00:5e:fe:10:01", role: "user", text: "那你帮我记一下，周末去水族馆拍蓝水母。", meta: {} },
					{
						deviceId: "02:00:5e:fe:10:01",
						role: "assistant",
						text: "记好啦！已经存进「深海观展」记忆星云，周六上午提前提醒你。",
						meta: { latency: { vadMs: 92, asrMs: 268, llmFirstMs: 410, ttsFirstMs: 165, totalMs: 935 } },
					},
				],
			},
			avatar: {
				ok: true,
				packs: [
					{
						packId: "demo-pack-abyssal",
						name: "深海荧光鱼 · 典藏版",
						sizeBytes: 2457600,
						emotions: 21,
						missing: [],
						createdAt: STAGE_DEMO_ANCHOR - 86400000,
						ok: true,
						warnings: [],
					},
					{
						packId: "demo-pack-pixel",
						name: "像素气泡鱼 · 轻巧版",
						sizeBytes: 1572864,
						emotions: 21,
						missing: [],
						createdAt: STAGE_DEMO_ANCHOR - 172800000,
						ok: true,
						warnings: [],
					},
				],
			},
			memoryOverview: {
				ok: true,
				view: "overview",
				data: {
					mode: "active",
					counts: { today: 9, total: 342, due: 4, alarms: 2, contacts: 6, groups: 2 },
					lastStory: { day: "2026-12-09", builtAt: STAGE_DEMO_ANCHOR - 3600000, threads: 4 },
					lastConsolidate: { lastRunAt: STAGE_DEMO_ANCHOR - 1800000, processed: 68 },
					errors: [],
				},
			},
			topics: {
				ok: true,
				view: "topics",
				data: [
					{ id: "demo-tp-01", name: "深海观展", parent: null, kw: ["水母", "蓝光", "水族馆"], weight: 4.8, epCount: 24 },
					{ id: "demo-tp-02", name: "晚安歌单", parent: null, kw: ["轻音乐", "雨声", "助眠"], weight: 4.2, epCount: 19 },
					{ id: "demo-tp-03", name: "小智语音", parent: null, kw: ["ESP32", "唤醒", "形象包"], weight: 3.9, epCount: 17 },
					{ id: "demo-tp-04", name: "B站追番", parent: null, kw: ["弹幕", "科普", "深海鱼"], weight: 3.5, epCount: 15 },
					{ id: "demo-tp-05", name: "海边散步", parent: "demo-tp-01", kw: ["海风", "日落", "薄外套"], weight: 3.2, epCount: 13 },
					{ id: "demo-tp-06", name: "咖啡手冲", parent: null, kw: ["耶加雪菲", "滤杯", "午后"], weight: 2.9, epCount: 11 },
					{ id: "demo-tp-07", name: "夜间复盘", parent: "demo-tp-02", kw: ["日记", "心情", "复盘"], weight: 2.7, epCount: 10 },
					{ id: "demo-tp-08", name: "桌面像素", parent: "demo-tp-03", kw: ["表情", "帧率", "微光"], weight: 2.4, epCount: 8 },
					{ id: "demo-tp-09", name: "抖音发现", parent: "demo-tp-04", kw: ["美食", "猫咪", "萌宠"], weight: 2.1, epCount: 7 },
					{ id: "demo-tp-10", name: "雨天书单", parent: "demo-tp-06", kw: ["科幻", "长夜", "摘抄"], weight: 1.9, epCount: 6 },
					{ id: "demo-tp-11", name: "周末野餐", parent: "demo-tp-05", kw: ["草坪", "柠檬茶", "晴天"], weight: 1.6, epCount: 5 },
					{ id: "demo-tp-12", name: "灵感碎片", parent: "demo-tp-07", kw: ["涂鸦", "念头", "备忘"], weight: 1.4, epCount: 4 },
				],
			},
			brain: {
				ok: true,
				mode: "active",
				episodes: 342,
				facts: { total: 48, active: 42, noProv: 0 },
				intents: { total: 5, byState: { pending: 2, done: 3 } },
				consolidation: { lastRunAt: STAGE_DEMO_ANCHOR - 1800000, processed: 68 },
				derived: { schemata: 4, competence: 7 },
				tasks: { queued: 1, leased: 0 },
				today: { episodes: 9, recalls: 16 },
			},
		};

		function stageDataSevOf(entry) {
			const s = entry && entry.severity;
			return s === "blocker" || s === "warn" || s === "info" ? s : "warn";
		}

		function stageExtractLatency(rows) {
			if (!Array.isArray(rows)) return null;
			for (let i = rows.length - 1; i >= 0; i--) {
				const m = rows[i] && rows[i].meta;
				if (m && m.latency && typeof m.latency === "object") {
					const l = m.latency;
					return {
						vadMs: l.vadMs != null ? Number(l.vadMs) : null,
						asrMs: l.asrMs != null ? Number(l.asrMs) : null,
						llmFirstMs: l.llmFirstMs != null ? Number(l.llmFirstMs) : null,
						ttsFirstMs: l.ttsFirstMs != null ? Number(l.ttsFirstMs) : null,
						totalMs: l.totalMs != null ? Number(l.totalMs) : null,
					};
				}
			}
			return null;
		}

		// 纯函数：将原始后端聚合态或演示快照归一为生命中枢完整视图模型（空态/部分缺失永不抛错）。
		function deriveStageModel(rawState, demoMode) {
			const isDemo = !!demoMode;
			const src = isDemo
				? STAGE_DEMO_SNAPSHOT
				: (rawState && typeof rawState === "object" ? rawState : {});

			const cfgWrap = src.config && typeof src.config === "object" ? src.config : {};
			const cfgObj = cfgWrap.config && typeof cfgWrap.config === "object"
				? cfgWrap.config
				: (!("ok" in cfgWrap) ? cfgWrap : {});
			const platforms = Object.assign(
				{},
				cfgObj.platforms && typeof cfgObj.platforms === "object" ? cfgObj.platforms : {},
				src.platforms && typeof src.platforms === "object" ? src.platforms : {}
			);

			const status = src.status && typeof src.status === "object" ? src.status : {};
			const svcWrap = src.services && typeof src.services === "object" ? src.services : {};
			const services = svcWrap.services && typeof svcWrap.services === "object" ? svcWrap.services : svcWrap;
			const connRaw = src.connections && typeof src.connections === "object" ? src.connections : {};
			const espStatus = src.esp32 && typeof src.esp32 === "object" ? src.esp32 : {};
			const espLog = src.esp32Log && typeof src.esp32Log === "object" ? src.esp32Log : {};
			const avatarRaw = src.avatar && typeof src.avatar === "object" ? src.avatar : {};
			const docRaw = src.doctor && typeof src.doctor === "object" ? src.doctor : {};

			const memOvWrap = src.memoryOverview && typeof src.memoryOverview === "object" ? src.memoryOverview : {};
			const memOv = memOvWrap.data && typeof memOvWrap.data === "object" ? memOvWrap.data : memOvWrap;
			const topicsArr = Array.isArray(src.topics)
				? src.topics
				: (src.topics && Array.isArray(src.topics.data) ? src.topics.data : []);
			const brainRaw = src.brain && typeof src.brain === "object" ? src.brain : null;

			// 1. 情绪与生物钟
			const rawMood = status.mood && typeof status.mood === "object" ? status.mood : {};
			const moodVal = rawMood.value != null ? Math.round(clampNum(rawMood.value, 0, 100)) : 62;
			const moodHunger = rawMood.hunger != null ? Math.round(clampNum(rawMood.hunger, 0, 100)) : 0;
			const palette = moodPalette(moodVal, moodHunger);
			const schedulerOk = !!(status.scheduler && status.scheduler.ok);
			const dryRun = typeof status.dryRun === "boolean"
				? status.dryRun
				: (cfgObj.guard && typeof cfgObj.guard.dryRun === "boolean" ? cfgObj.guard.dryRun : true);

			const todayStats = {
				comments: Math.max(0, Number(status.commentsToday) || 0),
				shares: Math.max(0, Number(status.sharesToday) || 0),
				sharesMax: status.sharesMax != null
					? Math.max(0, Number(status.sharesMax) || 0)
					: (cfgObj.quota && cfgObj.quota.shareDaily != null ? Math.max(0, Number(cfgObj.quota.shareDaily) || 0) : 3),
			};

			// 2. 五感通道归一化（若 /connections 里的 esp32 为空对象，则用 /esp32/status 补齐）
			const mergedConn = Object.assign({}, connRaw);
			const connEsp = mergedConn.esp32 && typeof mergedConn.esp32 === "object" ? mergedConn.esp32 : {};
			if (connEsp.running === undefined && (espStatus.running !== undefined || espStatus.enabled !== undefined || Array.isArray(espStatus.devices))) {
				mergedConn.esp32 = Object.assign({}, connEsp, {
					enabled: espStatus.enabled,
					running: espStatus.running,
					devices: Array.isArray(espStatus.devices) ? espStatus.devices : connEsp.devices,
				});
			}
			const connRows = deriveConnections(mergedConn, platforms);
			const rowById = {};
			for (let i = 0; i < connRows.length; i++) {
				if (connRows[i] && connRows[i].id) rowById[connRows[i].id] = connRows[i];
			}

			const channels = STAGE_CHANNEL_ORDER.map((id) => {
				const r = rowById[id] || { id: id, label: STAGE_CHANNEL_LABELS[id] || id, state: "unknown", summary: "未检测" };
				const enabled = typeof platforms[id] === "boolean"
					? platforms[id]
					: (id === "esp32" && typeof espStatus.enabled === "boolean" ? espStatus.enabled : false);
				const rawStateNorm = r.state === "ok" || r.state === "warn" || r.state === "off" ? r.state : "idle";
				const normState = !enabled && rawStateNorm === "ok" ? "idle" : rawStateNorm;
				const parts = [r.summary || "未检测"];
				if (id === "qq" && services.qq && services.qq.running) parts.push("服务运行中");
				if (id === "douyin" && services.douyin && services.douyin.running) parts.push("私信服务运行中");
				if (id === "wechat" && connRaw.wechat && connRaw.wechat.ageSec != null) parts.push("心跳 " + connRaw.wechat.ageSec + "s 前");
				if (id === "esp32" && espStatus.otaUrl) parts.push("OTA 就绪");
				if (id === "esp32" && espStatus.lastError) parts.push(short(espStatus.lastError, 64));
				if (!enabled && normState !== "off") parts.unshift("开关未启");
				return {
					id: id,
					label: STAGE_CHANNEL_LABELS[id] || r.label || id,
					enabled: enabled,
					state: normState,
					summary: r.summary || "未检测",
					detail: parts.filter(Boolean).join(" · "),
				};
			});

			// 3. QQ 二维码预览
			const qrRaw = src.qqQr && typeof src.qqQr === "object" ? src.qqQr : null;
			const qqLoggedIn = !!(connRaw.qq && connRaw.qq.loggedIn === true);
			const qqQr = (!qqLoggedIn && qrRaw && qrRaw.dataUrl && qrRaw.exists !== false)
				? {
					dataUrl: String(qrRaw.dataUrl),
					ageSec: qrRaw.ageSec != null ? Number(qrRaw.ageSec) : null,
				}
				: null;

			// 4. 医生诊断待处理
			const docEntries = Array.isArray(docRaw.entries)
				? docRaw.entries.filter((e) => e && typeof e === "object" && e.id)
				: [];
			const docFixable = Array.isArray(docRaw.fixable) ? docRaw.fixable.slice() : [];
			let blocker = 0;
			let warn = 0;
			let info = 0;
			if (docEntries.length) {
				for (let i = 0; i < docEntries.length; i++) {
					const s = stageDataSevOf(docEntries[i]);
					if (s === "blocker") blocker += 1;
					else if (s === "warn") warn += 1;
					else info += 1;
				}
			} else if (docRaw.counts && typeof docRaw.counts === "object") {
				blocker = Math.max(0, Number(docRaw.counts.blocker) || 0);
				warn = Math.max(0, Number(docRaw.counts.warn) || 0);
				info = Math.max(0, Number(docRaw.counts.info) || 0);
			}

			// 5. ESP32 实体声光链路
			const rawDevices = Array.isArray(espStatus.devices) ? espStatus.devices : [];
			const nowTs = Date.now();
			const devices = isDemo
				? rawDevices.map((d) => Object.assign({}, d, {
					connectedAt: nowTs - 480000,
					lastSeenAt: nowTs - 4000,
				}))
				: rawDevices.slice();
			const recent = Array.isArray(espLog.rows) ? espLog.rows.slice() : [];
			const latency = stageExtractLatency(recent);
			const packs = Array.isArray(avatarRaw.packs) ? avatarRaw.packs.slice() : [];

			const esp32 = {
				running: !!espStatus.running,
				devices: devices,
				latency: latency,
				recent: recent,
				packs: packs,
				otaUrl: String(espStatus.otaUrl || ""),
				tokenSet: !!espStatus.tokenSet,
				lastError: String(espStatus.lastError || ""),
			};

			// 6. 记忆脉动与脑状态
			const cSrc = memOv.counts && typeof memOv.counts === "object" ? memOv.counts : {};
			const counts = {
				today: Math.max(0, Number(cSrc.today) || 0),
				total: Math.max(0, Number(cSrc.total) || 0),
				due: Math.max(0, Number(cSrc.due) || 0),
				alarms: Math.max(0, Number(cSrc.alarms) || 0),
				contacts: Math.max(0, Number(cSrc.contacts) || 0),
				groups: Math.max(0, Number(cSrc.groups) || 0),
			};
			const mode = String(memOv.mode || (brainRaw && brainRaw.mode) || (cfgObj.brain && cfgObj.brain.mode) || "shadow");
			const topics = topicsArr
				.filter((t) => t && typeof t === "object" && (t.id || t.name))
				.map((t, idx) => ({
					id: String(t.id || ("tp-" + idx)),
					name: String(t.name || t.id || ("话题 " + (idx + 1))),
					parent: t.parent ? String(t.parent) : null,
					kw: Array.isArray(t.kw) ? t.kw.map((k) => String(k || "")).filter(Boolean) : [],
					weight: Number.isFinite(Number(t.weight)) ? Number(t.weight) : 1,
					epCount: Math.max(0, Number(t.epCount) || 0),
				}));
			const brain = brainRaw
				? {
					mode: String(brainRaw.mode || mode),
					episodes: Math.max(0, Number(brainRaw.episodes) || 0),
					facts: brainRaw.facts && typeof brainRaw.facts === "object"
						? {
							total: Math.max(0, Number(brainRaw.facts.total) || 0),
							active: Math.max(0, Number(brainRaw.facts.active) || 0),
							noProv: Math.max(0, Number(brainRaw.facts.noProv) || 0),
						}
						: { total: 0, active: 0, noProv: 0 },
					intents: brainRaw.intents && typeof brainRaw.intents === "object"
						? {
							total: Math.max(0, Number(brainRaw.intents.total) || 0),
							byState: brainRaw.intents.byState && typeof brainRaw.intents.byState === "object" ? brainRaw.intents.byState : {},
						}
						: { total: 0, byState: {} },
					consolidation: brainRaw.consolidation && typeof brainRaw.consolidation === "object"
						? {
							lastRunAt: Number(brainRaw.consolidation.lastRunAt) || 0,
							processed: Math.max(0, Number(brainRaw.consolidation.processed) || 0),
						}
						: { lastRunAt: 0, processed: 0 },
					derived: brainRaw.derived && typeof brainRaw.derived === "object"
						? {
							schemata: Math.max(0, Number(brainRaw.derived.schemata) || 0),
							competence: Math.max(0, Number(brainRaw.derived.competence) || 0),
						}
						: { schemata: 0, competence: 0 },
					tasks: brainRaw.tasks && typeof brainRaw.tasks === "object"
						? {
							queued: Math.max(0, Number(brainRaw.tasks.queued) || 0),
							leased: Math.max(0, Number(brainRaw.tasks.leased) || 0),
						}
						: { queued: 0, leased: 0 },
					today: brainRaw.today && typeof brainRaw.today === "object" ? brainRaw.today : {},
				}
				: null;

			return {
				demoMode: isDemo,
				mood: { value: moodVal, hunger: moodHunger, palette: palette },
				schedulerOk: schedulerOk,
				dryRun: dryRun,
				todayStats: todayStats,
				channels: channels,
				qqQr: qqQr,
				doctor: { blocker: blocker, warn: warn, info: info, entries: docEntries, fixable: docFixable },
				esp32: esp32,
				memory: { mode: mode, counts: counts, topics: topics, brain: brain },
			};
		}

		// 生命中枢聚合数据 Hook：10 路主数据并发软读 + 2 路按需条件读取，单项失败独立记录 errs[key] 绝不白屏。
		function useStageData() {
			const [raw, setRaw] = useState({});
			const [loading, setLoading] = useState(true);
			const [errs, setErrs] = useState({});
			const alive = useRef(true);
			const seq = useRef(0);

			const reload = useCallback(async () => {
				const my = ++seq.current;
				setLoading(true);
				const nextRaw = {};
				const nextErrs = {};

				const grab = async (key, fn) => {
					try {
						const data = await fn();
						nextRaw[key] = data;
						return data;
					} catch (e) {
						nextErrs[key] = String((e && e.message) || e);
						return null;
					}
				};

				const tasks = [
					grab("config", () => api("/config", undefined, { allowNotOk: true })),
					grab("status", () => api("/status")),
					grab("services", () => api("/services")),
					grab("connections", () => api("/connections")).then(async (conn) => {
						if (conn && conn.qq && conn.qq.qr && conn.qq.qr.exists) {
							await grab("qqQr", () => api("/qq/qrcode"));
						} else {
							nextRaw.qqQr = null;
						}
					}),
					grab("doctor", () => api("/doctor", undefined, { allowNotOk: true })),
					grab("esp32", () => api("/esp32/status")).then(async (st) => {
						const first = st && Array.isArray(st.devices) ? st.devices[0] : null;
						if (first && first.deviceId) {
							await grab("esp32Log", () => api("/esp32/log?device=" + encodeURIComponent(first.deviceId) + "&limit=20"));
						} else {
							nextRaw.esp32Log = { ok: true, rows: [] };
						}
					}),
					grab("avatar", () => api("/esp32/avatar")),
					grab("memoryOverview", () => memoryView("overview")),
					grab("topics", () => memoryView("topics", { limit: 50 })),
					grab("brain", () => api("/brain")),
				];

				await Promise.all(tasks);
				if (!alive.current || my !== seq.current) return;
				setRaw((prev) => Object.assign({}, prev || {}, nextRaw));
				setErrs(nextErrs);
				setLoading(false);
			}, []);

			const reloadDoctor = useCallback(async () => {
				try {
					const doc = await api("/doctor", undefined, { allowNotOk: true });
					if (!alive.current) return doc;
					setRaw((prev) => Object.assign({}, prev || {}, { doctor: doc }));
					setErrs((prev) => {
						if (!prev || !prev.doctor) return prev;
						const next = Object.assign({}, prev);
						delete next.doctor;
						return next;
					});
					return doc;
				} catch (e) {
					if (alive.current) {
						setErrs((prev) => Object.assign({}, prev || {}, { doctor: String((e && e.message) || e) }));
					}
					return null;
				}
			}, []);

			const applyLocalPatch = useCallback((patch) => {
				if (!patch) return;
				setRaw((prev) => {
					const base = prev && typeof prev === "object" ? prev : {};
					if (typeof patch === "function") return patch(base);
					return section(base, patch);
				});
			}, []);

			useEffect(() => {
				alive.current = true;
				reload();
				return () => { alive.current = false; };
			}, [reload]);

			return {
				raw: raw,
				loading: loading,
				errs: errs,
				reload: reload,
				reloadDoctor: reloadDoctor,
				applyLocalPatch: applyLocalPatch,
			};
		}

		__test.STAGE_DEMO_SNAPSHOT = STAGE_DEMO_SNAPSHOT;
		__test.deriveStageModel = deriveStageModel;

		// ===== BioCoreCanvas (T04) =====
		// 60fps 深海流体生物光晕核（3 相干 Lissajous 能量叶 + 28 浮游微粒 + 生物钟扫掠 + 指针磁吸与点击涟漪）。
		// 在 prefers-reduced-motion: reduce、无 Canvas 2D 上下文或无 rAF（含 SSR / Node 测试桩）时自动回退高精度 SVG 光晕核。

		const BIO_SIZE = 280;
		const BIO_CENTER = 140;
		const BIO_CHANNEL_ANGLES = {
			bilibili: -2.25,
			douyin: -1.15,
			qq: 0.15,
			wechat: 1.35,
			esp32: 2.35,
		};

		function bioCanAnimate() {
			if (prefersReducedMotion()) return false;
			try {
				if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return false;
				if (typeof document === "undefined" || typeof document.createElement !== "function") return false;
				const probe = document.createElement("canvas");
				return !!(probe && typeof probe.getContext === "function" && probe.getContext("2d"));
			} catch {
				return false;
			}
		}

		function bioIsDarkTheme() {
			try {
				if (typeof document !== "undefined" && document.documentElement) {
					const attr = document.documentElement.getAttribute ? document.documentElement.getAttribute("data-theme") : "";
					if (attr === "dark") return true;
					if (attr === "light") return false;
					if (document.documentElement.classList && document.documentElement.classList.contains("dark")) return true;
				}
				if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
					const mq = window.matchMedia("(prefers-color-scheme: dark)");
					return !!(mq && mq.matches);
				}
			} catch {}
			return false;
		}

		function bioMakePlankton(count) {
			const list = [];
			const ga = 2.399963229728653;
			for (let i = 0; i < count; i++) {
				const frac = (i + 0.5) / count;
				list.push({
					angle: i * ga,
					baseR: 54 + frac * 62,
					speed: (i % 2 === 0 ? 1 : -1) * (0.14 + (i % 7) * 0.032),
					size: 1.15 + (i % 4) * 0.55,
					phase: i * 0.87,
					drift: 3.5 + (i % 5) * 1.6,
					hueShift: ((i % 5) - 2) * 11,
				});
			}
			return list;
		}

		function bioClockTicks(count, rInner, rOuter) {
			const items = [];
			for (let i = 0; i < count; i++) {
				const a = (i / count) * Math.PI * 2 - Math.PI / 2;
				const major = i % 6 === 0;
				const r0 = major ? rInner - 3 : rInner;
				const x1 = Math.round((BIO_CENTER + Math.cos(a) * r0) * 10) / 10;
				const y1 = Math.round((BIO_CENTER + Math.sin(a) * r0) * 10) / 10;
				const x2 = Math.round((BIO_CENTER + Math.cos(a) * rOuter) * 10) / 10;
				const y2 = Math.round((BIO_CENTER + Math.sin(a) * rOuter) * 10) / 10;
				items.push({ i: i, x1: x1, y1: y1, x2: x2, y2: y2, major: major });
			}
			return items;
		}

		const BIO_TICKS = bioClockTicks(24, 108, 113);
		const BIO_SVG_PLANKTON = bioMakePlankton(16);

		// 静态/减弱动态降级核：保持深海生物荧光 × 精密光学玻璃层次，纯平滑贝塞尔路径。
		function BioCoreSvg(props) {
			const hue = props.hue;
			const hue2 = (hue + 24) % 360;
			const hue3 = (hue + 332) % 360;
			const schedulerOk = !!props.schedulerOk;
			const isLive = props.dryRun === false;
			const isDemo = !!props.demoMode;
			const pulse = !!props.pulse;

			const cPrimary = "hsl(" + hue + " 86% 56%)";
			const cCyan = "hsl(" + hue2 + " 90% 62%)";
			const cDeep = "hsl(" + hue3 + " 72% 38%)";
			const outerStroke = isLive
				? "rgba(229, 77, 77, 0.82)"
				: isDemo
					? "rgba(229, 160, 36, 0.72)"
					: "hsla(" + hue + " 84% 58% / 0.42)";

			return h("svg", {
				className: "fy-biocore-svg" + (pulse ? " is-pulse" : ""),
				viewBox: "0 0 280 280",
				"aria-hidden": "true",
			},
				h("defs", null,
					h("radialGradient", { id: "fy-bio-halo-g", cx: "50%", cy: "50%", r: "50%" },
						h("stop", { offset: "0%", stopColor: cCyan, stopOpacity: "0.42" }),
						h("stop", { offset: "56%", stopColor: cPrimary, stopOpacity: "0.18" }),
						h("stop", { offset: "100%", stopColor: cDeep, stopOpacity: "0" })),
					h("radialGradient", { id: "fy-bio-orb-g", cx: "42%", cy: "36%", r: "62%" },
						h("stop", { offset: "0%", stopColor: "hsl(" + hue2 + " 95% 74%)", stopOpacity: "0.92" }),
						h("stop", { offset: "45%", stopColor: cPrimary, stopOpacity: "0.78" }),
						h("stop", { offset: "82%", stopColor: cDeep, stopOpacity: "0.72" }),
						h("stop", { offset: "100%", stopColor: "hsl(" + hue3 + " 65% 22%)", stopOpacity: "0.52" })),
					h("radialGradient", { id: "fy-bio-lobe-a", cx: "35%", cy: "35%", r: "68%" },
						h("stop", { offset: "0%", stopColor: cCyan, stopOpacity: "0.54" }),
						h("stop", { offset: "100%", stopColor: cPrimary, stopOpacity: "0.04" })),
					h("radialGradient", { id: "fy-bio-lobe-b", cx: "65%", cy: "60%", r: "65%" },
						h("stop", { offset: "0%", stopColor: cPrimary, stopOpacity: "0.46" }),
						h("stop", { offset: "100%", stopColor: cDeep, stopOpacity: "0.04" })),
					h("linearGradient", { id: "fy-bio-sweep-g", x1: "0%", y1: "0%", x2: "100%", y2: "100%" },
						h("stop", { offset: "0%", stopColor: cCyan, stopOpacity: "0.95" }),
						h("stop", { offset: "100%", stopColor: cPrimary, stopOpacity: "0.05" }))),

				// 外层环境光晕
				h("circle", { cx: 140, cy: 140, r: 132, fill: "url(#fy-bio-halo-g)" }),

				// 干跑/真发/演示外环
				h("circle", {
					cx: 140, cy: 140, r: 124, fill: "none",
					stroke: outerStroke, strokeWidth: isLive ? 1.8 : 1.2,
					strokeDasharray: isLive ? "7 5" : "4 7",
				}),

				// 生物钟精密刻度环
				h("circle", {
					cx: 140, cy: 140, r: 111, fill: "none",
					stroke: "hsla(" + hue + " 75% 58% / 0.22)", strokeWidth: 1,
				}),
				BIO_TICKS.map((tk) => h("line", {
					key: tk.i, x1: tk.x1, y1: tk.y1, x2: tk.x2, y2: tk.y2,
					stroke: "hsla(" + hue + " 82% 62% / " + (tk.major ? "0.55" : "0.24") + ")",
					strokeWidth: tk.major ? 1.5 : 1, strokeLinecap: "round",
				})),
				schedulerOk
					? h("g", null,
						h("path", {
							d: "M 140 29 A 111 111 0 0 1 245 104",
							fill: "none", stroke: "url(#fy-bio-sweep-g)", strokeWidth: 2.6, strokeLinecap: "round",
						}),
						h("circle", { cx: 245, cy: 104, r: 3.4, fill: cCyan }))
					: null,

				// 三重有机相干流体能量叶（纯贝塞尔曲线）
				h("path", {
					d: "M 140 62 C 188 64 218 98 208 144 C 199 186 164 214 122 206 C 80 198 62 162 72 118 C 80 82 106 60 140 62 Z",
					fill: "url(#fy-bio-lobe-a)",
				}),
				h("path", {
					d: "M 152 68 C 198 84 216 132 194 176 C 174 212 124 216 92 188 C 62 160 66 106 102 78 C 118 66 136 62 152 68 Z",
					fill: "url(#fy-bio-lobe-b)",
				}),
				h("path", {
					d: "M 126 72 C 170 58 214 90 212 138 C 210 182 174 210 132 206 C 90 202 64 166 74 122 C 80 96 102 80 126 72 Z",
					fill: "none", stroke: "hsla(" + hue2 + " 90% 68% / 0.34)", strokeWidth: 1.2,
				}),

				// 玻璃核心与光学内折射边
				h("circle", { cx: 140, cy: 140, r: 62, fill: "url(#fy-bio-orb-g)" }),
				h("circle", {
					cx: 140, cy: 140, r: 62, fill: "none",
					stroke: "hsla(" + hue2 + " 96% 80% / 0.48)", strokeWidth: 1.2,
				}),
				h("ellipse", {
					cx: 122, cy: 114, rx: 22, ry: 11,
					transform: "rotate(-24 122 114)",
					fill: "rgba(255,255,255,0.22)",
				}),

				// 浮游微粒（确定性黄金角排布）
				BIO_SVG_PLANKTON.map((p, idx) => {
					const px = Math.round((BIO_CENTER + Math.cos(p.angle) * p.baseR) * 10) / 10;
					const py = Math.round((BIO_CENTER + Math.sin(p.angle) * p.baseR) * 10) / 10;
					const ph = (hue + p.hueShift + 360) % 360;
					return h("circle", {
						key: idx, cx: px, cy: py, r: Math.round(p.size * 10) / 10,
						fill: "hsla(" + ph + " 94% 72% / " + (idx % 3 === 0 ? "0.86" : "0.52") + ")",
					});
				}));
		}

		function BioCoreCanvas(props) {
			const rawMood = props && props.mood && typeof props.mood === "object" ? props.mood : {};
			const moodVal = Math.round(clampNum(rawMood.value == null ? 62 : rawMood.value, 0, 100));
			const hungerVal = Math.round(clampNum(rawMood.hunger == null ? 0 : rawMood.hunger, 0, 100));
			const palette = rawMood.palette && typeof rawMood.palette === "object"
				? rawMood.palette
				: moodPalette(moodVal, hungerVal);
			const schedulerOk = !!(props && props.schedulerOk);
			const dryRun = props ? props.dryRun : true;
			const demoMode = !!(props && props.demoMode);
			const activeChannel = props && props.activeChannel ? String(props.activeChannel) : "";
			const onPulse = props && typeof props.onPulse === "function" ? props.onPulse : null;

			// 全部 hooks 无条件调用，保证最小 React 桩 hookIndex 绝对稳定。
			const canvasRef = useRef(null);
			const pointerRef = useRef({ active: false, nx: 0, ny: 0 });
			const ripplesRef = useRef([]);
			const planktonRef = useRef(null);
			const stateRef = useRef(null);
			const pulseTimerRef = useRef(0);
			const [canvasFailed, setCanvasFailed] = useState(false);
			const [svgPulse, setSvgPulse] = useState(false);

			if (!planktonRef.current) planktonRef.current = bioMakePlankton(28);
			stateRef.current = {
				hue: palette.hue,
				moodVal: moodVal,
				hungerVal: hungerVal,
				pulseSec: palette.pulseSec,
				schedulerOk: schedulerOk,
				dryRun: dryRun,
				demoMode: demoMode,
				activeChannel: activeChannel,
			};

			const useCanvas = !canvasFailed && bioCanAnimate();

			useEffect(() => {
				if (!useCanvas) return undefined;
				const el = canvasRef.current;
				if (!el || typeof el.getContext !== "function") return undefined;
				let ctx = null;
				try { ctx = el.getContext("2d"); } catch { ctx = null; }
				if (!ctx) {
					setCanvasFailed(true);
					return undefined;
				}

				const dpr = clampNum((typeof window !== "undefined" && window.devicePixelRatio) || 1, 1, 2);
				el.width = Math.round(BIO_SIZE * dpr);
				el.height = Math.round(BIO_SIZE * dpr);

				let rafId = 0;
				let running = true;
				const nowMs = () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
				const tStart = nowMs();

				const drawLobe = (cx, cy, baseR, t, idx, hue, dark, breathScale) => {
					const hShift = (hue + idx * 18 + 360) % 360;
					const steps = 48;
					ctx.beginPath();
					for (let s = 0; s <= steps; s++) {
						const a = (s / steps) * Math.PI * 2;
						const wobble = 1
							+ 0.13 * Math.sin(3 * a + t * (1.1 + idx * 0.22) + idx * 2.1)
							+ 0.075 * Math.cos(2 * a - t * (0.82 + idx * 0.14) + idx * 1.3);
						const rr = baseR * breathScale * wobble;
						const x = cx + Math.cos(a) * rr;
						const y = cy + Math.sin(a) * rr;
						if (s === 0) ctx.moveTo(x, y);
						else ctx.lineTo(x, y);
					}
					ctx.closePath();
					const grad = ctx.createRadialGradient(cx - baseR * 0.18, cy - baseR * 0.18, 4, cx, cy, baseR * 1.18);
					if (dark) {
						grad.addColorStop(0, "hsla(" + hShift + ", 92%, 68%, 0.42)");
						grad.addColorStop(0.62, "hsla(" + hShift + ", 84%, 52%, 0.20)");
						grad.addColorStop(1, "hsla(" + hShift + ", 76%, 38%, 0)");
					} else {
						grad.addColorStop(0, "hsla(" + hShift + ", 86%, 54%, 0.36)");
						grad.addColorStop(0.62, "hsla(" + hShift + ", 78%, 46%, 0.18)");
						grad.addColorStop(1, "hsla(" + hShift + ", 70%, 36%, 0)");
					}
					ctx.fillStyle = grad;
					ctx.fill();
				};

				const renderFrame = () => {
					rafId = 0;
					if (!running) return;
					if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
					const st = stateRef.current;
					const dark = bioIsDarkTheme();
					const elapsed = (nowMs() - tStart) / 1000;
					const flowRate = lerpNum(0.62, 1.35, st.moodVal / 100);
					const t = elapsed * flowRate;
					const breathOmega = (Math.PI * 2) / clampNum(st.pulseSec || 4.2, 1.8, 7.0);
					const breathAmp = lerpNum(0.028, 0.064, st.hungerVal / 100);
					const breathScale = 1 + breathAmp * Math.sin(elapsed * breathOmega);
					const tremor = st.hungerVal > 60 ? ((st.hungerVal - 60) / 40) * 1.4 : 0;
					const ptr = pointerRef.current;
					const magX = ptr.active ? ptr.nx * 14 : 0;
					const magY = ptr.active ? ptr.ny * 14 : 0;

					// 选中通道微定向能量偏移
					const chAngle = BIO_CHANNEL_ANGLES[st.activeChannel];
					const chBiasX = chAngle !== undefined ? Math.cos(chAngle) * 5.5 : 0;
					const chBiasY = chAngle !== undefined ? Math.sin(chAngle) * 5.5 : 0;

					ctx.save();
					ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
					ctx.clearRect(0, 0, BIO_SIZE, BIO_SIZE);

					const cx = BIO_CENTER + chBiasX * 0.4 + Math.sin(elapsed * 19) * tremor * 0.35;
					const cy = BIO_CENTER + chBiasY * 0.4 + Math.cos(elapsed * 23) * tremor * 0.35;

					// 1. 外围生物荧光氛围光晕
					const halo = ctx.createRadialGradient(cx, cy, 18, cx, cy, 134);
					halo.addColorStop(0, "hsla(" + st.hue + ", 90%, " + (dark ? "60%" : "52%") + ", " + (dark ? "0.32" : "0.24") + ")");
					halo.addColorStop(0.55, "hsla(" + ((st.hue + 20) % 360) + ", 84%, 50%, " + (dark ? "0.12" : "0.09") + ")");
					halo.addColorStop(1, "hsla(" + st.hue + ", 80%, 40%, 0)");
					ctx.fillStyle = halo;
					ctx.beginPath();
					ctx.arc(BIO_CENTER, BIO_CENTER, 134, 0, Math.PI * 2);
					ctx.fill();

					// 2. 三重相干 Lissajous 流体能量叶
					const liss = [
						[1.0, 1.35, 13, 11, 66],
						[0.82, 1.12, 16, 14, 60],
						[1.24, 0.78, 11, 15, 55],
					];
					for (let k = 0; k < 3; k++) {
						const lx = cx + Math.cos(t * liss[k][0] + k * 2.094) * liss[k][2] + magX * (0.45 + k * 0.14);
						const ly = cy + Math.sin(t * liss[k][1] + k * 2.094) * liss[k][3] + magY * (0.45 + k * 0.14);
						drawLobe(lx, ly, liss[k][4], t, k, st.hue, dark, breathScale);
					}

					// 3. 光学核体（深海玻璃球心）
					const coreR = 57 * breathScale;
					const coreGrad = ctx.createRadialGradient(
						cx - coreR * 0.28 + magX * 0.25,
						cy - coreR * 0.3 + magY * 0.25,
						4,
						cx, cy, coreR * 1.05
					);
					coreGrad.addColorStop(0, "hsla(" + ((st.hue + 22) % 360) + ", 96%, " + (dark ? "76%" : "68%") + ", 0.92)");
					coreGrad.addColorStop(0.48, "hsla(" + st.hue + ", 86%, " + (dark ? "54%" : "46%") + ", 0.80)");
					coreGrad.addColorStop(0.86, "hsla(" + ((st.hue + 332) % 360) + ", 72%, " + (dark ? "30%" : "32%") + ", 0.74)");
					coreGrad.addColorStop(1, "hsla(" + ((st.hue + 332) % 360) + ", 68%, 20%, 0.42)");
					ctx.fillStyle = coreGrad;
					ctx.beginPath();
					ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
					ctx.fill();

					ctx.strokeStyle = "hsla(" + ((st.hue + 20) % 360) + ", 96%, " + (dark ? "82%" : "72%") + ", 0.46)";
					ctx.lineWidth = 1.2;
					ctx.beginPath();
					ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
					ctx.stroke();

					// 4. 28 枚深海浮游发光微粒（平滑公转 + 指针磁吸）
					const plankton = planktonRef.current;
					for (let i = 0; i < plankton.length; i++) {
						const p = plankton[i];
						const a = p.angle + elapsed * p.speed;
						const r = p.baseR + Math.sin(elapsed * 1.15 + p.phase) * p.drift;
						let px = BIO_CENTER + Math.cos(a) * r;
						let py = BIO_CENTER + Math.sin(a) * r;
						if (ptr.active) {
							const tx = BIO_CENTER + ptr.nx * 96;
							const ty = BIO_CENTER + ptr.ny * 96;
							const dx = tx - px;
							const dy = ty - py;
							const d2 = dx * dx + dy * dy + 900;
							const pull = clampNum(1200 / d2, 0, 0.28);
							px += dx * pull;
							py += dy * pull;
						}
						const alpha = 0.35 + 0.52 * (0.5 + 0.5 * Math.sin(elapsed * 2.1 + p.phase));
						const ph = (st.hue + p.hueShift + 360) % 360;
						ctx.fillStyle = "hsla(" + ph + ", 94%, " + (dark ? "76%" : "48%") + ", " + alpha.toFixed(2) + ")";
						ctx.beginPath();
						ctx.arc(px, py, p.size, 0, Math.PI * 2);
						ctx.fill();
					}

					// 5. 生物钟刻度环与平滑扫掠弧
					ctx.strokeStyle = "hsla(" + st.hue + ", 76%, " + (dark ? "66%" : "44%") + ", 0.22)";
					ctx.lineWidth = 1;
					ctx.beginPath();
					ctx.arc(BIO_CENTER, BIO_CENTER, 111, 0, Math.PI * 2);
					ctx.stroke();

					for (let ti = 0; ti < BIO_TICKS.length; ti++) {
						const tk = BIO_TICKS[ti];
						ctx.strokeStyle = "hsla(" + st.hue + ", 82%, " + (dark ? "70%" : "44%") + ", " + (tk.major ? "0.52" : "0.24") + ")";
						ctx.lineWidth = tk.major ? 1.4 : 0.9;
						ctx.beginPath();
						ctx.moveTo(tk.x1, tk.y1);
						ctx.lineTo(tk.x2, tk.y2);
						ctx.stroke();
					}

					if (st.schedulerOk) {
						const sweepHead = elapsed * 0.58 - Math.PI / 2;
						const sweepLen = 0.85;
						ctx.strokeStyle = "hsla(" + ((st.hue + 18) % 360) + ", 94%, " + (dark ? "68%" : "48%") + ", 0.86)";
						ctx.lineWidth = 2.4;
						ctx.lineCap = "round";
						ctx.beginPath();
						ctx.arc(BIO_CENTER, BIO_CENTER, 111, sweepHead - sweepLen, sweepHead);
						ctx.stroke();

						const bx = BIO_CENTER + Math.cos(sweepHead) * 111;
						const by = BIO_CENTER + Math.sin(sweepHead) * 111;
						ctx.fillStyle = "hsla(" + ((st.hue + 24) % 360) + ", 98%, " + (dark ? "82%" : "52%") + ", 0.96)";
						ctx.beginPath();
						ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
						ctx.fill();
					}

					// 6. 外圈状态环（真发珊瑚红警示虚线 / 演示态琥珀环 / 演练青蓝细虚流）
					ctx.save();
					ctx.translate(BIO_CENTER, BIO_CENTER);
					ctx.rotate(elapsed * (st.dryRun === false ? 0.26 : 0.12));
					if (st.dryRun === false) {
						ctx.strokeStyle = "rgba(235, 76, 76, 0.84)";
						ctx.lineWidth = 1.8;
						ctx.setLineDash([8, 6]);
					} else if (st.demoMode) {
						ctx.strokeStyle = "rgba(235, 168, 38, 0.74)";
						ctx.lineWidth = 1.4;
						ctx.setLineDash([5, 6]);
					} else {
						ctx.strokeStyle = "hsla(" + st.hue + ", 84%, " + (dark ? "66%" : "46%") + ", 0.38)";
						ctx.lineWidth = 1.2;
						ctx.setLineDash([4, 8]);
					}
					ctx.beginPath();
					ctx.arc(0, 0, 124, 0, Math.PI * 2);
					ctx.stroke();
					ctx.restore();

					// 7. 点击能量涟漪
					const now = nowMs();
					const aliveRipples = [];
					for (let ri = 0; ri < ripplesRef.current.length; ri++) {
						const rp = ripplesRef.current[ri];
						const p = (now - rp.t0) / 920;
						if (p >= 1) continue;
						aliveRipples.push(rp);
						const ease = 1 - Math.pow(1 - p, 3);
						const rad = 22 + ease * 114;
						const op = (1 - p) * 0.72;
						ctx.strokeStyle = st.dryRun === false
							? "rgba(235, 76, 76, " + op.toFixed(2) + ")"
							: "hsla(" + ((st.hue + 18) % 360) + ", 94%, " + (dark ? "74%" : "48%") + ", " + op.toFixed(2) + ")";
						ctx.lineWidth = 2.2 * (1 - p * 0.6);
						ctx.beginPath();
						ctx.arc(rp.x, rp.y, rad, 0, Math.PI * 2);
						ctx.stroke();
					}
					ripplesRef.current = aliveRipples;

					ctx.restore();
					if (running && typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
						rafId = window.requestAnimationFrame(renderFrame);
					}
				};

				const stopLoop = () => {
					if (rafId && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
						window.cancelAnimationFrame(rafId);
					}
					rafId = 0;
				};

				const startLoop = () => {
					if (!running || rafId) return;
					if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
					if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
						rafId = window.requestAnimationFrame(renderFrame);
					}
				};

				const onVisChange = () => {
					if (typeof document !== "undefined" && document.visibilityState === "hidden") stopLoop();
					else startLoop();
				};

				if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
					document.addEventListener("visibilitychange", onVisChange);
				}
				startLoop();

				return () => {
					running = false;
					stopLoop();
					if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
						document.removeEventListener("visibilitychange", onVisChange);
					}
				};
			}, [useCanvas]);

			useEffect(() => () => clearTimeout(pulseTimerRef.current), []);

			const spot = spotlightProps();

			const handlePointerMove = (e) => {
				spot.onPointerMove(e);
				try {
					const el = e && e.currentTarget;
					if (!el || typeof el.getBoundingClientRect !== "function") return;
					const r = el.getBoundingClientRect();
					if (!r || !r.width || !r.height) return;
					const nx = clampNum(((Number(e.clientX) || 0) - r.left) / r.width * 2 - 1, -1, 1);
					const ny = clampNum(((Number(e.clientY) || 0) - r.top) / r.height * 2 - 1, -1, 1);
					pointerRef.current = { active: true, nx: nx, ny: ny };
				} catch {}
			};

			const handlePointerLeave = (e) => {
				spot.onPointerLeave(e);
				pointerRef.current = { active: false, nx: 0, ny: 0 };
			};

			const triggerPulse = (e) => {
				let rx = BIO_CENTER;
				let ry = BIO_CENTER;
				try {
					const el = e && e.currentTarget;
					if (el && typeof el.getBoundingClientRect === "function" && e && typeof e.clientX === "number") {
						const r = el.getBoundingClientRect();
						if (r && r.width && r.height) {
							rx = clampNum(((e.clientX - r.left) / r.width) * BIO_SIZE, 40, BIO_SIZE - 40);
							ry = clampNum(((e.clientY - r.top) / r.height) * BIO_SIZE, 40, BIO_SIZE - 40);
						}
					}
				} catch {}
				const t0 = typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
				ripplesRef.current = ripplesRef.current.slice(-4).concat([{ t0: t0, x: rx, y: ry }]);
				if (!useCanvas) {
					setSvgPulse(true);
					clearTimeout(pulseTimerRef.current);
					pulseTimerRef.current = setTimeout(() => setSvgPulse(false), 560);
				}
				if (onPulse) onPulse();
			};

			const badgeText = demoMode ? "演示" : (dryRun === false ? "真发" : "演练");
			const badgeCls = "fy-biocore-badge " + (demoMode ? "is-demo" : (dryRun === false ? "is-live" : "is-dry"));

			return h("div", {
				className: "fy-biocore-wrap" + (dryRun === false ? " is-live" : ""),
				role: "button",
				tabIndex: 0,
				"aria-label": "生命核：" + palette.label + " " + moodVal + "，" + badgeText,
				"data-mode": demoMode ? "demo" : (dryRun === false ? "live" : "dry"),
				"data-dry": dryRun === false ? "false" : "true",
				"data-sched": schedulerOk ? "on" : "off",
				style: {
					"--core-accent": palette.accent,
					"--bio-hue": String(palette.hue),
					"--bio-accent": palette.accent,
					"--bio-glow": palette.glow,
					"--bio-pulse": palette.pulseSec + "s",
				},
				onPointerMove: handlePointerMove,
				onPointerLeave: handlePointerLeave,
				onClick: triggerPulse,
				onKeyDown: (e) => {
					if (e && (e.key === "Enter" || e.key === " ")) {
						if (e.preventDefault) e.preventDefault();
						triggerPulse(null);
					}
				},
			},
				h("div", { className: "fy-biocore-stage" },
					useCanvas
						? h("canvas", {
							ref: canvasRef,
							className: "fy-biocore-canvas",
							width: BIO_SIZE,
							height: BIO_SIZE,
							style: { width: 228, height: 228, maxWidth: "100%", aspectRatio: "1 / 1" },
							"aria-hidden": "true",
						})
						: h(BioCoreSvg, {
							hue: palette.hue,
							schedulerOk: schedulerOk,
							dryRun: dryRun,
							demoMode: demoMode,
							pulse: svgPulse,
						}),
					h("div", {
						className: "fy-biocore-center",
						style: {
							position: "absolute",
							inset: 0,
							display: "flex",
							flexDirection: "column",
							alignItems: "center",
							justifyContent: "center",
							pointerEvents: "none",
							gap: 3,
							textAlign: "center",
						},
					},
						h("span", {
							className: "fy-biocore-label",
							style: { fontSize: 11.5, fontWeight: 600, color: "#ffffff", textShadow: "0 1px 6px rgba(0,0,0,0.45)" },
						}, palette.label),
						h("span", {
							className: "fy-biocore-val",
							style: { fontSize: 28, lineHeight: 1.05, letterSpacing: "-0.03em", color: "#ffffff", textShadow: "0 2px 12px rgba(0,0,0,0.42)" },
						}, String(moodVal)),
						h("span", {
							className: badgeCls,
							style: {
								marginTop: 2,
								padding: "1px 8px",
								fontSize: 10.5,
								fontWeight: 600,
								color: dryRun === false ? "var(--fy-danger)" : (demoMode ? "var(--fy-warn)" : "var(--dsw-alias-label-primary, inherit)"),
							},
						}, badgeText))));
		}

		__test.BioCoreCanvas = BioCoreCanvas;

		// ===== OrbitTopology (T04) =====
		// 五感几何轨道拓扑：中心能量枢纽向 B站 / 抖音 / QQ / 微信 / 小智 ESP32 辐射 5 条流光贝塞尔弧，
		// 下方匹配 5 枚可键盘聚焦的通道节点按钮与可聚焦 <Tip> 摘要，宽窄屏自适应零溢出。

		const ORBIT_HUB = { x: 210, y: 32 };

		const ORBIT_ANCHORS = [
			{ id: "bilibili", label: "B站", tx: 46, ty: 174, cx: 112, cy: 76 },
			{ id: "douyin", label: "抖音", tx: 128, ty: 192, cx: 158, cy: 102 },
			{ id: "qq", label: "QQ", tx: 210, ty: 198, cx: 210, cy: 116 },
			{ id: "wechat", label: "微信", tx: 292, ty: 192, cx: 262, cy: 102 },
			{ id: "esp32", label: "小智 ESP32", tx: 374, ty: 174, cx: 308, cy: 76 },
		];

		function orbitNormState(s) {
			return s === "ok" || s === "warn" || s === "off" ? s : "idle";
		}

		function orbitMetaText(ch, st) {
			if (ch && ch.enabled === false) return "已停";
			if (st === "ok") return "在线";
			if (st === "warn") return "注意";
			if (st === "off") return "离线";
			return "待测";
		}

		function OrbitTopology(props) {
			const rawList = props && Array.isArray(props.channels) ? props.channels : [];
			const byId = {};
			for (let i = 0; i < rawList.length; i++) {
				if (rawList[i] && rawList[i].id) byId[rawList[i].id] = rawList[i];
			}
			const selectedId = props && props.selectedId ? String(props.selectedId) : "";
			const dryRun = !!(props && props.dryRun);
			const onSelect = props && typeof props.onSelect === "function" ? props.onSelect : null;

			const nodes = ORBIT_ANCHORS.map((anchor) => {
				const src = byId[anchor.id];
				const st = orbitNormState(src && src.state);
				return {
					id: anchor.id,
					label: (src && src.label) || anchor.label,
					enabled: src ? src.enabled !== false : false,
					state: st,
					summary: (src && src.summary) || "未检测",
					detail: (src && (src.detail || src.summary)) || "未检测",
					tx: anchor.tx,
					ty: anchor.ty,
					cx: anchor.cx,
					cy: anchor.cy,
				};
			});

			const anchorColor = (st) => (st === "ok"
				? "var(--fy-ok, #16a374)"
				: st === "warn"
					? "var(--fy-warn, #d9941e)"
					: st === "off"
						? "var(--fy-danger, #d94848)"
						: "var(--fy-border-strong, #9aa4b2)");

			return h("div", Object.assign({ className: "fy-orbit-wrap" }, spotlightProps()),
				h("svg", {
					className: "fy-orbit-svg",
					viewBox: "0 0 420 220",
					"aria-hidden": "true",
				},
					h("defs", null,
						h("radialGradient", { id: "fy-orbit-hub-g", cx: "50%", cy: "50%", r: "50%" },
							h("stop", { offset: "0%", stopColor: "var(--fy-accent-2, #22d3ee)", stopOpacity: "0.95" }),
							h("stop", { offset: "55%", stopColor: "var(--fy-accent, #3b6cf6)", stopOpacity: "0.42" }),
							h("stop", { offset: "100%", stopColor: "var(--fy-accent, #3b6cf6)", stopOpacity: "0" }))),

					// 同心天文刻度引导弧（弱对比度精密背景）
					h("circle", {
						className: "fy-orbit-ring",
						cx: ORBIT_HUB.x, cy: ORBIT_HUB.y, r: 66,
						fill: "none", stroke: "currentColor", strokeOpacity: "0.09", strokeWidth: 1,
					}),
					h("circle", {
						className: "fy-orbit-ring",
						cx: ORBIT_HUB.x, cy: ORBIT_HUB.y, r: 118,
						fill: "none", stroke: "currentColor", strokeOpacity: "0.07", strokeWidth: 1, strokeDasharray: "3 7",
					}),
					h("circle", {
						className: "fy-orbit-ring",
						cx: ORBIT_HUB.x, cy: ORBIT_HUB.y, r: 168,
						fill: "none", stroke: "currentColor", strokeOpacity: "0.06", strokeWidth: 1,
					}),

					// 五感辐射弧线（底层精密轨道 + 上层语义流光弧）
					nodes.map((n) => {
						const isOn = selectedId === n.id;
						const pathD = "M " + ORBIT_HUB.x + " " + ORBIT_HUB.y
							+ " Q " + n.cx + " " + n.cy + " " + n.tx + " " + n.ty;
						const arcCls = "fy-orbit-arc is-" + n.state
							+ (dryRun ? " is-dry" : "")
							+ (isOn ? " on" : "");
						return h("g", { key: n.id },
							h("path", {
								className: "fy-orbit-track",
								d: pathD,
								fill: "none",
								stroke: "currentColor",
								strokeOpacity: isOn ? "0.22" : "0.10",
								strokeWidth: isOn ? 2 : 1.2,
							}),
							h("path", {
								className: arcCls,
								d: pathD,
								fill: "none",
								strokeWidth: isOn ? 2.6 : 1.8,
								strokeLinecap: "round",
							}),
							isOn
								? h("circle", {
									className: "fy-orbit-anchor-halo is-" + n.state,
									cx: n.tx, cy: n.ty, r: 11,
									fill: "none", stroke: anchorColor(n.state), strokeOpacity: "0.55", strokeWidth: 1.5,
								})
								: null,
							h("circle", {
								className: "fy-orbit-anchor is-" + n.state + (isOn ? " on" : ""),
								cx: n.tx, cy: n.ty, r: isOn ? 5.2 : 4,
								fill: anchorColor(n.state),
							}));
					}),

					// 顶心能量汇聚枢纽
					h("circle", { cx: ORBIT_HUB.x, cy: ORBIT_HUB.y, r: 16, fill: "url(#fy-orbit-hub-g)" }),
					h("circle", {
						cx: ORBIT_HUB.x, cy: ORBIT_HUB.y, r: 4.5,
						fill: "var(--fy-accent-2, #22d3ee)",
					})),

				h("div", { className: "fy-orbit-nodes", role: "group", "aria-label": "五感通道轨道" },
					nodes.map((n) => {
						const isOn = selectedId === n.id;
						const tipId = "fy-stage-orbit-tip-" + n.id;
						return h(Tip, { key: n.id, id: tipId, trigger: false, text: n.detail },
							h("button", {
								type: "button",
								className: "fy-orbit-node" + (isOn ? " on" : ""),
								"data-stage-ch": n.id,
								"data-state": n.state,
								"data-enabled": n.enabled ? "true" : "false",
								"aria-pressed": isOn ? "true" : "false",
								"aria-describedby": tipId,
								onClick: () => { if (onSelect) onSelect(n.id); },
							},
								h(StatusDot, { state: n.state }),
								h("span", { className: "fy-orbit-node-label" }, n.label),
								h("span", { className: "fy-orbit-node-meta" }, orbitMetaText(n, n.state))));
					})));
		}

		__test.OrbitTopology = OrbitTopology;

		// ===== Living Stage: LatencyWaterfall & ChannelInspector (T05) =====
		// 焦点通道检视舱：承载五通道实时热开关、通道专属动作、QQ 二维码预览、
		// ESP32 分段发光延迟瀑布条 / 语音对话流 / 形象包一键推送，以及原地医生快修抽屉。
		// 纯展示与回调分发：不直接发请求，全部经由 props（确保演示态零写守卫由上层统一拦截）。

		const STAGE_SEV_LABEL = { blocker: "阻断", warn: "注意", info: "提示" };

		function stageSevOf(entry) {
			const s = entry && entry.severity;
			return s === "blocker" || s === "warn" || s === "info" ? s : "warn";
		}

		const STAGE_WF_SEGS = [
			{ key: "vadMs", cls: "seg-vad", label: "VAD", tip: "端点检测（VAD）" },
			{ key: "asrMs", cls: "seg-asr", label: "ASR", tip: "语音识别（ASR）" },
			{ key: "llmFirstMs", cls: "seg-llm", label: "LLM", tip: "LLM 首字延迟" },
			{ key: "ttsFirstMs", cls: "seg-tts", label: "TTS", tip: "TTS 首帧延迟" },
		];

		function stageNumMs(raw) {
			if (raw === null || raw === undefined || raw === "") return null;
			const n = Number(raw);
			return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
		}

		// ===== LatencyWaterfall =====
		// 分段发光延迟瀑布条：各段宽度按 vadMs / asrMs / llmFirstMs / ttsFirstMs 等比映射，
		// 并以等宽数字图例展示各阶段毫秒值与总耗时；无采样时呈现克制空态。
		function LatencyWaterfall(props) {
			const lat = props && props.latency && typeof props.latency === "object" ? props.latency : null;
			const segs = STAGE_WF_SEGS.map((s) => ({
				key: s.key,
				cls: s.cls,
				label: s.label,
				tip: s.tip,
				ms: lat ? stageNumMs(lat[s.key]) : null,
			}));
			const segSum = segs.reduce((acc, s) => acc + (s.ms != null ? s.ms : 0), 0);
			const rawTotal = lat ? stageNumMs(lat.totalMs) : null;
			const hasAny = segs.some((s) => s.ms != null) || rawTotal != null;
			const totalMs = rawTotal != null && rawTotal > 0 ? rawTotal : segSum;

			if (!hasAny) {
				return h("div", { className: "fy-wf-wrap is-empty" },
					h("div", { className: "fy-wf-head" },
						h("span", { className: "fy-wf-title" },
							"语音链路延迟",
							h(Tip, { label: "语音链路延迟说明", text: "展示最近一轮小智语音对话的 VAD → ASR → LLM 首字 → TTS 首帧分段耗时。" })),
						h("span", { className: "fy-wf-empty" }, "暂无采样")),
					h("div", { className: "fy-wf-bar is-empty", "aria-hidden": "true" }));
			}

			const denom = segSum > 0 ? segSum : 1;
			const tipText = segs
				.map((s) => s.tip + "：" + (s.ms != null ? s.ms + "ms" : "—"))
				.concat(["总耗时：" + totalMs + "ms"])
				.join("\n");

			return h("div", { className: "fy-wf-wrap" },
				h("div", { className: "fy-wf-head" },
					h("span", { className: "fy-wf-title" },
						"语音链路延迟",
						h(Tip, { label: "延迟瀑布详情", text: tipText })),
					h("span", { className: "fy-wf-total" }, "总计 " + totalMs + "ms")),
				h("div", { className: "fy-wf-bar", role: "img", "aria-label": "语音链路总耗时 " + totalMs + " 毫秒" },
					segs.map((s) => {
						const pct = s.ms != null && segSum > 0 ? Math.round((s.ms / denom) * 1000) / 10 : 0;
						return h("span", {
							key: s.key,
							className: "fy-wf-seg " + s.cls + (pct > 0 ? " has-val" : ""),
							"data-wf-seg": s.key,
							"data-ms": s.ms != null ? String(s.ms) : "",
							title: s.label + " " + (s.ms != null ? s.ms + "ms" : "—"),
							style: { width: pct + "%" },
						});
					})),
				h("div", { className: "fy-wf-legend" },
					segs.map((s) => h("span", { className: "fy-wf-item", key: s.key },
						h("i", { className: "fy-wf-swatch " + s.cls, "aria-hidden": "true" }),
						s.label + " ",
						h("b", null, s.ms != null ? s.ms + "ms" : "—")))));
		}

		// ===== ChannelInspector =====
		function ChannelInspector(props) {
			const m = props && props.model && typeof props.model === "object" ? props.model : {};
			const channels = Array.isArray(m.channels) ? m.channels : [];
			const ch = channels.find((c) => c && c.id === props.selectedId) || channels[0] || null;
			const doctor = m.doctor && typeof m.doctor === "object"
				? m.doctor
				: { blocker: 0, warn: 0, info: 0, entries: [], fixable: [] };
			const esp = m.esp32 && typeof m.esp32 === "object" ? m.esp32 : {};
			const qqQr = m.qqQr && typeof m.qqQr === "object" ? m.qqQr : null;
			const busy = props.busy || "";
			const doctorOpen = !!props.doctorOpen;
			const onTogglePlatform = props.onTogglePlatform;
			const onChannelAction = props.onChannelAction;
			const onPushAvatar = props.onPushAvatar;
			const onDoctorFix = props.onDoctorFix;
			const onToggleDoctor = props.onToggleDoctor;

			const cardAttrs = Object.assign({
				className: "fy-insp-card",
				"data-insp-mode": doctorOpen ? "doctor" : "channel",
				"data-insp-ch": doctorOpen ? "doctor" : (ch ? ch.id : "none"),
			}, spotlightProps());

			// ── 模式 1：原地医生快修视图 ──
			if (doctorOpen) {
				const entries = Array.isArray(doctor.entries)
					? doctor.entries.filter((e) => e && typeof e === "object" && e.id)
					: [];
				const fixable = Array.isArray(doctor.fixable) ? doctor.fixable : [];
				const blocker = Number(doctor.blocker) || 0;
				const warn = Number(doctor.warn) || 0;
				const docState = blocker > 0 ? "off" : warn > 0 ? "warn" : "ok";

				return h("section", cardAttrs,
					h("div", { className: "fy-insp-doctor" },
						h("div", { className: "fy-insp-head" },
							h("div", { className: "fy-insp-title" },
								h(StatusDot, { state: docState, tipId: "fy-insp-doc-dot" }),
								h("span", { className: "fy-insp-name" }, "诊断与快修"),
								entries.length
									? h("span", { className: "fy-chip fy-insp-chip" },
										"阻断 " + blocker + " · 注意 " + warn)
									: null),
							h("div", { className: "fy-insp-act" },
								h("button", {
									type: "button",
									className: "fy-btn fy-insp-close",
									"aria-label": "关闭诊断快修",
									onClick: () => onToggleDoctor && onToggleDoctor(false),
								}, "关闭"))),
						entries.length === 0
							? h("div", { className: "fy-insp-doc-ok" },
								h(StatusDot, { state: "ok" }),
								"一切正常")
							: h("div", { className: "fy-insp-doc-list" },
								entries.map((entry) => {
									const sev = stageSevOf(entry);
									const fx = entry.fix && typeof entry.fix === "object" ? entry.fix : null;
									const isListedFixable = fixable.indexOf(entry.id) >= 0;
									const canFix = isListedFixable && (!fx || fx.kind === "auto" || fx.kind === "elevated");
									const fixing = busy === ("fix:" + entry.id) || busy === entry.id;
									return h("div", {
										className: "fy-insp-doc-item sev-" + sev,
										key: entry.id,
										"data-doc-id": entry.id,
										"data-sev": sev,
									},
										h("div", { className: "fy-insp-doc-row" },
											h("span", { className: "fy-insp-doc-sev sev-" + sev }, STAGE_SEV_LABEL[sev]),
											h("span", { className: "fy-insp-doc-title" }, String(entry.title || entry.id)),
											canFix
												? h("button", {
													type: "button",
													className: "fy-btn primary fy-insp-fix-btn",
													disabled: !!busy,
													onClick: () => onDoctorFix && onDoctorFix(entry.id),
												}, fixing ? "修复中…" : "一键修复")
												: h("span", { className: "fy-insp-doc-manual" },
													"需手动：" + String((fx && fx.label) || "手动处理"),
													fx && fx.why ? h(Tip, { label: "手动处理说明", text: String(fx.why) }) : null)),
										entry.detail
											? h("div", { className: "fy-insp-doc-detail" }, short(entry.detail, 120))
											: null);
								}))));
			}

			// ── 模式 2：通道冷启动空态 ──
			if (!ch) {
				return h("section", cardAttrs,
					h("div", { className: "fy-insp-head" },
						h("div", { className: "fy-insp-title" },
							h("span", { className: "fy-insp-name" }, "通道检视"))),
					h("div", { className: "fy-insp-body" },
						h("div", { className: "fy-insp-empty-mini" }, "等待通道状态同步")));
			}

			const alertCount = (Number(doctor.blocker) || 0) + (Number(doctor.warn) || 0);
			const chLabel = ch.label || ch.id;
			const detailTip = ch.detail && ch.detail !== ch.summary ? String(ch.detail) : "";

			const renderBody = () => {
				if (ch.id === "bilibili") {
					return h(react.Fragment, null,
						h("div", { className: "fy-insp-meta" },
							h("span", { className: "fy-chip fy-insp-chip" }, ch.summary || "未检测"),
							detailTip ? h(Tip, { label: "B站状态详情", text: detailTip }) : null),
						h("div", { className: "fy-insp-actions" },
							h("button", {
								type: "button",
								className: "fy-btn primary",
								disabled: busy === "bili-watch",
								onClick: () => onChannelAction && onChannelAction("bili-watch"),
							}, busy === "bili-watch" ? "巡航中…" : "静默刷一轮"),
							h("button", {
								type: "button",
								className: "fy-btn",
								disabled: busy === "check:bilibili",
								onClick: () => onChannelAction && onChannelAction("check", "bilibili"),
							}, busy === "check:bilibili" ? "检测中…" : "重新检测"),
							h(Tip, { label: "B站操作说明", text: "静默刷一轮会按已配置策略浏览 B站，发弹幕/评论受底部「演练 / 真发」总闸控制。" })));
				}

				if (ch.id === "douyin") {
					return h(react.Fragment, null,
						h("div", { className: "fy-insp-meta" },
							h("span", { className: "fy-chip fy-insp-chip" }, ch.summary || "未检测"),
							detailTip ? h(Tip, { label: "抖音状态详情", text: detailTip }) : null),
						h("div", { className: "fy-insp-actions" },
							h("button", {
								type: "button",
								className: "fy-btn primary",
								disabled: busy === "douyin-watch",
								onClick: () => onChannelAction && onChannelAction("douyin-watch"),
							}, busy === "douyin-watch" ? "启动中…" : "开始看"),
							h("button", {
								type: "button",
								className: "fy-btn",
								disabled: busy === "check:douyin",
								onClick: () => onChannelAction && onChannelAction("check", "douyin"),
							}, busy === "check:douyin" ? "检测中…" : "重新检测"),
							h(Tip, { label: "抖音操作说明", text: "开始看会触发一轮抖音刷视频；扫码登录与条数上限可在「大肥鱼」设置页配置。" })));
				}

				if (ch.id === "qq") {
					return h(react.Fragment, null,
						h("div", { className: "fy-insp-meta" },
							h("span", { className: "fy-chip fy-insp-chip" }, ch.summary || "未检测"),
							detailTip ? h(Tip, { label: "QQ 状态详情", text: detailTip }) : null),
						h("div", { className: "fy-insp-actions" },
							h("button", {
								type: "button",
								className: "fy-btn primary",
								disabled: busy === "restart-qq",
								onClick: () => onChannelAction && onChannelAction("restart-qq"),
							}, busy === "restart-qq" ? "重启中…" : "重启 QQ"),
							h("button", {
								type: "button",
								className: "fy-btn",
								disabled: busy === "check:qq",
								onClick: () => onChannelAction && onChannelAction("check", "qq"),
							}, busy === "check:qq" ? "检测中…" : "重新检测")),
						qqQr && qqQr.dataUrl
							? h("div", { className: "fy-insp-qr-box" },
								h("img", { className: "fy-conn-qr fy-insp-qr", src: qqQr.dataUrl, alt: "QQ 登录二维码" }),
								h("div", { className: "fy-insp-qr-meta" },
									h("span", null, qqQr.expired ? "二维码已过期" : (qqQr.ageSec != null ? qqQr.ageSec + " 秒前生成" : "手机 QQ 扫码")),
									h(Tip, { label: "QQ 扫码说明", text: "使用手机 QQ 扫描此二维码完成网关登录；如已过期可点「重新检测」刷新。" })))
							: null);
				}

				if (ch.id === "wechat") {
					return h(react.Fragment, null,
						h("div", { className: "fy-insp-meta" },
							h("span", { className: "fy-chip fy-insp-chip" }, ch.summary || "未检测"),
							detailTip ? h(Tip, { label: "微信状态详情", text: detailTip }) : null),
						h("div", { className: "fy-insp-actions" },
							h("button", {
								type: "button",
								className: "fy-btn primary",
								disabled: busy === "restart-wechat",
								onClick: () => onChannelAction && onChannelAction("restart-wechat"),
							}, busy === "restart-wechat" ? "重启中…" : "重启微信"),
							h(Tip, { label: "微信说明", text: "重启微信通道进程以恢复收发心跳；回复节奏等精细参数位于「大肥鱼」设置页。" })));
				}

				if (ch.id === "esp32") {
					const devices = Array.isArray(esp.devices) ? esp.devices : [];
					const onlineCount = devices.length;
					const tokenSet = !!esp.tokenSet;
					const packs = Array.isArray(esp.packs) ? esp.packs : [];
					const okPacks = packs.filter((p) => p && p.ok);
					const firstPack = okPacks[0] || null;
					const firstDeviceId = devices[0] && devices[0].deviceId ? String(devices[0].deviceId) : undefined;
					const recent = Array.isArray(esp.recent) ? esp.recent.slice(-4) : [];
					const canPush = onlineCount > 0 && !!firstPack && busy !== "push-avatar";
					const pushTip = !firstPack
						? "尚未检测到可用形象包，请先构建可用形象资源后再推送。"
						: onlineCount === 0
							? "需要至少 1 台小智设备在线才能推送形象包，请先唤醒设备。"
							: ("推送「" + String(firstPack.name || firstPack.packId) + "」到在线设备；设备将重启两次完成写入。");

					return h(react.Fragment, null,
						h("div", { className: "fy-insp-esp-bar" },
							h("span", { className: "fy-chip fy-insp-chip" },
								h(StatusDot, { state: onlineCount > 0 ? "ok" : (esp.running ? "warn" : "off") }),
								"在线设备 ",
								h("b", null, String(onlineCount))),
							h("span", { className: "fy-chip fy-insp-chip", "data-token-set": tokenSet ? "1" : "0" },
								h(StatusDot, { state: tokenSet ? "ok" : "warn" }),
								tokenSet ? "Token 已配置" : "Token 未配置"),
							h("button", {
								type: "button",
								className: "fy-btn fy-insp-esp-chk",
								disabled: busy === "esp32-selfcheck",
								onClick: () => onChannelAction && onChannelAction("esp32-selfcheck"),
							}, busy === "esp32-selfcheck" ? "自检中…" : "自检")),
						h(LatencyWaterfall, { latency: esp.latency || null }),
						recent.length
							? h("div", { className: "fy-insp-chat", "aria-label": "最近语音对话" },
								recent.map((r, i) => {
									const role = r && r.role;
									const roleCls = role === "assistant" ? "assistant" : role === "user" ? "user" : "";
									const who = role === "assistant" ? "她" : role === "user" ? "用户" : String(role || "系统");
									return h("div", { className: "fy-bubble " + roleCls, key: i },
										h("b", null, who),
										short(r && r.text, 140));
								}))
							: h("div", { className: "fy-insp-empty-mini" }, "暂无语音对话记录"),
						h("div", { className: "fy-insp-avatar-bar" },
							h("span", { className: "fy-chip fy-insp-chip" },
								"形象包 ",
								h("b", null, String(okPacks.length)),
								firstPack && firstPack.name ? " · " + short(firstPack.name, 16) : ""),
							h("button", {
								type: "button",
								className: "fy-btn primary",
								disabled: !canPush,
								onClick: () => onPushAvatar && firstPack && onPushAvatar(firstPack.packId, firstDeviceId),
							}, busy === "push-avatar" ? "推送中…" : "推送形象"),
							h(Tip, { label: "推送形象说明", text: pushTip })),
						esp.lastError
							? h("div", { className: "fy-notice err fy-insp-err", role: "alert" }, short(esp.lastError, 120))
							: null);
				}

				return h("div", { className: "fy-insp-meta" },
					h("span", { className: "fy-chip fy-insp-chip" }, ch.summary || "未检测"),
					detailTip ? h(Tip, { label: "通道详情", text: detailTip }) : null);
			};

			return h("section", cardAttrs,
				h("div", { className: "fy-insp-head" },
					h("div", { className: "fy-insp-title" },
						h(StatusDot, { state: ch.state, tip: ch.detail || ch.summary || undefined, tipId: "fy-insp-dot-" + ch.id }),
						h("span", { className: "fy-insp-name" }, chLabel),
						ch.enabled === false ? h("span", { className: "fy-insp-off-tag" }, "已停用") : null),
					h("div", { className: "fy-insp-act" },
						h(Toggle, {
							on: ch.enabled !== false,
							name: "stage-" + ch.id,
							label: chLabel + " 通道开关",
							disabled: busy === ("plat:" + ch.id),
							onChange: (v) => onTogglePlatform && onTogglePlatform(ch.id, v),
						}),
						onToggleDoctor
							? h("button", {
								type: "button",
								className: "fy-btn fy-insp-doc-btn" + ((Number(doctor.blocker) || 0) > 0 ? " is-danger" : alertCount > 0 ? " is-warn" : ""),
								"aria-label": "打开诊断与快修",
								onClick: () => onToggleDoctor(true),
							}, alertCount > 0 ? ("诊断 " + alertCount) : "诊断")
							: null)),
				h("div", { className: "fy-insp-body" }, renderBody()));
		}

		__test.LatencyWaterfall = LatencyWaterfall;
		__test.ChannelInspector = ChannelInspector;

		// ===== MemoryNebula (T04) =====
		// 确定性黄金角径向力平衡布局（纯数学零随机，确保 ui-shots 逐字节可复现）+ 交互式 SVG 记忆星云。

		const NEBULA_W = 440;
		const NEBULA_H = 210;
		const NEBULA_MAX = 14;
		const NEBULA_GOLDEN_ANGLE = 2.399963229728653;

		function nebulaRound1(v) {
			return Math.round(v * 10) / 10;
		}

		// 纯确定性布局：按 epCount / weight / id 稳定排序、截取前 14 枚话题星点，
		// 黄金角椭圆排布 + 12 轮确定性排斥松弛 + 语义/关键词/星轨连线生成。
		function layoutNebulaNodes(topics, width, height) {
			const w = clampNum(width == null ? NEBULA_W : width, 180, 1200);
			const h = clampNum(height == null ? NEBULA_H : height, 120, 800);
			if (!Array.isArray(topics) || topics.length === 0) return { nodes: [], edges: [] };

			const seen = {};
			const cleaned = [];
			for (let i = 0; i < topics.length; i++) {
				const t = topics[i];
				if (!t || typeof t !== "object") continue;
				const id = String(t.id || t.name || ("tp-" + i));
				if (seen[id]) continue;
				seen[id] = true;
				cleaned.push({
					id: id,
					name: String(t.name || t.id || ("话题 " + (i + 1))),
					parent: t.parent ? String(t.parent) : null,
					epCount: Math.max(0, Number(t.epCount) || 0),
					weight: Number.isFinite(Number(t.weight)) ? Number(t.weight) : 1,
					kw: Array.isArray(t.kw) ? t.kw.map((k) => String(k || "")).filter(Boolean) : [],
				});
			}
			if (!cleaned.length) return { nodes: [], edges: [] };

			cleaned.sort((a, b) => {
				if (b.epCount !== a.epCount) return b.epCount - a.epCount;
				if (b.weight !== a.weight) return b.weight - a.weight;
				return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
			});

			const picked = cleaned.slice(0, NEBULA_MAX);
			let maxEp = 1;
			for (let i = 0; i < picked.length; i++) {
				if (picked[i].epCount > maxEp) maxEp = picked[i].epCount;
			}

			const cx = w * 0.5;
			const cy = h * 0.49;
			const padX = Math.min(44, w * 0.12);
			const padY = Math.min(28, h * 0.15);
			const rx = Math.max(24, w * 0.42 - padX * 0.35);
			const ry = Math.max(20, h * 0.40 - padY * 0.25);

			const nodes = picked.map((t, i) => {
				const ratio = maxEp > 0 ? t.epCount / maxEp : 0;
				const r = nebulaRound1(5.5 + 8.0 * Math.sqrt(clampNum(ratio, 0, 1)));
				let x = cx;
				let y = cy;
				if (i > 0) {
					const frac = Math.sqrt((i + 0.35) / (picked.length + 0.35));
					const theta = -0.42 + i * NEBULA_GOLDEN_ANGLE;
					x = cx + Math.cos(theta) * rx * frac;
					y = cy + Math.sin(theta) * ry * frac;
				} else {
					y = cy - 4;
				}
				return {
					id: t.id,
					name: t.name,
					parent: t.parent,
					x: clampNum(x, padX, w - padX),
					y: clampNum(y, padY, h - padY),
					r: r,
					epCount: t.epCount,
					weight: t.weight,
					kw: t.kw,
					edges: [],
				};
			});

			// 确定性排斥松弛：避免节点与星标重叠，零随机扰动。
			for (let iter = 0; iter < 12; iter++) {
				for (let i = 0; i < nodes.length; i++) {
					for (let j = i + 1; j < nodes.length; j++) {
						const a = nodes[i];
						const b = nodes[j];
						let dx = b.x - a.x;
						let dy = b.y - a.y;
						let dist = Math.sqrt(dx * dx + dy * dy);
						const minDist = a.r + b.r + 24;
						if (dist < minDist) {
							if (dist < 0.001) { dx = 1; dy = 0; dist = 1; }
							const push = (minDist - dist) * 0.42;
							const ux = dx / dist;
							const uy = dy / dist;
							const wA = i === 0 ? 0.2 : 0.5;
							const wB = 1 - wA;
							a.x = clampNum(a.x - ux * push * wA, padX, w - padX);
							a.y = clampNum(a.y - uy * push * wA, padY, h - padY);
							b.x = clampNum(b.x + ux * push * wB, padX, w - padX);
							b.y = clampNum(b.y + uy * push * wB, padY, h - padY);
						}
					}
				}
			}

			const byId = {};
			for (let i = 0; i < nodes.length; i++) {
				nodes[i].x = nebulaRound1(nodes[i].x);
				nodes[i].y = nebulaRound1(nodes[i].y);
				byId[nodes[i].id] = nodes[i];
			}

			const edges = [];
			const edgeKey = {};
			const addEdge = (a, b, kind) => {
				if (!a || !b || a.id === b.id || edges.length >= 24) return;
				const k = a.id < b.id ? (a.id + "::" + b.id) : (b.id + "::" + a.id);
				if (edgeKey[k]) return;
				edgeKey[k] = true;
				a.edges.push(b.id);
				b.edges.push(a.id);
				edges.push({
					id: k,
					from: a.id,
					to: b.id,
					x1: a.x,
					y1: a.y,
					x2: b.x,
					y2: b.y,
					kind: kind,
				});
			};

			// 1. 父子话题连线
			for (let i = 0; i < nodes.length; i++) {
				if (nodes[i].parent && byId[nodes[i].parent]) {
					addEdge(nodes[i], byId[nodes[i].parent], "parent");
				}
			}

			// 2. 共享关键词亲和连线
			for (let i = 0; i < nodes.length; i++) {
				if (!nodes[i].kw.length) continue;
				for (let j = i + 1; j < nodes.length; j++) {
					if (!nodes[j].kw.length) continue;
					let shared = false;
					for (let ki = 0; ki < nodes[i].kw.length; ki++) {
						if (nodes[j].kw.indexOf(nodes[i].kw[ki]) >= 0) { shared = true; break; }
					}
					if (shared) addEdge(nodes[i], nodes[j], "kw");
				}
			}

			// 3. 星轨骨架：让孤立星点连接至最近星邻，构成完整星云
			if (nodes.length > 1) {
				for (let i = 0; i < nodes.length; i++) {
					if (nodes[i].edges.length > 0) continue;
					let best = null;
					let bestD = Infinity;
					for (let j = 0; j < nodes.length; j++) {
						if (i === j) continue;
						const dx = nodes[j].x - nodes[i].x;
						const dy = nodes[j].y - nodes[i].y;
						const d = dx * dx + dy * dy;
						if (d < bestD) { bestD = d; best = nodes[j]; }
					}
					if (best) addEdge(nodes[i], best, "orbit");
				}
			}

			return { nodes: nodes, edges: edges };
		}

		function NebulaEmpty() {
			return h("div", { className: "fy-nebula-empty" },
				h("svg", {
					className: "fy-nebula-empty-svg",
					viewBox: "0 0 440 156",
					"aria-hidden": "true",
				},
					h("ellipse", { cx: 220, cy: 78, rx: 162, ry: 54, fill: "none", stroke: "currentColor", strokeOpacity: "0.10", strokeWidth: 1, strokeDasharray: "4 7" }),
					h("ellipse", { cx: 220, cy: 78, rx: 106, ry: 35, fill: "none", stroke: "currentColor", strokeOpacity: "0.14", strokeWidth: 1 }),
					h("ellipse", { cx: 220, cy: 78, rx: 50, ry: 18, fill: "none", stroke: "var(--fy-accent-2, #22d3ee)", strokeOpacity: "0.28", strokeWidth: 1.2 }),
					h("circle", { cx: 220, cy: 78, r: 4.2, fill: "var(--fy-accent-2, #22d3ee)", fillOpacity: "0.65" }),
					h("circle", { cx: 114, cy: 74, r: 2.2, fill: "var(--fy-accent, #3b6cf6)", fillOpacity: "0.45" }),
					h("circle", { cx: 326, cy: 82, r: 2.6, fill: "var(--fy-accent-2, #22d3ee)", fillOpacity: "0.42" }),
					h("circle", { cx: 266, cy: 48, r: 1.8, fill: "var(--fy-accent, #3b6cf6)", fillOpacity: "0.36" }),
					h("circle", { cx: 168, cy: 108, r: 2.0, fill: "var(--fy-accent-2, #22d3ee)", fillOpacity: "0.34" })),
				h("div", { className: "fy-nebula-empty-cap" }, "静谧深海 · 等待记忆凝聚"));
		}

		function MemoryNebula(props) {
			const mem = props && props.memory && typeof props.memory === "object" ? props.memory : {};
			const counts = mem.counts && typeof mem.counts === "object"
				? mem.counts
				: { today: 0, total: 0, due: 0, alarms: 0 };
			const topics = Array.isArray(mem.topics) ? mem.topics : [];
			const brain = mem.brain && typeof mem.brain === "object" ? mem.brain : null;
			const selectedTopicId = props && props.selectedTopicId ? String(props.selectedTopicId) : "";
			const onPickTopic = props && typeof props.onPickTopic === "function" ? props.onPickTopic : null;

			const [hoveredId, setHoveredId] = useState("");
			const layout = layoutNebulaNodes(topics, NEBULA_W, NEBULA_H);
			const nodes = layout.nodes;
			const edges = layout.edges;

			const activeId = hoveredId || selectedTopicId || "";
			let detailNode = null;
			if (activeId) {
				for (let i = 0; i < nodes.length; i++) {
					if (nodes[i].id === activeId) { detailNode = nodes[i]; break; }
				}
			}
			if (!detailNode && nodes.length) detailNode = nodes[0];

			const neighborSet = {};
			if (activeId) {
				neighborSet[activeId] = true;
				for (let i = 0; i < edges.length; i++) {
					if (edges[i].from === activeId) neighborSet[edges[i].to] = true;
					else if (edges[i].to === activeId) neighborSet[edges[i].from] = true;
				}
			}

			const pick = (node) => {
				if (onPickTopic) onPickTopic(node);
			};

			const modeText = mem.mode === "active" ? "活跃" : (mem.mode === "shadow" ? "影子" : String(mem.mode || ""));

			return h("section", Object.assign({ className: "fy-nebula-card" }, spotlightProps()),
				h("div", { className: "fy-nebula-head" },
					h("div", { className: "fy-nebula-title" },
						"记忆星云",
						modeText ? h("span", { className: "fy-tag", style: { marginLeft: 8 } }, modeText) : null),
					h("div", { className: "fy-nebula-chips fy-nebula-stats" },
						h("span", { className: "fy-chip" }, "今日 ", h("b", null, String(counts.today || 0))),
						h("span", { className: "fy-chip" }, "总计 ", h("b", null, String(counts.total || 0))),
						h("span", { className: "fy-chip" }, "复习 ", h("b", null, String(counts.due || 0))),
						h("span", { className: "fy-chip" }, "闹钟 ", h("b", null, String(counts.alarms || 0))))),

				nodes.length === 0
					? h(NebulaEmpty)
					: h(react.Fragment, null,
						h("div", { className: "fy-nebula-box" },
							h("svg", {
								className: "fy-nebula-svg",
								viewBox: "0 0 440 210",
								role: "img",
								"aria-label": "记忆星云：共 " + nodes.length + " 个核心话题",
							},
							h("defs", null,
								h("radialGradient", { id: "fy-neb-bg-g", cx: "50%", cy: "50%", r: "52%" },
									h("stop", { offset: "0%", stopColor: "var(--fy-accent-2, #22d3ee)", stopOpacity: "0.11" }),
									h("stop", { offset: "100%", stopColor: "var(--fy-accent, #3b6cf6)", stopOpacity: "0" })),
								h("radialGradient", { id: "fy-neb-star-g", cx: "38%", cy: "36%", r: "65%" },
									h("stop", { offset: "0%", stopColor: "#ffffff", stopOpacity: "0.95" }),
									h("stop", { offset: "45%", stopColor: "var(--fy-accent-2, #22d3ee)", stopOpacity: "0.92" }),
									h("stop", { offset: "100%", stopColor: "var(--fy-accent, #3b6cf6)", stopOpacity: "0.86" })),
								h("radialGradient", { id: "fy-neb-star-hot-g", cx: "36%", cy: "34%", r: "66%" },
									h("stop", { offset: "0%", stopColor: "#ffffff", stopOpacity: "1" }),
									h("stop", { offset: "48%", stopColor: "var(--fy-ok, #22c58b)", stopOpacity: "0.96" }),
									h("stop", { offset: "100%", stopColor: "var(--fy-accent-2, #22d3ee)", stopOpacity: "0.92" }))),

							// 星海背景微光与同心椭圆星轨
							h("ellipse", { cx: 220, cy: 103, rx: 196, ry: 88, fill: "url(#fy-neb-bg-g)" }),
							h("ellipse", {
								className: "fy-nebula-guide",
								cx: 220, cy: 103, rx: 176, ry: 78,
								fill: "none", stroke: "currentColor", strokeOpacity: "0.08", strokeWidth: 1, strokeDasharray: "3 7",
							}),
							h("ellipse", {
								className: "fy-nebula-guide",
								cx: 220, cy: 103, rx: 108, ry: 48,
								fill: "none", stroke: "currentColor", strokeOpacity: "0.09", strokeWidth: 1,
							}),

							// 星座弧线连线（使用纯 Q 贝塞尔曲线）
							edges.map((ed) => {
								const isHot = !!(activeId && (ed.from === activeId || ed.to === activeId));
								const mx = nebulaRound1((ed.x1 + ed.x2) * 0.5 + (ed.y1 - ed.y2) * 0.08);
								const my = nebulaRound1((ed.y1 + ed.y2) * 0.5 + (ed.x2 - ed.x1) * 0.08);
								const d = "M " + ed.x1 + " " + ed.y1 + " Q " + mx + " " + my + " " + ed.x2 + " " + ed.y2;
								return h("path", {
									key: ed.id,
									className: "fy-nebula-edge" + (isHot ? " hot is-active" : ""),
									d: d,
									fill: "none",
									strokeWidth: isHot ? 1.8 : 1.05,
								});
							}),

							// 交互式话题星点
							nodes.map((n, idx) => {
								const isSel = selectedTopicId === n.id;
								const isHot = !!(activeId && neighborSet[n.id]);
								const showLabel = idx < 6 || isSel || hoveredId === n.id;
								const titleText = n.name + " · " + n.epCount + " 情景"
									+ (n.kw.length ? " · " + n.kw.join(" / ") : "");
								return h("g", {
									key: n.id,
									className: "fy-nebula-star fy-nebula-node" + (isHot || isSel ? " hot" : "") + (isSel ? " on" : ""),
									role: "button",
									tabIndex: 0,
									"aria-label": n.name + "，" + n.epCount + " 条情景",
									"aria-pressed": isSel ? "true" : "false",
									"data-topic-id": n.id,
									onClick: () => pick(n),
									onMouseEnter: () => setHoveredId(n.id),
									onMouseLeave: () => setHoveredId((cur) => (cur === n.id ? "" : cur)),
									onFocus: () => setHoveredId(n.id),
									onBlur: () => setHoveredId((cur) => (cur === n.id ? "" : cur)),
									onKeyDown: (e) => {
										if (e && (e.key === "Enter" || e.key === " ")) {
											if (e.preventDefault) e.preventDefault();
											pick(n);
										}
									},
								},
									h("title", null, titleText),
									h("circle", {
										className: "fy-nebula-halo",
										cx: n.x, cy: n.y, r: nebulaRound1(n.r + (isSel || hoveredId === n.id ? 6.5 : 3.8)),
										fill: isHot || isSel ? "var(--fy-ok-glow, rgba(46,229,157,0.34))" : "var(--fy-cyan-glow, rgba(34,211,238,0.22))",
									}),
									h("circle", {
										className: "fy-nebula-core",
										cx: n.x, cy: n.y, r: n.r,
										fill: isHot || isSel ? "url(#fy-neb-star-hot-g)" : "url(#fy-neb-star-g)",
									}),
									showLabel
										? h("text", {
											className: "fy-nebula-label",
											x: n.x,
											y: nebulaRound1(Math.min(NEBULA_H - 6, n.y + n.r + 12)),
											textAnchor: "middle",
										}, short(n.name, 6))
										: null);
							}))),

						// 选中/悬停星点详情条
						detailNode
							? h("div", { className: "fy-nebula-detail" },
								h("b", { className: "fy-nebula-detail-name" }, detailNode.name),
								h("span", { className: "fy-nebula-detail-ep" }, detailNode.epCount + " 情景"),
								detailNode.kw.length
									? h("span", { className: "fy-nebula-detail-kws fy-nebula-kws" },
										detailNode.kw.slice(0, 4).map((k) => h("span", { className: "fy-nebula-kw", key: k }, k)))
									: null,
								brain && brain.facts && brain.facts.active > 0
									? h("span", { className: "fy-nebula-kw fy-nebula-detail-brain" }, "事实 " + brain.facts.active)
									: null)
							: null));
		}

		__test.layoutNebulaNodes = layoutNebulaNodes;
		__test.MemoryNebula = MemoryNebula;

		// ===== Living Stage: VitalHeader & CommandDock (T05) =====
		// 顶部生命体征脉搏条与底部悬浮玻璃触控控制坞。
		// 零冗长文字说明：全部解释收进键盘可达 <Tip>（aria-describedby）；严格零直接写请求。

		const STAGE_DOCK_ACTIONS = [
			{ kind: "bili-watch", label: "刷 B站" },
			{ kind: "douyin-watch", label: "看抖音" },
			{ kind: "report", label: "今日日报" },
			{ kind: "review", label: "写复盘" },
			{ kind: "voice-test", label: "试听音色" },
		];

		function stageCollectErrs(errs) {
			if (!errs) return [];
			if (Array.isArray(errs)) return errs.filter(Boolean).map(String);
			if (typeof errs === "object") {
				const out = [];
				for (const k of Object.keys(errs)) {
					if (errs[k]) out.push(k + "：" + String(errs[k]));
				}
				return out;
			}
			return [String(errs)];
		}

		// ===== VitalHeader =====
		function VitalHeader(props) {
			const m = props && props.model && typeof props.model === "object" ? props.model : {};
			const mood = m.mood && typeof m.mood === "object" ? m.mood : {};
			const moodVal = clampNum(mood.value == null ? 62 : mood.value, 0, 100);
			const hunger = clampNum(mood.hunger == null ? 0 : mood.hunger, 0, 100);
			const palette = mood.palette && typeof mood.palette === "object"
				? mood.palette
				: moodPalette(moodVal, hunger);
			const stats = m.todayStats && typeof m.todayStats === "object"
				? m.todayStats
				: { comments: 0, shares: 0, sharesMax: 0 };
			const comments = Number(stats.comments) || 0;
			const shares = Number(stats.shares) || 0;
			const sharesMax = Number(stats.sharesMax) || 0;
			const doctor = m.doctor && typeof m.doctor === "object"
				? m.doctor
				: { blocker: 0, warn: 0, info: 0 };
			const blocker = Number(doctor.blocker) || 0;
			const warn = Number(doctor.warn) || 0;
			const hasAlert = blocker > 0 || warn > 0;
			const errList = stageCollectErrs(props && props.errs);
			const fullscreen = !!(props && props.fullscreen);
			const demoMode = !!(props && (props.demoMode !== undefined ? props.demoMode : m.demoMode));
			const onOpenDoctor = props && props.onOpenDoctor;
			const onOpenCommand = props && props.onOpenCommand;
			const onToggleFullscreen = props && props.onToggleFullscreen;
			const onToggleDemo = props && props.onToggleDemo;

			// 饥饿度微型环形弧（半径 5.5，周长 ≈ 34.56）
			const arcLen = 34.56;
			const arcOff = Math.round(arcLen * (1 - hunger / 100) * 100) / 100;
			const moodTip = "当前情绪值 " + moodVal + "（" + (palette.label || "平静") + "），驱动生命核生物荧光色相与粒子节奏。";
			const hungerTip = "当前饥饿度 " + hunger + "% · 生命核呼吸周期 " + (palette.pulseSec || 4) + " 秒。";
			const statsTip = "今日评论 " + comments + " 条 · 今日分享 " + shares
				+ (sharesMax > 0 ? " / 上限 " + sharesMax : "")
				+ " · 生物钟" + (m.schedulerOk === false ? "已停止" : "运行中");
			const demoTip = "演示态：仅在本地内存渲染高拟真示例数据，所有开关与推送操作均被安全拦截，绝不写入真实配置。";
			const fsTip = fullscreen ? "退出窗口内全屏沉浸模式（Esc / F）" : "在当前窗口内全屏展开生命中枢（快捷键 F，Esc 退出）";

			return h("header", { className: "fy-stage-vhead" },
				h("div", { className: "fy-stage-brand" },
					h("span", {
						className: "fy-stage-emblem",
						"aria-hidden": "true",
						style: { "--emblem-accent": palette.accent || "var(--fy-accent-2)" },
					},
						h("svg", { viewBox: "0 0 24 24", width: 18, height: 18, fill: "none" },
							h("path", {
								d: "M 6.2 12 C 8.8 7.2 14 6.8 19.6 12 C 14 17.2 8.8 16.8 6.2 12 Z",
								stroke: "currentColor",
								strokeWidth: 1.7,
								strokeLinejoin: "round",
							}),
							h("path", {
								d: "M 6 12 L 2.8 8.8 M 6 12 L 2.8 15.2",
								stroke: "currentColor",
								strokeWidth: 1.7,
								strokeLinecap: "round",
							}),
							h("circle", { cx: 14.2, cy: 11.4, r: 1.6, fill: "currentColor" }))),
					h("span", { className: "fy-stage-title" }, "大肥鱼 · 生命中枢")),

				h("div", { className: "fy-stage-vitals", role: "group", "aria-label": "生命体征" },
					h(Tip, { id: "fy-vital-mood-tip", trigger: false, text: moodTip },
						h("span", {
							className: "fy-vital-pill is-mood",
							tabIndex: 0,
							"aria-describedby": "fy-vital-mood-tip",
							style: { "--vital-accent": palette.accent || "var(--fy-accent-2)" },
						},
							h("svg", { className: "fy-vital-wave", viewBox: "0 0 18 14", width: 15, height: 12, fill: "none", "aria-hidden": "true" },
								h("path", { d: "M 1 7 Q 3.5 2 6 7 T 11 7 T 17 7", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" })),
							h("b", null, String(moodVal)),
							h("span", { className: "fy-vital-tag" }, palette.label || "平静"))),

					h(Tip, { id: "fy-vital-hunger-tip", trigger: false, text: hungerTip },
						h("span", {
							className: "fy-vital-pill is-hunger",
							tabIndex: 0,
							"aria-describedby": "fy-vital-hunger-tip",
						},
							h("svg", { className: "fy-vital-arc", viewBox: "0 0 16 16", width: 14, height: 14, fill: "none", "aria-hidden": "true" },
								h("circle", { cx: 8, cy: 8, r: 5.5, stroke: "currentColor", strokeOpacity: 0.2, strokeWidth: 2 }),
								h("circle", {
									cx: 8, cy: 8, r: 5.5,
									stroke: "currentColor",
									strokeWidth: 2,
									strokeLinecap: "round",
									strokeDasharray: String(arcLen),
									strokeDashoffset: String(arcOff),
									transform: "rotate(-90 8 8)",
								})),
							h("b", null, hunger + "%"))),

					h(Tip, { id: "fy-vital-stats-tip", trigger: false, text: statsTip },
						h("span", {
							className: "fy-vital-pill is-stats",
							tabIndex: 0,
							"aria-describedby": "fy-vital-stats-tip",
						},
							h(StatusDot, { state: m.schedulerOk === false ? "warn" : "ok" }),
							"评 ", h("b", null, String(comments)),
							" · 享 ", h("b", null, shares + (sharesMax > 0 ? "/" + sharesMax : "")))),

					hasAlert
						? h("button", {
							type: "button",
							className: "fy-vital-pill fy-vital-btn is-alert" + (blocker > 0 ? " is-blocker" : ""),
							"aria-label": "展开待处理诊断项",
							onClick: () => onOpenDoctor && onOpenDoctor(),
						},
							h(StatusDot, { state: blocker > 0 ? "off" : "warn" }),
							blocker > 0
								? ("阻断 " + blocker + (warn > 0 ? " · 注意 " + warn : ""))
								: ("注意 " + warn))
						: null,

					errList.length > 0
						? h(Tip, { id: "fy-vital-err-tip", trigger: false, text: errList.join("\n") },
							h("span", {
								className: "fy-vital-pill is-degraded",
								tabIndex: 0,
								"aria-describedby": "fy-vital-err-tip",
							},
								h(StatusDot, { state: "warn" }),
								"降级 " + errList.length))
						: null),

				h("div", { className: "fy-stage-vact" },
					h(Tip, { id: "fy-stage-demo-tip", trigger: false, text: demoTip },
						h("button", {
							type: "button",
							className: "fy-vital-pill fy-vital-btn" + (demoMode ? " is-demo" : ""),
							"aria-pressed": demoMode ? "true" : "false",
							"aria-describedby": "fy-stage-demo-tip",
							onClick: () => onToggleDemo && onToggleDemo(!demoMode),
						}, "演示态")),

					h("button", {
						type: "button",
						className: "fy-vital-pill fy-vital-btn fy-vital-cmd",
						"aria-label": "打开快捷命令舱（Ctrl+K）",
						onClick: () => onOpenCommand && onOpenCommand(),
					}, "Ctrl+K"),

					h(Tip, { id: "fy-stage-fs-tip", trigger: false, text: fsTip },
						h("button", {
							type: "button",
							className: "fy-vital-pill fy-vital-btn fy-vital-fs" + (fullscreen ? " is-active" : ""),
							"aria-pressed": fullscreen ? "true" : "false",
							"aria-describedby": "fy-stage-fs-tip",
							onClick: () => onToggleFullscreen && onToggleFullscreen(!fullscreen),
						}, fullscreen ? "退出全屏" : "沉浸全屏"))));
		}

		// ===== CommandDock =====
		function CommandDock(props) {
			const m = props && props.model && typeof props.model === "object" ? props.model : {};
			const dryRun = typeof m.dryRun === "boolean" ? m.dryRun : null;
			const busy = (props && props.busy) || "";
			const onToggleDryRun = props && props.onToggleDryRun;
			const onSelftest = props && props.onSelftest;
			const onQuickAction = props && props.onQuickAction;
			const onRefresh = props && props.onRefresh;
			const onOpenCommand = props && props.onOpenCommand;
			const scanning = busy === "selftest";

			const dockAttrs = Object.assign({
				className: "fy-dock",
				role: "toolbar",
				"aria-label": "生命中枢触控控制坞",
			}, spotlightProps());

			return h("nav", dockAttrs,
				h("div", { className: "fy-dock-left" },
					h(Tip, {
						id: "fy-dock-dryrun-tip",
						trigger: false,
						text: "演练：只思考与记录，不向外部平台发消息；真发：所有平台与硬件动作真实生效。",
					},
						h("span", { className: "fy-dock-seg-wrap", "aria-describedby": "fy-dock-dryrun-tip" },
							h(Segmented, {
								options: [{ value: true, label: "演练" }, { value: false, label: "真发", danger: true }],
								value: dryRun,
								onChange: (v) => onToggleDryRun && onToggleDryRun(v),
							}))),
					h("button", {
						type: "button",
						className: "fy-btn fy-dock-btn" + (scanning ? " scanning" : ""),
						disabled: scanning,
						onClick: () => onSelftest && onSelftest(),
					}, scanning ? "体检中…" : "体检")),

				h("div", { className: "fy-dock-mid" },
					STAGE_DOCK_ACTIONS.map((a) => h("button", {
						key: a.kind,
						type: "button",
						className: "fy-btn fy-dock-pill" + (busy === a.kind ? " is-busy" : ""),
						"data-dock-action": a.kind,
						disabled: busy === a.kind,
						onClick: () => onQuickAction && onQuickAction(a.kind),
					}, a.label))),

				h("div", { className: "fy-dock-right" },
					h("button", {
						type: "button",
						className: "fy-btn fy-icon-btn fy-dock-icon" + (busy === "refresh" ? " is-spinning" : ""),
						title: "刷新状态",
						"aria-label": "刷新",
						disabled: busy === "refresh",
						onClick: () => onRefresh && onRefresh(),
					}, "↻"),
					h("button", {
						type: "button",
						className: "fy-btn fy-dock-kbd",
						title: "快捷命令舱",
						"aria-label": "打开快捷命令舱",
						onClick: () => onOpenCommand && onOpenCommand(),
					}, "⌘K")));
		}

		__test.VitalHeader = VitalHeader;
		__test.CommandDock = CommandDock;

		// ===== LivingStagePage & StageSection (T08) =====
		// 「大肥鱼 · 生命中枢」总装页：整合 VitalHeader、BioCoreCanvas、OrbitTopology、
		// ChannelInspector、MemoryNebula、CommandDock 与尾部 CommandPalette。
		// 支持窗口内沉浸全屏（F / Esc）与纯前端只读「演示态」零写守卫（demoMode === true 时零 POST）。

		const STAGE_CMD_KEYWORDS = {
			bilibili: ["bilibili", "b站", "弹幕", "巡航"],
			douyin: ["douyin", "抖音", "刷视频", "扫码"],
			qq: ["qq", "napcat", "网关", "二维码"],
			wechat: ["wechat", "微信", "心跳"],
			esp32: ["esp32", "小智", "语音", "延迟", "形象"],
		};

		function stageIsEditableTarget(target) {
			if (!target || typeof target !== "object") return false;
			const tag = String(target.tagName || "").toUpperCase();
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
			return !!target.isContentEditable;
		}

		function LivingStagePage() {
			const data = useStageData();
			const [selectedId, setSelectedId] = useState("esp32");
			const [selectedTopicId, setSelectedTopicId] = useState("");
			const [demoMode, setDemoMode] = useState(false);
			const [fullscreen, setFullscreen] = useState(false);
			const [doctorOpen, setDoctorOpen] = useState(false);
			const [cmdOpen, setCmdOpen] = useState(false);
			const [busy, setBusy] = useState("");
			const [notice, setNotice] = useState(null);
			const [pulseCount, setPulseCount] = useState(0);

			const aliveRef = useRef(true);
			const noticeTimerRef = useRef(0);
			const demoRef = useRef(false);
			const cmdOpenRef = useRef(false);
			const fullscreenRef = useRef(false);

			demoRef.current = demoMode;
			cmdOpenRef.current = cmdOpen;
			fullscreenRef.current = fullscreen;

			const model = deriveStageModel(data.raw, demoMode);

			useEffect(() => {
				aliveRef.current = true;
				return () => {
					aliveRef.current = false;
					clearTimeout(noticeTimerRef.current);
				};
			}, []);

			const flash = useCallback((msg, isErr, isDemo) => {
				setNotice({ msg: String(msg || ""), err: !!isErr, demo: !!isDemo });
				clearTimeout(noticeTimerRef.current);
				noticeTimerRef.current = setTimeout(() => {
					if (aliveRef.current) setNotice(null);
				}, 3200);
			}, []);

			// 演示态零写守卫（Review Focus #1）：demoMode === true 时拦截一切写动作，确保零 POST 调用。
			const guardDemo = useCallback(() => {
				if (!demoRef.current) return false;
				flash("演示态：不写入真实配置", false, true);
				return true;
			}, [flash]);

			// 全局快捷键：Ctrl/⌘+K 开关命令舱；Esc 先关命令舱再退全屏；F（非输入态）切换全屏。
			useEffect(() => {
				if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
				const onKeyDown = (e) => {
					if (!e || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
					const key = String(e.key || "");
					if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === "k" || key === "K")) {
						if (typeof e.preventDefault === "function") e.preventDefault();
						setCmdOpen((open) => !open);
						return;
					}
					if (key === "Escape") {
						if (cmdOpenRef.current) {
							if (typeof e.preventDefault === "function") e.preventDefault();
							setCmdOpen(false);
						} else if (fullscreenRef.current) {
							if (typeof e.preventDefault === "function") e.preventDefault();
							setFullscreen(false);
						}
						return;
					}
					if (!cmdOpenRef.current && !e.ctrlKey && !e.metaKey && !e.altKey && (key === "f" || key === "F")) {
						if (stageIsEditableTarget(e.target)) return;
						if (typeof e.preventDefault === "function") e.preventDefault();
						setFullscreen((fs) => !fs);
					}
				};
				window.addEventListener("keydown", onKeyDown);
				return () => {
					if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
						window.removeEventListener("keydown", onKeyDown);
					}
				};
			}, []);

			const handleToggleDemo = useCallback((next) => {
				const on = !!next;
				setDemoMode(on);
				if (on) flash("已进入体验演示态（纯内存预览）", false, true);
				else setNotice(null);
			}, [flash]);

			const onToggleDryRun = useCallback(async (v) => {
				if (guardDemo()) return;
				const nextDry = !!v;
				setBusy("dryrun");
				try {
					await api("/config", { method: "POST", body: JSON.stringify({ guard: { dryRun: nextDry } }) });
					data.applyLocalPatch((prev) => {
						const base = prev && typeof prev === "object" ? prev : {};
						const cfgWrap = base.config && typeof base.config === "object" ? base.config : {};
						const nextCfg = "config" in cfgWrap
							? section(cfgWrap, { config: { guard: { dryRun: nextDry } } })
							: section(cfgWrap, { guard: { dryRun: nextDry } });
						const nextStatus = Object.assign({}, base.status && typeof base.status === "object" ? base.status : {}, {
							dryRun: nextDry,
						});
						return Object.assign({}, base, { config: nextCfg, status: nextStatus });
					});
					flash(nextDry ? "已切回演练模式（不向外发消息）" : "已切至真发模式（平台与硬件真实生效）");
				} catch (e) {
					flash("切换演练/真发失败：" + ((e && e.message) || e), true);
				} finally {
					if (aliveRef.current) setBusy("");
				}
			}, [guardDemo, data.applyLocalPatch, flash]);

			const onTogglePlatform = useCallback(async (key, on) => {
				if (guardDemo()) return;
				const label = STAGE_CHANNEL_LABELS[key] || key;
				const nextOn = !!on;
				setBusy("plat:" + key);
				try {
					const r = await api("/platforms", { method: "POST", body: JSON.stringify({ key: key, on: nextOn }) });
					data.applyLocalPatch((prev) => {
						const base = prev && typeof prev === "object" ? prev : {};
						const platPatch = r && r.platforms && typeof r.platforms === "object"
							? r.platforms
							: { [key]: nextOn };
						const cfgWrap = base.config && typeof base.config === "object" ? base.config : {};
						const nextCfg = "config" in cfgWrap
							? section(cfgWrap, { config: { platforms: platPatch } })
							: section(cfgWrap, { platforms: platPatch });
						const next = Object.assign({}, base, {
							config: nextCfg,
							platforms: Object.assign({}, base.platforms && typeof base.platforms === "object" ? base.platforms : {}, platPatch),
						});
						if (r && r.services && typeof r.services === "object") {
							next.services = { ok: true, services: r.services };
						}
						if (key === "esp32" && base.esp32 && typeof base.esp32 === "object") {
							next.esp32 = Object.assign({}, base.esp32, { enabled: nextOn });
						}
						return next;
					});
					const errs = r && Array.isArray(r.errors) ? r.errors.filter(Boolean) : [];
					flash((nextOn ? "已开启：" : "已关闭：") + label + (errs.length ? "（" + errs.join("；") + "）" : ""), errs.length > 0);
				} catch (e) {
					flash((nextOn ? "开启失败：" : "关闭失败：") + label + "：" + ((e && e.message) || e), true);
				} finally {
					if (aliveRef.current) setBusy("");
				}
			}, [guardDemo, data.applyLocalPatch, flash]);

			const onChannelAction = useCallback(async (kind, target) => {
				if (guardDemo()) return;
				if (kind === "bili-watch") {
					setBusy("bili-watch");
					try {
						const r = await api("/bili-watch", { method: "POST", body: JSON.stringify({ max: 2 }) });
						flash(r && r.ok !== false ? (r.note || "B站静默刷已开始") : ((r && r.errors) || []).join("；") || "启动失败", !(r && r.ok !== false));
					} catch (e) {
						flash("启动 B站静默刷失败：" + ((e && e.message) || e), true);
					} finally {
						if (aliveRef.current) setBusy("");
					}
					return;
				}
				if (kind === "douyin-watch") {
					setBusy("douyin-watch");
					try {
						const r = await api("/watch", { method: "POST", body: JSON.stringify({ duration: 10, max: 3 }) });
						flash(r && r.ok !== false ? (r.note || "抖音自主观看已开始") : ((r && r.errors) || []).join("；") || "启动失败", !(r && r.ok !== false));
					} catch (e) {
						flash("启动抖音自主观看失败：" + ((e && e.message) || e), true);
					} finally {
						if (aliveRef.current) setBusy("");
					}
					return;
				}
				if (kind === "check") {
					const t = String(target || "");
					setBusy("check:" + t);
					try {
						await api("/connections/check", { method: "POST", body: JSON.stringify({ target: t }) });
						await data.reload();
						flash((STAGE_CHANNEL_LABELS[t] || t || "通道") + " 已重新检测");
					} catch (e) {
						flash((STAGE_CHANNEL_LABELS[t] || t || "通道") + " 检测失败：" + ((e && e.message) || e), true);
					} finally {
						if (aliveRef.current) setBusy("");
					}
					return;
				}
				if (kind === "restart-qq" || kind === "restart-wechat") {
					const svcTarget = kind === "restart-qq" ? "qq" : "wechat";
					setBusy(kind);
					try {
						const r = await api("/services", { method: "POST", body: JSON.stringify({ target: svcTarget, action: "restart" }) });
						await data.reload();
						flash(r && r.ok !== false
							? (svcTarget === "qq" ? "QQ 服务已重启" : "微信服务已重启")
							: (((r && r.errors) || []).join("；") || "重启失败"), !(r && r.ok !== false));
					} catch (e) {
						flash((svcTarget === "qq" ? "QQ" : "微信") + " 重启失败：" + ((e && e.message) || e), true);
					} finally {
						if (aliveRef.current) setBusy("");
					}
					return;
				}
				if (kind === "esp32-selfcheck") {
					setBusy("esp32-selfcheck");
					try {
						const r = await api("/esp32/selfcheck", { method: "POST" }, { allowNotOk: true });
						const ok = !!(r && r.ok === true && (!Array.isArray(r.checks) || r.checks.every((c) => c && c.ok)));
						await data.reload();
						flash(ok ? "小智 ESP32 自检通过 ✓" : ("小智自检异常：" + ((r && r.error) || "请查看通道状态")), !ok);
					} catch (e) {
						flash("小智自检失败：" + ((e && e.message) || e), true);
					} finally {
						if (aliveRef.current) setBusy("");
					}
				}
			}, [guardDemo, data.reload, flash]);

			const onPushAvatar = useCallback(async (packId, deviceId) => {
				if (guardDemo()) return;
				if (!packId) return;
				setBusy("push-avatar");
				try {
					const body = { packId: packId };
					if (deviceId) body.deviceId = deviceId;
					const r = await api("/esp32/avatar/push", { method: "POST", body: JSON.stringify(body) }, { allowNotOk: true });
					const ok = !!(r && r.ok !== false);
					flash(ok ? "形象包已推送，设备重启中" : ("推送失败：" + ((r && r.error) || "未知错误")), !ok);
				} catch (e) {
					flash("推送形象失败：" + ((e && e.message) || e), true);
				} finally {
					if (aliveRef.current) setBusy("");
				}
			}, [guardDemo, flash]);

			const onDoctorFix = useCallback(async (id) => {
				if (guardDemo()) return;
				if (!id) return;
				setBusy("fix:" + id);
				try {
					const r = await api("/doctor/fix", { method: "POST", body: JSON.stringify({ id: id }) }, { allowNotOk: true });
					await data.reloadDoctor();
					await data.reload();
					if (r && (r.verified === true || r.ok === true)) {
						flash("已修复，重新探测通过");
					} else if (r && r.pending === true) {
						flash(String(r.error || "已请求提权，请在系统弹窗确认后刷新"));
					} else if (r && (r.manual === true || r.code === "E_MANUAL_FIX")) {
						const why = (r.fix && (r.fix.why || r.fix.label)) || r.error || "需手动处理";
						flash("需手动处理：" + String(why), true);
					} else {
						flash(String((r && r.error) || "已尝试修复，请查看诊断结果"), true);
					}
				} catch (e) {
					flash("修复失败：" + ((e && e.message) || e), true);
				} finally {
					if (aliveRef.current) setBusy("");
				}
			}, [guardDemo, data.reloadDoctor, data.reload, flash]);

			const onQuickAction = useCallback(async (kind) => {
				if (guardDemo()) return;
				if (kind === "bili-watch" || kind === "douyin-watch") {
					return onChannelAction(kind);
				}
				if (kind === "report") {
					setBusy("report");
					try {
						const r = await api("/report", { method: "POST", body: JSON.stringify({ days: 1 }) });
						flash(r && r.ok !== false ? ("日报已生成" + (r.path ? "：" + r.path : "")) : (((r && r.errors) || []).join("；") || "生成失败"), !(r && r.ok !== false));
					} catch (e) {
						flash("生成日报失败：" + ((e && e.message) || e), true);
					} finally {
						if (aliveRef.current) setBusy("");
					}
					return;
				}
				if (kind === "review") {
					setBusy("review");
					try {
						const r = await api("/review", { method: "POST", body: JSON.stringify({ days: 1 }) });
						flash(r && r.ok !== false ? "复盘已写进私人日记" : (((r && r.errors) || []).join("；") || "复盘失败"), !(r && r.ok !== false));
					} catch (e) {
						flash("复盘失败：" + ((e && e.message) || e), true);
					} finally {
						if (aliveRef.current) setBusy("");
					}
					return;
				}
				if (kind === "voice-test") {
					setBusy("voice-test");
					try {
						await api("/voice-test", { method: "POST", body: JSON.stringify({}) });
						flash("音色试听已发送");
					} catch (e) {
						flash("试听失败：" + ((e && e.message) || e), true);
					} finally {
						if (aliveRef.current) setBusy("");
					}
				}
			}, [guardDemo, onChannelAction, flash]);

			const onSelftest = useCallback(async () => {
				if (guardDemo()) return;
				setBusy("selftest");
				try {
					const r = await api("/selftest", { method: "POST" }, { allowNotOk: true });
					const ok = !!(r && r.ok);
					flash(ok ? "体检通过 ✓" : "体检存在异常项，可在设置页查看明细", !ok);
				} catch (e) {
					flash("体检失败：" + ((e && e.message) || e), true);
				} finally {
					if (aliveRef.current) setBusy("");
				}
			}, [guardDemo, flash]);

			const onRefresh = useCallback(async () => {
				if (demoRef.current) {
					flash("演示态：当前展示内置快照", false, true);
					return;
				}
				setBusy("refresh");
				try {
					await data.reload();
					flash("生命中枢状态已刷新");
				} finally {
					if (aliveRef.current) setBusy("");
				}
			}, [data.reload, flash]);

			const docAlerts = (Number(model.doctor && model.doctor.blocker) || 0) + (Number(model.doctor && model.doctor.warn) || 0);
			const stageCommands = model.channels.map((ch) => ({
				id: "stage-ch-" + ch.id,
				group: "五感通道",
				title: "检视 " + ch.label + " 通道",
				keywords: STAGE_CMD_KEYWORDS[ch.id] || [ch.id, ch.label],
				badge: ch.state === "ok" ? "在线" : ch.state === "warn" ? "注意" : ch.state === "off" ? "离线" : "待测",
				run: () => {
					setSelectedId(ch.id);
					setDoctorOpen(false);
				},
			})).concat([
				{
					id: "stage-fullscreen",
					group: "舞台视图",
					title: fullscreen ? "退出沉浸全屏" : "进入沉浸全屏",
					keywords: ["fullscreen", "全屏", "沉浸", "f"],
					shortcut: "F",
					run: () => setFullscreen((v) => !v),
				},
				{
					id: "stage-demo",
					group: "舞台视图",
					title: demoMode ? "退出体验演示态" : "切入体验演示态（只读）",
					keywords: ["demo", "演示", "预览", "沙盒"],
					badge: demoMode ? "演示中" : "只读",
					run: () => handleToggleDemo(!demoMode),
				},
				{
					id: "stage-doctor",
					group: "舞台视图",
					title: "打开诊断与快修",
					keywords: ["doctor", "诊断", "修复", "待处理", "告警"],
					badge: docAlerts > 0 ? (docAlerts + " 项") : "正常",
					run: () => setDoctorOpen(true),
				},
				{
					id: "stage-refresh",
					group: "舞台视图",
					title: "刷新生命中枢状态",
					keywords: ["refresh", "刷新", "同步", "重试"],
					run: () => onRefresh(),
				},
				{
					id: "stage-dryrun",
					group: "安全与体检",
					title: model.dryRun ? "切换为真发模式" : "切回演练模式",
					keywords: ["dryrun", "演练", "真发", "安全"],
					danger: !!model.dryRun,
					badge: model.dryRun ? "高危" : "安全",
					run: () => onToggleDryRun(!model.dryRun),
				},
				{
					id: "stage-selftest",
					group: "安全与体检",
					title: "执行全链路体检",
					keywords: ["selftest", "体检", "自检"],
					run: () => onSelftest(),
				},
				{
					id: "stage-act-bili",
					group: "快捷行动",
					title: "刷 B站（静默一轮）",
					keywords: ["bili", "b站", "刷"],
					run: () => onQuickAction("bili-watch"),
				},
				{
					id: "stage-act-douyin",
					group: "快捷行动",
					title: "看抖音（开始一轮）",
					keywords: ["douyin", "抖音", "看"],
					run: () => onQuickAction("douyin-watch"),
				},
				{
					id: "stage-act-report",
					group: "快捷行动",
					title: "生成今日日报",
					keywords: ["report", "日报"],
					run: () => onQuickAction("report"),
				},
				{
					id: "stage-act-review",
					group: "快捷行动",
					title: "写今日复盘",
					keywords: ["review", "复盘", "日记"],
					run: () => onQuickAction("review"),
				},
				{
					id: "stage-act-voice",
					group: "快捷行动",
					title: "试听音色",
					keywords: ["voice", "音色", "试听"],
					run: () => onQuickAction("voice-test"),
				},
			]);

			return h("div", {
				className: "fy-stage" + (fullscreen ? " fy-stage-fullscreen" : "") + (demoMode ? " is-demo" : ""),
				"data-demo": demoMode ? "true" : "false",
				"data-fullscreen": fullscreen ? "true" : "false",
				"data-pulse": String(pulseCount),
			},
				h("div", { className: "fy-stage-shell" },
					h(VitalHeader, {
						model: model,
						errs: demoMode ? null : data.errs,
						fullscreen: fullscreen,
						demoMode: demoMode,
						onOpenDoctor: () => setDoctorOpen(true),
						onOpenCommand: () => setCmdOpen(true),
						onToggleFullscreen: (v) => setFullscreen(!!v),
						onToggleDemo: handleToggleDemo,
					}),
					notice
						? h("div", {
							className: "fy-stage-notice fy-notice"
								+ (notice.err ? " err" : "")
								+ (notice.demo ? " is-demo" : ""),
							role: notice.err ? "alert" : "status",
							"aria-live": "polite",
						},
							h("span", null, notice.msg),
							h("button", {
								type: "button",
								className: "fy-btn",
								"aria-label": "关闭提示",
								style: { padding: "2px 8px", fontSize: 11.5 },
								onClick: () => setNotice(null),
							}, "×"))
						: null,
					h("div", { className: "fy-stage-main" },
						h("div", { className: "fy-stage-hero-col" },
							h(BioCoreCanvas, {
								mood: model.mood,
								schedulerOk: model.schedulerOk,
								dryRun: model.dryRun,
								demoMode: demoMode,
								activeChannel: selectedId,
								onPulse: () => setPulseCount((c) => c + 1),
							}),
							h(OrbitTopology, {
								channels: model.channels,
								selectedId: selectedId,
								dryRun: model.dryRun,
								onSelect: (id) => {
									setSelectedId(id);
									setDoctorOpen(false);
								},
							})),
						h("div", { className: "fy-stage-side-col" },
							h(ChannelInspector, {
								model: model,
								selectedId: selectedId,
								busy: busy,
								doctorOpen: doctorOpen,
								onTogglePlatform: onTogglePlatform,
								onChannelAction: onChannelAction,
								onPushAvatar: onPushAvatar,
								onDoctorFix: onDoctorFix,
								onToggleDoctor: (open) => setDoctorOpen(!!open),
							}),
							h(MemoryNebula, {
								memory: model.memory,
								selectedTopicId: selectedTopicId,
								onPickTopic: (node) => setSelectedTopicId((cur) => (node && node.id ? (cur === node.id ? "" : node.id) : "")),
							}))),
					h(CommandDock, {
						model: model,
						busy: busy,
						onToggleDryRun: onToggleDryRun,
						onSelftest: onSelftest,
						onQuickAction: onQuickAction,
						onRefresh: onRefresh,
						onOpenCommand: () => setCmdOpen(true),
					})),
				h(CommandPalette, {
					open: cmdOpen,
					onClose: () => setCmdOpen(false),
					title: "生命中枢 · 快捷命令舱",
					placeholder: "搜索通道、全屏、演示态或快捷指令…",
					commands: stageCommands,
				}));
		}

		function StageSection() {
			useStyles();
			return h(LivingStagePage);
		}

		__test.LivingStagePage = LivingStagePage;
		__test.StageSection = StageSection;

		exports.name = name;
		exports.inject = inject;
		exports.apply = apply;
		exports.__test = __test;
		return module.exports;
	},
});
