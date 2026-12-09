// @raw —— 原样拼接（缩进即产物缩进），构建脚本剥掉本行、不再缩进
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
