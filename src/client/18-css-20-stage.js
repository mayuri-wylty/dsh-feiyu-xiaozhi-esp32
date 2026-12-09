// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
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
