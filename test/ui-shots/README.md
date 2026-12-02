# ui-shots：设置面板静态渲染 + 截图（无需桌面版）

- 原理：真 React + `renderToStaticMarkup`，包装版 hooks 负责跑 effect / 喂假 fetch，直到稳定（见 render-html.mjs 头注释）。时间已钉死，输出可逐字节复现。
- React 来源：优先仓库自己的 `node_modules`（仓库根跑 `npm i -D react@18 react-dom@18`，已写进 devDependencies）；换位置用环境变量 `UI_SHOTS_REACT_DIR`；最后才回退到仓库外的 `_tmp_react`。
- 生成 HTML：`node test/ui-shots/render-html.mjs --out after`（输出 `out/after.html`；`--dir <目录>` 改目录，`--conn loggedOut|probeFailed|douyinWaiting` 换连接中心夹具，`--expand` 展开折叠分组）。
- 逐字节对比：`node test/ui-shots/render-html.mjs --out after --compare test/ui-shots/before/baseline.html`。脚本内比对，两侧都先做 CRLF→LF 归一化（仓库 blob 是 LF，Windows 工作区是 CRLF，而 `client.js` 的 CSS 模板字面量带着 CR 字节），不一致时打印首个差异的行号、偏移与两侧上下文并退出 1。
- 截图（无头 Edge，整页）：`node test/ui-shots/shoot.mjs --html test/ui-shots/out/after.html --out test/ui-shots/out/after-desktop.png --width 1100`，窄屏 `--width 420`，深色 `--theme dark`。
- 横向溢出检查（不在 `npm test`）：`node test/ui-shots/shoot.mjs --html test/ui-shots/out/after.html --measure`，默认依次量 360/420/768/1100 四个视口宽度（`--width 360,420` 自选），打印 iframe 内 `documentElement.scrollWidth`，任一宽度 scrollWidth > 视口宽度则退出码 1。shoot.mjs 把页面放进精确宽度的 iframe 渲染（无头浏览器窗口有约 500px 最小宽度，直接 `--window-size=420` 会按 500 排版再裁切，造成「被截断」的假象）。
- 浏览器预览：`preview_start ui-shots`（`node test/ui-shots/serve.mjs`，端口 4173；`/before/baseline.html`、`/after.html`，可加 `?theme=dark`）。
- 基线在 `before/`（baseline.html、desktop.png、narrow.png）；`out/` 不入库。数据全是编造的（IP 用 192.0.2.x）。
- 不在 `npm test` 内；不要改 client.js 之外的东西来迁就它。
