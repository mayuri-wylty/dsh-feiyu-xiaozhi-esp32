// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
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
