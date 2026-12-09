// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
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
@keyframes fy-enter{from{opacity:0;transform:translateY(8px) scale(.992)}to{opacity:1;transform:translateY(0) scale(1)}}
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