// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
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
