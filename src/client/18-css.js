// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
		// ── 样式（用 DSH 主题变量，浅色/深色都跟着走）──────────────────────────
		const CSS = `
.fy-panel{min-width:0;max-width:100%;display:flex;flex-direction:column;gap:14px;padding:2px 0 48px;color:var(--dsw-alias-label-primary,inherit);font-size:13px}
.fy-hero{display:flex;align-items:center;gap:12px}
.fy-avatar{width:42px;height:42px;border-radius:13px;display:flex;align-items:center;justify-content:center;font-size:22px;
  background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 8%,transparent));
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 14%,transparent))}
.fy-h1{font-size:15px;font-weight:600;line-height:1.3}
.fy-card{border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 14%,transparent));border-radius:12px;
  background:var(--dsw-alias-bg-l1,color-mix(in srgb,currentColor 3%,transparent));padding:14px 16px}
.fy-card-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px 10px;margin-bottom:10px}
.fy-card-title{font-size:13px;font-weight:600}
.fy-row{display:flex;align-items:center;gap:10px;margin:8px 0;flex-wrap:wrap}
.fy-label{min-width:96px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-input,input.fy-input,select.fy-input,textarea.fy-input{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 6%,transparent));
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 16%,transparent));color:inherit;border-radius:8px;
  padding:6px 9px;font:inherit;font-size:13px;min-width:0;outline:none}
input.fy-input:focus,select.fy-input:focus,textarea.fy-input:focus{border-color:var(--dsw-alias-brand-primary,#3b6cf6)}
input.fy-input{width:190px}
input.fy-w-lg{width:340px}
input.fy-w-md{width:248px}
input.fy-w-sm{width:84px}
input.fy-w-xs{width:64px}
select.fy-input{width:250px;min-width:0;max-width:100%}
textarea.fy-input{width:100%;min-height:136px;resize:vertical;line-height:1.65;font-family:inherit}
.fy-btn{background:transparent;
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 26%,transparent));
  color:var(--dsw-alias-label-secondary,#6b7480);border-radius:8px;
  padding:5px 12px;font:inherit;font-size:12.5px;font-weight:400;cursor:pointer;
  transition:background .15s,border-color .15s,color .15s}
.fy-btn:hover{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 8%,transparent));color:var(--dsw-alias-label-primary,inherit);border-color:color-mix(in srgb,currentColor 40%,transparent)}
.fy-btn:disabled{opacity:.55;cursor:default}
.fy-btn.primary{background:#3b6cf6;border-color:#3b6cf6;color:#fff;font-weight:600;box-shadow:0 1px 3px rgba(59,108,246,.28)}
.fy-btn.primary:hover{background:#2f5be0;color:#fff;border-color:#2f5be0}

.fy-switch{position:relative;flex:none;width:38px;height:22px;padding:0;border-radius:22px;cursor:pointer;
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 18%,transparent));
  background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 10%,transparent));transition:background .16s,border-color .16s}
.fy-switch i{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;
  background:var(--dsw-alias-label-tertiary,#9aa4b2);transition:left .16s,background .16s}
.fy-switch.on{background:var(--dsw-alias-brand-primary,#3b6cf6);border-color:var(--dsw-alias-brand-primary,#3b6cf6)}
.fy-switch.on i{left:18px;background:#fff}
.fy-switch:disabled{opacity:.55;cursor:default}
.fy-stats{display:flex;flex-wrap:wrap;gap:8px}
.fy-chip{font-size:12px;padding:4px 10px;border-radius:999px;background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 6%,transparent));
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 10%,transparent))}
.fy-chip b{font-weight:600}
.fy-group{display:flex;flex-direction:column;gap:10px}
.fy-group-head{align-self:flex-start;background:transparent;border:0;padding:2px 0;font:inherit;font-size:13px;font-weight:600;color:inherit;cursor:pointer}
.fy-group-body{flex-direction:column;gap:14px}
.fy-group.sub .fy-group-head{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary,#8b95a5);margin-top:6px}
.fy-group.sub .fy-group-body{gap:0}
.fy-conn-qr{width:160px;height:160px;border-radius:8px;background:#fff;object-fit:contain}
.fy-mem{max-height:232px;overflow:auto;margin-top:8px;font-size:12px;line-height:1.7}
.fy-report{max-height:260px;overflow:auto;margin-top:8px;font-size:12px;line-height:1.7;
  background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 6%,transparent));
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 14%,transparent));
  border-radius:8px;padding:10px 12px;white-space:pre-wrap;word-break:break-word}
.fy-mem-item{padding:4px 0;border-bottom:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 10%,transparent));
  color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-mem-item b{color:var(--dsw-alias-label-primary,inherit);font-weight:500;margin-right:6px}
.fy-tag{font-size:10.5px;padding:0 6px;border-radius:5px;margin-right:6px;
  background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 8%,transparent));color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-notice{font-size:12px;line-height:1.5;padding:8px 12px;border-radius:8px;
  background:color-mix(in srgb,#3b6cf6 14%,transparent);color:var(--dsw-alias-label-primary,inherit)}
.fy-notice.err{background:color-mix(in srgb,#c9564d 16%,transparent)}
.fy-check{font-size:12px;line-height:1.8;margin-top:8px;max-height:200px;overflow:auto}
.fy-check span.ok{color:#3fbf6f}
.fy-check span.no{color:#c9564d}
.fy-mono{font-family:ui-monospace,Consolas,"Courier New",monospace;font-size:12px;word-break:break-all;overflow-wrap:anywhere}
.fy-dev b,.fy-esp32-wl{overflow-wrap:anywhere}
.fy-dev{display:flex;align-items:center;gap:8px;padding:6px 0;font-size:12px;
  border-bottom:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 10%,transparent))}
.fy-dev b{font-weight:500}
.fy-bubble{font-size:12px;line-height:1.6;padding:5px 9px;border-radius:8px;margin:4px 0;word-break:break-word;
  background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 6%,transparent))}
.fy-bubble b{font-weight:600;margin-right:6px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-bubble.user{background:color-mix(in srgb,#3b6cf6 12%,transparent)}
.fy-bubble.assistant{background:color-mix(in srgb,#3fbf6f 12%,transparent)}
/* ── T2 新原语（Field / Toggle / NumberField / Segmented / StatusDot / ChannelCard / DangerZone / useSave）── */
.fy-danger{--fy-danger:#c9564d;color:var(--fy-danger)}
.fy-switch.fy-danger.on{background:var(--fy-danger);border-color:var(--fy-danger)}
.fy-dot-ok,.fy-dot-warn,.fy-dot-off{display:inline-block;width:6px;height:6px;border-radius:50%;margin-right:6px;vertical-align:1px}
.fy-dot-ok{background:#3fbf6f}
.fy-dot-warn{background:#d9a13a}
.fy-dot-off{background:#c9564d}
.fy-dot-idle{display:inline-block;width:6px;height:6px;border-radius:50%;margin-right:6px;vertical-align:1px;background:var(--dsw-alias-label-tertiary,#9aa4b2);opacity:.5}
.fy-suffix{font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5);white-space:nowrap}
.fy-input-err,input.fy-input.fy-input-err{border-color:#c9564d}
.fy-icon-btn{padding:5px 9px;line-height:1}
.fy-unl{display:inline-flex;align-items:center;gap:6px;margin-left:6px}
.fy-unl-label{font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5);white-space:nowrap}
.fy-flash{animation:fy-flash 0.9s ease-out}
@keyframes fy-flash{0%{border-color:#3fbf6f;box-shadow:0 0 0 3px color-mix(in srgb,#3fbf6f 35%,transparent)}100%{box-shadow:0 0 0 0 transparent}}
.fy-seg{display:inline-flex;border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 18%,transparent));border-radius:8px;overflow:hidden}
.fy-seg-opt{background:transparent;border:0;border-left:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 18%,transparent));
  color:var(--dsw-alias-label-secondary,#6b7480);padding:5px 14px;font:inherit;font-size:12.5px;cursor:pointer}
.fy-seg-opt:first-child{border-left:0}
.fy-seg-opt.on{background:var(--dsw-alias-brand-primary,#3b6cf6);color:#fff}
.fy-seg-opt.danger.on{background:#c9564d;color:#fff}
.fy-channel .fy-card-head{align-items:center;min-height:28px}
.fy-channel .fy-card-title{display:flex;align-items:center}
.fy-channel .fy-card-title .fy-dot-ok,.fy-channel .fy-card-title .fy-dot-warn,.fy-channel .fy-card-title .fy-dot-off,.fy-channel .fy-card-title .fy-dot-idle{margin:0 0 0 8px}
.fy-zone{display:flex;flex-direction:column;gap:6px;border-left:3px solid #c9564d;padding-left:12px}
.fy-zone-head{display:flex;align-items:center;gap:10px;align-self:flex-start;background:transparent;border:0;padding:2px 0;font:inherit;font-size:13px;font-weight:600;color:inherit;cursor:pointer}
.fy-zone-summary{font-size:11.5px;font-weight:400;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-zone-body{flex-direction:column;gap:0}
.fy-esp32-checks{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;font-size:12px}
.fy-esp32-chk{display:inline-flex;align-items:center;white-space:nowrap}
.fy-esp32-allow{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.fy-esp32-wl{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-family:ui-monospace,Consolas,"Courier New",monospace;padding:2px 4px 2px 9px;border-radius:999px;
  background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 6%,transparent));border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 10%,transparent))}
.fy-esp32-wl-x{background:transparent;border:0;padding:0 5px;font:inherit;font-size:14px;line-height:1;color:var(--dsw-alias-label-tertiary,#98a2b3);cursor:pointer}
.fy-esp32-wl-x:hover{color:#c9564d}
.fy-esp32-join{margin-left:auto;padding:2px 10px;font-size:11.5px}
.fy-esp32-kind{margin-top:12px;padding-top:8px;border-top:1px dashed var(--dsw-alias-border-l2,rgba(128,128,128,.25))}
.fy-general-group{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#8b95a5);margin:12px 0 2px}
.fy-general-group:first-of-type{margin-top:0}
/* ── T7：状态条 / 通道卡头 / 连接状态行 ── */
.fy-statusbar{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;padding:8px 12px;border-radius:12px;
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 14%,transparent));
  background:var(--dsw-alias-bg-l1,color-mix(in srgb,currentColor 3%,transparent))}
.fy-sb-dots{display:flex;align-items:center;flex-wrap:wrap;gap:2px 14px;min-width:0}
.fy-sb-dot{display:inline-flex;align-items:center;background:transparent;border:0;padding:3px 0;font:inherit;font-size:12.5px;color:inherit;cursor:pointer;white-space:nowrap}
.fy-sb-dot:hover{color:var(--dsw-alias-brand-primary,#3b6cf6)}
.fy-sb-right{display:flex;align-items:center;gap:8px;margin-left:auto}
.fy-card-act{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:6px 8px}
.fy-conn-sum{font-size:12.5px;flex:1 1 140px;min-width:0}
.fy-field:has(.fy-conn-sum){flex-wrap:wrap}
.fy-field .fy-btn,.fy-field .fy-tag{white-space:nowrap;flex:none}
.fy-conn-cap{font-size:12px}
.fy-esp32-sec{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#8b95a5)}
/* ── T20：记忆页（独立设置页 + 只读八层）── */
.fy-mp{display:flex;flex-direction:column;gap:12px;min-width:0}
.fy-mp-head{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px}
.fy-mp-title{font-size:15px;font-weight:600}
.fy-mp-chips{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
.fy-mp-head .fy-btn{margin-left:auto}
.fy-mp-tabs{display:flex;flex-wrap:wrap;gap:4px;border-bottom:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 12%,transparent));padding-bottom:6px}
.fy-mp-tab{background:transparent;border:1px solid transparent;border-radius:999px;padding:4px 11px;font:inherit;font-size:12.5px;
  color:var(--dsw-alias-label-secondary,#8b95a5);cursor:pointer;white-space:nowrap}
.fy-mp-tab:hover{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 6%,transparent));color:var(--dsw-alias-label-primary,inherit)}
.fy-mp-tab.on{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 8%,transparent));border-color:var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 16%,transparent));
  color:var(--dsw-alias-label-primary,inherit);font-weight:600}
.fy-mp-body{min-width:0}
.fy-mp-day{border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 12%,transparent));border-radius:10px;overflow:hidden}
.fy-mp-day+.fy-mp-day{margin-top:8px}
.fy-mp-day-head{display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;background:transparent;border:0;font:inherit;color:inherit;text-align:left;cursor:pointer}
.fy-mp-day-head:hover{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 5%,transparent))}
.fy-mp-day-count{margin-left:auto;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#98a2b3);flex:none}
.fy-mp-day-body{border-top:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 10%,transparent));padding:4px 10px 8px}
.fy-mp-thread{padding:5px 0 2px}
.fy-mp-thread+.fy-mp-thread{border-top:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 9%,transparent))}
.fy-mp-thread-title{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary,#8b95a5);margin:2px 0 4px}
.fy-mp-item{display:flex;align-items:baseline;gap:8px;width:100%;min-width:0;padding:5px 6px;background:transparent;border:0;border-radius:8px;
  font:inherit;color:inherit;text-align:left;cursor:pointer}
.fy-mp-item:hover{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 6%,transparent))}
.fy-mp-time{font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#98a2b3);flex:none}
.fy-mp-who{font-weight:500;flex:none}
.fy-mp-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fy-mp-wrap{white-space:normal;overflow:visible}
.fy-mp-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px;margin-left:auto;flex:none}
.fy-mp-row{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 10px;padding:7px 0;
  border-bottom:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 9%,transparent))}
.fy-mp-row:last-child{border-bottom:0}
.fy-mp-rowbtn{width:100%;background:transparent;border:0;border-bottom:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 9%,transparent));
  padding:7px 2px;font:inherit;color:inherit;text-align:left;cursor:pointer}
.fy-mp-rowbtn:hover{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 5%,transparent))}
.fy-mp-sub{font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5);min-width:0;overflow-wrap:anywhere}
.fy-mp-kw{display:flex;flex-wrap:wrap;gap:4px}
.fy-mp-empty{padding:18px 4px;font-size:12.5px;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-mp-skel{display:flex;flex-direction:column;gap:8px;padding:6px 0}
.fy-mp-skel i{display:block;height:12px;border-radius:6px;
  background:linear-gradient(90deg,var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 6%,transparent)),var(--dsw-alias-bg-l1,color-mix(in srgb,currentColor 2%,transparent)),var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 6%,transparent)));
  background-size:200% 100%;animation:fy-mp-shimmer 1.2s linear infinite}
.fy-mp-skel i:nth-child(2){width:86%}
.fy-mp-skel i:nth-child(3){width:64%}
@keyframes fy-mp-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
.fy-mp-controls{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px}
.fy-mp-controls .fy-input{width:auto;max-width:100%}
.fy-mp-tree-children{margin-left:16px;padding-left:10px;border-left:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 12%,transparent))}
.fy-mp-drawer{position:fixed;z-index:40;top:72px;right:16px;bottom:16px;width:min(420px,calc(100vw - 32px));overflow:auto;padding:14px 16px;
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 16%,transparent));border-radius:12px;
  background:var(--dsw-alias-bg-l1,#fff);box-shadow:0 12px 40px rgba(0,0,0,.22)}
.fy-mp-drawer-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
.fy-mp-trace{display:flex;flex-direction:column;gap:6px}
.fy-mp-trace-row{padding:5px 0;border-bottom:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 9%,transparent))}
.fy-mp-trace-row:last-child{border-bottom:0}
.fy-mp-trace-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.fy-mp-trace-ep{margin-left:14px}
.fy-mp-trace-story{margin-left:28px}
.fy-mp-trace-topic,.fy-mp-trace-fact,.fy-mp-trace-alarm{margin-left:42px}
.fy-mp-trace-bullet{font-size:12px;line-height:1.6;margin-top:3px}
.fy-mp-id{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 8%,transparent));border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 12%,transparent));
  border-radius:5px;padding:0 5px;font:inherit;font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5);cursor:pointer;overflow-wrap:anywhere;text-align:left}
button.fy-mp-id:hover{color:var(--dsw-alias-label-primary,inherit);border-color:var(--dsw-alias-brand-primary,#3b6cf6)}
span.fy-mp-id{cursor:default}
.fy-mp-legacy{margin-top:14px}
.fy-mp-legacy-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#8b95a5);margin-bottom:2px}
@media (max-width:640px){
  .fy-mp-tabs{flex-wrap:nowrap;overflow-x:auto;padding-bottom:4px}
  .fy-mp-tab{flex:0 0 auto}
  .fy-mp-head{align-items:flex-start}
  .fy-mp-head .fy-btn{margin-left:0}
  .fy-mp-item{flex-wrap:wrap}
  .fy-mp-text{white-space:normal;overflow:visible}
  .fy-mp-meta{margin-left:0}
  .fy-mp-drawer{position:static;width:auto;max-height:none;margin-top:12px;box-shadow:none}
  .fy-mp-trace-story{margin-left:14px}
  .fy-mp-trace-topic,.fy-mp-trace-fact,.fy-mp-trace-alarm{margin-left:28px}
}

/* ── T07：首屏待处理清单（数据源 /api/doctor）── */
.fy-pending{display:flex;flex-direction:column;gap:6px;padding:12px 14px;border-radius:12px;
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 14%,transparent));
  background:var(--dsw-alias-bg-l1,color-mix(in srgb,currentColor 3%,transparent))}
.fy-pending-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px}
.fy-pending-title{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:13px;font-weight:600}
.fy-pending-counts{font-size:11.5px;font-weight:400;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-act{display:flex;align-items:center;gap:8px;margin-left:auto}
.fy-pending-checked{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap}
.fy-pending-empty,.fy-pending-ok{padding:6px 0 2px;font-size:12.5px}
.fy-pending-ok{color:#2e9e5b}
.fy-pending-item+.fy-pending-item{padding-top:8px;border-top:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 10%,transparent))}
.fy-pending-item-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px}
.fy-pending-sev{flex:none;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px}
.fy-pending-sev.sev-blocker{background:color-mix(in srgb,#c9564d 16%,transparent);color:#c9564d}
.fy-pending-sev.sev-warn{background:color-mix(in srgb,#d9a13a 20%,transparent);color:#a9741d}
.fy-pending-sev.sev-info{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 8%,transparent));color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-item-title{font-size:12.5px;font-weight:600;min-width:0;overflow-wrap:anywhere}
.fy-pending-stale,.fy-pending-src{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap}
.fy-pending-stale{border:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 20%,transparent));border-radius:5px;padding:0 5px}
.fy-pending-fix{margin-left:auto}
.fy-pending-manual{margin-left:auto;font-size:11.5px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-detail{margin-top:3px;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-pending-note{margin-top:4px;font-size:11.5px;line-height:1.5;overflow-wrap:anywhere}
.fy-pending-note.ok{color:#2e9e5b}
.fy-pending-note.pending{color:#a9741d}
.fy-pending-note.err{color:#c9564d}
.fy-pending-note.manual{color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-probe-err{margin-top:2px;font-size:11.5px;color:#a9741d}
@media (max-width:640px){
  .fy-pending-act{margin-left:0;width:100%}
  .fy-pending-fix,.fy-pending-manual{margin-left:0}
}

/* ── T09：可聚焦提示气泡（tooltip）/ 读屏专用文本 ── */
.fy-tip{position:relative;display:inline-flex;align-items:center}
.fy-tip-btn{width:16px;height:16px;padding:0;border-radius:50%;border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 22%,transparent));
  background:transparent;color:var(--dsw-alias-label-tertiary,#98a2b3);font:inherit;font-size:10px;line-height:1;cursor:help;flex:none}
.fy-tip-btn:hover,.fy-tip-btn:focus-visible{color:var(--dsw-alias-brand-primary,#3b6cf6);border-color:var(--dsw-alias-brand-primary,#3b6cf6);outline:none}
/* 隐藏态用 display:none 而不是 visibility:hidden —— 后者虽然看不见，绝对定位的气泡仍计入
   scrollWidth，卡在右边缘的「?」会把 360px 的页面撑到 500+。display:none 的节点不参与布局，
   aria-describedby 仍能取到它的文本（ARIA 规定被引用的隐藏节点参与描述计算）。
   窄屏下气泡改为右对齐，避免展开时把页面推出视口。 */
.fy-tip-pop{position:absolute;z-index:30;left:0;top:calc(100% + 6px);min-width:180px;max-width:320px;padding:7px 10px;border-radius:8px;
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 18%,transparent));background:var(--dsw-alias-bg-l1,#fff);
  box-shadow:0 8px 24px rgba(0,0,0,.18);font-size:12px;font-weight:400;line-height:1.5;color:var(--dsw-alias-label-primary,inherit);
  white-space:pre-line;text-align:left;display:none}
.fy-tip:hover>.fy-tip-pop,.fy-tip:focus-within>.fy-tip-pop{display:block;animation:fy-tip-in .12s ease-out}
@keyframes fy-tip-in{from{opacity:0}to{opacity:1}}
@media (max-width:640px){.fy-tip-pop{left:auto;right:0;max-width:calc(100vw - 24px)}}
.fy-dot-ok,.fy-dot-warn,.fy-dot-off,.fy-dot-idle{position:relative}
.fy-dot-ok[tabindex],.fy-dot-warn[tabindex],.fy-dot-off[tabindex],.fy-dot-idle[tabindex]{cursor:help}
.fy-dot-ok[tabindex]:focus-visible,.fy-dot-warn[tabindex]:focus-visible,.fy-dot-off[tabindex]:focus-visible,.fy-dot-idle[tabindex]:focus-visible{
  outline:2px solid var(--dsw-alias-brand-primary,#3b6cf6);outline-offset:2px;border-radius:2px}
.fy-dot-ok:hover>.fy-tip-pop,.fy-dot-warn:hover>.fy-tip-pop,.fy-dot-off:hover>.fy-tip-pop,.fy-dot-idle:hover>.fy-tip-pop,
.fy-dot-ok:focus-within>.fy-tip-pop,.fy-dot-warn:focus-within>.fy-tip-pop,.fy-dot-off:focus-within>.fy-tip-pop,.fy-dot-idle:focus-within>.fy-tip-pop{
  display:block;animation:fy-tip-in .12s ease-out}
.fy-dot-ok>.fy-tip-pop,.fy-dot-warn>.fy-tip-pop,.fy-dot-off>.fy-tip-pop,.fy-dot-idle>.fy-tip-pop{left:-8px;top:12px}
@media (max-width:640px){.fy-dot-ok>.fy-tip-pop,.fy-dot-warn>.fy-tip-pop,.fy-dot-off>.fy-tip-pop,.fy-dot-idle>.fy-tip-pop{left:auto;right:-8px}}
.fy-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}

/* ── T08：配置向导（选平台 → 填必填 → 测试 → 启用）── */
.fy-wizard{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:12px;
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 14%,transparent));
  background:var(--dsw-alias-bg-l1,color-mix(in srgb,currentColor 3%,transparent))}
.fy-wizard-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px}
.fy-wizard-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:13px;font-weight:600}
.fy-wizard-sub{font-size:11.5px;font-weight:400;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-act{display:flex;align-items:center;gap:8px;margin-left:auto}
.fy-wizard-tip{font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-wizard-steps{display:flex;flex-wrap:wrap;gap:6px}
.fy-wizard-step{font-size:11px;padding:2px 9px;border-radius:999px;white-space:nowrap;
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 16%,transparent));
  color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-step.on{background:#3b6cf6;border-color:#3b6cf6;color:#fff;font-weight:600}
.fy-wizard-step.done{color:#2e9e5b;border-color:color-mix(in srgb,#2e9e5b 45%,transparent)}
.fy-wizard-doctor{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:10px;
  background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 5%,transparent));
  border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 10%,transparent))}
.fy-wizard-doc-head{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px}
.fy-wizard-doc-title{font-size:12px;font-weight:600}
.fy-wizard-doc-counts{font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-doc-checked{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap}
.fy-wizard-doc-head .fy-btn{margin-left:auto}
.fy-wizard-doc-empty{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-wizard-doc-ok{font-size:11.5px;color:#2e9e5b}
.fy-wizard-doc-item{padding-top:5px}
.fy-wizard-doc-item+.fy-wizard-doc-item{margin-top:2px;border-top:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 10%,transparent))}
.fy-wizard-doc-item-head{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px}
.fy-wizard-sev{flex:none;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px}
.fy-wizard-sev.sev-blocker{background:color-mix(in srgb,#c9564d 16%,transparent);color:#c9564d}
.fy-wizard-sev.sev-warn{background:color-mix(in srgb,#d9a13a 20%,transparent);color:#a9741d}
.fy-wizard-sev.sev-info{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 8%,transparent));color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-doc-item-title{font-size:12px;font-weight:600;min-width:0;overflow-wrap:anywhere}
.fy-wizard-stale{font-size:10px;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap;
  border:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 20%,transparent));border-radius:5px;padding:0 5px}
.fy-wizard-fix{margin-left:auto}
.fy-wizard-manual{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-doc-detail{margin-top:2px;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-wizard-note{margin-top:2px;font-size:11.5px;line-height:1.5;overflow-wrap:anywhere}
.fy-wizard-note.ok{color:#2e9e5b}
.fy-wizard-note.err{color:#c9564d}
.fy-wizard-note.pending{color:#a9741d}
.fy-wizard-note.manual{color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-body{display:flex;flex-direction:column;gap:8px;min-width:0}
.fy-wizard-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.fy-wizard-plat{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;
  background:transparent;border:1px solid var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 16%,transparent));
  border-radius:10px;padding:8px 10px;font:inherit;color:inherit;text-align:left;cursor:pointer;transition:border-color .15s,background .15s}
.fy-wizard-plat:hover{background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 6%,transparent))}
.fy-wizard-plat.on{border-color:#3b6cf6;box-shadow:inset 0 0 0 1px #3b6cf6}
.fy-wizard-plat-name{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:12.5px;font-weight:600}
.fy-wizard-plat-state{font-size:10px;font-weight:400;padding:0 6px;border-radius:999px;
  background:var(--dsw-alias-bg-l2,color-mix(in srgb,currentColor 8%,transparent));color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-wizard-plat-state.on{color:#2e9e5b}
.fy-wizard-plat-need{font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-wizard-plat-badge{font-size:10.5px;color:#c9564d}
.fy-wizard-fields{display:flex;flex-direction:column;gap:6px;min-width:0}
.fy-wizard-field{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;min-width:0}
.fy-wizard-field-label{min-width:120px;font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-field .fy-input{flex:1 1 240px;width:auto;max-width:100%}
.fy-wizard-field-err{flex-basis:100%;font-size:11px;color:#c9564d;overflow-wrap:anywhere}
.fy-wizard-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;min-width:0}
.fy-wizard-test-note{font-size:12px;line-height:1.5;padding:6px 9px;border-radius:8px;overflow-wrap:anywhere}
.fy-wizard-test-note.ok{background:color-mix(in srgb,#3fbf6f 12%,transparent);color:#2e9e5b}
.fy-wizard-test-note.fail{background:color-mix(in srgb,#c9564d 12%,transparent);color:#c9564d}
.fy-wizard-test-note.skip{background:color-mix(in srgb,#d9a13a 14%,transparent);color:#a9741d}
.fy-wizard-foot{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;padding-top:8px;
  border-top:1px dashed var(--dsw-alias-border-l2,color-mix(in srgb,currentColor 12%,transparent))}
.fy-wizard-gate{font-size:11.5px;color:var(--dsw-alias-label-secondary,#8b95a5);min-width:0;overflow-wrap:anywhere}
.fy-wizard-nav{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-left:auto}
@media (max-width:640px){
  .fy-wizard-act{margin-left:0;width:100%}
  .fy-wizard-nav{margin-left:0;width:100%}
  .fy-wizard-field-label{min-width:0}
  .fy-wizard-field .fy-input{flex-basis:100%}
}

/* ── T10：实验功能的二次确认块 ── */
.fy-exp-confirm{display:flex;flex-direction:column;gap:4px;margin:8px 0;padding:10px 12px;border-radius:8px;
  border:1px solid #c9564d;background:color-mix(in srgb,#c9564d 7%,transparent)}
.fy-exp-confirm-title{font-size:13px;font-weight:600;color:#c9564d}
.fy-exp-confirm-risk{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#6b7480)}
.fy-exp-confirm .fy-row{margin:4px 0 0}
`;
