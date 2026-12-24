// V2 前端组件 SSR 渲染与契约测试（M15）：验证 client.js 产物包含全部 V2 组件且可无报错静态渲染。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

let loaded = null
globalThis.window = {
  __ModuleLoader__: {
    load(spec) { loaded = spec },
  },
}
if (!globalThis.document) {
  globalThis.document = {
    head: { appendChild() {} },
    getElementById: () => null,
    createElement: () => ({ dataset: {}, remove() {} }),
  }
}

require(path.join(HERE, '..', 'client.js'))
assert.ok(loaded, 'client.js 必须调用 window.__ModuleLoader__.load')
const bundle = loaded.factory((name) => {
  if (name === 'react') return React
  throw new Error('未预期的 require：' + name)
})
const T = bundle.__test

assert.ok(T, 'client.js 必须导出 __test')
for (const name of [
  'PresetsBar', 'ConfigDiffModal', 'OutboxDrawer',
  'JournalBook', 'PrivacyAudit', 'PersonaDiffView',
  'RecallTraceDrawer', 'AmbientWidget', 'ScreenShareConsent',
]) {
  assert.equal(typeof T[name], 'function', `缺少 V2 导出组件: ${name}`)
}

// 1. ConfigDiffModal 红绿 Diff 与高风险告警渲染
const diffHtml = renderToStaticMarkup(React.createElement(T.ConfigDiffModal, {
  open: true,
  title: '应用情景预设：专注防打扰',
  description: '关闭主动外发并保持审稿模式',
  highRiskCount: 1,
  diff: [{ path: 'guard.mode', before: 'dryRun', after: 'staging', risk: 'high' }],
}))
assert.ok(diffHtml.includes('专注防打扰'))
assert.ok(diffHtml.includes('guard.mode'))
assert.ok(diffHtml.includes('高风险'))

// 2. JournalBook 共同梗萃取、对象型 scope 兼容与手账卡片渲染
const journalHtml = renderToStaticMarkup(React.createElement(T.JournalBook, {
  items: [
    { id: 'ep1', summary: '今晚一起吃「热腾腾的白饭」然后肝代码', scope: { key: 'owner', kind: 'owner', label: '主人私域' }, at: Date.now() },
    { id: 'ep2', summary: '大肥鱼提醒我别熬夜，早点睡', scope: 'owner', at: Date.now() - 3600_000 },
  ],
}))
assert.ok(journalHtml.includes('热腾腾的白饭'))
assert.ok(journalHtml.includes('主人私域'))
assert.ok(journalHtml.includes('干饭日常') || journalHtml.includes('一起肝活'))

// 3. PrivacyAudit 渲染
const auditHtml = renderToStaticMarkup(React.createElement(T.PrivacyAudit, { demo: true }))
assert.ok(auditHtml.includes('B 站公开评论'))
assert.ok(auditHtml.includes('运行真实隔离审计'))

// 4. PersonaDiffView 渲染
const pdiffHtml = renderToStaticMarkup(React.createElement(T.PersonaDiffView, { demo: true }))
assert.ok(pdiffHtml.includes('人格演化快照'))
assert.ok(pdiffHtml.includes('当前人格'))

// 5. AmbientWidget 胶囊渲染
const islandHtml = renderToStaticMarkup(React.createElement(T.AmbientWidget, {}))
assert.ok(islandHtml.includes('fy-ambient-island'))

// 6. ScreenShareConsent 隐私授权门禁渲染
const consentHtml = renderToStaticMarkup(React.createElement(T.ScreenShareConsent, {}))
assert.ok(consentHtml.includes('按需屏幕共赏'))
assert.ok(consentHtml.includes('不落盘保存'))

// 7. V2 样式已合入 ALL_CSS
assert.ok(String(T.ALL_CSS || '').includes('.fy-presets-bar'))
assert.ok(String(T.ALL_CSS || '').includes('.fy-ambient-island'))
assert.ok(String(T.ALL_CSS || '').includes('.fy-git-diff-box'))

console.log('✓ client-v2-test.mjs 全部断言通过')
