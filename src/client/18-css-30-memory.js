// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
		// ── 记忆页样式（T01 迁入基线，T06 全面升维；严格保留移动端 3 条压缩契约）──
		const CSS_MEMORY = `
.fy-mp{display:flex;flex-direction:column;gap:12px;min-width:0}
.fy-mp-head{display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px}
.fy-mp-title{font-size:15px;font-weight:600}
.fy-mp-chips{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
.fy-mp-head .fy-btn{margin-left:auto}
.fy-mp-tabs{display:flex;flex-wrap:wrap;gap:4px;border-bottom:1px solid var(--fy-border-subtle);padding-bottom:6px}
.fy-mp-tab{background:transparent;border:1px solid transparent;border-radius:999px;padding:4px 11px;font:inherit;font-size:12.5px;
  color:var(--dsw-alias-label-secondary,#8b95a5);cursor:pointer;white-space:nowrap;transition:background .18s,color .18s,border-color .18s}
.fy-mp-tab:hover{background:var(--fy-surface-well);color:var(--dsw-alias-label-primary,inherit)}
.fy-mp-tab.on{background:var(--fy-surface-well);border-color:var(--fy-border-strong);color:var(--dsw-alias-label-primary,inherit);font-weight:600}
.fy-mp-body{min-width:0}
.fy-mp-day{border:1px solid var(--fy-border-subtle);border-radius:12px;overflow:hidden;background:var(--fy-surface-glass)}
.fy-mp-day+.fy-mp-day{margin-top:8px}
.fy-mp-day-head{display:flex;align-items:center;gap:8px;width:100%;padding:8px 10px;background:transparent;border:0;font:inherit;color:inherit;text-align:left;cursor:pointer}
.fy-mp-day-head:hover{background:var(--fy-surface-well)}
.fy-mp-day-count{margin-left:auto;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#98a2b3);flex:none}
.fy-mp-day-body{border-top:1px solid var(--fy-border-subtle);padding:4px 10px 8px}
.fy-mp-thread{padding:5px 0 2px}
.fy-mp-thread+.fy-mp-thread{border-top:1px dashed var(--fy-border-subtle)}
.fy-mp-thread-title{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary,#8b95a5);margin:2px 0 4px}
.fy-mp-item{display:flex;align-items:baseline;gap:8px;width:100%;min-width:0;padding:5px 6px;background:transparent;border:0;border-radius:8px;font:inherit;color:inherit;text-align:left;cursor:pointer}
.fy-mp-item:hover{background:var(--fy-surface-well)}
.fy-mp-time{font-size:11.5px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#98a2b3);flex:none}
.fy-mp-who{font-weight:500;flex:none}
.fy-mp-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fy-mp-wrap{white-space:normal;overflow:visible}
.fy-mp-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px;margin-left:auto;flex:none}
.fy-mp-row{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 10px;padding:7px 0;border-bottom:1px dashed var(--fy-border-subtle)}
.fy-mp-row:last-child{border-bottom:0}
.fy-mp-rowbtn{width:100%;background:transparent;border:0;border-bottom:1px dashed var(--fy-border-subtle);padding:7px 2px;font:inherit;color:inherit;text-align:left;cursor:pointer}
.fy-mp-rowbtn:hover{background:var(--fy-surface-well)}
.fy-mp-sub{font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5);min-width:0;overflow-wrap:anywhere}
.fy-mp-kw{display:flex;flex-wrap:wrap;gap:4px}
.fy-mp-empty{padding:18px 4px;font-size:12.5px;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-mp-skel{display:flex;flex-direction:column;gap:8px;padding:6px 0}
.fy-mp-skel i{display:block;height:12px;border-radius:6px;
  background:linear-gradient(90deg,var(--fy-surface-well),var(--fy-surface-glass),var(--fy-surface-well));
  background-size:200% 100%;animation:fy-mp-shimmer 1.2s linear infinite}
.fy-mp-skel i:nth-child(2){width:86%}
.fy-mp-skel i:nth-child(3){width:64%}
@keyframes fy-mp-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
.fy-mp-controls{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px}
.fy-mp-controls .fy-input{width:auto;max-width:100%}
.fy-mp-tree-children{margin-left:16px;padding-left:10px;border-left:1px solid var(--fy-border-subtle)}
.fy-mp-drawer{position:fixed;z-index:40;top:72px;right:16px;bottom:16px;width:min(420px,calc(100vw - 32px));overflow:auto;padding:14px 16px;
  border:1px solid var(--fy-border-strong);border-radius:14px;background:var(--fy-surface-elevated);backdrop-filter:var(--fy-blur);box-shadow:var(--fy-shadow-pop)}
.fy-mp-drawer-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
.fy-mp-trace{display:flex;flex-direction:column;gap:6px}
.fy-mp-trace-row{padding:5px 0;border-bottom:1px dashed var(--fy-border-subtle)}
.fy-mp-trace-row:last-child{border-bottom:0}
.fy-mp-trace-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.fy-mp-trace-ep{margin-left:14px}
.fy-mp-trace-story{margin-left:28px}
.fy-mp-trace-topic,.fy-mp-trace-fact,.fy-mp-trace-alarm{margin-left:42px}
.fy-mp-trace-bullet{font-size:12px;line-height:1.6;margin-top:3px}
.fy-mp-id{background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);border-radius:5px;padding:0 5px;font:inherit;font-size:11px;
  color:var(--dsw-alias-label-secondary,#8b95a5);cursor:pointer;overflow-wrap:anywhere;text-align:left}
button.fy-mp-id:hover{color:var(--dsw-alias-label-primary,inherit);border-color:var(--fy-accent)}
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
`;