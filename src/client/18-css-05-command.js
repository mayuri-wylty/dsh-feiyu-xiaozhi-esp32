// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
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
