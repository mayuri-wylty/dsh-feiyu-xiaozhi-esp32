// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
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
.fy-panel > .fy-card:nth-of-type(2){animation-delay:.03s}
.fy-panel > .fy-card:nth-of-type(3){animation-delay:.06s}
.fy-panel > .fy-card:nth-of-type(4){animation-delay:.09s}
.fy-panel > .fy-card:nth-of-type(5){animation-delay:.12s}
.fy-panel > .fy-card:nth-of-type(6){animation-delay:.15s}
.fy-panel > .fy-card:nth-of-type(n+7){animation-delay:.18s}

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
