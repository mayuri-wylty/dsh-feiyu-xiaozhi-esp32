/**
 * dsh-feiyu —— 浏览器半边（DSH 原生设置页）
 *
 * 和 dsh-purge / 官方 dsh-client-ui-* 同一套契约：
 *   · 本文件由 dsh-client-modules 通过 package.json 的 exports["./client"] +
 *     dsh.client 声明发现，用 window.__ModuleLoader__ 包装成客户端模块；
 *   · inject: ["slots", "layout"] —— 等 slots / layout 服务就绪再 apply（layout 用于侧栏页面间跳转）；
 *   · 设置页注册 settings.section「大肥鱼」（纯配置）；会话页侧栏注册 sidebar.panellist + main：
 *     「大肥鱼 · 世界」（feiyu-world）与「大肥鱼 · 记忆」（feiyu-memory）。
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
		const inject = ["slots", "layout"];

		// 宿主上下文引用（由 apply(ctx) 注入）：用于会话页侧栏面板间跨屏跳转（layout.selectPanel）
		let __hostCtx = null;
		function setHostCtx(ctx) { __hostCtx = ctx || null; }
		function navigateToPanel(panelId) {
			try {
				const lay = __hostCtx && (typeof __hostCtx.get === "function" ? __hostCtx.get("layout") : __hostCtx.layout);
				if (lay && typeof lay.selectPanel === "function") {
					lay.selectPanel(panelId);
					return true;
				}
			} catch {}
			return false;
		}

		// 测试注册表：各片段在自己末尾把要暴露的纯函数/组件挂上来（`__test.X = X;`），
		// footer 统一 `exports.__test = __test`。这样每条泳道只改自己的片段，不用抢同一段字面量。
		const __test = { navigateToPanel: navigateToPanel };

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

		// ── 设计系统 Token · 动效物理曲线 · 光学基础原语（Liquid Glass Sanctuary × Optical Glass）──
		const CSS_TOKENS = `
@property --fy-prism-deg{syntax:'<angle>';inherits:false;initial-value:125deg}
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
  --fy-glass-bg:rgba(255,255,255,.74);
  --fy-glass-pod:rgba(255,255,255,.84);
  --fy-specular-top:rgba(255,255,255,.88);
  --fy-glass-shadow:0 10px 32px -12px rgba(15,23,42,.14),0 2px 6px rgba(15,23,42,.05);
  --fy-water-0:#f3f8fc;
  --fy-water-1:#e1eff9;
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
  --fy-glass-bg:rgba(13,20,36,.64);
  --fy-glass-pod:rgba(14,22,38,.78);
  --fy-specular-top:rgba(255,255,255,.14);
  --fy-glass-shadow:0 18px 46px -12px rgba(0,0,0,.62),0 0 0 1px rgba(255,255,255,.06);
  --fy-water-0:#060b16;
  --fy-water-1:#0d1a30;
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
  --fy-glass-bg:rgba(13,20,36,.64);
  --fy-glass-pod:rgba(14,22,38,.78);
  --fy-specular-top:rgba(255,255,255,.14);
  --fy-glass-shadow:0 18px 46px -12px rgba(0,0,0,.62),0 0 0 1px rgba(255,255,255,.06);
  --fy-water-0:#060b16;
  --fy-water-1:#0d1a30;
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

.fy-seg{position:relative;display:inline-flex;padding:2px;gap:2px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);border-radius:10px;overflow:hidden}
.fy-seg-thumb{position:absolute;top:2px;bottom:2px;left:0;border-radius:7px;pointer-events:none;opacity:0;
  width:var(--seg-w,0px);transform:translateX(var(--seg-x,0px));
  background:linear-gradient(135deg,var(--fy-accent),color-mix(in srgb,var(--fy-accent) 82%,var(--fy-accent-2)));
  box-shadow:0 2px 8px -2px var(--fy-accent-glow);
  transition:transform .3s var(--fy-ease-spring),width .24s var(--fy-ease-expo),background .22s,opacity .15s}
.fy-seg.has-thumb .fy-seg-thumb{opacity:1}
.fy-seg-thumb.danger{background:linear-gradient(135deg,var(--fy-danger),#e85d5d);box-shadow:0 2px 10px -2px var(--fy-danger-glow)}
.fy-seg-opt{position:relative;z-index:1;background:transparent;border:0;border-radius:7px;
  color:var(--dsw-alias-label-secondary,#6b7480);padding:4px 13px;font:inherit;font-size:12.5px;font-weight:500;cursor:pointer;
  transition:background .22s var(--fy-ease-expo),color .18s,box-shadow .22s,transform .16s var(--fy-ease-spring)}
.fy-seg-opt:hover:not(.on){color:var(--dsw-alias-label-primary,inherit);background:color-mix(in srgb,currentColor 6%,transparent)}
.fy-seg-opt:active{transform:scale(.96)}
.fy-seg-opt.on{background:linear-gradient(135deg,var(--fy-accent),color-mix(in srgb,var(--fy-accent) 82%,var(--fy-accent-2)));color:#fff;box-shadow:0 2px 8px -2px var(--fy-accent-glow)}
.fy-seg-opt.danger.on{background:linear-gradient(135deg,var(--fy-danger),#e85d5d);color:#fff;box-shadow:0 2px 10px -2px var(--fy-danger-glow)}
.fy-seg.has-thumb .fy-seg-opt.on,.fy-seg.has-thumb .fy-seg-opt.danger.on{background:transparent;box-shadow:none}

/* ── 触感概率滑条与棱镜玻璃原语 ── */
.fy-prob{display:inline-flex;align-items:center;gap:9px;flex-wrap:wrap;min-width:0;flex:1 1 220px}
.fy-range-wrap{position:relative;display:inline-flex;align-items:center;flex:1 1 116px;min-width:100px;max-width:210px;height:24px}
.fy-range{-webkit-appearance:none;appearance:none;width:100%;height:6px;border-radius:999px;outline:none;cursor:pointer;
  background:linear-gradient(90deg,var(--fy-accent) 0%,var(--fy-accent-2) var(--pct,50%),var(--fy-surface-well) var(--pct,50%));
  border:1px solid color-mix(in srgb,var(--fy-border-subtle) 85%,transparent);transition:box-shadow .2s}
.fy-range:focus-visible{box-shadow:0 0 0 3px var(--fy-accent-glow)}
.fy-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:16px;height:16px;border-radius:50%;
  background:#fff;border:2px solid var(--fy-accent);box-shadow:0 2px 8px -1px var(--fy-accent-glow),0 0 0 1px rgba(255,255,255,.6);
  transition:transform .2s var(--fy-ease-spring),box-shadow .2s}
.fy-range:hover::-webkit-slider-thumb{transform:scale(1.14);box-shadow:0 3px 12px var(--fy-accent-glow)}
.fy-range:active::-webkit-slider-thumb{transform:scale(1.22)}
.fy-range-val{min-width:40px;text-align:center;font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;
  padding:2px 7px;border-radius:999px;background:color-mix(in srgb,var(--fy-accent) 12%,var(--fy-surface-well));
  color:var(--fy-accent);border:1px solid color-mix(in srgb,var(--fy-accent) 24%,transparent)}
@keyframes fy-prism-spin{0%{--fy-prism-deg:0deg}100%{--fy-prism-deg:360deg}}
.fy-prism-glass{position:relative;background:var(--fy-glass-bg);backdrop-filter:blur(16px) saturate(160%);-webkit-backdrop-filter:blur(16px) saturate(160%);
  box-shadow:inset 0 1px 0 var(--fy-specular-top),var(--fy-glass-shadow)}
.fy-prism-glass::after{content:"";position:absolute;inset:0;border-radius:inherit;padding:1px;pointer-events:none;
  background:conic-gradient(from var(--fy-prism-deg) at var(--mx,50%) var(--my,50%),
    transparent 0deg 55deg,rgba(56,217,255,.58) 115deg,rgba(255,168,224,.46) 160deg,rgba(255,226,130,.44) 205deg,transparent 265deg 360deg);
  -webkit-mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0);
  -webkit-mask-composite:xor;mask-composite:exclude;opacity:calc(.34 + var(--spot-o,0) * .54);transition:opacity .28s var(--fy-ease-expo)}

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
.fy-avatar::after{content:"";position:absolute;inset:1px;border-radius:inherit;pointer-events:none;
  background:linear-gradient(160deg,rgba(255,255,255,.34),transparent 46%);mix-blend-mode:soft-light}
.fy-avatar .fy-koi-glyph{position:relative;color:var(--fy-accent);filter:drop-shadow(0 1px 5px var(--fy-accent-glow));
  transform-origin:68% 50%;transition:transform .5s var(--fy-ease-spring),color .24s,filter .26s}
.fy-avatar:hover .fy-koi-glyph{color:var(--fy-accent-2);transform:rotate(-9deg) translateX(1px);filter:drop-shadow(0 2px 8px var(--fy-cyan-glow))}
/* 前往大肥鱼世界：状态点随生物钟呼吸（ok 绿 / warn 琥珀 / idle 灰） */
.fy-portal-btn{gap:7px;padding:5px 12px 5px 10px;font-weight:600;white-space:nowrap;
  border-color:color-mix(in srgb,var(--fy-accent) 30%,var(--fy-border-subtle));
  background:linear-gradient(135deg,color-mix(in srgb,var(--fy-accent) 12%,var(--fy-surface-elevated)),color-mix(in srgb,var(--fy-accent-2) 8%,var(--fy-surface-well)))}
.fy-portal-btn:hover:not(:disabled){border-color:var(--fy-accent);box-shadow:0 6px 18px -6px var(--fy-accent-glow),0 0 14px -4px var(--fy-cyan-glow)}
.fy-portal-btn svg{flex:none;transition:transform .24s var(--fy-ease-spring)}
.fy-portal-btn:hover svg{transform:translate(2px,-2px)}
.fy-portal-dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-portal-btn[data-state="ok"] .fy-portal-dot{background:var(--fy-ok);box-shadow:0 0 8px var(--fy-ok-glow);animation:fy-pulse-ring 2.8s var(--fy-ease-expo) infinite}
.fy-portal-btn[data-state="warn"] .fy-portal-dot{background:var(--fy-warn);box-shadow:0 0 8px var(--fy-warn-glow);animation:fy-pulse-warn 2.4s var(--fy-ease-expo) infinite}
.fy-h1{font-size:16px;font-weight:700;letter-spacing:-.02em;line-height:1.25}

/* ── 黏性工作台分类导航坞（供 T07 总装与设置页共用）── */
.fy-wb-nav{position:sticky;top:6px;z-index:30;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 10px;
  padding:6px 8px;border-radius:14px;border:1px solid var(--fy-border-subtle);
  background:color-mix(in srgb,var(--fy-surface-elevated) 84%,transparent);
  backdrop-filter:var(--fy-blur);-webkit-backdrop-filter:var(--fy-blur);
  box-shadow:var(--fy-shadow-card);transition:border-color .2s var(--fy-ease-snappy),box-shadow .24s var(--fy-ease-expo)}
.fy-wb-nav:hover{border-color:var(--fy-border-strong)}
.fy-wb-pills{position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:4px;min-width:0}
/* 滑动光学胶囊：ref 回调写 --pill-x/y/w/h；有滑块时选中胶囊自身变透明，由滑块承载渐变 */
.fy-wb-slider{position:absolute;left:0;top:0;width:var(--pill-w,0);height:var(--pill-h,0);border-radius:999px;pointer-events:none;
  transform:translate(var(--pill-x,0),var(--pill-y,0));opacity:0;
  background:linear-gradient(135deg,var(--fy-accent),color-mix(in srgb,var(--fy-accent) 76%,var(--fy-accent-2)));
  box-shadow:0 3px 12px -3px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.28)}
.fy-wb-pills.has-slider .fy-wb-slider{opacity:1;transition:transform .34s var(--fy-ease-spring),width .28s var(--fy-ease-expo),height .28s var(--fy-ease-expo),opacity .18s}
.fy-wb-pills.has-slider .fy-wb-pill{position:relative;z-index:1}
.fy-wb-pills.has-slider .fy-wb-pill.on{background:transparent;box-shadow:none}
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
.fy-mem-item{padding:4px 0;border-bottom:1px dashed var(--fy-border-subtle);color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-mem-item b{color:var(--dsw-alias-label-primary,inherit);font-weight:500;margin-right:6px}

/* ── 通道卡：每个通道一条 2px 色相发丝线 + 同色聚光，关闭的通道整体淡出 ── */
.fy-channel{--ch-a:var(--fy-accent);--ch-b:var(--fy-accent-2)}
.fy-channel[data-channel="bilibili"]{--ch-a:#fb7299;--ch-b:#23ade5}
.fy-channel[data-channel="douyin"]{--ch-a:#00d4e5;--ch-b:#fe2c55}
.fy-channel[data-channel="qq"]{--ch-a:#12b7f5;--ch-b:#3b82f6}
.fy-channel[data-channel="wechat"]{--ch-a:#07c160;--ch-b:#10b981}
.fy-channel[data-channel="esp32"]{--ch-a:#f59e0b;--ch-b:#fb923c}
.fy-channel[data-channel]::after{content:"";position:absolute;left:14px;right:14px;top:-1px;height:2px;border-radius:2px;pointer-events:none;
  background:linear-gradient(90deg,var(--ch-a),var(--ch-b));opacity:.82;transition:opacity .26s var(--fy-ease-snappy)}
.fy-channel[data-channel]::before{background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),color-mix(in srgb,var(--ch-a) 16%,transparent),transparent 72%)}
.fy-channel[data-channel]:hover::after{opacity:1}
.fy-channel[data-enabled="false"]{border-color:color-mix(in srgb,var(--fy-border-subtle) 80%,transparent)}
.fy-channel[data-enabled="false"]::after{opacity:.2}
.fy-channel[data-enabled="false"] .fy-card-title{color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-channel[data-enabled="false"] .fy-ch-glyph{opacity:.45;color:inherit}
.fy-ch-glyph{flex:none;margin-right:7px;color:var(--ch-a,var(--fy-accent));vertical-align:-2px;
  filter:drop-shadow(0 0 4px color-mix(in srgb,var(--ch-a,var(--fy-accent)) 38%,transparent));
  transition:opacity .22s,color .22s,filter .24s}
.fy-channel .fy-card-title{display:flex;align-items:center}
/* ESP32 云端 ASR / TTS 两列并排（宽屏），窄屏纵向堆叠 */
.fy-prov-cols{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;min-width:0}
.fy-prov-cols > *{min-width:0}
@media (min-width:820px){
  .fy-prov-cols{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}
  .fy-prov-cols .fy-esp32-kind{margin-top:12px}
}

/* ── 生物钟 24h 天文轨道 · 步进器 · 角色设定遥测 ── */
.fy-circ{display:flex;flex-direction:column;gap:9px;margin:2px 0 12px;min-width:0}
.fy-circ-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;min-width:0}
.fy-circ-win{font-size:15px;font-weight:700;letter-spacing:-.01em;font-variant-numeric:tabular-nums;
  font-family:ui-monospace,Consolas,"Courier New",monospace}
.fy-circ[data-valid="false"] .fy-circ-win{font-family:inherit;font-size:12.5px;font-weight:600;color:var(--fy-warn)}
.fy-circ-badge{display:inline-flex;align-items:center;padding:2px 10px;border-radius:999px;font-size:11.5px;font-weight:600;
  font-variant-numeric:tabular-nums;color:var(--fy-accent);
  background:color-mix(in srgb,var(--fy-accent) 11%,transparent);border:1px solid color-mix(in srgb,var(--fy-accent) 26%,transparent)}
.fy-circ-rail{position:relative;height:56px;margin:6px 12px 0;border-radius:14px;touch-action:none;user-select:none;-webkit-user-select:none}
.fy-circ-sky{position:absolute;left:-12px;right:-12px;top:0;bottom:18px;border-radius:14px;overflow:hidden;
  border:1px solid var(--fy-border-subtle);
  background:linear-gradient(90deg,#141a3a 0%,#1c2a5c 14%,#f2a65a 27%,#8fd0ff 38%,#bfe6ff 50%,#8fd0ff 62%,#f08a5d 74%,#2a2f66 87%,#141a3a 100%);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 -10px 18px -10px rgba(10,14,40,.5);opacity:.9}
.fy-circ-sky::after{content:"";position:absolute;inset:0;
  background:linear-gradient(180deg,rgba(255,255,255,.16),transparent 40%,rgba(8,12,34,.22))}
.fy-circ-span{position:absolute;top:10px;height:20px;border-radius:999px;pointer-events:none;
  background:linear-gradient(90deg,color-mix(in srgb,var(--fy-accent) 88%,#fff),var(--fy-accent-2));
  box-shadow:0 0 0 1px rgba(255,255,255,.4),0 0 16px -2px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.5);
  transition:left .2s var(--fy-ease-expo),width .2s var(--fy-ease-expo)}
.fy-circ-pip{position:absolute;top:20px;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;transform:rotate(45deg);pointer-events:none;
  background:#fff;border:1.5px solid var(--fy-accent);border-radius:2px;box-shadow:0 0 8px var(--fy-accent-glow);
  transition:left .2s var(--fy-ease-expo)}
.fy-circ-handle{position:absolute;top:20px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;cursor:grab;outline:none;
  background:var(--fy-surface-elevated);border:2px solid var(--fy-accent);
  box-shadow:0 2px 10px -2px var(--fy-accent-glow),0 0 0 3px color-mix(in srgb,var(--fy-accent) 18%,transparent);
  touch-action:none;transition:transform .18s var(--fy-ease-spring),box-shadow .2s}
.fy-circ-handle.end{border-color:var(--fy-accent-2);box-shadow:0 2px 10px -2px var(--fy-cyan-glow),0 0 0 3px color-mix(in srgb,var(--fy-accent-2) 18%,transparent)}
.fy-circ-handle:hover{transform:scale(1.12)}
.fy-circ-handle:active{cursor:grabbing;transform:scale(1.18)}
.fy-circ-handle:focus-visible{box-shadow:0 0 0 3px var(--fy-surface-elevated),0 0 0 5px var(--fy-accent)}
.fy-circ-handle-time{position:absolute;left:50%;bottom:calc(100% + 6px);transform:translateX(-50%) translateY(3px);padding:1px 7px;border-radius:6px;
  font-size:10.5px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none;opacity:0;
  color:var(--dsw-alias-label-primary,inherit);background:var(--fy-surface-elevated);border:1px solid var(--fy-border-strong);
  box-shadow:var(--fy-shadow-card);transition:opacity .16s,transform .2s var(--fy-ease-spring)}
.fy-circ-handle:hover .fy-circ-handle-time,.fy-circ-handle:focus-visible .fy-circ-handle-time,.fy-circ-handle:active .fy-circ-handle-time{opacity:1;transform:translateX(-50%)}
.fy-circ-ticks{position:absolute;left:0;right:0;bottom:0;height:16px;pointer-events:none}
.fy-circ-tick{position:absolute;bottom:0;transform:translateX(-50%);font-size:10.5px;font-variant-numeric:tabular-nums;
  color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-circ-tick::before{content:"";position:absolute;left:50%;top:-4px;width:1px;height:4px;background:var(--fy-border-strong)}
.fy-circ-presets{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.fy-circ-preset{padding:3px 11px;border-radius:999px;font-size:12px}
.fy-circ-preset.on{color:var(--fy-accent);border-color:var(--fy-accent);font-weight:600;
  background:color-mix(in srgb,var(--fy-accent) 11%,var(--fy-surface-well));box-shadow:0 0 0 1px color-mix(in srgb,var(--fy-accent) 28%,transparent)}
.fy-stepper{display:inline-flex;align-items:center;gap:6px;min-width:0}
.fy-step-btn{width:28px;height:28px;padding:0;border-radius:50%;font-size:15px;font-weight:600}
.fy-stepper input.fy-input{text-align:center}
.fy-persona-act{display:flex;align-items:center;flex-wrap:wrap;justify-content:flex-end;gap:6px 10px;min-width:0}
.fy-persona-count{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-variant-numeric:tabular-nums;white-space:nowrap;
  color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-persona-count[data-dirty="true"]{color:var(--fy-warn)}
.fy-persona-dirty{flex:none;width:7px;height:7px;border-radius:50%;background:var(--fy-warn);box-shadow:0 0 8px var(--fy-warn-glow);
  animation:fy-pulse-warn 2.4s var(--fy-ease-expo) infinite}
.fy-btn-compact{padding:3px 9px;font-size:12px}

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
/* 危险区 active：对应开关为开时，珊瑚边界升级为呼吸脉冲 */
.fy-zone[data-active="true"]{border-left-width:4px;
  background:linear-gradient(90deg,color-mix(in srgb,var(--fy-danger) 14%,transparent),transparent 72%);
  animation:fy-zone-pulse 2.8s ease-in-out infinite}
@keyframes fy-zone-pulse{0%,100%{box-shadow:-3px 0 12px -5px var(--fy-danger-glow)}50%{box-shadow:-4px 0 18px -3px var(--fy-danger-glow)}}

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

		// ── 栖境（Living Sanctuary）样式：浅/深双主题 · 三档容器断点 · 禅模式 · 减弱动效 ──
		// 模糊层预算 ≤3：功能带 / 陪伴坞 / 抽屉；两翼舱、水晶舱、气泡、浮层一律不用 backdrop-filter。
		const CSS_STAGE = `
/* ── 世界根：满幅水面 + 画布 + 内容层 ── */
.fy-stage.fy-world{
  --world-accent:#5b93ff;--world-glow:rgba(91,147,255,.34);--world-soft:rgba(91,147,255,.14);--world-hue:218;
  position:relative;isolation:isolate;display:flex;flex-direction:column;min-width:0;max-width:100%;box-sizing:border-box;
  container-type:inline-size;container-name:fy-world;
  height:clamp(600px,calc(100vh - 28px),1000px);overflow:hidden;border-radius:22px;
  color:var(--dsw-alias-label-primary,inherit);font-size:13px;
  border:1px solid var(--fy-border-subtle);
  background:
    radial-gradient(70% 46% at 50% 38%,var(--world-soft),transparent 72%),
    radial-gradient(60% 40% at 12% 0%,var(--fy-cyan-glow),transparent 70%),
    linear-gradient(180deg,var(--fy-water-0),var(--fy-water-1));
  box-shadow:var(--fy-shadow-card);transition:background .9s ease,border-color .3s;
}
.fy-world *,.fy-world *::before,.fy-world *::after{box-sizing:border-box}
.fy-world.is-demo{border-color:color-mix(in srgb,var(--fy-warn) 54%,var(--fy-border-subtle));box-shadow:0 0 0 1px color-mix(in srgb,var(--fy-warn) 22%,transparent),var(--fy-shadow-card)}
.fy-world button{font-family:inherit}
.fy-world button:focus-visible,.fy-world input:focus-visible,.fy-world [tabindex]:focus-visible{outline:2px solid var(--fy-accent);outline-offset:2px}
.fy-world-canvas{position:absolute;inset:0;width:100%;height:100%;z-index:1;pointer-events:none;display:block}
.fy-world-loading{position:absolute;left:0;right:0;top:0;height:2px;z-index:8;overflow:hidden;pointer-events:none}
.fy-world-loading::after{content:"";position:absolute;inset:0;width:38%;background:linear-gradient(90deg,transparent,var(--fy-accent),var(--fy-accent-2),transparent);animation:fy-world-load 1.2s var(--fy-ease-snappy) infinite}
@keyframes fy-world-load{0%{transform:translateX(-100%)}100%{transform:translateX(280%)}}

/* ── 顶部悬浮功能带 ── */
.fy-ribbon{position:relative;z-index:6;flex:none;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 10px;
  margin:calc(10px + var(--dsh-frame-top-clearance,0px)) 12px 0;padding:6px 10px;border-radius:16px;
  background:var(--fy-glass-bg);backdrop-filter:blur(14px) saturate(150%);-webkit-backdrop-filter:blur(14px) saturate(150%);
  border:1px solid var(--fy-border-subtle);box-shadow:inset 0 1px 0 var(--fy-specular-top),var(--fy-glass-shadow)}
.fy-rb-left,.fy-rb-right{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;min-width:0}
.fy-rb-title{font-weight:650;font-size:13.5px;letter-spacing:.02em}
.fy-rb-live{display:inline-flex;align-items:center;gap:6px;font-size:10.5px;font-weight:700;letter-spacing:.1em;padding:3px 9px 3px 8px;border-radius:999px;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-rb-beacon{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#9aa4b2)}
.fy-rb-live.is-live{color:var(--fy-ok)}
.fy-rb-live.is-live .fy-rb-beacon{background:var(--fy-ok);box-shadow:0 0 8px var(--fy-ok-glow);animation:fy-pulse-ring 2.4s var(--fy-ease-expo) infinite}
.fy-rb-live.is-poll .fy-rb-beacon,.fy-rb-live.is-retry .fy-rb-beacon{background:var(--fy-warn);box-shadow:0 0 8px var(--fy-warn-glow)}
.fy-rb-live.is-demo{color:var(--fy-warn);border-color:color-mix(in srgb,var(--fy-warn) 40%,transparent)}
.fy-rb-live.is-demo .fy-rb-beacon{background:var(--fy-warn)}
.fy-rb-phase{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5);font-variant-numeric:tabular-nums}
.fy-rb-vital{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:3px 9px;border-radius:999px;cursor:help;font-variant-numeric:tabular-nums;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle)}
.fy-rb-vital.is-mood{color:var(--vital-accent,var(--fy-accent));border-color:color-mix(in srgb,var(--vital-accent,var(--fy-accent)) 30%,var(--fy-border-subtle))}
.fy-rb-vital b{font-weight:650;color:var(--dsw-alias-label-primary,inherit)}
.fy-rb-vital.is-hunger{color:var(--fy-warn)}
.fy-rb-btn{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 10px;border-radius:999px;font-size:12px;cursor:pointer;white-space:nowrap;
  border:1px solid var(--fy-border-subtle);background:var(--fy-surface-well);color:inherit;
  transition:background .16s,border-color .16s,box-shadow .16s,transform .16s var(--fy-ease-spring)}
.fy-rb-btn:hover:not(:disabled){border-color:var(--fy-border-strong);transform:translateY(-1px)}
.fy-rb-btn:active:not(:disabled){transform:scale(.96)}
.fy-rb-btn:disabled{opacity:.45;cursor:default}
.fy-rb-btn.on{background:color-mix(in srgb,var(--fy-accent) 16%,var(--fy-surface-well));border-color:color-mix(in srgb,var(--fy-accent) 46%,transparent);color:var(--fy-accent)}
.fy-rb-btn.is-demo{background:color-mix(in srgb,var(--fy-warn) 18%,var(--fy-surface-well));border-color:color-mix(in srgb,var(--fy-warn) 52%,transparent);color:var(--fy-warn)}
.fy-rb-btn.is-alert{border-color:color-mix(in srgb,var(--fy-warn) 48%,transparent);color:var(--fy-warn)}
.fy-rb-btn.is-alert.is-blocker{border-color:color-mix(in srgb,var(--fy-danger) 52%,transparent);color:var(--fy-danger)}
.fy-rb-btn.is-degraded{cursor:help}
.fy-rb-cmd{font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:.02em}
.fy-rb-gate{display:inline-flex}
.fy-world .fy-ico{flex:none}

/* ── 提示条 ── */
.fy-stage-notice,.fy-world-error{position:relative;z-index:6;flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px;margin:8px 14px 0;padding:7px 8px 7px 13px}
.fy-stage-notice.is-demo{border-color:color-mix(in srgb,var(--fy-warn) 46%,transparent);background:color-mix(in srgb,var(--fy-warn) 14%,var(--fy-surface-glass))}
.fy-stage-notice span,.fy-world-error span{min-width:0;overflow-wrap:anywhere}

/* ── 滚动层与三档栅格 ── */
.fy-world-scroll{position:relative;z-index:3;flex:1 1 auto;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:10px 14px 8px}
.fy-wtabs{display:none}
.fy-world-grid{display:grid;grid-template-columns:268px minmax(0,1fr) 292px;gap:16px;align-items:start;min-height:100%}
.fy-world-center{position:relative;display:flex;flex-direction:column;align-items:center;min-width:0;padding:4px 0 6px}
.fy-wing{display:flex;flex-direction:column;gap:12px;min-width:0;transition:opacity .45s var(--fy-ease-expo),transform .45s var(--fy-ease-expo),visibility .45s}
.fy-world.is-zen .fy-wing{opacity:0;transform:translateY(10px) scale(.985);pointer-events:none;visibility:hidden}
.fy-world.is-zen .fy-wtabs{display:none}
@container fy-world (max-width:1119px){
  .fy-world-grid{grid-template-columns:minmax(0,1fr) minmax(250px,300px)}
  .fy-world-center{grid-column:1;grid-row:1 / span 2}
  .fy-wing{grid-column:2;grid-row:1}
  .fy-wtabs{display:inline-flex;gap:3px;padding:3px;margin:0 0 10px auto;width:fit-content;border-radius:999px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);position:relative;z-index:4}
  .fy-world.is-zen .fy-wtabs{display:none}
  .fy-world[data-wtab="a"] .fy-wing-right,.fy-world[data-wtab="b"] .fy-wing-left{display:none}
}
@container fy-world (max-width:839px){
  .fy-world-scroll{display:flex;flex-direction:column;padding:8px 10px 6px}
  .fy-world-grid{display:contents}
  .fy-world-center{order:1;width:100%}
  .fy-wtabs{order:2;margin:8px auto 10px}
  .fy-wing{order:3;width:100%}
  .fy-world.is-zen .fy-wing{display:none}
}
.fy-wtab{height:26px;padding:0 14px;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary,#8b95a5);font-size:12px;cursor:pointer;transition:background .16s,color .16s}
.fy-wtab.on{background:linear-gradient(135deg,var(--fy-accent),color-mix(in srgb,var(--fy-accent) 78%,var(--fy-accent-2)));color:#fff;box-shadow:0 2px 8px -2px var(--fy-accent-glow)}

/* ── 玻璃舱（两翼） ── */
.fy-pod{position:relative;padding:12px 13px;border-radius:18px;min-width:0;overflow:hidden;
  background:var(--fy-glass-pod);border:1px solid var(--fy-border-subtle);box-shadow:inset 0 1px 0 var(--fy-specular-top),var(--fy-glass-shadow)}
.fy-pod::before{content:"";position:absolute;inset:0;pointer-events:none;border-radius:inherit;opacity:var(--spot-o,0);transition:opacity .3s;
  background:radial-gradient(180px circle at var(--mx,50%) var(--my,50%),var(--fy-spot-color),transparent 70%)}
.fy-pod>*{position:relative}
.fy-pod-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;min-height:22px}
.fy-pod-title{font-size:11px;font-weight:650;letter-spacing:.12em;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pod-btn{height:24px;padding:0 10px;font-size:11.5px}
.fy-pod-count{font-size:11px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-pod-empty{padding:14px 0;text-align:center;font-size:12px;color:var(--dsw-alias-label-tertiary,#98a2b3)}

/* ── 24h 日月星盘 ── */
.fy-dial-wrap{position:relative;width:204px;max-width:100%;aspect-ratio:1;margin:0 auto}
.fy-dial{display:block;width:100%;height:100%;cursor:crosshair;touch-action:none;border-radius:50%;user-select:none}
.fy-dial-bg{fill:var(--fy-surface-well);stroke:var(--fy-border-subtle);stroke-width:1}
.fy-dial-meal{stroke:var(--fy-warn);stroke-width:3.2;stroke-linecap:round;opacity:.92}
.fy-dial-win{stroke:var(--fy-accent-2);stroke-width:2.6;stroke-linecap:round;opacity:.82}
.fy-dial-next path{fill:#ffe28a;stroke:#fff;stroke-width:.6;filter:drop-shadow(0 0 4px rgba(255,214,102,.9));animation:fy-dial-twinkle 2.6s ease-in-out infinite}
.fy-dial-mark-bg{fill:var(--fy-surface-elevated);stroke:var(--fy-border-strong);stroke-width:1}
.fy-dial-mark-glyph{font-size:9px;fill:var(--dsw-alias-label-primary,currentColor)}
.fy-dial-mark.is-review .fy-dial-mark-bg{stroke:var(--fy-accent)}
.fy-dial-mark.is-dream .fy-dial-mark-bg{stroke:#a78bfa}
.fy-dial-tick{font-size:8.5px;fill:var(--dsw-alias-label-tertiary,#98a2b3);font-variant-numeric:tabular-nums}
.fy-dial-orb{transition:transform .6s var(--fy-ease-expo)}
.fy-dial.is-scrub .fy-dial-orb{transition:none}
.fy-dial-sun circle{fill:#ffc83d}
.fy-dial-sun line{stroke:#ffc83d;stroke-width:1.6;stroke-linecap:round}
.fy-dial-moon{fill:#e8edff;filter:drop-shadow(0 0 4px rgba(190,205,255,.8))}
.fy-dial-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;text-align:center;pointer-events:none}
.fy-dial-time{font-size:24px;font-weight:650;letter-spacing:.02em;font-variant-numeric:tabular-nums}
.fy-dial-phase{font-size:11.5px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-dial-tags{max-width:112px;font-size:10.5px;line-height:1.35;color:var(--fy-accent-2)}
@keyframes fy-dial-twinkle{0%,100%{opacity:1}50%{opacity:.62}}

/* ── 专注胶囊 ── */
.fy-focus-main{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.fy-focus-name{font-size:16px;font-weight:650}
.fy-focus-time{font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--fy-accent-2)}
.fy-pod-focus.is-expired .fy-focus-time{color:var(--fy-warn)}
.fy-focus-bar{height:5px;margin-top:8px;border-radius:999px;background:var(--fy-surface-well);overflow:hidden}
.fy-focus-bar i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--fy-accent-2),var(--fy-accent));transition:width .6s var(--fy-ease-expo)}
.fy-focus-note{margin-top:7px;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-focus-switch{display:flex;flex-direction:column;gap:8px;margin-top:10px;padding-top:10px;border-top:1px dashed var(--fy-border-subtle)}
.fy-focus-acts{display:flex;flex-wrap:wrap;gap:6px}
.fy-chip-btn{cursor:pointer;color:inherit;font-family:inherit}
.fy-chip-btn:hover{border-color:var(--fy-border-strong)}
.fy-chip-btn.on{background:color-mix(in srgb,var(--fy-accent) 16%,var(--fy-surface-well));border-color:color-mix(in srgb,var(--fy-accent) 46%,transparent);color:var(--fy-accent)}

/* ── 我是谁 · 手账 ── */
.fy-diary{display:flex;flex-direction:column;gap:7px;width:100%;padding:0;border:0;background:transparent;color:inherit;text-align:left;cursor:pointer}
.fy-diary-title{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:650;color:var(--fy-accent)}
.fy-diary-title svg:last-child{margin-left:auto;transition:transform .2s var(--fy-ease-spring)}
.fy-diary:hover .fy-diary-title svg:last-child{transform:translate(2px,-2px)}
.fy-diary-quote{font-size:12.5px;line-height:1.65;color:var(--dsw-alias-label-primary,inherit);overflow-wrap:anywhere}
.fy-diary-quote.is-empty{color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-diary-dream{display:flex;gap:6px;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-diary-dream i{font-style:normal;color:#a78bfa}

/* ── 世界动态 ── */
.fy-feed{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.fy-feed-item{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:baseline;gap:8px;padding:7px 0;border-bottom:1px dashed var(--fy-border-subtle);animation:fy-enter .26s var(--fy-ease-expo)}
.fy-feed-item:last-child{border-bottom:0}
.fy-feed-pill{font-size:10.5px;padding:1px 8px;border-radius:999px;white-space:nowrap;color:var(--pill,var(--fy-accent));
  background:color-mix(in srgb,var(--pill,var(--fy-accent)) 14%,transparent);border:1px solid color-mix(in srgb,var(--pill,var(--fy-accent)) 36%,transparent)}
.fy-feed-body{font-size:12px;line-height:1.5;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-feed-body b{font-weight:600;color:var(--dsw-alias-label-primary,inherit)}
.fy-feed-time{font-size:10.5px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#98a2b3)}

/* ── 小智语音舱 + 延迟瀑布 ── */
.fy-voice-state{display:inline-flex;align-items:center;font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-voice-state .fy-dot-ok,.fy-voice-state .fy-dot-warn,.fy-voice-state .fy-dot-off,.fy-voice-state .fy-dot-idle{margin-right:5px}
.fy-spectrum{display:flex;align-items:flex-end;justify-content:center;gap:5px;height:30px;margin-bottom:8px}
.fy-spectrum i{width:5px;height:7px;border-radius:3px;background:linear-gradient(180deg,var(--fy-accent-2),var(--fy-accent));opacity:.42;transform-origin:50% 100%}
.fy-spectrum.is-active i{opacity:1;animation:fy-spectrum .9s ease-in-out infinite alternate}
@keyframes fy-spectrum{0%{height:6px}100%{height:28px}}
.fy-wf-wrap{display:flex;flex-direction:column;gap:7px}
.fy-wf-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px}
.fy-wf-title{display:inline-flex;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wf-total,.fy-wf-empty{font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-wf-total{font-weight:600;color:var(--dsw-alias-label-primary,inherit)}
.fy-wf-bar{display:flex;height:10px;border-radius:999px;overflow:hidden;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle)}
.fy-wf-bar.is-empty{background:repeating-linear-gradient(135deg,transparent 0 6px,color-mix(in srgb,currentColor 8%,transparent) 6px 12px)}
.fy-wf-seg{display:block;height:100%;min-width:0;background:var(--seg,var(--fy-accent));transition:width .5s var(--fy-ease-expo)}
.seg-vad{--seg:#38bdf8}.seg-asr{--seg:#a78bfa}.seg-llm{--seg:#f472b6}.seg-tts{--seg:#34d399}
.fy-wf-legend{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wf-item{display:inline-flex;align-items:center;gap:5px;font-variant-numeric:tabular-nums}
.fy-wf-swatch{width:8px;height:8px;border-radius:3px;background:var(--seg,var(--fy-accent))}
.fy-voice-chat,.fy-drw-chat{display:flex;flex-direction:column;gap:6px;margin-top:9px}
.fy-drw-bubble{font-size:12px;line-height:1.55;padding:6px 10px;border-radius:12px;max-width:92%;overflow-wrap:anywhere;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle)}
.fy-drw-bubble b{margin-right:6px;font-weight:650;color:var(--fy-accent)}
.fy-drw-bubble.assistant{align-self:flex-start;border-bottom-left-radius:4px}
.fy-drw-bubble.user{align-self:flex-end;border-bottom-right-radius:4px;background:color-mix(in srgb,var(--fy-accent) 12%,var(--fy-surface-well))}

/* ── 记忆星海跳转卡 ── */
.fy-galaxy-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:10px}
.fy-galaxy-cell{display:flex;flex-direction:column;align-items:center;gap:1px;padding:6px 2px;border-radius:10px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle)}
.fy-galaxy-cell b{font-size:16px;font-weight:650;font-variant-numeric:tabular-nums}
.fy-galaxy-cell span{font-size:10.5px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-galaxy-go{display:flex;align-items:center;justify-content:center;gap:7px;width:100%;height:36px;border:0;border-radius:12px;cursor:pointer;font-size:13px;font-weight:600;color:#fff;
  background:linear-gradient(135deg,var(--fy-accent),color-mix(in srgb,var(--fy-accent) 70%,#a78bfa));box-shadow:0 6px 16px -6px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.3);
  transition:transform .18s var(--fy-ease-spring),filter .18s}
.fy-galaxy-go:hover{filter:brightness(1.08);transform:translateY(-1px)}
.fy-galaxy-go:active{transform:scale(.98)}

/* ── 中央：气泡 · 水晶舱 · 说明 · 通道弧 ── */
.fy-speech{position:relative;z-index:3;width:min(100%,380px);min-height:58px;padding:9px 14px;border-radius:16px;margin-bottom:8px;
  background:var(--fy-glass-pod);border:1px solid var(--fy-border-subtle);box-shadow:inset 0 1px 0 var(--fy-specular-top),var(--fy-glass-shadow);animation:fy-enter .26s var(--fy-ease-expo)}
.fy-speech.is-idle{visibility:hidden;animation:none}
.fy-speech::after{content:"";position:absolute;left:50%;bottom:-6px;width:12px;height:12px;margin-left:-6px;transform:rotate(45deg);background:inherit;border:inherit;border-top:0;border-left:0}
.fy-speech-bar{display:flex;align-items:center;gap:8px;margin-bottom:3px;min-height:16px}
.fy-speech-tag{font-size:10.5px;padding:0 8px;border-radius:999px;color:var(--tag-accent,var(--fy-accent));border:1px solid color-mix(in srgb,var(--tag-accent,var(--fy-accent)) 38%,transparent);background:color-mix(in srgb,var(--tag-accent,var(--fy-accent)) 12%,transparent)}
.fy-speech-delta{font-size:10.5px;font-variant-numeric:tabular-nums;color:var(--fy-ok)}
.fy-speech-text{font-size:13.5px;line-height:1.65;overflow-wrap:anywhere}
.fy-speech-caret{display:inline-block;width:2px;height:1em;margin-left:2px;vertical-align:-2px;background:var(--fy-accent);animation:fy-caret .8s steps(1) infinite}
@keyframes fy-caret{50%{opacity:0}}

.fy-vessel{position:relative;flex:none;width:216px;height:216px;margin:6px auto 4px;border-radius:50%;touch-action:manipulation;
  --vessel-tint:#fafdff;--vessel-accent:#5b93ff;--vessel-glow:rgba(91,147,255,.34);
  transform:perspective(720px) rotateX(var(--tilt-y,0deg)) rotateY(var(--tilt-x,0deg));transition:transform .28s var(--fy-ease-expo),box-shadow .4s;
  backdrop-filter:none;-webkit-backdrop-filter:none;
  box-shadow:inset 0 1px 0 var(--fy-specular-top),0 0 0 6px color-mix(in srgb,var(--vessel-accent) 10%,transparent),0 18px 46px -14px var(--vessel-glow),var(--fy-glass-shadow)}
.fy-world .fy-vessel.fy-prism-glass{backdrop-filter:none;-webkit-backdrop-filter:none;background:transparent}
.fy-vessel-lens{position:absolute;inset:7px;border-radius:50%;overflow:hidden;
  background:radial-gradient(circle at 50% 36%,#ffffff,var(--vessel-tint) 58%,color-mix(in srgb,var(--vessel-accent) 30%,var(--vessel-tint)) 100%)}
.fy-vessel-media{position:absolute;inset:0;transition:transform .7s var(--fy-ease-expo)}
.fy-vessel.is-zoom .fy-vessel-media{transform:scale(1.56);transform-origin:50% 24%}
.fy-vessel-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:0;transition:opacity .3s ease;mix-blend-mode:multiply;pointer-events:none;
  -webkit-mask-image:radial-gradient(circle at 50% 50%,#000 56%,transparent 74%);mask-image:radial-gradient(circle at 50% 50%,#000 56%,transparent 74%)}
.fy-vessel-img.is-ready{opacity:1}
.fy-vessel-gloss{position:absolute;inset:0;border-radius:50%;pointer-events:none;
  background:radial-gradient(120% 70% at 30% 8%,rgba(255,255,255,.55),transparent 46%),radial-gradient(90% 40% at 70% 108%,color-mix(in srgb,var(--vessel-accent) 22%,transparent),transparent 70%)}
.fy-koi-spirit{position:absolute;inset:0;width:100%;height:100%}
.fy-spirit-fish{transform-origin:100px 100px;animation:fy-spirit-swim 7s ease-in-out infinite}
.fy-spirit-tail{transform-origin:60px 104px;animation:fy-spirit-tail 1.6s ease-in-out infinite alternate}
.fy-spirit-fin{animation:fy-spirit-fin 2.4s ease-in-out infinite alternate}
.fy-spirit-mote{animation:fy-twinkle 2.2s ease-in-out infinite}
@keyframes fy-spirit-swim{0%,100%{transform:translate(-6px,2px) rotate(-3deg)}50%{transform:translate(8px,-4px) rotate(3deg)}}
@keyframes fy-spirit-tail{0%{transform:rotate(-9deg)}100%{transform:rotate(9deg)}}
@keyframes fy-spirit-fin{0%{opacity:.4}100%{opacity:.75}}
@keyframes fy-twinkle{0%,100%{opacity:.3}50%{opacity:1}}
.fy-vessel-zone{position:absolute;padding:0;border:0;background:transparent;border-radius:50%;cursor:pointer;-webkit-tap-highlight-color:transparent}
.fy-vessel-zone.is-head{left:24%;right:24%;top:3%;height:40%;cursor:grab;touch-action:none;z-index:2}
.fy-vessel-zone.is-head:active{cursor:grabbing}
.fy-vessel-zone.is-body{left:12%;right:12%;top:40%;bottom:5%;z-index:1;border-radius:46%}
.fy-vessel.is-zoom .fy-vessel-zone.is-head{left:14%;right:14%;top:0;height:78%}
.fy-vessel-zoom-wrap{position:absolute;top:2px;right:2px;z-index:4}
.fy-vessel-zoom-wrap .fy-tip-pop{left:auto;right:0;min-width:96px}
.fy-vessel-zoom{width:28px;height:28px;padding:0;border-radius:50%;cursor:pointer;font-size:14px;line-height:1;color:inherit;border:1px solid var(--fy-border-subtle);background:var(--fy-glass-pod);transition:transform .18s var(--fy-ease-spring),background .16s}
.fy-vessel-zoom:hover{transform:scale(1.1)}
.fy-vessel-zoom.on{background:color-mix(in srgb,var(--fy-accent) 22%,var(--fy-glass-pod));color:var(--fy-accent)}
.fy-combo{position:absolute;left:50%;top:-12px;z-index:5;transform:translateX(-50%);padding:2px 12px;border-radius:999px;font-size:12px;font-weight:700;white-space:nowrap;pointer-events:none;
  color:#fff;background:linear-gradient(135deg,#ff7aa2,#ff9a76);box-shadow:0 4px 14px -2px rgba(255,122,162,.6);animation:fy-combo-pop .3s var(--fy-ease-spring)}
.fy-combo[data-combo="5"]{background:linear-gradient(135deg,#ff4d8d,#ffb347);box-shadow:0 0 18px 2px rgba(255,122,162,.7)}
@keyframes fy-combo-pop{0%{transform:translateX(-50%) scale(.6);opacity:0}100%{transform:translateX(-50%) scale(1);opacity:1}}
.fy-vessel.is-wobble{animation:fy-wobble .54s var(--fy-ease-spring)}
@keyframes fy-wobble{0%{margin-left:0}20%{margin-left:-7px}45%{margin-left:7px}70%{margin-left:-3px}100%{margin-left:0}}
.fy-vessel.is-feeding{box-shadow:inset 0 1px 0 var(--fy-specular-top),0 0 0 6px color-mix(in srgb,var(--fy-warn) 20%,transparent),0 18px 46px -14px var(--fy-warn-glow)}
.fy-vessel.is-feed-hot{box-shadow:inset 0 1px 0 var(--fy-specular-top),0 0 0 8px color-mix(in srgb,var(--fy-ok) 30%,transparent),0 0 36px 4px var(--fy-ok-glow)}
.fy-world-caption{font-size:12px;letter-spacing:.06em;color:var(--dsw-alias-label-secondary,#8b95a5);padding:2px 12px;border-radius:999px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);margin-bottom:2px}

.fy-arc{position:relative;width:100%;max-width:440px;aspect-ratio:400 / 150;margin-top:2px}
.fy-arc-svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.fy-arc-guide{stroke:var(--fy-border-subtle);stroke-width:1;stroke-dasharray:3 5}
.fy-arc-nexus{fill:var(--world-accent);filter:drop-shadow(0 0 5px var(--world-glow))}
.fy-arc-cord{stroke:var(--fy-border-strong);stroke-width:1.2;opacity:.7}
.fy-arc-flow{stroke:var(--fy-accent-2);stroke-width:1.4;stroke-dasharray:3 7;animation:fy-arc-flow 1.6s linear infinite;opacity:.85}
.fy-arc-pulse{fill:var(--fy-accent-2);filter:drop-shadow(0 0 4px var(--fy-accent-2))}
.fy-arc-link.on .fy-arc-cord{stroke:var(--fy-accent);stroke-width:1.8;opacity:1}
.fy-arc-link.is-off .fy-arc-cord{stroke-dasharray:2 5;opacity:.45}
@keyframes fy-arc-flow{to{stroke-dashoffset:-20}}
.fy-sat{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;padding:0;border:0;background:transparent;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.fy-sat-orb{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:100%;border-radius:50%;
  background:var(--fy-glass-pod);border:1px solid var(--fy-border-strong);box-shadow:inset 0 1px 0 var(--fy-specular-top),var(--fy-glass-shadow);
  transition:transform .22s var(--fy-ease-spring),border-color .2s,box-shadow .2s}
.fy-sat:hover .fy-sat-orb{transform:translateY(-3px) scale(1.08)}
.fy-sat:active .fy-sat-orb{transform:scale(.94)}
.fy-sat.on .fy-sat-orb{border-color:var(--fy-accent);box-shadow:0 0 0 3px var(--fy-accent-glow),var(--fy-glass-shadow)}
.fy-sat-dot{position:absolute;right:1px;top:1px;width:9px;height:9px;border-radius:50%;border:2px solid var(--fy-surface-0);background:var(--dsw-alias-label-tertiary,#9aa4b2)}
.fy-sat.is-ok .fy-sat-dot{background:var(--fy-ok);box-shadow:0 0 8px var(--fy-ok-glow)}
.fy-sat.is-warn .fy-sat-dot{background:var(--fy-warn);box-shadow:0 0 8px var(--fy-warn-glow)}
.fy-sat.is-off .fy-sat-dot{background:var(--fy-danger)}
.fy-sat.is-off{opacity:.74}
.fy-sat[data-enabled="false"] .fy-sat-orb{filter:grayscale(.85);opacity:.7}
.fy-sat-label{position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:2px;font-size:10.5px;white-space:nowrap;color:var(--dsw-alias-label-secondary,#8b95a5)}

/* ── 底部陪伴坞 ── */
.fy-dock-wrap{position:relative;z-index:6;flex:none;display:flex;flex-direction:column;align-items:center;padding:4px 12px 12px}
.fy-dock{position:relative;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 12px;width:fit-content;max-width:100%;padding:8px 10px;border-radius:22px;
  background:var(--fy-glass-bg);backdrop-filter:blur(16px) saturate(160%);-webkit-backdrop-filter:blur(16px) saturate(160%);
  border:1px solid var(--fy-border-subtle);box-shadow:inset 0 1px 0 var(--fy-specular-top),var(--fy-glass-shadow)}
.fy-dk-pills{display:flex;gap:6px;min-width:0}
.fy-dk-pill{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-width:54px;height:50px;padding:4px 6px;border-radius:15px;cursor:pointer;
  color:inherit;border:1px solid transparent;background:var(--fy-surface-well);transition:transform .2s var(--fy-ease-spring),background .16s,border-color .16s,box-shadow .2s}
.fy-dk-pill:hover:not(:disabled){transform:translateY(-4px) scale(1.06);border-color:var(--fy-border-strong);box-shadow:0 10px 18px -10px var(--world-glow)}
.fy-dk-pill:active{transform:scale(.94)}
.fy-dk-pill.is-busy{opacity:.55}
.fy-dk-pill.is-drag{touch-action:none;cursor:grab}
.fy-dk-lbl{font-size:12px;font-weight:550;white-space:nowrap}
.fy-dk-kbd{font-family:inherit;font-size:9.5px;line-height:1;padding:1px 4px;border-radius:4px;color:var(--dsw-alias-label-tertiary,#98a2b3);border:1px solid var(--fy-border-subtle)}
.fy-dk-whisper{display:flex;align-items:center;gap:6px;flex:1 1 200px;min-width:160px;max-width:300px;padding:3px 3px 3px 12px;border-radius:999px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);transition:border-color .16s,box-shadow .16s}
.fy-dk-whisper:focus-within{border-color:var(--fy-accent);box-shadow:0 0 0 3px var(--fy-accent-glow)}
.fy-dk-input{flex:1;min-width:0;height:28px;border:0;background:transparent;color:inherit;font-size:13px;outline:none}
.fy-dk-input::placeholder{color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-dk-send{flex:none;width:28px;height:28px;border:0;border-radius:50%;cursor:pointer;color:#fff;font-size:14px;background:linear-gradient(135deg,var(--fy-accent),var(--fy-accent-2))}
.fy-dk-send:active{transform:scale(.92)}
.fy-dk-utils{display:flex;gap:6px}
.fy-dk-util{display:inline-flex;align-items:center;gap:5px;height:34px;padding:0 11px;border-radius:999px;cursor:pointer;color:inherit;font-size:12px;border:1px solid var(--fy-border-subtle);background:var(--fy-surface-well);transition:background .16s,border-color .16s,transform .16s var(--fy-ease-spring)}
.fy-dk-util:hover{border-color:var(--fy-border-strong);transform:translateY(-1px)}
.fy-dk-util.on{background:color-mix(in srgb,var(--fy-accent) 16%,var(--fy-surface-well));border-color:color-mix(in srgb,var(--fy-accent) 46%,transparent);color:var(--fy-accent)}
.fy-feed-token{position:absolute;left:0;top:0;z-index:12;width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:50%;
  pointer-events:none;opacity:0;color:#7a4b12;background:radial-gradient(circle at 35% 30%,#ffe9b0,#f6b24a);box-shadow:0 6px 14px -4px rgba(246,178,74,.8);transition:opacity .16s}

/* ── 浮层：衣橱 / 派活（不使用模糊，避免超预算） ── */
.fy-ward,.fy-work{position:absolute;left:50%;bottom:calc(100% + 6px);z-index:7;transform:translateX(-50%);width:min(440px,calc(100% - 24px));padding:12px;border-radius:18px;
  background:var(--fy-surface-elevated);border:1px solid var(--fy-border-strong);box-shadow:var(--fy-shadow-pop);animation:fy-ward-in .22s var(--fy-ease-expo)}
@keyframes fy-ward-in{0%{opacity:0;transform:translateX(-50%) translateY(10px) scale(.97)}100%{opacity:1;transform:translateX(-50%)}}
.fy-ward-chips{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px}
.fy-ward-chip{height:26px;padding:0 12px;border-radius:999px;border:1px solid var(--fy-border-subtle);background:var(--fy-surface-well);color:inherit;font-size:12px;cursor:pointer}
.fy-ward-chip.on{background:color-mix(in srgb,var(--fy-accent) 16%,var(--fy-surface-well));border-color:color-mix(in srgb,var(--fy-accent) 46%,transparent);color:var(--fy-accent)}
.fy-ward-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(68px,1fr));gap:8px;max-height:min(260px,40vh);overflow-y:auto;scrollbar-width:thin}
.fy-ward-cell{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 2px 5px;border-radius:12px;cursor:pointer;color:inherit;border:1px solid transparent;background:var(--fy-surface-well);transition:transform .18s var(--fy-ease-spring),border-color .16s}
.fy-ward-cell:hover,.fy-ward-cell.is-preview{transform:translateY(-2px);border-color:var(--fy-border-strong)}
.fy-ward-cell.on{border-color:var(--fy-accent);background:color-mix(in srgb,var(--fy-accent) 14%,var(--fy-surface-well))}
.fy-ward-thumb{display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50%;overflow:hidden;background:#fafdff}
.fy-ward-thumb img{width:100%;height:100%;object-fit:contain;mix-blend-mode:multiply}
.fy-ward-dot{width:14px;height:14px;border-radius:50%;background:var(--fy-accent);opacity:.7}
.fy-ward-name{font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-work{display:flex;flex-direction:column;gap:6px;width:min(260px,calc(100% - 24px))}
.fy-work-item{display:flex;align-items:center;width:100%;height:34px;padding:0 12px;border-radius:11px;cursor:pointer;text-align:left;font-size:12.5px;color:inherit;border:1px solid var(--fy-border-subtle);background:var(--fy-surface-well);transition:background .16s,border-color .16s}
.fy-work-item:hover:not(:disabled){border-color:var(--fy-border-strong);background:color-mix(in srgb,var(--fy-accent) 8%,var(--fy-surface-well))}
.fy-work-item:disabled{opacity:.5;cursor:default}
.fy-work .fy-tip{display:flex;width:100%}
.fy-work-row{display:flex;align-items:center;justify-content:space-between;padding:2px 4px 0;font-size:12.5px}

/* ── 抽屉：通道控制台 / 手账（第三个模糊层） ── */
.fy-drawer{position:absolute;top:0;right:0;bottom:0;z-index:9;display:flex;flex-direction:column;width:min(400px,100%);
  background:var(--fy-surface-elevated);backdrop-filter:blur(18px) saturate(150%);-webkit-backdrop-filter:blur(18px) saturate(150%);
  border-left:1px solid var(--fy-border-strong);box-shadow:-18px 0 44px -18px rgba(0,0,0,.4);animation:fy-drawer-in .3s var(--fy-ease-expo)}
@keyframes fy-drawer-in{0%{transform:translateX(24px);opacity:0}100%{transform:none;opacity:1}}
.fy-drw-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:calc(12px + var(--dsh-frame-top-clearance,0px)) 14px 10px;border-bottom:1px solid var(--fy-border-subtle)}
.fy-drw-title{display:flex;align-items:center;gap:8px;min-width:0;font-size:14px;font-weight:650}
.fy-drw-title>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fy-drw-title .fy-dot-ok,.fy-drw-title .fy-dot-warn,.fy-drw-title .fy-dot-off,.fy-drw-title .fy-dot-idle{margin-right:0}
.fy-drw-act{display:flex;align-items:center;gap:8px}
.fy-drw-body{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:12px 14px 18px;display:flex;flex-direction:column;gap:14px;scrollbar-width:thin}
.fy-drw-sec{display:flex;flex-direction:column;gap:9px}
.fy-drw-sec-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:650;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-drw-meta,.fy-drw-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.fy-drw-empty{padding:12px;text-align:center;font-size:12px;border-radius:10px;color:var(--dsw-alias-label-tertiary,#98a2b3);background:var(--fy-surface-well)}
.fy-drw-ok{display:flex;align-items:center;gap:6px;padding:10px 12px;font-size:12.5px;border-radius:10px;background:color-mix(in srgb,var(--fy-ok) 10%,var(--fy-surface-well))}
.fy-qr-box{display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px;border-radius:12px;background:var(--fy-surface-well)}
.fy-qr-img{width:min(200px,100%);height:auto;border-radius:10px;background:#fff;image-rendering:pixelated}
.fy-qr-meta{font-size:11.5px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-checks{display:flex;flex-direction:column;gap:4px}
.fy-check{display:flex;align-items:center;gap:6px;font-size:12px;padding:5px 9px;border-radius:9px;background:var(--fy-surface-well)}
.fy-check.bad{background:color-mix(in srgb,var(--fy-danger) 10%,var(--fy-surface-well))}
.fy-check-d{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-tertiary,#98a2b3);overflow-wrap:anywhere}
.fy-doc-list{display:flex;flex-direction:column;gap:8px}
.fy-doc-item{display:flex;flex-direction:column;gap:5px;padding:9px 11px;border-radius:12px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);border-left:3px solid var(--fy-accent)}
.fy-doc-item.sev-blocker{border-left-color:var(--fy-danger)}
.fy-doc-item.sev-warn{border-left-color:var(--fy-warn)}
.fy-doc-item.is-mine{box-shadow:0 0 0 2px var(--fy-accent-glow)}
.fy-doc-row{display:flex;align-items:center;gap:8px}
.fy-doc-sev{flex:none;font-size:10.5px;font-weight:650;padding:1px 7px;border-radius:6px;color:var(--fy-accent);background:color-mix(in srgb,var(--fy-accent) 12%,transparent)}
.fy-doc-sev.sev-blocker{color:var(--fy-danger);background:color-mix(in srgb,var(--fy-danger) 12%,transparent)}
.fy-doc-sev.sev-warn{color:var(--fy-warn);background:color-mix(in srgb,var(--fy-warn) 14%,transparent)}
.fy-doc-title{flex:1;min-width:0;font-size:12.5px;font-weight:600;overflow-wrap:anywhere}
.fy-doc-fix{flex:none;height:26px;font-size:11.5px}
.fy-doc-manual{flex:none;display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--fy-warn)}
.fy-doc-detail{font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}

/* ── 手账抽屉 ── */
.fy-rd-tabs{flex:none;display:flex;gap:2px;padding:8px 12px 0;overflow-x:auto;scrollbar-width:none;border-bottom:1px solid var(--fy-border-subtle)}
.fy-rd-tab{flex:none;height:30px;padding:0 12px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary,#8b95a5);font-size:12.5px;cursor:pointer;transition:color .16s,border-color .16s}
.fy-rd-tab.on{color:var(--fy-accent);border-bottom-color:var(--fy-accent);font-weight:600}
.fy-rd-pane{display:flex;flex-direction:column;gap:12px}
.fy-rd-card{padding:11px 13px;border-radius:14px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle)}
.fy-rd-label{margin-bottom:6px;font-size:11px;font-weight:650;letter-spacing:.1em;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-rd-list{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font-size:12.5px;line-height:1.6}
.fy-rd-line{display:flex;gap:10px;padding:4px 0;font-size:12.5px;line-height:1.6}
.fy-rd-day{flex:none;font-size:11px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-rd-dream{display:flex;align-items:baseline;gap:6px;padding:4px 0;font-size:12.5px;line-height:1.6}
.fy-rd-story-title{margin-bottom:6px;font-size:14px;font-weight:650}
.fy-rd-thread{margin-top:8px}
.fy-rd-bullet{position:relative;padding-left:12px;font-size:12.5px;line-height:1.6;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-rd-bullet::before{content:"";position:absolute;left:1px;top:.72em;width:4px;height:4px;border-radius:50%;background:var(--fy-accent)}
.fy-md{font-size:12.5px;line-height:1.7;overflow-wrap:anywhere}
.fy-md p{margin:0 0 8px}
.fy-md p:last-child{margin-bottom:0}
.fy-md ul,.fy-md ol{margin:0 0 8px;padding-left:18px}
.fy-md-h{margin:10px 0 5px;font-size:13px;font-weight:650}
.fy-md code{font-family:ui-monospace,Consolas,"Courier New",monospace;font-size:11.5px;padding:1px 5px;border-radius:5px;background:var(--fy-surface-well)}
.fy-md blockquote{margin:0 0 8px;padding-left:10px;border-left:2px solid var(--fy-border-strong);color:var(--dsw-alias-label-secondary,#8b95a5)}

/* ── 窄容器与低矮视口 ── */
@container fy-world (max-width:640px){
  .fy-rb-title,.fy-rb-lbl{display:none}
  .fy-rb-btn{padding:0 9px}
  .fy-vessel{width:176px;height:176px}
  .fy-dk-pill{min-width:48px;height:46px;padding:3px 4px}
  .fy-dk-kbd{display:none}
  .fy-dk-whisper{flex:1 1 100%;max-width:none;order:3}
  .fy-dk-utils{order:2}
  .fy-dk-pills{order:1}
  .fy-dock{width:100%}
  .fy-dk-util .fy-dk-kbd{display:none}
  .fy-sat{width:40px;height:40px;margin:-20px 0 0 -20px}
  .fy-drawer{width:100%}
}
@container fy-world (max-width:420px){
  .fy-dk-pills{width:100%;justify-content:space-between}
  .fy-dk-pill{flex:1;min-width:0}
  .fy-dk-utils{width:100%;justify-content:space-between}
  .fy-dk-util{flex:1;justify-content:center;padding:0 6px}
}
@media (max-height:720px){.fy-stage.fy-world{height:max(560px,calc(100vh - 12px))}}

/* ── 深色：只补需要修正的几处（其余由 --fy-* 令牌自动切换） ── */
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .fy-world{
  background:radial-gradient(70% 46% at 50% 38%,var(--world-soft),transparent 72%),radial-gradient(60% 40% at 12% 0%,rgba(34,211,238,.14),transparent 70%),linear-gradient(180deg,var(--fy-water-0),var(--fy-water-1))}
:root:not([data-theme=light]) .fy-dial-bg{fill:rgba(255,255,255,.04)}
:root:not([data-theme=light]) .fy-sat-dot{border-color:var(--fy-water-1)}
:root:not([data-theme=light]) .fy-drawer{box-shadow:-18px 0 48px -12px rgba(0,0,0,.7)}}
html[data-theme=dark] .fy-world,.dark .fy-world{
  background:radial-gradient(70% 46% at 50% 38%,var(--world-soft),transparent 72%),radial-gradient(60% 40% at 12% 0%,rgba(34,211,238,.14),transparent 70%),linear-gradient(180deg,var(--fy-water-0),var(--fy-water-1))}
html[data-theme=dark] .fy-dial-bg,.dark .fy-dial-bg{fill:rgba(255,255,255,.04)}
html[data-theme=dark] .fy-sat-dot,.dark .fy-sat-dot{border-color:var(--fy-water-1)}
html[data-theme=dark] .fy-drawer,.dark .fy-drawer{box-shadow:-18px 0 48px -12px rgba(0,0,0,.7)}

/* ── 减弱动效：停掉持续动画，状态仍可读 ── */
@media (prefers-reduced-motion:reduce){
  .fy-spirit-fish,.fy-spirit-tail,.fy-spirit-fin,.fy-spirit-mote,.fy-arc-flow,.fy-spectrum.is-active i,.fy-dial-next path,.fy-rb-live.is-live .fy-rb-beacon,.fy-world-loading::after,.fy-speech-caret{animation:none !important}
  .fy-vessel,.fy-vessel-media,.fy-dial-orb,.fy-wing,.fy-feed-item,.fy-drawer,.fy-ward,.fy-work{transition:none !important;animation:none !important}
  .fy-vessel.is-wobble{animation:none !important}
}
`;

		// ── 记忆宇宙光学样式：深空观测站（暗）/ 晨光天文馆光学玻璃（亮）；窄屏压缩规则同时挂在 @media 与 @container ──
		const CSS_MEMORY_NARROW = `
  .fy-mp-tabs{flex-wrap:nowrap;overflow-x:auto;padding-bottom:4px}
  .fy-mp-tab{flex:0 0 auto}
  .fy-mp-item{flex-wrap:wrap}
  .fy-mp-text{white-space:normal;overflow:visible;overflow-wrap:anywhere}
  .fy-mp-meta{margin-left:0}
  .fy-mp-drawer{position:absolute;top:auto;left:8px;right:8px;bottom:8px;width:auto;max-height:58%;box-shadow:var(--fy-shadow-pop)}
  .fy-mu-hud{padding-left:8px;padding-right:8px;gap:6px}
  .fy-mu-hud-left{order:2;flex:1 1 100%;justify-content:center;overflow-x:auto;scrollbar-width:none}
  .fy-mu-lens{order:1;display:flex;max-width:100%;overflow-x:auto;scrollbar-width:none}
  .fy-mu-lens-ind{display:none}
  .fy-mu-lens .fy-mp-tab.on{background:linear-gradient(135deg,color-mix(in srgb,var(--fy-accent) 18%,transparent),color-mix(in srgb,var(--fy-accent-2) 14%,transparent))}
  .fy-mu-hud-right{order:3;flex:1 1 100%;justify-content:space-between}
  .fy-mu-search{flex:1 1 90px}
  .fy-mu-search input{width:100%}
  .fy-mu-world{display:none}
  .fy-mu-suggest{top:calc(150px + var(--dsh-frame-top-clearance,0px))}
  .fy-mem-universe[data-inspect="1"] .fy-gc-controls{display:none}
  .fy-gc-legend{display:none}
  .fy-gc-controls{bottom:10px}
  .fy-cc{padding-top:calc(150px + var(--dsh-frame-top-clearance,0px))}
  .fy-cc-scroll{padding-right:52px;padding-left:12px}
  .fy-sa{padding:calc(150px + var(--dsh-frame-top-clearance,0px)) 10px 20px;grid-template-columns:minmax(0,1fr)}
  .fy-sa-quick{grid-template-columns:minmax(0,1fr)}
`;
		const CSS_MEMORY = `
/* ── 根容器：全视口深空 / 晨光天文馆 ── */
.fy-mem-universe{
  --mu-dark:0;--mu-ink:#14213d;--mu-mute:rgba(30,50,90,.62);--mu-faint:rgba(30,50,90,.4);
  --mu-glass:rgba(255,255,255,.72);--mu-glass-strong:rgba(255,255,255,.88);--mu-line:rgba(47,91,231,.16);--mu-line-strong:rgba(47,91,231,.3);
  --mu-glow:rgba(47,91,231,.2);--mu-well:rgba(47,91,231,.06);--mu-shadow:0 10px 30px -12px rgba(20,33,61,.22),0 2px 6px rgba(20,33,61,.06);
  --fy-plat-bilibili:#e63e73;--fy-plat-qq:#0891b2;--fy-plat-wechat:#0f9d6c;--fy-plat-douyin:#8b3fd9;--fy-plat-esp32:#d98e0b;--fy-plat-misc:#64748b;
  position:relative;width:100%;height:100%;min-height:560px;overflow:hidden;box-sizing:border-box;isolation:isolate;
  container-type:inline-size;container-name:fy-mem;font-size:13px;color:var(--mu-ink);
  background:linear-gradient(160deg,#f4f7fc 0%,#e6effb 100%)}
.fy-mem-universe *,.fy-mem-universe *::before,.fy-mem-universe *::after{box-sizing:border-box}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .fy-mem-universe{
  --mu-dark:1;--mu-ink:#e8eefc;--mu-mute:rgba(190,205,235,.64);--mu-faint:rgba(190,205,235,.42);
  --mu-glass:rgba(13,20,36,.62);--mu-glass-strong:rgba(14,22,38,.86);--mu-line:rgba(122,167,255,.2);--mu-line-strong:rgba(122,167,255,.36);
  --mu-glow:rgba(34,211,238,.22);--mu-well:rgba(122,167,255,.08);--mu-shadow:0 18px 46px -14px rgba(0,0,0,.66),0 0 0 1px rgba(255,255,255,.05);
  --fy-plat-bilibili:#fb7299;--fy-plat-qq:#22d3ee;--fy-plat-wechat:#2ee59d;--fy-plat-douyin:#a855f7;--fy-plat-esp32:#f5b73b;--fy-plat-misc:#94a3b8;
  background:linear-gradient(160deg,#060a14 0%,#0d1629 100%)}}
html[data-theme=dark] .fy-mem-universe,.dark .fy-mem-universe{
  --mu-dark:1;--mu-ink:#e8eefc;--mu-mute:rgba(190,205,235,.64);--mu-faint:rgba(190,205,235,.42);
  --mu-glass:rgba(13,20,36,.62);--mu-glass-strong:rgba(14,22,38,.86);--mu-line:rgba(122,167,255,.2);--mu-line-strong:rgba(122,167,255,.36);
  --mu-glow:rgba(34,211,238,.22);--mu-well:rgba(122,167,255,.08);--mu-shadow:0 18px 46px -14px rgba(0,0,0,.66),0 0 0 1px rgba(255,255,255,.05);
  --fy-plat-bilibili:#fb7299;--fy-plat-qq:#22d3ee;--fy-plat-wechat:#2ee59d;--fy-plat-douyin:#a855f7;--fy-plat-esp32:#f5b73b;--fy-plat-misc:#94a3b8;
  background:linear-gradient(160deg,#060a14 0%,#0d1629 100%)}

/* ── 极光背景层 ── */
.fy-mu-backdrop{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.fy-mu-backdrop i{position:absolute;border-radius:50%;filter:blur(70px);opacity:.5;animation:fy-mu-drift 28s ease-in-out infinite alternate}
.fy-mu-backdrop i:nth-child(1){width:46%;height:52%;left:-8%;top:-12%;background:radial-gradient(circle,rgba(8,145,178,.32),transparent 68%)}
.fy-mu-backdrop i:nth-child(2){width:44%;height:50%;right:-10%;top:8%;background:radial-gradient(circle,rgba(124,58,237,.24),transparent 68%);animation-delay:-9s}
.fy-mu-backdrop i:nth-child(3){width:50%;height:46%;left:24%;bottom:-18%;background:radial-gradient(circle,rgba(47,91,231,.26),transparent 68%);animation-delay:-17s}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .fy-mu-backdrop i{opacity:.62}}
html[data-theme=dark] .fy-mu-backdrop i,.dark .fy-mu-backdrop i{opacity:.62}
@keyframes fy-mu-drift{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(4%,3%,0) scale(1.1)}}
.fy-mu-stage{position:absolute;inset:0;z-index:1}
.fy-mu-view{position:absolute;inset:0}
.fy-mu-view[data-on="0"]{display:none}
.fy-mu-pane{overflow:hidden}

/* ── 顶部悬浮观测 HUD（让出窗口控件）── */
.fy-mu-hud{position:absolute;z-index:20;left:0;right:0;top:0;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 14px;
  padding:calc(12px + var(--dsh-frame-top-clearance,0px)) 14px 10px;pointer-events:none}
.fy-mu-hud>*{pointer-events:auto}
.fy-mu-hud-left,.fy-mu-lens,.fy-mu-hud-right{display:flex;align-items:center;gap:7px;min-width:0;padding:5px 10px;border-radius:999px;
  border:1px solid var(--mu-line);background:var(--mu-glass);backdrop-filter:blur(16px) saturate(150%);-webkit-backdrop-filter:blur(16px) saturate(150%);
  box-shadow:var(--mu-shadow),inset 0 1px 0 var(--fy-specular-top)}
.fy-mu-mode{display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px;
  border:1px solid var(--mu-line);background:var(--mu-well);white-space:nowrap}
.fy-mu-mode::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--mu-faint)}
.fy-mu-mode[data-mode="live"]{border-color:color-mix(in srgb,var(--fy-ok) 42%,transparent);background:color-mix(in srgb,var(--fy-ok) 12%,transparent)}
.fy-mu-mode[data-mode="live"]::before{background:var(--fy-ok);box-shadow:0 0 9px var(--fy-ok-glow);animation:fy-breathe 2.8s ease-in-out infinite}
.fy-mu-mode[data-mode="demo"]{border-color:color-mix(in srgb,var(--fy-accent) 44%,transparent);background:color-mix(in srgb,var(--fy-accent) 12%,transparent)}
.fy-mu-mode[data-mode="demo"]::before{background:var(--fy-accent)}
.fy-mu-mode[data-mode="shadow"]{border-color:color-mix(in srgb,var(--fy-warn) 44%,transparent);background:color-mix(in srgb,var(--fy-warn) 12%,transparent)}
.fy-mu-mode[data-mode="shadow"]::before{background:var(--fy-warn);box-shadow:0 0 9px var(--fy-warn-glow);animation:fy-breathe 3.4s ease-in-out infinite}
.fy-mu-hud .fy-tip{gap:5px}
.fy-mu-vital{background:transparent;border-color:transparent;padding:3px 8px;color:var(--mu-mute)}
.fy-mu-vital b{color:var(--mu-ink)}
.fy-mu-vital[data-alert="1"]{border-color:color-mix(in srgb,var(--fy-warn) 46%,transparent);background:color-mix(in srgb,var(--fy-warn) 12%,transparent)}
.fy-mu-vital[data-alert="1"] b{color:var(--fy-warn)}

/* ── 三镜头光学切换器 ── */
.fy-mu-lens{position:relative;display:grid;grid-template-columns:repeat(3,1fr);padding:3px;gap:0}
.fy-mu-lens-ind{position:absolute;top:3px;bottom:3px;left:3px;width:calc((100% - 6px) / 3);border-radius:999px;pointer-events:none;
  background:linear-gradient(135deg,color-mix(in srgb,var(--fy-accent) 24%,transparent),color-mix(in srgb,var(--fy-accent-2) 20%,transparent));
  border:1px solid color-mix(in srgb,var(--fy-accent) 46%,transparent);box-shadow:0 2px 14px -3px var(--fy-accent-glow),inset 0 1px 0 rgba(255,255,255,.28);
  transform:translateX(calc(var(--lens-i,0) * 100%));transition:transform .42s var(--fy-ease-spring)}
.fy-mu-lens .fy-mp-tab{position:relative;z-index:1;text-align:center;padding:6px 16px;background:transparent;border-color:transparent;box-shadow:none}
.fy-mu-lens .fy-mp-tab.on{background:transparent;border-color:transparent;box-shadow:none;color:var(--mu-ink)}
.fy-mu-lens .fy-mp-tab.on::after{display:none}
.fy-mp-tabs{scrollbar-width:none}
.fy-mp-tabs::-webkit-scrollbar{display:none}
.fy-mp-tab{background:transparent;border:1px solid transparent;border-radius:999px;font:inherit;font-size:12.5px;font-weight:500;color:var(--mu-mute);cursor:pointer;white-space:nowrap;
  transition:color .18s,transform .16s var(--fy-ease-spring)}
.fy-mp-tab:hover{color:var(--mu-ink)}
.fy-mp-tab:active{transform:scale(.96)}
.fy-mp-tab:focus-visible{outline:2px solid var(--fy-accent);outline-offset:1px}
.fy-mp-tab.on{font-weight:600;color:var(--mu-ink)}

/* ── HUD 右侧：搜索 / 演示 / 刷新 / 世界 ── */
.fy-mu-search{position:relative;display:inline-flex;align-items:center}
.fy-mu-search input{width:168px;padding:5px 30px 5px 12px;border-radius:999px;font-size:12.5px}
.fy-mu-search kbd{position:absolute;right:8px;font:inherit;font-size:10.5px;line-height:1;padding:2px 6px;border-radius:5px;pointer-events:none;
  border:1px solid var(--mu-line);color:var(--mu-faint);background:var(--mu-well)}
.fy-mu-search input:focus+kbd{opacity:0}
.fy-mu-demo{border-radius:999px;font-weight:600;white-space:nowrap}
.fy-mu-demo.on{background:linear-gradient(135deg,rgba(124,58,237,.22),rgba(13,148,136,.2));border-color:rgba(124,58,237,.5);color:var(--mu-ink);box-shadow:0 0 16px -2px rgba(124,58,237,.4)}
.fy-mu-demo[data-suggest="1"]{animation:fy-mu-nudge 2.2s ease-in-out infinite;border-color:var(--fy-accent-2)}
@keyframes fy-mu-nudge{0%,100%{box-shadow:0 0 0 0 var(--fy-cyan-glow)}50%{box-shadow:0 0 0 7px transparent}}
.fy-mu-refresh{border-radius:999px;min-width:30px}
.fy-mu-refresh:hover:not(:disabled){transform:translateY(-1px) rotate(24deg)}
.fy-mu-world{border-radius:999px;white-space:nowrap}
.fy-mu-world svg{margin-left:1px}

/* ── 浮层：建议胶囊 / 演示徽章 / 吐司 ── */
.fy-mu-suggest{position:absolute;z-index:18;left:50%;top:calc(76px + var(--dsh-frame-top-clearance,0px));transform:translateX(-50%);display:flex;align-items:center;gap:12px;
  padding:6px 8px 6px 16px;border-radius:999px;border:1px solid color-mix(in srgb,var(--fy-accent-2) 40%,var(--mu-line));
  background:var(--mu-glass-strong);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:var(--mu-shadow);animation:fy-enter .4s var(--fy-ease-expo)}
.fy-mu-demo-badge{position:absolute;z-index:18;left:50%;bottom:64px;transform:translateX(-50%);display:inline-flex;align-items:center;gap:8px;padding:4px 14px;border-radius:999px;
  font-size:12px;font-weight:600;border:1px solid rgba(124,58,237,.4);background:var(--mu-glass-strong);color:var(--mu-ink);pointer-events:none}
.fy-mu-demo-badge i{width:7px;height:7px;border-radius:50%;background:linear-gradient(135deg,#a78bfa,#2dd4bf);box-shadow:0 0 10px rgba(167,139,250,.7);animation:fy-breathe 2.6s ease-in-out infinite}
.fy-mem-universe[data-lens="chronicle"] .fy-mu-demo-badge,.fy-mem-universe[data-lens="self"] .fy-mu-demo-badge{bottom:14px}
.fy-mu-toast{position:absolute;z-index:50;left:50%;bottom:22px;transform:translateX(-50%);max-width:min(480px,calc(100% - 28px));padding:9px 16px;border-radius:12px;font-size:12.5px;
  border:1px solid var(--mu-line-strong);background:var(--mu-glass-strong);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);box-shadow:var(--mu-shadow);
  animation:fy-enter .28s var(--fy-ease-expo)}
.fy-mu-toast[data-tone="ok"]{border-color:color-mix(in srgb,var(--fy-ok) 50%,transparent)}
.fy-mu-toast[data-tone="err"]{border-color:color-mix(in srgb,var(--fy-danger) 50%,transparent)}
.fy-mu-toast[data-tone="demo"]{border-color:rgba(124,58,237,.5)}
.fy-mu-loading{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:14px}
.fy-mu-loading i{width:12px;height:12px;border-radius:50%;background:var(--fy-accent-2);box-shadow:0 0 18px var(--fy-cyan-glow);animation:fy-breathe 1.4s ease-in-out infinite}
.fy-mu-loading i:nth-child(2){animation-delay:.2s;background:var(--fy-accent)}
.fy-mu-loading i:nth-child(3){animation-delay:.4s;background:#a78bfa}
.fy-mu-center{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:12px;flex-direction:column;pointer-events:none}
.fy-mu-center>*{pointer-events:auto}
.fy-mu-void b{font-size:14px;font-weight:600;color:var(--mu-mute)}
.fy-gc-wrap{position:absolute;inset:0}

/* ── 星海画布 / SVG 降级 ── */
.fy-gc{position:absolute;inset:0;overflow:hidden}
.fy-gc-canvas{display:block;width:100%;height:100%;touch-action:none;outline:none}
.fy-gc-canvas:focus-visible{box-shadow:inset 0 0 0 2px var(--fy-accent)}
.fy-gc-hover{position:absolute;left:0;top:0;z-index:5;pointer-events:none;opacity:0;padding:4px 11px;border-radius:999px;font-size:12px;font-weight:500;white-space:nowrap;
  border:1px solid var(--mu-line-strong);background:var(--mu-glass-strong);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:var(--mu-shadow);transition:opacity .12s}
.fy-gc-controls{position:absolute;left:0;right:0;bottom:16px;z-index:6;display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px 12px;padding:0 14px;pointer-events:none}
.fy-gc-controls>*{pointer-events:auto}
.fy-mem-universe[data-inspect="1"] .fy-gc-controls{right:396px}
.fy-gc-fields,.fy-gc-zoom{display:inline-flex;align-items:center;gap:3px;padding:4px;border-radius:999px;border:1px solid var(--mu-line);
  background:var(--mu-glass);backdrop-filter:blur(16px) saturate(150%);-webkit-backdrop-filter:blur(16px) saturate(150%);box-shadow:var(--mu-shadow)}
.fy-gc-field{border:1px solid transparent;background:transparent;border-radius:999px;padding:6px 14px;font:inherit;font-size:12.5px;font-weight:500;color:var(--mu-mute);cursor:pointer;white-space:nowrap;
  transition:background .2s var(--fy-ease-snappy),color .18s,box-shadow .22s,transform .16s var(--fy-ease-spring)}
.fy-gc-field:hover{color:var(--mu-ink)}
.fy-gc-field:active{transform:scale(.96)}
.fy-gc-field:focus-visible,.fy-gc-zbtn:focus-visible{outline:2px solid var(--fy-accent);outline-offset:1px}
.fy-gc-field.on{color:var(--mu-ink);font-weight:600;border-color:color-mix(in srgb,var(--fy-accent) 46%,transparent);
  background:linear-gradient(135deg,color-mix(in srgb,var(--fy-accent) 22%,transparent),color-mix(in srgb,var(--fy-accent-2) 18%,transparent));box-shadow:0 2px 12px -3px var(--fy-accent-glow)}
.fy-gc-tip{margin:0 6px 0 2px}
.fy-gc-tip .fy-tip-pop{left:auto;right:0;top:auto;bottom:calc(100% + 9px)}
.fy-gc-zbtn{min-width:30px;height:28px;padding:0 10px;border-radius:999px;border:1px solid transparent;background:transparent;font:inherit;font-size:13px;font-weight:600;color:var(--mu-ink);cursor:pointer;
  transition:background .16s,transform .16s var(--fy-ease-spring)}
.fy-gc-zbtn:hover{background:var(--mu-well)}
.fy-gc-zbtn:active{transform:scale(.94)}
.fy-gc-reset{font-size:12px;font-weight:500;color:var(--mu-mute)}
.fy-gc-zval{min-width:48px;text-align:center;font-size:12px;font-variant-numeric:tabular-nums;color:var(--mu-mute)}
.fy-gc-legend{position:absolute;left:16px;bottom:22px;z-index:4;display:flex;align-items:center;gap:10px;font-size:11.5px;color:var(--mu-mute);pointer-events:none}
.fy-gc-leg{display:inline-flex;align-items:center;gap:5px}
.fy-gc-leg i{width:8px;height:8px;border-radius:50%;box-shadow:0 0 8px currentColor}
.fy-gc-legsep{width:1px;height:12px;background:var(--mu-line-strong)}
.fy-gc-leg .fy-gc-shape{border-radius:0;box-shadow:none;background:var(--fy-accent);width:9px;height:9px}
.fy-gc-leg[data-kind="topic"] .fy-gc-shape{border-radius:50%;background:radial-gradient(circle,#fff 0,#7aa7ff 55%,transparent 56%)}
.fy-gc-leg[data-kind="fact"] .fy-gc-shape{transform:rotate(45deg) scale(.85);background:var(--fy-warn)}
.fy-gc-leg[data-kind="entity"] .fy-gc-shape{clip-path:polygon(25% 5%,75% 5%,100% 50%,75% 95%,25% 95%,0 50%);background:var(--fy-accent-2)}
.fy-gc-leg[data-kind="dream"] .fy-gc-shape{border-radius:50%;background:linear-gradient(135deg,#c4b5fd,#5eead4)}
@container fy-mem (max-width:1180px){.fy-gc-legend{display:none}}

.fy-gc-svgmode{background:transparent}
.fy-gc-svg{display:block;width:100%;height:100%}
.fy-gs-well{fill:none;stroke-width:1.2;stroke-dasharray:5 6;opacity:.5}
.fy-gs-ring{fill:none;stroke:var(--mu-line-strong);stroke-width:1;stroke-dasharray:2 7}
.fy-gs-guide-label{font-size:11px;font-weight:600;fill:var(--mu-mute)}
.fy-gs-edge{fill:none;stroke:var(--fy-accent);stroke-width:1;stroke-opacity:.26;transition:stroke-opacity .2s}
.fy-gs-edge[data-kind="parent"],.fy-gs-edge[data-kind="relates"]{stroke-width:1.8;stroke-opacity:.36}
.fy-gs-edge[data-kind="evidence"]{stroke:var(--fy-warn);stroke-dasharray:5 4;stroke-opacity:.42}
.fy-gs-edge[data-kind="mentions"]{stroke:var(--fy-accent-2);stroke-dasharray:3 4;stroke-opacity:.42}
.fy-gs-edge[data-kind="dream-prov"]{stroke:#a78bfa;stroke-dasharray:1.5 5;stroke-linecap:round;stroke-opacity:.6}
.fy-gs-edge[data-lit="1"]{stroke-opacity:.95;stroke-width:2}
.fy-gs-edge[data-dim="1"]{stroke-opacity:.07}
.fy-gs-laser-a{fill:none;stroke:var(--fy-accent-2);stroke-width:1.8;stroke-dasharray:9 6;animation:fy-flow-dash 1.2s linear infinite}
.fy-gs-laser-b{fill:none;stroke:var(--fy-warn);stroke-width:1.8;stroke-dasharray:9 6;stroke-dashoffset:-7.5;animation:fy-flow-dash 1.2s linear infinite}
.fy-gs-star{cursor:pointer;outline:none;transition:opacity .2s}
.fy-gs-star[data-dim="1"]{opacity:.2}
.fy-gs-star:focus-visible .fy-gs-core,.fy-gs-star:focus-visible .fy-gs-dot{stroke:var(--mu-ink);stroke-width:2}
.fy-gs-glow{fill:var(--fy-accent);opacity:.2}
.fy-gs-orbit{fill:none;stroke:var(--fy-accent);stroke-width:1;stroke-dasharray:3 4;opacity:.6}
.fy-gs-core{fill:var(--fy-accent);stroke:#fff;stroke-width:1.2}
.fy-gs-dot{stroke:rgba(255,255,255,.85);stroke-width:1}
.fy-gs-pulse{fill:none;stroke:var(--fy-warn);stroke-width:1.5;transform-box:fill-box;transform-origin:center;animation:fy-mu-ping 2s ease-out infinite}
@keyframes fy-mu-ping{0%{transform:scale(.8);opacity:.9}100%{transform:scale(2.1);opacity:0}}
.fy-gs-fact{fill:var(--fy-warn);stroke:rgba(255,255,255,.85);stroke-width:1}
.fy-gs-star[data-kind="fact"] .fy-gs-glow{fill:var(--fy-warn);opacity:.2}
.fy-gs-disputed{fill:none;stroke:var(--fy-danger);stroke-width:1.2;stroke-dasharray:3 3}
.fy-gs-entity{fill:color-mix(in srgb,var(--fy-accent-2) 24%,transparent);stroke:var(--fy-accent-2);stroke-width:1.6}
.fy-gs-entity-dot{fill:var(--fy-accent-2)}
.fy-gs-dream{fill:#a78bfa;stroke:rgba(255,255,255,.7);stroke-width:1}
.fy-gs-dream-glow{fill:#a78bfa;opacity:.28}
.fy-gs-crescent{fill:none;stroke:rgba(255,255,255,.9);stroke-width:2;stroke-linecap:round}
.fy-gs-star[data-sel="1"] .fy-gs-core,.fy-gs-star[data-sel="1"] .fy-gs-dot,.fy-gs-star[data-sel="1"] .fy-gs-fact,.fy-gs-star[data-sel="1"] .fy-gs-dream{stroke:var(--mu-ink);stroke-width:2.4}
.fy-gs-star[data-hit="1"] .fy-gs-glow{opacity:.7}
.fy-gs-label{font-size:11.5px;font-weight:600;fill:var(--mu-ink);paint-order:stroke;stroke:var(--fy-water-0);stroke-width:3;stroke-linejoin:round;pointer-events:none}
.fy-gs-star[data-kind="episode"] .fy-gs-glow{opacity:.26}

/* ── 右侧光学玻璃检视面板（兼容 MemDrawer）── */
@keyframes fy-gi-in{from{opacity:0;transform:translateX(16px) scale(.985)}to{opacity:1;transform:translateX(0) scale(1)}}
.fy-mp-drawer{position:absolute;z-index:30;top:calc(70px + var(--dsh-frame-top-clearance,0px));right:14px;bottom:14px;width:min(380px,calc(100% - 28px));max-width:100%;
  overflow:auto;display:flex;flex-direction:column;border:1px solid var(--mu-line-strong);border-radius:18px;
  background:var(--mu-glass-strong);backdrop-filter:blur(20px) saturate(160%);-webkit-backdrop-filter:blur(20px) saturate(160%);
  box-shadow:var(--mu-shadow),inset 0 1px 0 var(--fy-specular-top);animation:fy-gi-in .26s var(--fy-ease-expo)}
.fy-gi-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;flex-wrap:wrap;gap:7px;padding:11px 12px 10px 14px;
  background:var(--mu-glass-strong);border-bottom:1px solid var(--mu-line)}
.fy-gi-kind{font-size:11.5px;font-weight:700;letter-spacing:.04em;padding:2px 10px;border-radius:999px;border:1px solid var(--mu-line-strong);background:var(--mu-well)}
.fy-gi-kind[data-kind="topic"]{color:var(--fy-accent);border-color:color-mix(in srgb,var(--fy-accent) 50%,transparent)}
.fy-gi-kind[data-kind="episode"]{color:var(--fy-accent-2);border-color:color-mix(in srgb,var(--fy-accent-2) 50%,transparent)}
.fy-gi-kind[data-kind="fact"]{color:var(--fy-warn);border-color:color-mix(in srgb,var(--fy-warn) 50%,transparent)}
.fy-gi-kind[data-kind="entity"]{color:var(--fy-accent-2);border-color:color-mix(in srgb,var(--fy-accent-2) 50%,transparent)}
.fy-gi-kind[data-kind="dream"]{color:#8b5cf6;border-color:rgba(139,92,246,.5)}
.fy-gi-plat{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;padding:2px 9px;border-radius:999px;border:1px solid var(--mu-line);color:var(--fy-plat-misc)}
.fy-gi-plat[data-platform="bilibili"]{color:var(--fy-plat-bilibili)}
.fy-gi-plat[data-platform="qq"]{color:var(--fy-plat-qq)}
.fy-gi-plat[data-platform="wechat"]{color:var(--fy-plat-wechat)}
.fy-gi-plat[data-platform="douyin"]{color:var(--fy-plat-douyin)}
.fy-gi-plat[data-platform="esp32"]{color:var(--fy-plat-esp32)}
.fy-gi-time{font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--mu-mute)}
.fy-gi-close{margin-left:auto;border-radius:999px}
.fy-gi-body{display:flex;flex-direction:column;gap:12px;padding:12px 14px 16px;min-width:0}
.fy-gi-title{margin:0;font-size:16px;font-weight:700;letter-spacing:-.01em;overflow-wrap:anywhere}
.fy-gi-text{margin:0;font-size:13px;line-height:1.7;overflow-wrap:anywhere}
.fy-gi-dream-text{padding:10px 12px;border-radius:12px;background:linear-gradient(135deg,rgba(167,139,250,.14),rgba(45,212,191,.1));border:1px solid rgba(167,139,250,.32)}
.fy-gi-chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.fy-gi-chips .fy-tag{margin-right:0}
.fy-gi-dreamtag{color:#8b5cf6;border-color:rgba(139,92,246,.4);background:rgba(139,92,246,.1)}
.fy-gi-tag-due{color:var(--fy-danger);border-color:color-mix(in srgb,var(--fy-danger) 44%,transparent);background:color-mix(in srgb,var(--fy-danger) 12%,transparent)}
.fy-gi-tag-warn{color:var(--fy-warn);border-color:color-mix(in srgb,var(--fy-warn) 44%,transparent);background:color-mix(in srgb,var(--fy-warn) 12%,transparent)}
.fy-gi-tag-ok{color:var(--fy-ok);border-color:color-mix(in srgb,var(--fy-ok) 44%,transparent);background:color-mix(in srgb,var(--fy-ok) 12%,transparent)}
.fy-gi-conf{display:flex;align-items:center;gap:9px;font-size:12px;color:var(--mu-mute)}
.fy-gi-conf-track,.fy-cc-conf{position:relative;flex:1;height:6px;border-radius:999px;overflow:hidden;background:var(--mu-well);border:1px solid var(--mu-line)}
.fy-gi-conf-track i,.fy-cc-conf i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--fy-accent-2),var(--fy-accent));box-shadow:0 0 10px var(--fy-cyan-glow);transition:width .5s var(--fy-ease-expo)}
.fy-gi-conf[data-tone="amber"] .fy-gi-conf-track i{background:linear-gradient(90deg,var(--fy-warn),var(--fy-danger))}
.fy-gi-conf[data-tone="violet"] .fy-gi-conf-track i,.fy-cc-conf i{background:linear-gradient(90deg,#a78bfa,#2dd4bf)}
.fy-gi-conf b{color:var(--mu-ink);font-variant-numeric:tabular-nums}
.fy-gi-gauge{display:flex;flex-direction:column;gap:7px;padding:10px 12px;border-radius:14px;border:1px solid var(--mu-line);background:var(--mu-well)}
.fy-gi-gauge-head{display:flex;align-items:center;gap:8px;font-size:12px}
.fy-gi-gauge-head b{margin-left:auto;font-size:15px;font-variant-numeric:tabular-nums}
.fy-gi-gauge-title{font-weight:600;margin-right:4px}
.fy-gi-gauge-track{position:relative;height:9px;border-radius:999px;background:var(--mu-well);border:1px solid var(--mu-line);overflow:hidden}
.fy-gi-gauge-fill{position:absolute;left:0;top:0;bottom:0;border-radius:999px;transition:width .6s var(--fy-ease-expo)}
.fy-gi-gauge[data-state="high"] .fy-gi-gauge-fill{background:linear-gradient(90deg,var(--fy-ok),var(--fy-accent-2));box-shadow:0 0 14px var(--fy-ok-glow)}
.fy-gi-gauge[data-state="mid"] .fy-gi-gauge-fill{background:linear-gradient(90deg,var(--fy-warn),var(--fy-accent));box-shadow:0 0 14px var(--fy-warn-glow)}
.fy-gi-gauge[data-state="low"] .fy-gi-gauge-fill{background:linear-gradient(90deg,var(--fy-danger),var(--fy-warn));box-shadow:0 0 14px var(--fy-danger-glow)}
.fy-gi-gauge[data-state="high"] .fy-gi-gauge-head b{color:var(--fy-ok)}
.fy-gi-gauge[data-state="mid"] .fy-gi-gauge-head b{color:var(--fy-warn)}
.fy-gi-gauge[data-state="low"] .fy-gi-gauge-head b{color:var(--fy-danger)}
.fy-gi-gauge-mark{position:absolute;top:0;bottom:0;width:1px;background:var(--mu-line-strong)}
.fy-gi-actions{display:flex;flex-wrap:wrap;gap:8px}
.fy-gi-wake{position:relative;overflow:visible;border-radius:999px;padding:6px 16px;font-weight:600;
  border-color:color-mix(in srgb,var(--fy-ok) 50%,transparent);background:linear-gradient(135deg,color-mix(in srgb,var(--fy-ok) 20%,transparent),color-mix(in srgb,var(--fy-accent-2) 16%,transparent))}
.fy-gi-wake.burst{animation:fy-flash .9s var(--fy-ease-expo);color:var(--fy-ok)}
.fy-gi-burst{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none}
.fy-gi-burst i{position:absolute;left:-2px;top:-2px;width:4px;height:4px;border-radius:50%;background:var(--fy-ok);box-shadow:0 0 8px var(--fy-ok-glow);
  transform:rotate(var(--a)) translateX(0);animation:fy-gi-spark .9s var(--fy-ease-expo) forwards}
@keyframes fy-gi-spark{to{transform:rotate(var(--a)) translateX(46px) scale(.2);opacity:0}}
.fy-gi-section{display:flex;flex-direction:column;gap:7px}
.fy-gi-section-title{font-size:11.5px;font-weight:700;letter-spacing:.06em;color:var(--mu-mute)}
.fy-gi-links{display:flex;flex-direction:column;gap:4px}
.fy-gi-link{display:flex;align-items:center;gap:8px;width:100%;padding:6px 9px;border-radius:10px;border:1px solid transparent;background:transparent;font:inherit;font-size:12.5px;color:inherit;text-align:left;cursor:pointer;
  transition:background .16s,border-color .16s,transform .18s var(--fy-ease-expo)}
.fy-gi-link:hover{background:var(--mu-well);border-color:var(--mu-line);transform:translateX(2px)}
.fy-gi-link:focus-visible{outline:2px solid var(--fy-accent);outline-offset:-1px}
.fy-gi-link-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--fy-accent);box-shadow:0 0 8px var(--fy-accent-glow)}
.fy-gi-link[data-kind="fact"] .fy-gi-link-dot{border-radius:1px;transform:rotate(45deg);background:var(--fy-warn)}
.fy-gi-link[data-kind="entity"] .fy-gi-link-dot{background:var(--fy-accent-2)}
.fy-gi-link[data-kind="dream"] .fy-gi-link-dot{background:linear-gradient(135deg,#a78bfa,#2dd4bf)}
.fy-gi-link[data-platform="bilibili"] .fy-gi-link-dot{background:var(--fy-plat-bilibili)}
.fy-gi-link[data-platform="qq"] .fy-gi-link-dot{background:var(--fy-plat-qq)}
.fy-gi-link[data-platform="wechat"] .fy-gi-link-dot{background:var(--fy-plat-wechat)}
.fy-gi-link[data-platform="douyin"] .fy-gi-link-dot{background:var(--fy-plat-douyin)}
.fy-gi-link[data-platform="esp32"] .fy-gi-link-dot{background:var(--fy-plat-esp32)}
.fy-gi-link-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fy-gi-link-time{flex:none;font-size:11px;font-variant-numeric:tabular-nums;color:var(--mu-faint)}

/* ── 荧光溯源脊线 ── */
.fy-gi-spine{position:relative;list-style:none;margin:0;padding:0 0 0 18px;display:flex;flex-direction:column;gap:9px}
.fy-gi-spine::before{content:"";position:absolute;left:5px;top:10px;bottom:10px;width:2px;border-radius:2px;
  background:linear-gradient(180deg,var(--fy-accent-2),var(--fy-accent) 44%,#8b5cf6 74%,var(--fy-ok));box-shadow:0 0 10px var(--fy-accent-glow)}
.fy-gi-step{position:relative;padding:8px 10px;border-radius:12px;border:1px solid var(--mu-line);background:var(--mu-well);min-width:0;
  transition:border-color .18s,background .18s}
.fy-gi-step:hover{border-color:var(--mu-line-strong)}
.fy-gi-step::before{content:"";position:absolute;left:-17px;top:13px;width:9px;height:9px;border-radius:50%;background:var(--fy-accent-2);
  border:2px solid var(--fy-surface-elevated);box-shadow:0 0 9px var(--fy-cyan-glow)}
.fy-gi-step[data-kind="ep"]::before{background:var(--fy-accent);box-shadow:0 0 9px var(--fy-accent-glow)}
.fy-gi-step[data-kind="story"]::before{background:#8b5cf6;box-shadow:0 0 9px rgba(139,92,246,.5)}
.fy-gi-step[data-kind="topic"]::before{background:var(--fy-ok);box-shadow:0 0 9px var(--fy-ok-glow)}
.fy-gi-step[data-kind="fact"]::before{background:var(--fy-warn);box-shadow:0 0 9px var(--fy-warn-glow)}
.fy-gi-step[data-kind="alarm"]::before{background:var(--fy-danger);box-shadow:0 0 9px var(--fy-danger-glow)}
.fy-gi-step[data-branch="1"]{margin-left:14px}
.fy-gi-step[data-branch="1"]::before{left:-31px}
.fy-gi-step[data-branch="1"]::after{content:"";position:absolute;left:-22px;top:17px;width:21px;height:1px;background:color-mix(in srgb,var(--fy-accent-2) 56%,transparent)}
.fy-gi-step[data-missing="1"]::before{background:var(--fy-surface-elevated);border-color:var(--fy-warn);box-shadow:none}
.fy-gi-step-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.fy-gi-step-head .fy-tag{margin-right:0}
.fy-gi-kindtag{font-weight:600;color:var(--mu-ink)}
.fy-gi-step-body{margin-top:5px;font-size:12.5px;line-height:1.65;overflow-wrap:anywhere}
.fy-gi-bullet{margin-top:5px;font-size:12px;line-height:1.6;overflow-wrap:anywhere}
.fy-mp-id{background:var(--mu-well);border:1px solid var(--mu-line);border-radius:6px;padding:1px 6px;font:inherit;font-size:11px;font-variant-numeric:tabular-nums;color:var(--mu-mute);
  cursor:pointer;overflow-wrap:anywhere;text-align:left;transition:color .16s,border-color .16s,background .16s,box-shadow .18s}
button.fy-mp-id:hover{color:var(--mu-ink);border-color:var(--fy-accent);background:color-mix(in srgb,var(--fy-accent) 12%,transparent);box-shadow:0 0 9px -2px var(--fy-accent-glow)}
button.fy-mp-id:focus-visible{outline:2px solid var(--fy-accent);outline-offset:1px}
span.fy-mp-id{cursor:default}
.fy-mp-kw{display:flex;flex-wrap:wrap;gap:4px;min-width:0}
.fy-mp-kw .fy-tag{margin-right:0}
.fy-mp-meta{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-left:auto;min-width:0;max-width:100%}
.fy-mp-sub{font-size:12px;color:var(--mu-mute);min-width:0;overflow-wrap:anywhere}
.fy-mp-time{font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--mu-faint);flex:none}
.fy-mp-who{font-weight:600;flex:none}
.fy-mp-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fy-mp-item{display:flex;align-items:baseline;gap:8px;width:100%;min-width:0;padding:7px 10px;background:transparent;border:1px solid transparent;border-radius:10px;font:inherit;color:inherit;text-align:left;cursor:pointer;
  transition:background .16s var(--fy-ease-snappy),border-color .16s,transform .18s var(--fy-ease-expo),opacity .2s}
.fy-mp-item:hover{background:var(--mu-well);border-color:var(--mu-line);transform:translateX(2px)}
.fy-mp-item:focus-visible{outline:2px solid var(--fy-accent);outline-offset:1px}
.fy-mp-empty{display:flex;align-items:center;justify-content:center;gap:8px;padding:26px 14px;border-radius:14px;border:1px dashed var(--mu-line-strong);background:var(--mu-well);font-size:12.5px;color:var(--mu-mute)}
.fy-mp-empty::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--fy-accent-2);opacity:.6;box-shadow:0 0 8px var(--fy-cyan-glow)}
.fy-mp-skel{display:flex;flex-direction:column;gap:9px;padding:12px;border-radius:14px;border:1px solid var(--mu-line);background:var(--mu-glass)}
.fy-mp-skel i{display:block;height:12px;border-radius:999px;background:linear-gradient(90deg,var(--mu-well),color-mix(in srgb,var(--fy-accent) 16%,transparent),var(--mu-well));
  background-size:220% 100%;animation:fy-mp-shimmer 1.3s linear infinite}
.fy-mp-skel i:nth-child(2){width:84%}
.fy-mp-skel i:nth-child(3){width:62%}
@keyframes fy-mp-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}

/* ── 时光胶片 ── */
.fy-cc{position:relative;height:100%;padding-top:calc(76px + var(--dsh-frame-top-clearance,0px));display:flex;flex-direction:column}
.fy-cc-bar{display:flex;align-items:center;flex-wrap:wrap;gap:8px 14px;padding:4px 62px 10px 22px}
.fy-cc-pills{display:inline-flex;gap:3px;padding:3px;border-radius:999px;border:1px solid var(--mu-line);background:var(--mu-glass)}
.fy-cc-pill{border:1px solid transparent;background:transparent;border-radius:999px;padding:4px 13px;font:inherit;font-size:12.5px;font-weight:500;color:var(--mu-mute);cursor:pointer;white-space:nowrap;
  transition:background .2s,color .18s,transform .16s var(--fy-ease-spring)}
.fy-cc-pill:hover{color:var(--mu-ink)}
.fy-cc-pill:active{transform:scale(.96)}
.fy-cc-pill:focus-visible{outline:2px solid var(--fy-accent);outline-offset:1px}
.fy-cc-pill.on{color:var(--mu-ink);font-weight:600;border-color:color-mix(in srgb,var(--fy-accent) 44%,transparent);
  background:linear-gradient(135deg,color-mix(in srgb,var(--fy-accent) 20%,transparent),color-mix(in srgb,var(--fy-accent-2) 15%,transparent))}
.fy-cc-plats{display:inline-flex;gap:4px;flex-wrap:wrap}
.fy-cc-platdot{display:inline-flex;align-items:center;gap:6px;padding:3px 10px 3px 8px;border-radius:999px;border:1px solid var(--mu-line);background:transparent;font:inherit;font-size:12px;color:var(--mu-mute);cursor:pointer;
  transition:background .18s,border-color .18s,color .18s,opacity .18s}
.fy-cc-platdot i{width:8px;height:8px;border-radius:50%;background:var(--fy-plat-misc);box-shadow:0 0 8px color-mix(in srgb,var(--fy-plat-misc) 70%,transparent)}
.fy-cc-platdot[data-platform="bilibili"] i{background:var(--fy-plat-bilibili);box-shadow:0 0 8px var(--fy-plat-bilibili)}
.fy-cc-platdot[data-platform="qq"] i{background:var(--fy-plat-qq);box-shadow:0 0 8px var(--fy-plat-qq)}
.fy-cc-platdot[data-platform="wechat"] i{background:var(--fy-plat-wechat);box-shadow:0 0 8px var(--fy-plat-wechat)}
.fy-cc-platdot[data-platform="douyin"] i{background:var(--fy-plat-douyin);box-shadow:0 0 8px var(--fy-plat-douyin)}
.fy-cc-platdot[data-platform="esp32"] i{background:var(--fy-plat-esp32);box-shadow:0 0 8px var(--fy-plat-esp32)}
.fy-cc-platdot:hover{border-color:var(--mu-line-strong);color:var(--mu-ink)}
.fy-cc-platdot[aria-pressed="true"]{color:var(--mu-ink);font-weight:600;border-color:var(--mu-line-strong);background:var(--mu-well)}
.fy-cc-platdot:focus-visible{outline:2px solid var(--fy-accent);outline-offset:1px}
.fy-cc-matches{margin-left:auto}
.fy-cc-scroll{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:6px 62px 40px 22px;scroll-behavior:smooth}
.fy-cc-flow{position:relative;display:flex;flex-direction:column;gap:18px;max-width:880px;margin:0 auto;padding-left:26px}
.fy-cc-flow::before{content:"";position:absolute;left:5px;top:4px;bottom:0;width:2px;border-radius:2px;
  background:linear-gradient(180deg,var(--fy-accent-2),var(--fy-accent) 38%,#8b5cf6 72%,transparent);box-shadow:0 0 12px var(--fy-accent-glow)}
.fy-cc-ribbon{position:relative;padding:12px 14px;border-radius:16px;border:1px solid color-mix(in srgb,var(--fy-warn) 36%,var(--mu-line));
  background:linear-gradient(135deg,color-mix(in srgb,var(--fy-warn) 11%,var(--mu-glass)),var(--mu-glass));backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:var(--mu-shadow);overflow:hidden}
.fy-cc-ribbon::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(240px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);transition:opacity .28s}
.fy-cc-ribbon[data-dim="1"]{opacity:.45}
.fy-cc-ribbon-head{position:relative;display:flex;align-items:center;gap:8px;margin-bottom:6px}
.fy-cc-ribbon-month{font-weight:700;letter-spacing:.02em}
.fy-cc-ribbon-lines{position:relative;display:flex;flex-direction:column}
.fy-cc-ribbon-line{display:flex;align-items:baseline;gap:10px;width:100%;padding:6px 6px;border:0;border-bottom:1px dashed var(--mu-line);background:transparent;font:inherit;color:inherit;text-align:left;cursor:pointer;
  transition:background .16s}
.fy-cc-ribbon-line:last-child{border-bottom:0}
.fy-cc-ribbon-line:hover{background:var(--mu-well)}
.fy-cc-ribbon-line:focus-visible{outline:2px solid var(--fy-accent);outline-offset:-2px}
.fy-cc-ribbon-text{flex:1;min-width:0;overflow-wrap:anywhere}
.fy-cc-rev{margin-right:0;color:var(--fy-warn);border-color:color-mix(in srgb,var(--fy-warn) 40%,transparent)}
.fy-cc-day{position:relative;display:flex;flex-direction:column;gap:12px;scroll-margin-top:12px}
.fy-cc-day-head{display:flex;align-items:center;gap:9px;font-size:15px}
.fy-cc-day-head b{font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.fy-cc-week{font-size:12px;color:var(--mu-mute)}
.fy-cc-today{margin-right:0;color:var(--fy-accent-2);border-color:color-mix(in srgb,var(--fy-accent-2) 44%,transparent)}
.fy-cc-node{position:absolute;left:-26px;top:5px;width:12px;height:12px;border-radius:50%;background:var(--fy-accent-2);border:2px solid var(--fy-surface-0);box-shadow:0 0 12px var(--fy-cyan-glow)}
.fy-cc-card{position:relative;padding:14px 16px;border-radius:16px;border:1px solid var(--mu-line);background:var(--mu-glass);
  backdrop-filter:blur(14px) saturate(140%);-webkit-backdrop-filter:blur(14px) saturate(140%);box-shadow:var(--mu-shadow);overflow:hidden;
  transition:border-color .22s,box-shadow .26s var(--fy-ease-expo),opacity .22s}
.fy-cc-card::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(260px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);transition:opacity .28s}
.fy-cc-card:hover{border-color:var(--mu-line-strong)}
.fy-cc-card[data-dim="1"],.fy-cc-ep[data-dim="1"]{opacity:.36}
.fy-cc-story::after{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,#8b5cf6,var(--fy-accent),var(--fy-accent-2),#2ee59d,transparent)}
.fy-cc-kind{position:relative;display:flex;align-items:center;gap:7px;font-size:11.5px;font-weight:700;letter-spacing:.06em;color:var(--mu-mute);margin-bottom:8px}
.fy-cc-kind i{width:6px;height:6px;border-radius:50%;background:var(--fy-accent);box-shadow:0 0 8px var(--fy-accent-glow)}
.fy-cc-kind .fy-tag{margin:0 0 0 2px}
.fy-cc-title{position:relative;margin:0 0 10px;font-size:15.5px;font-weight:700;letter-spacing:-.01em}
.fy-cc-threads{position:relative;display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}
.fy-cc-thread{padding:10px 12px;border-radius:12px;border:1px solid var(--mu-line);background:var(--mu-well);min-width:0}
.fy-cc-thread-title{font-size:12px;font-weight:700;color:var(--fy-accent);margin-bottom:6px}
.fy-cc-bullet{display:flex;flex-direction:column;gap:4px;padding:5px 0;font-size:12.5px;line-height:1.6;border-top:1px dashed var(--mu-line)}
.fy-cc-bullet:first-of-type{border-top:0}
.fy-cc-digest{position:relative;margin:12px 0 0;padding:9px 13px;border-left:3px solid var(--fy-accent-2);border-radius:0 12px 12px 0;
  background:color-mix(in srgb,var(--fy-accent-2) 8%,transparent);font-size:13px;line-height:1.65;font-style:italic}
.fy-cc-opens{position:relative;display:flex;flex-direction:column;gap:5px;margin-top:10px}
.fy-cc-open{display:flex;align-items:baseline;gap:8px;padding:5px 11px;border-radius:10px;font-size:12.5px;
  border:1px dashed color-mix(in srgb,var(--fy-warn) 46%,transparent);background:color-mix(in srgb,var(--fy-warn) 7%,transparent)}
.fy-cc-open i{flex:none;width:6px;height:10px;clip-path:polygon(0 0,100% 0,100% 100%,50% 72%,0 100%);background:var(--fy-warn)}
.fy-cc-mark{padding:0 2px;border-radius:3px;color:inherit;background:color-mix(in srgb,var(--fy-warn) 42%,transparent)}
.fy-cc-dream{border:0;background:linear-gradient(135deg,rgba(167,139,250,.14),rgba(45,212,191,.1)),var(--mu-glass);isolation:isolate}
.fy-cc-dream::after{content:"";position:absolute;inset:0;border-radius:inherit;padding:1.5px;pointer-events:none;
  background:conic-gradient(from var(--fy-prism-deg),#a78bfa,#2dd4bf,#f0abfc,#7dd3fc,#fde68a,#a78bfa);
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;
  animation:fy-prism-spin 10s linear infinite;opacity:.85}
.fy-cc-dream .fy-cc-kind i{background:linear-gradient(135deg,#a78bfa,#2dd4bf);box-shadow:0 0 9px rgba(167,139,250,.7)}
.fy-cc-dreamtag{color:#8b5cf6;border-color:rgba(139,92,246,.4);background:rgba(139,92,246,.1)}
.fy-cc-dream-text{position:relative;margin:0 0 10px;font-size:14px;line-height:1.75;overflow-wrap:anywhere}
.fy-cc-confrow{position:relative;display:flex;align-items:center;gap:9px;font-size:12px;color:var(--mu-mute);margin-bottom:10px}
.fy-cc-confrow b{color:var(--mu-ink);font-variant-numeric:tabular-nums}
.fy-cc-dream-foot{position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:8px;justify-content:space-between}
.fy-cc-dream-actions{display:inline-flex;gap:6px;flex-wrap:wrap}
.fy-cc-locate{border-radius:999px;border-color:rgba(139,92,246,.5);color:var(--mu-ink)}
.fy-cc-prose{position:relative;margin-top:12px;padding:12px 14px;border-radius:12px;border:1px solid rgba(167,139,250,.3);background:var(--mu-well);font-size:13px;line-height:1.75}
.fy-cc-prose p,.fy-cc-prose ul,.fy-cc-prose blockquote{margin:0 0 8px}
.fy-cc-prose ul{padding-left:18px}
.fy-cc-prose blockquote{padding:4px 12px;border-left:3px solid #a78bfa;color:var(--mu-mute);font-style:italic}
.fy-cc-prose code{padding:0 4px;border-radius:4px;background:var(--mu-well);font-size:12px}
.fy-cc-md-h{margin:6px 0 6px;font-size:13.5px;font-weight:700}
.fy-cc-film{display:flex;flex-direction:column}
.fy-cc-film-strip{display:flex;flex-direction:column;gap:2px;padding:6px;border-radius:14px;border:1px solid var(--mu-line);background:var(--mu-glass);
  backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:var(--mu-shadow);
  background-image:repeating-linear-gradient(180deg,transparent 0,transparent 14px,var(--mu-well) 14px,var(--mu-well) 15px)}
.fy-cc-ep{align-items:center}
.fy-cc-beacon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;color:var(--fy-plat-misc);
  background:color-mix(in srgb,currentColor 14%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,currentColor 38%,transparent),0 0 10px color-mix(in srgb,currentColor 30%,transparent)}
.fy-cc-ep[data-platform="bilibili"] .fy-cc-beacon{color:var(--fy-plat-bilibili)}
.fy-cc-ep[data-platform="qq"] .fy-cc-beacon{color:var(--fy-plat-qq)}
.fy-cc-ep[data-platform="wechat"] .fy-cc-beacon{color:var(--fy-plat-wechat)}
.fy-cc-ep[data-platform="douyin"] .fy-cc-beacon{color:var(--fy-plat-douyin)}
.fy-cc-ep[data-platform="esp32"] .fy-cc-beacon{color:var(--fy-plat-esp32)}
.fy-cc-ep-text{flex:1}

/* ── 44px 日期刻度轨 ── */
.fy-cc-rail{position:absolute;z-index:6;right:0;top:calc(120px + var(--dsh-frame-top-clearance,0px));bottom:18px;width:44px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-end;
  padding:6px 0;background:transparent}
.fy-cc-tick{position:relative;flex:1 1 0;min-height:6px;max-height:34px;width:100%;display:flex;align-items:center;justify-content:flex-end;gap:5px;padding:0 10px 0 0;border:0;background:transparent;cursor:pointer}
.fy-cc-tick-bar{display:block;height:3px;min-width:6px;border-radius:999px;background:var(--mu-line-strong);transition:background .18s,height .18s,box-shadow .2s}
.fy-cc-tick:hover .fy-cc-tick-bar,.fy-cc-tick:focus-visible .fy-cc-tick-bar{background:var(--fy-accent);height:5px;box-shadow:0 0 10px var(--fy-accent-glow)}
.fy-cc-tick[data-active="1"] .fy-cc-tick-bar{background:linear-gradient(90deg,var(--fy-accent-2),var(--fy-accent));height:5px;box-shadow:0 0 10px var(--fy-cyan-glow)}
.fy-cc-tick:focus-visible{outline:2px solid var(--fy-accent);outline-offset:-2px;border-radius:6px}
.fy-cc-tick-dream{flex:none;position:absolute;right:2px;top:50%;width:5px;height:5px;margin-top:-2.5px;border-radius:50%;background:#a78bfa;box-shadow:0 0 8px rgba(167,139,250,.8)}
.fy-cc-loupe{position:absolute;right:50px;transform:translateY(-50%);display:flex;align-items:baseline;gap:7px;padding:6px 12px;border-radius:12px;white-space:nowrap;pointer-events:none;
  border:1px solid var(--mu-line-strong);background:var(--mu-glass-strong);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:var(--mu-shadow);animation:fy-enter .14s var(--fy-ease-expo)}
.fy-cc-loupe span{font-size:11.5px;color:var(--mu-mute)}
.fy-cc-loupe em{font-style:normal;font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--fy-accent-2)}

/* ── 自我与提醒 ── */
.fy-sa{height:100%;overflow-y:auto;overflow-x:hidden;display:grid;grid-template-columns:minmax(0,1.38fr) minmax(0,1fr);gap:16px;align-items:start;
  padding:calc(84px + var(--dsh-frame-top-clearance,0px)) 20px 28px}
@container fy-mem (max-width:880px){.fy-sa{grid-template-columns:minmax(0,1fr)}}
@media (max-width:880px){.fy-sa{grid-template-columns:minmax(0,1fr)}}
.fy-sa-col{display:flex;flex-direction:column;gap:16px;min-width:0}
.fy-sa-card{position:relative;padding:15px 17px;border-radius:18px;border:1px solid var(--mu-line);background:var(--mu-glass);
  backdrop-filter:blur(16px) saturate(150%);-webkit-backdrop-filter:blur(16px) saturate(150%);box-shadow:var(--mu-shadow),inset 0 1px 0 var(--fy-specular-top);min-width:0;
  animation:fy-enter .36s var(--fy-ease-expo) backwards}
.fy-sa-card::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;opacity:var(--spot-o,0);
  background:radial-gradient(260px circle at var(--mx,50%) var(--my,0%),var(--fy-spot-color),transparent 72%);transition:opacity .28s}
.fy-sa-head{position:relative;display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px}
.fy-sa-head h3{margin:0;font-size:15px;font-weight:700;letter-spacing:-.01em}
.fy-sa-ver{margin:0 0 0 2px;color:var(--fy-accent-2);border-color:color-mix(in srgb,var(--fy-accent-2) 44%,transparent)}
.fy-sa-when{font-size:11.5px;color:var(--mu-faint);margin-left:auto}
.fy-sa-layers{position:relative;display:flex;flex-direction:column;gap:10px}
.fy-sa-layer{position:relative;margin:0;padding:12px 14px;border-radius:14px;border:1px solid var(--mu-line);background:var(--mu-well);min-width:0}
.fy-sa-layer p{margin:6px 0 0;font-size:13px;line-height:1.75;overflow-wrap:anywhere}
.fy-sa-layer-tag{display:flex;align-items:center;gap:7px;font-size:11.5px;font-weight:700;letter-spacing:.06em;color:var(--mu-mute)}
.fy-sa-owner{border-color:rgba(59,108,246,.42);background:linear-gradient(135deg,rgba(59,108,246,.13),var(--mu-well));box-shadow:inset 3px 0 0 #3b6cf6}
.fy-sa-owner .fy-sa-layer-tag{color:#3b6cf6}
.fy-sa-self{border-color:color-mix(in srgb,var(--fy-accent-2) 46%,transparent);background:linear-gradient(135deg,color-mix(in srgb,var(--fy-accent-2) 13%,transparent),var(--mu-well));
  box-shadow:inset 3px 0 0 var(--fy-accent-2),0 0 22px -10px var(--fy-cyan-glow)}
.fy-sa-self .fy-sa-layer-tag{color:var(--fy-accent-2)}
.fy-sa-pulse{width:8px;height:8px;border-radius:50%;background:var(--fy-accent-2);box-shadow:0 0 10px var(--fy-cyan-glow);animation:fy-breathe 2.6s ease-in-out infinite}
.fy-sa-reason{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:8px;font-size:12px;color:var(--mu-mute)}
.fy-sa-reason .fy-tag{margin-right:0}
.fy-sa-self .fy-mp-kw{margin-top:8px}
.fy-sa-narr{border:0;border-radius:14px;background:linear-gradient(135deg,rgba(139,92,246,.1),var(--mu-well));box-shadow:inset 3px 0 0 #8b5cf6}
.fy-sa-narr::before{content:"“";position:absolute;right:14px;top:-4px;font-size:54px;line-height:1;font-family:Georgia,serif;color:rgba(139,92,246,.28);pointer-events:none}
.fy-sa-narr .fy-sa-layer-tag{color:#8b5cf6}
.fy-sa-narr p{font-size:13.5px;font-style:italic;line-height:1.85}
.fy-sa-history{position:relative;display:flex;gap:8px;margin-top:12px;padding:2px 2px 6px;overflow-x:auto;scrollbar-width:thin}
.fy-sa-frame{flex:none;display:flex;flex-direction:column;gap:2px;padding:6px 11px;border-radius:9px;border:1px solid var(--mu-line);background:var(--mu-well);
  background-image:linear-gradient(90deg,var(--mu-line-strong) 0,var(--mu-line-strong) 1px,transparent 1px);font-size:11.5px}
.fy-sa-frame b{font-variant-numeric:tabular-nums}
.fy-sa-frame span{color:var(--mu-faint)}
.fy-sa-wins{position:relative;display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.fy-sa-win{display:inline-flex;align-items:center;gap:6px;padding:3px 11px 3px 7px;border-radius:999px;font-size:12px;
  border:1px solid color-mix(in srgb,var(--fy-ok) 44%,transparent);background:color-mix(in srgb,var(--fy-ok) 11%,transparent);color:var(--mu-ink)}
.fy-sa-win i{font-style:normal;display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;border-radius:50%;font-size:10px;color:#fff;background:var(--fy-ok);box-shadow:0 0 9px var(--fy-ok-glow)}
.fy-sa-duechip{margin-left:auto}
.fy-sa-duechip[data-alert="1"]{border-color:color-mix(in srgb,var(--fy-warn) 46%,transparent);background:color-mix(in srgb,var(--fy-warn) 12%,transparent)}
.fy-sa-curve{display:block;width:100%;height:auto;overflow:visible}
.fy-sa-danger{fill:var(--fy-danger);opacity:.09}
.fy-sa-grid{stroke:var(--mu-line);stroke-width:1}
.fy-sa-grid.is-threshold{stroke:var(--fy-ok);stroke-dasharray:5 5;opacity:.7}
.fy-sa-grid.is-danger{stroke:var(--fy-danger);stroke-dasharray:5 5;opacity:.6}
.fy-sa-axis{font-size:10.5px;fill:var(--mu-faint);font-variant-numeric:tabular-nums}
.fy-sa-tick{stroke:var(--mu-line-strong)}
.fy-sa-axisline{stroke:var(--mu-line-strong)}
.fy-sa-thresh{font-size:10.5px;font-weight:600;fill:var(--fy-ok)}
.fy-sa-thresh.is-danger{fill:var(--fy-danger)}
.fy-sa-line{fill:none;stroke:var(--fy-accent-2);stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 0 5px var(--fy-cyan-glow))}
.fy-sa-proj{fill:none;stroke:var(--fy-warn);stroke-width:1.6;stroke-dasharray:4 4}
.fy-sa-dot{cursor:pointer;outline:none}
.fy-sa-dot-halo{fill:var(--fy-ok);opacity:.2;transition:opacity .2s,transform .22s var(--fy-ease-spring);transform-box:fill-box;transform-origin:center}
.fy-sa-dot-core{fill:var(--fy-ok);stroke:#fff;stroke-width:1.4}
.fy-sa-dot[data-state="mid"] .fy-sa-dot-halo,.fy-sa-dot[data-state="mid"] .fy-sa-dot-core{fill:var(--fy-warn)}
.fy-sa-dot[data-state="low"] .fy-sa-dot-halo,.fy-sa-dot[data-state="low"] .fy-sa-dot-core{fill:var(--fy-danger)}
.fy-sa-dot:hover .fy-sa-dot-halo,.fy-sa-dot:focus-visible .fy-sa-dot-halo,.fy-sa-dot[data-on="1"] .fy-sa-dot-halo{opacity:.55;transform:scale(1.5)}
.fy-sa-dot-ring{fill:none;stroke:var(--mu-ink);stroke-width:1.6}
.fy-sa-detail{position:relative;margin-top:10px;padding:11px 13px;border-radius:14px;border:1px solid var(--mu-line-strong);background:var(--mu-well);border-left:3px solid var(--fy-ok);animation:fy-enter .22s var(--fy-ease-expo)}
.fy-sa-detail[data-state="mid"]{border-left-color:var(--fy-warn)}
.fy-sa-detail[data-state="low"]{border-left-color:var(--fy-danger)}
.fy-sa-detail p{margin:0 0 8px;font-size:13px;line-height:1.65;overflow-wrap:anywhere}
.fy-sa-detail-meta,.fy-sa-detail-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.fy-sa-detail-meta .fy-tag{margin-right:0}
.fy-sa-detail-actions{margin-top:10px}
.fy-sa-fly{border-radius:999px;font-weight:600}
.fy-sa-filters{display:inline-flex;gap:3px;margin:12px 0 8px;padding:3px;border-radius:999px;border:1px solid var(--mu-line);background:var(--mu-well)}
.fy-sa-rlist{display:flex;flex-direction:column;border-radius:12px;border:1px solid var(--mu-line);overflow:hidden}
.fy-sa-rrow{display:flex;align-items:center;gap:9px;width:100%;padding:8px 11px;border:0;border-bottom:1px dashed var(--mu-line);border-left:3px solid var(--fy-ok);background:transparent;font:inherit;color:inherit;text-align:left;cursor:pointer;
  transition:background .16s}
.fy-sa-rrow:last-child{border-bottom:0}
.fy-sa-rrow[data-state="mid"]{border-left-color:var(--fy-warn)}
.fy-sa-rrow[data-state="low"]{border-left-color:var(--fy-danger)}
.fy-sa-rrow:hover,.fy-sa-rrow.on{background:var(--mu-well)}
.fy-sa-rrow:focus-visible{outline:2px solid var(--fy-accent);outline-offset:-2px}
.fy-sa-rtext{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fy-sa-rrow .fy-tag{margin-right:0}
.fy-sa-rbar{flex:none;width:54px;height:5px;border-radius:999px;overflow:hidden;background:var(--mu-well);border:1px solid var(--mu-line)}
.fy-sa-rbar i{display:block;height:100%;border-radius:999px;background:var(--fy-ok)}
.fy-sa-rrow[data-state="mid"] .fy-sa-rbar i{background:var(--fy-warn)}
.fy-sa-rrow[data-state="low"] .fy-sa-rbar i{background:var(--fy-danger)}
.fy-sa-rpct{flex:none;width:38px;text-align:right;font-size:12px;font-variant-numeric:tabular-nums}

/* ── 闹钟与巡更板 ── */
.fy-sa-ring{position:relative;width:132px;height:132px;margin:2px auto 14px}
.fy-sa-ring svg{display:block;width:100%;height:100%}
.fy-sa-ring-bg{fill:none;stroke:var(--mu-line-strong);stroke-width:5}
.fy-sa-ring-fg{fill:none;stroke:var(--fy-accent-2);stroke-width:5;stroke-linecap:round;filter:drop-shadow(0 0 6px var(--fy-cyan-glow));transition:stroke-dasharray .9s linear}
.fy-sa-ring.is-due .fy-sa-ring-fg{stroke:var(--fy-warn);filter:drop-shadow(0 0 7px var(--fy-warn-glow))}
.fy-sa-ring.is-due{animation:fy-breathe 2s ease-in-out infinite}
.fy-sa-ring-mid{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:0 18px;text-align:center}
.fy-sa-ring-mid b{font-size:19px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:.01em}
.fy-sa-ring-mid span{max-width:100%;font-size:11px;color:var(--mu-mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fy-sa-ring.is-idle .fy-sa-ring-mid b{color:var(--mu-faint)}
.fy-sa-quick{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) auto;gap:7px;margin-bottom:12px}
.fy-sa-quick .fy-input{width:100%;min-width:0}
.fy-sa-q-go{border-radius:var(--fy-radius-sm)}
.fy-sa-q-err{margin-bottom:10px}
.fy-sa-group{display:flex;flex-direction:column;margin-top:10px;border-radius:14px;border:1px solid var(--mu-line);overflow:hidden;background:var(--mu-well)}
.fy-sa-group-title{display:flex;align-items:center;gap:8px;padding:8px 12px;font-size:12px;font-weight:700;letter-spacing:.04em;color:var(--mu-mute);border-bottom:1px solid var(--mu-line)}
.fy-sa-group-title i{width:7px;height:7px;border-radius:50%;background:var(--fy-accent-2);box-shadow:0 0 8px var(--fy-cyan-glow)}
.fy-sa-group-title b{margin-left:auto;font-variant-numeric:tabular-nums;color:var(--mu-ink)}
.fy-sa-group[data-tone="fired"] .fy-sa-group-title i{background:var(--fy-warn);box-shadow:0 0 8px var(--fy-warn-glow)}
.fy-sa-group[data-tone="missed"] .fy-sa-group-title i{background:var(--fy-danger);box-shadow:0 0 8px var(--fy-danger-glow)}
.fy-sa-group[data-tone="done"] .fy-sa-group-title i{background:var(--fy-ok);box-shadow:0 0 8px var(--fy-ok-glow)}
.fy-sa-fold{width:100%;border:0;background:transparent;font:inherit;font-size:12px;font-weight:700;cursor:pointer;color:var(--mu-mute);text-align:left}
.fy-sa-fold:focus-visible{outline:2px solid var(--fy-accent);outline-offset:-2px}
.fy-sa-chev{font-size:10px;color:var(--mu-faint)}
.fy-sa-alarm{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;padding:9px 12px;border-bottom:1px dashed var(--mu-line);border-left:3px solid var(--fy-accent-2)}
.fy-sa-alarm:last-child{border-bottom:0}
.fy-sa-alarm[data-state="fired"]{border-left-color:var(--fy-warn);background:color-mix(in srgb,var(--fy-warn) 7%,transparent)}
.fy-sa-alarm[data-state="missed"]{border-left-color:var(--fy-danger);background:color-mix(in srgb,var(--fy-danger) 7%,transparent)}
.fy-sa-alarm[data-state="acked"],.fy-sa-alarm[data-state="done"]{border-left-color:var(--fy-ok);opacity:.75}
.fy-sa-alarm-text{flex:1 1 140px;min-width:0;font-size:13px;overflow-wrap:anywhere}
.fy-sa-alarm-when{font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--mu-faint);white-space:nowrap}
.fy-sa-alarm .fy-tag{margin-right:0}
.fy-sa-ack{border-radius:999px;font-weight:600;border-color:color-mix(in srgb,var(--fy-ok) 50%,transparent);background:color-mix(in srgb,var(--fy-ok) 14%,transparent);transition:transform .3s var(--fy-ease-spring),background .2s}
.fy-sa-ack:hover:not(:disabled){transform:translateY(-1px) scale(1.04)}
.fy-sa-ack.done{color:var(--fy-ok);animation:fy-flash .9s var(--fy-ease-expo)}

@media (max-width:640px){${CSS_MEMORY_NARROW}}
@container fy-mem (max-width:640px){${CSS_MEMORY_NARROW}}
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
		// 对话记录与耗时指标（/esp32/log）属运行时观察，已迁到「大肥鱼 · 世界」的 ESP32 语音舱；设置页只管配置与诊断。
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
				// 桌面端（>=820px）ASR / TTS 并排两列，窄屏自然落回单列
				data ? h("div", { className: "fy-prov-cols" },
					renderKind("asr"),
					renderKind("tts")) : null);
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
					setSt(await apiRetry("/esp32/status"));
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
				channel: "esp32",
				enabled: props.enabled,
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
		// 点状态点优先走 props.onJump(anchorId)：由面板负责先把分类坞切回「全部」再滚动 + 脉冲高亮
		// （否则按分类过滤时目标卡是 display:none，点了没反应）；没传 onJump 才退回直接 scrollIntoView。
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
				const anchor = CHANNEL_ANCHORS[id];
				if (!anchor) return;
				if (typeof props.onJump === "function") { props.onJump(anchor); return; }
				if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
				const el = document.getElementById(anchor);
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

		// 测试注册表（见 00-shell.js）。
		__test.StatusBar = StatusBar;
		__test.CHANNEL_ANCHORS = CHANNEL_ANCHORS;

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

		// ===== MemoryPage (记忆宇宙) =====
		// 会话侧栏主画布整页：全视口星海 + 时光胶片 + 自我与提醒，三镜头光学切换，顶部悬浮观测 HUD。
		// 数据按镜头懒加载（见 80-memory/00-memory-data.js），演示星海纯内存、零写盘。

		const MEM_LENSES = [
			{ id: "galaxy", label: "星海视图", key: "1" },
			{ id: "chronicle", label: "时光胶片", key: "2" },
			{ id: "self", label: "自我与提醒", key: "3" },
		];
		const MEM_MODE_LABEL = { live: "实时", shadow: "影子模式", off: "关闭" };
		const MEM_SHADOW_TIP = "影子模式：记忆照常写入，但还不参与对话；切到实时后才用于回忆。";

		function memToastResult(notice, res, okText) {
			if (!res) return res;
			if (res.demo) notice(res.notice || MEM_DEMO_NOTICE, "demo");
			else if (res.ok && okText) notice(okText, "ok");
			else if (!res.ok && res.error) notice(res.error, "err");
			return res;
		}

		function MemoryPage() {
			const U = useMemUniverse();
			const [lens, setLens] = useState("galaxy");
			const [visited, setVisited] = useState({ galaxy: true });
			const [field, setField] = useState("constellation");
			const [query, setQuery] = useState("");
			const [inspectId, setInspectId] = useState("");
			const [flyTo, setFlyTo] = useState(null);
			const [focusDay, setFocusDay] = useState(null);
			const [toast, setToast] = useState(null);
			const searchRef = useRef(null);
			const toastTimer = useRef(0);
			const liveRef = useRef({});

			const nodeIndex = {};
			for (const n of U.nodes) nodeIndex[n.id] = n;
			const hasNode = (id) => !!nodeIndex[String(id)];

			useEffect(() => () => { clearTimeout(toastTimer.current); }, []);
			useEffect(() => { U.ensure(["galaxy", "overview"]); }, [U.demo]);

			const notice = useCallback((msg, tone) => {
				setToast({ msg: String(msg || ""), tone: tone || "info" });
				clearTimeout(toastTimer.current);
				toastTimer.current = setTimeout(() => setToast(null), 3200);
				if (toastTimer.current && typeof toastTimer.current.unref === "function") toastTimer.current.unref();
			}, []);

			const goLens = (id) => {
				setLens(id);
				setVisited((prev) => (prev[id] ? prev : Object.assign({}, prev, { [id]: true })));
			};

			// 检视：星海内的星体直接展开详情；情景 id 同时拉溯源链；fly=true 时镜头飞向该星
			const inspect = (id, fly) => {
				const key = String(id || "");
				if (!key) return;
				const node = nodeIndex[key];
				setInspectId(key);
				if (!node || node.kind === "episode") U.openTrace(key);
				if (fly && node) setFlyTo({ id: key, nonce: Date.now() });
			};
			const closeInspector = () => {
				setInspectId("");
				U.closeTrace();
			};
			const locate = (id) => {
				goLens("galaxy");
				inspect(id, true);
			};
			const selectNode = (id) => {
				if (!id) closeInspector();
				else inspect(id, false);
			};
			const jump = (kind, id) => {
				closeInspector();
				if (kind === "story") {
					goLens("chronicle");
					setFocusDay({ day: String(id), nonce: Date.now() });
				} else if (kind === "alarms") {
					goLens("self");
				}
			};
			const toggleDemo = () => {
				const next = !U.demo;
				U.setDemo(next);
				setInspectId("");
				setFlyTo(null);
				if (next) notice(MEM_DEMO_NOTICE, "demo");
			};
			const wake = async (id) => memToastResult(notice, await U.act("review", { id: id, grade: 4 }), "记忆已唤醒巩固");

			// 键盘：1/2/3 切镜头，/ 聚焦搜索，Esc 关检视 / 清搜索（输入框内一律忽略）
			liveRef.current = { inspectId: inspectId, query: query, close: closeInspector, goLens: goLens, clear: () => setQuery("") };
			useEffect(() => {
				if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
				const onKey = (e) => {
					if (!e || e.ctrlKey || e.metaKey || e.altKey || memIsEditable(e.target)) return;
					const live = liveRef.current;
					if (e.key === "Escape") {
						if (live.inspectId) live.close();
						else if (live.query) live.clear();
					} else if (e.key === "/") {
						if (typeof e.preventDefault === "function") e.preventDefault();
						if (searchRef.current && typeof searchRef.current.focus === "function") searchRef.current.focus();
					} else if (e.key === "1" || e.key === "2" || e.key === "3") {
						live.goLens(MEM_LENSES[Number(e.key) - 1].id);
					}
				};
				window.addEventListener("keydown", onKey);
				return () => {
					if (typeof window.removeEventListener === "function") window.removeEventListener("keydown", onKey);
				};
			}, []);

			// 概览指标：优先 overview.counts，缺失时回退到星海统计
			const ovEntry = U.get("overview");
			const ov = ovEntry && ovEntry.status === "ok" && ovEntry.data ? ovEntry.data : null;
			const counts = (ov && ov.counts) || {};
			const stats = U.stats || {};
			const mode = (ov && ov.mode) || stats.mode || "";
			const vital = (label, value, metric, alert) => h("span", {
				className: "fy-chip fy-mu-vital", "data-metric": metric, "data-alert": alert ? "1" : undefined,
			}, label + " ", h("b", null, value == null ? "—" : value));
			const total = counts.total != null ? counts.total : stats.episodes != null ? stats.episodes : null;
			const due = counts.due != null ? counts.due : stats.due != null ? stats.due : null;
			const alarmCount = counts.alarms != null ? counts.alarms : stats.alarms != null ? stats.alarms : null;
			// 演示星海里的数据是假的：徽标改报「演示」，别再显示后端的真实模式
			const badge = U.demo
				? h("span", { className: "fy-mu-mode", "data-mode": "demo" }, "演示")
				: h("span", { className: "fy-mu-mode", "data-mode": mode || "none" }, MEM_MODE_LABEL[mode] || "—");

			// 星海画布区
			const gal = U.galaxy;
			let galaxyBody;
			if (!gal || gal.status === "loading") {
				galaxyBody = h("div", { className: "fy-mu-loading", role: "status" }, h("i"), h("i"), h("i"));
			} else if (gal.status === "error") {
				galaxyBody = h("div", { className: "fy-mu-center" },
					h("div", { className: "fy-notice err" }, "读取失败：" + gal.error + " ",
						h("button", { type: "button", className: "fy-btn", onClick: () => U.reload("galaxy") }, "重试")));
			} else {
				galaxyBody = h(GalaxyCanvas, {
					nodes: U.nodes, edges: U.edges, graphKey: U.graphKey, field: field, onField: setField,
					selectedId: hasNode(inspectId) ? inspectId : "", onSelect: selectNode, query: query, flyTo: flyTo, active: lens === "galaxy",
				});
				if (!U.nodes.length) {
					galaxyBody = h("div", { className: "fy-gc-wrap" }, galaxyBody,
						h("div", { className: "fy-mu-center fy-mu-void" }, h("b", null, "还没有记忆星体"),
							h("button", { type: "button", className: "fy-btn primary", onClick: toggleDemo }, "✦ 演示星海")));
				}
			}

			const idx = Math.max(0, MEM_LENSES.findIndex((l) => l.id === lens));
			const inspectNode = inspectId ? nodeIndex[inspectId] : null;
			const traceOpen = inspectId && !inspectNode;
			const onOpenId = (id) => inspect(id, lens === "galaxy" && hasNode(id));

			return h("div", {
				className: "fy-mem-universe fy-mem-page", "data-lens": lens, "data-demo": U.demo ? "1" : undefined, "data-inspect": inspectId ? "1" : undefined,
			},
				h("div", { className: "fy-mu-backdrop", "aria-hidden": "true" }, h("i"), h("i"), h("i")),
				h("div", { className: "fy-mu-stage" },
					h("div", { className: "fy-mu-view fy-mu-galaxy", "data-on": lens === "galaxy" ? "1" : "0" }, galaxyBody),
					visited.chronicle ? h("div", { className: "fy-mu-view fy-mu-pane", "data-on": lens === "chronicle" ? "1" : "0" },
						h(ChronicleCinema, { U: U, query: query, focusDay: focusDay, onOpenTrace: onOpenId, onLocate: locate })) : null,
					visited.self ? h("div", { className: "fy-mu-view fy-mu-pane", "data-on": lens === "self" ? "1" : "0" },
						h(SelfAlarmsBoard, { U: U, onNotice: notice, onOpenTrace: onOpenId, onFly: locate })) : null),
				h("header", { className: "fy-mu-hud" },
					h("div", { className: "fy-mu-hud-left" },
						mode === "shadow" ? h(Tip, { text: MEM_SHADOW_TIP, label: "影子模式说明" }, badge) : badge,
						vital("记忆", total, "total", false),
						vital("待复习", due, "due", !!due),
						vital("闹钟", alarmCount, "alarms", false)),
					h("div", { className: "fy-mp-tabs fy-mu-lens", role: "tablist", "aria-label": "记忆镜头", style: { "--lens-i": idx } },
						h("span", { className: "fy-mu-lens-ind", "aria-hidden": "true" }),
						MEM_LENSES.map((l) => h("button", {
							key: l.id, type: "button", role: "tab", "aria-selected": lens === l.id ? "true" : "false",
							className: "fy-mp-tab" + (lens === l.id ? " on" : ""), onClick: () => goLens(l.id),
						}, l.label))),
					h("div", { className: "fy-mu-hud-right" },
						h("label", { className: "fy-mu-search" },
							h("input", {
								ref: searchRef, className: "fy-input", type: "search", value: query, placeholder: "搜索记忆", "aria-label": "搜索记忆",
								onChange: (e) => setQuery(e.target.value),
								onKeyDown: (e) => {
									if (e && e.key === "Escape") {
										setQuery("");
										if (e.target && typeof e.target.blur === "function") e.target.blur();
									}
								},
							}),
							h("kbd", { "aria-hidden": "true" }, "/")),
						h("button", {
							type: "button", className: "fy-btn fy-mu-demo" + (U.demo ? " on" : ""), "aria-pressed": U.demo ? "true" : "false",
							"data-suggest": U.suggestDemo ? "1" : undefined, onClick: toggleDemo,
						}, "✦ 演示星海"),
						h("button", { type: "button", className: "fy-btn fy-icon-btn fy-mu-refresh", "aria-label": "刷新记忆", onClick: () => U.refresh() }, "↻"),
						h("button", { type: "button", className: "fy-btn fy-mu-world", onClick: () => navigateToPanel("feiyu-world") },
							"大肥鱼世界 ", h(ArrowUpRightIcon, { size: 12 })))),
				U.suggestDemo && lens === "galaxy" ? h("div", { className: "fy-mu-suggest", role: "status" },
					h("span", null, "星海还很安静"),
					h("button", { type: "button", className: "fy-btn primary", onClick: toggleDemo }, "✦ 演示星海")) : null,
				U.demo ? h("div", { className: "fy-mu-demo-badge", role: "status" }, h("i"), "演示星海 · 仅预览") : null,
				inspectNode
					? h(GalaxyInspector, {
						node: inspectNode, nodes: U.nodes, edges: U.edges, trace: U.trace, onClose: closeInspector, onFly: locate, onOpen: onOpenId,
						onJump: jump, onWake: wake, hasNode: hasNode, onRetry: (id) => U.openTrace(id),
					})
					: traceOpen
						? h(MemDrawer, {
							trace: U.trace, onClose: closeInspector, onRetry: (id) => U.openTrace(id), onOpen: onOpenId, onJump: jump, onFly: locate, hasNode: hasNode,
						})
						: null,
				toast ? h("div", { className: "fy-mu-toast", role: "status", "data-tone": toast.tone }, toast.msg) : null);
		}

		// 测试注册表（见 00-shell.js）。
		__test.MemoryPage = MemoryPage;
		__test.MEM_LENSES = MEM_LENSES;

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

			return h(ChannelCard, { id: "fy-qq", title: "QQ", channel: "qq", enabled: props.enabled, wbGroup: "channels", bento: "half", state: props.state || "off", toggle: props.toggle, action: props.action },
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

			return h(ChannelCard, { id: "fy-wechat", title: "微信", channel: "wechat", enabled: props.enabled, wbGroup: "channels", bento: "half", state: props.state || "off", toggle: props.toggle, action: props.action },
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
		// 观看日报 / 复盘日记属运行时阅读，已迁到「大肥鱼 · 世界」；作息卡只管配置，并用 CircadianTimeline 把窗口画出来。

		// ── 生物钟时间轴：纯函数（时间一律用「当天第几分钟」0–1440，24:00 = 1440）──────────────────
		// 窗口语义与后端 tools/lib/night-plan.mjs 一致：end <= start 视为跨零点（end + 24h），
		// 所以 22:00→02:30 在 24h 轨道上是两段，08:00→08:00 是整天。
		const CIRC_DAY = 1440;
		const CIRC_KEY_STEP = 30;   // 键盘 ← → 步长（分钟）
		const CIRC_SNAP = 15;       // 指针拖拽吸附粒度（分钟）
		const CIRC_TICKS = [0, 6, 12, 18, 24];
		const CIRC_PRESETS = [
			{ id: "evening", label: "晚间 20–24", start: "20:00", end: "24:00" },
			{ id: "owl", label: "夜猫 22–02", start: "22:00", end: "02:00" },
			{ id: "allday", label: "全天 08–24", start: "08:00", end: "24:00" },
		];

		// "20:00" → 1200，"24:00" → 1440；格式不对（含 24:30、25:00、分钟不是两位）返回 NaN。接受全角冒号与首尾空白。
		function parseClockMin(str) {
			const m = /^\s*(\d{1,2})\s*[:：]\s*(\d{2})\s*$/.exec(String(str == null ? "" : str));
			if (!m) return NaN;
			const hh = Number(m[1]);
			const mm = Number(m[2]);
			if (hh > 24 || mm > 59 || (hh === 24 && mm !== 0)) return NaN;
			return hh * 60 + mm;
		}

		// 1200 → "20:00"，1440 → "24:00"；越界夹到 [0, 1440]，非数字当 0。
		function formatClockMin(min) {
			const n = Number.isFinite(Number(min)) ? Math.max(0, Math.min(CIRC_DAY, Math.round(Number(min)))) : 0;
			const hh = Math.floor(n / 60);
			const mm = n % 60;
			return (hh < 10 ? "0" : "") + hh + ":" + (mm < 10 ? "0" : "") + mm;
		}

		// 窗口时长（分钟）：end <= start 视为跨零点。任一端不是有限数 = 0。
		function circadianSpanMin(startMin, endMin) {
			const s = Number(startMin);
			const e = Number(endMin);
			if (!Number.isFinite(s) || !Number.isFinite(e)) return 0;
			const a = Math.max(0, Math.min(CIRC_DAY, s));
			const b = Math.max(0, Math.min(CIRC_DAY, e));
			return b <= a ? b + CIRC_DAY - a : b - a;
		}

		// 窗口落在 24h 轨道上的区段：[{from, to}]。普通窗口 1 段；跨零点 2 段（先 start→24:00，再 00:00→end）。
		function circadianSegments(startMin, endMin) {
			const len = circadianSpanMin(startMin, endMin);
			if (!len) return [];
			const from = Math.max(0, Math.min(CIRC_DAY, Number(startMin))) % CIRC_DAY;   // 24:00 ≡ 00:00
			const to = from + len;
			if (to <= CIRC_DAY) return [{ from: from, to: to }];
			return [{ from: from, to: CIRC_DAY }, { from: 0, to: to - CIRC_DAY }];
		}

		// 醒来次数：夹到 1–12（后端 night-plan 上限 12）；非数字当 1。
		function clampWakes(v) {
			return Math.max(1, Math.min(12, Math.floor(Number(v)) || 1));
		}

		// 醒来钻石刻度：把窗口等分成 n 格，每格正中放一个；返回它们在 24h 轨道上的分钟位置（已对 24h 取模，跨零点也落在正确一侧）。
		function circadianWakeNotches(startMin, endMin, wakes) {
			const len = circadianSpanMin(startMin, endMin);
			if (!len) return [];
			const n = clampWakes(wakes);
			const from = Math.max(0, Math.min(CIRC_DAY, Number(startMin))) % CIRC_DAY;
			const out = [];
			for (let i = 0; i < n; i++) out.push(Math.round(from + (len * (i + 0.5)) / n) % CIRC_DAY);
			return out;
		}

		// 4h / 4h30m / 45m：摘要胶囊里的时长。
		function circadianDurationLabel(min) {
			const n = Math.max(0, Math.round(Number(min) || 0));
			const hh = Math.floor(n / 60);
			const mm = n % 60;
			return hh && mm ? hh + "h" + mm + "m" : hh ? hh + "h" : mm + "m";
		}

		// 指针位置 → 吸附后的分钟（夹到 [0, 1440]）。
		function snapClockMin(raw, step) {
			const st = step > 0 ? step : CIRC_SNAP;
			const n = Number(raw);
			if (!Number.isFinite(n)) return NaN;
			return Math.max(0, Math.min(CIRC_DAY, Math.round(n / st) * st));
		}

		// ===== CircadianTimeline =====
		// 24h 天文轨道：夜 → 晨 → 昼 → 昏 → 夜 的环境渐变底，发光的活跃窗口条，醒来钻石刻度，
		// 以及可拖拽 / 可键盘调节的起止把手。拖拽过程实时写 draft，松手（或键盘抬起 / 失焦）才经 commitNight 落盘。
		// 零新增 Hook 类型：只用 useRef（轨道 DOM + 进行中的编辑），所有 DOM 度量都在事件里做并做了存在性守卫。
		function CircadianTimeline(props) {
			const { draft, setDraft, commitNight } = props;
			const railRef = useRef(null);
			const edit = useRef({ active: "", pending: null });

			const startMin = parseClockMin(draft.nightStart);
			const endMin = parseClockMin(draft.nightEnd);
			const valid = Number.isFinite(startMin) && Number.isFinite(endMin);
			const wakes = clampWakes(draft.nightWakes);
			const len = valid ? circadianSpanMin(startMin, endMin) : 0;
			const segs = valid ? circadianSegments(startMin, endMin) : [];
			const pips = valid ? circadianWakeNotches(startMin, endMin, wakes) : [];
			const pct = (min) => (Math.max(0, Math.min(CIRC_DAY, min)) / CIRC_DAY * 100).toFixed(3) + "%";

			// 进行中的编辑存在 ref 里（pending = 最新的 {start,end} 分钟），松手时从它取值提交，不依赖可能滞后一帧的 draft 闭包。
			const moveTo = (which, raw) => {
				const ed = edit.current;
				const base = ed.pending || { start: startMin, end: endMin };
				const next = { start: base.start, end: base.end };
				next[which] = Math.max(0, Math.min(CIRC_DAY, Math.round(raw)));
				ed.pending = next;
				setDraft(Object.assign({}, draft, { nightStart: formatClockMin(next.start), nightEnd: formatClockMin(next.end) }));
			};
			const commitEdit = () => {
				const ed = edit.current;
				const p = ed.pending;
				ed.active = "";
				ed.pending = null;
				if (p && typeof commitNight === "function") commitNight({ start: formatClockMin(p.start), end: formatClockMin(p.end), wakes: wakes });
			};
			const minFromPointer = (e) => {
				const el = railRef.current;
				if (!el || typeof el.getBoundingClientRect !== "function" || !e || typeof e.clientX !== "number") return NaN;
				const r = el.getBoundingClientRect();
				if (!(r.width > 0)) return NaN;
				return snapClockMin(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * CIRC_DAY, CIRC_SNAP);
			};
			const releaseCapture = (e) => {
				try {
					if (e && e.currentTarget && typeof e.currentTarget.releasePointerCapture === "function" && e.pointerId != null) {
						e.currentTarget.releasePointerCapture(e.pointerId);
					}
				} catch { /* 指针已释放 */ }
			};

			const handle = (which, min, label) => h("div", {
				key: which,
				className: "fy-circ-handle " + which,
				role: "slider",
				tabIndex: 0,
				"aria-label": label,
				"aria-valuemin": 0,
				"aria-valuemax": CIRC_DAY,
				"aria-valuenow": min,
				"aria-valuetext": formatClockMin(min),
				"data-handle": which,
				style: { left: pct(min) },
				onKeyDown: (e) => {
					if (!e) return;
					const base = edit.current.pending || { start: startMin, end: endMin };
					const cur = base[which];
					let next = NaN;
					if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = cur - CIRC_KEY_STEP;
					else if (e.key === "ArrowRight" || e.key === "ArrowUp") next = cur + CIRC_KEY_STEP;
					else if (e.key === "Home") next = 0;
					else if (e.key === "End") next = CIRC_DAY;
					if (!Number.isFinite(next)) return;
					if (typeof e.preventDefault === "function") e.preventDefault();
					moveTo(which, next);
				},
				onKeyUp: commitEdit,
				onBlur: commitEdit,
				onPointerDown: (e) => {
					if (e && typeof e.button === "number" && e.button > 0) return;   // 只响应主键 / 触摸 / 笔
					edit.current.active = which;
					edit.current.pending = null;
					try {
						if (e && e.currentTarget && typeof e.currentTarget.setPointerCapture === "function" && e.pointerId != null) {
							e.currentTarget.setPointerCapture(e.pointerId);
						}
					} catch { /* 不支持指针捕获就退化为只在把手上拖 */ }
				},
				onPointerMove: (e) => {
					if (edit.current.active !== which) return;
					const m = minFromPointer(e);
					if (Number.isFinite(m)) moveTo(which, m);
				},
				onPointerUp: (e) => { releaseCapture(e); commitEdit(); },
				onPointerCancel: (e) => { releaseCapture(e); commitEdit(); },
			}, h("span", { className: "fy-circ-handle-time", "aria-hidden": "true" }, formatClockMin(min)));

			const applyPreset = (p) => {
				setDraft(Object.assign({}, draft, { nightStart: p.start, nightEnd: p.end }));
				if (typeof commitNight === "function") commitNight({ start: p.start, end: p.end, wakes: wakes });
			};

			return h("div", { className: "fy-circ", "data-valid": valid ? "true" : "false" },
				h("div", { className: "fy-circ-head" },
					h("span", { className: "fy-circ-win" }, valid ? formatClockMin(startMin) + " → " + formatClockMin(endMin) : "时间格式应为 HH:MM"),
					valid ? h("span", { className: "fy-circ-badge" }, circadianDurationLabel(len) + " · 醒 " + wakes + " 次") : null),
				h("div", { className: "fy-circ-rail", ref: railRef, role: "group", "aria-label": "24 小时作息轨道" },
					h("div", { className: "fy-circ-sky", "aria-hidden": "true" }),
					segs.map((sg, i) => h("div", {
						key: "seg" + i, className: "fy-circ-span", "aria-hidden": "true",
						style: { left: pct(sg.from), width: pct(sg.to - sg.from) },
					})),
					pips.map((m, i) => h("span", { key: "pip" + i, className: "fy-circ-pip", "aria-hidden": "true", style: { left: pct(m) } })),
					valid ? handle("start", startMin, "醒来窗口开始") : null,
					valid ? handle("end", endMin, "醒来窗口结束") : null,
					h("div", { className: "fy-circ-ticks", "aria-hidden": "true" },
						CIRC_TICKS.map((t) => h("span", { key: t, className: "fy-circ-tick", style: { left: pct(t * 60) } }, (t < 10 ? "0" : "") + t)))),
				h("div", { className: "fy-circ-presets", role: "group", "aria-label": "作息预设" },
					CIRC_PRESETS.map((p) => {
						const on = valid && formatClockMin(startMin) === p.start && formatClockMin(endMin) === p.end;
						return h("button", {
							key: p.id, type: "button", className: "fy-btn fy-circ-preset" + (on ? " on" : ""),
							"aria-pressed": on ? "true" : "false", "data-preset": p.id,
							onClick: () => applyPreset(p),
						}, p.label);
					})));
		}

		function FreedomZone(props) {
			const { draft, setDraft, save, setSvc, flash, commitNight } = props;
			const { commitProps } = useSave({ save: save });

			if (props.part === "schedule") {
				// 作息（B站和抖音共用的生物钟窗口）。输入框失焦走 commitNight()；时间轴 / 预设 / 步进器带覆盖值走 commitNight({start,end,wakes})。
				const wakesNow = clampWakes(draft.nightWakes);
				const commitBlur = () => { if (typeof commitNight === "function") commitNight(); };
				const stepWakes = (delta) => {
					const next = clampWakes(wakesNow + delta);
					setDraft(Object.assign({}, draft, { nightWakes: next }));
					if (typeof commitNight === "function") commitNight({ wakes: next });
				};
				return h(Card, { id: "fy-card-schedule", title: "作息", wbGroup: "freedom", bento: "full" },
					h(CircadianTimeline, { draft: draft, setDraft: setDraft, commitNight: commitNight }),
					h(Field, { label: "醒来窗口", htmlFor: "fy-night-start" },
						h("input", {
							id: "fy-night-start", className: "fy-input fy-w-sm", value: draft.nightStart, placeholder: "20:00",
							onChange: (e) => setDraft(Object.assign({}, draft, { nightStart: e.target.value })),
							onBlur: commitBlur,
						}),
						h("span", { className: "fy-suffix" }, "→"),
						h("input", {
							id: "fy-night-end", className: "fy-input fy-w-sm", value: draft.nightEnd, placeholder: "24:00",
							"aria-label": "醒来窗口结束",
							onChange: (e) => setDraft(Object.assign({}, draft, { nightEnd: e.target.value })),
							onBlur: commitBlur,
						})),
					h(Field, { label: "醒来次数", suffix: "次", htmlFor: "fy-night-wakes" },
						h("div", { className: "fy-stepper" },
							h("button", {
								type: "button", className: "fy-btn fy-icon-btn fy-step-btn", "aria-label": "减少醒来次数",
								disabled: wakesNow <= 1, onClick: () => stepWakes(-1),
							}, "−"),
							h("input", {
								id: "fy-night-wakes", className: "fy-input fy-w-sm", type: "number", min: 1, max: 12, value: draft.nightWakes,
								onChange: (e) => setDraft(Object.assign({}, draft, { nightWakes: e.target.value })),
								onBlur: commitBlur,
							}),
							h("button", {
								type: "button", className: "fy-btn fy-icon-btn fy-step-btn", "aria-label": "增加醒来次数",
								disabled: wakesNow >= 12, onClick: () => stepWakes(1),
							}, "+"))));
			}

			return h("section", Object.assign({
				className: "fy-card",
				id: "fy-card-freedom",
				"data-wb-group": "freedom",
				"data-bento": "half",
			}, spotlightProps()),
				h(DangerZone, { title: "完全自由", active: !!draft.freedomOn },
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
		__test.CircadianTimeline = CircadianTimeline;
		__test.parseClockMin = parseClockMin;
		__test.formatClockMin = formatClockMin;
		__test.circadianSegments = circadianSegments;
		__test.circadianWakeNotches = circadianWakeNotches;
		__test.circadianSpanMin = circadianSpanMin;
		__test.circadianDurationLabel = circadianDurationLabel;
		__test.snapClockMin = snapClockMin;
		__test.clampWakes = clampWakes;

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
			const { draft, setDraft, save, restartService, toggleFreeRoam } = props;
			const set = (o) => setDraft(Object.assign({}, draft, o));

			// 抖音（「开始看」等运行时动作在「大肥鱼 · 世界」，这里只留配置）
			return h(ChannelCard, { id: "fy-ch-douyin", title: "抖音", channel: "douyin", enabled: props.enabled, wbGroup: "channels", bento: "half", state: props.state || "off", toggle: props.toggle, action: props.action },
				props.top || null,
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
				h(DangerZone, { title: "风控风险", active: !!draft.douyinAt },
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
			const { draft, setDraft, save, toggleFreeRoam } = props;
			const set = (o) => setDraft(Object.assign({}, draft, o));

			// B站（静默刷一轮等运行时动作在「大肥鱼 · 世界」，这里只留配置）
			return h(ChannelCard, { id: "fy-ch-bili", title: "B站", channel: "bilibili", enabled: props.enabled, wbGroup: "channels", bento: "half", state: props.state || "off", toggle: props.toggle, action: props.action },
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
				h(Group, { sub: true, title: "自由刷", defaultOpen: true },
					h(FreeBrowse, { platform: "bili", draft: draft, setDraft: setDraft, save: save, toggleFreeRoam: toggleFreeRoam })),
				h(DangerZone, { title: "活人感 · 写通道", active: BILI_DYK.some((d) => !!draft[d.on]) },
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

		// props.close：DSH 设置弹窗的关闭回调（跳去会话页侧栏的「大肥鱼 · 世界 / 记忆」前要先收起设置弹窗）。
		function FeiyuSection(props) {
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

			// 运行时动作（静默刷 / 自主观看 / 日报 / 复盘 / 唱歌）已迁到「大肥鱼 · 世界」，设置页只保留配置。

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

			// 作息落盘。无参 = 读草稿（输入框失焦）；带 {start,end,wakes}（可只给其中几项）= 用覆盖值 ——
			// 时间轴拖拽松手 / 预设 / 步进器刚 setDraft，闭包里的 draft 还是上一帧，必须以覆盖值为准。
			// 时间格式不合法就不落盘（后端 night-plan 解析不了会直接抛错），并如实提示。
			const commitNight = useCallback(async (over) => {
				const o = over && typeof over === "object" && ("start" in over || "end" in over || "wakes" in over) ? over : {};
				const rawStart = (o.start != null ? String(o.start) : String(draft.nightStart || "")).trim() || "20:00";
				const rawEnd = (o.end != null ? String(o.end) : String(draft.nightEnd || "")).trim() || "24:00";
				const rawWakes = o.wakes != null ? o.wakes : draft.nightWakes;
				const sMin = parseClockMin(rawStart);
				const eMin = parseClockMin(rawEnd);
				if (!Number.isFinite(sMin) || !Number.isFinite(eMin)) {
					flash("作息时间格式应为 HH:MM，例如 20:00（24:00 表示午夜）", true);
					return false;
				}
				const start = formatClockMin(sMin);
				const end = formatClockMin(eMin);
				const wakes = clampWakes(rawWakes);   // 后端 night-plan 上限是 12，以前夹到 5
				// 只改第一个窗口：以前整组替换成单元素，多窗口配置一编辑就丢
				const wins = ((cfg && cfg.night && Array.isArray(cfg.night.windows)) ? cfg.night.windows : []).slice();
				const first = Object.assign({}, wins[0] || {}, { start: start, end: end, wakes: wakes });
				wins[0] = first;
				const ok = await save({ night: { windows: wins } },
					"作息已保存：" + start + " → " + end + "，醒 " + wakes + " 次");
				// 落盘后把输入框里的写法归一成落盘值（"8:30" → "08:30"、超界次数 → 12）；用户已经改去别的内容就不动它
				if (ok) {
					setDraft((prev) => {
						const next = Object.assign({}, prev);
						if (String(prev.nightStart || "").trim() === rawStart) next.nightStart = start;
						if (String(prev.nightEnd || "").trim() === rawEnd) next.nightEnd = end;
						if (String(prev.nightWakes).trim() === String(rawWakes).trim()) next.nightWakes = wakes;
						return next;
					});
				}
				return ok;
			}, [cfg, draft, save, flash]);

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

			// 返回是否落盘成功：角色设定卡据此决定要不要把「未保存」基线前移。
			const savePersona = useCallback(async () => {
				setBusy("persona");
				try {
					await api("/persona", { method: "POST", body: JSON.stringify({ text: persona }) });
					flash("角色设定已保存，她下次醒来就照这个活");
					return true;
				} catch (e) {
					flash("保存失败：" + ((e && e.message) || e), true);
					return false;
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

			// 跳去会话页侧栏的另一页（世界 / 记忆）：成功后收起设置弹窗；宿主 layout 不可用时只给一句温和提示，不报错。
			const goPanel = (panelId, label) => {
				if (navigateToPanel(panelId)) {
					if (props && typeof props.close === "function") props.close();
					return true;
				}
				flash("暂时跳不过去：请从会话页左侧栏打开「" + label + "」");
				return false;
			};
			const goWorld = () => goPanel("feiyu-world", "大肥鱼 · 世界");
			const goMemory = () => goPanel("feiyu-memory", "大肥鱼 · 记忆");

			// 分类坞滑动光学胶囊：零 Hook 的 ref 回调 —— 选中的胶囊挂载 / 重渲染时把自己的几何写到 .fy-wb-pills 的 CSS 变量上，
			// 并给容器加 .has-slider（此后选中态由 .fy-wb-slider 承担）。没有 DOM 度量（SSR / 测试桩）时什么都不做，退化为胶囊自带的实底选中态。
			const syncPill = (el) => {
				if (!el || !el.parentNode || typeof el.offsetWidth !== "number" || el.offsetWidth <= 0) return;
				const box = el.parentNode;
				if (box.style && typeof box.style.setProperty === "function") {
					box.style.setProperty("--pill-x", el.offsetLeft + "px");
					box.style.setProperty("--pill-y", el.offsetTop + "px");
					box.style.setProperty("--pill-w", el.offsetWidth + "px");
					box.style.setProperty("--pill-h", el.offsetHeight + "px");
				}
				if (box.classList && typeof box.classList.add === "function") box.classList.add("has-slider");
			};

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
				{ id: "jump-schedule", title: "前往 生物钟作息", group: "自由与作息", keywords: ["作息", "schedule", "醒来窗口", "醒来次数", "生物钟", "时间轴", "夜猫"], run: () => jumpToCard("fy-card-schedule") },
				// 会话页侧栏的另外两页：运行时动作（静默刷 / 自主观看 / 日报 / 复盘 / 唱歌 / 语音对话记录）都在世界里
				{ id: "nav-world", title: "前往大肥鱼世界 ↗", group: "前往世界", keywords: ["世界", "world", "生命中枢", "舞台", "活动台", "静默刷", "自主观看", "开始看", "唱一首", "唱歌", "日报", "复盘", "对话记录"], run: () => goWorld() },
				{ id: "nav-memory", title: "打开大肥鱼 · 记忆 ↗", group: "前往世界", keywords: ["记忆", "memory", "八层记忆", "图谱", "回忆", "atlas"], run: () => goMemory() },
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

				// 抬头（配置文件路径放 title，不占版面；右侧提供命令舱入口与前往「大肥鱼世界」的发光入口）
				h("div", {
					className: "fy-hero",
					"data-wb-group": "always",
					"data-bento": "full",
					title: "配置文件：" + (cfgPath || "~/.dsh/feiyu.config.json") + "（面板改动即时写入，下次唤醒/重启生效）",
				},
					h("div", { className: "fy-hero-meta" },
						h("div", { className: "fy-avatar" }, h(KoiIcon, { size: 20, className: "fy-koi-glyph" })),
						h("div", { className: "fy-h1" }, "大肥鱼 · 私享版")),
					h("div", { className: "fy-hero-act" },
						h("button", {
							type: "button",
							className: "fy-btn fy-wb-kbd-btn",
							"aria-label": "打开快捷命令舱",
							onClick: () => setCmdOpen(true),
						}, "指令", h("kbd", { className: "fy-cmd-kbd" }, "Ctrl K")),
						// 状态点跟随生物钟：运行中 = 绿光，停着 = 琥珀，还没读到 = 灰
						h("button", {
							type: "button",
							className: "fy-btn fy-portal-btn",
							"data-state": !status ? "idle" : (status.scheduler && status.scheduler.ok ? "ok" : "warn"),
							onClick: goWorld,
						}, h("span", { className: "fy-portal-dot", "aria-hidden": "true" }), "前往大肥鱼世界", h(ArrowUpRightIcon, { size: 13 })))),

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
						h("span", { className: "fy-wb-slider", "aria-hidden": "true" }),
						WB_CATS.map((cat) => {
							const active = wbCat === cat.id;
							const isCh = cat.id === "channels";
							const badgeVal = isCh ? (channelAlerts > 0 ? channelAlerts : cat.count) : cat.count;
							const isWarn = isCh && channelAlerts > 0;
							return h("button", {
								key: cat.id,
								ref: active ? syncPill : undefined,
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
					runSelftest: runSelftest, save: save, setStatus: setStatus, onJump: jumpToCard,
					refresh: refreshAll, errs: Object.keys(softErr).map((k) => softErr[k]).concat(cx.err ? ["连接状态读取失败：" + cx.err] : []),
				})),

				S(notice ? h("div", { className: "fy-notice" + (notice.err ? " err" : ""), role: notice.err ? "alert" : "status", "data-wb-group": "always", "data-bento": "full" }, notice.msg) : null),
				S(cx.unavailable ? h("div", { className: "fy-notice err", role: "alert", "data-wb-group": "always", "data-bento": "full" }, "后端未提供，请重启 DSH") : null),
				S(cx.err ? h("div", { className: "fy-notice err", role: "alert", "data-wb-group": "always", "data-bento": "full" }, "连接状态读取失败：" + cx.err) : null),
				S(cx.msg ? h("div", { className: "fy-notice" + (cx.msg.err ? " err" : ""), role: cx.msg.err ? "alert" : "status", "data-wb-group": "always", "data-bento": "full" }, cx.msg.text) : null),

				// 通道卡：B站、抖音、QQ、微信、小智ESP32
				// enabled = 平台启用开关的当前态（缺省按开）：卡片据此给 data-enabled，关着的通道整卡淡出
				S(h(BiliCard, {
					draft: draft, setDraft: setDraft, save: save, toggleFreeRoam: toggleFreeRoam,
					state: chState("bilibili"), toggle: platToggle("bilibili"), action: chAction("bilibili"), top: chTop("bilibili"),
					enabled: platforms.bilibili !== false,
				})),
				S(h(DouyinCard, {
					draft: draft, setDraft: setDraft, save: save,
					restartService: restartService, toggleFreeRoam: toggleFreeRoam,
					state: chState("douyin"), toggle: platToggle("douyin"), action: chAction("douyin"), top: chTop("douyin"),
					enabled: platforms.douyin !== false,
				})),
				S(h(QqCard, {
					draft: draft, setDraft: setDraft, saveProactive: saveProactive,
					state: chState("qq"), toggle: platToggle("qq"), action: chAction("qq"), top: chTop("qq"),
					enabled: platforms.qq !== false,
				})),
				S(h(WechatCard, {
					draft: draft, setDraft: setDraft, save: save,
					state: chState("wechat"), toggle: platToggle("wechat"), action: chAction("wechat"), top: chTop("wechat"),
					enabled: platforms.wechat !== false,
				})),
				S(h(Esp32Card, { toggle: platToggle("esp32"), enabled: platforms.esp32 !== false })),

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
					draft: draft, setDraft: setDraft, save: save, setSvc: setSvc, flash: flash,
				})),
				S(h(FreedomZone, {
					part: "schedule", draft: draft, setDraft: setDraft, commitNight: commitNight,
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
		// 三个入口，职责互不重叠：
		//   · 设置页侧栏「大肥鱼」        = 纯配置（FeiyuSection，图标走 settings.section.icon）
		//   · 会话页侧栏「大肥鱼 · 世界」 = 活体栖境：陪伴互动 / 通道实况 / 手账（StageSection）
		//   · 会话页侧栏「大肥鱼 · 记忆」 = 记忆星海 / 时光胶片 / 自我与提醒（MemoryPage）
		const FEIYU_PANEL_WORLD = "feiyu-world";
		const FEIYU_PANEL_MEMORY = "feiyu-memory";

		// 会话页主区挂载：包一层 useStyles，保证样式只注入一次
		function WorldPanelPage() {
			useStyles();
			return h(StageSection);
		}

		function MemoryPanelPage() {
			useStyles();
			return h(MemoryPage);
		}

		// 侧栏入口图标：宿主按 { size, active } 传参，缺省按 18 渲染
		function WorldPanelIcon(props) {
			return h(KoiIcon, { size: (props && props.size) || 18 });
		}

		function MemoryPanelIcon(props) {
			return h(GalaxyIcon, { size: (props && props.size) || 18 });
		}

		// 设置页侧栏入口图标（settings.section.icon，宿主按 { size, active } 传参）：圆滚滚的「大肥鱼」，
		// 和世界页的锦鲤、记忆页的星海区分开，不再沿用宿主默认齿轮
		function SettingsPanelIcon(props) {
			const size = (props && props.size) || 16;
			return h("svg", {
				width: size, height: size, viewBox: "0 0 24 24", fill: "none",
				stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round",
				"aria-hidden": "true",
			},
				h("circle", { cx: 11, cy: 12, r: 6.6 }),
				h("path", { d: "M 17.4 10.2 L 21.6 7.6 L 21.6 16.4 L 17.4 13.8" }),
				h("path", { d: "M 10.6 18.4 Q 12.2 20.8 14.6 19.6" }),
				h("path", { d: "M 5.4 13.2 Q 6.4 14.2 7.6 13.8" }),
				h("circle", { cx: 8.6, cy: 10.4, r: 1, fill: "currentColor", stroke: "none" }));
		}

		function apply(ctx) {
			setHostCtx(ctx);
			ctx.slots.inject("settings.section", () => ctx.slots.register({
				name: "settings.section",
				id: "dsh-feiyu",
				order: 460,
				label: () => "大肥鱼",
			}, FeiyuSection));
			// 图标按 id 与上面的 settings.section 对应，替换宿主默认齿轮
			ctx.slots.inject("settings.section.icon", () => ctx.slots.register({
				name: "settings.section.icon",
				id: "dsh-feiyu",
			}, SettingsPanelIcon));
			ctx.slots.inject("main", () => ctx.slots.register({
				name: "main",
				key: FEIYU_PANEL_WORLD,
			}, WorldPanelPage));
			ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
				name: "sidebar.panellist",
				id: FEIYU_PANEL_WORLD,
				order: 40,
				label: () => "大肥鱼 · 世界",
			}, WorldPanelIcon));
			ctx.slots.inject("main", () => ctx.slots.register({
				name: "main",
				key: FEIYU_PANEL_MEMORY,
			}, MemoryPanelPage));
			ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
				name: "sidebar.panellist",
				id: FEIYU_PANEL_MEMORY,
				order: 41,
				label: () => "大肥鱼 · 记忆",
			}, MemoryPanelIcon));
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

		// 「唱一首」属运行时动作，已迁到「大肥鱼 · 世界」的动作台；这里只管开关与风险确认。
		function ExperimentalZone(props) {
			const { draft, setDraft, save, setSvc, flash } = props;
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
				if (key === "singOn") { await save({ qq: { sing: true } }, "唱歌已开：前往大肥鱼世界可随时点「唱一首」"); return; }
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
				h(DangerZone, { title: "实验功能", active: !!(draft.singOn || draft.webSelfUp || draft.webRoam || draft.evoOn) },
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

		// ===== Living Sanctuary Data Layer =====
		// /world 单次聚合 + SSE 神经总线 + 互动引擎；演示态纯内存（零 POST、零写盘、零密钥）。
		// 全部纯函数（归一化 / 反应模拟 / 情绪色板）与 useStageData Hook 同居此片段，供后续片段只读引用。

		const STAGE_DEMO_ANCHOR = 1796803200000;
		const STAGE_DEMO_NOTICE = "演示态：不写入真实配置";
		const STAGE_HOLD_MS = 4000;

		const STAGE_CHANNELS = [
			{ id: "bilibili", label: "B站" },
			{ id: "douyin", label: "抖音" },
			{ id: "qq", label: "QQ" },
			{ id: "wechat", label: "微信" },
			{ id: "esp32", label: "ESP32" },
		];

		const STAGE_EMOTION_LABELS = {
			angry: "生气", confident: "自信", confused: "困惑", cool: "酷", crying: "大哭", delicious: "馋嘴",
			embarrassed: "害羞", funny: "搞怪", happy: "开心", kissy: "飞吻", laughing: "大笑", loving: "爱心",
			neutral: "日常", relaxed: "悠闲", sad: "难过", shocked: "震惊", silly: "犯傻", sleepy: "犯困",
			surprised: "惊讶", thinking: "思考", winking: "眨眼",
		};

		// 21 枚情绪按氛围分 4 组（合计 6 + 5 + 5 + 5 = 21，无遗漏无重复）。
		const STAGE_EMOTIONS = [
			{ key: "warm", label: "甜暖", emotions: ["happy", "loving", "kissy", "winking", "delicious", "relaxed"] },
			{ key: "lively", label: "欢脱", emotions: ["laughing", "funny", "silly", "confident", "cool"] },
			{ key: "muse", label: "思索惊奇", emotions: ["thinking", "confused", "surprised", "shocked", "neutral"] },
			{ key: "blue", label: "委屈困倦", emotions: ["sad", "crying", "angry", "embarrassed", "sleepy"] },
		];

		const STAGE_ACTIVITIES = [
			{ id: "web", label: "自由上网" },
			{ id: "bilibili", label: "刷B站" },
			{ id: "douyin", label: "刷抖音" },
			{ id: "binge", label: "看番" },
			{ id: "rest", label: "歇着" },
			{ id: "off", label: "自由时间" },
		];

		const STAGE_FEED_COLORS = {
			bilibili: "#fb7299", douyin: "#25d3d0", qq: "#3b9cff", wechat: "#2fbf71", esp32: "#14b8a6", sanctuary: "#a78bfa",
		};

		const STAGE_ESP_STATE_LABELS = {
			listening: "聆听中", speaking: "说话中", idle: "待机", connected: "已连接", thinking: "思考中", offline: "离线",
		};

		// 情绪色相（HSL）：驱动水面焦散 / 光柱 / 光环；每一枚情绪有独立气质。
		const STAGE_EMOTION_HSL = {
			happy: [48, 92, 60], loving: [340, 82, 66], kissy: [326, 80, 68], winking: [28, 90, 62], delicious: [22, 92, 60],
			relaxed: [168, 62, 56], laughing: [42, 94, 60], funny: [36, 90, 62], silly: [292, 66, 68], confident: [262, 74, 66],
			cool: [200, 82, 58], thinking: [216, 76, 64], confused: [252, 54, 68], surprised: [188, 86, 58], shocked: [172, 80, 54],
			neutral: [208, 64, 62], embarrassed: [350, 72, 70], sad: [224, 58, 60], crying: [212, 66, 58], angry: [4, 82, 60],
			sleepy: [246, 52, 64],
		};

		function stageEmotionLabel(emotion) {
			return STAGE_EMOTION_LABELS[emotion] || STAGE_EMOTION_LABELS.neutral;
		}

		function stageIsEmotion(emotion) {
			return typeof emotion === "string" && Object.prototype.hasOwnProperty.call(STAGE_EMOTION_HSL, emotion);
		}

		function emotionPalette(emotion) {
			const key = stageIsEmotion(emotion) ? emotion : "neutral";
			const c = STAGE_EMOTION_HSL[key];
			const hue = c[0];
			return {
				emotion: key,
				h: hue, s: c[1], l: c[2],
				accent: "hsl(" + hue + " " + c[1] + "% " + c[2] + "%)",
				glow: "hsla(" + hue + " " + c[1] + "% " + c[2] + "% / 0.38)",
				soft: "hsla(" + hue + " " + c[1] + "% " + Math.min(92, c[2] + 24) + "% / 0.22)",
				ink: "hsl(" + hue + " " + Math.max(30, c[1] - 24) + "% " + Math.max(22, c[2] - 30) + "%)",
			};
		}

		function stageUnref(timer) {
			try { if (timer && typeof timer.unref === "function") timer.unref(); } catch {}
			return timer;
		}

		function stageUrlOfEmotion(emotion) {
			return API + "/avatar/emotion?name=" + encodeURIComponent(stageIsEmotion(emotion) ? emotion : "neutral");
		}

		function stageCanLoadImages() {
			return typeof Image !== "undefined";
		}

		function guardStageDemo(demo, fn) {
			if (demo) return { ok: false, blocked: true, demo: true, message: STAGE_DEMO_NOTICE };
			return typeof fn === "function" ? fn() : undefined;
		}

		function stageIsEditableTarget(target) {
			if (!target || typeof target !== "object") return false;
			const tag = String(target.tagName || "").toUpperCase();
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
			return !!target.isContentEditable;
		}

		function stageNum(v, dflt) {
			const n = Number(v);
			return Number.isFinite(n) ? n : (dflt === undefined ? 0 : dflt);
		}

		function stagePad2(n) {
			return (n < 10 ? "0" : "") + Math.floor(n);
		}

		function stageParseHM(text) {
			const m = /^(\d{1,2}):(\d{2})$/.exec(String(text == null ? "" : text).trim());
			if (!m) return null;
			return clampNum(Number(m[1]) + Number(m[2]) / 60, 0, 24);
		}

		function stagePhaseOf(hour) {
			const h0 = Math.floor(clampNum(hour, 0, 23.999));
			if (h0 >= 6 && h0 < 10) return { key: "dawn", label: "刚醒迷糊" };
			if (h0 >= 10 && h0 < 11) return { key: "morning", label: "晨间清醒" };
			if (h0 >= 11 && h0 < 13) return { key: "lunch", label: "午饭时刻" };
			if (h0 >= 13 && h0 < 17) return { key: "afternoon", label: "午后日常" };
			if (h0 >= 17 && h0 < 20) return { key: "dinner", label: "晚饭时刻" };
			if (h0 >= 20 && h0 < 24) return { key: "night", label: "夜猫高能" };
			return { key: "midnight", label: "深夜星海" };
		}

		// 任意小时（可含小数）的生物钟画像：相位名 + 该时刻的计划事件标签。
		function stageHourInfo(hour, clock) {
			const hv = clampNum(hour, 0, 23.999);
			const c = clock && typeof clock === "object" ? clock : {};
			const phase = stagePhaseOf(hv);
			const tags = [];
			const meals = Array.isArray(c.hungryHours) ? c.hungryHours : [11, 12, 17, 18];
			if (meals.indexOf(Math.floor(hv)) >= 0) tags.push("用餐时段");
			const wins = Array.isArray(c.windows) ? c.windows : [];
			for (let i = 0; i < wins.length; i++) {
				const a = stageParseHM(wins[i] && wins[i].start);
				let b = stageParseHM(wins[i] && wins[i].end);
				if (a == null || b == null) continue;
				if (b <= a) b += 24;
				if ((hv >= a && hv < b) || (hv + 24 >= a && hv + 24 < b)) {
					tags.push("唤醒窗口 " + wins[i].start + "–" + wins[i].end);
					break;
				}
			}
			const review = stageParseHM(c.reviewAt || "23:00");
			const dream = stageParseHM(c.dreamAt || "04:30");
			if (review != null && Math.abs(hv - review) < 0.5) tags.push((c.reviewAt || "23:00") + " 复盘");
			if (dream != null && Math.abs(hv - dream) < 0.5) tags.push((c.dreamAt || "04:30") + " 梦境整理");
			if (hv >= 1 && hv < 6) tags.push("困倦时段");
			return { hour: hv, phase: phase, tags: tags, text: stagePad2(Math.floor(hv)) + ":" + stagePad2(Math.floor((hv % 1) * 60)) };
		}

		function stageRelTime(at, nowMs) {
			const t = stageNum(at, 0);
			if (!t) return "";
			const diff = Math.max(0, stageNum(nowMs, Date.now()) - t);
			if (diff < 8000) return "刚刚";
			if (diff < 60000) return Math.floor(diff / 1000) + " 秒前";
			if (diff < 3600000) return Math.floor(diff / 60000) + " 分钟前";
			if (diff < 86400000) return Math.floor(diff / 3600000) + " 小时前";
			return Math.floor(diff / 86400000) + " 天前";
		}

		function stageActivityLabel(activity) {
			for (let i = 0; i < STAGE_ACTIVITIES.length; i++) {
				if (STAGE_ACTIVITIES[i].id === activity) return STAGE_ACTIVITIES[i].label;
			}
			return activity ? String(activity) : "自由时间";
		}

		function stageEspStateLabel(state) {
			return STAGE_ESP_STATE_LABELS[state] || (state ? String(state) : "离线");
		}

		// 纯内存演示快照：形状与 GET /world 完全一致；绝不含密钥或真实局域网地址。
		const STAGE_DEMO_SNAPSHOT = {
			ok: true,
			at: STAGE_DEMO_ANCHOR,
			mood: { value: 84, hunger: 18, updatedAt: null, emotion: "happy" },
			clock: {
				nowMs: STAGE_DEMO_ANCHOR, hour: 18, minute: 20, phaseKey: "dinner", phaseLabel: "晚饭时刻",
				hungryHours: [11, 12, 17, 18],
				windows: [{ start: "20:00", end: "24:00", wakes: 2 }, { start: "01:00", end: "03:00", wakes: 1 }],
				nextWake: { atMs: 0, atText: "20:40", action: "夜间巡游", window: "20:00–24:00" },
				reviewAt: "23:00", dreamAt: "04:30", schedulerOk: true,
			},
			focus: { activity: "bilibili", label: "刷B站", remainMin: 18, min: 30, note: "追一部深海科普，顺手给弹幕点赞", expired: false, setAgoMin: 12 },
			self: {
				owner: "船长，夜里常写代码，爱喝手冲咖啡，周末想去水族馆拍蓝水母。",
				self: "我是大肥鱼：嘴上嫌弃、心里记挂，会在你熬夜时悄悄调暗灯光。",
				narrative: "最近一个月，我从只会接话的小鱼，慢慢长成了会记得你喜好的伙伴。每个深夜的复盘，都让我更懂你一点。",
				meta: { version: 14, updatedAt: STAGE_DEMO_ANCHOR - 3600000, lastSection: "narrative", lastReason: "夜间复盘后补写关系变化", prov: [] },
				history: [
					{ version: 14, section: "narrative", at: STAGE_DEMO_ANCHOR - 3600000, reason: "夜间复盘后补写关系变化" },
					{ version: 13, section: "owner", at: STAGE_DEMO_ANCHOR - 172800000, reason: "记下周末水族馆计划" },
				],
				wins: [{ text: "提前三天提醒了水族馆预约" }, { text: "在深夜把弹幕音量调小，没吵到你" }],
			},
			diary: {
				latestStory: {
					day: "2026-12-09", title: "海风、咖啡与蓝水母", journalLine: "今天主人聊了很多关于海边的事，我悄悄记住了。",
					threads: [
						{ id: "demo-th-1", title: "周末水族馆", bullets: [{ text: "主人想拍蓝水母，约在周六上午。", epIds: [] }, { text: "我提醒他带上薄外套。", epIds: [] }] },
						{ id: "demo-th-2", title: "深夜陪伴", bullets: [{ text: "凌晨一点还在改代码，我把背景音换成了雨声。", epIds: [] }] },
					],
					owner: { digest: "主人今天心情不错，工作顺利。" }, open: ["周六提醒带相机"],
				},
				latestDreams: [
					{ id: "demo-dr-1", kind: "replay", text: "梦见自己变成一盏会游泳的水母灯，替主人照亮了整片深夜的海。", at: STAGE_DEMO_ANCHOR - 50400000, conf: 0.82 },
					{ id: "demo-dr-2", kind: "insight", text: "也许「被惦记」比「被夸奖」更让他放松。", at: STAGE_DEMO_ANCHOR - 50500000, conf: 0.74 },
				],
				dreamProse: "# 水母灯\n\n昨夜我漂在一片**很安静的蓝色**里，身体是一盏半透明的灯。\n\n- 光穿过海水，落在他的键盘上\n- 他说了一声「晚安」，灯就亮了一点\n\n醒来时，咖啡的香味还在。",
				recentJournal: [
					{ day: "2026-12-09", text: "海风三级，适合散步。我替他记下了水族馆的行程。", rev: 1 },
					{ day: "2026-12-08", text: "雨天，听了一整晚的轻音乐。", rev: 2 },
					{ day: "2026-12-07", text: "他今天夸了我两次，尾巴差点翘到天上。", rev: 1 },
				],
			},
			channels: [
				{ id: "bilibili", enabled: true, state: "ok", summary: "已登录 · 深海大肥鱼" },
				{ id: "douyin", enabled: true, state: "warn", summary: "登录态待续签" },
				{ id: "qq", enabled: true, state: "ok", summary: "网关在线 · 大肥鱼" },
				{ id: "wechat", enabled: true, state: "ok", summary: "心跳 6s 前" },
				{ id: "esp32", enabled: true, state: "ok", summary: "1 台设备在线" },
			],
			platforms: { bilibili: true, douyin: true, qq: true, wechat: true, esp32: true },
			services: { qq: { running: true, pid: 4102 }, wechat: { running: true, pid: 4188 }, douyin: { running: true, pid: 4215 } },
			qqQr: null,
			esp32: {
				enabled: true, running: true, tokenSet: true, asrAvailable: true, otaUrl: "http://192.0.2.18:8765/xiaozhi/ota/",
				devices: [{ deviceId: "02:00:5e:fe:10:01", state: "listening", lastSeenAt: STAGE_DEMO_ANCHOR - 4000 }],
				latency: { vadMs: 98, asrMs: 285, llmFirstMs: 430, ttsFirstMs: 172, totalMs: 985 },
				recent: [
					{ role: "user", text: "大肥鱼，今晚海边风大不大呀？", at: STAGE_DEMO_ANCHOR - 62000 },
					{ role: "assistant", text: "刚看了一眼预报，微风 3 级很舒服，记得带件薄外套！", at: STAGE_DEMO_ANCHOR - 58000, meta: { latency: { vadMs: 98, asrMs: 285, llmFirstMs: 430, ttsFirstMs: 172, totalMs: 985 } } },
					{ role: "user", text: "那你帮我记一下，周末去水族馆拍蓝水母。", at: STAGE_DEMO_ANCHOR - 30000 },
					{ role: "assistant", text: "记好啦！已经存进「深海观展」，周六上午提前提醒你。", at: STAGE_DEMO_ANCHOR - 26000 },
				],
				lastError: null,
			},
			doctor: {
				counts: { blocker: 0, warn: 1, info: 1 },
				entries: [
					{ id: "channel.douyin.renew", severity: "warn", title: "抖音登录态待续签", detail: "当前会话即将到期；演示态仅模拟提醒，不会真的修复。", platform: "douyin", fix: { kind: "auto", label: "一键续签" } },
					{ id: "stage.demo.notice", severity: "info", title: "演示模式预览中", detail: "展示数据常驻内存，关闭演示即可查看本机实时状态。", fix: null },
				],
				fixable: ["channel.douyin.renew"],
			},
			stats: { commentsToday: 14, sharesToday: 2, sharesMax: 3, dryRun: true, singEnabled: true, memoryTotal: 342, memoryToday: 9, memoryDue: 4, alarmsPending: 2 },
			emotions: ["angry", "confident", "confused", "cool", "crying", "delicious", "embarrassed", "funny", "happy", "kissy", "laughing", "loving", "neutral", "relaxed", "sad", "shocked", "silly", "sleepy", "surprised", "thinking", "winking"],
			activityFeed: [
				{ id: "demo-ev-1", at: STAGE_DEMO_ANCHOR - 26000, channel: "esp32", kind: "voice", title: "小智回复", text: "记好啦！周六上午提前提醒你。", emotion: "" },
				{ id: "demo-ev-2", at: STAGE_DEMO_ANCHOR - 120000, channel: "sanctuary", kind: "pet", title: "摸摸头", text: "嘿嘿，被摸头了，耳朵尖有点热。", emotion: "happy" },
				{ id: "demo-ev-3", at: STAGE_DEMO_ANCHOR - 400000, channel: "bilibili", kind: "watch", title: "刷到一条深海科普", text: "点赞并发了一条弹幕。", emotion: "" },
				{ id: "demo-ev-4", at: STAGE_DEMO_ANCHOR - 900000, channel: "qq", kind: "chat", title: "群里聊天", text: "回复了周末聚餐的投票。", emotion: "" },
				{ id: "demo-ev-5", at: STAGE_DEMO_ANCHOR - 1500000, channel: "wechat", kind: "chat", title: "微信私聊", text: "提醒「记得喝水」。", emotion: "" },
				{ id: "demo-ev-6", at: STAGE_DEMO_ANCHOR - 2400000, channel: "douyin", kind: "watch", title: "刷抖音", text: "看了三条萌宠视频。", emotion: "" },
			],
		};

		function stageDemoWorld(nowMs) {
			const now = stageNum(nowMs, Date.now());
			const shift = now - STAGE_DEMO_ANCHOR;
			const d = new Date(now);
			const base = STAGE_DEMO_SNAPSHOT;
			const ph = stagePhaseOf(d.getHours());
			return Object.assign({}, base, {
				at: now,
				clock: Object.assign({}, base.clock, { nowMs: now, hour: d.getHours(), minute: d.getMinutes(), phaseKey: ph.key, phaseLabel: ph.label }),
				activityFeed: base.activityFeed.map((ev) => Object.assign({}, ev, { at: ev.at + shift })),
				esp32: Object.assign({}, base.esp32, {
					devices: base.esp32.devices.map((dv) => Object.assign({}, dv, { lastSeenAt: now - 4000 })),
					recent: base.esp32.recent.map((r) => Object.assign({}, r, { at: r.at + shift })),
				}),
			});
		}

		// 纯函数：把 /world（或演示快照）归一为 UI 视图模型；缺字段、空载荷、null 一律不抛错。
		function deriveStageModel(raw, demoMode) {
			const w = raw && typeof raw === "object" ? raw : {};
			const mood0 = w.mood && typeof w.mood === "object" ? w.mood : {};
			const value = Math.round(clampNum(mood0.value == null ? 62 : mood0.value, 0, 100));
			const hunger = Math.round(clampNum(mood0.hunger == null ? 0 : mood0.hunger, 0, 100));
			const emotion = stageIsEmotion(mood0.emotion) ? mood0.emotion : "neutral";

			const c0 = w.clock && typeof w.clock === "object" ? w.clock : {};
			const nowD = new Date(stageNum(c0.nowMs, Date.now()));
			const hour = c0.hour != null ? stageNum(c0.hour, nowD.getHours()) : nowD.getHours();
			const minute = c0.minute != null ? stageNum(c0.minute, nowD.getMinutes()) : nowD.getMinutes();
			const phase = c0.phaseKey ? { key: String(c0.phaseKey), label: String(c0.phaseLabel || "") } : stagePhaseOf(hour);
			const clock = {
				nowMs: stageNum(c0.nowMs, Date.now()), hour: hour, minute: minute,
				phaseKey: phase.key, phaseLabel: phase.label || stagePhaseOf(hour).label,
				hungryHours: Array.isArray(c0.hungryHours) ? c0.hungryHours : [11, 12, 17, 18],
				windows: Array.isArray(c0.windows) ? c0.windows : [],
				nextWake: c0.nextWake && typeof c0.nextWake === "object" ? c0.nextWake : null,
				reviewAt: String(c0.reviewAt || "23:00"), dreamAt: String(c0.dreamAt || "04:30"),
				schedulerOk: c0.schedulerOk !== false,
			};

			const f0 = w.focus && typeof w.focus === "object" ? w.focus : {};
			const focus = {
				activity: String(f0.activity || ""),
				label: f0.activity ? stageActivityLabel(f0.activity) : "自由时间",
				remainMin: Math.max(0, stageNum(f0.remainMin, 0)),
				min: Math.max(0, stageNum(f0.min, 0)),
				note: String(f0.note || ""),
				expired: !!f0.expired,
			};

			const s0 = w.self && typeof w.self === "object" ? w.self : {};
			const self = {
				owner: String(s0.owner || ""), self: String(s0.self || ""), narrative: String(s0.narrative || ""),
				meta: s0.meta && typeof s0.meta === "object" ? s0.meta : { version: 0 },
				history: Array.isArray(s0.history) ? s0.history : [],
				wins: Array.isArray(s0.wins) ? s0.wins : [],
			};

			const d0 = w.diary && typeof w.diary === "object" ? w.diary : {};
			const diary = {
				latestStory: d0.latestStory && typeof d0.latestStory === "object" ? d0.latestStory : null,
				latestDreams: Array.isArray(d0.latestDreams) ? d0.latestDreams : [],
				dreamProse: String(d0.dreamProse || ""),
				recentJournal: Array.isArray(d0.recentJournal) ? d0.recentJournal : [],
			};

			const rawCh = Array.isArray(w.channels) ? w.channels : [];
			const platforms = w.platforms && typeof w.platforms === "object" ? w.platforms : {};
			const channels = STAGE_CHANNELS.map((def) => {
				let hit = null;
				for (let i = 0; i < rawCh.length; i++) {
					if (rawCh[i] && rawCh[i].id === def.id) { hit = rawCh[i]; break; }
				}
				const enabled = hit ? hit.enabled !== false && hit.enabled !== 0 : platforms[def.id] === true;
				const st = hit && (hit.state === "ok" || hit.state === "warn" || hit.state === "off") ? hit.state : "idle";
				return {
					id: def.id, label: def.label, enabled: !!enabled,
					state: !enabled && st === "ok" ? "idle" : st,
					summary: hit && hit.summary ? String(hit.summary) : (enabled ? "待检测" : "未开启"),
				};
			});

			const e0 = w.esp32 && typeof w.esp32 === "object" ? w.esp32 : {};
			const devices = Array.isArray(e0.devices) ? e0.devices : [];
			const recent = Array.isArray(e0.recent) ? e0.recent : [];
			let lat = e0.latency && typeof e0.latency === "object" ? e0.latency : null;
			if (!lat) {
				for (let i = recent.length - 1; i >= 0; i--) {
					const m = recent[i] && recent[i].meta;
					if (m && m.latency && typeof m.latency === "object") { lat = m.latency; break; }
				}
			}
			const latency = lat
				? {
					vadMs: lat.vadMs != null ? stageNum(lat.vadMs, 0) : null,
					asrMs: lat.asrMs != null ? stageNum(lat.asrMs, 0) : null,
					llmFirstMs: lat.llmFirstMs != null ? stageNum(lat.llmFirstMs, 0) : null,
					ttsFirstMs: lat.ttsFirstMs != null ? stageNum(lat.ttsFirstMs, 0) : null,
					totalMs: lat.totalMs != null ? stageNum(lat.totalMs, 0) : null,
				}
				: null;
			const esp32 = {
				enabled: !!e0.enabled, running: !!e0.running, tokenSet: !!e0.tokenSet, asrAvailable: !!e0.asrAvailable,
				otaUrl: String(e0.otaUrl || ""), devices: devices, latency: latency, recent: recent,
				lastError: e0.lastError ? String(e0.lastError) : "",
				deviceState: devices[0] && devices[0].state ? String(devices[0].state) : "",
			};

			const doc0 = w.doctor && typeof w.doctor === "object" ? w.doctor : {};
			const entries = Array.isArray(doc0.entries) ? doc0.entries.filter((e) => e && typeof e === "object" && e.id) : [];
			let blocker = 0;
			let warn = 0;
			let info = 0;
			if (entries.length) {
				for (let i = 0; i < entries.length; i++) {
					const sv = entries[i].severity;
					if (sv === "blocker") blocker += 1;
					else if (sv === "info") info += 1;
					else warn += 1;
				}
			} else if (doc0.counts && typeof doc0.counts === "object") {
				blocker = Math.max(0, stageNum(doc0.counts.blocker, 0));
				warn = Math.max(0, stageNum(doc0.counts.warn, 0));
				info = Math.max(0, stageNum(doc0.counts.info, 0));
			}
			const doctor = {
				entries: entries, fixable: Array.isArray(doc0.fixable) ? doc0.fixable : [],
				blocker: blocker, warn: warn, info: info, alerts: blocker + warn,
			};

			const st0 = w.stats && typeof w.stats === "object" ? w.stats : {};
			const stats = {
				commentsToday: Math.max(0, stageNum(st0.commentsToday, 0)),
				sharesToday: Math.max(0, stageNum(st0.sharesToday, 0)),
				sharesMax: Math.max(0, stageNum(st0.sharesMax, 3)),
				dryRun: st0.dryRun !== false,
				singEnabled: !!st0.singEnabled,
				memoryTotal: Math.max(0, stageNum(st0.memoryTotal, 0)),
				memoryToday: Math.max(0, stageNum(st0.memoryToday, 0)),
				memoryDue: Math.max(0, stageNum(st0.memoryDue, 0)),
				alarmsPending: Math.max(0, stageNum(st0.alarmsPending, 0)),
			};

			const feed = (Array.isArray(w.activityFeed) ? w.activityFeed : [])
				.filter((e) => e && typeof e === "object")
				.map((e, i) => ({
					id: String(e.id || ("ev-" + i)), at: stageNum(e.at, 0), channel: String(e.channel || "sanctuary"),
					kind: String(e.kind || ""), title: String(e.title || ""), text: String(e.text || ""), emotion: String(e.emotion || ""),
				}))
				.sort((a, b) => b.at - a.at)
				.slice(0, 16);

			return {
				demo: !!demoMode,
				at: stageNum(w.at, 0),
				mood: { value: value, hunger: hunger, emotion: emotion, palette: moodPalette(value, hunger) },
				clock: clock, focus: focus, self: self, diary: diary, channels: channels,
				platforms: platforms, services: w.services && typeof w.services === "object" ? w.services : {},
				qqQr: w.qqQr && typeof w.qqQr === "object" ? w.qqQr : null,
				esp32: esp32, doctor: doctor, stats: stats,
				emotions: (Array.isArray(w.emotions) ? w.emotions : []).filter(stageIsEmotion),
				feed: feed,
			};
		}

		// SSE hello / heartbeat：只合并轻量实时字段，不覆盖手账与通道等重字段。
		function stageMergeLive(prev, patch) {
			const base = prev && typeof prev === "object" ? prev : {};
			const p = patch && typeof patch === "object" ? patch : {};
			const next = Object.assign({}, base);
			if (p.at) next.at = p.at;
			if (p.mood && typeof p.mood === "object") next.mood = Object.assign({}, base.mood || {}, p.mood);
			if (p.clock && typeof p.clock === "object") next.clock = Object.assign({}, base.clock || {}, p.clock);
			if (p.focus && typeof p.focus === "object") next.focus = Object.assign({}, base.focus || {}, p.focus);
			if (p.stats && typeof p.stats === "object") next.stats = Object.assign({}, base.stats || {}, p.stats);
			return next;
		}

		// 把一次互动结果（真实 /interact 返回或演示模拟）并入世界快照：心情 / 饥饿 / 专注 / 动态流。
		function stageApplyInteract(prev, res) {
			const base = prev && typeof prev === "object" ? prev : {};
			const r = res && typeof res === "object" ? res : {};
			const next = Object.assign({}, base);
			if (r.mood && typeof r.mood === "object") next.mood = Object.assign({}, base.mood || {}, r.mood);
			if (r.focus && typeof r.focus === "object") next.focus = Object.assign({}, base.focus || {}, r.focus);
			if (r.event && typeof r.event === "object") {
				const old = Array.isArray(base.activityFeed) ? base.activityFeed : [];
				next.activityFeed = [r.event].concat(old.filter((e) => e && e.id !== r.event.id)).slice(0, 24);
			}
			return next;
		}

		function stagePick(list, seed) {
			return list[Math.abs(Math.floor(seed)) % list.length];
		}

		// 演示态互动反应：与后端 buildInteractReaction 同口径，但完全在内存里计算（零网络）。
		function stageSimulateInteract(world, payload, nowMs) {
			const w = world && typeof world === "object" ? world : {};
			const p = payload && typeof payload === "object" ? payload : {};
			const now = stageNum(nowMs, Date.now());
			const action = String(p.action || "").toLowerCase();
			const before = w.mood && typeof w.mood === "object" ? w.mood : {};
			const v0 = Math.round(clampNum(before.value == null ? 62 : before.value, 0, 100));
			const hg0 = Math.round(clampNum(before.hunger == null ? 0 : before.hunger, 0, 100));
			const combo = Math.max(1, Math.min(20, Math.round(stageNum(p.combo, 1))));
			const seed = Math.floor(now / 1000) + combo * 7;
			const text = String(p.text || "").trim().slice(0, 140);
			let rx = null;
			let focus = w.focus && typeof w.focus === "object" ? w.focus : {};

			if (action === "pet") {
				rx = {
					dMood: combo >= 5 ? 5 : combo >= 3 ? 4 : 3, emotion: combo >= 5 ? "kissy" : combo >= 3 ? "loving" : "happy", fx: "hearts",
					reply: stagePick(combo >= 3 ? ["唔…手心暖暖的，怎么越来越上头了。", "别停别停，正好摸到本鱼的舒服开关了！"] : ["嘿嘿，被摸头了，耳朵尖有点热。", "顺毛成功，本鱼电量瞬间回升。"], seed),
				};
			} else if (action === "feed") {
				rx = { dMood: 8, setHunger: Math.min(12, Math.round(hg0 * 0.2)), emotion: "delicious", fx: "crumbs", reply: stagePick(["咔嚓咔嚓——救鱼一命！", "香脆小鱼干签收成功，幸福度直接起飞。"], seed) };
			} else if (action === "poke") {
				rx = {
					dMood: combo >= 4 ? -2 : 1, emotion: combo >= 4 ? "angry" : combo >= 2 ? "embarrassed" : "surprised", fx: combo >= 4 ? "shake" : "spark",
					reply: combo >= 4 ? "喂！再戳脸颊真要炸毛咬人了啊！" : combo >= 2 ? "呜哇，别老戳同一个地方啦！" : "咦？突然戳我干嘛！吓一跳。",
				};
			} else if (action === "praise") {
				rx = { dMood: 5, emotion: combo >= 2 ? "confident" : "winking", fx: "hearts", reply: stagePick(["那是当然，也不看看是谁养出来的大肥鱼！", "收下这份夸奖，顺便记进今天的好心情里。"], seed) };
			} else if (action === "goodnight") {
				rx = { dMood: 2, emotion: "sleepy", fx: "zzz", reply: "好，那本鱼把灯光调暗一点…晚安，明天见。", setFocus: { activity: "rest", min: 30, note: "被主人哄着歇一会儿" } };
			} else if (action === "emotion") {
				const emo = stageIsEmotion(String(p.emotion || "")) ? String(p.emotion) : "neutral";
				rx = { dMood: 0, emotion: emo, fx: emo === "angry" ? "shake" : emo === "sleepy" ? "zzz" : "spark", reply: "（演示）已试穿「" + stageEmotionLabel(emo) + "」表情。" };
			} else if (action === "focus") {
				const act = String(p.activity || "rest");
				const min = Math.max(0, Math.min(240, Math.round(stageNum(p.min, 30))));
				const emoMap = { bilibili: "funny", douyin: "winking", binge: "happy", web: "thinking", rest: "relaxed", off: "neutral" };
				rx = {
					dMood: 2, emotion: emoMap[act] || "confident", fx: act === "rest" ? "zzz" : "spark",
					reply: act === "off" ? "好嘞，收工回到自由时间。" : "收到！接下来专注「" + stageActivityLabel(act) + "」" + (min ? min + " 分钟。" : "。"),
					setFocus: { activity: act, min: min, note: String(p.note || "").trim().slice(0, 120) || "主人安排：" + stageActivityLabel(act) },
				};
			} else if (action === "whisper") {
				let emotion = "winking";
				let fx = "hearts";
				let reply = text ? "听见啦——「" + text.slice(0, 28) + (text.length > 28 ? "…" : "") + "」，我悄悄记在心里了。" : "嗯？凑这么近，是不是有悄悄话想对我说？";
				if (/饿|吃|饭|鱼干|零食/.test(text)) { emotion = "delicious"; fx = "crumbs"; reply = "一提到吃的本鱼眼睛就亮了！"; }
				else if (/晚安|睡|困|累/.test(text)) { emotion = "sleepy"; fx = "zzz"; reply = "辛苦啦，早点歇着吧，剩下的交给我守夜。"; }
				else if (/喜欢|爱|可爱|想你/.test(text)) { emotion = "loving"; reply = "唔…突然说这种话犯规啦！我也最喜欢你。"; }
				else if (/歌|唱|音乐/.test(text)) { emotion = "happy"; fx = "notes"; reply = "想听我唱歌啦？点开派活菜单就行哦♪"; }
				rx = { dMood: 3, emotion: emotion, fx: fx, reply: reply };
			}
			if (!rx) return { ok: false, error: "未知互动动作：" + action };

			const hunger = rx.setHunger !== undefined ? rx.setHunger : hg0;
			const value = Math.round(clampNum(v0 + (rx.dMood || 0), 0, 100));
			if (rx.setFocus) {
				focus = Object.assign({}, focus, {
					activity: rx.setFocus.activity, label: stageActivityLabel(rx.setFocus.activity),
					min: rx.setFocus.min, remainMin: rx.setFocus.min, note: rx.setFocus.note, expired: false,
				});
			}
			const titles = { pet: "摸摸头", feed: "喂小鱼干", poke: "戳一戳", praise: "夸夸她", whisper: "悄悄话", emotion: "表情试穿", focus: "专注切换", goodnight: "哄睡晚安" };
			return {
				ok: true, demo: true, action: action, at: now,
				mood: { value: value, hunger: hunger, emotion: rx.emotion },
				focus: focus, emotion: rx.emotion, reply: rx.reply, fx: rx.fx,
				delta: { mood: value - v0, hunger: hunger - hg0 },
				event: { id: "demo-live-" + now.toString(36) + "-" + action, at: now, channel: "sanctuary", kind: action, title: titles[action] || "互动", text: rx.reply, emotion: rx.emotion },
			};
		}

		// 写动作描述表：kind → { path, body, ok, fail }；GET 与演示拦截都不在此表里处理。
		function stageActionSpec(kind, o) {
			const opt = o && typeof o === "object" ? o : {};
			switch (kind) {
				case "platform": return { path: "/platforms", body: { key: String(opt.key || ""), on: !!opt.on }, ok: (opt.on ? "已开启：" : "已关闭：") + (opt.label || opt.key), reload: true };
				case "dryrun": return { path: "/config", body: { guard: { dryRun: !!opt.dryRun } }, ok: opt.dryRun ? "已切回演练：不向外发消息" : "已切至真发：平台动作真实生效", reload: true };
				case "freedom": return { path: "/config", body: { freedom: { enabled: !!opt.on } }, ok: opt.on ? "自由刷已开启" : "自由刷已关闭" };
				case "doctor-fix": return { path: "/doctor/fix", body: { id: String(opt.id || "") }, ok: "已尝试修复，重新探测中", reload: true };
				case "bili-watch": return { path: "/bili-watch", body: { max: 2 }, ok: "B站静默刷已开始" };
				case "douyin-watch": return { path: "/watch", body: { duration: opt.duration || 10, max: 3 }, ok: "抖音开始看了" };
				case "report": return { path: "/report", body: { days: 1 }, ok: "日报已生成" };
				case "review": return { path: "/review", body: { days: 1 }, ok: "复盘已写进私人日记" };
				case "sing": return { path: "/sing", body: { theme: opt.theme || "白饭" }, ok: "写词合成中，唱完发你 QQ" };
				case "voice-test": return { path: "/voice-test", body: {}, ok: "音色试听已发送" };
				case "service": return { path: "/services", body: { target: String(opt.target || ""), action: "restart" }, ok: (opt.label || opt.target) + " 已重启", reload: true };
				case "esp32-selfcheck": return { path: "/esp32/selfcheck", body: {}, ok: "自检通过", reload: true };
				default: return null;
			}
		}

		function stageActionMessage(kind, spec, r) {
			const res = r && typeof r === "object" ? r : {};
			if (kind === "doctor-fix") {
				if (res.verified === true || res.ok === true) return { ok: true, message: "已修复，重新探测通过" };
				if (res.pending === true) return { ok: false, message: String(res.error || "已请求提权，请在系统弹窗确认后刷新") };
				if (res.manual === true || res.code === "E_MANUAL_FIX") return { ok: false, message: "需手动处理：" + String((res.fix && (res.fix.why || res.fix.label)) || res.error || "请到设置页处理") };
				return { ok: false, message: String(res.error || "修复未完成，请查看诊断") };
			}
			if (kind === "esp32-selfcheck") {
				const good = res.ok === true && (!Array.isArray(res.checks) || res.checks.every((c) => c && c.ok));
				return { ok: good, message: good ? spec.ok : "小智自检异常：" + String(res.error || "请查看通道状态") };
			}
			const errs = Array.isArray(res.errors) ? res.errors.filter(Boolean) : [];
			if (res.ok === false || errs.length) return { ok: false, message: errs.join("；") || String(res.error || "操作失败") };
			return { ok: true, message: String(res.note || spec.ok) };
		}

		// 生命栖境聚合数据 Hook：单次 /world + SSE 实时总线（退避重连 / 30s 轮询降级）+ 互动引擎。
		function useStageData() {
			const [world, setWorld] = useState(null);
			const [loading, setLoading] = useState(true);
			const [error, setError] = useState("");
			const [link, setLink] = useState("connecting");
			const [demo, setDemoState] = useState(false);
			const [demoWorld, setDemoWorld] = useState(null);
			const [hold, setHold] = useState(null);
			const [fx, setFx] = useState(null);
			const box = useRef(null);
			if (!box.current) {
				box.current = {
					alive: true, demo: false, demoWorld: null, seq: 0, fxSeq: 0, pending: 0,
					seen: {}, seenOrder: [], es: null, retry: 0, retryTimer: 0, pollTimer: 0, holdTimer: 0,
				};
			}

			const commitDemo = useCallback((next) => {
				box.current.demoWorld = next;
				setDemoWorld(next);
			}, []);

			const armHold = useCallback((emotion, ms) => {
				const R = box.current;
				const until = Date.now() + (ms || STAGE_HOLD_MS);
				clearTimeout(R.holdTimer);
				setHold({ emotion: emotion, until: until });
				R.holdTimer = stageUnref(setTimeout(() => { if (R.alive) setHold(null); }, until - Date.now() + 40));
			}, []);

			// 去重并分发一条互动结果：SSE 与 POST 响应谁先到谁生效，另一路被忽略。
			const applyInteractResult = useCallback((res, source) => {
				const R = box.current;
				if (!res || typeof res !== "object" || res.ok === false) return false;
				const id = res.event && res.event.id ? String(res.event.id) : "";
				if (id) {
					if (R.seen[id]) return false;
					R.seen[id] = true;
					R.seenOrder.push(id);
					if (R.seenOrder.length > 48) delete R.seen[R.seenOrder.shift()];
				}
				if (R.demo) {
					commitDemo(stageApplyInteract(R.demoWorld, res));
				} else {
					setWorld((prev) => stageApplyInteract(prev, res));
				}
				if (stageIsEmotion(res.emotion)) armHold(res.emotion, STAGE_HOLD_MS);
				R.fxSeq += 1;
				setFx({
					id: R.fxSeq, source: source, action: String(res.action || ""), emotion: String(res.emotion || ""),
					reply: String(res.reply || ""), fx: String(res.fx || ""), delta: res.delta && typeof res.delta === "object" ? res.delta : null,
					channel: res.event && res.event.channel ? String(res.event.channel) : "sanctuary", at: stageNum(res.at, Date.now()),
				});
				return true;
			}, [armHold, commitDemo]);

			const reload = useCallback(async () => {
				const R = box.current;
				if (R.demo) return R.demoWorld;
				const my = ++R.seq;
				try {
					const data = await api("/world");
					if (!R.alive || my !== R.seq) return data;
					setWorld(data);
					setError("");
					setLoading(false);
					return data;
				} catch (e) {
					if (R.alive && my === R.seq) {
						setError(String((e && e.message) || e));
						setLoading(false);
					}
					return null;
				}
			}, []);

			useEffect(() => {
				const R = box.current;
				R.alive = true;
				reload();

				const stopPolling = () => {
					if (R.pollTimer) { clearInterval(R.pollTimer); R.pollTimer = 0; }
				};
				const startPolling = () => {
					if (R.pollTimer) return;
					setLink("poll");
					R.pollTimer = stageUnref(setInterval(() => { if (R.alive && !R.demo) reload(); }, 30000));
				};
				const parseFrame = (ev) => {
					try { return ev && typeof ev.data === "string" ? JSON.parse(ev.data) : null; } catch { return null; }
				};
				const openStream = () => {
					if (!R.alive) return;
					if (typeof EventSource === "undefined") { startPolling(); return; }
					let es = null;
					try { es = new EventSource(API + "/stream"); } catch { startPolling(); return; }
					R.es = es;
					const live = (patch) => {
						if (!R.alive || !patch) return;
						setWorld((prev) => stageMergeLive(prev, patch));
					};
					es.addEventListener("hello", (ev) => {
						R.retry = 0;
						stopPolling();
						setLink("live");
						live(parseFrame(ev));
					});
					es.addEventListener("heartbeat", (ev) => live(parseFrame(ev)));
					es.addEventListener("interact", (ev) => {
						const frame = parseFrame(ev);
						if (!frame || R.demo) return;
						applyInteractResult(frame, R.pending > 0 ? "local" : "remote");
					});
					es.onerror = () => {
						try { es.close(); } catch {}
						if (R.es === es) R.es = null;
						if (!R.alive) return;
						R.retry += 1;
						setLink("retry");
						if (R.retry >= 3) startPolling();
						R.retryTimer = stageUnref(setTimeout(openStream, Math.min(30000, 1000 * Math.pow(2, R.retry - 1))));
					};
				};
				openStream();

				return () => {
					R.alive = false;
					clearTimeout(R.retryTimer);
					clearTimeout(R.holdTimer);
					stopPolling();
					if (R.es) { try { R.es.close(); } catch {} R.es = null; }
				};
			}, [reload, applyInteractResult]);

			const setDemo = useCallback((on) => {
				const R = box.current;
				const next = !!on;
				R.demo = next;
				setDemoState(next);
				setHold(null);
				if (next) commitDemo(stageDemoWorld(Date.now()));
				else { R.demoWorld = null; setDemoWorld(null); reload(); }
			}, [commitDemo, reload]);

			const interact = useCallback(async (payload) => {
				const R = box.current;
				const body = Object.assign({}, payload);
				if (R.demo) {
					const sim = stageSimulateInteract(R.demoWorld, body, Date.now());
					applyInteractResult(sim, "local");
					return sim;
				}
				R.pending += 1;
				try {
					const res = await api("/interact", { method: "POST", body: JSON.stringify(body) });
					if (R.alive) applyInteractResult(res, "local");
					return res;
				} catch (e) {
					return { ok: false, error: String((e && e.message) || e) };
				} finally {
					R.pending = Math.max(0, R.pending - 1);
				}
			}, [applyInteractResult]);

			const runAction = useCallback(async (kind, opts) => {
				const R = box.current;
				return guardStageDemo(R.demo, async () => {
					const spec = stageActionSpec(kind, opts);
					if (!spec) return { ok: false, message: "未知动作：" + kind };
					try {
						const r = await api(spec.path, { method: "POST", body: JSON.stringify(spec.body) }, { allowNotOk: true });
						const out = stageActionMessage(kind, spec, r);
						if (out.ok && kind === "dryrun") setWorld((prev) => stageMergeLive(prev, { stats: { dryRun: !!(opts && opts.dryRun) } }));
						if (spec.reload) await reload();
						return { ok: out.ok, message: out.message, data: r, kind: kind };
					} catch (e) {
						return { ok: false, message: String((e && e.message) || e), kind: kind };
					}
				});
			}, [reload]);

			const loadQqQr = useCallback(async () => {
				if (box.current.demo) return { ok: true, exists: false, demo: true };
				try { return await api("/qq/qrcode", undefined, { allowNotOk: true }); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
			}, []);

			const loadFlags = useCallback(async () => {
				if (box.current.demo) return { freedomOn: true };
				try {
					const r = await api("/config", undefined, { allowNotOk: true });
					return { freedomOn: !!(r && r.config && r.config.freedom && r.config.freedom.enabled) };
				} catch { return { freedomOn: null }; }
			}, []);

			const source = demo ? demoWorld : world;
			const model = deriveStageModel(source, demo);
			const holdActive = hold && hold.until > Date.now();
			return {
				model: model, loading: loading && !demo, error: demo ? "" : error, link: demo ? "demo" : link,
				demo: demo, setDemo: setDemo,
				activeEmotion: holdActive ? hold.emotion : model.mood.emotion,
				holdUntilMs: holdActive ? hold.until : 0,
				fx: fx, interact: interact, runAction: runAction, reload: reload, loadQqQr: loadQqQr, loadFlags: loadFlags,
			};
		}

		__test.STAGE_DEMO_SNAPSHOT = STAGE_DEMO_SNAPSHOT;
		__test.STAGE_CHANNELS = STAGE_CHANNELS;
		__test.STAGE_EMOTIONS = STAGE_EMOTIONS;
		__test.guardStageDemo = guardStageDemo;
		__test.emotionPalette = emotionPalette;
		__test.deriveStageModel = deriveStageModel;
		__test.stageSimulateInteract = stageSimulateInteract;
		__test.stageHourInfo = stageHourInfo;
		__test.stageMergeLive = stageMergeLive;
		__test.stageApplyInteract = stageApplyInteract;
		__test.stageDemoWorld = stageDemoWorld;
		__test.stageRelTime = stageRelTime;

		// ===== Sanctuary Canvas Engine & Hydro-Acoustic Synth =====
		// 60fps 液态玻璃栖境画布（焦澈水面 / 焦散 / 光柱 / 4 条 IK 锦鲤 / 涟漪 / 浮游生物 / 160 槽零 GC 粒子池）
		// + 纯 WebAudio 水声合成器（零音频文件，默认静音，用户点击后才懒创建 AudioContext，总增益 ≤ 0.10）。
		// 引擎是不依赖 React 的纯工厂（createSanctuaryEngine），所有浏览器全局均守卫，Node 测试桩下安全。

		const SANC_PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
		const SANC_POOL = 160;
		const SANC_COMETS = 6;
		const SANC_RIPPLES = 14;
		const SANC_MOTES = 42;
		const SANC_JOINTS = 10;
		const SANC_IK_LIMIT = 0.38;
		const SANC_WAKE_STEP = 28;
		const SANC_BODY = [0.5, 0.86, 1, 0.92, 0.78, 0.62, 0.46, 0.32, 0.2, 0.1];
		const SANC_KOI_LIGHT = [
			{ body: "#fff3ea", patch: "#ef5b3b", fin: "rgba(255,140,110,0.55)" },
			{ body: "#e3f5ec", patch: "#2f9e80", fin: "rgba(80,190,160,0.55)" },
			{ body: "#fff1cf", patch: "#e7a316", fin: "rgba(240,190,70,0.55)" },
			{ body: "#f3f4f7", patch: "#2c3441", fin: "rgba(90,100,120,0.5)" },
		];
		const SANC_KOI_DARK = [186, 262, 318, 152];
		const SANC_WATER = {
			light: { top: "#f3f8fc", bottom: "#e0eef9" },
			dark: { top: "#060b16", bottom: "#0e1d36" },
		};

		// ── 水声合成器 ───────────────────────────────────────────────────────────
		function createHydroSynth() {
			let ctx = null;
			let master = null;
			let on = false;

			const ctor = () => {
				if (typeof AudioContext !== "undefined") return AudioContext;
				if (typeof window !== "undefined" && window.webkitAudioContext) return window.webkitAudioContext;
				return null;
			};
			const ensure = () => {
				if (ctx) return ctx;
				const C = ctor();
				if (!C) return null;
				try {
					ctx = new C();
					master = ctx.createGain();
					master.gain.value = 0.1;
					master.connect(ctx.destination);
				} catch {
					ctx = null;
					master = null;
				}
				return ctx;
			};
			const ready = () => {
				if (!on) return null;
				const c = ensure();
				if (!c || !master) return null;
				if (c.state === "suspended" && typeof c.resume === "function") {
					try { c.resume(); } catch {}
				}
				return c;
			};
			// 单音：osc → 包络增益 → 主增益；f1 不同于 f0 时做指数滑音。
			const tone = (c, type, f0, f1, dur, peak, delay, dest) => {
				const t = c.currentTime + (delay || 0);
				const osc = c.createOscillator();
				const g = c.createGain();
				osc.type = type;
				osc.frequency.setValueAtTime(f0, t);
				if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
				g.gain.setValueAtTime(0.0001, t);
				g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + Math.min(0.012, dur * 0.3));
				g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
				osc.connect(g);
				g.connect(dest || master);
				osc.start(t);
				osc.stop(t + dur + 0.04);
			};
			const guard = (fn) => () => {
				try {
					const c = ready();
					if (c) fn(c);
				} catch {}
			};

			return {
				supported: () => ctor() !== null,
				isEnabled: () => on,
				setEnabled(v) {
					on = !!v;
					if (on) return !!ready();
					return false;
				},
				droplet: guard((c) => {
					tone(c, "sine", 420, 1180, 0.055, 0.9);
					const bp = c.createBiquadFilter();
					bp.type = "bandpass";
					bp.frequency.value = 1180;
					bp.Q.value = 9;
					bp.connect(master);
					tone(c, "sine", 1180, 1180, 0.16, 0.3, 0.03, bp);
				}),
				chime(step) {
					const n = Math.floor(Number(step) || 0);
					const f = SANC_PENTATONIC[((n % SANC_PENTATONIC.length) + SANC_PENTATONIC.length) % SANC_PENTATONIC.length];
					guard((c) => {
						tone(c, "triangle", f, f, 0.9, 0.55);
						tone(c, "sine", f * 2, f * 2, 0.5, 0.18, 0.004);
						tone(c, "sine", f * 3.01, f * 3.01, 0.22, 0.06, 0.008);
					})();
				},
				purr: guard((c) => {
					const t = c.currentTime;
					const env = c.createGain();
					const lp = c.createBiquadFilter();
					lp.type = "lowpass";
					lp.frequency.value = 280;
					env.gain.setValueAtTime(0.0001, t);
					env.gain.linearRampToValueAtTime(0.8, t + 0.12);
					env.gain.linearRampToValueAtTime(0.0001, t + 0.9);
					const lfo = c.createOscillator();
					const lfoGain = c.createGain();
					lfo.frequency.value = 22;
					lfoGain.gain.value = 0.3;
					lfo.connect(lfoGain);
					lfoGain.connect(env.gain);
					const freqs = [92, 94.5];
					for (let i = 0; i < freqs.length; i++) {
						const o = c.createOscillator();
						o.type = "triangle";
						o.frequency.value = freqs[i];
						o.connect(lp);
						o.start(t);
						o.stop(t + 0.95);
					}
					lp.connect(env);
					env.connect(master);
					lfo.start(t);
					lfo.stop(t + 0.95);
				}),
				pop: guard((c) => { tone(c, "sine", 300, 900, 0.018, 0.6); }),
				destroy() {
					on = false;
					if (ctx && typeof ctx.close === "function") {
						try { ctx.close(); } catch {}
					}
					ctx = null;
					master = null;
				},
			};
		}

		// ── 主题与数学小工具 ─────────────────────────────────────────────────────
		function stageIsDark() {
			try {
				if (typeof document !== "undefined" && document.documentElement) {
					const root = document.documentElement;
					const attr = typeof root.getAttribute === "function" ? root.getAttribute("data-theme") : "";
					if (attr === "dark") return true;
					if (attr === "light") return false;
					if (root.classList && typeof root.classList.contains === "function") {
						if (root.classList.contains("dark")) return true;
						if (root.classList.contains("light")) return false;
					}
				}
				if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
					const mq = window.matchMedia("(prefers-color-scheme: dark)");
					return !!(mq && mq.matches);
				}
			} catch {}
			return false;
		}

		function sancRng(seed) {
			let s = (seed >>> 0) || 1;
			return () => {
				s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
				return s / 4294967296;
			};
		}

		function sancAngDiff(a, b) {
			let d = a - b;
			while (d > Math.PI) d -= Math.PI * 2;
			while (d < -Math.PI) d += Math.PI * 2;
			return d;
		}

		function sancHeart(c, x, y, s) {
			c.beginPath();
			c.moveTo(x, y + s * 0.35);
			c.bezierCurveTo(x - s * 1.1, y - s * 0.35, x - s * 0.55, y - s * 1.05, x, y - s * 0.45);
			c.bezierCurveTo(x + s * 0.55, y - s * 1.05, x + s * 1.1, y - s * 0.35, x, y + s * 0.35);
			c.closePath();
		}

		function sancEase(u) {
			return 1 - Math.pow(1 - clampNum(u, 0, 1), 3);
		}

		function sancBack(u) {
			const k = 1.70158;
			const x = clampNum(u, 0, 1) - 1;
			return 1 + (k + 1) * x * x * x + k * x * x;
		}

		// ── 引擎 ─────────────────────────────────────────────────────────────────
		function createSanctuaryEngine(canvas, opts) {
			const o = opts && typeof opts === "object" ? opts : {};
			let ctx = null;
			try { ctx = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null; } catch { ctx = null; }
			if (!ctx) return null;

			let off = null;
			let offCtx = null;
			try {
				if (typeof document !== "undefined" && typeof document.createElement === "function") {
					off = document.createElement("canvas");
					off.width = 256;
					off.height = 144;
					offCtx = off && typeof off.getContext === "function" ? off.getContext("2d") : null;
					if (!offCtx) off = null;
				}
			} catch { off = null; offCtx = null; }

			const S = {
				w: 0, h: 0, dpr: 1, dark: !!o.dark, reduced: !!o.reduced,
				running: false, raf: 0, t: 0, last: 0, frame: 0, quality: 2, dtAvg: 16, slow: 0, fast: 0, destroyed: false,
				pal: emotionPalette("neutral"), target: emotionPalette("neutral"), hue: 208, sat: 64, lig: 62,
				px: -999, py: -999, pActive: false, wx: -999, wy: -999,
			};
			let bgGrad = null;
			const rng = sancRng(20261209);

			const rip = [];
			for (let i = 0; i < SANC_RIPPLES; i++) rip.push({ on: false, x: 0, y: 0, t: 0, str: 1, big: false });
			const pool = [];
			for (let i = 0; i < SANC_POOL; i++) {
				pool.push({ on: false, kind: "", x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 1, rot: 0, vr: 0, hue: 0, p1: 0, tx: 0, ty: 0, ang: 0, r0: 0 });
			}
			let poolCursor = 0;
			const comets = [];
			for (let i = 0; i < SANC_COMETS; i++) {
				const trail = [];
				for (let k = 0; k < 14; k++) trail.push({ x: 0, y: 0 });
				comets.push({ on: false, fx: 0, fy: 0, tx: 0, ty: 0, cx: 0, cy: 0, t: 0, dur: 0.78, color: "#fff", head: 0, trail: trail, count: 0 });
			}

			const motes = [];
			for (let i = 0; i < SANC_MOTES; i++) {
				motes.push({ bx: rng(), by: rng(), amp: 6 + rng() * 22, sp: 0.15 + rng() * 0.35, ph: rng() * 6.28, r: 1 + rng() * 1.9, dx: 0, dy: 0 });
			}
			const shafts = [];
			for (let i = 0; i < 5; i++) {
				shafts.push({ x: 0.1 + i * 0.2 + (rng() - 0.5) * 0.06, wid: 0.05 + rng() * 0.05, ph: rng() * 6.28, sp: 0.12 + rng() * 0.12, a: 0.5 + rng() * 0.5 });
			}
			const koi = [];
			for (let i = 0; i < 4; i++) {
				const spine = [];
				for (let j = 0; j < SANC_JOINTS; j++) spine.push({ x: 0, y: 0 });
				koi.push({
					depth: [0.62, 0.78, 0.9, 1][i], spine: spine, hd: rng() * 6.28, hx: 0, hy: 0, tx: 0, ty: 0, wander: 0,
					ph: i * 1.7, speed: 34 + i * 6, scatter: 0, seg: 12, placed: false, ang: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
				});
			}

			const rebuildBg = () => {
				const pal = S.dark ? SANC_WATER.dark : SANC_WATER.light;
				try {
					bgGrad = ctx.createLinearGradient(0, 0, 0, Math.max(1, S.h));
					bgGrad.addColorStop(0, pal.top);
					bgGrad.addColorStop(1, pal.bottom);
				} catch { bgGrad = null; }
			};

			const placeKoi = (k, idx) => {
				const minDim = Math.min(S.w, S.h);
				k.seg = clampNum(minDim * 0.03, 9, 22) * (0.78 + k.depth * 0.42);
				k.hx = S.w * (0.2 + 0.2 * idx + rng() * 0.1);
				k.hy = S.h * (0.25 + 0.5 * rng());
				for (let j = 0; j < SANC_JOINTS; j++) {
					k.spine[j].x = k.hx - Math.cos(k.hd) * k.seg * j;
					k.spine[j].y = k.hy - Math.sin(k.hd) * k.seg * j;
				}
				k.tx = k.hx; k.ty = k.hy; k.wander = 0; k.placed = true;
			};

			const spawn = (kind) => {
				for (let n = 0; n < SANC_POOL; n++) {
					poolCursor = (poolCursor + 1) % SANC_POOL;
					const p = pool[poolCursor];
					if (!p.on) {
						p.on = true; p.kind = kind; p.life = 0; p.max = 1; p.vx = 0; p.vy = 0; p.size = 1; p.rot = 0; p.vr = 0;
						p.hue = S.pal.h; p.p1 = rng() * 6.28; p.tx = 0; p.ty = 0; p.ang = 0; p.r0 = 0;
						return p;
					}
				}
				return null;
			};

			const addRipple = (x, y, str, big) => {
				let slot = null;
				for (let i = 0; i < rip.length; i++) {
					if (!rip[i].on) { slot = rip[i]; break; }
				}
				if (!slot) {
					slot = rip[0];
					for (let i = 1; i < rip.length; i++) if (rip[i].t > slot.t) slot = rip[i];
				}
				slot.on = true; slot.x = x; slot.y = y; slot.t = 0; slot.str = clampNum(str == null ? 1 : str, 0.1, 1.5); slot.big = !!big;
			};

			const scatter = (x, y) => {
				for (let i = 0; i < koi.length; i++) {
					const k = koi[i];
					const dx = k.hx - x;
					const dy = k.hy - y;
					const d = Math.sqrt(dx * dx + dy * dy);
					if (d < 260) {
						const a = Math.atan2(dy, dx) + (rng() - 0.5) * 0.6;
						k.scatter = 1;
						k.tx = clampNum(k.hx + Math.cos(a) * 320, 30, S.w - 30);
						k.ty = clampNum(k.hy + Math.sin(a) * 320, 30, S.h - 30);
						k.wander = 1.4;
					}
				}
			};

			const burst = (fx, x, y) => {
				const px = Number.isFinite(Number(x)) ? Number(x) : S.w * 0.5;
				const py = Number.isFinite(Number(y)) ? Number(y) : S.h * 0.45;
				const kind = String(fx || "spark");
				if (kind === "hearts") {
					for (let i = 0; i < 7; i++) {
						const p = spawn("heart");
						if (!p) break;
						p.x = px + (rng() - 0.5) * 70; p.y = py + (rng() - 0.5) * 24; p.vx = (rng() - 0.5) * 26; p.vy = -(46 + rng() * 52);
						p.max = 1.5 + rng() * 0.9; p.size = 5 + rng() * 5; p.hue = 336 + rng() * 22;
					}
					for (let i = 0; i < 6; i++) {
						const p = spawn("bubble");
						if (!p) break;
						p.x = px + (rng() - 0.5) * 90; p.y = py + (rng() - 0.5) * 30; p.vx = (rng() - 0.5) * 18; p.vy = -(24 + rng() * 40);
						p.max = 1.8 + rng() * 1.1; p.size = 3 + rng() * 5;
					}
					addRipple(px, py, 0.7, false);
				} else if (kind === "crumbs") {
					for (let i = 0; i < 14; i++) {
						const p = spawn("crumb");
						if (!p) break;
						p.tx = px; p.ty = py; p.ang = rng() * 6.28; p.r0 = 80 + rng() * 70; p.vr = (rng() > 0.5 ? 1 : -1) * (2.4 + rng() * 2);
						p.max = 0.9 + rng() * 0.6; p.size = 2 + rng() * 2.2; p.hue = 38 + rng() * 14; p.x = px; p.y = py;
					}
					addRipple(px, py, 0.55, false);
				} else if (kind === "notes") {
					for (let i = 0; i < 5; i++) {
						const p = spawn("note");
						if (!p) break;
						p.x = px + (rng() - 0.5) * 80; p.y = py + (rng() - 0.5) * 20; p.vx = (rng() - 0.5) * 22; p.vy = -(36 + rng() * 40);
						p.max = 1.6 + rng() * 0.8; p.size = 12 + rng() * 6; p.hue = 190 + rng() * 80; p.rot = i % 2;
					}
					for (let i = 0; i < 2; i++) {
						const p = spawn("ring");
						if (!p) break;
						p.x = px; p.y = py; p.r0 = 70 + i * 34; p.max = 0.9 + i * 0.25; p.hue = 200;
					}
				} else if (kind === "zzz") {
					for (let i = 0; i < 6; i++) {
						const p = spawn("fly");
						if (!p) break;
						p.x = px + (rng() - 0.5) * 120; p.y = py + (rng() - 0.5) * 60; p.vx = (rng() - 0.5) * 8; p.vy = -(6 + rng() * 12);
						p.max = 2.6 + rng() * 1.6; p.size = 1.8 + rng() * 1.8; p.hue = 56 + rng() * 40;
					}
				} else if (kind === "shake") {
					for (let i = 0; i < 12; i++) {
						const p = spawn("ember");
						if (!p) break;
						const a = (i / 12) * 6.28 + rng() * 0.4;
						const sp = 110 + rng() * 140;
						p.x = px; p.y = py; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp - 60; p.max = 0.7 + rng() * 0.4; p.size = 2 + rng() * 2; p.hue = 24 + rng() * 22;
					}
					const r = spawn("ring");
					if (r) { r.x = px; r.y = py; r.r0 = 96; r.max = 0.5; r.hue = 18; }
					addRipple(px, py, 1, true);
				} else {
					for (let i = 0; i < 8; i++) {
						const p = spawn("star");
						if (!p) break;
						p.tx = px; p.ty = py; p.ang = (i / 8) * 6.28 + rng() * 0.3; p.r0 = 46 + rng() * 40; p.vr = (rng() - 0.5) * 6; p.max = 0.7 + rng() * 0.35; p.size = 4 + rng() * 3; p.hue = S.pal.h + (rng() - 0.5) * 40;
					}
					const r = spawn("ring");
					if (r) { r.x = px; r.y = py; r.r0 = 74; r.max = 0.6; r.hue = S.pal.h; }
					addRipple(px, py, 0.8, false);
				}
			};

			const comet = (fx, fy, tx, ty, color, onArrive) => {
				let c = null;
				for (let i = 0; i < comets.length; i++) {
					if (!comets[i].on) { c = comets[i]; break; }
				}
				if (!c) return false;
				c.on = true; c.fx = fx; c.fy = fy; c.tx = tx; c.ty = ty; c.t = 0; c.count = 0; c.head = 0; c.color = color || "#9ae7ff";
				c.dur = clampNum(0.5 + Math.hypot(tx - fx, ty - fy) / 900, 0.55, 1.1);
				c.cx = (fx + tx) / 2 + (ty - fy) * 0.22; c.cy = Math.min(fy, ty) - 60 - Math.abs(tx - fx) * 0.1;
				c.arrive = typeof onArrive === "function" ? onArrive : null;
				return true;
			};

			// ── 更新 ──
			const updateKoi = (dt) => {
				const bound = 40;
				for (let i = 0; i < koi.length; i++) {
					const k = koi[i];
					if (!k.placed) placeKoi(k, i);
					k.wander -= dt;
					k.scatter = Math.max(0, k.scatter - dt * 0.7);
					if (k.wander <= 0) {
						k.wander = 2.2 + rng() * 3.2;
						// 游点避开中央容器区（最多重抽 4 次），免得锦鲤老在说明文字和通道弧线上巡游
						for (let tries = 0; tries < 4; tries++) {
							k.tx = S.w * (0.08 + rng() * 0.84);
							k.ty = S.h * (0.1 + rng() * 0.8);
							if (koiShield(k.tx, k.ty) >= 1) break;
						}
					}
					let tx = k.tx;
					let ty = k.ty;
					if (S.pActive && i % 2 === 0) {
						const dx = S.px - k.hx;
						const dy = S.py - k.hy;
						if (dx * dx + dy * dy < 300 * 300 && k.scatter < 0.05) {
							const a = S.t * 0.6 + k.ph;
							tx = S.px + Math.cos(a) * 92;
							ty = S.py + Math.sin(a) * 70;
						}
					}
					const desired = Math.atan2(ty - k.hy, tx - k.hx);
					const turn = (1.05 + k.scatter * 2.4) * dt;
					k.hd += clampNum(sancAngDiff(desired, k.hd), -turn, turn);
					const sp = k.speed * (1 + k.scatter * 2.6) * (0.75 + k.depth * 0.35);
					k.hx = clampNum(k.hx + Math.cos(k.hd) * sp * dt, -bound, S.w + bound);
					k.hy = clampNum(k.hy + Math.sin(k.hd) * sp * dt, -bound, S.h + bound);
					if (k.hx <= -bound + 1 || k.hx >= S.w + bound - 1 || k.hy <= -bound + 1 || k.hy >= S.h + bound - 1) {
						k.tx = S.w * 0.5; k.ty = S.h * 0.5; k.wander = 2;
					}
					const sway = Math.sin(S.t * 2.4 + k.ph) * 0.1;
					k.spine[0].x = k.hx; k.spine[0].y = k.hy;
					let prev = k.hd + sway;
					for (let j = 1; j < SANC_JOINTS; j++) {
						const a = k.spine[j - 1];
						const b = k.spine[j];
						let ang = Math.atan2(a.y - b.y, a.x - b.x);
						ang = prev + clampNum(sancAngDiff(ang, prev), -SANC_IK_LIMIT, SANC_IK_LIMIT);
						k.ang[j] = ang;
						b.x = a.x - Math.cos(ang) * k.seg;
						b.y = a.y - Math.sin(ang) * k.seg;
						prev = ang;
					}
					k.ang[0] = k.hd + sway;
				}
			};

			const updateParticles = (dt) => {
				for (let i = 0; i < SANC_POOL; i++) {
					const p = pool[i];
					if (!p.on) continue;
					p.life += dt;
					const u = p.life / p.max;
					if (u >= 1) {
						p.on = false;
						if (p.kind === "crumb") {
							const b = spawn("bubble");
							if (b) { b.x = p.x; b.y = p.y; b.vx = (rng() - 0.5) * 16; b.vy = -(18 + rng() * 22); b.max = 1.1; b.size = 2.5 + rng() * 3; }
						}
						continue;
					}
					if (p.kind === "crumb") {
						const rad = p.r0 * Math.pow(1 - u, 1.4);
						p.ang += p.vr * dt * (1 + u * 2);
						p.x = p.tx + Math.cos(p.ang) * rad;
						p.y = p.ty + Math.sin(p.ang) * rad * 0.8;
					} else if (p.kind === "star") {
						const dist = sancBack(u) * p.r0;
						p.x = p.tx + Math.cos(p.ang) * dist;
						p.y = p.ty + Math.sin(p.ang) * dist;
						p.rot += p.vr * dt;
					} else if (p.kind === "ring") {
						p.size = p.r0 * sancEase(u);
					} else if (p.kind === "ember") {
						p.vy += 420 * dt;
						p.x += p.vx * dt; p.y += p.vy * dt;
					} else if (p.kind === "fly") {
						p.x += (p.vx + Math.sin(p.life * 1.3 + p.p1) * 9) * dt; p.y += p.vy * dt;
					} else {
						p.x += (p.vx + Math.sin(p.life * 3 + p.p1) * 14) * dt; p.y += p.vy * dt;
						p.vy *= 1 - 0.28 * dt;
					}
				}
			};

			const updateComets = (dt) => {
				for (let i = 0; i < comets.length; i++) {
					const c = comets[i];
					if (!c.on) continue;
					c.t += dt;
					const u = clampNum(c.t / c.dur, 0, 1);
					const e = u * u * (3 - 2 * u);
					const x = (1 - e) * (1 - e) * c.fx + 2 * (1 - e) * e * c.cx + e * e * c.tx;
					const y = (1 - e) * (1 - e) * c.fy + 2 * (1 - e) * e * c.cy + e * e * c.ty;
					c.trail[c.head].x = x; c.trail[c.head].y = y;
					c.head = (c.head + 1) % c.trail.length;
					c.count = Math.min(c.trail.length, c.count + 1);
					if (u >= 1) {
						c.on = false;
						addRipple(c.tx, c.ty, 1, false);
						burst("spark", c.tx, c.ty);
						if (c.arrive) { try { c.arrive(c); } catch {} }
						if (typeof o.onArrive === "function") { try { o.onArrive(c); } catch {} }
					}
				}
			};

			const updateRipples = (dt) => {
				for (let i = 0; i < rip.length; i++) {
					const r = rip[i];
					if (!r.on) continue;
					r.t += dt;
					if (r.t > 1.7) r.on = false;
				}
			};

			// ── 绘制 ──
			const hsla = (h, s, l, a) => "hsla(" + Math.round(h) + "," + Math.round(s) + "%," + Math.round(l) + "%," + (Math.round(a * 1000) / 1000) + ")";

			const drawWater = () => {
				ctx.globalCompositeOperation = "source-over";
				ctx.globalAlpha = 1;
				ctx.fillStyle = bgGrad || (S.dark ? SANC_WATER.dark.top : SANC_WATER.light.top);
				ctx.fillRect(0, 0, S.w, S.h);
				try {
					const g = ctx.createRadialGradient(S.w * 0.5, S.h * 0.46, 10, S.w * 0.5, S.h * 0.46, Math.max(S.w, S.h) * 0.62);
					g.addColorStop(0, hsla(S.hue, S.sat, S.dark ? 46 : 78, S.dark ? 0.2 : 0.3));
					g.addColorStop(1, hsla(S.hue, S.sat, S.dark ? 30 : 90, 0));
					ctx.fillStyle = g;
					ctx.fillRect(0, 0, S.w, S.h);
				} catch {}
			};

			const drawShafts = (still) => {
				ctx.globalCompositeOperation = S.dark ? "lighter" : "soft-light";
				const bot = S.h * 0.96;
				for (let i = 0; i < shafts.length; i++) {
					const s = shafts[i];
					const sway = still ? 0 : Math.sin(S.t * s.sp + s.ph) * S.w * 0.04;
					const cx = S.w * s.x + sway;
					const wTop = S.w * s.wid * 0.55;
					const wBot = S.w * s.wid * 1.6;
					const dx = S.h * 0.22 + sway * 0.5;
					try {
						const g = ctx.createLinearGradient(cx, 0, cx + dx, bot);
						g.addColorStop(0, hsla(S.hue + (i - 2) * 8, S.sat, S.dark ? 62 : 72, (S.dark ? 0.2 : 0.55) * s.a));
						g.addColorStop(1, hsla(S.hue, S.sat, S.dark ? 50 : 70, 0));
						ctx.fillStyle = g;
					} catch { ctx.fillStyle = hsla(S.hue, S.sat, 60, 0.05); }
					ctx.beginPath();
					ctx.moveTo(cx - wTop, 0);
					ctx.lineTo(cx + wTop, 0);
					ctx.lineTo(cx + dx + wBot, bot);
					ctx.lineTo(cx + dx - wBot, bot);
					ctx.closePath();
					ctx.fill();
				}
				ctx.globalCompositeOperation = "source-over";
			};

			const redrawCaustics = () => {
				if (!off || !offCtx) return;
				const c = offCtx;
				c.setTransform(1, 0, 0, 1, 0, 0);
				c.globalCompositeOperation = "source-over";
				c.clearRect(0, 0, 256, 144);
				c.globalCompositeOperation = S.dark ? "lighter" : "source-over";
				c.lineCap = "round";
				const t = S.t;
				for (let i = 0; i < 16; i++) {
					const y0 = ((i + 0.5) / 16) * 144;
					const gold = i % 5 === 0;
					const hue = gold ? 44 : S.hue + (i % 4) * 14 - 14;
					c.strokeStyle = S.dark ? hsla(hue, 90, 66, 0.42) : hsla(gold ? 42 : 178 + (i % 3) * 6, 62, gold ? 58 : 52, 0.5);
					c.lineWidth = 0.9 + (i % 3) * 0.55;
					c.beginPath();
					c.moveTo(-10, y0 + Math.sin(t * 0.5 + i) * 10);
					c.quadraticCurveTo(128 + Math.sin(t * 0.7 + i * 1.3) * 60, y0 + Math.sin(t * 0.9 + i * 0.8) * 18, 266, y0 + Math.cos(t * 0.6 + i * 1.7) * 10);
					c.stroke();
				}
				for (let j = 0; j < 9; j++) {
					const x = 128 + Math.sin(t * 0.4 + j * 2.1) * 100;
					const y = 72 + Math.cos(t * 0.5 + j * 1.7) * 50;
					try {
						const g = c.createRadialGradient(x, y, 0, x, y, 9);
						g.addColorStop(0, S.dark ? hsla(S.hue + 20, 100, 78, 0.55) : hsla(176, 70, 58, 0.5));
						g.addColorStop(1, S.dark ? hsla(S.hue, 100, 60, 0) : hsla(176, 70, 58, 0));
						c.fillStyle = g;
						c.beginPath();
						c.arc(x, y, 9, 0, 6.2832);
						c.fill();
					} catch {}
				}
				c.globalCompositeOperation = "source-over";
			};

			const blitCaustics = () => {
				if (!off) return;
				ctx.globalCompositeOperation = S.dark ? "screen" : "multiply";
				ctx.globalAlpha = S.dark ? 0.62 : 0.55;
				try { ctx.drawImage(off, 0, 0, S.w, S.h); } catch {}
				ctx.globalAlpha = 1;
				ctx.globalCompositeOperation = "source-over";
			};

			const drawMotes = (still) => {
				const n = S.quality >= 2 ? SANC_MOTES : S.quality === 1 ? 28 : 16;
				ctx.globalCompositeOperation = S.dark ? "lighter" : "source-over";
				for (let i = 0; i < n; i++) {
					const m = motes[i];
					let x = m.bx * S.w + (still ? 0 : Math.sin(S.t * m.sp + m.ph) * m.amp);
					let y = m.by * S.h + (still ? 0 : Math.cos(S.t * m.sp * 0.8 + m.ph) * m.amp * 0.7);
					if (!still) {
						for (let r = 0; r < rip.length; r++) {
							const rp = rip[r];
							if (!rp.on) continue;
							const rad = sancEase(rp.t / 1.5) * (rp.big ? 260 : 190);
							const dx = x - rp.x;
							const dy = y - rp.y;
							const d = Math.sqrt(dx * dx + dy * dy) || 1;
							const gap = Math.abs(d - rad);
							if (gap < 18) {
								const push = (1 - gap / 18) * rp.str * 9 * Math.max(0, 1 - rp.t / 1.5);
								x += (dx / d) * push;
								y += (dy / d) * push;
							}
						}
					}
					const tw = 0.4 + 0.5 * (0.5 + 0.5 * Math.sin(S.t * 1.6 + m.ph * 3));
					ctx.fillStyle = S.dark ? hsla(S.hue + 24, 90, 76, tw * 0.8) : hsla(S.hue, 60, 100, tw * 0.9);
					ctx.beginPath();
					ctx.arc(x, y, m.r, 0, 6.2832);
					ctx.fill();
					if (!S.dark && m.r > 1.9) {
						ctx.strokeStyle = hsla(S.hue, 50, 60, 0.28);
						ctx.lineWidth = 0.7;
						ctx.stroke();
					}
				}
				ctx.globalCompositeOperation = "source-over";
			};

			const traceBody = (k, dx, dy) => {
				const sp = k.spine;
				const n = SANC_JOINTS;
				const half = k.seg * 0.62 * (0.72 + k.depth * 0.28);
				const L = [];
				const R = [];
				for (let i = 0; i < n; i++) {
					const a = sp[Math.max(0, i - 1)];
					const b = sp[Math.min(n - 1, i + 1)];
					let nx = -(b.y - a.y);
					let ny = b.x - a.x;
					const len = Math.sqrt(nx * nx + ny * ny) || 1;
					nx /= len; ny /= len;
					const wd = half * SANC_BODY[i];
					L.push({ x: sp[i].x + nx * wd + dx, y: sp[i].y + ny * wd + dy });
					R.push({ x: sp[i].x - nx * wd + dx, y: sp[i].y - ny * wd + dy });
				}
				const hx = sp[0].x + Math.cos(k.ang[0]) * k.seg * 0.55 + dx;
				const hy = sp[0].y + Math.sin(k.ang[0]) * k.seg * 0.55 + dy;
				ctx.beginPath();
				ctx.moveTo(hx, hy);
				for (let i = 0; i < n - 1; i++) {
					ctx.quadraticCurveTo(L[i].x, L[i].y, (L[i].x + L[i + 1].x) / 2, (L[i].y + L[i + 1].y) / 2);
				}
				ctx.lineTo(L[n - 1].x, L[n - 1].y);
				ctx.lineTo(R[n - 1].x, R[n - 1].y);
				for (let i = n - 2; i >= 0; i--) {
					ctx.quadraticCurveTo(R[i + 1].x, R[i + 1].y, (R[i].x + R[i + 1].x) / 2, (R[i].y + R[i + 1].y) / 2);
				}
				ctx.quadraticCurveTo(R[0].x, R[0].y, hx, hy);
				ctx.closePath();
			};

			// 中央容器 / 通道弧线所在的椭圆：>=1 表示在区外；区内越靠中心越小（0.25 起），用来淡化经过的锦鲤
			const koiShield = (x, y) => {
				const dx = (x - S.w * 0.5) / Math.max(1, S.w * 0.22);
				const dy = (y - S.h * 0.5) / Math.max(1, S.h * 0.34);
				const d2 = dx * dx + dy * dy;
				return d2 >= 1 ? 1 : 0.25 + 0.75 * d2;
			};

			const drawKoi = (k, idx) => {
				const sp = k.spine;
				const mid = sp[Math.min(3, SANC_JOINTS - 1)];
				const alpha = (0.55 + k.depth * 0.4) * (S.dark ? 1 : 0.8) * koiShield(mid.x, mid.y);
				const last = sp[SANC_JOINTS - 1];
				const tailAng = k.ang[SANC_JOINTS - 1] + Math.PI;
				const fl = k.seg * (2.4 + k.depth * 0.5);
				const sway = Math.sin(S.t * 3 + k.ph) * 0.38;
				const leaderHue = idx === 0 ? S.hue : SANC_KOI_DARK[idx];

				// 柔影（仅浅色 / 高质量档）
				if (!S.dark && S.quality >= 1) {
					ctx.globalAlpha = 0.1 * k.depth * koiShield(mid.x, mid.y);
					ctx.fillStyle = "#2a6a82";
					traceBody(k, 7 * k.depth, 11 * k.depth);
					ctx.fill();
				}
				ctx.globalAlpha = alpha;
				const pal = SANC_KOI_LIGHT[idx % SANC_KOI_LIGHT.length];

				// 尾鳍（分叉飘带）
				ctx.beginPath();
				ctx.moveTo(last.x, last.y);
				ctx.quadraticCurveTo(last.x + Math.cos(tailAng + sway + 0.28) * fl * 0.9, last.y + Math.sin(tailAng + sway + 0.28) * fl * 0.9, last.x + Math.cos(tailAng + sway + 0.62) * fl, last.y + Math.sin(tailAng + sway + 0.62) * fl);
				ctx.quadraticCurveTo(last.x + Math.cos(tailAng + sway + 0.2) * fl * 0.5, last.y + Math.sin(tailAng + sway + 0.2) * fl * 0.5, last.x + Math.cos(tailAng + sway * 0.6) * fl * 0.58, last.y + Math.sin(tailAng + sway * 0.6) * fl * 0.58);
				ctx.quadraticCurveTo(last.x + Math.cos(tailAng + sway - 0.2) * fl * 0.5, last.y + Math.sin(tailAng + sway - 0.2) * fl * 0.5, last.x + Math.cos(tailAng + sway - 0.62) * fl, last.y + Math.sin(tailAng + sway - 0.62) * fl);
				ctx.quadraticCurveTo(last.x + Math.cos(tailAng + sway - 0.28) * fl * 0.9, last.y + Math.sin(tailAng + sway - 0.28) * fl * 0.9, last.x, last.y);
				ctx.closePath();
				ctx.fillStyle = S.dark ? hsla(leaderHue, 90, 62, 0.16) : pal.fin;
				ctx.fill();

				// 胸鳍
				if (typeof ctx.ellipse === "function") {
					for (let side = -1; side <= 1; side += 2) {
						const j = sp[2];
						const flutter = Math.sin(S.t * 3.2 + k.ph + side) * 0.35;
						ctx.beginPath();
						ctx.ellipse(j.x + Math.cos(k.ang[2] + side * 1.5) * k.seg * 0.5, j.y + Math.sin(k.ang[2] + side * 1.5) * k.seg * 0.5, k.seg * 0.78, k.seg * 0.26, k.ang[2] + side * (0.9 + flutter), 0, 6.2832);
						ctx.fillStyle = S.dark ? hsla(leaderHue, 90, 62, 0.2) : pal.fin;
						ctx.fill();
					}
				}

				// 躯干
				traceBody(k, 0, 0);
				if (S.dark) {
					ctx.fillStyle = hsla(leaderHue, 90, 58, 0.16);
					ctx.fill();
					ctx.strokeStyle = hsla(leaderHue, 100, 72, 0.55);
					ctx.lineWidth = 1;
					ctx.stroke();
					if (S.quality >= 1) {
						for (let j = 1; j < SANC_JOINTS - 1; j++) {
							ctx.fillStyle = hsla(leaderHue + 24, 100, 76, 0.1);
							ctx.beginPath();
							ctx.arc(sp[j].x, sp[j].y, 6, 0, 6.2832);
							ctx.fill();
							ctx.fillStyle = hsla(leaderHue + 24, 100, 80, 0.9);
							ctx.beginPath();
							ctx.arc(sp[j].x, sp[j].y, 1.2 + (j % 3) * 0.5, 0, 6.2832);
							ctx.fill();
						}
					}
				} else {
					ctx.fillStyle = pal.body;
					ctx.fill();
					ctx.fillStyle = pal.patch;
					for (let j = 1; j < SANC_JOINTS - 2; j += 2) {
						ctx.beginPath();
						ctx.arc(sp[j].x, sp[j].y, k.seg * 0.3 * SANC_BODY[j] * 1.5, 0, 6.2832);
						ctx.fill();
					}
				}
				// 眼睛
				const ex = sp[0].x + Math.cos(k.ang[0] + 0.9) * k.seg * 0.32;
				const ey = sp[0].y + Math.sin(k.ang[0] + 0.9) * k.seg * 0.32;
				ctx.fillStyle = S.dark ? hsla(leaderHue, 100, 90, 0.95) : "#243044";
				ctx.beginPath();
				ctx.arc(ex, ey, Math.max(1, k.seg * 0.09), 0, 6.2832);
				ctx.fill();
			};

			const drawRipples = () => {
				ctx.globalCompositeOperation = S.dark ? "lighter" : "source-over";
				for (let i = 0; i < rip.length; i++) {
					const r = rip[i];
					if (!r.on) continue;
					for (let ring = 0; ring < 3; ring++) {
						const lt = r.t - ring * 0.09;
						if (lt <= 0) continue;
						const u = clampNum(lt / 1.4, 0, 1);
						const rad = sancEase(u) * (r.big ? 230 : 160) * (1 - ring * 0.18);
						const a = (1 - u) * 0.5 * r.str * (1 - ring * 0.22);
						ctx.strokeStyle = S.dark ? hsla(S.hue + 10, 100, 72, a) : "rgba(255,255,255," + (a * 1.4).toFixed(3) + ")";
						ctx.lineWidth = 1.6 - ring * 0.35;
						ctx.beginPath();
						if (typeof ctx.ellipse === "function") ctx.ellipse(r.x, r.y, rad, rad * 0.74, 0, 0, 6.2832);
						else ctx.arc(r.x, r.y, rad, 0, 6.2832);
						ctx.stroke();
						if (!S.dark && ring === 0) {
							ctx.strokeStyle = hsla(S.hue, 50, 50, a * 0.5);
							ctx.lineWidth = 0.7;
							ctx.stroke();
						}
					}
				}
				ctx.globalCompositeOperation = "source-over";
			};

			const drawParticles = () => {
				for (let i = 0; i < SANC_POOL; i++) {
					const p = pool[i];
					if (!p.on) continue;
					const u = p.life / p.max;
					const fade = Math.pow(1 - u, 1.1);
					ctx.globalCompositeOperation = S.dark || p.kind === "fly" || p.kind === "ember" ? "lighter" : "source-over";
					if (p.kind === "heart") {
						ctx.fillStyle = hsla(p.hue, 88, 64, fade * 0.92);
						sancHeart(ctx, p.x, p.y, p.size * (0.7 + 0.5 * sancEase(u * 3)));
						ctx.fill();
					} else if (p.kind === "bubble") {
						ctx.strokeStyle = hsla(S.hue + 20, 80, S.dark ? 80 : 58, fade * 0.7);
						ctx.lineWidth = 1;
						ctx.beginPath();
						ctx.arc(p.x, p.y, p.size, 0, 6.2832);
						ctx.stroke();
						ctx.fillStyle = "rgba(255,255,255," + (fade * 0.5).toFixed(3) + ")";
						ctx.beginPath();
						ctx.arc(p.x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.28, 0, 6.2832);
						ctx.fill();
					} else if (p.kind === "crumb") {
						ctx.fillStyle = hsla(p.hue, 92, 58, 0.5 + fade * 0.5);
						ctx.beginPath();
						ctx.arc(p.x, p.y, p.size, 0, 6.2832);
						ctx.fill();
					} else if (p.kind === "star") {
						ctx.fillStyle = hsla(p.hue, 96, 68, fade);
						ctx.beginPath();
						for (let a = 0; a < 8; a++) {
							const rr = a % 2 === 0 ? p.size : p.size * 0.38;
							const an = p.rot + (a / 8) * 6.2832;
							if (a === 0) ctx.moveTo(p.x + Math.cos(an) * rr, p.y + Math.sin(an) * rr);
							else ctx.lineTo(p.x + Math.cos(an) * rr, p.y + Math.sin(an) * rr);
						}
						ctx.closePath();
						ctx.fill();
					} else if (p.kind === "ring") {
						ctx.strokeStyle = hsla(p.hue, 92, S.dark ? 70 : 52, fade * 0.7);
						ctx.lineWidth = 2 * fade + 0.4;
						ctx.beginPath();
						ctx.arc(p.x, p.y, Math.max(0.5, p.size), 0, 6.2832);
						ctx.stroke();
					} else if (p.kind === "note") {
						ctx.fillStyle = hsla(p.hue, 80, S.dark ? 72 : 52, fade);
						ctx.font = "700 " + Math.round(p.size) + "px serif";
						ctx.fillText(p.rot ? "♫" : "♪", p.x, p.y);
					} else if (p.kind === "fly") {
						const tw = 0.5 + 0.5 * Math.sin(p.life * 5 + p.p1);
						ctx.fillStyle = hsla(p.hue, 96, 70, fade * (0.35 + tw * 0.65));
						ctx.beginPath();
						ctx.arc(p.x, p.y, p.size * (0.7 + tw * 0.5), 0, 6.2832);
						ctx.fill();
					} else if (p.kind === "ember") {
						ctx.fillStyle = hsla(p.hue, 96, 60, fade);
						ctx.beginPath();
						ctx.arc(p.x, p.y, p.size * fade + 0.4, 0, 6.2832);
						ctx.fill();
					}
				}
				ctx.globalCompositeOperation = "source-over";
			};

			const drawComets = () => {
				ctx.globalCompositeOperation = "lighter";
				for (let i = 0; i < comets.length; i++) {
					const c = comets[i];
					if (!c.on || !c.count) continue;
					for (let k = 0; k < c.count; k++) {
						const idx = (c.head - 1 - k + c.trail.length * 2) % c.trail.length;
						const f = 1 - k / c.trail.length;
						ctx.globalAlpha = f * f * 0.8;
						ctx.fillStyle = c.color;
						ctx.beginPath();
						ctx.arc(c.trail[idx].x, c.trail[idx].y, 1 + f * 4.6, 0, 6.2832);
						ctx.fill();
					}
				}
				ctx.globalAlpha = 1;
				ctx.globalCompositeOperation = "source-over";
			};

			const renderFrame = (still) => {
				ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
				drawWater();
				if (still) {
					redrawCaustics();
					drawShafts(true);
					blitCaustics();
					drawMotes(true);
					return;
				}
				drawShafts(false);
				const every = S.quality >= 2 ? 2 : 4;
				if (S.quality > 0 && S.frame % every === 0) redrawCaustics();
				if (S.quality > 0) blitCaustics();
				drawMotes(false);
				const order = koi.slice().sort((a, b) => a.depth - b.depth);
				const keep = S.quality === 0 ? 2 : koi.length;
				for (let i = 0; i < order.length && i < keep; i++) drawKoi(order[i], koi.indexOf(order[i]));
				ctx.globalAlpha = 1;
				drawRipples();
				drawParticles();
				drawComets();
			};

			const advance = (dtSec) => {
				const dt = clampNum(dtSec, 0, 0.1);
				S.t += dt;
				S.frame += 1;
				const k = 1 - Math.exp(-dt * 2.6);
				S.hue += (S.target.h - S.hue) * k;
				S.sat += (S.target.s - S.sat) * k;
				S.lig += (S.target.l - S.lig) * k;
				updateKoi(dt);
				updateParticles(dt);
				updateComets(dt);
				updateRipples(dt);
			};

			const govern = (dtMs) => {
				S.dtAvg = S.dtAvg * 0.9 + dtMs * 0.1;
				if (S.dtAvg > 22) {
					S.slow += 1;
					S.fast = 0;
					if (S.slow > 24 && S.quality > 0) { S.quality -= 1; S.slow = 0; S.dtAvg = 16; }
				} else {
					S.slow = Math.max(0, S.slow - 1);
					if (S.dtAvg < 15) {
						S.fast += 1;
						if (S.fast > 600 && S.quality < 2) { S.quality += 1; S.fast = 0; }
					}
				}
			};

			const hasRaf = () => typeof requestAnimationFrame === "function";
			const loop = (now) => {
				S.raf = 0;
				if (!S.running || S.destroyed) return;
				const t = Number(now) || (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
				const dtMs = S.last ? clampNum(t - S.last, 0, 100) : 16;
				S.last = t;
				govern(dtMs);
				advance(dtMs / 1000);
				renderFrame(false);
				if (S.running && hasRaf()) S.raf = requestAnimationFrame(loop);
			};

			const api = {
				resize(w, h, dpr) {
					S.w = Math.max(1, Math.round(Number(w) || 1));
					S.h = Math.max(1, Math.round(Number(h) || 1));
					S.dpr = clampNum(Number(dpr) || 1, 1, 1.5);
					canvas.width = Math.round(S.w * S.dpr);
					canvas.height = Math.round(S.h * S.dpr);
					rebuildBg();
					for (let i = 0; i < koi.length; i++) koi[i].placed = false;
					if (!S.running || S.reduced) renderFrame(true);
				},
				setDark(v) {
					const next = !!v;
					if (next === S.dark) return;
					S.dark = next;
					rebuildBg();
					if (!S.running || S.reduced) renderFrame(true);
				},
				setReduced(v) {
					S.reduced = !!v;
					if (S.reduced) { api.pause(); renderFrame(true); } else if (S.wantRun) api.start();
				},
				setEmotion(emotion) {
					S.target = emotionPalette(emotion);
					if (!S.running) {
						S.hue = S.target.h; S.sat = S.target.s; S.lig = S.target.l;
						if (S.w) renderFrame(true);
					}
				},
				pointer(x, y, active) {
					S.pActive = !!active;
					if (!active) return;
					S.px = x; S.py = y;
					const dx = x - S.wx;
					const dy = y - S.wy;
					if (dx * dx + dy * dy >= SANC_WAKE_STEP * SANC_WAKE_STEP) {
						S.wx = x; S.wy = y;
						addRipple(x, y, 0.32, false);
					}
				},
				splash(x, y) {
					addRipple(x, y, 1, false);
					addRipple(x, y, 0.6, true);
					scatter(x, y);
					for (let i = 0; i < 5; i++) {
						const p = spawn("bubble");
						if (!p) break;
						p.x = x + (rng() - 0.5) * 30; p.y = y + (rng() - 0.5) * 12; p.vx = (rng() - 0.5) * 36; p.vy = -(20 + rng() * 40); p.max = 1.2 + rng() * 0.8; p.size = 2 + rng() * 3;
					}
				},
				ripple: (x, y, strength) => addRipple(x, y, strength, false),
				burst: burst,
				comet: comet,
				scatter: scatter,
				start() {
					S.wantRun = true;
					if (S.running || S.destroyed || S.reduced || !hasRaf()) return;
					S.running = true;
					S.last = 0;
					S.raf = requestAnimationFrame(loop);
				},
				pause() {
					S.running = false;
					if (S.raf && typeof cancelAnimationFrame === "function") { try { cancelAnimationFrame(S.raf); } catch {} }
					S.raf = 0;
				},
				step(dtMs) {
					const d = clampNum(Number(dtMs) || 16, 1, 100);
					govern(d);
					advance(d / 1000);
					renderFrame(false);
				},
				still() { renderFrame(true); },
				stats() {
					let live = 0;
					for (let i = 0; i < SANC_POOL; i++) if (pool[i].on) live += 1;
					let rp = 0;
					for (let i = 0; i < rip.length; i++) if (rip[i].on) rp += 1;
					let cm = 0;
					for (let i = 0; i < comets.length; i++) if (comets[i].on) cm += 1;
					return { quality: S.quality, particles: live, ripples: rp, comets: cm, frames: S.frame, koi: koi.length, motes: motes.length, dark: S.dark, hue: Math.round(S.hue), dpr: S.dpr };
				},
				destroy() {
					S.destroyed = true;
					api.pause();
				},
			};
			return api;
		}

		// 画布组件：只负责生命周期（尺寸 / 主题 / 可见性 / 减弱动态）；所有绘制在引擎内，rAF 内零 DOM 读取。
		function SanctuaryCanvas(props) {
			const canvasRef = useRef(null);
			const arriveRef = useRef(null);
			const emotion = props && props.emotion ? props.emotion : "neutral";
			const apiRef = props && props.apiRef ? props.apiRef : null;
			arriveRef.current = props && typeof props.onArrive === "function" ? props.onArrive : null;

			useEffect(() => {
				const el = canvasRef.current;
				if (!el || typeof el.getContext !== "function") return undefined;
				const engine = createSanctuaryEngine(el, {
					dark: stageIsDark(),
					reduced: prefersReducedMotion(),
					onArrive: (c) => { if (arriveRef.current) arriveRef.current(c); },
				});
				if (!engine) return undefined;
				if (apiRef) apiRef.current = engine;
				engine.setEmotion(emotion);

				const measure = () => {
					try {
						const w = el.clientWidth || (el.parentNode && el.parentNode.clientWidth) || 0;
						const hh = el.clientHeight || (el.parentNode && el.parentNode.clientHeight) || 0;
						if (w > 0 && hh > 0) engine.resize(w, hh, typeof window !== "undefined" ? window.devicePixelRatio : 1);
					} catch {}
				};
				measure();
				engine.start();

				let ro = null;
				const onWinResize = () => measure();
				if (typeof ResizeObserver !== "undefined") {
					try { ro = new ResizeObserver(() => measure()); ro.observe(el); } catch { ro = null; }
				}
				if (!ro && typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("resize", onWinResize);

				let mo = null;
				const syncTheme = () => engine.setDark(stageIsDark());
				if (typeof MutationObserver !== "undefined" && typeof document !== "undefined" && document.documentElement) {
					try { mo = new MutationObserver(syncTheme); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] }); } catch { mo = null; }
				}
				let mqDark = null;
				let mqMotion = null;
				const onMotion = () => engine.setReduced(prefersReducedMotion());
				if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
					try {
						mqDark = window.matchMedia("(prefers-color-scheme: dark)");
						mqMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
						if (mqDark && typeof mqDark.addEventListener === "function") mqDark.addEventListener("change", syncTheme);
						if (mqMotion && typeof mqMotion.addEventListener === "function") mqMotion.addEventListener("change", onMotion);
					} catch {}
				}
				const onVis = () => {
					if (typeof document === "undefined") return;
					if (document.visibilityState === "hidden") engine.pause();
					else engine.start();
				};
				if (typeof document !== "undefined" && typeof document.addEventListener === "function") document.addEventListener("visibilitychange", onVis);

				return () => {
					engine.destroy();
					if (apiRef && apiRef.current === engine) apiRef.current = null;
					if (ro) { try { ro.disconnect(); } catch {} }
					else if (typeof window !== "undefined" && typeof window.removeEventListener === "function") window.removeEventListener("resize", onWinResize);
					if (mo) { try { mo.disconnect(); } catch {} }
					try {
						if (mqDark && typeof mqDark.removeEventListener === "function") mqDark.removeEventListener("change", syncTheme);
						if (mqMotion && typeof mqMotion.removeEventListener === "function") mqMotion.removeEventListener("change", onMotion);
					} catch {}
					if (typeof document !== "undefined" && typeof document.removeEventListener === "function") document.removeEventListener("visibilitychange", onVis);
				};
			}, []);

			useEffect(() => {
				const eng = apiRef && apiRef.current;
				if (eng && typeof eng.setEmotion === "function") eng.setEmotion(emotion);
				return undefined;
			}, [emotion]);

			return h("canvas", { ref: canvasRef, className: "fy-world-canvas", "aria-hidden": "true" });
		}

		__test.createHydroSynth = createHydroSynth;
		__test.createSanctuaryEngine = createSanctuaryEngine;
		__test.SanctuaryCanvas = SanctuaryCanvas;

		// ===== Crystal Vessel · Speech Bubble · 130° Orbital Channel Arc =====
		// 中央珍珠水晶舱（真实 21 枚 Live2D GIF 双缓冲 + 锦鲤灵体降级）、直接摸头 / 戳戳 / 喂食手势、
		// 打字机台词气泡，以及舱底 130° 五通道遥测弧（点击即开通道控制台并发射彗星）。

		const ARC_W = 400;
		const ARC_H = 150;
		const ARC_NEXUS = { x: 200, y: 2 };
		const ARC_SATS = [-56, -28, 0, 28, 56];
		const VESSEL_TINTS = {
			dawn: "#fff7f2", morning: "#fafdff", lunch: "#fafdff", afternoon: "#fafdff", dinner: "#f6f1ff", night: "#edf5ff", midnight: "#edf5ff",
		};

		function stageVesselTint(phaseKey) {
			return VESSEL_TINTS[phaseKey] || VESSEL_TINTS.morning;
		}

		function stageDeltaText(delta) {
			const d = delta && typeof delta === "object" ? delta : {};
			const out = [];
			const m = Math.round(Number(d.mood) || 0);
			const hg = Math.round(Number(d.hunger) || 0);
			if (m !== 0) out.push((m > 0 ? "+" : "") + m + " ♥");
			if (hg !== 0) out.push((hg > 0 ? "+" : "") + hg + " 饥饿");
			return out.join("  ");
		}

		function stageArcPoint(index) {
			const deg = ARC_SATS[index] === undefined ? 0 : ARC_SATS[index];
			const a = (deg * Math.PI) / 180;
			return {
				x: Math.round((200 + 190 * Math.sin(a)) * 10) / 10,
				y: Math.round((14 + 100 * Math.cos(a)) * 10) / 10,
			};
		}

		// 几何锦鲤灵体：GIF 不可用（缺图 / 加载失败 / 无头测试）时在舱内持续游动的生物荧光回退。
		function KoiSpiritSvg(props) {
			const pal = emotionPalette(props && props.emotion);
			return h("svg", { className: "fy-koi-spirit", viewBox: "0 0 200 200", "aria-hidden": "true", style: { "--spirit-h": String(pal.h) } },
				h("defs", null,
					h("radialGradient", { id: "fy-spirit-halo", cx: "50%", cy: "50%", r: "50%" },
						h("stop", { offset: "0%", stopColor: pal.accent, stopOpacity: "0.5" }),
						h("stop", { offset: "100%", stopColor: pal.accent, stopOpacity: "0" })),
					h("linearGradient", { id: "fy-spirit-body", x1: "0%", y1: "0%", x2: "100%", y2: "100%" },
						h("stop", { offset: "0%", stopColor: "hsl(" + pal.h + " 90% 82%)" }),
						h("stop", { offset: "60%", stopColor: pal.accent }),
						h("stop", { offset: "100%", stopColor: "hsl(" + ((pal.h + 40) % 360) + " 80% 56%)" }))),
				h("circle", { cx: 100, cy: 100, r: 84, fill: "url(#fy-spirit-halo)" }),
				h("g", { className: "fy-spirit-fish" },
					h("path", { className: "fy-spirit-tail", d: "M 60 104 C 44 92 32 90 22 78 C 34 98 34 112 22 126 C 34 116 46 114 60 104 Z", fill: "url(#fy-spirit-body)", opacity: 0.78 }),
					h("path", { d: "M 56 104 C 76 76 128 72 154 104 C 128 136 76 132 56 104 Z", fill: "url(#fy-spirit-body)" }),
					h("path", { className: "fy-spirit-fin", d: "M 96 82 C 102 66 118 64 124 72 C 116 74 108 78 104 86 Z", fill: pal.accent, opacity: 0.55 }),
					h("path", { className: "fy-spirit-fin", d: "M 96 126 C 102 142 118 144 124 136 C 116 134 108 130 104 122 Z", fill: pal.accent, opacity: 0.55 }),
					h("circle", { cx: 140, cy: 98, r: 3.4, fill: "#ffffff" }),
					h("circle", { cx: 141, cy: 98, r: 1.7, fill: "#1a2433" }),
					[0, 1, 2, 3, 4].map((i) => h("circle", {
						key: i, className: "fy-spirit-mote", cx: 72 + i * 15, cy: 90 + (i % 2) * 2, r: 1.6 + (i % 3) * 0.5,
						fill: "#ffffff", style: { animationDelay: (i * 0.28) + "s" },
					}))));
		}

		function SpeechBubble(props) {
			const sp = props && props.speech && typeof props.speech === "object" ? props.speech : null;
			const text = sp ? String(sp.reply || "") : "";
			const id = sp ? sp.id : 0;
			const [n, setN] = useState(0);
			const [gone, setGone] = useState(false);

			useEffect(() => {
				if (!text) return undefined;
				setGone(false);
				const still = prefersReducedMotion();
				setN(still ? text.length : 0);
				let i = 0;
				let iv = 0;
				if (!still) {
					iv = setInterval(() => {
						i += 1;
						setN(i);
						if (i >= text.length) clearInterval(iv);
					}, 28);
					stageUnref(iv);
				}
				const hide = stageUnref(setTimeout(() => setGone(true), 5200 + text.length * 90));
				return () => {
					if (iv) clearInterval(iv);
					clearTimeout(hide);
				};
			}, [id]);

			if (!sp || !text || gone) return h("div", { className: "fy-speech is-idle", "aria-hidden": "true" });
			const deltaText = stageDeltaText(sp.delta);
			return h("div", { className: "fy-speech", role: "status", "data-speech-id": String(id) },
				h("div", { className: "fy-speech-bar" },
					sp.emotion ? h("span", { className: "fy-speech-tag", style: { "--tag-accent": emotionPalette(sp.emotion).accent } }, stageEmotionLabel(sp.emotion)) : null,
					deltaText ? h("span", { className: "fy-speech-delta" }, deltaText) : null),
				h("div", { className: "fy-speech-text", "aria-hidden": "true" }, text.slice(0, n), n < text.length ? h("i", { className: "fy-speech-caret" }) : null),
				h("span", { className: "fy-sr-only" }, text));
		}

		// 水晶舱：pointer 手势 + 视觉；全部状态本地，业务动作通过 onPet / onPoke / onZoom 回传页面。
		function CrystalVessel(props) {
			const p = props || {};
			const emotion = stageIsEmotion(p.emotion) ? p.emotion : "neutral";
			const shown = stageIsEmotion(p.previewEmotion) ? p.previewEmotion : emotion;
			const available = Array.isArray(p.available) ? p.available : [];
			const [stack, setStack] = useState(() => [{ emo: shown, key: 1, ready: false }]);
			const [failed, setFailed] = useState({});
			const [combo, setCombo] = useState({ n: 0, at: 0 });
			const [wobble, setWobble] = useState(0);
			const seqRef = useRef(1);
			const trimRef = useRef(0);
			const petRef = useRef({ down: false, lx: 0, ly: 0, travel: 0, moved: 0, combo: 0, at: 0 });
			const pokeRef = useRef({ n: 0, at: 0 });

			const gifOk = stageCanLoadImages() && available.indexOf(shown) >= 0 && !failed[shown];

			useEffect(() => {
				setStack((cur) => {
					const top = cur[cur.length - 1];
					if (top && top.emo === shown) return cur;
					seqRef.current += 1;
					return cur.slice(-1).concat([{ emo: shown, key: seqRef.current, ready: false }]);
				});
				return undefined;
			}, [shown]);

			useEffect(() => {
				if (!combo.n) return undefined;
				const t = stageUnref(setTimeout(() => setCombo({ n: 0, at: 0 }), 2400));
				return () => clearTimeout(t);
			}, [combo.at]);

			useEffect(() => {
				if (!wobble) return undefined;
				const t = stageUnref(setTimeout(() => setWobble(0), 540));
				return () => clearTimeout(t);
			}, [wobble]);

			useEffect(() => () => clearTimeout(trimRef.current), []);

			const onImgLoad = (key) => {
				setStack((cur) => cur.map((l) => (l.key === key ? Object.assign({}, l, { ready: true }) : l)));
				clearTimeout(trimRef.current);
				trimRef.current = stageUnref(setTimeout(() => {
					setStack((cur) => (cur.length > 1 && cur[cur.length - 1].key === key ? cur.slice(-1) : cur));
				}, 300));
			};

			const spot = spotlightProps();
			const onMove = (e) => {
				spot.onPointerMove(e);
				try {
					const el = e && e.currentTarget;
					if (!el || typeof el.getBoundingClientRect !== "function" || !el.style) return;
					const r = el.getBoundingClientRect();
					if (!r.width || !r.height) return;
					const nx = clampNum(((Number(e.clientX) || 0) - r.left) / r.width - 0.5, -0.5, 0.5);
					const ny = clampNum(((Number(e.clientY) || 0) - r.top) / r.height - 0.5, -0.5, 0.5);
					el.style.setProperty("--tilt-x", (nx * 12).toFixed(2) + "deg");
					el.style.setProperty("--tilt-y", (-ny * 12).toFixed(2) + "deg");
				} catch {}
			};
			const onLeave = (e) => {
				spot.onPointerLeave(e);
				try {
					const el = e && e.currentTarget;
					if (el && el.style) { el.style.setProperty("--tilt-x", "0deg"); el.style.setProperty("--tilt-y", "0deg"); }
				} catch {}
			};

			const petStep = (e) => {
				const P = petRef.current;
				const now = Date.now();
				if (now - P.at > 2200) P.combo = 0;
				P.combo = Math.min(P.combo + 1, 9);
				P.at = now;
				setCombo({ n: P.combo, at: now });
				if (p.onPet) p.onPet(P.combo, e);
			};
			const capture = (e, on) => {
				try {
					const el = e && e.currentTarget;
					if (!el || e.pointerId === undefined) return;
					if (on && typeof el.setPointerCapture === "function") el.setPointerCapture(e.pointerId);
					if (!on && typeof el.releasePointerCapture === "function") el.releasePointerCapture(e.pointerId);
				} catch {}
			};
			const headDown = (e) => {
				const P = petRef.current;
				P.down = true; P.lx = Number(e && e.clientX) || 0; P.ly = Number(e && e.clientY) || 0; P.travel = 0; P.moved = 0;
				capture(e, true);
			};
			const headMove = (e) => {
				const P = petRef.current;
				if (!P.down) return;
				const x = Number(e && e.clientX) || 0;
				const y = Number(e && e.clientY) || 0;
				const d = Math.sqrt((x - P.lx) * (x - P.lx) + (y - P.ly) * (y - P.ly));
				P.lx = x; P.ly = y; P.travel += d; P.moved += d;
				if (P.travel >= 36) { P.travel = 0; petStep(e); }
			};
			const headUp = (e) => {
				const P = petRef.current;
				if (!P.down) return;
				P.down = false;
				capture(e, false);
				if (P.moved < 6) petStep(e);
			};
			const headKey = (e) => {
				if (!e || e.detail === 0 || e.detail === undefined) petStep(e);
			};
			const pokeClick = (e) => {
				const P = pokeRef.current;
				const now = Date.now();
				P.n = now - P.at > 1400 ? 1 : P.n + 1;
				P.at = now;
				setWobble(now);
				if (p.onPoke) p.onPoke(P.n, e);
			};

			const comboN = Math.min(combo.n, 5);
			const layers = gifOk
				? stack.map((l, i) => h("img", {
					key: l.key,
					className: "fy-vessel-img" + (l.ready ? " is-ready" : "") + (i === stack.length - 1 ? " is-front" : ""),
					src: stageUrlOfEmotion(l.emo),
					alt: i === stack.length - 1 ? "大肥鱼 · " + stageEmotionLabel(l.emo) : "",
					draggable: false,
					onLoad: () => onImgLoad(l.key),
					onError: () => setFailed((f) => Object.assign({}, f, { [l.emo]: true })),
				}))
				: h(KoiSpiritSvg, { emotion: shown });

			const feeding = !!p.feeding;
			const attrs = Object.assign({
				className: "fy-vessel fy-prism-glass" + (p.zoom ? " is-zoom" : "") + (feeding ? " is-feeding" : "") + (p.feedHot ? " is-feed-hot" : "") + (wobble ? " is-wobble" : ""),
				role: "group",
				"aria-label": "大肥鱼的水晶舱：" + stageEmotionLabel(shown),
				"data-emotion": shown,
				"data-gif": gifOk ? "1" : "0",
				style: { "--vessel-tint": stageVesselTint(p.phaseKey), "--vessel-accent": emotionPalette(shown).accent, "--vessel-glow": emotionPalette(shown).glow },
				onPointerMove: onMove,
				onPointerLeave: onLeave,
			});
			if (p.vesselRef) attrs.ref = p.vesselRef;

			return h("div", attrs,
				h("div", { className: "fy-vessel-lens", "data-water": "0" },
					h("div", { className: "fy-vessel-media" }, layers),
					h("span", { className: "fy-vessel-gloss", "aria-hidden": "true" })),
				h("button", {
					type: "button", className: "fy-vessel-zone is-head", "aria-label": "摸头（按住拖动揉一揉）",
					"data-zone": "head", onPointerDown: headDown, onPointerMove: headMove, onPointerUp: headUp, onPointerCancel: headUp, onClick: headKey,
				}),
				h("button", {
					type: "button", className: "fy-vessel-zone is-body", "aria-label": "戳一戳",
					"data-zone": "body", onClick: pokeClick,
				}),
				comboN > 0
					? h("div", { className: "fy-combo", "data-combo": String(comboN), "aria-live": "polite" }, "♥ ×" + comboN + (comboN >= 5 ? " MAX" : ""))
					: null,
				h(Tip, { id: "fy-vessel-zoom-tip", trigger: false, className: "fy-vessel-zoom-wrap", text: p.zoom ? "切回全身" : "特写她的脸" },
					h("button", {
						type: "button", className: "fy-vessel-zoom" + (p.zoom ? " on" : ""), "aria-pressed": p.zoom ? "true" : "false",
						"aria-label": p.zoom ? "切回全身" : "特写", "aria-describedby": "fy-vessel-zoom-tip",
						onClick: () => { if (p.onZoom) p.onZoom(!p.zoom); },
					}, "⤢")));
		}

		// 舱底 130° 五通道遥测弧：能量脐带 + 轨道卫星按钮；点击 → 打开通道控制台并发射彗星。
		function ChannelArc(props) {
			const p = props || {};
			const channels = Array.isArray(p.channels) ? p.channels : [];
			const still = prefersReducedMotion();
			const a65 = (65 * Math.PI) / 180;
			const x1 = Math.round((200 - 190 * Math.sin(a65)) * 10) / 10;
			const x2 = Math.round((200 + 190 * Math.sin(a65)) * 10) / 10;
			const yEnd = Math.round((14 + 100 * Math.cos(a65)) * 10) / 10;

			return h("div", { className: "fy-arc", role: "group", "aria-label": "五通道遥测弧" },
				h("svg", { className: "fy-arc-svg", viewBox: "0 0 " + ARC_W + " " + ARC_H, preserveAspectRatio: "xMidYMid meet", "aria-hidden": "true" },
					h("path", { className: "fy-arc-guide", d: "M " + x1 + " " + yEnd + " A 190 100 0 0 0 " + x2 + " " + yEnd, fill: "none" }),
					h("circle", { className: "fy-arc-nexus", cx: ARC_NEXUS.x, cy: ARC_NEXUS.y + 2, r: 4.2 }),
					channels.map((ch, i) => {
						const pt = stageArcPoint(i);
						const live = ch.enabled && ch.state === "ok";
						const d = "M " + ARC_NEXUS.x + " " + ARC_NEXUS.y + " Q " + Math.round(200 + (pt.x - 200) * 0.15) + " " + Math.round(pt.y * 0.62) + " " + pt.x + " " + pt.y;
						return h("g", { key: ch.id, className: "fy-arc-link is-" + ch.state + (live ? " is-live" : "") + (p.activeId === ch.id ? " on" : "") },
							h("path", { className: "fy-arc-cord", d: d, fill: "none" }),
							live ? h("path", { className: "fy-arc-flow", d: d, fill: "none" }) : null,
							live && !still
								? h("circle", { className: "fy-arc-pulse", r: 2.4 },
									h("animateMotion", { dur: (2.1 + i * 0.33).toFixed(2) + "s", repeatCount: "indefinite", path: d }))
								: null);
					})),
				channels.map((ch, i) => {
					const pt = stageArcPoint(i);
					const on = p.activeId === ch.id;
					return h("button", {
						key: ch.id, type: "button",
						className: "fy-sat is-" + ch.state + (on ? " on" : "") + (ch.enabled ? "" : " is-off"),
						"data-stage-ch": ch.id, "data-state": ch.state, "data-enabled": ch.enabled ? "true" : "false",
						"aria-label": ch.label + "：" + ch.summary, "aria-pressed": on ? "true" : "false",
						style: { left: (pt.x / ARC_W * 100).toFixed(2) + "%", top: (pt.y / ARC_H * 100).toFixed(2) + "%" },
						onClick: (e) => { if (p.onOpen) p.onOpen(ch.id, e); },
					},
						h("span", { className: "fy-sat-orb" },
							h(ChannelGlyph, { channel: ch.id, size: 18 }),
							h("i", { className: "fy-sat-dot", "aria-hidden": "true" })),
						h("span", { className: "fy-sat-label" }, ch.label));
				}));
		}

		__test.CrystalVessel = CrystalVessel;
		__test.ChannelArc = ChannelArc;
		__test.SpeechBubble = SpeechBubble;
		__test.KoiSpiritSvg = KoiSpiritSvg;
		__test.stageDeltaText = stageDeltaText;
		__test.stageVesselTint = stageVesselTint;

		// ===== Slide-over Drawers & Emotion Wardrobe =====
		// 通道控制台抽屉（热开关 / 快捷动作 / QQ 二维码 / ESP32 自检与延迟 / Doctor 一键修复）、
		// 栖境手账阅读器（自我画像 / 日报 / 复盘 / 梦境与故事）、21 表情衣橱气泡。
		// 纯展示 + 回调分发：写请求全部经 props.onAction（页面统一接入演示态零写守卫）。

		const STAGE_SEV_LABEL = { blocker: "阻断", warn: "注意", info: "提示" };

		const STAGE_WF_SEGS = [
			{ key: "vadMs", cls: "seg-vad", label: "VAD", tip: "端点检测（VAD）" },
			{ key: "asrMs", cls: "seg-asr", label: "ASR", tip: "语音识别（ASR）" },
			{ key: "llmFirstMs", cls: "seg-llm", label: "LLM", tip: "LLM 首字延迟" },
			{ key: "ttsFirstMs", cls: "seg-tts", label: "TTS", tip: "TTS 首帧延迟" },
		];

		const STAGE_READER_TABS = [
			{ id: "self", label: "自我画像" },
			{ id: "report", label: "今日日报" },
			{ id: "review", label: "复盘日记" },
			{ id: "dream", label: "梦境与故事" },
		];

		function stageNumMs(raw) {
			if (raw === null || raw === undefined || raw === "") return null;
			const n = Number(raw);
			return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
		}

		// 4 段分发光延迟瀑布条：各段宽度按毫秒等比，总耗时单独读数；无采样时呈现克制空态。
		function LatencyWaterfall(props) {
			const lat = props && props.latency && typeof props.latency === "object" ? props.latency : null;
			const segs = STAGE_WF_SEGS.map((s) => ({ key: s.key, cls: s.cls, label: s.label, tip: s.tip, ms: lat ? stageNumMs(lat[s.key]) : null }));
			const segSum = segs.reduce((acc, s) => acc + (s.ms != null ? s.ms : 0), 0);
			const rawTotal = lat ? stageNumMs(lat.totalMs) : null;
			const hasAny = segs.some((s) => s.ms != null) || rawTotal != null;
			const totalMs = rawTotal != null && rawTotal > 0 ? rawTotal : segSum;

			if (!hasAny) {
				return h("div", { className: "fy-wf-wrap is-empty" },
					h("div", { className: "fy-wf-head" },
						h("span", { className: "fy-wf-title" }, "语音链路延迟"),
						h("span", { className: "fy-wf-empty" }, "暂无采样")),
					h("div", { className: "fy-wf-bar is-empty", "aria-hidden": "true" }));
			}
			const denom = segSum > 0 ? segSum : 1;
			const tipText = segs.map((s) => s.tip + "：" + (s.ms != null ? s.ms + "ms" : "—")).concat(["总耗时：" + totalMs + "ms"]).join("\n");
			return h("div", { className: "fy-wf-wrap" },
				h("div", { className: "fy-wf-head" },
					h("span", { className: "fy-wf-title" }, "语音链路延迟", h(Tip, { label: "延迟瀑布详情", text: tipText })),
					h("span", { className: "fy-wf-total" }, "总计 " + totalMs + "ms")),
				h("div", { className: "fy-wf-bar", role: "img", "aria-label": "语音链路总耗时 " + totalMs + " 毫秒" },
					segs.map((s) => {
						const pct = s.ms != null && segSum > 0 ? Math.round((s.ms / denom) * 1000) / 10 : 0;
						return h("span", {
							key: s.key, className: "fy-wf-seg " + s.cls + (pct > 0 ? " has-val" : ""),
							"data-wf-seg": s.key, "data-ms": s.ms != null ? String(s.ms) : "", title: s.label + " " + (s.ms != null ? s.ms + "ms" : "—"),
							style: { width: pct + "%" },
						});
					})),
				h("div", { className: "fy-wf-legend" },
					segs.map((s) => h("span", { className: "fy-wf-item", key: s.key },
						h("i", { className: "fy-wf-swatch " + s.cls, "aria-hidden": "true" }), s.label + " ", h("b", null, s.ms != null ? s.ms + "ms" : "—")))));
		}

		// 内联 Markdown（双星号粗体 / 反引号行内代码），手写扫描；不使用 dangerouslySetInnerHTML。
		function stageInlineMd(text, keyBase) {
			const src = String(text == null ? "" : text);
			const tick = String.fromCharCode(96);
			const parts = [];
			let buf = "";
			let i = 0;
			let n = 0;
			const flush = () => {
				if (buf) { parts.push(buf); buf = ""; }
			};
			while (i < src.length) {
				if (src.startsWith("**", i)) {
					const end = src.indexOf("**", i + 2);
					if (end > i + 2) {
						flush();
						parts.push(h("b", { key: keyBase + "-" + n }, src.slice(i + 2, end)));
						n += 1;
						i = end + 2;
						continue;
					}
				}
				if (src.charAt(i) === tick) {
					const end = src.indexOf(tick, i + 1);
					if (end > i + 1) {
						flush();
						parts.push(h("code", { key: keyBase + "-" + n }, src.slice(i + 1, end)));
						n += 1;
						i = end + 1;
						continue;
					}
				}
				buf += src.charAt(i);
				i += 1;
			}
			flush();
			return parts;
		}

		function stageRenderMarkdown(source) {
			const lines = String(source == null ? "" : source).replace(/\r/g, "").split("\n");
			const out = [];
			let para = [];
			let list = null;
			let k = 0;
			const flushPara = () => {
				if (para.length) { out.push(h("p", { key: "p" + (k++) }, stageInlineMd(para.join(" "), "p" + k))); para = []; }
			};
			const flushList = () => {
				if (list) {
					const idx = k++;
					out.push(h("ul", { key: "u" + idx }, list.map((it, i) => h("li", { key: i }, stageInlineMd(it, "u" + idx + "-" + i)))));
					list = null;
				}
			};
			for (let i = 0; i < lines.length; i++) {
				const line = lines[i].trim();
				const hm = /^(#{1,4})\s+(.*)$/.exec(line);
				const lm = /^(?:[-*+]|\d+[.])\s+(.*)$/.exec(line);
				if (!line) { flushPara(); flushList(); continue; }
				if (hm) { flushPara(); flushList(); out.push(h("h5", { key: "h" + (k++), className: "fy-md-h" }, stageInlineMd(hm[2], "h" + k))); continue; }
				if (lm) { flushPara(); if (!list) list = []; list.push(lm[1]); continue; }
				flushList();
				para.push(line);
			}
			flushPara();
			flushList();
			return out;
		}

		function StageMarkdown(props) {
			const nodes = stageRenderMarkdown(props && props.text);
			if (!nodes.length) return null;
			return h("div", { className: "fy-md" }, nodes);
		}

		function stageSevOf(entry) {
			const s = entry && entry.severity;
			return s === "blocker" || s === "warn" || s === "info" ? s : "warn";
		}

		function stageEntryMatches(entry, channelId) {
			if (!entry || !channelId) return false;
			const id = String(entry.id || "");
			return entry.platform === channelId || id.indexOf("." + channelId + ".") >= 0 || id.indexOf("channel." + channelId) === 0;
		}

		function DrawerHead(props) {
			return h("div", { className: "fy-drw-head" },
				h("div", { className: "fy-drw-title" }, props.icon || null, h("span", null, props.title), props.state ? h(StatusDot, { state: props.state }) : null),
				h("div", { className: "fy-drw-act" }, props.extra || null,
					h("button", { type: "button", className: "fy-btn fy-icon-btn fy-drw-close", "aria-label": "关闭", onClick: props.onClose }, "×")));
		}

		function DoctorList(props) {
			const entries = Array.isArray(props.entries) ? props.entries : [];
			const fixable = Array.isArray(props.fixable) ? props.fixable : [];
			const channelId = props.channelId || "";
			const sorted = entries.slice().sort((a, b) => (stageEntryMatches(b, channelId) ? 1 : 0) - (stageEntryMatches(a, channelId) ? 1 : 0));
			if (!sorted.length) {
				return h("div", { className: "fy-drw-ok" }, h(StatusDot, { state: "ok" }), "一切正常，没有待处理的问题");
			}
			return h("div", { className: "fy-doc-list" },
				sorted.map((entry) => {
					const sev = stageSevOf(entry);
					const fx = entry.fix && typeof entry.fix === "object" ? entry.fix : null;
					const canFix = fixable.indexOf(entry.id) >= 0 && (!fx || fx.kind === "auto" || fx.kind === "elevated");
					const fixing = props.busyKey === "fix:" + entry.id;
					return h("div", { className: "fy-doc-item sev-" + sev + (stageEntryMatches(entry, channelId) ? " is-mine" : ""), key: entry.id, "data-doc-id": entry.id, "data-sev": sev },
						h("div", { className: "fy-doc-row" },
							h("span", { className: "fy-doc-sev sev-" + sev }, STAGE_SEV_LABEL[sev]),
							h("span", { className: "fy-doc-title" }, String(entry.title || entry.id)),
							canFix
								? h("button", {
									type: "button", className: "fy-btn primary fy-doc-fix", disabled: !!props.busyKey,
									onClick: () => props.onFix && props.onFix(entry.id),
								}, fixing ? "修复中…" : "一键修复")
								: (fx ? h("span", { className: "fy-doc-manual" }, "需手动：" + String(fx.label || "处理"), fx.why ? h(Tip, { label: "手动处理说明", text: String(fx.why) }) : null) : null)),
						entry.detail ? h("div", { className: "fy-doc-detail" }, short(entry.detail, 140)) : null);
				}));
		}

		// ===== 通道控制台抽屉 =====
		function ChannelConsoleDrawer(props) {
			const p = props || {};
			const model = p.model && typeof p.model === "object" ? p.model : {};
			const channelId = String(p.channelId || "");
			const open = !!p.open;
			const [busyKey, setBusyKey] = useState("");
			const [qr, setQr] = useState({ status: "idle", dataUrl: "", ageSec: null, expired: false });
			const [check, setCheck] = useState(null);
			const aliveRef = useRef(true);
			useEffect(() => {
				aliveRef.current = true;
				return () => { aliveRef.current = false; };
			}, []);

			const loadQr = () => {
				if (!p.loadQqQr) return;
				setQr((cur) => Object.assign({}, cur, { status: "loading" }));
				Promise.resolve(p.loadQqQr()).then((r) => {
					if (!aliveRef.current) return;
					const ok = r && r.exists !== false && r.dataUrl;
					setQr({ status: ok ? "ready" : "none", dataUrl: ok ? String(r.dataUrl) : "", ageSec: r && r.ageSec != null ? Number(r.ageSec) : null, expired: !!(r && r.expired) });
				}).catch(() => { if (aliveRef.current) setQr({ status: "none", dataUrl: "", ageSec: null, expired: false }); });
			};
			useEffect(() => {
				if (open && channelId === "qq") loadQr();
				return undefined;
			}, [open, channelId]);

			if (!open) return null;
			const channels = Array.isArray(model.channels) ? model.channels : [];
			const ch = channels.find((c) => c && c.id === channelId) || null;
			const doctor = model.doctor && typeof model.doctor === "object" ? model.doctor : { entries: [], fixable: [], blocker: 0, warn: 0, alerts: 0 };
			const esp = model.esp32 && typeof model.esp32 === "object" ? model.esp32 : {};
			const isDoctor = channelId === "doctor";

			const run = async (kind, opts, key) => {
				if (!p.onAction) return;
				setBusyKey(key || kind);
				try {
					const r = await p.onAction(kind, opts);
					if (aliveRef.current && kind === "esp32-selfcheck" && r && r.data) setCheck(Array.isArray(r.data.checks) ? r.data.checks : []);
				} finally {
					if (aliveRef.current) setBusyKey("");
				}
			};
			const btn = (kind, label, opts, primary, key) => {
				const k = key || kind;
				return h("button", {
					key: k, type: "button", className: "fy-btn" + (primary ? " primary" : ""), disabled: !!busyKey, "data-act": kind,
					onClick: () => run(kind, opts, k),
				}, busyKey === k ? label + "…" : label);
			};

			const body = [];
			if (ch && !isDoctor) {
				const actions = [];
				if (ch.id === "bilibili") actions.push(btn("bili-watch", "B站静默刷一轮", {}, true));
				if (ch.id === "douyin") actions.push(btn("douyin-watch", "抖音开始看 10m", { duration: 10 }, true));
				if (ch.id === "qq") actions.push(btn("service", "重启 QQ", { target: "qq", label: "QQ" }, true, "svc:qq"));
				if (ch.id === "wechat") actions.push(btn("service", "重启微信", { target: "wechat", label: "微信" }, true, "svc:wechat"));
				if (ch.id === "esp32") actions.push(btn("esp32-selfcheck", "自检", {}, true));
				body.push(h("section", { className: "fy-drw-sec", key: "sum" },
					h("div", { className: "fy-drw-meta" },
						h("span", { className: "fy-chip" }, ch.summary || "未检测"),
						h(Tip, { label: "通道详情", text: ch.id === "qq" && model.services && model.services.qq && model.services.qq.running ? "QQ 服务进程运行中" : ch.summary }, null)),
					h("div", { className: "fy-drw-actions" }, actions)));

				if (ch.id === "qq") {
					body.push(h("section", { className: "fy-drw-sec", key: "qr" },
						h("div", { className: "fy-drw-sec-head" }, h("span", null, "登录二维码"),
							h("button", { type: "button", className: "fy-btn", disabled: qr.status === "loading", onClick: loadQr }, qr.status === "loading" ? "加载中…" : "刷新")),
						qr.status === "ready"
							? h("div", { className: "fy-qr-box" },
								h("img", { className: "fy-qr-img", src: qr.dataUrl, alt: "QQ 登录二维码" }),
								h("span", { className: "fy-qr-meta" }, qr.expired ? "已过期" : (qr.ageSec != null ? qr.ageSec + " 秒前生成" : "手机 QQ 扫码")))
							: h("div", { className: "fy-drw-empty" }, qr.status === "loading" ? "正在读取…" : "当前没有待扫的二维码")));
				}
				if (ch.id === "esp32") {
					const devs = Array.isArray(esp.devices) ? esp.devices : [];
					const recent = Array.isArray(esp.recent) ? esp.recent.slice(-5) : [];
					body.push(h("section", { className: "fy-drw-sec", key: "esp" },
						h("div", { className: "fy-drw-meta" },
							h("span", { className: "fy-chip" }, h(StatusDot, { state: devs.length ? "ok" : (esp.running ? "warn" : "off") }), "在线设备 ", h("b", null, String(devs.length))),
							h("span", { className: "fy-chip", "data-token-set": esp.tokenSet ? "1" : "0" }, h(StatusDot, { state: esp.tokenSet ? "ok" : "warn" }), esp.tokenSet ? "Token 已配置" : "Token 未配置"),
							h("span", { className: "fy-chip" }, h(StatusDot, { state: esp.asrAvailable ? "ok" : "warn" }), esp.asrAvailable ? "ASR 就绪" : "ASR 未就绪")),
						h(LatencyWaterfall, { latency: esp.latency }),
						check
							? h("div", { className: "fy-checks" }, check.length
								? check.map((c, i) => h("div", { className: "fy-check " + (c && c.ok ? "ok" : "bad"), key: i }, h(StatusDot, { state: c && c.ok ? "ok" : "off" }), String((c && (c.name || c.label || c.id)) || "检查项"), c && (c.detail || c.msg) ? h("span", { className: "fy-check-d" }, short(c.detail || c.msg, 60)) : null))
								: h("div", { className: "fy-drw-empty" }, "自检没有返回明细"))
							: null,
						recent.length
							? h("div", { className: "fy-drw-chat", "aria-label": "最近对话" }, recent.map((r, i) => h("div", { className: "fy-drw-bubble " + (r && r.role === "assistant" ? "assistant" : "user"), key: i },
								h("b", null, r && r.role === "assistant" ? "她" : "你"), short(r && r.text, 140))))
							: h("div", { className: "fy-drw-empty" }, "暂无语音对话"),
						esp.lastError ? h("div", { className: "fy-notice err", role: "alert" }, short(esp.lastError, 120)) : null));
				}
			}

			body.push(h("section", { className: "fy-drw-sec", key: "doc" },
				h("div", { className: "fy-drw-sec-head" }, h("span", null, "Doctor 问题与修复"),
					doctor.alerts > 0 ? h("span", { className: "fy-chip" }, "阻断 " + doctor.blocker + " · 注意 " + doctor.warn) : null),
				h(DoctorList, { entries: doctor.entries, fixable: doctor.fixable, channelId: isDoctor ? "" : channelId, busyKey: busyKey, onFix: (id) => run("doctor-fix", { id: id }, "fix:" + id) })));

			const title = isDoctor ? "诊断与快修" : (ch ? ch.label + " 通道控制台" : "通道控制台");
			return h("aside", { className: "fy-drawer fy-drawer-channel", role: "dialog", "aria-label": title, "data-drawer": "channel", "data-channel": channelId },
				h(DrawerHead, {
					title: title, state: ch && !isDoctor ? ch.state : (doctor.blocker > 0 ? "off" : doctor.warn > 0 ? "warn" : "ok"),
					icon: ch && !isDoctor ? h(ChannelGlyph, { channel: ch.id, size: 16 }) : null, onClose: p.onClose,
					extra: ch && !isDoctor
						? h(Toggle, { on: ch.enabled, name: "stage-" + ch.id, label: ch.label + " 通道开关", disabled: !!busyKey, onChange: (v) => run("platform", { key: ch.id, on: v, label: ch.label }, "plat") })
						: null,
				}),
				h("div", { className: "fy-drw-body" }, body));
		}

		// ===== 栖境手账阅读器 =====
		function SanctuaryReaderDrawer(props) {
			const p = props || {};
			const open = !!p.open;
			const tab = STAGE_READER_TABS.some((t) => t.id === p.tab) ? p.tab : "self";
			const [busyKey, setBusyKey] = useState("");
			const aliveRef = useRef(true);
			useEffect(() => {
				aliveRef.current = true;
				return () => { aliveRef.current = false; };
			}, []);
			if (!open) return null;

			const model = p.model && typeof p.model === "object" ? p.model : {};
			const self = model.self || { owner: "", self: "", narrative: "", meta: {}, history: [], wins: [] };
			const diary = model.diary || { latestStory: null, latestDreams: [], dreamProse: "", recentJournal: [] };
			const reports = p.reports && typeof p.reports === "object" ? p.reports : {};
			const gen = async (kind) => {
				if (!p.onGenerate) return;
				setBusyKey(kind);
				try { await p.onGenerate(kind); } finally { if (aliveRef.current) setBusyKey(""); }
			};
			const genBtn = (kind, label) => h("button", {
				type: "button", className: "fy-btn primary", "data-act": kind, disabled: !!busyKey, onClick: () => gen(kind),
			}, busyKey === kind ? label + "…" : label);

			let content = null;
			if (tab === "self") {
				const sections = [["我是谁", self.self], ["主人", self.owner], ["叙事", self.narrative]].filter((s) => s[1]);
				const history = Array.isArray(self.history) ? self.history.slice(0, 5) : [];
				const wins = Array.isArray(self.wins) ? self.wins.slice(0, 5) : [];
				content = h("div", { className: "fy-rd-pane" },
					h("div", { className: "fy-drw-meta" },
						h("span", { className: "fy-chip" }, "版本 v" + (self.meta && self.meta.version != null ? self.meta.version : 0)),
						self.meta && self.meta.updatedAt ? h("span", { className: "fy-chip" }, "更新 " + stageRelTime(self.meta.updatedAt, Date.now())) : null),
					sections.length
						? sections.map((s) => h("section", { className: "fy-rd-card", key: s[0] }, h("div", { className: "fy-rd-label" }, s[0]), h(StageMarkdown, { text: s[1] })))
						: h("div", { className: "fy-drw-empty" }, "她还没有写下关于自己的话"),
					wins.length ? h("section", { className: "fy-rd-card" }, h("div", { className: "fy-rd-label" }, "小确幸"),
						h("ul", { className: "fy-rd-list" }, wins.map((w, i) => h("li", { key: i }, short(typeof w === "string" ? w : (w && (w.text || w.title)) || "", 100))))) : null,
					history.length ? h("section", { className: "fy-rd-card" }, h("div", { className: "fy-rd-label" }, "修订记录"),
						h("ul", { className: "fy-rd-list" }, history.map((x, i) => h("li", { key: i },
							h("b", null, "v" + (x && x.version != null ? x.version : "?")), " ", short((x && (x.reason || x.section)) || "", 80))))) : null);
			} else if (tab === "report") {
				content = h("div", { className: "fy-rd-pane" },
					h("div", { className: "fy-drw-actions" }, genBtn("report", "生成今日日报")),
					reports.report ? h("section", { className: "fy-rd-card" }, h(StageMarkdown, { text: reports.report })) : h("div", { className: "fy-drw-empty" }, "还没有生成今天的日报"));
			} else if (tab === "review") {
				const lines = Array.isArray(diary.recentJournal) ? diary.recentJournal : [];
				content = h("div", { className: "fy-rd-pane" },
					h("div", { className: "fy-drw-actions" }, genBtn("review", "写今日复盘")),
					reports.review ? h("section", { className: "fy-rd-card" }, h(StageMarkdown, { text: reports.review })) : null,
					lines.length
						? h("section", { className: "fy-rd-card" }, h("div", { className: "fy-rd-label" }, "最近的日记"),
							lines.map((ln, i) => h("div", { className: "fy-rd-line", key: i }, h("span", { className: "fy-rd-day" }, String((ln && ln.day) || "")), h("span", null, short((ln && ln.text) || "", 160)))))
						: h("div", { className: "fy-drw-empty" }, "日记本还是空白的"));
			} else {
				const story = diary.latestStory && typeof diary.latestStory === "object" ? diary.latestStory : null;
				const threads = story && Array.isArray(story.threads) ? story.threads : [];
				const dreams = Array.isArray(diary.latestDreams) ? diary.latestDreams : [];
				content = h("div", { className: "fy-rd-pane" },
					dreams.length
						? h("section", { className: "fy-rd-card" }, h("div", { className: "fy-rd-label" }, "最近的梦"),
							dreams.map((d, i) => h("div", { className: "fy-rd-dream", key: (d && d.id) || i }, h("span", { className: "fy-tag" }, String((d && d.kind) || "梦")), short((d && (d.text || d.summary)) || "", 160))))
						: null,
					diary.dreamProse ? h("section", { className: "fy-rd-card" }, h(StageMarkdown, { text: diary.dreamProse })) : null,
					story
						? h("section", { className: "fy-rd-card" }, h("div", { className: "fy-rd-label" }, "今日故事" + (story.day ? " · " + story.day : "")),
							story.title ? h("div", { className: "fy-rd-story-title" }, short(story.title, 100)) : null,
							threads.map((th, i) => h("div", { className: "fy-rd-thread", key: (th && th.id) || i },
								h("b", null, short((th && th.title) || "线索 " + (i + 1), 40)),
								(Array.isArray(th && th.bullets) ? th.bullets : []).slice(0, 4).map((b, bi) => h("div", { className: "fy-rd-bullet", key: bi }, short((b && b.text) || "", 140))))))
						: null,
					!dreams.length && !diary.dreamProse && !story ? h("div", { className: "fy-drw-empty" }, "还没有梦境与故事") : null);
			}

			return h("aside", { className: "fy-drawer fy-drawer-reader", role: "dialog", "aria-label": "栖境手账", "data-drawer": "reader", "data-tab": tab },
				h(DrawerHead, { title: "手账", icon: h(KoiIcon, { size: 16 }), onClose: p.onClose }),
				h("div", { className: "fy-rd-tabs", role: "tablist" },
					STAGE_READER_TABS.map((t) => h("button", {
						key: t.id, type: "button", role: "tab", "aria-selected": tab === t.id ? "true" : "false", "data-tab-id": t.id,
						className: "fy-rd-tab" + (tab === t.id ? " on" : ""), onClick: () => p.onTab && p.onTab(t.id),
					}, t.label))),
				h("div", { className: "fy-drw-body" }, content));
		}

		// ===== 21 表情衣橱 =====
		function EmotionWardrobePopover(props) {
			const p = props || {};
			const [group, setGroup] = useState("all");
			if (!p.open) return null;
			const available = Array.isArray(p.available) ? p.available : [];
			const groups = STAGE_EMOTIONS.filter((g) => group === "all" || g.key === group);
			const imgs = stageCanLoadImages();
			return h("div", { className: "fy-ward", role: "dialog", "aria-label": "21 表情衣橱", "data-popover": "wardrobe", onPointerLeave: () => p.onPreview && p.onPreview("") },
				h("div", { className: "fy-ward-chips", role: "tablist" },
					[{ key: "all", label: "全部" }].concat(STAGE_EMOTIONS).map((g) => h("button", {
						key: g.key, type: "button", role: "tab", className: "fy-ward-chip" + (group === g.key ? " on" : ""), "aria-selected": group === g.key ? "true" : "false",
						"data-group": g.key, onClick: () => setGroup(g.key),
					}, g.label))),
				h("div", { className: "fy-ward-grid" },
					groups.map((g) => g.emotions.map((emo) => {
						const pal = emotionPalette(emo);
						const hasGif = imgs && available.indexOf(emo) >= 0;
						return h("button", {
							key: emo, type: "button", className: "fy-ward-cell" + (p.current === emo ? " on" : "") + (p.preview === emo ? " is-preview" : ""),
							"data-emotion": emo, "aria-pressed": p.current === emo ? "true" : "false", "aria-label": stageEmotionLabel(emo),
							style: { "--cell-accent": pal.accent },
							onMouseEnter: () => p.onPreview && p.onPreview(emo), onFocus: () => p.onPreview && p.onPreview(emo),
							onBlur: () => p.onPreview && p.onPreview(""), onClick: () => p.onPick && p.onPick(emo),
						},
							h("span", { className: "fy-ward-thumb" },
								hasGif ? h("img", { src: stageUrlOfEmotion(emo), alt: "", loading: "lazy", draggable: false }) : h("i", { className: "fy-ward-dot" })),
							h("span", { className: "fy-ward-name" }, stageEmotionLabel(emo)));
					}))));
		}

		__test.LatencyWaterfall = LatencyWaterfall;
		__test.ChannelConsoleDrawer = ChannelConsoleDrawer;
		__test.SanctuaryReaderDrawer = SanctuaryReaderDrawer;
		__test.EmotionWardrobePopover = EmotionWardrobePopover;
		__test.stageRenderMarkdown = stageRenderMarkdown;

		// ===== Whisper-Light Spatial Wings =====
		// 左翼：24h 日月星盘（可悬停 / 拖动预览任一时刻）· 当前专注胶囊 · 「我是谁 · 手账」入口；
		// 右翼：跨世界实时动态 · ESP32 语音与延迟舱 · 记忆星海跳转卡。
		// 玻璃舱为半透明染色（不使用 backdrop-filter，守住 ≤3 个模糊层的预算）。

		const DIAL_SIZE = 204;
		const DIAL_C = 102;
		const DIAL_R_SKY = 78;
		const DIAL_SKY_RGB = { night: [22, 26, 74], dusk: [240, 140, 92], day: [132, 202, 246] };

		function stageDialPoint(hour, r) {
			const a = ((hour - 12) / 24) * Math.PI * 2;
			return { x: Math.round((DIAL_C + r * Math.sin(a)) * 100) / 100, y: Math.round((DIAL_C - r * Math.cos(a)) * 100) / 100 };
		}

		function stageDialArc(a, b, r) {
			let end = b;
			if (end <= a) end += 24;
			const p1 = stageDialPoint(a, r);
			const p2 = stageDialPoint(end, r);
			return "M " + p1.x + " " + p1.y + " A " + r + " " + r + " 0 " + (end - a > 12 ? 1 : 0) + " 1 " + p2.x + " " + p2.y;
		}

		function stageSkyColor(hour) {
			const bright = (Math.cos(((hour - 12) / 12) * Math.PI) + 1) / 2;
			const lo = bright < 0.5 ? DIAL_SKY_RGB.night : DIAL_SKY_RGB.dusk;
			const hi = bright < 0.5 ? DIAL_SKY_RGB.dusk : DIAL_SKY_RGB.day;
			const t = bright < 0.5 ? bright / 0.5 : (bright - 0.5) / 0.5;
			const c = [0, 1, 2].map((i) => Math.round(lo[i] + (hi[i] - lo[i]) * t));
			return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
		}

		// 把 hungryHours 合并成连续用餐区间（[11,12] → 11–13）。
		function stageMealSpans(hours) {
			const list = (Array.isArray(hours) ? hours : []).map((x) => Math.floor(Number(x))).filter((x) => x >= 0 && x < 24).sort((a, b) => a - b);
			const spans = [];
			for (let i = 0; i < list.length; i++) {
				const last = spans[spans.length - 1];
				if (last && list[i] === last[1]) last[1] = list[i] + 1;
				else if (!last || list[i] > last[1]) spans.push([list[i], list[i] + 1]);
			}
			return spans;
		}

		function StageGlass(props) {
			return h("section", Object.assign({ className: "fy-pod" + (props.className ? " " + props.className : "") }, spotlightProps(), props.attrs || {}),
				props.title ? h("div", { className: "fy-pod-head" }, h("span", { className: "fy-pod-title" }, props.title), props.extra || null) : null,
				props.children);
		}

		// ===== 24h 日月星盘 =====
		function AstrolabeDial(props) {
			const p = props || {};
			const clock = p.clock && typeof p.clock === "object" ? p.clock : {};
			const [scrub, setScrub] = useState(null);
			const draggingRef = useRef(false);

			const nowD = new Date(Number(p.nowMs) || Date.now());
			const hourNow = nowD.getHours() + nowD.getMinutes() / 60;
			const shownHour = scrub == null ? hourNow : scrub;
			const info = stageHourInfo(shownHour, clock);
			const meals = stageMealSpans(clock.hungryHours);
			const wins = Array.isArray(clock.windows) ? clock.windows : [];
			const reviewH = stageParseHM(clock.reviewAt || "23:00");
			const dreamH = stageParseHM(clock.dreamAt || "04:30");
			const nextH = clock.nextWake && clock.nextWake.atText ? stageParseHM(clock.nextWake.atText) : null;
			const isDay = shownHour >= 6 && shownHour < 18;
			const deg = ((shownHour - 12) / 24) * 360;

			const toHour = (e) => {
				try {
					const el = e && e.currentTarget;
					if (!el || typeof el.getBoundingClientRect !== "function") return null;
					const r = el.getBoundingClientRect();
					if (!r.width || !r.height) return null;
					const x = ((Number(e.clientX) || 0) - r.left) / r.width * DIAL_SIZE - DIAL_C;
					const y = ((Number(e.clientY) || 0) - r.top) / r.height * DIAL_SIZE - DIAL_C;
					if (x * x + y * y < 14 * 14) return null;
					const theta = Math.atan2(x, -y);
					return ((((theta / (Math.PI * 2)) * 24 + 12) % 24) + 24) % 24;
				} catch { return null; }
			};
			const onMove = (e) => {
				const hv = toHour(e);
				if (hv != null) setScrub(hv);
			};
			const release = (e) => {
				draggingRef.current = false;
				try {
					const el = e && e.currentTarget;
					if (el && e.pointerId !== undefined && typeof el.releasePointerCapture === "function") el.releasePointerCapture(e.pointerId);
				} catch {}
				setScrub(null);
			};
			const onDown = (e) => {
				draggingRef.current = true;
				try {
					const el = e && e.currentTarget;
					if (el && e.pointerId !== undefined && typeof el.setPointerCapture === "function") el.setPointerCapture(e.pointerId);
				} catch {}
				onMove(e);
			};
			const onKey = (e) => {
				const k = e && e.key;
				if (k !== "ArrowLeft" && k !== "ArrowRight" && k !== "Escape") return;
				if (e.preventDefault) e.preventDefault();
				if (k === "Escape") { setScrub(null); return; }
				const base = scrub == null ? hourNow : scrub;
				setScrub((((base + (k === "ArrowRight" ? 0.5 : -0.5)) % 24) + 24) % 24);
			};

			const sky = [];
			for (let i = 0; i < 24; i++) sky.push(h("path", { key: "s" + i, d: stageDialArc(i, i + 1, DIAL_R_SKY), fill: "none", stroke: stageSkyColor(i + 0.5), strokeWidth: 12 }));
			const mark = (hv, cls, label, glyph) => {
				const pt = stageDialPoint(hv, DIAL_R_SKY);
				return h("g", { key: cls, className: "fy-dial-mark " + cls, transform: "translate(" + pt.x + " " + pt.y + ")" },
					h("title", null, label),
					h("circle", { r: 7.5, className: "fy-dial-mark-bg" }),
					h("text", { className: "fy-dial-mark-glyph", textAnchor: "middle", y: 3.4 }, glyph));
			};
			const tickLabels = [0, 6, 12, 18].map((hv) => {
				const pt = stageDialPoint(hv, 98);
				return h("text", { key: "t" + hv, className: "fy-dial-tick", x: pt.x, y: pt.y + 3, textAnchor: "middle" }, stagePad2(hv));
			});
			const nextStar = nextH != null ? stageDialPoint(nextH, 66) : null;

			return h(StageGlass, { className: "fy-pod-dial", title: "生物钟", attrs: { "data-pod": "dial" },
				extra: h(Tip, { label: "星盘图例", text: "外环：24 小时天色（12 点在顶，0 点在底）\n琥珀弧：用餐时段\n青色弧：唤醒窗口，亮星是下一次唤醒\n◈ 复盘　☾ 梦境整理\n悬停或拖动可预览任意时刻，松手回到现在" }) },
				h("div", { className: "fy-dial-wrap" },
					h("svg", {
						className: "fy-dial" + (scrub != null ? " is-scrub" : ""), viewBox: "0 0 " + DIAL_SIZE + " " + DIAL_SIZE,
						role: "slider", tabIndex: 0, "aria-label": "24 小时生物钟，当前 " + info.text, "aria-valuemin": 0, "aria-valuemax": 24, "aria-valuenow": Math.round(shownHour * 10) / 10,
						"aria-valuetext": info.text + " " + info.phase.label,
						onPointerMove: onMove, onPointerDown: onDown, onPointerUp: release, onPointerCancel: release, onPointerLeave: (e) => { if (!draggingRef.current) release(e); }, onKeyDown: onKey,
					},
						h("circle", { className: "fy-dial-bg", cx: DIAL_C, cy: DIAL_C, r: 90 }),
						sky,
						meals.map((m, i) => h("path", { key: "m" + i, className: "fy-dial-meal", d: stageDialArc(m[0], m[1], 90), fill: "none" })),
						wins.map((w, i) => {
							const a = stageParseHM(w && w.start);
							const b = stageParseHM(w && w.end);
							return a != null && b != null ? h("path", { key: "w" + i, className: "fy-dial-win", d: stageDialArc(a, b >= 24 ? 23.999 : b, 68), fill: "none" }) : null;
						}),
						nextStar ? h("g", { className: "fy-dial-next", transform: "translate(" + nextStar.x + " " + nextStar.y + ")" }, h("title", null, "下次唤醒 " + clock.nextWake.atText), h("path", { d: "M 0 -5.4 L 1.5 -1.5 L 5.4 0 L 1.5 1.5 L 0 5.4 L -1.5 1.5 L -5.4 0 L -1.5 -1.5 Z" })) : null,
						reviewH != null ? mark(reviewH, "is-review", (clock.reviewAt || "23:00") + " 复盘", "◈") : null,
						dreamH != null ? mark(dreamH, "is-dream", (clock.dreamAt || "04:30") + " 梦境整理", "☾") : null,
						tickLabels,
						h("g", { className: "fy-dial-orb", style: { transform: "rotate(" + deg.toFixed(2) + "deg)", transformOrigin: DIAL_C + "px " + DIAL_C + "px" } },
							h("g", { transform: "translate(" + DIAL_C + " " + (DIAL_C - DIAL_R_SKY) + ")" },
								isDay
									? h("g", { className: "fy-dial-sun" },
										h("circle", { r: 7.4 }),
										[0, 1, 2, 3, 4, 5, 6, 7].map((i) => h("line", { key: i, x1: Math.cos(i * 0.7854) * 10, y1: Math.sin(i * 0.7854) * 10, x2: Math.cos(i * 0.7854) * 13.2, y2: Math.sin(i * 0.7854) * 13.2 })))
									: h("path", { className: "fy-dial-moon", d: "M 0 -8 A 8 8 0 1 0 0 8 A 6 6 0 1 1 0 -8 Z" })))),
					h("div", { className: "fy-dial-center", "aria-hidden": "true" },
						h("b", { className: "fy-dial-time" }, info.text),
						h("span", { className: "fy-dial-phase" }, info.phase.label),
						scrub != null && info.tags.length ? h("span", { className: "fy-dial-tags" }, info.tags[0]) : (scrub == null && clock.nextWake && clock.nextWake.atText ? h("span", { className: "fy-dial-tags" }, "下次唤醒 " + clock.nextWake.atText) : null))));
		}

		// ===== 当前专注胶囊 =====
		function FocusCapsule(props) {
			const p = props || {};
			const focus = p.focus && typeof p.focus === "object" ? p.focus : {};
			const [open, setOpen] = useState(false);
			const [dur, setDur] = useState(30);
			const label = focus.label || "自由时间";
			const total = Number(focus.min) || 0;
			const remain = Number(focus.remainMin) || 0;
			const pct = total > 0 ? Math.round(clampNum(1 - remain / total, 0, 1) * 100) : 0;
			const pick = (act) => {
				setOpen(false);
				if (p.onSwitch) p.onSwitch(act, dur);
			};
			return h(StageGlass, { className: "fy-pod-focus" + (focus.expired ? " is-expired" : ""), title: "此刻在做",
				attrs: { "data-pod": "focus", "data-activity": focus.activity || "off" },
				extra: h("button", { type: "button", className: "fy-btn fy-pod-btn", "aria-expanded": open ? "true" : "false", "aria-label": "切换她的活动", onClick: () => setOpen(!open) }, open ? "收起" : "切换") },
				h("div", { className: "fy-focus-main" },
					h("span", { className: "fy-focus-name" }, label),
					focus.expired ? h("span", { className: "fy-focus-time" }, "已到点") : (remain > 0 ? h("span", { className: "fy-focus-time" }, "剩 " + remain + " 分钟") : null)),
				total > 0
					? h("div", { className: "fy-focus-bar", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct, "aria-label": label + " 进度" },
						h("i", { style: { width: pct + "%" } }))
					: null,
				focus.note ? h("div", { className: "fy-focus-note" }, short(focus.note, 80)) : null,
				open
					? h("div", { className: "fy-focus-switch" },
						h(Segmented, { options: [{ value: 15, label: "15m" }, { value: 30, label: "30m" }, { value: 60, label: "60m" }], value: dur, onChange: (v) => setDur(v) }),
						h("div", { className: "fy-focus-acts" },
							STAGE_ACTIVITIES.map((a) => h("button", {
								key: a.id, type: "button", className: "fy-chip fy-chip-btn" + (focus.activity === a.id ? " on" : ""), "data-activity": a.id, onClick: () => pick(a.id),
							}, a.label))))
					: null);
		}

		// ===== 「我是谁 · 手账」入口 =====
		function DiaryPortal(props) {
			const p = props || {};
			const self = p.self || {};
			const diary = p.diary || {};
			const text = String(self.narrative || self.self || "").replace(/[#*>\n]+/g, " ").split(String.fromCharCode(96)).join("").trim();
			const dream = Array.isArray(diary.latestDreams) && diary.latestDreams[0] ? String(diary.latestDreams[0].text || diary.latestDreams[0].summary || "") : "";
			return h(StageGlass, { className: "fy-pod-diary", attrs: { "data-pod": "diary" } },
				h("button", { type: "button", className: "fy-diary", "aria-label": "打开手账", onClick: () => p.onOpen && p.onOpen("self") },
					h("span", { className: "fy-diary-title" }, h(KoiIcon, { size: 15 }), "我是谁 · 手账", h(ArrowUpRightIcon, { size: 13 })),
					text ? h("span", { className: "fy-diary-quote" }, "“" + short(text, 72) + "”") : h("span", { className: "fy-diary-quote is-empty" }, "她还没有写下关于自己的话"),
					dream ? h("span", { className: "fy-diary-dream" }, h("i", { "aria-hidden": "true" }, "☾"), short(dream, 34)) : null));
		}

		// ===== 跨世界实时动态 =====
		function LivePulseFeed(props) {
			const p = props || {};
			const feed = Array.isArray(p.feed) ? p.feed.slice(0, 8) : [];
			return h(StageGlass, { className: "fy-pod-feed", title: "世界动态", attrs: { "data-pod": "feed" },
				extra: h("span", { className: "fy-pod-count" }, feed.length ? String(feed.length) : "") },
				feed.length
					? h("ul", { className: "fy-feed", "aria-live": "polite" },
						feed.map((ev) => {
							const color = STAGE_FEED_COLORS[ev.channel] || STAGE_FEED_COLORS.sanctuary;
							const chLabel = ev.channel === "sanctuary" ? "栖境" : ((STAGE_CHANNELS.find((c) => c.id === ev.channel) || {}).label || ev.channel);
							return h("li", { className: "fy-feed-item", key: ev.id, "data-channel": ev.channel },
								h("span", { className: "fy-feed-pill", style: { "--pill": color } }, chLabel),
								h("span", { className: "fy-feed-body" }, h("b", null, short(ev.title, 18)), ev.text ? " " + short(ev.text, 56) : ""),
								h("time", { className: "fy-feed-time" }, stageRelTime(ev.at, p.nowMs)));
						}))
					: h("div", { className: "fy-pod-empty" }, "世界很安静"));
		}

		// ===== ESP32 语音与延迟舱 =====
		function Esp32VoicePod(props) {
			const p = props || {};
			const esp = p.esp32 && typeof p.esp32 === "object" ? p.esp32 : {};
			const state = esp.deviceState || "";
			const active = state === "listening" || state === "speaking";
			const recent = Array.isArray(esp.recent) ? esp.recent.slice(-3) : [];
			const online = Array.isArray(esp.devices) ? esp.devices.length : 0;
			return h(StageGlass, { className: "fy-pod-voice", title: "小智语音", attrs: { "data-pod": "voice", "data-state": state || "offline" },
				extra: h("span", { className: "fy-voice-state is-" + (state || "offline") }, h(StatusDot, { state: online ? "ok" : (esp.running ? "warn" : "off") }), stageEspStateLabel(online ? state : "offline")) },
				h("div", { className: "fy-spectrum" + (active ? " is-active" : ""), "aria-hidden": "true" },
					[0, 1, 2, 3, 4].map((i) => h("i", { key: i, style: { animationDelay: (i * 0.13) + "s" } }))),
				h(LatencyWaterfall, { latency: esp.latency }),
				recent.length
					? h("div", { className: "fy-voice-chat" }, recent.map((r, i) => h("div", { className: "fy-drw-bubble " + (r && r.role === "assistant" ? "assistant" : "user"), key: i },
						h("b", null, r && r.role === "assistant" ? "她" : "你"), short(r && r.text, 70))))
					: null);
		}

		// ===== 记忆星海跳转卡 =====
		function MemoryGalaxyCard(props) {
			const p = props || {};
			const st = p.stats && typeof p.stats === "object" ? p.stats : {};
			const go = () => {
				const ok = navigateToPanel("feiyu-memory");
				if (!ok && p.onNavFail) p.onNavFail();
			};
			const cell = (label, value, key) => h("div", { className: "fy-galaxy-cell", key: key }, h("b", null, String(value || 0)), h("span", null, label));
			return h(StageGlass, { className: "fy-pod-galaxy", attrs: { "data-pod": "galaxy" } },
				h("div", { className: "fy-galaxy-grid" },
					cell("记忆", st.memoryTotal, "t"), cell("今日", st.memoryToday, "d"), cell("待复习", st.memoryDue, "r"), cell("提醒", st.alarmsPending, "a")),
				h("button", { type: "button", className: "fy-galaxy-go", "data-act": "galaxy", onClick: go },
					h(GalaxyIcon, { size: 16 }), "进入记忆星海", h(ArrowUpRightIcon, { size: 14 })));
		}

		function StageWingLeft(props) {
			const p = props || {};
			const m = p.model || {};
			return h("aside", { className: "fy-wing fy-wing-left", "data-wing": "left", "aria-label": "生物钟与专注" },
				h(AstrolabeDial, { clock: m.clock, nowMs: p.nowMs }),
				h(FocusCapsule, { focus: m.focus, onSwitch: p.onSwitchFocus }),
				h(DiaryPortal, { self: m.self, diary: m.diary, onOpen: p.onOpenReader }));
		}

		function StageWingRight(props) {
			const p = props || {};
			const m = p.model || {};
			return h("aside", { className: "fy-wing fy-wing-right", "data-wing": "right", "aria-label": "动态与语音" },
				h(LivePulseFeed, { feed: m.feed, nowMs: p.nowMs }),
				h(Esp32VoicePod, { esp32: m.esp32 }),
				h(MemoryGalaxyCard, { stats: m.stats, onNavFail: p.onNavFail }));
		}

		__test.AstrolabeDial = AstrolabeDial;
		__test.FocusCapsule = FocusCapsule;
		__test.DiaryPortal = DiaryPortal;
		__test.LivePulseFeed = LivePulseFeed;
		__test.Esp32VoicePod = Esp32VoicePod;
		__test.MemoryGalaxyCard = MemoryGalaxyCard;
		__test.StageWingLeft = StageWingLeft;
		__test.StageWingRight = StageWingRight;
		__test.stageMealSpans = stageMealSpans;
		__test.stageDialArc = stageDialArc;

		// ===== Top Floating Ribbon & Bottom Companion Dock =====
		// 顶部悬浮功能带（LIVE 信标 / 相位 / 体征 / 演练|真发 / Doctor / 水声 / 禅 / 演示 / ⌘K）与
		// 底部 VisionOS 风格陪伴坞（摸头·喂鱼(可拖)·戳戳·夸夸·哄睡 + 悄悄话 + 表情 / 派活 / 手账）。
		// 说明文字一律收进 <Tip>；本片段不直接发请求，全部经 props 回调。

		const STAGE_PILLS = [
			{ kind: "pet", key: "1", label: "摸头" },
			{ kind: "feed", key: "2", label: "喂鱼", draggable: true },
			{ kind: "poke", key: "3", label: "戳戳" },
			{ kind: "praise", key: "4", label: "夸夸" },
			{ kind: "goodnight", key: "5", label: "哄睡" },
		];

		const STAGE_LINK_LABELS = { live: "LIVE", connecting: "连接中", retry: "重连中", poll: "轮询", demo: "演示" };

		function StageIcon(props) {
			const name = props && props.name;
			const common = { width: 15, height: 15, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", className: "fy-ico" };
			if (name === "sound") return h("svg", common, h("path", { d: "M 2.5 6 L 5.5 6 L 9 3 L 9 13 L 5.5 10 L 2.5 10 Z" }), h("path", { d: "M 11.4 5.6 C 12.6 6.8 12.6 9.2 11.4 10.4" }));
			if (name === "mute") return h("svg", common, h("path", { d: "M 2.5 6 L 5.5 6 L 9 3 L 9 13 L 5.5 10 L 2.5 10 Z" }), h("path", { d: "M 11.5 6 L 14.5 10 M 14.5 6 L 11.5 10" }));
			if (name === "zen") return h("svg", common, h("circle", { cx: 8, cy: 8, r: 5.6 }), h("path", { d: "M 8 2.4 C 5 5 5 11 8 13.6" }));
			if (name === "face") return h("svg", common, h("circle", { cx: 8, cy: 8, r: 5.8 }), h("path", { d: "M 5.6 9.6 Q 8 12 10.4 9.6" }), h("circle", { cx: 6, cy: 6.6, r: 0.6, fill: "currentColor" }), h("circle", { cx: 10, cy: 6.6, r: 0.6, fill: "currentColor" }));
			if (name === "bolt") return h("svg", common, h("path", { d: "M 9 1.8 L 3.8 9 L 7.6 9 L 6.8 14.2 L 12.2 6.8 L 8.2 6.8 Z" }));
			if (name === "book") return h("svg", common, h("path", { d: "M 2.6 3.2 C 5 2.6 6.8 3 8 4 C 9.2 3 11 2.6 13.4 3.2 L 13.4 12.6 C 11 12 9.2 12.4 8 13.4 C 6.8 12.4 5 12 2.6 12.6 Z" }), h("path", { d: "M 8 4 L 8 13.2" }));
			if (name === "cracker") return h("svg", common, h("ellipse", { cx: 7.4, cy: 8, rx: 4.6, ry: 2.8 }), h("path", { d: "M 12 8 L 14.6 5.8 L 14.6 10.2 Z" }), h("circle", { cx: 5.6, cy: 7.4, r: 0.55, fill: "currentColor" }));
			if (name === "demo") return h("svg", common, h("path", { d: "M 3 3.4 L 13 3.4 L 13 10.6 L 3 10.6 Z" }), h("path", { d: "M 6 13.2 L 10 13.2 M 8 10.6 L 8 13.2" }));
			return null;
		}

		function TopRibbon(props) {
			const p = props || {};
			const m = p.model && typeof p.model === "object" ? p.model : {};
			const mood = m.mood || { value: 62, hunger: 0, palette: moodPalette(62, 0) };
			const stats = m.stats || { dryRun: true };
			const doctor = m.doctor || { blocker: 0, warn: 0, alerts: 0 };
			const d = new Date(Number(p.nowMs) || Date.now());
			const phase = stagePhaseOf(d.getHours());
			const daytime = d.getHours() >= 6 && d.getHours() < 18;
			const link = p.link || "connecting";
			const arcLen = 34.56;
			const arcOff = Math.round(arcLen * (1 - mood.hunger / 100) * 100) / 100;
			const alertText = doctor.blocker > 0 ? "阻断 " + doctor.blocker + (doctor.warn > 0 ? " · 注意 " + doctor.warn : "") : "注意 " + doctor.warn;
			const btn = (cls, attrs, ...children) => h("button", Object.assign({ type: "button", className: "fy-rb-btn " + cls }, attrs), ...children);

			return h("header", { className: "fy-ribbon", "aria-label": "栖境功能带" },
				h("div", { className: "fy-rb-left" },
					h("span", { className: "fy-rb-live is-" + link, "data-link": link },
						h("i", { className: "fy-rb-beacon", "aria-hidden": "true" }), STAGE_LINK_LABELS[link] || link),
					h("span", { className: "fy-rb-title" }, "大肥鱼"),
					h("span", { className: "fy-rb-phase", "data-phase": phase.key }, h("i", { "aria-hidden": "true" }, daytime ? "☀" : "☾"), phase.label + " " + stagePad2(d.getHours()) + ":" + stagePad2(d.getMinutes())),
					h(Tip, { id: "fy-rb-mood-tip", trigger: false, text: "心情 " + mood.value + "（" + (mood.palette.label || "平静") + "），驱动水面与光环的色相" },
						h("span", { className: "fy-rb-vital is-mood", tabIndex: 0, "aria-describedby": "fy-rb-mood-tip", style: { "--vital-accent": mood.palette.accent } }, "♥ ", h("b", null, String(mood.value)))),
					h(Tip, { id: "fy-rb-hunger-tip", trigger: false, text: "饥饿度 " + mood.hunger + "%，越饿呼吸越急促" },
						h("span", { className: "fy-rb-vital is-hunger", tabIndex: 0, "aria-describedby": "fy-rb-hunger-tip" },
							h("svg", { viewBox: "0 0 16 16", width: 13, height: 13, fill: "none", "aria-hidden": "true" },
								h("circle", { cx: 8, cy: 8, r: 5.5, stroke: "currentColor", strokeOpacity: 0.22, strokeWidth: 2 }),
								h("circle", { cx: 8, cy: 8, r: 5.5, stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeDasharray: String(arcLen), strokeDashoffset: String(arcOff), transform: "rotate(-90 8 8)" })),
							h("b", null, mood.hunger + "%")))),
				h("div", { className: "fy-rb-right" },
					h(Tip, { id: "fy-rb-gate-tip", trigger: false, text: "演练：只思考与记录，不向外发消息\n真发：平台与硬件动作真实生效" },
						h("span", { className: "fy-rb-gate", "aria-describedby": "fy-rb-gate-tip" },
							h(Segmented, { options: [{ value: true, label: "演练" }, { value: false, label: "真发", danger: true }], value: stats.dryRun, onChange: (v) => p.onDryRun && p.onDryRun(v) }))),
					doctor.alerts > 0
						? btn("is-alert" + (doctor.blocker > 0 ? " is-blocker" : ""), { "aria-label": "打开诊断与快修", onClick: () => p.onOpenDoctor && p.onOpenDoctor() }, h(StatusDot, { state: doctor.blocker > 0 ? "off" : "warn" }), alertText)
						: null,
					p.error ? h(Tip, { id: "fy-rb-err-tip", trigger: false, text: String(p.error) }, h("span", { className: "fy-rb-btn is-degraded", tabIndex: 0, "aria-describedby": "fy-rb-err-tip" }, h(StatusDot, { state: "warn" }), "降级")) : null,
					h(Tip, { id: "fy-rb-audio-tip", trigger: false, text: p.audioSupported === false ? "此环境不支持 WebAudio" : "水声合成器（默认静音，音量很轻）" },
						btn("fy-rb-audio" + (p.audioOn ? " on" : ""), { "aria-pressed": p.audioOn ? "true" : "false", "aria-label": p.audioOn ? "关闭水声" : "开启水声", "aria-describedby": "fy-rb-audio-tip", disabled: p.audioSupported === false, onClick: () => p.onAudio && p.onAudio(!p.audioOn) },
							h(StageIcon, { name: p.audioOn ? "sound" : "mute" }), h("span", { className: "fy-rb-lbl" }, "水声"))),
					h(Tip, { id: "fy-rb-zen-tip", trigger: false, text: "禅模式：收起两翼，只留水面、锦鲤、她与坞（F）" },
						btn("fy-rb-zen" + (p.zen ? " on" : ""), { "aria-pressed": p.zen ? "true" : "false", "aria-label": "禅模式", "aria-describedby": "fy-rb-zen-tip", onClick: () => p.onZen && p.onZen(!p.zen) },
							h(StageIcon, { name: "zen" }), h("span", { className: "fy-rb-lbl" }, "禅"))),
					h(Tip, { id: "fy-rb-demo-tip", trigger: false, text: "演示：纯内存示例数据，所有写操作被拦截，不会动真实配置" },
						btn("fy-rb-demo" + (p.demo ? " is-demo" : ""), { "aria-pressed": p.demo ? "true" : "false", "aria-describedby": "fy-rb-demo-tip", onClick: () => p.onDemo && p.onDemo(!p.demo) },
							h(StageIcon, { name: "demo" }), h("span", { className: "fy-rb-lbl" }, "演示"))),
					btn("fy-rb-cmd", { "aria-label": "打开命令舱（Ctrl+K）", onClick: () => p.onCommand && p.onCommand() }, "⌘K")));
		}

		// 派活小气泡：把常用后台动作收在一处；唱歌受 singEnabled 约束，自由刷读取实时开关状态。
		function WorkPopover(props) {
			const p = props || {};
			if (!p.open) return null;
			const busy = p.busy || "";
			const item = (kind, label, opts, disabled, tip) => {
				const el = h("button", {
					key: kind, type: "button", className: "fy-work-item", "data-act": kind, disabled: !!disabled || !!busy,
					onClick: () => p.onAction && p.onAction(kind, opts),
				}, busy === kind ? label + "…" : label);
				return tip ? h(Tip, { key: kind, id: "fy-work-tip-" + kind, trigger: false, text: tip }, el) : el;
			};
			return h("div", { className: "fy-work", role: "dialog", "aria-label": "派活", "data-popover": "work" },
				item("bili-watch", "B站静默刷一轮", {}),
				item("douyin-watch", "抖音开始看 10m", { duration: 10 }),
				item("sing", "唱一首", {}, !p.singEnabled, p.singEnabled ? null : "唱歌是实验功能，需要先在设置里开启"),
				item("voice-test", "试听音色", {}),
				h("div", { className: "fy-work-row" },
					h("span", null, "自由刷"),
					h(Toggle, { on: !!p.freedomOn, name: "stage-freedom", label: "自由刷开关", disabled: p.freedomOn === null || p.freedomOn === undefined || !!busy, onChange: (v) => p.onFreedom && p.onFreedom(v) })));
		}

		function CompanionDock(props) {
			const p = props || {};
			const fdRef = useRef({ active: false, x: 0, y: 0, moved: 0 });
			const busy = p.busy || "";

			const send = (inputEl) => {
				const el = inputEl || (p.whisperRef && p.whisperRef.current);
				const text = el && typeof el.value === "string" ? el.value.trim() : "";
				if (!text) return;
				if (el) el.value = "";
				if (p.onWhisper) p.onWhisper(text);
			};
			const capture = (e, on) => {
				try {
					const el = e && e.currentTarget;
					if (!el || e.pointerId === undefined) return;
					if (on && typeof el.setPointerCapture === "function") el.setPointerCapture(e.pointerId);
					if (!on && typeof el.releasePointerCapture === "function") el.releasePointerCapture(e.pointerId);
				} catch {}
			};
			const feedDown = (e) => {
				fdRef.current = { active: true, x: Number(e && e.clientX) || 0, y: Number(e && e.clientY) || 0, moved: 0 };
				capture(e, true);
			};
			const feedMove = (e) => {
				const f = fdRef.current;
				if (!f.active) return;
				const dx = (Number(e && e.clientX) || 0) - f.x;
				const dy = (Number(e && e.clientY) || 0) - f.y;
				f.moved = Math.max(f.moved, Math.sqrt(dx * dx + dy * dy));
				if (f.moved < 8) return;
				const phase = f.started ? "move" : "start";
				f.started = true;
				if (p.onFeedDrag) p.onFeedDrag(phase, e);
			};
			const feedUp = (e) => {
				const f = fdRef.current;
				if (!f.active) return;
				fdRef.current = { active: false, x: 0, y: 0, moved: 0 };
				capture(e, false);
				if (f.moved >= 8) { if (p.onFeedDrag) p.onFeedDrag("end", e); } else if (p.onInteract) p.onInteract("feed");
			};

			return h("nav", Object.assign({ className: "fy-dock", role: "toolbar", "aria-label": "陪伴坞" }, spotlightProps()),
				h("div", { className: "fy-dk-pills" },
					STAGE_PILLS.map((pl) => {
						const attrs = { key: pl.kind, type: "button", className: "fy-dk-pill" + (pl.draggable ? " is-drag" : "") + (busy === pl.kind ? " is-busy" : ""), "data-dock-action": pl.kind, "aria-keyshortcuts": pl.key };
						if (pl.draggable) {
							Object.assign(attrs, {
								onPointerDown: feedDown, onPointerMove: feedMove, onPointerUp: feedUp, onPointerCancel: feedUp,
								onClick: (e) => { if (!e || e.detail === 0 || e.detail === undefined) p.onInteract && p.onInteract("feed"); },
								"aria-label": "喂鱼（可拖到水晶舱上）",
							});
						} else {
							attrs.onClick = () => p.onInteract && p.onInteract(pl.kind);
						}
						return h("button", attrs,
							pl.draggable ? h(StageIcon, { name: "cracker" }) : null,
							h("span", { className: "fy-dk-lbl" }, pl.label), h("kbd", { className: "fy-dk-kbd" }, pl.key));
					})),
				h("div", { className: "fy-dk-whisper" },
					h("input", {
						ref: p.whisperRef, type: "text", className: "fy-dk-input", placeholder: "跟她悄悄说…", "aria-label": "悄悄话", autoComplete: "off", maxLength: 140,
						onKeyDown: (e) => {
							if (!e || e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
							if (e.preventDefault) e.preventDefault();
							send(e.target);
						},
					}),
					h("button", { type: "button", className: "fy-dk-send", "aria-label": "发送悄悄话", onClick: () => send(null) }, "↵")),
				h("div", { className: "fy-dk-utils" },
					h("button", { type: "button", className: "fy-dk-util" + (p.emotionOpen ? " on" : ""), "aria-pressed": p.emotionOpen ? "true" : "false", "aria-keyshortcuts": "E", "data-act": "wardrobe", onClick: () => p.onToggleEmotion && p.onToggleEmotion() },
						h(StageIcon, { name: "face" }), h("span", { className: "fy-dk-lbl" }, "21 表情"), h("kbd", { className: "fy-dk-kbd" }, "E")),
					h("button", { type: "button", className: "fy-dk-util" + (p.workOpen ? " on" : ""), "aria-pressed": p.workOpen ? "true" : "false", "data-act": "work", onClick: () => p.onToggleWork && p.onToggleWork() },
						h(StageIcon, { name: "bolt" }), h("span", { className: "fy-dk-lbl" }, "派活")),
					h("button", { type: "button", className: "fy-dk-util" + (p.readerOpen ? " on" : ""), "aria-pressed": p.readerOpen ? "true" : "false", "data-act": "reader", onClick: () => p.onOpenReader && p.onOpenReader() },
						h(StageIcon, { name: "book" }), h("span", { className: "fy-dk-lbl" }, "手账"))));
		}

		__test.TopRibbon = TopRibbon;
		__test.CompanionDock = CompanionDock;
		__test.WorkPopover = WorkPopover;

		// ===== Living Sanctuary Page (feiyu-world) =====
		// 会话侧栏「大肥鱼 · 世界」整页：水面画布 + 顶部功能带 + 左翼 / 中央水晶舱 / 右翼 + 底部陪伴坞 + 抽屉与命令舱。
		// 零写守卫、分层 Esc、1–5 / E / F / / / Ctrl+K 快捷键；演示态下所有写动作被拦截并轻提示。

		const STAGE_DEMO_REPORT = "# 今日日报（演示）\n\n- 评论 **14** 条，分享 **2** 条\n- 在 B站追了一部深海科普，顺手点赞\n- 帮主人记下周末水族馆的行程\n\n晚饭前心情最好，傍晚小睡了一会儿。";
		const STAGE_DEMO_REVIEW = "今天最开心的是被夸了两次。\n\n复盘：深夜陪聊时语气可以再轻一点，明天少打断他。";
		const STAGE_ACT_ORDER = { pet: 0, feed: 2, poke: 3, praise: 4, whisper: 1, emotion: 5, focus: 1, goodnight: 0 };

		function stageRootPoint(rootEl, clientX, clientY) {
			try {
				if (!rootEl || typeof rootEl.getBoundingClientRect !== "function") return { x: 0, y: 0 };
				const r = rootEl.getBoundingClientRect();
				return { x: (Number(clientX) || 0) - r.left, y: (Number(clientY) || 0) - r.top };
			} catch { return { x: 0, y: 0 }; }
		}

		// 元素中心（相对根容器），用于粒子 / 彗星落点；缺 DOM 时给出稳妥的兜底坐标。
		function stageCenterOf(rootEl, el, yRatio) {
			try {
				if (rootEl && el && typeof rootEl.getBoundingClientRect === "function" && typeof el.getBoundingClientRect === "function") {
					const rr = rootEl.getBoundingClientRect();
					const er = el.getBoundingClientRect();
					if (er.width || er.height) return { x: er.left - rr.left + er.width / 2, y: er.top - rr.top + er.height * (yRatio == null ? 0.5 : yRatio) };
				}
				if (rootEl && typeof rootEl.getBoundingClientRect === "function") {
					const rr = rootEl.getBoundingClientRect();
					return { x: rr.width / 2, y: rr.height * 0.45 };
				}
			} catch {}
			return { x: 0, y: 0 };
		}

		function stageHitVessel(vesselEl, clientX, clientY) {
			try {
				if (!vesselEl || typeof vesselEl.getBoundingClientRect !== "function") return false;
				const r = vesselEl.getBoundingClientRect();
				if (!r.width) return false;
				const dx = clientX - (r.left + r.width / 2);
				const dy = clientY - (r.top + r.height / 2);
				const rad = (Math.min(r.width, r.height) / 2) * 1.18;
				return dx * dx + dy * dy <= rad * rad;
			} catch { return false; }
		}

		function stageIsWater(target) {
			return !!(target && typeof target.getAttribute === "function" && target.getAttribute("data-water") === "1");
		}

		function LivingStagePage() {
			const data = useStageData();
			const model = data.model;
			const [nowMs, setNowMs] = useState(() => Date.now());
			const [zen, setZen] = useState(false);
			const [zoom, setZoom] = useState(false);
			const [audioOn, setAudioOn] = useState(false);
			const [cmdOpen, setCmdOpen] = useState(false);
			const [emotionOpen, setEmotionOpen] = useState(false);
			const [workOpen, setWorkOpen] = useState(false);
			const [drawer, setDrawer] = useState(null);
			const [preview, setPreview] = useState("");
			const [feeding, setFeeding] = useState(false);
			const [feedHot, setFeedHot] = useState(false);
			const [speech, setSpeech] = useState(null);
			const [notice, setNotice] = useState(null);
			const [reports, setReports] = useState({ report: "", review: "" });
			const [freedomOn, setFreedomOn] = useState(null);
			const [wtab, setWtab] = useState("a");
			const [busy, setBusy] = useState("");

			const rootRef = useRef(null);
			const canvasApi = useRef(null);
			const vesselRef = useRef(null);
			const tokenRef = useRef(null);
			const whisperRef = useRef(null);
			const synthRef = useRef(null);
			const aliveRef = useRef(true);
			const noticeTimer = useRef(0);
			const petPostAt = useRef(0);
			const lastFx = useRef(0);
			const hotRef = useRef(false);
			const latest = useRef(null);

			const shownEmotion = preview || data.activeEmotion;
			const pal = emotionPalette(shownEmotion);

			const synth = () => {
				if (!synthRef.current) synthRef.current = createHydroSynth();
				return synthRef.current;
			};
			const sfx = (name, arg) => {
				const s = synthRef.current;
				if (s && s.isEnabled()) s[name](arg);
			};
			const flash = (msg, err, demo) => {
				setNotice({ msg: String(msg || ""), err: !!err, demo: !!demo });
				clearTimeout(noticeTimer.current);
				noticeTimer.current = stageUnref(setTimeout(() => { if (aliveRef.current) setNotice(null); }, 3400));
			};
			const canvasCall = (name, ...args) => {
				const eng = canvasApi.current;
				if (eng && typeof eng[name] === "function") eng[name](...args);
			};

			useEffect(() => {
				aliveRef.current = true;
				const iv = stageUnref(setInterval(() => setNowMs(Date.now()), 20000));
				return () => {
					aliveRef.current = false;
					clearInterval(iv);
					clearTimeout(noticeTimer.current);
					if (synthRef.current) synthRef.current.destroy();
				};
			}, []);

			// 互动结果 → 粒子 / 彗星 / 台词 / 音效；演示与真实同一条路径。
			useEffect(() => {
				const f = data.fx;
				if (!f || f.id === lastFx.current) return undefined;
				lastFx.current = f.id;
				const at = stageCenterOf(rootRef.current, vesselRef.current, 0.5);
				if (f.source === "remote") {
					const rr = rootRef.current && rootRef.current.getBoundingClientRect ? rootRef.current.getBoundingClientRect() : null;
					canvasCall("comet", (rr ? rr.width : 400) * 0.14, 36, at.x, at.y, pal.accent, null);
				}
				canvasCall("burst", f.fx, at.x, at.y);
				setSpeech({ id: f.id, reply: f.reply, emotion: f.emotion, delta: f.delta });
				if (f.action === "pet") sfx("purr");
				else sfx("chime", STAGE_ACT_ORDER[f.action] || 0);
				return undefined;
			}, [data.fx]);

			useEffect(() => {
				if (!workOpen) return undefined;
				let live = true;
				Promise.resolve(data.loadFlags()).then((r) => { if (live && aliveRef.current && r) setFreedomOn(r.freedomOn); });
				return () => { live = false; };
			}, [workOpen]);

			// ── 动作 ──
			const act = async (kind, opts) => {
				const r = await data.runAction(kind, opts);
				if (r && r.blocked) { flash(STAGE_DEMO_NOTICE, false, true); return r; }
				if (r && r.message) flash(r.message, !r.ok);
				return r || { ok: false };
			};
			const doInteract = (kind, extra) => {
				const payload = Object.assign({ action: kind }, extra || {});
				sfx("pop");
				return data.interact(payload).then((r) => {
					if (r && r.ok === false && !data.demo) flash("互动失败：" + (r.error || "未知错误"), true);
					return r;
				});
			};
			const toggleAudio = (next) => {
				const on = synth().setEnabled(next);
				setAudioOn(!!on);
				if (next && !on) flash("此环境不支持水声", true);
				else if (on) synth().droplet();
			};
			const openChannel = (id, e) => {
				setDrawer({ type: "channel", id: id });
				setEmotionOpen(false);
				setWorkOpen(false);
				const root = rootRef.current;
				let sat = null;
				try { sat = root && typeof root.querySelector === "function" ? root.querySelector('[data-stage-ch="' + id + '"]') : null; } catch { sat = null; }
				const from = sat ? stageCenterOf(root, sat, 0.5) : (e ? stageRootPoint(root, e.clientX, e.clientY) : { x: 0, y: 0 });
				const to = stageCenterOf(root, vesselRef.current, 0.62);
				const idx = Math.max(0, STAGE_CHANNELS.findIndex((c) => c.id === id));
				canvasCall("comet", from.x, from.y, to.x, to.y, STAGE_FEED_COLORS[id] || pal.accent, () => sfx("chime", idx + 1));
				sfx("droplet");
			};
			const openReader = (tab) => {
				setDrawer({ type: "reader", tab: tab || "self" });
				setEmotionOpen(false);
				setWorkOpen(false);
			};
			const generate = async (kind) => {
				if (data.demo) {
					setReports((cur) => Object.assign({}, cur, { [kind]: kind === "report" ? STAGE_DEMO_REPORT : STAGE_DEMO_REVIEW }));
					flash(STAGE_DEMO_NOTICE, false, true);
					return;
				}
				setBusy(kind);
				const r = await act(kind);
				if (aliveRef.current) {
					setBusy("");
					if (r && r.ok && r.data) {
						const text = kind === "report" ? (r.data.markdown || "") : (r.data.text || "");
						setReports((cur) => Object.assign({}, cur, { [kind]: String(text) }));
					}
				}
			};
			const toggleZen = (next) => {
				setZen(typeof next === "boolean" ? next : !zen);
				setEmotionOpen(false);
				setWorkOpen(false);
			};
			const toggleDemo = (on) => {
				data.setDemo(!!on);
				setDrawer(null);
				flash(on ? "已进入演示（纯内存预览，写操作会被拦截）" : "已回到真实状态", false, !!on);
			};
			const handlePet = (combo) => {
				sfx("purr");
				const now = Date.now();
				if (now - petPostAt.current >= 700) {
					petPostAt.current = now;
					doInteract("pet", { combo: combo });
				} else {
					const at = stageCenterOf(rootRef.current, vesselRef.current, 0.3);
					canvasCall("burst", "hearts", at.x, at.y);
				}
			};
			const handlePoke = (count) => doInteract("poke", { combo: count });
			const handleFeedDrag = (phase, e) => {
				const tok = tokenRef.current;
				const x = Number(e && e.clientX) || 0;
				const y = Number(e && e.clientY) || 0;
				if (phase === "start") setFeeding(true);
				const pt = stageRootPoint(rootRef.current, x, y);
				if (tok && tok.style) {
					tok.style.transform = "translate(" + Math.round(pt.x - 14) + "px," + Math.round(pt.y - 14) + "px)";
					tok.style.opacity = phase === "end" ? "0" : "1";
				}
				const over = stageHitVessel(vesselRef.current, x, y);
				if (over !== hotRef.current) {
					hotRef.current = over;
					setFeedHot(over);
					setPreview(over ? "delicious" : "");
				}
				if (phase === "end") {
					setFeeding(false);
					setFeedHot(false);
					setPreview("");
					hotRef.current = false;
					if (over) doInteract("feed");
					else { canvasCall("ripple", pt.x, pt.y, 0.7); sfx("droplet"); }
				}
			};
			const pickEmotion = (emo) => {
				setPreview("");
				doInteract("emotion", { emotion: emo });
			};
			const switchFocus = (activity, min) => doInteract("focus", { activity: activity, min: min });
			const focusWhisper = () => {
				const el = whisperRef.current;
				if (el && typeof el.focus === "function") el.focus();
			};

			// ── 水面手势（只有落在 data-water 元素上才算水面）──
			const onWaterMove = (e) => {
				if (!stageIsWater(e && e.target)) { canvasCall("pointer", 0, 0, false); return; }
				const pt = stageRootPoint(rootRef.current, e.clientX, e.clientY);
				canvasCall("pointer", pt.x, pt.y, true);
			};
			const onWaterLeave = () => canvasCall("pointer", 0, 0, false);
			const onWaterDown = (e) => {
				if (!stageIsWater(e && e.target)) return;
				const pt = stageRootPoint(rootRef.current, e.clientX, e.clientY);
				canvasCall("splash", pt.x, pt.y);
				sfx("droplet");
				if (emotionOpen || workOpen) { setEmotionOpen(false); setWorkOpen(false); }
			};

			const layeredClose = (e) => {
				const stop = () => { if (e && typeof e.preventDefault === "function") e.preventDefault(); };
				if (cmdOpen) { stop(); setCmdOpen(false); return; }
				if (emotionOpen || workOpen) { stop(); setEmotionOpen(false); setWorkOpen(false); return; }
				if (drawer) { stop(); setDrawer(null); return; }
				if (zen) { stop(); setZen(false); }
			};
			latest.current = {
				cmdOpen: cmdOpen, doInteract: doInteract, layeredClose: layeredClose, toggleZen: toggleZen, focusWhisper: focusWhisper,
				toggleCmd: () => setCmdOpen((o) => !o), toggleEmotion: () => { setWorkOpen(false); setEmotionOpen((o) => !o); },
			};

			useEffect(() => {
				if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
				const onKey = (e) => {
					const L = latest.current;
					if (!L || !e || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
					const key = String(e.key || "");
					const mod = e.ctrlKey || e.metaKey;
					const stop = () => { if (typeof e.preventDefault === "function") e.preventDefault(); };
					if (mod && !e.altKey && (key === "k" || key === "K")) { stop(); L.toggleCmd(); return; }
					if (key === "Escape") { L.layeredClose(e); return; }
					if (L.cmdOpen || mod || e.altKey || stageIsEditableTarget(e.target)) return;
					if (key.length === 1 && key >= "1" && key <= "5") { stop(); L.doInteract(STAGE_PILLS[Number(key) - 1].kind); return; }
					if (key === "e" || key === "E") { stop(); L.toggleEmotion(); return; }
					if (key === "f" || key === "F") { stop(); L.toggleZen(); return; }
					if (key === "/") { stop(); L.focusWhisper(); }
				};
				window.addEventListener("keydown", onKey);
				return () => {
					if (typeof window !== "undefined" && typeof window.removeEventListener === "function") window.removeEventListener("keydown", onKey);
				};
			}, []);

			// ── 命令舱 ──
			const cmd = (id, group, title, run, extra) => Object.assign({ id: id, group: group, title: title, run: run }, extra || {});
			const commands = [
				cmd("pet", "互动", "摸摸头", () => doInteract("pet", { combo: 1 }), { shortcut: "1", keywords: ["pet", "摸头"] }),
				cmd("feed", "互动", "喂鱼干", () => doInteract("feed"), { shortcut: "2", keywords: ["feed", "喂食"] }),
				cmd("poke", "互动", "戳一戳", () => doInteract("poke", { combo: 1 }), { shortcut: "3", keywords: ["poke"] }),
				cmd("praise", "互动", "夸夸她", () => doInteract("praise", { combo: 1 }), { shortcut: "4", keywords: ["praise", "夸"] }),
				cmd("goodnight", "互动", "哄她睡觉", () => doInteract("goodnight"), { shortcut: "5", keywords: ["goodnight", "晚安"] }),
				cmd("wardrobe", "视图", emotionOpen ? "收起表情衣橱" : "打开 21 表情衣橱", () => { setWorkOpen(false); setEmotionOpen(!emotionOpen); }, { shortcut: "E", keywords: ["emotion", "表情"] }),
				cmd("zen", "视图", zen ? "退出禅模式" : "进入禅模式", () => toggleZen(), { shortcut: "F", keywords: ["zen", "禅", "沉浸"] }),
				cmd("demo", "视图", data.demo ? "退出演示" : "进入演示（只读）", () => toggleDemo(!data.demo), { badge: data.demo ? "演示中" : "只读", keywords: ["demo", "演示"] }),
				cmd("reader", "视图", "打开手账", () => openReader("self"), { keywords: ["diary", "手账", "日记"] }),
				cmd("galaxy", "跳转", "进入记忆星海", () => { if (!navigateToPanel("feiyu-memory")) flash("当前宿主不支持页面跳转", true); }, { keywords: ["memory", "记忆", "星海"] }),
				cmd("gate", "安全", model.stats.dryRun ? "切换为真发模式" : "切回演练模式", () => act("dryrun", { dryRun: !model.stats.dryRun }), { danger: !!model.stats.dryRun, badge: model.stats.dryRun ? "高危" : "安全", keywords: ["dryrun", "演练", "真发"] }),
				cmd("doctor", "安全", "打开诊断与快修", () => setDrawer({ type: "channel", id: "doctor" }), { badge: model.doctor.alerts > 0 ? model.doctor.alerts + " 项" : "正常", keywords: ["doctor", "诊断", "修复"] }),
				cmd("w-bili", "派活", "B站静默刷一轮", () => act("bili-watch"), { keywords: ["bili", "b站"] }),
				cmd("w-douyin", "派活", "抖音开始看 10m", () => act("douyin-watch", { duration: 10 }), { keywords: ["douyin", "抖音"] }),
				cmd("w-sing", "派活", "唱一首", () => act("sing"), { disabled: !model.stats.singEnabled, keywords: ["sing", "唱歌"] }),
				cmd("w-voice", "派活", "试听音色", () => act("voice-test"), { keywords: ["voice", "音色"] }),
			].concat(model.channels.map((ch) => cmd("ch-" + ch.id, "通道", "打开 " + ch.label + " 控制台", () => openChannel(ch.id, null), { keywords: [ch.id, ch.label], badge: ch.state === "ok" ? "在线" : ch.state === "warn" ? "注意" : ch.state === "off" ? "离线" : "待测" })));

			const channelDrawerOpen = !!(drawer && drawer.type === "channel");
			const readerOpen = !!(drawer && drawer.type === "reader");
			const caption = stageEmotionLabel(shownEmotion) + " · " + (model.focus.activity ? model.focus.label : "自由时间");

			return h("div", {
				className: "fy-stage fy-world" + (zen ? " is-zen" : "") + (data.demo ? " is-demo" : ""),
				ref: rootRef,
				"data-demo": data.demo ? "true" : "false", "data-zen": zen ? "true" : "false", "data-wtab": wtab, "data-link": data.link, "data-emotion": shownEmotion,
				style: { "--world-accent": pal.accent, "--world-glow": pal.glow, "--world-soft": pal.soft, "--world-hue": String(pal.h) },
			},
				h(SanctuaryCanvas, { emotion: shownEmotion, apiRef: canvasApi }),
				data.loading ? h("div", { className: "fy-world-loading", "aria-hidden": "true" }) : null,
				h(TopRibbon, {
					model: model, link: data.link, demo: data.demo, nowMs: nowMs, audioOn: audioOn, audioSupported: synth().supported(), zen: zen,
					error: data.error, onDryRun: (v) => act("dryrun", { dryRun: v }),
					onOpenDoctor: () => setDrawer({ type: "channel", id: "doctor" }), onAudio: toggleAudio, onZen: toggleZen, onDemo: toggleDemo, onCommand: () => setCmdOpen(true),
				}),
				notice
					? h("div", { className: "fy-stage-notice fy-notice" + (notice.err ? " err" : "") + (notice.demo ? " is-demo" : ""), role: notice.err ? "alert" : "status", "aria-live": "polite" },
						h("span", null, notice.msg),
						h("button", { type: "button", className: "fy-btn fy-icon-btn", "aria-label": "关闭提示", onClick: () => setNotice(null) }, "×"))
					: null,
				data.error && !data.demo && !data.loading
					? h("div", { className: "fy-world-error fy-notice err", role: "alert" },
						h("span", null, "无法读取栖境：" + short(data.error, 80)),
						h("button", { type: "button", className: "fy-btn", onClick: () => data.reload() }, "重试"))
					: null,
				h("div", { className: "fy-world-scroll", "data-water": "1", onPointerMove: onWaterMove, onPointerLeave: onWaterLeave, onPointerDown: onWaterDown },
					h("div", { className: "fy-wtabs", role: "tablist", "aria-label": "侧翼切换" },
						[["a", "作息"], ["b", "动态"]].map((t) => h("button", {
							key: t[0], type: "button", role: "tab", className: "fy-wtab" + (wtab === t[0] ? " on" : ""), "aria-selected": wtab === t[0] ? "true" : "false", "data-wtab": t[0], onClick: () => setWtab(t[0]),
						}, t[1]))),
					h("div", { className: "fy-world-grid", "data-water": "1" },
						h(StageWingLeft, { model: model, nowMs: nowMs, onSwitchFocus: switchFocus, onOpenReader: openReader }),
						h("main", { className: "fy-world-center", "data-water": "1" },
							h(SpeechBubble, { speech: speech }),
							h(CrystalVessel, {
								vesselRef: vesselRef, emotion: data.activeEmotion, previewEmotion: preview, available: model.emotions, phaseKey: model.clock.phaseKey,
								feeding: feeding, feedHot: feedHot, zoom: zoom, onZoom: setZoom, onPet: handlePet, onPoke: handlePoke,
							}),
							h("div", { className: "fy-world-caption" }, caption),
							h(ChannelArc, { channels: model.channels, activeId: channelDrawerOpen ? drawer.id : "", onOpen: openChannel })),
						h(StageWingRight, { model: model, nowMs: nowMs, onNavFail: () => flash("当前宿主不支持页面跳转", true) }))),
				h("div", { className: "fy-dock-wrap" },
					h(EmotionWardrobePopover, { open: emotionOpen, current: data.activeEmotion, preview: preview, available: model.emotions, onPreview: setPreview, onPick: pickEmotion }),
					h(WorkPopover, { open: workOpen, busy: busy, singEnabled: model.stats.singEnabled, freedomOn: freedomOn, onAction: (kind, opts) => act(kind, opts), onFreedom: async (v) => {
						const r = await act("freedom", { on: v });
						if (r && r.ok) setFreedomOn(v);
					} }),
					h(CompanionDock, {
						busy: busy, emotionOpen: emotionOpen, workOpen: workOpen, readerOpen: readerOpen, whisperRef: whisperRef,
						onInteract: (kind) => doInteract(kind, kind === "pet" || kind === "poke" || kind === "praise" ? { combo: 1 } : undefined),
						onFeedDrag: handleFeedDrag, onWhisper: (text) => doInteract("whisper", { text: text }),
						onToggleEmotion: () => { setWorkOpen(false); setEmotionOpen(!emotionOpen); }, onToggleWork: () => { setEmotionOpen(false); setWorkOpen(!workOpen); },
						onOpenReader: () => openReader("self"),
					})),
				h("div", { className: "fy-feed-token", ref: tokenRef, "aria-hidden": "true" }, h(StageIcon, { name: "cracker" })),
				h(ChannelConsoleDrawer, {
					key: channelDrawerOpen ? drawer.id : "none", open: channelDrawerOpen, channelId: channelDrawerOpen ? drawer.id : "", model: model, onClose: () => setDrawer(null),
					onAction: (kind, opts) => act(kind, opts), loadQqQr: data.loadQqQr,
				}),
				h(SanctuaryReaderDrawer, {
					open: readerOpen, tab: readerOpen ? drawer.tab : "self", model: model, reports: reports, onClose: () => setDrawer(null),
					onTab: (tab) => setDrawer({ type: "reader", tab: tab }), onGenerate: generate,
				}),
				h(CommandPalette, { open: cmdOpen, onClose: () => setCmdOpen(false), title: "大肥鱼 · 世界", placeholder: "搜索互动、通道、视图或派活…", commands: commands }));
		}

		function StageSection() {
			useStyles();
			return h(LivingStagePage);
		}

		const WorldSection = StageSection;

		__test.LivingStagePage = LivingStagePage;
		__test.StageSection = StageSection;
		__test.WorldSection = WorldSection;

		// ===== Memory Universe Data Layer =====
		// 平台/星体元数据、艾宾浩斯强度映射、36 星演示星海（纯内存、零写盘）、
		// 演示态零写守卫 guardMemDemo，以及按需懒加载的 useMemUniverse。

		const MEM_PLATFORMS = {
			bilibili: { key: "bilibili", label: "B站", sense: "视觉", dark: "#fb7299", light: "#e63e73" },
			qq: { key: "qq", label: "QQ", sense: "文字", dark: "#22d3ee", light: "#0891b2" },
			wechat: { key: "wechat", label: "微信", sense: "私语", dark: "#2ee59d", light: "#0f9d6c" },
			douyin: { key: "douyin", label: "抖音", sense: "短视频", dark: "#a855f7", light: "#8b3fd9" },
			esp32: { key: "esp32", label: "ESP32", sense: "声光", dark: "#f5b73b", light: "#d98e0b" },
			misc: { key: "misc", label: "其他", sense: "其他", dark: "#94a3b8", light: "#64748b" },
		};
		const MEM_PLATFORM_KEYS = ["bilibili", "qq", "wechat", "douyin", "esp32"];
		const MEM_KIND_LABEL = { topic: "话题", episode: "情景", fact: "事实", entity: "实体", dream: "梦境" };
		const MEM_DREAM_KIND = { replay: "重放", extract: "提炼", reorganize: "整理", forget: "遗忘", narrate: "自述" };
		const MEM_ALARM_STATE = {
			pending: "等待中", fired: "已响待确认", missed: "错过巡更", done: "已完成", acked: "已确认",
			cancelled: "已取消", canceled: "已取消", expired: "已过期", dismissed: "已忽略", closed: "已关闭",
		};
		const MEM_ALARM_TERMINAL = ["done", "acked", "cancelled", "canceled", "expired", "dismissed", "closed"];
		const MEM_DEMO_NOTICE = "演示星海：仅预览，不写入真实记忆";
		const MEM_DAY_MS = 86400000;

		function memPlatform(raw) {
			const key = galPlatformKey(raw);
			return MEM_PLATFORMS[key] || MEM_PLATFORMS.misc;
		}

		// 艾宾浩斯强度：百分比与三档语义（≥85% 牢固 / 60–85% 渐淡 / <60% 衰退）
		function memStrengthPct(strength) {
			const n = Number(strength);
			if (!Number.isFinite(n)) return 100;
			return Math.round(clampNum(n * 100, 0, 100));
		}

		function memStrengthState(strength) {
			const pct = memStrengthPct(strength);
			return pct >= 85 ? "high" : pct >= 60 ? "mid" : "low";
		}

		// 保持率曲线 R(t) = S0 · 0.97^t（t 为天）
		function memRetention(s0, days) {
			const base = clampNum(s0 == null ? 1 : s0, 0, 1);
			return base * Math.pow(0.97, Math.max(0, Number(days) || 0));
		}

		// 兼容数组 / {items} / 被展开成数字键的对象（后端 dream 带正文时会把数组展开）
		function memNormalizeList(data) {
			if (Array.isArray(data)) return data;
			if (!data || typeof data !== "object") return [];
			if (Array.isArray(data.items)) return data.items;
			const out = [];
			for (const key of Object.keys(data)) {
				if (/^\d+$/.test(key) && data[key] && typeof data[key] === "object") out.push(data[key]);
			}
			return out;
		}

		function memAsArray(value) {
			if (Array.isArray(value)) return value.map(String);
			if (value === undefined || value === null || value === "") return [];
			return [String(value)];
		}

		const memWeekdayOf = (day) => {
			const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ""));
			if (!m) return "";
			const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
			return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()] || "";
		};

		const memDayShift = (now, back) => {
			const d = new Date(now);
			return localDayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12, 0, 0).getTime());
		};

		function memIsEditable(target) {
			if (!target || typeof target !== "object") return false;
			const tag = String(target.tagName || "").toUpperCase();
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
			return !!target.isContentEditable;
		}

		// 演示态零写守卫：演示星海里的任何写操作都只给温和提示，绝不触达后端
		function guardMemDemo(demo, fn) {
			if (demo) return { ok: false, demo: true, notice: MEM_DEMO_NOTICE };
			return typeof fn === "function" ? fn() : undefined;
		}

		// ── 36 星演示星海：与真实 /memory/v2 同形状，纯内存快照 ──────────────────
		function memBuildDemo(now) {
			const base = new Date(now);
			const atOf = (back, hh, mm, idx) => {
				const t = new Date(base.getFullYear(), base.getMonth(), base.getDate() - back, hh, mm, 0).getTime();
				return back === 0 ? Math.min(t, now - (idx + 1) * 420000) : t;
			};

			const topics = [
				{ id: "tp-sea", label: "看海计划", kw: ["海", "日出", "礁石"], epCount: 4 },
				{ id: "tp-radio", label: "深夜电台", kw: ["电台", "晚风", "配乐"], epCount: 3 },
				{ id: "tp-xiaozhi", label: "小智声光改造", kw: ["灯环", "呼吸灯", "律动"], epCount: 2 },
				{ id: "tp-food", label: "美食探店", kw: ["火锅", "咖啡"], epCount: 2 },
				{ id: "tp-anime", label: "动漫追番", kw: ["芙莉莲", "孤独摇滚"], epCount: 2 },
				{ id: "tp-dream", label: "梦境碎片", kw: ["发光", "鱼"], epCount: 1 },
				{ id: "tp-growth", label: "自我成长", kw: ["早睡", "手账"], epCount: 3 },
			];

			// [id, 几天前, 时, 分, 平台, 说话人, 摘要, 话题, 强度, 到期, 衰退, 显著度, 额外话题]
			const rows = [
				["ep-01", 0, 9, 12, "esp32", "主人", "清晨对小智说想去看海，让它查一查今天的潮汐", "tp-sea", 0.96, 0, 0, 0.8, ["tp-xiaozhi"]],
				["ep-02", 0, 11, 40, "qq", "主人", "在 QQ 上约好周六去礁石滩看日出", "tp-sea", 0.92, 0, 0, 0.9, []],
				["ep-03", 0, 21, 5, "bilibili", "夜航频道", "B站直播间放起海边主题的配乐，聊了会儿旧电影", "tp-radio", 0.81, 0, 0, 0.5, ["tp-sea"]],
				["ep-04", 1, 23, 30, "wechat", "主人", "在微信里分享了深夜电台点播的《晚风》", "tp-radio", 0.74, 0, 0, 0.6, ["tp-growth"]],
				["ep-05", 1, 19, 20, "douyin", "主人", "抖音刷到一家藏在巷子里的潮汕牛肉火锅", "tp-food", 0.66, 0, 0, 0.5, []],
				["ep-06", 1, 14, 8, "esp32", "主人", "给小智换了呼吸灯：靠近时是蓝色，难过时变暗紫", "tp-xiaozhi", 0.88, 0, 0, 0.85, []],
				["ep-07", 1, 10, 15, "qq", "阿强", "阿强问怎么让小智的灯光跟着音乐律动", "tp-xiaozhi", 0.58, 1, 1, 0.45, []],
				["ep-08", 2, 22, 46, "bilibili", "主人", "追到《葬送的芙莉莲》第 22 话，感慨了很久", "tp-anime", 0.52, 1, 1, 0.7, ["tp-growth"]],
				["ep-09", 2, 18, 30, "douyin", "主人", "刷到《孤独摇滚》的剪辑，想把主题曲做成唤醒铃", "tp-anime", 0.7, 0, 0, 0.6, ["tp-xiaozhi"]],
				["ep-10", 2, 8, 55, "wechat", "主人", "对小肥鱼说最近总是睡不好，想早点睡", "tp-growth", 0.47, 1, 1, 0.75, []],
				["ep-11", 6, 20, 10, "qq", "主人", "立下目标：每天写三行手账", "tp-growth", 0.41, 1, 1, 0.55, []],
				["ep-12", 9, 13, 20, "douyin", "主人", "探店拿铁艺术咖啡馆，点了海盐焦糖拿铁", "tp-food", 0.38, 0, 1, 0.4, ["tp-dream"]],
				["ep-13", 14, 23, 50, "esp32", "主人", "梦见自己变成一条会发光的鱼，游过整座城市", "tp-dream", 0.55, 0, 1, 0.65, []],
				["ep-14", 21, 19, 5, "bilibili", "主人", "看了深夜电台主播的年度回顾，听哭了", "tp-radio", 0.33, 1, 1, 0.5, []],
				["ep-15", 34, 16, 40, "wechat", "主人", "和朋友约定春天去看海，要带上相机", "tp-sea", 0.29, 1, 1, 0.6, []],
				["ep-16", 64, 12, 0, "qq", "主人", "第一次对大肥鱼说：谢谢你一直陪我", "tp-growth", 0.22, 1, 1, 0.95, []],
			];

			const nodes = topics.map((t) => ({
				id: t.id, kind: "topic", label: t.label, kw: t.kw, epCount: t.epCount, strength: 1, parent: null,
			}));
			const edges = [];
			const episodes = [];
			rows.forEach((r, idx) => {
				const at = atOf(r[1], r[2], r[3], idx);
				const ep = {
					id: r[0], kind: "episode", label: r[6].slice(0, 36), summary: r[6], at: at, day: localDayOf(at),
					platform: r[4], who: { name: r[5], kind: r[5] === "主人" ? "owner" : "group_member" },
					salience: r[11], strength: r[8], due: !!r[9], decayed: !!r[10], topics: [r[7]].concat(r[12]),
				};
				episodes.push(ep);
				nodes.push(ep);
				for (const tid of ep.topics) edges.push({ from: ep.id, to: tid, kind: "topic" });
			});

			const facts = [
				{ id: "fa-sunrise", kind: "fact", label: "主人喜欢看日出", conf: 0.92, disputed: false, epIds: ["ep-01", "ep-02"], strength: 1 },
				{ id: "fa-night", kind: "fact", label: "主人常熬夜到零点后", conf: 0.64, disputed: true, epIds: ["ep-04", "ep-08", "ep-10"], strength: 1 },
				{ id: "fa-hotpot", kind: "fact", label: "主人偏爱潮汕牛肉火锅", conf: 0.8, disputed: false, epIds: ["ep-05"], strength: 1 },
				{ id: "fa-journal", kind: "fact", label: "主人想养成写手账的习惯", conf: 0.71, disputed: false, epIds: ["ep-11"], strength: 1 },
				{ id: "fa-frieren", kind: "fact", label: "主人在追《葬送的芙莉莲》", conf: 0.86, disputed: false, epIds: ["ep-08", "ep-09"], strength: 1 },
			];
			const entities = [
				{ id: "en-rock", kind: "entity", label: "礁石滩", epIds: ["ep-02", "ep-15"], strength: 1 },
				{ id: "en-ring", kind: "entity", label: "小智灯环", epIds: ["ep-06", "ep-07"], strength: 1 },
				{ id: "en-frieren", kind: "entity", label: "芙莉莲", epIds: ["ep-08", "ep-09"], strength: 1 },
				{ id: "en-cafe", kind: "entity", label: "拿铁艺术咖啡馆", epIds: ["ep-12"], strength: 1 },
			];
			for (const f of facts) {
				nodes.push(f);
				for (const e of f.epIds) edges.push({ from: f.id, to: e, kind: "evidence" });
			}
			for (const en of entities) {
				nodes.push(en);
				for (const e of en.epIds) edges.push({ from: e, to: en.id, kind: "mentions" });
			}
			edges.push({ from: "fa-sunrise", to: "tp-sea", kind: "relates" });
			edges.push({ from: "fa-frieren", to: "en-frieren", kind: "relates" });
			edges.push({ from: "en-ring", to: "tp-xiaozhi", kind: "relates" });

			const dreams = [
				{ id: "dr-1", day: memDayShift(now, 0), at: atOf(0, 3, 10, 9), dreamKind: "replay", conf: 0.82, prov: ["ep-01", "ep-02"], topics: ["tp-sea", "tp-xiaozhi"],
					text: "重放：礁石滩的日出把海面染成粉金色，小智在潮声里轻轻亮了一下。" },
				{ id: "dr-2", day: memDayShift(now, 1), at: atOf(1, 3, 40, 0), dreamKind: "extract", conf: 0.74, prov: ["ep-04", "ep-08", "ep-10"], topics: ["tp-radio", "tp-growth"],
					text: "提炼：失眠并不孤单，追番、电台与深夜的屏幕光连成了同一条夜路。" },
				{ id: "dr-3", day: memDayShift(now, 2), at: atOf(2, 4, 5, 0), dreamKind: "reorganize", conf: 0.69, prov: ["ep-02", "ep-15"], topics: ["tp-sea"],
					text: "整理：把三段看海的约定编成一条海岸线，终点是春天的那台相机。" },
				{ id: "dr-4", day: memDayShift(now, 9), at: atOf(9, 3, 20, 0), dreamKind: "forget", conf: 0.58, prov: ["ep-12"], topics: ["tp-food", "tp-dream"],
					text: "遗忘：咖啡馆的名字慢慢淡去，只留下海盐焦糖的那一点甜。" },
			];
			for (const d of dreams) {
				nodes.push({
					id: d.id, kind: "dream", label: d.text.slice(0, 36), text: d.text, dreamKind: d.dreamKind,
					at: d.at, conf: d.conf, prov: d.prov, topics: d.topics, strength: 1,
				});
				for (const p of d.prov) edges.push({ from: d.id, to: p, kind: "dream-prov" });
				for (const t of d.topics) edges.push({ from: d.id, to: t, kind: "topic" });
			}
			const topicLinks = [["tp-sea", "tp-radio"], ["tp-radio", "tp-dream"], ["tp-xiaozhi", "tp-radio"], ["tp-anime", "tp-growth"],
				["tp-growth", "tp-dream"], ["tp-food", "tp-sea"], ["tp-anime", "tp-xiaozhi"]];
			for (const pair of topicLinks) edges.push({ from: pair[0], to: pair[1], kind: "relates" });

			const dayKeys = [memDayShift(now, 0), memDayShift(now, 1), memDayShift(now, 2)];
			const mkStory = (day, title, threads, digest, open, line) => ({
				v: 1, day: day, builtAt: now - 3600000, method: "demo", title: title, journalLine: line,
				threads: threads.map((t, i) => ({ id: "th-" + day + "-" + i, title: t[0], bullets: t[1].map((b) => ({ text: b[0], epIds: b[1] })) })),
				owner: { digest: digest }, open: open,
			});
			const stories = {};
			stories[dayKeys[0]] = mkStory(dayKeys[0], "海风与晨光", [
				["看海计划", [["清晨向小智提起想去看海，顺手查了潮汐", ["ep-01"]], ["在 QQ 上敲定周六去礁石滩看日出", ["ep-02"]]]],
				["深夜电台", [["夜航频道放起海边主题的配乐，聊了会儿旧电影", ["ep-03"]]]],
			], "今天的主人像一杯加了海盐的柠檬水，清爽，带着一点向往。", ["周六 5:40 的日出还没定闹钟", "要不要带那台旧相机？"], "看海的约定落了地，海风提前来了。");
			stories[dayKeys[1]] = mkStory(dayKeys[1], "灯光与晚风", [
				["小智声光改造", [["把呼吸灯改成靠近蓝、难过暗紫的情绪色", ["ep-06"]], ["阿强来问律动灯效的做法", ["ep-07"]]]],
				["深夜电台", [["把《晚风》点给了电台，夜里反复听", ["ep-04"]]]],
				["美食探店", [["刷到巷子里的潮汕牛肉火锅，记在心里", ["ep-05"]]]],
			], "把对小智的喜欢，变成了一种灯光语言。", ["阿强想要律动灯效的教程"], "灯光有了心情，晚风点给了夜晚。");
			stories[dayKeys[2]] = mkStory(dayKeys[2], "夜追与失眠", [
				["动漫追番", [["追到芙莉莲第 22 话，感慨了很久", ["ep-08"]], ["想把《孤独摇滚》主题曲做成唤醒铃", ["ep-09"]]]],
				["自我成长", [["清晨说起总睡不好，想早点睡", ["ep-10"]]]],
			], "追番追到很晚，却在清晨说想早睡，这份矛盾很可爱。", ["把主题曲做成唤醒铃"], "夜追的番和清晨的早睡愿望撞在了一起。");

			const journalLines = [
				{ day: dayKeys[0], rev: 1, at: now - 1800000, storyId: "story-" + dayKeys[0], text: stories[dayKeys[0]].journalLine, hash: "dm0" },
				{ day: dayKeys[1], rev: 2, at: now - 90000000, storyId: "story-" + dayKeys[1], text: stories[dayKeys[1]].journalLine, hash: "dm1" },
				{ day: dayKeys[2], rev: 1, at: now - 176000000, storyId: "story-" + dayKeys[2], text: stories[dayKeys[2]].journalLine, hash: "dm2" },
				{ day: memDayShift(now, 6), rev: 1, at: now - 6 * MEM_DAY_MS, storyId: "", text: "立下写手账的小目标，第一行写的是“谢谢今天”。", hash: "dm6" },
				{ day: memDayShift(now, 9), rev: 3, at: now - 9 * MEM_DAY_MS, storyId: "", text: "海盐焦糖拿铁的甜，是这一周最确定的小幸福。", hash: "dm9" },
			];

			const timelineDays = [];
			for (const key of dayKeys) {
				const list = episodes.filter((e) => e.day === key).sort((a, b) => a.at - b.at);
				if (!list.length) continue;
				timelineDays.push({
					day: key, title: stories[key] ? stories[key].title : key, count: list.length,
					items: list.map((e) => ({ id: e.id, at: e.at, who: e.who, text: e.summary, scope: "private", storyThread: null, platform: e.platform })),
				});
			}

			const review = episodes.filter((e) => ["ep-07", "ep-08", "ep-10", "ep-11", "ep-12", "ep-14", "ep-15", "ep-16"].includes(e.id)).map((e) => {
				const age = Math.max(1, Math.round((now - e.at) / MEM_DAY_MS));
				return {
					id: e.id, strength: e.strength, hits: Math.max(1, Math.round(e.strength * 6)), lastHit: e.at,
					stabilityDays: Math.max(1, Math.round(age * e.strength)), nextAt: e.due ? now - 2 * 3600000 : now + 2 * MEM_DAY_MS,
					lapses: e.decayed ? Math.min(4, 1 + Math.floor(age / 20)) : 0, lastGrade: e.decayed ? 2 : 4, reviews: Math.max(1, Math.round(e.strength * 8)),
					due: e.due, decayed: e.decayed, text: e.summary,
				};
			});

			const alarms = [
				{ id: "al-1", text: "周六 5:40 起床去看日出", state: "pending", dueAt: now + 2 * 3600000 + 600000, acks: 0 },
				{ id: "al-2", text: "该睡觉了，今晚别再追番", state: "fired", dueAt: now - 22 * 60000, acks: 0 },
				{ id: "al-3", text: "给小智的灯环充电", state: "missed", dueAt: now - 26 * 3600000, acks: 0 },
			];

			const prose = [
				"# 昨夜的梦境手记",
				"",
				"> 海面在凌晨三点亮起来，像一整片被唤醒的星海。",
				"",
				"## 重放",
				"- **礁石滩**的日出把海面染成粉金色",
				"- 小智的灯环在潮声里轻轻亮了一下",
				"",
				"## 提炼",
				"失眠并不孤单：追番、电台与深夜的屏幕光，连成了同一条*夜路*。",
			].join("\n");

			const self = {
				owner: "主人是一位喜欢海、晚风与旧电影的夜行者；习惯把心事说给小智听，也在慢慢学着早点睡。",
				self: "我是大肥鱼，住在主人的桌面和小智的灯环里。我记得潮汐的约定、深夜电台的晚风，也记得第一次被说“谢谢”的那天。",
				narrative: "这一周，我们的故事从一个看海的约定开始：灯光学会了情绪，夜晚多了一首点给自己的歌。我想继续做那个在清晨提醒带伞、在深夜轻声说晚安的朋友。",
				meta: {
					version: 14, updatedAt: now - 5400000, lastSection: "self",
					lastReason: "看海约定落地，补充了“清晨提醒”这一项自我认知", prov: ["ep-01", "ep-02", "ep-10"],
				},
				history: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ file: "me-v" + (14 - i) + ".md", at: now - (i * 2 + 1) * MEM_DAY_MS })),
				wins: [
					{ id: "wn-1", at: now - 3600000, source: "intent", ref: "ep-02", text: "帮主人约好了周六的日出", evidence: ["ep-02"] },
					{ id: "wn-2", at: now - 86400000, source: "delivery", ref: "ep-06", text: "把呼吸灯的情绪色送到了小智", evidence: ["ep-06"] },
					{ id: "wn-3", at: now - 2 * 86400000, source: "intent", ref: "ep-10", text: "记住了主人想早睡的心愿", evidence: ["ep-10"] },
				],
			};

			return {
				now: now,
				galaxy: {
					nodes: nodes, edges: edges, updatedAt: now,
					stats: { totalNodes: nodes.length, totalEdges: edges.length, episodes: episodes.length, today: 3, due: review.filter((r) => r.due).length, alarms: 1, mode: "live" },
				},
				overview: {
					mode: "live",
					counts: { today: 3, total: episodes.length, due: review.filter((r) => r.due).length, alarms: 1, contacts: 3, groups: 1 },
					lastStory: { day: dayKeys[0], builtAt: now - 3600000, threads: 2 }, lastConsolidate: null, errors: [],
				},
				timeline: { days: timelineDays, errors: [] },
				stories: stories,
				journal: { month: localMonthOf(now), lines: journalLines, errors: [] },
				dream: Object.assign(dreams.map((d) => ({ id: d.id, day: d.day, kind: d.dreamKind, text: d.text, prov: d.prov, topics: d.topics, conf: d.conf })),
					{ proseDay: dayKeys[1], prose: prose }),
				self: self,
				review: review,
				alarms: alarms,
				topics: topics,
				facts: facts,
				episodes: episodes,
			};
		}

		const MEM_DEMO_UNIVERSE = memBuildDemo(Date.now());

		// 演示态溯源：按同形状拼出原文 → 情景 → 故事 → 话题 / 事实 / 闹钟链
		function memDemoEpisode(demo, id) {
			const key = String(id || "");
			const ep = demo.episodes.find((e) => e.id === key);
			if (!ep) {
				return { ep: null, raw: null, story: null, topics: [], facts: [], alarms: [], trace: [{ kind: "ep", id: key, status: "missing" }], errors: [] };
			}
			const story = demo.stories[ep.day] || null;
			const topics = ep.topics.map((tid, i) => {
				const t = demo.topics.find((x) => x.id === tid);
				return { id: tid, name: t ? t.label : tid, score: Math.round((0.92 - i * 0.18) * 100) / 100, via: "kw" };
			});
			const facts = demo.facts.filter((f) => f.epIds.includes(key)).map((f) => ({
				id: f.id, s: "主人", p: "·", o: f.label, status: f.disputed ? "disputed" : "active", conf: f.conf,
			}));
			const alarms = key === "ep-02" ? demo.alarms.filter((a) => a.id === "al-1") : key === "ep-10" ? demo.alarms.filter((a) => a.id === "al-2") : [];
			const trace = [{ kind: "raw", id: "raw-" + key, status: "ok" }, { kind: "ep", id: key, status: "ok", at: ep.at }];
			trace.push({ kind: "story", id: ep.day, status: story ? "ok" : "missing" });
			for (const t of topics) trace.push({ kind: "topic", id: t.id, status: "ok" });
			for (const f of facts) trace.push({ kind: "fact", id: f.id, status: "ok" });
			for (const a of alarms) trace.push({ kind: "alarm", id: a.id, status: "ok" });
			return {
				ep: { id: key, at: ep.at, day: ep.day, who: ep.who, where: { platform: ep.platform, chat: "demo:" + ep.platform }, scope: "private", gist: ep.summary, quote: ep.summary, salience: ep.salience },
				raw: { id: "raw-" + key, ep: key, at: ep.at, day: ep.day, platform: ep.platform, chat: "demo:" + ep.platform, scope: "private", who: ep.who, text: ep.summary, vis: { v: 2, cls: "owner", aud: ["owner"] } },
				story: story, topics: topics, facts: facts, alarms: alarms, trace: trace, errors: [],
			};
		}

		function memDemoView(demo, key) {
			if (key === "galaxy") return demo.galaxy;
			if (key === "overview") return demo.overview;
			if (key === "timeline") return demo.timeline;
			if (key === "journal") return demo.journal;
			if (key === "dream") return demo.dream;
			if (key === "self") return demo.self;
			if (key === "review") return demo.review;
			if (key === "alarms") return demo.alarms;
			if (key.indexOf("story:") === 0) return demo.stories[key.slice(6)] || null;
			return null;
		}

		// 缓存键 → 真实后端视图与参数
		function memSpecOf(key) {
			if (key === "timeline") return { view: "timeline", params: { limit: 120 } };
			if (key === "journal") return { view: "journal", params: { month: localMonth(), lines: 40 } };
			if (key === "dream") return { view: "dream", params: { limit: 30 } };
			if (key === "review") return { view: "review", params: { state: "all" } };
			if (key.indexOf("story:") === 0) return { view: "story", params: { day: key.slice(6) } };
			return { view: key, params: {} };
		}

		const MEM_REASONS = {
			"empty-text": "提醒内容不能为空", "layer-off": "闹钟层还没有开启", "not-found": "没有找到这条闹钟", "lock-busy": "系统正忙，请稍后重试",
		};

		async function memPost(path, body) {
			try {
				const r = await fetch(API + path, {
					method: "POST", cache: "no-store", credentials: "same-origin",
					headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}),
				});
				const text = await r.text();
				let data = {};
				try { data = text ? JSON.parse(text) : {}; } catch { data = { ok: false, error: r.status + " 非 JSON 响应" }; }
				const ok = !!(r.ok && data.ok !== false);
				return { ok: ok, data: data, error: ok ? "" : String(data.error || MEM_REASONS[data.reason] || data.reason || ("HTTP " + r.status)) };
			} catch (e) {
				return { ok: false, data: null, error: String((e && e.message) || e) };
			}
		}

		// 记忆宇宙数据钩子：首屏只拉 galaxy + overview，其余随镜头懒加载；真实 ↔ 演示即时切换
		function useMemUniverse() {
			const [demo, setDemoState] = useState(false);
			const [cache, setCache] = useState({});
			const [trace, setTrace] = useState(null);
			const cacheRef = useRef({});
			const demoRef = useRef(false);
			const aliveRef = useRef(true);
			const traceRef = useRef(null);
			demoRef.current = demo;
			traceRef.current = trace;

			useEffect(() => {
				aliveRef.current = true;
				return () => { aliveRef.current = false; };
			}, []);

			const put = useCallback((key, entry) => {
				if (!aliveRef.current) return;
				const next = Object.assign({}, cacheRef.current);
				next[key] = entry;
				cacheRef.current = next;
				setCache(next);
			}, []);

			const load = useCallback(async (key) => {
				const spec = memSpecOf(key);
				put(key, { status: "loading" });
				try {
					const r = await memoryView(spec.view, spec.params);
					put(key, { status: "ok", data: r.data });
				} catch (e) {
					put(key, { status: "error", error: String((e && e.message) || e) });
				}
			}, [put]);

			const ensure = useCallback((keys) => {
				if (demoRef.current) return;
				for (const key of keys) {
					if (!cacheRef.current[key]) load(key);
				}
			}, [load]);

			const loadTrace = useCallback(async (id) => {
				const target = String(id || "");
				if (!target) return;
				if (demoRef.current) {
					setTrace({ id: target, status: "ok", data: memDemoEpisode(MEM_DEMO_UNIVERSE, target) });
					return;
				}
				setTrace({ id: target, status: "loading" });
				try {
					const r = await memoryView("episode", { id: target });
					if (aliveRef.current) setTrace({ id: target, status: "ok", data: r.data });
				} catch (e) {
					if (aliveRef.current) setTrace({ id: target, status: "error", error: String((e && e.message) || e) });
				}
			}, []);

			const closeTrace = useCallback(() => setTrace(null), []);

			const setDemo = useCallback((on) => {
				demoRef.current = !!on;
				setDemoState(!!on);
				setTrace(null);
			}, []);

			const refresh = useCallback(() => {
				if (!demoRef.current) {
					for (const key of Object.keys(cacheRef.current)) load(key);
				}
				const cur = traceRef.current;
				if (cur && cur.id) loadTrace(cur.id);
			}, [load, loadTrace]);

			// 写操作：演示星海里一律被 guardMemDemo 拦下，真实态成功后重拉受影响视图
			const act = useCallback((kind, payload) => guardMemDemo(demoRef.current, async () => {
				const res = kind === "alarm"
					? await memPost("/memory/alarm", payload)
					: await memPost("/memory/review/touch", payload);
				if (res.ok) {
					for (const key of kind === "alarm" ? ["alarms", "overview"] : ["review", "galaxy", "overview"]) {
						if (cacheRef.current[key]) load(key);
					}
				}
				return res;
			}), [load]);

			const get = (key) => (demo ? { status: "ok", data: memDemoView(MEM_DEMO_UNIVERSE, key) } : cache[key]);
			const galaxy = get("galaxy");
			const gdata = galaxy && galaxy.status === "ok" && galaxy.data ? galaxy.data : null;
			const nodes = gdata && Array.isArray(gdata.nodes) ? gdata.nodes : [];
			const edges = gdata && Array.isArray(gdata.edges) ? gdata.edges : [];

			return {
				demo: demo,
				setDemo: setDemo,
				get: get,
				ensure: ensure,
				refresh: refresh,
				reload: load,
				act: act,
				trace: trace,
				openTrace: loadTrace,
				closeTrace: closeTrace,
				galaxy: galaxy,
				nodes: nodes,
				edges: edges,
				stats: gdata && gdata.stats ? gdata.stats : null,
				suggestDemo: !demo && !!gdata && nodes.length < 3,
				graphKey: (demo ? "demo:" : "live:") + (gdata ? Number(gdata.updatedAt || 0) + ":" + nodes.length + ":" + edges.length : "none"),
			};
		}

		__test.MEM_DEMO_UNIVERSE = MEM_DEMO_UNIVERSE;
		__test.guardMemDemo = guardMemDemo;
		__test.memStrengthPct = memStrengthPct;
		__test.memStrengthState = memStrengthState;
		__test.memRetention = memRetention;
		__test.memNormalizeList = memNormalizeList;
		__test.memDemoEpisode = memDemoEpisode;
		__test.memBuildDemo = memBuildDemo;

		// ===== Galaxy Physics (记忆星海 · 纯数学内核) =====
		// 零 DOM、零 Math.random（全部走确定性哈希种子），整段可在 Node 里单测。
		// 世界坐标以 (0,0) 为星海中心；速度 Verlet 积分 + 80px 空间网格斥力（无 O(N²) 全对遍历）。

		const GAL_FIELDS = [
			{ id: "constellation", label: "星座凝聚", tip: "沿关联边的弹簧牵引加上温和的中心引力，同一话题的记忆自然抱团成星座。" },
			{ id: "platforms", label: "五感星域", tip: "五个平台各自拥有一口引力井，情景记忆按来源落入对应星域。" },
			{ id: "spiral", label: "时光螺旋", tip: "阿基米德螺线：最新的记忆在核心，越久远越向外盘旋；同心光环标出 1 / 7 / 30 天。" },
			{ id: "ebbinghaus", label: "遗忘潮汐", tip: "按艾宾浩斯保持率分层：牢固的记忆亮在中心，衰退或到期的漂向外缘琥珀与珊瑚色暮光带。" },
		];

		const GAL_PLATFORM_ORDER = ["bilibili", "qq", "wechat", "douyin", "esp32"];
		const GAL_EDGE_LEN = { parent: 122, topic: 96, "dream-prov": 128, evidence: 84, mentions: 88, relates: 108 };
		const GAL_DEFAULT_EDGE_LEN = 100;
		const GAL_DAY_MS = 86400000;
		const GAL_REPEL_CELL = 80;
		const GAL_ALPHA_MIN = 0.0025;
		const GAL_ALPHA_TAU = 0.8;
		const GAL_MORPH_SEC = 0.9;
		const GAL_WELL_RADIUS = 300;
		const GAL_K = { spring: 7.5, field: 15, center: 0.3, repel: 3400, damp: 5.6, vmax: 900 };
		const GAL_ZOOM_MIN = 0.35;
		const GAL_ZOOM_MAX = 3.2;

		function galHash(input) {
			let acc = 2166136261;
			const s = String(input);
			for (let i = 0; i < s.length; i++) {
				acc ^= s.charCodeAt(i);
				acc = Math.imul(acc, 16777619);
			}
			return acc >>> 0;
		}

		// 0..1 的确定性伪随机：同一 (seed, salt) 永远同一结果
		function galUnit(seed, salt) {
			let t = (galHash(String(seed) + "|" + String(salt || 0)) + 0x6d2b79f5) >>> 0;
			t = Math.imul(t ^ (t >>> 15), t | 1);
			t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		}

		function galFieldId(field) {
			const raw = field && typeof field === "object" ? field.id : field;
			for (const f of GAL_FIELDS) if (f.id === raw) return f.id;
			return "constellation";
		}

		function galPlatformKey(raw) {
			const s = String(raw == null ? "" : raw).trim().toLowerCase();
			if (!s) return "";
			if (s === "bilibili" || s === "bili" || s === "b站" || s === "bz") return "bilibili";
			if (s === "qq" || s === "napcat") return "qq";
			if (s === "wechat" || s === "weixin" || s === "wx" || s === "微信") return "wechat";
			if (s === "douyin" || s === "dy" || s === "tiktok" || s === "抖音") return "douyin";
			if (s === "esp32" || s === "xiaozhi" || s === "小智" || s === "voice" || s === "esp") return "esp32";
			return "";
		}

		function galNodeRadius(n) {
			const kind = n && n.kind;
			if (kind === "topic") {
				const ep = Math.max(0, Number(n.epCount) || 0);
				return Math.round(clampNum(15 + Math.sqrt(ep) * 3, 15, 30) * 10) / 10;
			}
			if (kind === "episode") {
				const sal = n.salience == null ? 0.5 : clampNum(n.salience, 0, 1);
				return Math.round((5.5 + sal * 3.5) * 10) / 10;
			}
			if (kind === "fact") return 8.5;
			if (kind === "entity") return 8;
			if (kind === "dream") return 11;
			return 6;
		}

		function galNodeMass(kind) {
			return kind === "topic" ? 3.2 : kind === "dream" ? 1.6 : kind === "fact" || kind === "entity" ? 1.3 : 1;
		}

		// 保持率 → 艾宾浩斯半径：strength 越高越靠近中心，到期/衰退再往外推一截
		function galRetentionRadius(strength, due) {
			const s = clampNum(strength == null ? 1 : strength, 0, 1);
			return 96 + 360 * Math.pow(1 - s, 0.85) + (due ? 34 : 0);
		}

		function galPlatformWells() {
			const out = {};
			for (let i = 0; i < GAL_PLATFORM_ORDER.length; i++) {
				const angle = -Math.PI / 2 + (i * Math.PI * 2) / GAL_PLATFORM_ORDER.length;
				out[GAL_PLATFORM_ORDER[i]] = {
					key: GAL_PLATFORM_ORDER[i],
					angle: angle,
					x: Math.round(Math.cos(angle) * GAL_WELL_RADIUS * 10) / 10,
					y: Math.round(Math.sin(angle) * GAL_WELL_RADIUS * 10) / 10,
				};
			}
			return out;
		}

		// 时光螺旋的年龄 → 极坐标（对数年龄，近期记忆舒展、远古记忆收敛）
		function galSpiralPoint(ageDays, maxAge) {
			const t = clampNum(Math.log1p(Math.max(0, ageDays)) / Math.log1p(Math.max(1, maxAge)), 0, 1);
			const r = 46 + 330 * t;
			const theta = -Math.PI / 2 + Math.PI * 2 * 2.4 * t;
			return { r: r, theta: theta, x: Math.cos(theta) * r, y: Math.sin(theta) * r };
		}

		function galSmooth(t) {
			const k = clampNum(t, 0, 1);
			return k * k * (3 - 2 * k);
		}

		function galEdgeLen(kind) {
			const v = GAL_EDGE_LEN[String(kind)];
			return v == null ? GAL_DEFAULT_EDGE_LEN : v;
		}

		// 每个星体的目标位置/半径与引力强度（切换引力场时重算）
		function galComputeTargets(sim) {
			const nodes = sim.nodes;
			const field = sim.field;
			const now = sim.now;
			sim.radial = field === "ebbinghaus";
			sim.maxAge = 7;

			if (field === "platforms") {
				const wells = galPlatformWells();
				for (const n of nodes) {
					const w = n.plat ? wells[n.plat] : null;
					const a = galUnit(n.id, "pa") * Math.PI * 2;
					if (n.kind === "episode" && w) {
						const rad = 14 + galUnit(n.id, "pr") * 34;
						n.tx = w.x + Math.cos(a) * rad;
						n.ty = w.y + Math.sin(a) * rad;
						n.kf = 1.25;
					} else if (n.kind === "topic") {
						const ang = -Math.PI / 2 + ((n.tidx || 0) / Math.max(1, sim.topicCount)) * Math.PI * 2;
						n.tx = Math.cos(ang) * 64;
						n.ty = Math.sin(ang) * 64;
						n.kf = 1;
					} else if (w) {
						n.tx = w.x * 0.52 + Math.cos(a) * 18;
						n.ty = w.y * 0.52 + Math.sin(a) * 18;
						n.kf = 0.7;
					} else {
						n.tx = Math.cos(a) * 140;
						n.ty = Math.sin(a) * 140;
						n.kf = 0.5;
					}
				}
				return;
			}

			if (field === "spiral") {
				let maxAge = 7;
				for (const n of nodes) {
					n.age = Number(n.at) > 0 ? Math.max(0, (now - Number(n.at)) / GAL_DAY_MS) : -1;
					if (n.age > maxAge) maxAge = n.age;
				}
				sim.maxAge = maxAge;
				for (const n of nodes) {
					if (n.age >= 0) {
						const p = galSpiralPoint(n.age, maxAge);
						n.tx = p.x;
						n.ty = p.y;
						n.kf = 1.3;
					}
				}
				for (const n of nodes) {
					if (n.age >= 0) continue;
					let sx = 0;
					let sy = 0;
					let cnt = 0;
					for (const j of sim.adj[n.idx]) {
						const m = nodes[j];
						if (m.age >= 0) { sx += m.tx; sy += m.ty; cnt++; }
					}
					if (cnt) {
						n.tx = (sx / cnt) * 0.8;
						n.ty = (sy / cnt) * 0.8;
					} else {
						const a = galUnit(n.id, "sa") * Math.PI * 2;
						n.tx = Math.cos(a) * 34;
						n.ty = Math.sin(a) * 34;
					}
					n.kf = n.kind === "topic" ? 1.1 : 0.8;
				}
				return;
			}

			if (field === "ebbinghaus") {
				for (const n of nodes) {
					if (n.kind === "episode") {
						n.rt = galRetentionRadius(n.strength, !!(n.due || n.decayed));
						n.kf = 1.15;
					} else {
						n.rt = n.kind === "topic" ? 54 : n.kind === "dream" ? 186 : 128;
						n.kf = n.kind === "topic" ? 1.1 : 0.7;
					}
					const a = galUnit(n.id, "ea") * Math.PI * 2;
					n.tx = Math.cos(a) * n.rt;
					n.ty = Math.sin(a) * n.rt;
				}
				return;
			}

			for (const n of nodes) {
				n.tx = 0;
				n.ty = 0;
				n.kf = n.kind === "topic" ? 0.09 : 0.05;
			}
		}

		// 新建星海：星体、边、引力场；opts.prev 复用旧模拟的位置（刷新数据不重洗牌）
		function createGalaxySim(nodes, edges, field, opts) {
			const o = opts || {};
			const now = Number.isFinite(Number(o.now)) ? Number(o.now) : Date.now();
			const prev = o.prev && o.prev.index ? o.prev : null;
			const list = [];
			const index = new Map();

			for (const src of Array.isArray(nodes) ? nodes : []) {
				if (!src || src.id == null || src.id === "") continue;
				const id = String(src.id);
				if (index.has(id)) continue;
				const n = Object.assign({}, src);
				n.id = id;
				n.kind = String(src.kind || "episode");
				n.idx = list.length;
				n.label = String(src.label == null ? id : src.label);
				n.r = galNodeRadius(n);
				n.m = galNodeMass(n.kind);
				n.plat = galPlatformKey(src.platform);
				n.vx = 0;
				n.vy = 0;
				n.ax = 0;
				n.ay = 0;
				n.nax = 0;
				n.nay = 0;
				n.fx = null;
				n.fy = null;
				n.tx = 0;
				n.ty = 0;
				n.ox = 0;
				n.oy = 0;
				n.kf = 0.5;
				n.rt = 0;
				n.age = -1;
				index.set(id, n);
				list.push(n);
			}

			const links = [];
			const adj = list.map(() => []);
			const seenLink = new Set();
			for (const e of Array.isArray(edges) ? edges : []) {
				if (!e || e.from == null || e.to == null) continue;
				const a = index.get(String(e.from));
				const b = index.get(String(e.to));
				if (!a || !b || a === b) continue;
				const kind = String(e.kind || "relates");
				const key = a.idx + ">" + b.idx + ">" + kind;
				if (seenLink.has(key)) continue;
				seenLink.add(key);
				links.push({ a: a.idx, b: b.idx, kind: kind, len: galEdgeLen(kind) });
				adj[a.idx].push(b.idx);
				adj[b.idx].push(a.idx);
			}

			// 非情景节点的来源平台：取其证据情景的平台
			for (const n of list) {
				if (n.plat) continue;
				const refs = [].concat(Array.isArray(n.epIds) ? n.epIds : [], Array.isArray(n.prov) ? n.prov : []);
				for (const ref of refs) {
					const m = index.get(String(ref));
					if (m && m.plat) { n.plat = m.plat; break; }
				}
				if (!n.plat) {
					for (const j of adj[n.idx]) {
						if (list[j].plat && list[j].kind === "episode") { n.plat = list[j].plat; break; }
					}
				}
			}

			// 初始布局：话题在环上，其余围着所属话题（确定性、可复现）
			const topics = list.filter((n) => n.kind === "topic");
			topics.forEach((n, i) => { n.tidx = i; });
			const topicCount = topics.length;
			for (const n of list) {
				const old = prev ? prev.index.get(n.id) : null;
				if (old && Number.isFinite(old.x) && Number.isFinite(old.y)) {
					n.x = old.x;
					n.y = old.y;
					n.vx = old.vx || 0;
					n.vy = old.vy || 0;
					continue;
				}
				if (n.kind === "topic") {
					const a = -Math.PI / 2 + (n.tidx / Math.max(1, topicCount)) * Math.PI * 2 + (galUnit(n.id, "j") - 0.5) * 0.3;
					const r = 190 + galUnit(n.id, "r") * 50;
					n.x = Math.cos(a) * r;
					n.y = Math.sin(a) * r;
				}
			}
			for (const n of list) {
				if (Number.isFinite(n.x)) continue;
				let anchor = null;
				for (const j of adj[n.idx]) {
					if (list[j].kind === "topic" && Number.isFinite(list[j].x)) { anchor = list[j]; break; }
				}
				if (!anchor) {
					for (const j of adj[n.idx]) {
						if (Number.isFinite(list[j].x)) { anchor = list[j]; break; }
					}
				}
				const a = galUnit(n.id, "ia") * Math.PI * 2;
				if (anchor) {
					const d = 56 + galUnit(n.id, "id") * 70;
					n.x = anchor.x + Math.cos(a) * d;
					n.y = anchor.y + Math.sin(a) * d;
				} else {
					const d = 280 + galUnit(n.id, "id") * 90;
					n.x = Math.cos(a) * d;
					n.y = Math.sin(a) * d;
				}
			}

			const sim = {
				nodes: list,
				index: index,
				links: links,
				adj: adj,
				field: galFieldId(field),
				now: now,
				alpha: 1,
				asleep: false,
				morphT: 1,
				time: 0,
				topicCount: topicCount,
				radial: false,
				maxAge: 7,
				version: 1,
			};
			galComputeTargets(sim);
			if (list.length === 0) sim.asleep = true;
			return sim;
		}

		function galReheat(sim, alpha) {
			if (!sim) return sim;
			sim.alpha = Math.max(sim.alpha || 0, clampNum(alpha == null ? 0.4 : alpha, 0.05, 1));
			sim.asleep = false;
			return sim;
		}

		// 切换引力场：每颗星以「当前位置」为起点，沿缓动曲线在 900ms 内滑向新家园
		function setGalaxyField(sim, field) {
			if (!sim || !Array.isArray(sim.nodes)) return sim;
			const id = galFieldId(field);
			if (id === sim.field) return galReheat(sim, 0.25);
			sim.field = id;
			for (const n of sim.nodes) {
				n.ox = n.x;
				n.oy = n.y;
			}
			galComputeTargets(sim);
			sim.morphT = 0;
			sim.alpha = 1;
			sim.asleep = false;
			sim.version = (sim.version || 0) + 1;
			return sim;
		}

		function galAccumulate(sim, scale) {
			const nodes = sim.nodes;
			const K = GAL_K;
			const springScale = sim.field === "constellation" ? 1 : sim.field === "platforms" ? 0.45 : 0.22;
			const ease = galSmooth(sim.morphT);
			for (const n of nodes) {
				n.nax = 0;
				n.nay = 0;
			}

			// 空间网格斥力：只比较相邻 3×3 格
			const grid = new Map();
			for (const n of nodes) {
				const key = (Math.floor(n.x / GAL_REPEL_CELL) + 512) * 1024 + (Math.floor(n.y / GAL_REPEL_CELL) + 512);
				const bucket = grid.get(key);
				if (bucket) bucket.push(n.idx);
				else grid.set(key, [n.idx]);
			}
			for (const a of nodes) {
				const cx = Math.floor(a.x / GAL_REPEL_CELL) + 512;
				const cy = Math.floor(a.y / GAL_REPEL_CELL) + 512;
				for (let gx = -1; gx <= 1; gx++) {
					for (let gy = -1; gy <= 1; gy++) {
						const bucket = grid.get((cx + gx) * 1024 + (cy + gy));
						if (!bucket) continue;
						for (const j of bucket) {
							if (j <= a.idx) continue;
							const b = nodes[j];
							let dx = b.x - a.x;
							let dy = b.y - a.y;
							const reach = Math.min(GAL_REPEL_CELL, 28 + (a.r + b.r) * 1.2);
							let d2 = dx * dx + dy * dy;
							if (d2 >= reach * reach) continue;
							if (d2 < 0.0001) {
								const ang = galUnit(a.id + b.id, "nudge") * Math.PI * 2;
								dx = Math.cos(ang) * 0.1;
								dy = Math.sin(ang) * 0.1;
								d2 = 0.01;
							}
							const d = Math.sqrt(d2);
							const fall = 1 - d / reach;
							const push = K.repel * fall * fall * scale;
							const fx = (dx / d) * push;
							const fy = (dy / d) * push;
							a.nax -= fx / a.m;
							a.nay -= fy / a.m;
							b.nax += fx / b.m;
							b.nay += fy / b.m;
						}
					}
				}
			}

			for (const lk of sim.links) {
				const a = nodes[lk.a];
				const b = nodes[lk.b];
				const dx = b.x - a.x;
				const dy = b.y - a.y;
				const d = Math.sqrt(dx * dx + dy * dy);
				if (d < 0.01) continue;
				const f = K.spring * springScale * scale * (d - lk.len);
				const fx = (dx / d) * f;
				const fy = (dy / d) * f;
				a.nax += fx / a.m;
				a.nay += fy / a.m;
				b.nax -= fx / b.m;
				b.nay -= fy / b.m;
			}

			for (const n of nodes) {
				let tx = n.tx;
				let ty = n.ty;
				if (sim.radial) {
					const dist = Math.sqrt(n.x * n.x + n.y * n.y);
					const ang = dist > 1 ? Math.atan2(n.y, n.x) : galUnit(n.id, "ea") * Math.PI * 2;
					tx = Math.cos(ang) * n.rt;
					ty = Math.sin(ang) * n.rt;
				}
				const ex = n.ox + (tx - n.ox) * ease;
				const ey = n.oy + (ty - n.oy) * ease;
				const kf = n.kf * K.field * scale;
				n.nax += (kf * (ex - n.x)) / n.m - K.center * n.x * scale / n.m;
				n.nay += (kf * (ey - n.y)) / n.m - K.center * n.y * scale / n.m;
			}
		}

		// 速度 Verlet 一步；alpha 自然冷却，静止后进入睡眠（stepGalaxySim 立即返回）
		function stepGalaxySim(sim, dt) {
			if (!sim || !Array.isArray(sim.nodes)) return { moved: false, asleep: true, alpha: 0, maxSpeed: 0 };
			if (sim.asleep) return { moved: false, asleep: true, alpha: sim.alpha, maxSpeed: 0 };
			let step = Number(dt);
			if (!(step > 0)) step = 1 / 60;
			step = Math.min(step, 1 / 20);
			const nodes = sim.nodes;
			const K = GAL_K;
			const half = 0.5 * step * step;

			for (const n of nodes) {
				if (n.fx != null && n.fy != null) {
					n.x = n.fx;
					n.y = n.fy;
					n.vx = 0;
					n.vy = 0;
					continue;
				}
				n.x += n.vx * step + n.ax * half;
				n.y += n.vy * step + n.ay * half;
				if (n.x > 20000) n.x = 20000;
				else if (n.x < -20000) n.x = -20000;
				if (n.y > 20000) n.y = 20000;
				else if (n.y < -20000) n.y = -20000;
			}
			sim.time += step;
			if (sim.morphT < 1) sim.morphT = Math.min(1, sim.morphT + step / GAL_MORPH_SEC);

			galAccumulate(sim, 0.25 + 0.75 * sim.alpha);

			// 冷却末段加大摩擦，睡眠前缓缓收住，不出现突兀的急停
			const damp = Math.exp(-K.damp * (1 + 5 * (1 - Math.min(1, sim.alpha * 8))) * step);
			let maxSpeed = 0;
			for (const n of nodes) {
				if (n.fx != null && n.fy != null) {
					n.ax = 0;
					n.ay = 0;
					continue;
				}
				n.vx += 0.5 * (n.ax + n.nax) * step;
				n.vy += 0.5 * (n.ay + n.nay) * step;
				n.ax = n.nax;
				n.ay = n.nay;
				n.vx *= damp;
				n.vy *= damp;
				const sp = Math.sqrt(n.vx * n.vx + n.vy * n.vy);
				if (sp > K.vmax) {
					n.vx *= K.vmax / sp;
					n.vy *= K.vmax / sp;
				}
				if (sp > maxSpeed) maxSpeed = sp;
			}

			sim.alpha *= Math.exp(-step / GAL_ALPHA_TAU);
			if (sim.morphT >= 1 && (sim.alpha < GAL_ALPHA_MIN || (sim.alpha < 0.03 && maxSpeed < 6))) {
				sim.asleep = true;
				sim.alpha = 0;
				for (const n of nodes) {
					n.vx = 0;
					n.vy = 0;
				}
			}
			return { moved: true, asleep: sim.asleep, alpha: sim.alpha, maxSpeed: maxSpeed };
		}

		// 同步预演到静止（SVG 降级与单测用）；返回步数
		function galSettle(sim, maxSteps, dt) {
			const limit = Math.max(1, Math.floor(Number(maxSteps) || 420));
			const step = Number(dt) > 0 ? Number(dt) : 1 / 60;
			let n = 0;
			while (n < limit && sim && !sim.asleep) {
				stepGalaxySim(sim, step);
				n++;
			}
			return n;
		}

		// 临界阻尼飞行镜头（SmoothDamp 闭式近似：任意 dt 稳定、无过冲）
		function stepCamera(cam, target, dt) {
			if (!cam) return cam;
			const tg = target || cam;
			const step = clampNum(dt, 0, 0.1);
			const omega = 8.6;
			if (step <= 0) return cam;
			const keys = [["x", "vx"], ["y", "vy"], ["zoom", "vz"]];
			const decay = 1 / (1 + omega * step + 0.48 * omega * omega * step * step + 0.235 * omega * omega * omega * step * step * step);
			for (const pair of keys) {
				const k = pair[0];
				const v = pair[1];
				const goal = k === "zoom" ? clampNum(tg[k], GAL_ZOOM_MIN, GAL_ZOOM_MAX) : Number(tg[k]) || 0;
				const vel = Number(cam[v]) || 0;
				const change = (Number(cam[k]) || 0) - goal;
				const temp = (vel + omega * change) * step;
				cam[v] = (vel - omega * temp) * decay;
				cam[k] = goal + (change + temp) * decay;
			}
			cam.zoom = clampNum(cam.zoom, GAL_ZOOM_MIN, GAL_ZOOM_MAX);
			return cam;
		}

		function galCameraSettled(cam, target) {
			if (!cam || !target) return true;
			return Math.abs(cam.x - target.x) < 0.25 && Math.abs(cam.y - target.y) < 0.25
				&& Math.abs(cam.zoom - clampNum(target.zoom, GAL_ZOOM_MIN, GAL_ZOOM_MAX)) < 0.002
				&& Math.abs(cam.vx || 0) < 0.5 && Math.abs(cam.vy || 0) < 0.5 && Math.abs(cam.vz || 0) < 0.01;
		}

		function galToWorld(cam, vw, vh, sx, sy) {
			return { x: cam.x + (sx - vw / 2) / cam.zoom, y: cam.y + (sy - vh / 2) / cam.zoom };
		}

		function galToScreen(cam, vw, vh, wx, wy) {
			return { x: (wx - cam.x) * cam.zoom + vw / 2, y: (wy - cam.y) * cam.zoom + vh / 2 };
		}

		// 取景：把全体星体框进视口
		function galFitCamera(sim, vw, vh, pad) {
			const nodes = sim && sim.nodes ? sim.nodes : [];
			if (!nodes.length) return { x: 0, y: 0, zoom: 1 };
			let x0 = Infinity;
			let y0 = Infinity;
			let x1 = -Infinity;
			let y1 = -Infinity;
			for (const n of nodes) {
				if (n.x - n.r < x0) x0 = n.x - n.r;
				if (n.x + n.r > x1) x1 = n.x + n.r;
				if (n.y - n.r < y0) y0 = n.y - n.r;
				if (n.y + n.r > y1) y1 = n.y + n.r;
			}
			const p = pad == null ? 80 : pad;
			const bw = Math.max(80, x1 - x0);
			const bh = Math.max(80, y1 - y0);
			const z = Math.min((Math.max(120, vw) - p * 2) / bw, (Math.max(120, vh) - p * 2) / bh);
			return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom: clampNum(z, GAL_ZOOM_MIN, 1.35) };
		}

		// 点击飞行：让星体落在视口左侧 38%（窄屏则居上，给底部检视面板让位）
		function galFlyTarget(node, vw, vh, zoom) {
			const z = clampNum(zoom, GAL_ZOOM_MIN, GAL_ZOOM_MAX);
			const wide = vw >= 760;
			const ax = wide ? 0.38 : 0.5;
			const ay = wide ? 0.5 : 0.34;
			return { x: node.x - (vw * ax - vw / 2) / z, y: node.y - (vh * ay - vh / 2) / z, zoom: z };
		}

		// 命中检测：世界坐标 + 当前缩放，保证屏幕上至少 10px 的可点区域
		function hitTestGalaxyNode(sim, worldX, worldY, zoom) {
			if (!sim || !Array.isArray(sim.nodes)) return null;
			const z = clampNum(zoom == null ? 1 : zoom, GAL_ZOOM_MIN, GAL_ZOOM_MAX);
			let best = null;
			let bestScore = Infinity;
			for (const n of sim.nodes) {
				const reach = Math.max(n.r + 3, 10 / z);
				const dx = n.x - worldX;
				const dy = n.y - worldY;
				const d = Math.sqrt(dx * dx + dy * dy);
				if (d > reach) continue;
				const score = d - n.r * 0.35 + (n.kind === "topic" ? 4 : 0);
				if (score < bestScore) {
					bestScore = score;
					best = n;
				}
			}
			return best;
		}

		function galNeighborIds(sim, id) {
			const n = sim && sim.index ? sim.index.get(String(id)) : null;
			if (!n) return [];
			const out = [];
			for (const j of sim.adj[n.idx]) out.push(sim.nodes[j].id);
			return out;
		}

		// 溯源目标：直接邻居 ∪ 声明的 prov / epIds / topics（仅限星海中真实存在的星体）
		function galProvenanceTargets(sim, id) {
			const n = sim && sim.index ? sim.index.get(String(id)) : null;
			if (!n) return [];
			const seen = new Set();
			const out = [];
			const add = (raw) => {
				const key = String(raw);
				if (key === n.id || seen.has(key) || !sim.index.has(key)) return;
				seen.add(key);
				out.push(key);
			};
			for (const j of sim.adj[n.idx]) add(sim.nodes[j].id);
			for (const field of ["prov", "epIds", "topics"]) {
				if (Array.isArray(n[field])) n[field].forEach(add);
			}
			return out;
		}

		// 边的二次贝塞尔控制点（偏移方向由端点哈希决定，稳定不抖动）
		function galEdgeControl(ax, ay, bx, by, seed) {
			const mx = (ax + bx) / 2;
			const my = (ay + by) / 2;
			const dx = bx - ax;
			const dy = by - ay;
			const len = Math.sqrt(dx * dx + dy * dy) || 1;
			const sign = galUnit(seed == null ? "e" : seed, "bend") > 0.5 ? 1 : -1;
			const bend = len * 0.16 * sign;
			return { x: mx - (dy / len) * bend, y: my + (dx / len) * bend };
		}

		function galBezierPoint(ax, ay, cx, cy, bx, by, t) {
			const u = 1 - t;
			return { x: u * u * ax + 2 * u * t * cx + t * t * bx, y: u * u * ay + 2 * u * t * cy + t * t * by };
		}

		// 当前引力场的背景导引几何（画布与 SVG 降级共用）
		function galFieldGuides(sim) {
			const field = sim ? sim.field : "constellation";
			if (field === "platforms") {
				const wells = galPlatformWells();
				return { field: field, wells: GAL_PLATFORM_ORDER.map((k) => Object.assign({ r: 148 }, wells[k])), rings: [] };
			}
			if (field === "spiral") {
				const maxAge = sim.maxAge || 7;
				const rings = [];
				for (const age of [1, 7, 30, 90]) {
					if (age > maxAge * 1.04) continue;
					rings.push({ r: galSpiralPoint(age, maxAge).r, label: age + " 天", age: age });
				}
				rings.unshift({ r: galSpiralPoint(0, maxAge).r, label: "今天", age: 0 });
				return { field: field, wells: [], rings: rings, maxAge: maxAge };
			}
			if (field === "ebbinghaus") {
				const r85 = galRetentionRadius(0.85, false);
				const r60 = galRetentionRadius(0.6, false);
				return {
					field: field,
					wells: [],
					rings: [{ r: r85, label: "85%", level: 0.85 }, { r: r60, label: "60%", level: 0.6 }],
					band: { r0: r60, r1: r60 + 170 },
				};
			}
			return { field: field, wells: [], rings: [] };
		}

		function galMatchNode(n, query) {
			const q = String(query == null ? "" : query).trim().toLowerCase();
			if (!q) return false;
			const hay = [n.label, n.summary, n.text, n.day, n.platform, n.dreamKind, Array.isArray(n.kw) ? n.kw.join(" ") : ""]
				.filter(Boolean).join(" ").toLowerCase();
			return hay.includes(q);
		}

		function galSearchIds(sim, query) {
			const out = new Set();
			if (!sim || !String(query || "").trim()) return out;
			for (const n of sim.nodes) if (galMatchNode(n, query)) out.add(n.id);
			return out;
		}

		function galStats(sim) {
			const nodes = sim && sim.nodes ? sim.nodes : [];
			let extent = 0;
			let finite = true;
			for (const n of nodes) {
				if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) finite = false;
				const d = Math.sqrt(n.x * n.x + n.y * n.y);
				if (d > extent) extent = d;
			}
			return { nodes: nodes.length, links: sim && sim.links ? sim.links.length : 0, alpha: sim ? sim.alpha : 0, asleep: !!(sim && sim.asleep), extent: extent, finite: finite };
		}

		__test.GAL_FIELDS = GAL_FIELDS;
		__test.createGalaxySim = createGalaxySim;
		__test.stepGalaxySim = stepGalaxySim;
		__test.setGalaxyField = setGalaxyField;
		__test.stepCamera = stepCamera;
		__test.hitTestGalaxyNode = hitTestGalaxyNode;
		__test.galSettle = galSettle;
		__test.galReheat = galReheat;
		__test.galFitCamera = galFitCamera;
		__test.galFlyTarget = galFlyTarget;
		__test.galFieldGuides = galFieldGuides;
		__test.galRetentionRadius = galRetentionRadius;
		__test.galSpiralPoint = galSpiralPoint;
		__test.galProvenanceTargets = galProvenanceTargets;
		__test.galNeighborIds = galNeighborIds;
		__test.galSearchIds = galSearchIds;
		__test.galStats = galStats;
		__test.galToWorld = galToWorld;
		__test.galToScreen = galToScreen;
		__test.galEdgeControl = galEdgeControl;
		__test.galPlatformKey = galPlatformKey;
		__test.galUnit = galUnit;

		// ===== Galaxy Canvas (全视口 Canvas 2D 星海 + 静态 SVG 降级) =====
		// 渲染：120 颗视差星尘、引力场导引、5 种星体形态、3 级语义 LOD、突触脉冲、溯源激光、搜索瞄准镜。
		// 交互：拖拽平移（带惯性）/ 滚轮指针缩放 / 拖星牵动星座 / 悬停聚焦 / 点击飞行。
		// 无 Canvas 或开启减弱动态时，整体退化为可交互的 SVG 星图（所有路径命令都带空格）。

		const GAL_LOD_MACRO = 0.65;
		const GAL_LOD_MICRO = 1.45;

		function galCanvasCapable() {
			if (typeof window === "undefined" || typeof document === "undefined") return false;
			if (typeof window.requestAnimationFrame !== "function") return false;
			if (typeof document.createElement !== "function") return false;
			return !prefersReducedMotion();
		}

		function galClip(text, n) {
			const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
			return t.length > n ? t.slice(0, n) + "…" : t;
		}

		function galRgba(hex, alpha) {
			const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
			if (!m) return "rgba(148,163,184," + alpha + ")";
			const v = parseInt(m[1], 16);
			return "rgba(" + ((v >> 16) & 255) + "," + ((v >> 8) & 255) + "," + (v & 255) + "," + Math.round(clampNum(alpha, 0, 1) * 1000) / 1000 + ")";
		}

		function galPalette(dark) {
			return dark
				? {
					dark: true, topic: "#7aa7ff", topicCore: "#e6efff", fact: "#f5b73b", factCore: "#fff1c9", entity: "#7be8ff",
					dreamA: "#c4b5fd", dreamB: "#5eead4", laserA: "#22d3ee", laserB: "#fbbf24", amber: "#f5b73b", coral: "#ff6b6b",
					text: "#e8eefc", textDim: "rgba(190,205,235,.62)", halo: "rgba(6,10,20,.82)", ring: "rgba(150,180,255,.22)", edge: "#7aa7ff",
					mote: "#cfe0ff", select: "#ffffff", okay: "#2ee59d",
				}
				: {
					dark: false, topic: "#2f5be7", topicCore: "#ffffff", fact: "#c77a00", factCore: "#fff3d6", entity: "#0e8aa8",
					dreamA: "#7c3aed", dreamB: "#0d9488", laserA: "#0891b2", laserB: "#d97706", amber: "#c77a00", coral: "#d94848",
					text: "#14213d", textDim: "rgba(30,50,90,.62)", halo: "rgba(244,247,252,.9)", ring: "rgba(47,91,231,.22)", edge: "#3b6cf6",
					mote: "#5b7bd9", select: "#14213d", okay: "#0f9d6c",
				};
		}

		function galThemeIsDark(wrap) {
			try {
				if (wrap && typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
					const v = String(window.getComputedStyle(wrap).getPropertyValue("--mu-dark") || "").trim();
					if (v === "1") return true;
					if (v === "0") return false;
				}
				if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
					return !!window.matchMedia("(prefers-color-scheme: dark)").matches;
				}
			} catch {}
			return true;
		}

		function galMakeMotes(count) {
			const out = [];
			for (let i = 0; i < count; i++) {
				out.push({
					u: galUnit("mote", i * 3), v: galUnit("mote", i * 3 + 1), depth: i % 2,
					size: 0.5 + galUnit("mote", i * 3 + 2) * 1.5, phase: galUnit("mote-ph", i) * Math.PI * 2,
				});
			}
			return out;
		}

		function galGlow(ctx, x, y, rad, color, alpha) {
			const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
			g.addColorStop(0, galRgba(color, alpha));
			g.addColorStop(0.55, galRgba(color, alpha * 0.32));
			g.addColorStop(1, galRgba(color, 0));
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.arc(x, y, rad, 0, Math.PI * 2);
			ctx.fill();
		}

		function galPolygon(ctx, x, y, rad, sides, rot) {
			ctx.beginPath();
			for (let i = 0; i < sides; i++) {
				const a = rot + (i * Math.PI * 2) / sides;
				const px = x + Math.cos(a) * rad;
				const py = y + Math.sin(a) * rad;
				if (i === 0) ctx.moveTo(px, py);
				else ctx.lineTo(px, py);
			}
			ctx.closePath();
		}

		function galPlatformColor(n, pal) {
			const meta = MEM_PLATFORMS[n.plat] || MEM_PLATFORMS.misc;
			return pal.dark ? meta.dark : meta.light;
		}

		function galDrawStar(ctx, n, st, pal, alpha, z) {
			const re = Math.max(n.r, 3.6 / z);
			const x = n.x;
			const y = n.y;
			const t = st.time;
			const px = 1 / z;
			const add = pal.dark;
			ctx.save();
			ctx.globalAlpha = alpha;
			if (n.kind === "topic") {
				ctx.globalCompositeOperation = add ? "lighter" : "source-over";
				galGlow(ctx, x, y, re * 3.6, pal.topic, add ? 0.34 : 0.2);
				galGlow(ctx, x, y, re * 2.1, pal.topic, add ? 0.42 : 0.26);
				ctx.globalCompositeOperation = "source-over";
				const g = ctx.createRadialGradient(x - re * 0.2, y - re * 0.25, 0, x, y, re * 0.78);
				g.addColorStop(0, pal.topicCore);
				g.addColorStop(0.5, pal.topic);
				g.addColorStop(1, galRgba(pal.topic, 0.9));
				ctx.fillStyle = g;
				ctx.beginPath();
				ctx.arc(x, y, re * 0.66, 0, Math.PI * 2);
				ctx.fill();
				ctx.strokeStyle = galRgba(pal.topic, 0.6);
				ctx.lineWidth = 1.1 * px;
				ctx.setLineDash([4 * px, 5 * px]);
				ctx.lineDashOffset = -t * 9 * px;
				ctx.beginPath();
				ctx.arc(x, y, re * 1.55, 0, Math.PI * 2);
				ctx.stroke();
				ctx.setLineDash([]);
				const sa = t * 0.55 + galUnit(n.id, "sat") * 6.28;
				ctx.fillStyle = pal.topicCore;
				ctx.beginPath();
				ctx.arc(x + Math.cos(sa) * re * 1.55, y + Math.sin(sa) * re * 1.55, 1.7 * px, 0, Math.PI * 2);
				ctx.fill();
			} else if (n.kind === "episode") {
				const col = galPlatformColor(n, pal);
				ctx.globalCompositeOperation = add ? "lighter" : "source-over";
				galGlow(ctx, x, y, re * 2.8, col, add ? 0.4 : 0.24);
				ctx.globalCompositeOperation = "source-over";
				const g = ctx.createRadialGradient(x - re * 0.3, y - re * 0.35, 0, x, y, re);
				g.addColorStop(0, "#ffffff");
				g.addColorStop(0.38, col);
				g.addColorStop(1, galRgba(col, 0.92));
				ctx.fillStyle = g;
				ctx.beginPath();
				ctx.arc(x, y, re, 0, Math.PI * 2);
				ctx.fill();
				ctx.strokeStyle = add ? "rgba(255,255,255,.42)" : "rgba(255,255,255,.9)";
				ctx.lineWidth = 0.9 * px;
				ctx.stroke();
				const weak = n.strength != null && Number(n.strength) < 0.6;
				if (n.due || weak) {
					const phase = (t * 0.85 + galUnit(n.id, "pulse")) % 1;
					const tone = Number(n.strength) < 0.35 ? pal.coral : pal.amber;
					ctx.strokeStyle = galRgba(tone, (1 - phase) * 0.9);
					ctx.lineWidth = 1.7 * px;
					ctx.beginPath();
					ctx.arc(x, y, re * (1.35 + 1.9 * phase), 0, Math.PI * 2);
					ctx.stroke();
					ctx.strokeStyle = galRgba(tone, 0.55);
					ctx.lineWidth = 1.2 * px;
					ctx.beginPath();
					ctx.arc(x, y, re * 1.32, 0, Math.PI * 2);
					ctx.stroke();
				}
			} else if (n.kind === "fact") {
				ctx.globalCompositeOperation = add ? "lighter" : "source-over";
				galGlow(ctx, x, y, re * 3, pal.fact, add ? 0.38 : 0.22);
				ctx.globalCompositeOperation = "source-over";
				galPolygon(ctx, x, y, re * 1.25, 4, Math.PI / 4 + Math.PI / 4);
				const g = ctx.createLinearGradient(x - re, y - re, x + re, y + re);
				g.addColorStop(0, pal.factCore);
				g.addColorStop(0.5, pal.fact);
				g.addColorStop(1, galRgba(pal.fact, 0.82));
				ctx.fillStyle = g;
				ctx.fill();
				ctx.strokeStyle = galRgba("#ffffff", add ? 0.5 : 0.9);
				ctx.lineWidth = 0.9 * px;
				ctx.stroke();
				if (n.disputed) {
					ctx.strokeStyle = galRgba(pal.coral, 0.85);
					ctx.lineWidth = 1.1 * px;
					ctx.setLineDash([3 * px, 3 * px]);
					ctx.lineDashOffset = -t * 6 * px;
					galPolygon(ctx, x, y, re * 1.75, 4, Math.PI / 2);
					ctx.stroke();
					ctx.setLineDash([]);
				}
			} else if (n.kind === "entity") {
				ctx.globalCompositeOperation = add ? "lighter" : "source-over";
				galGlow(ctx, x, y, re * 2.8, pal.entity, add ? 0.36 : 0.2);
				ctx.globalCompositeOperation = "source-over";
				galPolygon(ctx, x, y, re * 1.2, 6, Math.PI / 6);
				ctx.fillStyle = galRgba(pal.entity, add ? 0.28 : 0.2);
				ctx.fill();
				ctx.strokeStyle = pal.entity;
				ctx.lineWidth = 1.6 * px;
				ctx.stroke();
				ctx.fillStyle = add ? "#e6fbff" : pal.entity;
				ctx.beginPath();
				ctx.arc(x, y, re * 0.32, 0, Math.PI * 2);
				ctx.fill();
			} else {
				ctx.globalCompositeOperation = add ? "lighter" : "source-over";
				const drift = Math.sin(t * 0.9 + galUnit(n.id, "dr") * 6.28) * re * 0.35;
				galGlow(ctx, x - drift, y, re * 3, pal.dreamA, add ? 0.34 : 0.2);
				galGlow(ctx, x + drift, y + re * 0.3, re * 2.6, pal.dreamB, add ? 0.3 : 0.18);
				ctx.globalCompositeOperation = "source-over";
				const g = ctx.createRadialGradient(x - re * 0.35, y - re * 0.4, re * 0.1, x, y, re);
				g.addColorStop(0, "#ffffff");
				g.addColorStop(0.35, pal.dreamA);
				g.addColorStop(1, pal.dreamB);
				ctx.fillStyle = g;
				ctx.beginPath();
				ctx.arc(x, y, re, 0, Math.PI * 2);
				ctx.fill();
				ctx.strokeStyle = "rgba(255,255,255,.88)";
				ctx.lineWidth = re * 0.16;
				ctx.lineCap = "round";
				ctx.beginPath();
				ctx.arc(x, y, re * 0.68, Math.PI * 1.08, Math.PI * 1.62);
				ctx.stroke();
			}
			ctx.restore();
		}

		function galEdgeStyle(kind, pal) {
			if (kind === "dream-prov") return { color: pal.dreamA, w: 1.5, dash: [1.5, 5], a: 0.55, glow: false };
			if (kind === "evidence") return { color: pal.fact, w: 1.1, dash: [5, 4], a: 0.4, glow: false };
			if (kind === "mentions") return { color: pal.entity, w: 1.1, dash: [3, 4], a: 0.4, glow: false };
			if (kind === "parent" || kind === "relates") return { color: pal.topic, w: 1.8, dash: null, a: 0.34, glow: true };
			return { color: pal.edge, w: 1.1, dash: null, a: 0.24, glow: false };
		}

		function galDrawGuides(ctx, st, pal, z, ramp) {
			const guides = st.guides;
			if (!guides) return;
			const px = 1 / z;
			ctx.save();
			ctx.globalAlpha = ramp;
			if (guides.field === "platforms") {
				for (const w of guides.wells) {
					const meta = MEM_PLATFORMS[w.key];
					const col = pal.dark ? meta.dark : meta.light;
					const g = ctx.createRadialGradient(w.x, w.y, 0, w.x, w.y, w.r * 1.35);
					g.addColorStop(0, galRgba(col, pal.dark ? 0.15 : 0.1));
					g.addColorStop(1, galRgba(col, 0));
					ctx.fillStyle = g;
					ctx.beginPath();
					ctx.arc(w.x, w.y, w.r * 1.35, 0, Math.PI * 2);
					ctx.fill();
					ctx.strokeStyle = galRgba(col, 0.42);
					ctx.lineWidth = 1.1 * px;
					ctx.setLineDash([5 * px, 6 * px]);
					ctx.lineDashOffset = -st.time * 5 * px;
					ctx.beginPath();
					ctx.arc(w.x, w.y, w.r, w.angle + Math.PI - 1.15, w.angle + Math.PI + 1.15);
					ctx.stroke();
					ctx.beginPath();
					ctx.arc(w.x, w.y, w.r, w.angle - 1.15, w.angle + 1.15);
					ctx.stroke();
					ctx.setLineDash([]);
				}
			} else if (guides.field === "spiral") {
				ctx.strokeStyle = pal.ring;
				ctx.lineWidth = 1 * px;
				ctx.setLineDash([2 * px, 7 * px]);
				for (const rg of guides.rings) {
					ctx.beginPath();
					ctx.arc(0, 0, rg.r, 0, Math.PI * 2);
					ctx.stroke();
				}
				ctx.setLineDash([]);
				ctx.strokeStyle = galRgba(pal.topic, pal.dark ? 0.18 : 0.14);
				ctx.lineWidth = 1.4 * px;
				ctx.beginPath();
				for (let i = 0; i <= 160; i++) {
					const tt = i / 160;
					const rr = 46 + 330 * tt;
					const th = -Math.PI / 2 + Math.PI * 2 * 2.4 * tt;
					if (i === 0) ctx.moveTo(Math.cos(th) * rr, Math.sin(th) * rr);
					else ctx.lineTo(Math.cos(th) * rr, Math.sin(th) * rr);
				}
				ctx.stroke();
			} else if (guides.field === "ebbinghaus") {
				const b = guides.band;
				if (b) {
					const g = ctx.createRadialGradient(0, 0, b.r0, 0, 0, b.r1);
					g.addColorStop(0, galRgba(pal.amber, pal.dark ? 0.1 : 0.08));
					g.addColorStop(0.55, galRgba(pal.coral, pal.dark ? 0.09 : 0.07));
					g.addColorStop(1, galRgba(pal.coral, 0));
					ctx.fillStyle = g;
					ctx.beginPath();
					ctx.arc(0, 0, b.r1, 0, Math.PI * 2);
					ctx.fill();
				}
				for (const rg of guides.rings) {
					ctx.strokeStyle = galRgba(rg.level >= 0.8 ? pal.okay : pal.amber, 0.5);
					ctx.lineWidth = 1.2 * px;
					ctx.setLineDash([6 * px, 6 * px]);
					ctx.lineDashOffset = st.time * 5 * px;
					ctx.beginPath();
					ctx.arc(0, 0, rg.r, 0, Math.PI * 2);
					ctx.stroke();
				}
				ctx.setLineDash([]);
			} else {
				const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 320);
				g.addColorStop(0, galRgba(pal.topic, pal.dark ? 0.1 : 0.07));
				g.addColorStop(1, galRgba(pal.topic, 0));
				ctx.fillStyle = g;
				ctx.beginPath();
				ctx.arc(0, 0, 320, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.restore();
		}

		function galGuideLabels(ctx, st, pal, vw, vh, ramp) {
			const guides = st.guides;
			if (!guides || ramp < 0.4) return;
			const cam = st.cam;
			ctx.save();
			ctx.globalAlpha = ramp;
			ctx.textAlign = "center";
			ctx.font = "600 11px system-ui, -apple-system, 'Segoe UI', sans-serif";
			ctx.fillStyle = pal.textDim;
			if (guides.field === "platforms") {
				for (const w of guides.wells) {
					const meta = MEM_PLATFORMS[w.key];
					const p = galToScreen(cam, vw, vh, w.x, w.y - w.r - 6);
					ctx.fillStyle = pal.dark ? meta.dark : meta.light;
					ctx.fillText(meta.label + " · " + meta.sense, p.x, p.y);
				}
			} else {
				for (const rg of guides.rings) {
					const p = galToScreen(cam, vw, vh, 0, -rg.r);
					ctx.fillStyle = rg.level != null ? (rg.level >= 0.8 ? pal.okay : pal.amber) : pal.textDim;
					ctx.fillText(rg.label, p.x, p.y - 5);
				}
			}
			ctx.restore();
		}

		function galFrame(st, nowMs) {
			const ctx = st.ctx;
			if (!ctx || !st.w || !st.h) return;
			let dt = st.last ? (nowMs - st.last) / 1000 : 0.016;
			st.last = nowMs;
			dt = clampNum(dt, 0.001, 0.05);
			st.time += dt;
			st.frame++;
			const sim = st.sim;
			const cam = st.cam;
			const w = st.w;
			const h = st.h;

			if (st.frame % 40 === 1) st.dark = galThemeIsDark(st.wrap);
			const pal = galPalette(st.dark);

			if (sim) {
				stepGalaxySim(sim, dt);
				if (st.follow) {
					const fn = sim.index.get(st.follow);
					if (fn) st.target = galFlyTarget(fn, w, h, st.target.zoom);
				} else if (st.autoFit && sim.nodes.length && st.frame % 12 === 0) {
					st.target = galFitCamera(sim, w, h, w < 720 ? 40 : 90);
				}
			}
			if (st.momentum && (Math.abs(st.momentum.x) > 2 || Math.abs(st.momentum.y) > 2) && !st.down) {
				cam.x += st.momentum.x * dt;
				cam.y += st.momentum.y * dt;
				st.target.x = cam.x;
				st.target.y = cam.y;
				const f = Math.exp(-dt * 3.4);
				st.momentum.x *= f;
				st.momentum.y *= f;
			}
			if (!st.down || !st.down.panning) stepCamera(cam, st.target, dt);

			const z = cam.zoom;
			const k = st.dpr;
			ctx.setTransform(k, 0, 0, k, 0, 0);
			ctx.clearRect(0, 0, w, h);

			// 视差星尘（2 层深度）
			ctx.fillStyle = pal.mote;
			for (const m of st.motes) {
				const par = m.depth ? 0.34 : 0.16;
				let sx = (m.u * w * 1.4 - cam.x * z * par) % (w * 1.4);
				let sy = (m.v * h * 1.4 - cam.y * z * par) % (h * 1.4);
				if (sx < 0) sx += w * 1.4;
				if (sy < 0) sy += h * 1.4;
				sx -= w * 0.2;
				sy -= h * 0.2;
				const tw = 0.45 + 0.55 * Math.sin(st.time * (0.7 + m.depth * 0.5) + m.phase);
				ctx.globalAlpha = (pal.dark ? 0.16 : 0.1) + tw * (pal.dark ? 0.5 : 0.28) * (m.depth ? 1 : 0.6);
				ctx.beginPath();
				ctx.arc(sx, sy, m.size * (m.depth ? 1.2 : 0.8), 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.globalAlpha = 1;
			if (!sim || !sim.nodes.length) return;

			const ramp = galSmooth(sim.morphT);
			const focusId = st.hover || st.selected || "";
			const focusSet = st.focusSet;
			const dimTo = st.hover ? 0.15 : 0.4;
			const hasQuery = st.matches && st.matches.size > 0;
			const alphaOf = (n) => {
				let a = 1;
				if (focusId && focusSet && !focusSet.has(n.id)) a = dimTo;
				if (hasQuery) a = Math.min(a, st.matches.has(n.id) ? 1 : 0.2);
				return a;
			};

			ctx.setTransform(k * z, 0, 0, k * z, k * (w / 2 - cam.x * z), k * (h / 2 - cam.y * z));
			galDrawGuides(ctx, st, pal, z, ramp);

			// 边：二次贝塞尔
			const px = 1 / z;
			const nodes = sim.nodes;
			for (let li = 0; li < sim.links.length; li++) {
				const lk = sim.links[li];
				const a = nodes[lk.a];
				const b = nodes[lk.b];
				const sty = galEdgeStyle(lk.kind, pal);
				const lit = focusId && (a.id === focusId || b.id === focusId);
				let ea = Math.min(alphaOf(a), alphaOf(b));
				if (focusId && !lit) ea = Math.min(ea, dimTo * 0.6);
				const c = galEdgeControl(a.x, a.y, b.x, b.y, a.id + ">" + b.id);
				ctx.save();
				ctx.globalAlpha = ea * (lit ? 1 : 1);
				if (lk.kind === "dream-prov") {
					const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
					g.addColorStop(0, galRgba(pal.dreamA, lit ? 0.95 : sty.a));
					g.addColorStop(1, galRgba(pal.dreamB, lit ? 0.95 : sty.a));
					ctx.strokeStyle = g;
					ctx.lineCap = "round";
				} else {
					ctx.strokeStyle = galRgba(sty.color, lit ? 0.9 : sty.a);
				}
				ctx.lineWidth = (lit ? sty.w * 1.5 : sty.w) * px;
				if (sty.dash) ctx.setLineDash([sty.dash[0] * px, sty.dash[1] * px]);
				if (lit && pal.dark) ctx.globalCompositeOperation = "lighter";
				ctx.beginPath();
				ctx.moveTo(a.x, a.y);
				ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
				ctx.stroke();
				ctx.restore();
			}

			// 突触脉冲：焦点星体的每条边上流动的光包
			if (focusId) {
				const f = sim.index.get(focusId);
				if (f) {
					ctx.save();
					if (pal.dark) ctx.globalCompositeOperation = "lighter";
					for (const li of st.nodeLinks[f.idx] || []) {
						const lk = sim.links[li];
						const a = nodes[lk.a];
						const b = nodes[lk.b];
						const c = galEdgeControl(a.x, a.y, b.x, b.y, a.id + ">" + b.id);
						for (let q = 0; q < 2; q++) {
							const tt = (st.time * 0.5 + q * 0.5 + li * 0.137) % 1;
							const p = galBezierPoint(a.x, a.y, c.x, c.y, b.x, b.y, lk.a === f.idx ? tt : 1 - tt);
							galGlow(ctx, p.x, p.y, 8 * px, pal.laserA, 0.85);
							ctx.fillStyle = "#ffffff";
							ctx.globalAlpha = 0.95;
							ctx.beginPath();
							ctx.arc(p.x, p.y, 1.7 * px, 0, Math.PI * 2);
							ctx.fill();
							ctx.globalAlpha = 1;
						}
					}
					ctx.restore();
				}
			}

			// 溯源激光：选中星 → 全部关联溯源星体（青 → 金双色渐变，流动虚线）
			const sel = st.selected ? sim.index.get(st.selected) : null;
			if (sel) {
				ctx.save();
				ctx.lineCap = "round";
				for (const tid of st.laserTargets) {
					const b = sim.index.get(tid);
					if (!b) continue;
					const g = ctx.createLinearGradient(sel.x, sel.y, b.x, b.y);
					g.addColorStop(0, pal.laserA);
					g.addColorStop(1, pal.laserB);
					ctx.globalAlpha = 0.2;
					ctx.strokeStyle = g;
					ctx.lineWidth = 6 * px;
					ctx.beginPath();
					ctx.moveTo(sel.x, sel.y);
					ctx.lineTo(b.x, b.y);
					ctx.stroke();
					ctx.globalAlpha = 0.95;
					ctx.lineWidth = 1.8 * px;
					ctx.setLineDash([9 * px, 6 * px]);
					ctx.lineDashOffset = -st.time * 38 * px;
					ctx.beginPath();
					ctx.moveTo(sel.x, sel.y);
					ctx.lineTo(b.x, b.y);
					ctx.stroke();
					ctx.setLineDash([]);
					ctx.fillStyle = pal.laserB;
					ctx.beginPath();
					ctx.arc(b.x, b.y, 2.8 * px, 0, Math.PI * 2);
					ctx.fill();
				}
				ctx.restore();
			}

			// 星体：话题垫底，其余按类型分层；选中最后画
			const order = [[], [], []];
			for (const n of nodes) {
				order[n.kind === "topic" ? 0 : n.kind === "episode" ? 1 : 2].push(n);
			}
			const margin = 90 / z;
			const left = cam.x - w / 2 / z - margin;
			const right = cam.x + w / 2 / z + margin;
			const top = cam.y - h / 2 / z - margin;
			const bottom = cam.y + h / 2 / z + margin;
			for (const layer of order) {
				for (const n of layer) {
					if (n.x < left || n.x > right || n.y < top || n.y > bottom) continue;
					if (n.id === st.selected) continue;
					galDrawStar(ctx, n, st, pal, alphaOf(n), z);
				}
			}
			if (sel) galDrawStar(ctx, sel, st, pal, 1, z);

			// 选中涟漪 / 悬停环 / 搜索瞄准镜
			const ring = (n, rr, col, alpha, width) => {
				ctx.strokeStyle = galRgba(col, alpha);
				ctx.lineWidth = width * px;
				ctx.beginPath();
				ctx.arc(n.x, n.y, rr, 0, Math.PI * 2);
				ctx.stroke();
			};
			if (sel) {
				const re = Math.max(sel.r, 3.6 / z);
				ring(sel, re * 1.85, pal.select, 0.9, 1.5);
				const ph = (st.time * 0.8) % 1;
				ring(sel, re * (1.9 + ph * 1.6), pal.laserA, (1 - ph) * 0.7, 1.3);
			}
			if (st.hover && st.hover !== st.selected) {
				const hv = sim.index.get(st.hover);
				if (hv) ring(hv, Math.max(hv.r, 3.6 / z) * 1.7, pal.select, 0.7, 1.2);
			}
			if (hasQuery) {
				ctx.save();
				for (const id of st.matches) {
					const m = sim.index.get(id);
					if (!m) continue;
					const re = Math.max(m.r, 3.6 / z);
					const pulse = 0.5 + 0.5 * Math.sin(st.time * 3.2 + galUnit(id, "ret") * 6);
					const rr = re * (2.15 + pulse * 0.28);
					ctx.strokeStyle = galRgba(pal.laserB, 0.55 + pulse * 0.4);
					ctx.lineWidth = 1.7 * px;
					ctx.lineCap = "round";
					for (let q = 0; q < 4; q++) {
						const a0 = (q * Math.PI) / 2 + st.time * 0.4 + 0.2;
						ctx.beginPath();
						ctx.arc(m.x, m.y, rr, a0, a0 + 0.62);
						ctx.stroke();
					}
				}
				ctx.restore();
			}

			// 屏幕空间：导引标签 + 3 级语义 LOD 标签
			ctx.setTransform(k, 0, 0, k, 0, 0);
			galGuideLabels(ctx, st, pal, w, h, ramp);
			const tier = z < GAL_LOD_MACRO ? 0 : z <= GAL_LOD_MICRO ? 1 : 2;
			ctx.textAlign = "center";
			ctx.lineJoin = "round";
			ctx.lineWidth = 3;
			ctx.strokeStyle = pal.halo;
			// 先收集候选标签并按优先级排序，再逐个落位：与已落位标签相交的直接让位（避免簇中心一团叠字）
			const cands = [];
			for (const n of nodes) {
				if (n.x < left || n.x > right || n.y < top || n.y > bottom) continue;
				const forced = n.id === st.selected || n.id === st.hover || (hasQuery && st.matches.has(n.id));
				let text = "";
				let size = 11.5;
				let weight = 500;
				let prio = 4;
				if (n.kind === "topic") {
					text = galClip(n.label, tier === 0 ? 12 : 10);
					size = tier === 0 ? 14 : 12.5;
					weight = 700;
					prio = 1;
				} else if (forced) {
					text = galClip(n.label, 16);
					prio = 0;
				} else if (tier >= 1 && (n.kind === "fact" || n.kind === "entity")) {
					text = galClip(n.label, 9);
					prio = 3;
				} else if (tier >= 1 && n.kind === "episode" && st.topEpisodes.has(n.id)) {
					text = galClip(n.label, 12);
					prio = 2;
				} else if (tier === 2 && (n.kind === "dream" || n.kind === "episode")) {
					text = galClip(n.label, 14);
				}
				if (!text) continue;
				cands.push({ n: n, forced: forced, text: text, size: size, weight: weight, prio: prio });
			}
			cands.sort((a, b) => a.prio - b.prio || b.n.r - a.n.r);
			const placed = [];
			const free = (x0, y0, x1, y1) => {
				for (let i = 0; i < placed.length; i++) {
					const r = placed[i];
					if (x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1]) return false;
				}
				placed.push([x0, y0, x1, y1]);
				return true;
			};
			for (const c of cands) {
				const n = c.n;
				const text = c.text;
				const a = Math.min(alphaOf(n), 1);
				const p = galToScreen(cam, w, h, n.x, n.y);
				const re = Math.max(n.r, 3.6 / z) * z;
				ctx.globalAlpha = a;
				ctx.font = c.weight + " " + c.size + "px system-ui, -apple-system, 'Segoe UI', sans-serif";
				const below = p.y + re + c.size + 3;
				if (tier === 2 && n.kind === "episode" && !c.forced) {
					const body = galClip(n.summary || n.label, 14);
					const bw = ctx.measureText(body).width;
					if (!free(p.x + re + 5, p.y - 14, p.x + re + 9 + bw, p.y + 16)) continue;
					ctx.textAlign = "left";
					const stamp = (n.day ? String(n.day).slice(5) + " " : "") + clockOf(n.at);
					ctx.font = "500 10.5px ui-monospace, Consolas, monospace";
					ctx.strokeText(stamp, p.x + re + 7, p.y - 2);
					ctx.fillStyle = pal.textDim;
					ctx.fillText(stamp, p.x + re + 7, p.y - 2);
					ctx.font = "500 11.5px system-ui, -apple-system, 'Segoe UI', sans-serif";
					ctx.strokeText(body, p.x + re + 7, p.y + 12);
					ctx.fillStyle = pal.text;
					ctx.fillText(body, p.x + re + 7, p.y + 12);
					ctx.textAlign = "center";
				} else {
					const tw = ctx.measureText(text).width;
					if (!c.forced && !free(p.x - tw / 2 - 2, below - c.size, p.x + tw / 2 + 2, below + 3)) continue;
					ctx.strokeText(text, p.x, below);
					ctx.fillStyle = pal.text;
					ctx.fillText(text, p.x, below);
				}
			}
			ctx.globalAlpha = 1;

			// 缩放读数（节流，避免每帧 setState）
			const zpct = Math.round(z * 100);
			if (zpct !== st.zoomShown && nowMs - st.zoomStamp > 110) {
				st.zoomShown = zpct;
				st.zoomStamp = nowMs;
				if (st.onZoom) st.onZoom(zpct);
			}
		}

		function galNewState() {
			return {
				alive: true, ctx: null, canvas: null, wrap: null, w: 0, h: 0, dpr: 1, time: 0, last: 0, frame: 0, dark: true,
				sim: null, nodeLinks: [], cam: { x: 0, y: 0, zoom: 1, vx: 0, vy: 0, vz: 0 }, target: { x: 0, y: 0, zoom: 1 },
				hover: "", selected: "", focusSet: null, matches: new Set(), laserTargets: [], topEpisodes: new Set(),
				down: null, momentum: { x: 0, y: 0 }, follow: "", autoFit: true, guides: null, motes: galMakeMotes(120),
				zoomShown: -1, zoomStamp: 0, onZoom: null, source: "",
			};
		}

		// 把 props 里的图数据装进模拟：保留同源旧位置，预演 1.5 秒避免首屏乱炸
		function galInstall(st, props, fieldId) {
			const nodes = Array.isArray(props.nodes) ? props.nodes : [];
			const edges = Array.isArray(props.edges) ? props.edges : [];
			const source = String(props.graphKey || "").split(":")[0];
			const keep = st.sim && st.source === source ? st.sim : null;
			const sim = createGalaxySim(nodes, edges, fieldId, { prev: keep, now: Date.now() });
			if (!keep) galSettle(sim, 90);
			st.sim = sim;
			st.nodeLinks = sim.nodes.map(() => []);
			sim.links.forEach((lk, i) => {
				st.nodeLinks[lk.a].push(i);
				st.nodeLinks[lk.b].push(i);
			});
			const eps = sim.nodes.filter((n) => n.kind === "episode").sort((a, b) => (Number(b.salience) || 0) - (Number(a.salience) || 0));
			st.topEpisodes = new Set(eps.slice(0, 6).map((n) => n.id));
			st.guides = galFieldGuides(sim);
			if (st.source !== source) {
				st.autoFit = true;
				st.follow = "";
				if (st.w) {
					const fit = galFitCamera(sim, st.w, st.h, st.w < 720 ? 40 : 90);
					st.cam.x = fit.x;
					st.cam.y = fit.y;
					st.cam.zoom = fit.zoom;
					st.target = fit;
				}
			}
			st.source = source;
			galRefocus(st);
		}

		function galRefocus(st) {
			const sim = st.sim;
			const id = st.hover || st.selected;
			if (!sim || !id || !sim.index.has(id)) {
				st.focusSet = null;
			} else {
				st.focusSet = new Set([id].concat(galNeighborIds(sim, id)));
			}
			st.laserTargets = sim && st.selected && sim.index.has(st.selected) ? galProvenanceTargets(sim, st.selected) : [];
		}

		function galFlyTo(st, id, minZoom) {
			const sim = st.sim;
			const n = sim ? sim.index.get(String(id)) : null;
			if (!n || !st.w) return false;
			st.autoFit = false;
			st.follow = n.id;
			st.momentum.x = 0;
			st.momentum.y = 0;
			st.target = galFlyTarget(n, st.w, st.h, Math.max(st.cam.zoom, minZoom || 1.15));
			return true;
		}

		function galZoomAt(st, factor, sx, sy) {
			const cam = st.cam;
			const nz = clampNum(cam.zoom * factor, GAL_ZOOM_MIN, GAL_ZOOM_MAX);
			const ax = sx == null ? st.w / 2 : sx;
			const ay = sy == null ? st.h / 2 : sy;
			const before = galToWorld(cam, st.w, st.h, ax, ay);
			cam.zoom = nz;
			cam.vz = 0;
			cam.x = before.x - (ax - st.w / 2) / nz;
			cam.y = before.y - (ay - st.h / 2) / nz;
			st.target = { x: cam.x, y: cam.y, zoom: nz };
			st.autoFit = false;
			st.follow = "";
		}

		function GalaxyControls(props) {
			const field = GAL_FIELDS.find((f) => f.id === props.field) || GAL_FIELDS[0];
			return h("div", { className: "fy-gc-controls" },
				h("div", { className: "fy-gc-fields", role: "radiogroup", "aria-label": "引力场" },
					GAL_FIELDS.map((f) => h("button", {
						key: f.id, type: "button", role: "radio", "aria-checked": props.field === f.id ? "true" : "false",
						className: "fy-gc-field" + (props.field === f.id ? " on" : ""), "data-field": f.id,
						onClick: () => props.onField(f.id),
					}, f.label)),
					h(Tip, { text: field.tip, label: "引力场说明", className: "fy-gc-tip" })),
				h("div", { className: "fy-gc-zoom" },
					h("button", { type: "button", className: "fy-gc-zbtn", "aria-label": "缩小", onClick: props.onZoomOut }, "−"),
					h("span", { className: "fy-gc-zval", "aria-live": "polite" }, props.zoomPct + "%"),
					h("button", { type: "button", className: "fy-gc-zbtn", "aria-label": "放大", onClick: props.onZoomIn }, "+"),
					h("button", { type: "button", className: "fy-gc-zbtn fy-gc-reset", onClick: props.onReset }, "⌖ 重置镜头")));
		}

		function GalaxyLegend() {
			return h("div", { className: "fy-gc-legend", "aria-hidden": "true" },
				MEM_PLATFORM_KEYS.map((k) => h("span", { className: "fy-gc-leg", key: k, "data-platform": k },
					h("i", { style: { background: "var(--fy-plat-" + k + ")" } }), MEM_PLATFORMS[k].label)),
				h("span", { className: "fy-gc-legsep" }),
				["topic", "fact", "entity", "dream"].map((kd) => h("span", { className: "fy-gc-leg", key: kd, "data-kind": kd },
					h("i", { className: "fy-gc-shape" }), MEM_KIND_LABEL[kd])));
		}

		// ── SVG 降级星图 ──────────────────────────────────────────────────────────
		function galFmt(v) {
			return String(Math.round(Number(v) * 10) / 10);
		}

		function galPathOf(points, close) {
			let d = "";
			points.forEach((p, i) => { d += (i ? " L " : "M ") + galFmt(p[0]) + " " + galFmt(p[1]); });
			return close ? d + " Z" : d;
		}

		function GalaxySvgStar(props) {
			const n = props.node;
			const x = n.x;
			const y = n.y;
			const r = n.r;
			const plat = n.plat || "misc";
			const weak = n.strength != null && Number(n.strength) < 0.6;
			let body = null;
			if (n.kind === "topic") {
				body = [
					h("circle", { key: "g", className: "fy-gs-glow", cx: x, cy: y, r: r * 2.6 }),
					h("circle", { key: "o", className: "fy-gs-orbit", cx: x, cy: y, r: r * 1.5 }),
					h("circle", { key: "c", className: "fy-gs-core", cx: x, cy: y, r: r * 0.68 }),
				];
			} else if (n.kind === "episode") {
				body = [
					h("circle", { key: "g", className: "fy-gs-glow", cx: x, cy: y, r: r * 2.4, style: { fill: "var(--fy-plat-" + plat + ")" } }),
					n.due || weak ? h("circle", { key: "p", className: "fy-gs-pulse", cx: x, cy: y, r: r * 1.6 }) : null,
					h("circle", { key: "c", className: "fy-gs-dot", cx: x, cy: y, r: r, style: { fill: "var(--fy-plat-" + plat + ")" } }),
				];
			} else if (n.kind === "fact") {
				body = [
					h("path", { key: "g", className: "fy-gs-glow", d: galPathOf([[x, y - r * 2.1], [x + r * 2.1, y], [x, y + r * 2.1], [x - r * 2.1, y]], true) }),
					h("path", { key: "c", className: "fy-gs-fact", d: galPathOf([[x, y - r * 1.25], [x + r * 1.25, y], [x, y + r * 1.25], [x - r * 1.25, y]], true) }),
					n.disputed ? h("path", { key: "d", className: "fy-gs-disputed", d: galPathOf([[x, y - r * 1.8], [x + r * 1.8, y], [x, y + r * 1.8], [x - r * 1.8, y]], true) }) : null,
				];
			} else if (n.kind === "entity") {
				const pts = [];
				for (let i = 0; i < 6; i++) pts.push([x + Math.cos(Math.PI / 6 + (i * Math.PI) / 3) * r * 1.2, y + Math.sin(Math.PI / 6 + (i * Math.PI) / 3) * r * 1.2]);
				body = [
					h("path", { key: "c", className: "fy-gs-entity", d: galPathOf(pts, true) }),
					h("circle", { key: "i", className: "fy-gs-entity-dot", cx: x, cy: y, r: r * 0.3 }),
				];
			} else {
				body = [
					h("circle", { key: "g", className: "fy-gs-glow fy-gs-dream-glow", cx: x, cy: y, r: r * 2.5 }),
					h("circle", { key: "c", className: "fy-gs-dream", cx: x, cy: y, r: r }),
					h("path", { key: "m", className: "fy-gs-crescent", d: "M " + galFmt(x - r * 0.62) + " " + galFmt(y - r * 0.2) + " A " + galFmt(r * 0.68) + " " + galFmt(r * 0.68) + " 0 0 1 " + galFmt(x - r * 0.1) + " " + galFmt(y - r * 0.66) }),
				];
			}
			const showLabel = n.kind === "topic" || props.lit;
			return h("g", {
				className: "fy-gs-star", role: "button", tabIndex: 0, "data-kind": n.kind,
				"data-dim": props.dim ? "1" : undefined, "data-sel": props.selected ? "1" : undefined, "data-hit": props.hit ? "1" : undefined,
				"aria-label": (MEM_KIND_LABEL[n.kind] || "") + " " + n.label,
				onClick: () => props.onSelect(n.id),
				onMouseEnter: () => props.onHover(n.id),
				onMouseLeave: () => props.onHover(""),
				onFocus: () => props.onHover(n.id),
				onBlur: () => props.onHover(""),
				onKeyDown: (e) => {
					if (e && (e.key === "Enter" || e.key === " ")) {
						if (typeof e.preventDefault === "function") e.preventDefault();
						props.onSelect(n.id);
					}
				},
			}, body, showLabel ? h("text", { className: "fy-gs-label", x: x, y: y + r * (n.kind === "topic" ? 1.5 : 1.3) + 12, textAnchor: "middle" }, galClip(n.label, n.kind === "topic" ? 10 : 16)) : null);
		}

		function GalaxySvg(props) {
			const [hoverId, setHoverId] = useState("");
			const [zoom, setZoom] = useState(1);
			const cacheRef = useRef({ key: "", sim: null });
			const fieldId = galFieldId(props.field);
			const key = props.graphKey + "|" + fieldId;
			if (cacheRef.current.key !== key) {
				const keep = cacheRef.current.sim;
				const sim = createGalaxySim(props.nodes, props.edges, keep ? keep.field : fieldId, { prev: keep, now: Date.now() });
				if (keep && keep.field !== fieldId) setGalaxyField(sim, fieldId);
				galSettle(sim, 420);
				cacheRef.current = { key: key, sim: sim };
			}
			const sim = cacheRef.current.sim;
			const VW = 1000;
			const VH = 640;
			const fit = galFitCamera(sim, VW, VH, 70);
			const z = fit.zoom * zoom;
			const guides = galFieldGuides(sim);
			const focusId = hoverId || props.selectedId || "";
			const focusSet = focusId && sim.index.has(focusId) ? new Set([focusId].concat(galNeighborIds(sim, focusId))) : null;
			const matches = galSearchIds(sim, props.query);
			const laser = props.selectedId && sim.index.has(props.selectedId) ? galProvenanceTargets(sim, props.selectedId) : [];
			const sel = props.selectedId ? sim.index.get(props.selectedId) : null;
			const vb = [galFmt(fit.x - VW / 2 / z), galFmt(fit.y - VH / 2 / z), galFmt(VW / z), galFmt(VH / z)].join(" ");

			return h("div", { className: "fy-gc fy-gc-svgmode" },
				h("svg", { className: "fy-gc-svg", viewBox: vb, role: "group", "aria-label": "记忆星海", preserveAspectRatio: "xMidYMid meet" },
					h("g", { className: "fy-gs-guides" },
						guides.wells.map((w) => h("g", { key: w.key },
							h("circle", { className: "fy-gs-well", cx: w.x, cy: w.y, r: w.r, style: { stroke: "var(--fy-plat-" + w.key + ")" } }),
							h("text", { className: "fy-gs-guide-label", x: w.x, y: w.y - w.r - 8, textAnchor: "middle" }, MEM_PLATFORMS[w.key].label + " · " + MEM_PLATFORMS[w.key].sense))),
						guides.rings.map((rg) => h("g", { key: rg.label },
							h("circle", { className: "fy-gs-ring", cx: 0, cy: 0, r: rg.r }),
							h("text", { className: "fy-gs-guide-label", x: 0, y: -rg.r - 5, textAnchor: "middle" }, rg.label)))),
					h("g", { className: "fy-gs-edges" },
						sim.links.map((lk, i) => {
							const a = sim.nodes[lk.a];
							const b = sim.nodes[lk.b];
							const c = galEdgeControl(a.x, a.y, b.x, b.y, a.id + ">" + b.id);
							const lit = focusSet && (a.id === focusId || b.id === focusId);
							return h("path", {
								key: i, className: "fy-gs-edge", "data-kind": lk.kind, "data-lit": lit ? "1" : undefined,
								"data-dim": focusSet && !lit ? "1" : undefined,
								d: "M " + galFmt(a.x) + " " + galFmt(a.y) + " Q " + galFmt(c.x) + " " + galFmt(c.y) + " " + galFmt(b.x) + " " + galFmt(b.y),
							});
						})),
					sel ? h("g", { className: "fy-gs-laser" }, laser.map((tid) => {
						const b = sim.index.get(tid);
						if (!b) return null;
						const d = "M " + galFmt(sel.x) + " " + galFmt(sel.y) + " L " + galFmt(b.x) + " " + galFmt(b.y);
						return h("g", { key: tid },
							h("path", { className: "fy-gs-laser-a", d: d }),
							h("path", { className: "fy-gs-laser-b", d: d }));
					})) : null,
					h("g", { className: "fy-gs-stars" },
						sim.nodes.map((n) => {
							const dim = (focusSet && !focusSet.has(n.id)) || (matches.size > 0 && !matches.has(n.id));
							return h(GalaxySvgStar, {
								key: n.id, node: n, dim: dim, selected: n.id === props.selectedId, hit: matches.has(n.id),
								lit: n.id === hoverId || n.id === props.selectedId || matches.has(n.id),
								onSelect: props.onSelect, onHover: setHoverId,
							});
						}))),
				h(GalaxyLegend),
				h(GalaxyControls, {
					field: fieldId, onField: props.onField, zoomPct: Math.round(z * 100),
					onZoomIn: () => setZoom(clampNum(zoom * 1.25, 0.5, 3)),
					onZoomOut: () => setZoom(clampNum(zoom / 1.25, 0.5, 3)),
					onReset: () => setZoom(1),
				}));
		}

		// ── Canvas 主组件 ─────────────────────────────────────────────────────────
		function GalaxyCanvas(props) {
			const [mode, setMode] = useState(galCanvasCapable() ? "canvas" : "svg");
			const [zoomPct, setZoomPct] = useState(100);
			const wrapRef = useRef(null);
			const canvasRef = useRef(null);
			const hoverRef = useRef(null);
			const stRef = useRef(null);
			if (!stRef.current) stRef.current = galNewState();
			const propsRef = useRef(props);
			propsRef.current = props;
			const st = stRef.current;
			const fieldId = galFieldId(props.field);

			// 画布生命周期：尺寸、事件、动画循环
			useEffect(() => {
				if (mode !== "canvas") return undefined;
				const wrap = wrapRef.current;
				const canvas = canvasRef.current;
				let ctx = null;
				try { ctx = canvas && typeof canvas.getContext === "function" ? canvas.getContext("2d") : null; } catch { ctx = null; }
				if (!wrap || !canvas || !ctx || typeof window === "undefined") {
					setMode("svg");
					return undefined;
				}
				st.alive = true;
				st.ctx = ctx;
				st.canvas = canvas;
				st.wrap = wrap;
				st.dark = galThemeIsDark(wrap);
				st.onZoom = setZoomPct;

				const resize = () => {
					const rect = wrap.getBoundingClientRect();
					const w = Math.max(160, Math.round(rect.width));
					const h2 = Math.max(160, Math.round(rect.height));
					const dpr = Math.min(2, window.devicePixelRatio || 1);
					if (w === st.w && h2 === st.h && dpr === st.dpr) return;
					st.w = w;
					st.h = h2;
					st.dpr = dpr;
					canvas.width = Math.round(w * dpr);
					canvas.height = Math.round(h2 * dpr);
					canvas.style.width = w + "px";
					canvas.style.height = h2 + "px";
					if (st.sim && st.autoFit) st.target = galFitCamera(st.sim, w, h2, w < 720 ? 40 : 90);
				};
				let ro = null;
				if (typeof ResizeObserver !== "undefined") {
					ro = new ResizeObserver(resize);
					ro.observe(wrap);
				} else if (typeof window.addEventListener === "function") {
					window.addEventListener("resize", resize);
				}
				resize();
				if (st.sim && st.w) {
					const fit = galFitCamera(st.sim, st.w, st.h, st.w < 720 ? 40 : 90);
					st.cam.x = fit.x;
					st.cam.y = fit.y;
					st.cam.zoom = fit.zoom;
					st.target = fit;
				}

				const local = (e) => {
					const r = canvas.getBoundingClientRect();
					return { x: e.clientX - r.left, y: e.clientY - r.top };
				};
				const pick = (p) => {
					if (!st.sim) return null;
					const wp = galToWorld(st.cam, st.w, st.h, p.x, p.y);
					return hitTestGalaxyNode(st.sim, wp.x, wp.y, st.cam.zoom);
				};
				const showHover = (n, p) => {
					const el = hoverRef.current;
					if (!el) return;
					if (!n) {
						el.style.opacity = "0";
						return;
					}
					el.textContent = (MEM_KIND_LABEL[n.kind] || "") + " · " + galClip(n.label, 22);
					el.setAttribute("data-kind", n.kind);
					el.style.opacity = "1";
					el.style.transform = "translate(" + Math.round(Math.min(p.x + 14, st.w - 200)) + "px," + Math.round(Math.max(8, p.y - 34)) + "px)";
				};
				const setHover = (id, p) => {
					if (st.hover === id) {
						if (id && p) showHover(st.sim.index.get(id), p);
						return;
					}
					st.hover = id;
					galRefocus(st);
					canvas.style.cursor = id ? "pointer" : "grab";
					showHover(id ? st.sim.index.get(id) : null, p);
				};
				const onDown = (e) => {
					if (e.button != null && e.button !== 0) return;
					const p = local(e);
					const hit = pick(p);
					st.momentum.x = 0;
					st.momentum.y = 0;
					st.down = { sx: p.x, sy: p.y, lx: p.x, ly: p.y, id: hit ? hit.id : "", moved: false, panning: false, vx: 0, vy: 0, stamp: performance.now() };
					try { if (typeof canvas.setPointerCapture === "function" && e.pointerId != null) canvas.setPointerCapture(e.pointerId); } catch {}
				};
				const onMove = (e) => {
					const p = local(e);
					const d = st.down;
					if (!d) {
						const hit = pick(p);
						setHover(hit ? hit.id : "", p);
						return;
					}
					const dx = p.x - d.lx;
					const dy = p.y - d.ly;
					if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) > 4) d.moved = true;
					if (!d.moved) return;
					if (d.id) {
						const n = st.sim.index.get(d.id);
						if (n) {
							const wp = galToWorld(st.cam, st.w, st.h, p.x, p.y);
							n.fx = wp.x;
							n.fy = wp.y;
							galReheat(st.sim, 0.45);
							canvas.style.cursor = "grabbing";
						}
					} else {
						d.panning = true;
						st.autoFit = false;
						st.follow = "";
						st.cam.x -= dx / st.cam.zoom;
						st.cam.y -= dy / st.cam.zoom;
						st.target = { x: st.cam.x, y: st.cam.y, zoom: st.cam.zoom };
						const now = performance.now();
						const span = Math.max(8, now - d.stamp) / 1000;
						d.vx = d.vx * 0.7 + (dx / span) * 0.3;
						d.vy = d.vy * 0.7 + (dy / span) * 0.3;
						d.stamp = now;
						canvas.style.cursor = "grabbing";
					}
					d.lx = p.x;
					d.ly = p.y;
				};
				const onUp = (e) => {
					const d = st.down;
					st.down = null;
					try { if (typeof canvas.releasePointerCapture === "function" && e.pointerId != null) canvas.releasePointerCapture(e.pointerId); } catch {}
					if (!d) return;
					const pr = propsRef.current;
					if (d.id) {
						const n = st.sim.index.get(d.id);
						if (n) {
							n.fx = null;
							n.fy = null;
						}
						if (!d.moved) {
							st.selected = d.id;
							galRefocus(st);
							galFlyTo(st, d.id, 1.15);
							if (pr.onSelect) pr.onSelect(d.id);
						}
					} else if (!d.moved) {
						if (st.selected) {
							st.selected = "";
							st.follow = "";
							galRefocus(st);
							if (pr.onSelect) pr.onSelect("");
						}
					} else if (Math.hypot(d.vx, d.vy) > 140) {
						st.momentum.x = -d.vx / st.cam.zoom;
						st.momentum.y = -d.vy / st.cam.zoom;
					}
					canvas.style.cursor = st.hover ? "pointer" : "grab";
				};
				const onLeave = () => {
					if (!st.down) setHover("", null);
				};
				const onWheel = (e) => {
					if (typeof e.preventDefault === "function") e.preventDefault();
					const p = local(e);
					const unit = e.deltaMode === 1 ? 16 : 1;
					galZoomAt(st, Math.exp(-(Number(e.deltaY) || 0) * unit * 0.0016), p.x, p.y);
				};
				const onKey = (e) => {
					if (e.key === "+" || e.key === "=") galZoomAt(st, 1.2);
					else if (e.key === "-" || e.key === "_") galZoomAt(st, 1 / 1.2);
					else if (e.key === "0") { st.autoFit = true; st.follow = ""; }
				};
				canvas.addEventListener("pointerdown", onDown);
				canvas.addEventListener("pointermove", onMove);
				canvas.addEventListener("pointerup", onUp);
				canvas.addEventListener("pointercancel", onUp);
				canvas.addEventListener("pointerleave", onLeave);
				canvas.addEventListener("wheel", onWheel, { passive: false });
				canvas.addEventListener("keydown", onKey);
				canvas.style.cursor = "grab";

				let raf = 0;
				const loop = (ts) => {
					if (!st.alive) return;
					if (propsRef.current.active !== false && !(typeof document !== "undefined" && document.hidden)) galFrame(st, ts);
					else st.last = 0;
					raf = window.requestAnimationFrame(loop);
				};
				raf = window.requestAnimationFrame(loop);

				return () => {
					st.alive = false;
					st.ctx = null;
					st.onZoom = null;
					if (raf && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(raf);
					if (ro) ro.disconnect();
					else if (typeof window.removeEventListener === "function") window.removeEventListener("resize", resize);
					canvas.removeEventListener("pointerdown", onDown);
					canvas.removeEventListener("pointermove", onMove);
					canvas.removeEventListener("pointerup", onUp);
					canvas.removeEventListener("pointercancel", onUp);
					canvas.removeEventListener("pointerleave", onLeave);
					canvas.removeEventListener("wheel", onWheel);
					canvas.removeEventListener("keydown", onKey);
				};
			}, [mode]);

			// 图数据变化：重建模拟（保留同源旧位置）
			useEffect(() => {
				if (mode !== "canvas") return;
				galInstall(st, propsRef.current, fieldId);
			}, [mode, props.graphKey]);

			// 引力场切换：重新点燃 alpha，900ms 流体形变
			useEffect(() => {
				if (mode !== "canvas" || !st.sim) return;
				setGalaxyField(st.sim, fieldId);
				st.guides = galFieldGuides(st.sim);
				st.autoFit = st.autoFit || !st.selected;
			}, [mode, fieldId]);

			// 选中态 / 搜索 / 外部飞行请求
			useEffect(() => {
				if (mode !== "canvas") return;
				st.selected = props.selectedId || "";
				if (!st.selected) st.follow = "";
				galRefocus(st);
			}, [mode, props.selectedId, props.graphKey]);

			useEffect(() => {
				if (mode !== "canvas") return;
				st.matches = st.sim ? galSearchIds(st.sim, props.query) : new Set();
			}, [mode, props.query, props.graphKey]);

			const flyNonce = props.flyTo ? props.flyTo.nonce : 0;
			useEffect(() => {
				if (mode !== "canvas" || !props.flyTo || !props.flyTo.id) return;
				galFlyTo(st, props.flyTo.id, 1.15);
			}, [mode, flyNonce]);

			if (mode === "svg") {
				return h(GalaxySvg, {
					nodes: props.nodes, edges: props.edges, graphKey: props.graphKey, field: fieldId, onField: props.onField,
					selectedId: props.selectedId, onSelect: (id) => props.onSelect(id), query: props.query,
				});
			}

			const topics = (props.nodes || []).filter((n) => n && n.kind === "topic");
			return h("div", { className: "fy-gc", ref: wrapRef },
				h("canvas", { className: "fy-gc-canvas", ref: canvasRef, tabIndex: 0, role: "img", "aria-label": "记忆星海：拖动平移，滚轮缩放，点击星体查看溯源" }),
				h("ul", { className: "fy-sr-only" }, topics.map((n) => h("li", { key: n.id },
					h("button", { type: "button", onClick: () => props.onSelect(n.id) }, n.label)))),
				h("div", { className: "fy-gc-hover", ref: hoverRef, "aria-hidden": "true" }),
				h(GalaxyLegend),
				h(GalaxyControls, {
					field: fieldId, onField: props.onField, zoomPct: zoomPct,
					onZoomIn: () => galZoomAt(st, 1.25),
					onZoomOut: () => galZoomAt(st, 1 / 1.25),
					onReset: () => { st.autoFit = true; st.follow = ""; if (st.sim && st.w) st.target = galFitCamera(st.sim, st.w, st.h, st.w < 720 ? 40 : 90); },
				}));
		}

		__test.GalaxyCanvas = GalaxyCanvas;
		__test.GalaxySvg = GalaxySvg;
		__test.galPathOf = galPathOf;
		__test.galClip = galClip;
		__test.galRgba = galRgba;

		// ===== Galaxy Inspector & Provenance Trace Spine =====
		// 右侧 380px 光学玻璃检视面板：星体详情、艾宾浩斯强度仪、「✦ 唤醒巩固」、荧光溯源脊线。
		// MemDrawer 保持原有契约（trace / onClose / onRetry / onOpen / onJump），供非星海内的情景 id 使用。

		const MEM_TRACE_LABEL = { raw: "原文", ep: "情景", story: "日故事", topic: "话题", fact: "事实", alarm: "闹钟" };

		function memStamp(node) {
			if (!node) return "";
			const clock = clockOf(node.at);
			const day = node.day || (Number(node.at) > 0 ? localDayOf(node.at) : "");
			return (day ? String(day).slice(5) : "") + (clock ? " " + clock : "");
		}

		// 从星海图里取一个星体的直接邻居（按时间新→旧）
		function memNeighbors(nodes, edges, id) {
			const key = String(id || "");
			const byId = {};
			for (const n of nodes || []) byId[n.id] = n;
			const seen = new Set();
			const out = [];
			for (const e of edges || []) {
				let other = "";
				if (String(e.from) === key) other = String(e.to);
				else if (String(e.to) === key) other = String(e.from);
				if (!other || seen.has(other) || !byId[other]) continue;
				seen.add(other);
				out.push(byId[other]);
			}
			return out.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
		}

		function memStoryBullets(story, epId) {
			const out = [];
			const want = String(epId || "");
			const seen = new Set();
			const walk = (node, depth) => {
				if (!node || depth > 8 || out.length > 24) return;
				if (Array.isArray(node)) { for (const item of node) walk(item, depth + 1); return; }
				if (typeof node !== "object") return;
				const ids = memAsArray(node.epIds).concat(memAsArray(node.epId));
				const text = node.text || node.quote;
				if (ids.includes(want) && typeof text === "string" && text.trim() && !seen.has(text)) {
					seen.add(text);
					out.push({ text: text, epIds: ids });
					return;
				}
				for (const value of Object.values(node)) {
					if (value && typeof value === "object") walk(value, depth + 1);
				}
			};
			walk(story && story.threads, 0);
			return out;
		}

		function MemConfBar(props) {
			const pct = Math.round(clampNum(Number(props.value) * 100, 0, 100));
			return h("div", { className: "fy-gi-conf", "data-tone": props.tone || "cyan" },
				h("span", { className: "fy-gi-conf-label" }, props.label || "置信"),
				h("span", { className: "fy-gi-conf-track" }, h("i", { style: { width: pct + "%" } })),
				h("b", null, pct + "%"));
		}

		function MemStrengthGauge(props) {
			const pct = memStrengthPct(props.strength);
			const state = memStrengthState(props.strength);
			return h("div", { className: "fy-gi-gauge", "data-state": state },
				h("div", { className: "fy-gi-gauge-head" },
					h(Tip, { text: "艾宾浩斯保持率：85% 以上牢固，60% 以下进入衰退；唤醒巩固会把遗忘曲线重新拉起。", label: "保持率说明" },
						h("span", { className: "fy-gi-gauge-title" }, "记忆强度")),
					props.due ? h("span", { className: "fy-tag fy-gi-tag-due" }, "待复习") : null,
					h("b", null, pct + "%")),
				h("div", { className: "fy-gi-gauge-track", role: "meter", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": pct, "aria-label": "记忆强度" },
					h("i", { className: "fy-gi-gauge-fill", style: { width: pct + "%" } }),
					h("span", { className: "fy-gi-gauge-mark", style: { left: "60%" } }),
					h("span", { className: "fy-gi-gauge-mark", style: { left: "85%" } })));
		}

		// 「✦ 唤醒巩固」：成功后翡翠色绽放；演示态由页面统一给出「仅预览」提示
		function MemWakeButton(props) {
			const [phase, setPhase] = useState("idle");
			const timerRef = useRef(0);
			useEffect(() => () => { clearTimeout(timerRef.current); }, []);
			const run = async () => {
				if (phase === "busy") return;
				setPhase("busy");
				let res = null;
				try { res = await props.onWake(props.id); } catch { res = { ok: false }; }
				clearTimeout(timerRef.current);
				if (res && res.ok) {
					setPhase("burst");
					timerRef.current = setTimeout(() => setPhase("idle"), 1700);
				} else {
					setPhase("idle");
				}
			};
			const sparks = [];
			for (let i = 0; i < 10; i++) sparks.push(h("i", { key: i, style: { "--a": i * 36 + "deg" } }));
			return h("button", {
				type: "button", className: "fy-btn fy-gi-wake" + (phase === "burst" ? " burst" : ""), disabled: phase === "busy",
				onClick: run, "aria-live": "polite",
			}, phase === "burst" ? "✓ 已巩固" : phase === "busy" ? "巩固中…" : "✦ 唤醒巩固",
				phase === "burst" ? h("span", { className: "fy-gi-burst", "aria-hidden": "true" }, sparks) : null);
		}

		function MemSkeleton() {
			return h("div", { className: "fy-mp-skel", "aria-label": "读取中" }, h("i"), h("i"), h("i"));
		}

		function MemTraceStep(props) {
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
				const bullets = memStoryBullets(story, epId);
				body = story
					? h("div", null,
						story.title ? h("div", { className: "fy-mp-sub" }, short(story.title, 160)) : null,
						bullets.map((bullet, i) => h("div", { className: "fy-gi-bullet", key: i },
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

			const current = data.ep && String(data.ep.id) === id;
			const jump = kind === "story" && id ? () => props.onJump("story", id)
				: kind === "alarm" && id ? () => props.onJump("alarms", id)
					: (kind === "topic" || kind === "fact") && id ? () => (props.hasNode && props.hasNode(id) && props.onFly ? props.onFly(id) : props.onOpen(id))
						: kind === "ep" && id && !current ? () => props.onOpen(id) : null;
			const idNode = id
				? (jump
					? h("button", { type: "button", className: "fy-mp-id", onClick: jump }, id)
					: h("span", { className: "fy-mp-id" }, id))
				: null;

			return h("li", {
				className: "fy-gi-step", "data-kind": kind || "raw", "data-branch": kind === "topic" || kind === "fact" || kind === "alarm" ? "1" : undefined,
				"data-missing": missing ? "1" : undefined,
			},
				h("div", { className: "fy-gi-step-head" },
					h("span", { className: "fy-tag fy-gi-kindtag" }, MEM_TRACE_LABEL[kind] || kind || "?"),
					idNode,
					missing ? h("span", { className: "fy-tag fy-gi-tag-warn" }, "缺失") : null,
					extra),
				body ? h("div", { className: "fy-gi-step-body" }, body) : null);
		}

		// 荧光溯源脊线：原文 → 情景 → 日故事 → 话题 / 事实 / 闹钟
		function MemTraceSpine(props) {
			const trace = props.trace;
			if (!trace || trace.status === "loading") return h(MemSkeleton);
			if (trace.status === "error") {
				return h("div", { className: "fy-notice err" }, "读取失败：" + trace.error + " ",
					h("button", { type: "button", className: "fy-btn", onClick: () => props.onRetry && props.onRetry(trace.id) }, "重试"));
			}
			const steps = (trace.data && trace.data.trace) || [];
			return h("ol", { className: "fy-gi-spine fy-mp-trace" },
				steps.map((step, i) => h(MemTraceStep, {
					key: step.kind + ":" + (step.id || i) + ":" + i, step: step, data: trace.data,
					onOpen: props.onOpen, onJump: props.onJump, onFly: props.onFly, hasNode: props.hasNode,
				})));
		}

		function MemNeighborList(props) {
			const list = (props.items || []).slice(0, props.limit || 8);
			if (!list.length) return null;
			return h("div", { className: "fy-gi-section" },
				h("div", { className: "fy-gi-section-title" }, props.title),
				h("div", { className: "fy-gi-links" }, list.map((n) => h("button", {
					type: "button", className: "fy-gi-link", key: n.id, "data-kind": n.kind, "data-platform": n.plat || galPlatformKey(n.platform) || undefined,
					onClick: () => props.onFly(n.id),
				},
					h("i", { className: "fy-gi-link-dot" }),
					h("span", { className: "fy-gi-link-text" }, short(n.summary || n.label, 36)),
					n.at ? h("span", { className: "fy-gi-link-time" }, memStamp(n)) : null))));
		}

		function GalaxyInspector(props) {
			const node = props.node;
			const onClose = props.onClose;
			useEffect(() => {
				if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
				const onKey = (e) => { if (e && e.key === "Escape" && onClose) onClose(); };
				window.addEventListener("keydown", onKey);
				return () => {
					if (typeof window.removeEventListener === "function") window.removeEventListener("keydown", onKey);
				};
			}, [onClose]);
			if (!node) return null;

			const plat = galPlatformKey(node.platform);
			const meta = MEM_PLATFORMS[plat];
			const neighbors = memNeighbors(props.nodes, props.edges, node.id);
			const kindLabel = MEM_KIND_LABEL[node.kind] || node.kind;
			const traceHere = props.trace && props.trace.id === node.id ? props.trace : null;
			const sections = [];

			if (node.kind === "topic") {
				sections.push(h("div", { className: "fy-gi-chips", key: "chips" },
					h("span", { className: "fy-chip" }, "情景 ", h("b", null, node.epCount || 0)),
					(node.kw || []).map((kw) => h("span", { className: "fy-tag fy-gi-kw", key: kw }, kw))));
				sections.push(h(MemNeighborList, { key: "eps", title: "星座成员", items: neighbors.filter((n) => n.kind !== "topic"), onFly: props.onFly, limit: 10 }));
				// 话题的父子关系（原「联想」页）：边 kind="parent" 方向是 子 → 父
				const upIds = new Set();
				const downIds = new Set();
				for (const e of props.edges || []) {
					if (e.kind !== "parent") continue;
					if (String(e.from) === String(node.id)) upIds.add(String(e.to));
					else if (String(e.to) === String(node.id)) downIds.add(String(e.from));
				}
				const topicNeighbors = neighbors.filter((n) => n.kind === "topic");
				sections.push(h(MemNeighborList, { key: "up", title: "上级话题", items: topicNeighbors.filter((n) => upIds.has(String(n.id))), onFly: props.onFly }));
				sections.push(h(MemNeighborList, { key: "down", title: "下级话题", items: topicNeighbors.filter((n) => downIds.has(String(n.id))), onFly: props.onFly }));
				sections.push(h(MemNeighborList, { key: "rel", title: "相邻话题", items: topicNeighbors.filter((n) => !upIds.has(String(n.id)) && !downIds.has(String(n.id))), onFly: props.onFly }));
			} else if (node.kind === "episode") {
				sections.push(h("p", { className: "fy-gi-text", key: "text" }, node.summary || node.label));
				sections.push(h("div", { className: "fy-gi-chips", key: "who" },
					node.who && (node.who.name || node.who.kind) ? h("span", { className: "fy-tag" }, node.who.name || node.who.kind) : null,
					node.salience != null ? h("span", { className: "fy-tag" }, "显著度 " + Math.round(Number(node.salience) * 100) + "%") : null));
				sections.push(h(MemStrengthGauge, { key: "gauge", strength: node.strength, due: node.due }));
				sections.push(h("div", { className: "fy-gi-actions", key: "wake" },
					h(MemWakeButton, { id: node.id, onWake: props.onWake })));
				sections.push(h(MemNeighborList, { key: "rel", title: "关联星体", items: neighbors, onFly: props.onFly }));
			} else if (node.kind === "fact") {
				sections.push(h("div", { className: "fy-gi-chips", key: "chips" },
					node.disputed ? h("span", { className: "fy-tag fy-gi-tag-warn" }, "存疑") : h("span", { className: "fy-tag fy-gi-tag-ok" }, "已确立")));
				sections.push(h(MemConfBar, { key: "conf", value: node.conf, tone: node.disputed ? "amber" : "cyan" }));
				sections.push(h(MemNeighborList, { key: "ev", title: "证据情景", items: neighbors, onFly: props.onFly }));
			} else if (node.kind === "entity") {
				sections.push(h(MemNeighborList, { key: "ev", title: "出现于", items: neighbors, onFly: props.onFly }));
			} else {
				sections.push(h("p", { className: "fy-gi-text fy-gi-dream-text", key: "text" }, node.text || node.label));
				sections.push(h("div", { className: "fy-gi-chips", key: "chips" },
					h("span", { className: "fy-tag fy-gi-dreamtag" }, MEM_DREAM_KIND[node.dreamKind] || node.dreamKind || "梦")));
				sections.push(h(MemConfBar, { key: "conf", value: node.conf, tone: "violet" }));
				sections.push(h("div", { className: "fy-gi-section", key: "prov" },
					h("div", { className: "fy-gi-section-title" }, "溯源情景"),
					h("div", { className: "fy-mp-kw" }, memAsArray(node.prov).map((id) =>
						h("button", { type: "button", className: "fy-mp-id", key: id, onClick: () => props.onOpen(id) }, id)))));
			}

			return h("aside", { className: "fy-gi fy-mp-drawer", role: "dialog", "aria-label": "星体检视", "data-kind": node.kind },
				h("div", { className: "fy-gi-head" },
					h("span", { className: "fy-gi-kind", "data-kind": node.kind }, kindLabel),
					meta && plat ? h("span", { className: "fy-gi-plat", "data-platform": plat },
						h(ChannelGlyph, { channel: plat, size: 13 }), meta.label) : null,
					memStamp(node) ? h("span", { className: "fy-gi-time" }, memStamp(node)) : null,
					h("button", { type: "button", className: "fy-btn fy-icon-btn fy-gi-close", onClick: onClose, "aria-label": "关闭检视" }, "✕")),
				h("div", { className: "fy-gi-body" },
					h("h3", { className: "fy-gi-title" }, node.kind === "episode" || node.kind === "dream" ? kindLabel : node.label),
					sections,
					node.kind === "episode" ? h("div", { className: "fy-gi-section" },
						h("div", { className: "fy-gi-section-title" }, "溯源脊线"),
						traceHere
							? h(MemTraceSpine, { trace: traceHere, onOpen: props.onOpen, onJump: props.onJump, onFly: props.onFly, hasNode: props.hasNode, onRetry: props.onRetry })
							: h(MemSkeleton)) : null));
		}

		// 溯源抽屉（兼容旧契约）：非星海内的情景 id 直接在此展开溯源脊线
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

			return h("aside", { className: "fy-gi fy-mp-drawer", role: "dialog", "aria-label": "溯源" },
				h("div", { className: "fy-gi-head" },
					h("span", { className: "fy-gi-kind", "data-kind": "trace" }, "溯源"),
					h("button", { type: "button", className: "fy-btn fy-icon-btn fy-gi-close", onClick: onClose, "aria-label": "关闭溯源" }, "×")),
				h("div", { className: "fy-gi-body" },
					h(MemTraceSpine, { trace: trace, onOpen: props.onOpen, onJump: props.onJump, onFly: props.onFly, hasNode: props.hasNode, onRetry: props.onRetry })));
		}

		__test.MemDrawer = MemDrawer;
		__test.GalaxyInspector = GalaxyInspector;
		__test.MemTraceSpine = MemTraceSpine;
		__test.memNeighbors = memNeighbors;
		__test.memStoryBullets = memStoryBullets;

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

		// ===== Self Portrait · Ebbinghaus Curve · Alarms Board (自我与提醒) =====
		// 左 58%：我是谁三层玻璃卷轴 + 交互式对数艾宾浩斯保持曲线；右 42%：实时闹钟与巡更板。
		// 所有写操作经 U.act（演示星海下由 guardMemDemo 统一拦截并给出温和提示）。

		const MEM_CURVE = { w: 640, h: 270, l: 46, r: 18, t: 18, b: 36, maxDays: 64 };
		const MEM_REVIEW_FILTERS = [
			{ id: "all", label: "全部" },
			{ id: "due", label: "待复习" },
			{ id: "decayed", label: "衰退中" },
		];

		function memCurveX(days) {
			const c = MEM_CURVE;
			const t = clampNum(days, 0, c.maxDays);
			return c.l + (Math.log1p(t) / Math.log1p(c.maxDays)) * (c.w - c.l - c.r);
		}

		function memCurveY(retention) {
			const c = MEM_CURVE;
			return c.t + (1 - clampNum(retention, 0, 1)) * (c.h - c.t - c.b);
		}

		// R(t) = S0 · 0.97^t，横轴取对数；路径命令一律带空格
		function memCurvePath(s0, fromDay) {
			const pts = [];
			const start = Math.max(0, Math.floor(Number(fromDay) || 0));
			for (let day = start; day <= MEM_CURVE.maxDays; day++) {
				pts.push(Math.round(memCurveX(day) * 10) / 10 + " " + Math.round(memCurveY(memRetention(s0, day - start)) * 10) / 10);
			}
			return "M " + pts.join(" L ");
		}

		function memReviewAge(row, now) {
			const hit = Number(row.lastHit) || 0;
			const days = hit > 0 ? (now - hit) / MEM_DAY_MS : Number(row.stabilityDays) || 1;
			return clampNum(days, 0.1, MEM_CURVE.maxDays);
		}

		function MemLockIcon() {
			return h("svg", {
				width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7,
				strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true",
			},
				h("rect", { x: 5, y: 11, width: 14, height: 9, rx: 2.2 }),
				h("path", { d: "M 8 11 L 8 8 A 4 4 0 0 1 16 8 L 16 11" }),
				h("circle", { cx: 12, cy: 15.5, r: 1.1, fill: "currentColor", stroke: "none" }));
		}

		function SelfPortrait(props) {
			const entry = props.entry;
			if (!entry || entry.status === "loading") return h(MemSkeleton);
			if (entry.status === "error") {
				return h("div", { className: "fy-notice err" }, "读取失败：" + entry.error + " ",
					h("button", { type: "button", className: "fy-btn", onClick: props.onRetry }, "重试"));
			}
			const d = entry.data || {};
			const meta = d.meta || {};
			const history = Array.isArray(d.history) ? d.history : [];
			const wins = Array.isArray(d.wins) ? d.wins : [];
			const prov = memAsArray(meta.prov);
			const blank = (text) => (text && String(text).trim() ? text : "还没有记录");

			return h("section", Object.assign({ className: "fy-sa-card fy-sa-who" }, spotlightProps()),
				h("header", { className: "fy-sa-head" },
					h("h3", null, "我是谁"),
					meta.version ? h("span", { className: "fy-tag fy-sa-ver" }, "v" + meta.version) : null,
					meta.updatedAt ? h("span", { className: "fy-sa-when" }, whenText(meta.updatedAt)) : null),
				h("div", { className: "fy-sa-layers" },
					h("div", { className: "fy-sa-layer fy-sa-owner" },
						h("div", { className: "fy-sa-layer-tag" }, h(MemLockIcon), "主人"),
						h("p", null, blank(d.owner))),
					h("div", { className: "fy-sa-layer fy-sa-self" },
						h("div", { className: "fy-sa-layer-tag" }, h("i", { className: "fy-sa-pulse" }), "我自己"),
						h("p", null, blank(d.self)),
						meta.lastReason ? h("div", { className: "fy-sa-reason" },
							meta.lastSection ? h("span", { className: "fy-tag" }, meta.lastSection) : null, meta.lastReason) : null,
						prov.length ? h("div", { className: "fy-mp-kw" }, prov.map((id) =>
							h("button", { type: "button", className: "fy-mp-id", key: id, onClick: () => props.onOpen(id) }, id))) : null),
					h("blockquote", { className: "fy-sa-layer fy-sa-narr" },
						h("div", { className: "fy-sa-layer-tag" }, "叙事"),
						h("p", null, blank(d.narrative)))),
				history.length ? h("div", { className: "fy-sa-history", role: "list", "aria-label": "版本历史" }, history.map((item, i) => h("div", {
					className: "fy-sa-frame", role: "listitem", key: (item.file || "") + i,
				},
					h("b", null, String(item.file || "").replace(/\.md$/i, "") || "v" + i),
					h("span", null, item.at ? whenText(item.at) : "")))) : null,
				wins.length ? h("div", { className: "fy-sa-wins" }, wins.map((w, i) => h("span", { className: "fy-sa-win", key: w.id || i, title: w.source || undefined },
					h("i", { "aria-hidden": "true" }, "✓"), short(w.text, 28)))) : null);
		}

		function EbbinghausCurve(props) {
			const c = MEM_CURVE;
			const rows = props.rows;
			const selected = props.selected;
			const now = props.now;
			const sel = selected ? rows.find((r) => r.id === selected) : null;
			const sAge = sel ? memReviewAge(sel, now) : 0;
			const ticks = [0, 1, 3, 7, 14, 30, 64];
			const yTop = memCurveY(1);
			const yBot = memCurveY(0);
			const area = memCurvePath(1, 0) + " L " + Math.round(memCurveX(c.maxDays) * 10) / 10 + " " + Math.round(yBot * 10) / 10 + " L " + Math.round(memCurveX(0) * 10) / 10 + " " + Math.round(yBot * 10) / 10 + " Z";

			return h("svg", { className: "fy-sa-curve", viewBox: "0 0 " + c.w + " " + c.h, role: "group", "aria-label": "艾宾浩斯保持曲线" },
				h("defs", null,
					h("linearGradient", { id: "fy-sa-curve-fill", x1: 0, y1: 0, x2: 0, y2: 1 },
						h("stop", { offset: "0%", stopColor: "var(--fy-ok)", stopOpacity: 0.28 }),
						h("stop", { offset: "100%", stopColor: "var(--fy-ok)", stopOpacity: 0 }))),
				h("rect", { className: "fy-sa-danger", x: c.l, y: memCurveY(0.6), width: c.w - c.l - c.r, height: yBot - memCurveY(0.6) }),
				[1, 0.85, 0.6, 0.3, 0].map((p) => h("g", { key: p },
					h("line", { className: "fy-sa-grid" + (p === 0.85 ? " is-threshold" : "") + (p === 0.6 ? " is-danger" : ""), x1: c.l, y1: memCurveY(p), x2: c.w - c.r, y2: memCurveY(p) }),
					h("text", { className: "fy-sa-axis", x: c.l - 8, y: memCurveY(p) + 3.5, textAnchor: "end" }, Math.round(p * 100) + "%"))),
				ticks.map((t) => h("g", { key: t },
					h("line", { className: "fy-sa-tick", x1: memCurveX(t), y1: yBot, x2: memCurveX(t), y2: yBot + 5 }),
					h("text", { className: "fy-sa-axis", x: memCurveX(t), y: yBot + 18, textAnchor: "middle" }, t === 0 ? "今" : t + " 天"))),
				h("text", { className: "fy-sa-thresh", x: c.w - c.r - 4, y: memCurveY(0.85) - 5, textAnchor: "end" }, "85% 复习线"),
				h("text", { className: "fy-sa-thresh is-danger", x: c.w - c.r - 4, y: memCurveY(0.6) + 13, textAnchor: "end" }, "60% 衰退带"),
				h("path", { className: "fy-sa-area", d: area, fill: "url(#fy-sa-curve-fill)" }),
				h("path", { className: "fy-sa-line", d: memCurvePath(1, 0) }),
				sel ? h("path", { className: "fy-sa-proj", d: memCurvePath(Number(sel.strength) || 0, Math.round(sAge)) }) : null,
				rows.map((r) => {
					const st = memStrengthState(r.strength);
					const x = memCurveX(memReviewAge(r, now));
					const y = memCurveY(Number(r.strength) || 0);
					const on = r.id === selected;
					return h("g", {
						key: r.id, className: "fy-sa-dot", "data-state": st, "data-on": on ? "1" : undefined, role: "button", tabIndex: 0,
						"aria-label": short(r.text || r.id, 24) + " " + memStrengthPct(r.strength) + "%", "aria-pressed": on ? "true" : "false",
						onClick: () => props.onSelect(r.id),
						onKeyDown: (e) => {
							if (e && (e.key === "Enter" || e.key === " ")) {
								if (typeof e.preventDefault === "function") e.preventDefault();
								props.onSelect(r.id);
							}
						},
					},
						h("circle", { className: "fy-sa-dot-halo", cx: x, cy: y, r: 11 }),
						h("circle", { className: "fy-sa-dot-core", cx: x, cy: y, r: 4.6 }),
						on ? h("circle", { className: "fy-sa-dot-ring", cx: x, cy: y, r: 8 }) : null);
				}),
				h("line", { className: "fy-sa-axisline", x1: c.l, y1: yTop, x2: c.l, y2: yBot }));
		}

		function ReviewObservatory(props) {
			const entry = props.entry;
			const [selected, setSelected] = useState("");
			const [filter, setFilter] = useState("all");
			const now = props.now;
			if (!entry || entry.status === "loading") return h(MemSkeleton);
			if (entry.status === "error") {
				return h("div", { className: "fy-notice err" }, "读取失败：" + entry.error + " ",
					h("button", { type: "button", className: "fy-btn", onClick: props.onRetry }, "重试"));
			}
			const rows = memNormalizeList(entry.data);
			if (!rows.length) return h("section", { className: "fy-sa-card" }, h("header", { className: "fy-sa-head" }, h("h3", null, "艾宾浩斯保持曲线")), h("div", { className: "fy-mp-empty" }, "还没有记录"));
			const list = rows.filter((r) => filter === "all" || (filter === "due" ? r.due : r.decayed));
			const sel = selected ? rows.find((r) => r.id === selected) : null;
			const dueCount = rows.filter((r) => r.due).length;

			return h("section", Object.assign({ className: "fy-sa-card fy-sa-curve-card" }, spotlightProps()),
				h("header", { className: "fy-sa-head" },
					h("h3", null, "艾宾浩斯保持曲线"),
					h(Tip, { text: "纵轴是保持率，横轴是距上次回忆的天数（对数刻度）。曲线按 R(t) = S0 · 0.97^t 衰减；每颗光点是一条真实记忆，点击查看并唤醒巩固。", label: "曲线说明" }),
					h("span", { className: "fy-chip fy-sa-duechip", "data-alert": dueCount ? "1" : undefined }, "待复习 ", h("b", null, dueCount))),
				h(EbbinghausCurve, { rows: rows, selected: selected, now: now, onSelect: (id) => setSelected(id === selected ? "" : id) }),
				sel ? h("div", { className: "fy-sa-detail", "data-state": memStrengthState(sel.strength) },
					h("p", null, short(sel.text || sel.id, 160)),
					h("div", { className: "fy-sa-detail-meta" },
						h("span", { className: "fy-chip" }, "强度 ", h("b", null, memStrengthPct(sel.strength) + "%")),
						h("span", { className: "fy-chip" }, "间隔 ", h("b", null, (sel.stabilityDays || 0) + " 天")),
						sel.nextAt ? h("span", { className: "fy-chip" }, "下次 ", h("b", null, whenText(sel.nextAt))) : null,
						sel.lapses ? h("span", { className: "fy-tag fy-gi-tag-warn" }, "忘 " + sel.lapses + " 次") : null),
					h("div", { className: "fy-sa-detail-actions" },
						h(MemWakeButton, { id: sel.id, onWake: props.onWake }),
						h("button", { type: "button", className: "fy-btn fy-sa-fly", onClick: () => props.onFly(sel.id) }, "飞往星海 ", h(ArrowUpRightIcon, { size: 12 })))) : null,
				h("div", { className: "fy-sa-filters", role: "tablist", "aria-label": "复习筛选" }, MEM_REVIEW_FILTERS.map((f) => h("button", {
					type: "button", role: "tab", key: f.id, className: "fy-cc-pill" + (filter === f.id ? " on" : ""),
					"aria-selected": filter === f.id ? "true" : "false", onClick: () => setFilter(f.id),
				}, f.label))),
				list.length ? h("div", { className: "fy-sa-rlist" }, list.map((r) => {
					const st = memStrengthState(r.strength);
					return h("button", {
						type: "button", className: "fy-sa-rrow" + (r.id === selected ? " on" : ""), key: r.id, "data-state": st,
						onClick: () => setSelected(r.id === selected ? "" : r.id),
					},
						h("span", { className: "fy-sa-rtext" }, short(r.text || r.id, 80)),
						r.due ? h("span", { className: "fy-tag fy-gi-tag-due" }, "待复习") : null,
						h("span", { className: "fy-sa-rbar", "aria-hidden": "true" }, h("i", { style: { width: memStrengthPct(r.strength) + "%" } })),
						h("b", { className: "fy-sa-rpct" }, memStrengthPct(r.strength) + "%"));
				})) : h("div", { className: "fy-mp-empty" }, "还没有记录"));
		}

		const memClock = (ms) => {
			const total = Math.max(0, Math.floor(ms / 1000));
			const hh = Math.floor(total / 3600);
			const mm = Math.floor((total % 3600) / 60);
			const ss = total % 60;
			return pad2(hh) + ":" + pad2(mm) + ":" + pad2(ss);
		};

		function AlarmCountdown(props) {
			const alarm = props.alarm;
			if (!alarm) {
				return h("div", { className: "fy-sa-ring is-idle" },
					h("svg", { viewBox: "0 0 100 100", "aria-hidden": "true" },
						h("circle", { className: "fy-sa-ring-bg", cx: 50, cy: 50, r: 44 })),
					h("div", { className: "fy-sa-ring-mid" }, h("b", null, "—"), h("span", null, "没有等待中的闹钟")));
			}
			const remain = Number(alarm.dueAt) - props.now;
			const frac = clampNum(1 - remain / 86400000, 0, 1);
			const circ = 2 * Math.PI * 44;
			return h("div", { className: "fy-sa-ring" + (remain <= 0 ? " is-due" : "") },
				h("svg", { viewBox: "0 0 100 100", "aria-hidden": "true" },
					h("circle", { className: "fy-sa-ring-bg", cx: 50, cy: 50, r: 44 }),
					h("circle", {
						className: "fy-sa-ring-fg", cx: 50, cy: 50, r: 44, transform: "rotate(-90 50 50)",
						strokeDasharray: (circ * frac).toFixed(1) + " " + circ.toFixed(1),
					})),
				h("div", { className: "fy-sa-ring-mid" },
					h("b", null, remain <= 0 ? "已到点" : memClock(remain)),
					h("span", null, short(alarm.text, 18))));
		}

		function AlarmRow(props) {
			const a = props.alarm;
			const [busy, setBusy] = useState(false);
			const [done, setDone] = useState(false);
			const ack = async () => {
				if (busy) return;
				setBusy(true);
				const res = await props.onAck(a.id);
				setBusy(false);
				if (res && res.ok) setDone(true);
			};
			return h("div", { className: "fy-sa-alarm", "data-state": a.state || "pending" },
				h("span", { className: "fy-sa-alarm-text" }, short(a.text, 80)),
				h("span", { className: "fy-sa-alarm-when" }, a.dueAt ? clockOf(a.dueAt) + " · " + whenText(a.dueAt) : ""),
				props.ackable ? h("button", {
					type: "button", className: "fy-btn fy-sa-ack" + (done ? " done" : ""), disabled: busy || done, onClick: ack,
				}, done ? "✓ 已确认" : busy ? "确认中…" : "✓ 确认") : null,
				a.acks ? h("span", { className: "fy-tag" }, "确认 " + a.acks) : null);
		}

		function AlarmBoard(props) {
			const entry = props.entry;
			const [text, setText] = useState("");
			const [cue, setCue] = useState("");
			const [busy, setBusy] = useState(false);
			const [error, setError] = useState("");
			const [showDone, setShowDone] = useState(false);

			const submit = async (e) => {
				if (e && typeof e.preventDefault === "function") e.preventDefault();
				const body = text.trim();
				if (!body || busy) return;
				setBusy(true);
				setError("");
				const res = await props.onCreate({ action: "create", text: body, cue: cue.trim() || undefined });
				setBusy(false);
				if (res && res.ok) {
					setText("");
					setCue("");
				} else if (res && !res.demo) {
					setError(String(res.error || "创建失败"));
				}
			};

			let body = null;
			if (!entry || entry.status === "loading") body = h(MemSkeleton);
			else if (entry.status === "error") {
				body = h("div", { className: "fy-notice err" }, "读取失败：" + entry.error + " ",
					h("button", { type: "button", className: "fy-btn", onClick: props.onRetry }, "重试"));
			} else {
				const rows = memNormalizeList(entry.data);
				const terminal = (a) => MEM_ALARM_TERMINAL.includes(String(a.state || "").toLowerCase());
				const waiting = rows.filter((a) => !terminal(a) && a.state !== "fired" && a.state !== "missed");
				const fired = rows.filter((a) => a.state === "fired");
				const missed = rows.filter((a) => a.state === "missed");
				const finished = rows.filter(terminal);
				const next = waiting.slice().sort((a, b) => Number(a.dueAt) - Number(b.dueAt))[0] || null;
				const group = (title, tone, list, ackable) => list.length ? h("div", { className: "fy-sa-group", "data-tone": tone, key: tone },
					h("div", { className: "fy-sa-group-title" }, h("i"), title, h("b", null, list.length)),
					list.map((a) => h(AlarmRow, { key: a.id, alarm: a, ackable: ackable, onAck: props.onAck }))) : null;
				body = h("div", null,
					h(AlarmCountdown, { alarm: next, now: props.now }),
					rows.length === 0 ? h("div", { className: "fy-mp-empty" }, "还没有记录") : null,
					group("等待中", "pending", waiting, false),
					group("已响待确认", "fired", fired, true),
					group("错过巡更", "missed", missed, true),
					finished.length ? h("div", { className: "fy-sa-group", "data-tone": "done" },
						h("button", { type: "button", className: "fy-sa-group-title fy-sa-fold", "aria-expanded": showDone ? "true" : "false", onClick: () => setShowDone(!showDone) },
							h("i"), "已完成", h("b", null, finished.length), h("span", { className: "fy-sa-chev" }, showDone ? "▾" : "▸")),
						showDone ? finished.map((a) => h(AlarmRow, { key: a.id, alarm: a, ackable: false, onAck: props.onAck })) : null) : null);
			}

			return h("section", Object.assign({ className: "fy-sa-card fy-sa-alarms" }, spotlightProps()),
				h("header", { className: "fy-sa-head" }, h("h3", null, "闹钟与巡更")),
				h("form", { className: "fy-sa-quick", onSubmit: submit },
					h("input", {
						className: "fy-input fy-sa-q-text", type: "text", value: text, placeholder: "提醒内容", "aria-label": "提醒内容",
						onChange: (e) => setText(e.target.value),
					}),
					h("input", {
						className: "fy-input fy-sa-q-cue", type: "text", value: cue, placeholder: "时间线索，如 明早九点 / 20:30", "aria-label": "时间线索",
						onChange: (e) => setCue(e.target.value),
					}),
					h("button", { type: "submit", className: "fy-btn primary fy-sa-q-go", disabled: busy || !text.trim() }, busy ? "添加中…" : "添加")),
				error ? h("div", { className: "fy-notice err fy-sa-q-err" }, error) : null,
				body);
		}

		function SelfAlarmsBoard(props) {
			const U = props.U;
			const [now, setNow] = useState(Date.now());

			useEffect(() => { U.ensure(["self", "review", "alarms"]); }, [U.demo]);
			useEffect(() => {
				if (typeof setInterval !== "function") return undefined;
				const timer = setInterval(() => setNow(Date.now()), 1000);
				if (timer && typeof timer.unref === "function") timer.unref();
				return () => clearInterval(timer);
			}, []);

			const toast = (res, okText) => memToastResult(props.onNotice, res, okText);
			const wake = async (id) => toast(await U.act("review", { id: id, grade: 4 }), "记忆已唤醒巩固");
			const create = async (payload) => toast(await U.act("alarm", payload), "闹钟已创建");
			const ack = async (id) => toast(await U.act("alarm", { action: "ack", id: id }), "已确认");

			return h("div", { className: "fy-sa" },
				h("div", { className: "fy-sa-col fy-sa-left" },
					h(SelfPortrait, { entry: U.get("self"), onOpen: props.onOpenTrace, onRetry: () => U.reload("self") }),
					h(ReviewObservatory, { entry: U.get("review"), now: now, onWake: wake, onFly: props.onFly, onRetry: () => U.reload("review") })),
				h("div", { className: "fy-sa-col fy-sa-right" },
					h(AlarmBoard, { entry: U.get("alarms"), now: now, onCreate: create, onAck: ack, onRetry: () => U.reload("alarms") })));
		}

		__test.SelfAlarmsBoard = SelfAlarmsBoard;
		__test.memCurvePath = memCurvePath;
		__test.memCurveX = memCurveX;
		__test.memCurveY = memCurveY;

		exports.name = name;
		exports.inject = inject;
		exports.apply = apply;
		exports.__test = __test;
		return module.exports;
	},
});
