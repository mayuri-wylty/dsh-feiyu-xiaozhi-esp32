// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
		// ── 设置面板样式（T01 迁入基线，T03 全面升维为 Bento 工作台）──
		const CSS_SETTINGS = `
.fy-panel{min-width:0;max-width:100%;display:flex;flex-direction:column;gap:14px;padding:2px 0 48px;color:var(--dsw-alias-label-primary,inherit);font-size:13px}
.fy-hero{display:flex;align-items:center;gap:12px}
.fy-avatar{width:42px;height:42px;border-radius:13px;display:flex;align-items:center;justify-content:center;font-size:22px;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);box-shadow:0 4px 16px -6px var(--fy-accent-glow)}
.fy-h1{font-size:15px;font-weight:600;line-height:1.3}
.fy-group{display:flex;flex-direction:column;gap:10px}
.fy-group-head{align-self:flex-start;background:transparent;border:0;padding:2px 0;font:inherit;font-size:13px;font-weight:600;color:inherit;cursor:pointer}
.fy-group-body{flex-direction:column;gap:14px}
.fy-group.sub .fy-group-head{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary,#8b95a5);margin-top:6px}
.fy-group.sub .fy-group-body{gap:0}
.fy-conn-qr{width:160px;height:160px;border-radius:8px;background:#fff;object-fit:contain}
.fy-mem{max-height:232px;overflow:auto;margin-top:8px;font-size:12px;line-height:1.7}
.fy-report{max-height:260px;overflow:auto;margin-top:8px;font-size:12px;line-height:1.7;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle);border-radius:8px;padding:10px 12px;white-space:pre-wrap;word-break:break-word}
.fy-mem-item{padding:4px 0;border-bottom:1px dashed var(--fy-border-subtle);color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-mem-item b{color:var(--dsw-alias-label-primary,inherit);font-weight:500;margin-right:6px}
.fy-check{font-size:12px;line-height:1.8;margin-top:8px;max-height:200px;overflow:auto}
.fy-check span.ok{color:var(--fy-ok)}
.fy-check span.no{color:var(--fy-danger)}
.fy-dev b,.fy-esp32-wl{overflow-wrap:anywhere}
.fy-dev{display:flex;align-items:center;gap:8px;padding:6px 0;font-size:12px;border-bottom:1px dashed var(--fy-border-subtle)}
.fy-dev b{font-weight:500}
.fy-bubble{font-size:12px;line-height:1.6;padding:5px 9px;border-radius:8px;margin:4px 0;word-break:break-word;background:var(--fy-surface-well)}
.fy-bubble b{font-weight:600;margin-right:6px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-bubble.user{background:color-mix(in srgb,var(--fy-accent) 12%,transparent)}
.fy-bubble.assistant{background:color-mix(in srgb,var(--fy-ok) 12%,transparent)}
.fy-channel .fy-card-head{align-items:center;min-height:28px}
.fy-channel .fy-card-title{display:flex;align-items:center}
.fy-channel .fy-card-title .fy-dot-ok,.fy-channel .fy-card-title .fy-dot-warn,.fy-channel .fy-card-title .fy-dot-off,.fy-channel .fy-card-title .fy-dot-idle{margin:0 0 0 8px}
.fy-zone{display:flex;flex-direction:column;gap:6px;border-left:3px solid var(--fy-danger);padding-left:12px}
.fy-zone-head{display:flex;align-items:center;gap:10px;align-self:flex-start;background:transparent;border:0;padding:2px 0;font:inherit;font-size:13px;font-weight:600;color:inherit;cursor:pointer}
.fy-zone-summary{font-size:11.5px;font-weight:400;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-zone-body{flex-direction:column;gap:0}
.fy-esp32-checks{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;font-size:12px}
.fy-esp32-chk{display:inline-flex;align-items:center;white-space:nowrap}
.fy-esp32-allow{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.fy-esp32-wl{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-family:ui-monospace,Consolas,"Courier New",monospace;padding:2px 4px 2px 9px;border-radius:999px;
  background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle)}
.fy-esp32-wl-x{background:transparent;border:0;padding:0 5px;font:inherit;font-size:14px;line-height:1;color:var(--dsw-alias-label-tertiary,#98a2b3);cursor:pointer}
.fy-esp32-wl-x:hover{color:var(--fy-danger)}
.fy-esp32-join{margin-left:auto;padding:2px 10px;font-size:11.5px}
.fy-esp32-kind{margin-top:12px;padding-top:8px;border-top:1px dashed var(--fy-border-subtle)}
.fy-general-group{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#8b95a5);margin:12px 0 2px}
.fy-general-group:first-of-type{margin-top:0}
.fy-statusbar{display:flex;align-items:center;gap:8px 14px;flex-wrap:wrap;padding:9px 13px;border-radius:var(--fy-radius-lg);
  border:1px solid var(--fy-border-subtle);background:var(--fy-surface-glass);backdrop-filter:var(--fy-blur);box-shadow:var(--fy-shadow-card)}
.fy-sb-dots{display:flex;align-items:center;flex-wrap:wrap;gap:2px 14px;min-width:0}
.fy-sb-dot{display:inline-flex;align-items:center;background:transparent;border:0;padding:3px 0;font:inherit;font-size:12.5px;color:inherit;cursor:pointer;white-space:nowrap;transition:color .16s}
.fy-sb-dot:hover{color:var(--fy-accent)}
.fy-sb-right{display:flex;align-items:center;gap:8px;margin-left:auto}
.fy-card-act{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:6px 8px}
.fy-conn-sum{font-size:12.5px;flex:1 1 140px;min-width:0}
.fy-field:has(.fy-conn-sum){flex-wrap:wrap}
.fy-field .fy-btn,.fy-field .fy-tag{white-space:nowrap;flex:none}
.fy-conn-cap{font-size:12px}
.fy-esp32-sec{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending{display:flex;flex-direction:column;gap:6px;padding:12px 14px;border-radius:var(--fy-radius-lg);
  border:1px solid var(--fy-border-subtle);background:var(--fy-surface-glass);box-shadow:var(--fy-shadow-card)}
.fy-pending-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px}
.fy-pending-title{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:13px;font-weight:600}
.fy-pending-counts{font-size:11.5px;font-weight:400;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-act{display:flex;align-items:center;gap:8px;margin-left:auto}
.fy-pending-checked{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap}
.fy-pending-empty,.fy-pending-ok{padding:6px 0 2px;font-size:12.5px}
.fy-pending-ok{color:var(--fy-ok)}
.fy-pending-item+.fy-pending-item{padding-top:8px;border-top:1px dashed var(--fy-border-subtle)}
.fy-pending-item-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px}
.fy-pending-sev{flex:none;font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:999px}
.fy-pending-sev.sev-blocker{background:color-mix(in srgb,var(--fy-danger) 16%,transparent);color:var(--fy-danger)}
.fy-pending-sev.sev-warn{background:color-mix(in srgb,var(--fy-warn) 20%,transparent);color:var(--fy-warn)}
.fy-pending-sev.sev-info{background:var(--fy-surface-well);color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-item-title{font-size:12.5px;font-weight:600;min-width:0;overflow-wrap:anywhere}
.fy-pending-stale,.fy-pending-src{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap}
.fy-pending-stale{border:1px dashed var(--fy-border-strong);border-radius:5px;padding:0 5px}
.fy-pending-fix{margin-left:auto}
.fy-pending-manual{margin-left:auto;font-size:11.5px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-detail{margin-top:3px;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-pending-note{margin-top:4px;font-size:11.5px;line-height:1.5;overflow-wrap:anywhere}
.fy-pending-note.ok{color:var(--fy-ok)}
.fy-pending-note.pending{color:var(--fy-warn)}
.fy-pending-note.err{color:var(--fy-danger)}
.fy-pending-note.manual{color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-pending-probe-err{margin-top:2px;font-size:11.5px;color:var(--fy-warn)}
@media (max-width:640px){
  .fy-pending-act{margin-left:0;width:100%}
  .fy-pending-fix,.fy-pending-manual{margin-left:0}
}
.fy-wizard{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:var(--fy-radius-lg);
  border:1px solid var(--fy-border-subtle);background:var(--fy-surface-glass);box-shadow:var(--fy-shadow-card)}
.fy-wizard-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px}
.fy-wizard-title{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:13px;font-weight:600}
.fy-wizard-sub{font-size:11.5px;font-weight:400;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-act{display:flex;align-items:center;gap:8px;margin-left:auto}
.fy-wizard-tip{font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-wizard-steps{display:flex;flex-wrap:wrap;gap:6px}
.fy-wizard-step{font-size:11px;padding:2px 9px;border-radius:999px;white-space:nowrap;border:1px solid var(--fy-border-subtle);color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-step.on{background:var(--fy-accent);border-color:var(--fy-accent);color:#fff;font-weight:600}
.fy-wizard-step.done{color:var(--fy-ok);border-color:color-mix(in srgb,var(--fy-ok) 45%,transparent)}
.fy-wizard-doctor{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:10px;background:var(--fy-surface-well);border:1px solid var(--fy-border-subtle)}
.fy-wizard-doc-head{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px}
.fy-wizard-doc-title{font-size:12px;font-weight:600}
.fy-wizard-doc-counts{font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-doc-checked{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#98a2b3);white-space:nowrap}
.fy-wizard-doc-head .fy-btn{margin-left:auto}
.fy-wizard-doc-empty{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-wizard-doc-ok{font-size:11.5px;color:var(--fy-ok)}
.fy-wizard-doc-item{padding-top:5px}
.fy-wizard-doc-item+.fy-wizard-doc-item{margin-top:2px;border-top:1px dashed var(--fy-border-subtle)}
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
.fy-wizard-body{display:flex;flex-direction:column;gap:8px;min-width:0}
.fy-wizard-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.fy-wizard-plat{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0;background:transparent;border:1px solid var(--fy-border-subtle);
  border-radius:10px;padding:8px 10px;font:inherit;color:inherit;text-align:left;cursor:pointer;transition:border-color .15s,background .15s,transform .18s var(--fy-ease-spring)}
.fy-wizard-plat:hover{background:var(--fy-surface-well);transform:translateY(-1px)}
.fy-wizard-plat.on{border-color:var(--fy-accent);box-shadow:inset 0 0 0 1px var(--fy-accent),0 4px 14px -6px var(--fy-accent-glow)}
.fy-wizard-plat-name{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:12.5px;font-weight:600}
.fy-wizard-plat-state{font-size:10px;font-weight:400;padding:0 6px;border-radius:999px;background:var(--fy-surface-well);color:var(--dsw-alias-label-tertiary,#98a2b3)}
.fy-wizard-plat-state.on{color:var(--fy-ok)}
.fy-wizard-plat-need{font-size:11px;color:var(--dsw-alias-label-secondary,#8b95a5);overflow-wrap:anywhere}
.fy-wizard-plat-badge{font-size:10.5px;color:var(--fy-danger)}
.fy-wizard-fields{display:flex;flex-direction:column;gap:6px;min-width:0}
.fy-wizard-field{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;min-width:0}
.fy-wizard-field-label{min-width:120px;font-size:12px;color:var(--dsw-alias-label-secondary,#8b95a5)}
.fy-wizard-field .fy-input{flex:1 1 240px;width:auto;max-width:100%}
.fy-wizard-field-err{flex-basis:100%;font-size:11px;color:var(--fy-danger);overflow-wrap:anywhere}
.fy-wizard-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;min-width:0}
.fy-wizard-test-note{font-size:12px;line-height:1.5;padding:6px 9px;border-radius:8px;overflow-wrap:anywhere}
.fy-wizard-test-note.ok{background:color-mix(in srgb,var(--fy-ok) 12%,transparent);color:var(--fy-ok)}
.fy-wizard-test-note.fail{background:color-mix(in srgb,var(--fy-danger) 12%,transparent);color:var(--fy-danger)}
.fy-wizard-test-note.skip{background:color-mix(in srgb,var(--fy-warn) 14%,transparent);color:var(--fy-warn)}
.fy-wizard-foot{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;padding-top:8px;border-top:1px dashed var(--fy-border-subtle)}
.fy-wizard-gate{font-size:11.5px;color:var(--dsw-alias-label-secondary,#8b95a5);min-width:0;overflow-wrap:anywhere}
.fy-wizard-nav{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-left:auto}
@media (max-width:640px){
  .fy-wizard-act{margin-left:0;width:100%}
  .fy-wizard-nav{margin-left:0;width:100%}
  .fy-wizard-field-label{min-width:0}
  .fy-wizard-field .fy-input{flex-basis:100%}
}
.fy-exp-confirm{display:flex;flex-direction:column;gap:4px;margin:8px 0;padding:10px 12px;border-radius:10px;
  border:1px solid var(--fy-danger);background:color-mix(in srgb,var(--fy-danger) 8%,transparent)}
.fy-exp-confirm-title{font-size:13px;font-weight:600;color:var(--fy-danger)}
.fy-exp-confirm-risk{font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#6b7480)}
.fy-exp-confirm .fy-row{margin:4px 0 0}
`;