/**
 * Wave 0 (T01) 动效物理工具、双主题 Token 与原子卡片契约测试。
 *
 * 跑法：node test/client-motion.mjs
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js')

const state = []
const effects = []
let hookIndex = 0
function createElement(type, props, ...children) {
  const flat = children.flat(Infinity)
  const merged = Object.assign({}, props || {})
  if (flat.length) merged.children = flat.length === 1 ? flat[0] : flat
  if (typeof type === 'function') return type(merged)
  return { type, props: merged, children: flat }
}
const reactStub = {
  createElement,
  Fragment: undefined,
  useState(init) {
    const i = hookIndex++
    if (!(i in state)) state[i] = typeof init === 'function' ? init() : init
    return [state[i], (v) => { state[i] = typeof v === 'function' ? v(state[i]) : v }]
  },
  useEffect(fn, deps) {
    const i = hookIndex++
    effects[i] = { deps, cleanup: fn() }
  },
  useCallback: (fn) => fn,
  useRef: (v) => ({ current: v }),
}

let loaded = null
const styleTags = []
globalThis.window = {
  __ModuleLoader__: { load(spec) { loaded = spec } },
}
globalThis.document = {
  head: { appendChild(el) { styleTags.push(el) } },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
}

require(clientPath)
assert.ok(loaded, 'client.js 应通过 __ModuleLoader__.load 注册')
const mod = loaded.factory((name) => {
  if (name === 'react') return reactStub
  throw new Error('未预期的 require：' + name)
})
const T = mod.__test || {}

// 1. 数值插值与钳位
assert.equal(typeof T.clampNum, 'function', '应导出 __test.clampNum')
assert.equal(typeof T.lerpNum, 'function', '应导出 __test.lerpNum')
assert.equal(T.clampNum(150, 0, 100), 100)
assert.equal(T.clampNum(-12, 0, 100), 0)
assert.equal(T.clampNum(NaN, 5, 10), 5)
assert.equal(T.lerpNum(10, 20, 0.25), 12.5)
assert.equal(T.lerpNum(10, 20, 2), 20)

// 2. prefersReducedMotion 安全守卫（无 matchMedia / 匹配 reduce / 不匹配）
assert.equal(typeof T.prefersReducedMotion, 'function', '应导出 __test.prefersReducedMotion')
assert.equal(T.prefersReducedMotion(), false, '缺 window.matchMedia 时安全返回 false')
globalThis.window.matchMedia = (q) => ({ matches: String(q).includes('reduce') })
assert.equal(T.prefersReducedMotion(), true, '命中 reduce 时返回 true')
globalThis.window.matchMedia = () => ({ matches: false })
assert.equal(T.prefersReducedMotion(), false)
delete globalThis.window.matchMedia

// 3. spotlightProps 指针坐标写入与容错
assert.equal(typeof T.spotlightProps, 'function', '应导出 __test.spotlightProps')
const sp = T.spotlightProps()
assert.equal(typeof sp.onPointerMove, 'function')
assert.equal(typeof sp.onPointerLeave, 'function')
const cssVars = {}
sp.onPointerMove({
  clientX: 145,
  clientY: 88,
  currentTarget: {
    getBoundingClientRect: () => ({ left: 100, top: 40, width: 300, height: 180 }),
    style: { setProperty(k, v) { cssVars[k] = v } },
  },
})
assert.equal(cssVars['--mx'], '45px')
assert.equal(cssVars['--my'], '48px')
assert.equal(cssVars['--spot-o'], '1')
sp.onPointerLeave({
  currentTarget: { style: { setProperty(k, v) { cssVars[k] = v } } },
})
assert.equal(cssVars['--spot-o'], '0')
// 缺 getBoundingClientRect / null 事件不抛错
sp.onPointerMove(null)
sp.onPointerMove({ currentTarget: {} })
sp.onPointerLeave(null)

// 4. moodPalette 情绪色板映射
assert.equal(typeof T.moodPalette, 'function', '应导出 __test.moodPalette')
const low = T.moodPalette(15, 85)
const mid = T.moodPalette(62, 20)
const high = T.moodPalette(94, 5)
for (const p of [low, mid, high]) {
  assert.equal(typeof p.hue, 'number')
  assert.ok(p.accent && p.glow && p.label, 'moodPalette 字段齐全')
  assert.ok(p.pulseSec >= 1.8 && p.pulseSec <= 7.5, '呼吸周期在合理区间：' + p.pulseSec)
}
assert.ok(low.pulseSec < high.pulseSec, '高饥饿度呼吸频率应更快（周期更短）')

// 5. Card 与 ChannelCard 契约（保持精确类名 + 新增 data-wb-group / data-bento / 指针高光）
assert.equal(typeof T.Card, 'function', '应导出 __test.Card')
const cardTree = T.Card({ title: '测试卡', id: 'fy-test', wbGroup: 'core', bento: 'half' })
assert.equal(cardTree.type, 'section')
assert.equal(cardTree.props.className, 'fy-card', 'Card 根类名必须严格保持 fy-card')
assert.equal(cardTree.props.id, 'fy-test')
assert.equal(cardTree.props['data-wb-group'], 'core')
assert.equal(cardTree.props['data-bento'], 'half')
assert.equal(typeof cardTree.props.onPointerMove, 'function')

const chTree = T.ChannelCard({ id: 'fy-ch-bili', title: 'B站', state: 'ok', bento: 'half' })
assert.equal(chTree.props.className, 'fy-card fy-channel', 'ChannelCard 根类名必须严格保持 fy-card fy-channel')
assert.equal(chTree.props['data-wb-group'], 'channels')
assert.equal(chTree.props['data-bento'], 'half')

// 6. 单一 <style id="dsh-feiyu/client"> 注入且包含核心光学 Token 与 reduced-motion
const slots = []
mod.apply({
  slots: {
    inject: (_s, fn) => fn(),
    register: (spec, Comp) => { slots.push({ spec, Comp }); return () => {} },
  },
})
hookIndex = 0
slots.find((s) => s.spec.id === 'dsh-feiyu').Comp({})
assert.equal(styleTags.length, 1, '全页只允许注入单个 style 标签')
const cssText = String(styleTags[0].textContent || '')
assert.ok(cssText.includes('--fy-ease-spring'), 'CSS 应包含弹簧缓动 Token')
assert.ok(cssText.includes('--fy-ease-exit') && cssText.includes('--fy-dur-press') && cssText.includes('--fy-dur-base'), 'CSS 应包含统一动效节奏与退出曲线 Token')
assert.ok(cssText.includes('fy-drawer-right') && cssText.includes('fy-sheet-up') && cssText.includes('fy-modal-enter') && cssText.includes('fy-popover-up'), 'CSS 应包含方向化抽屉/底栏/弹窗/浮层关键帧')
assert.ok(/data-dragging=["']?true["']?/.test(cssText), 'CSS 应包含拖拽态零延迟跟手契约')
assert.ok(cssText.includes('prefers-reduced-motion: reduce') || cssText.includes('prefers-reduced-motion:reduce'), 'CSS 应包含减弱动态效果降级')
assert.ok(cssText.includes('animation-duration:0.01ms') || cssText.includes('animation-duration: 0.01ms') || cssText.includes('animation-duration:.01ms'), 'CSS 应在减弱动态效果下全局收束动画与过渡时长')
assert.ok(/select\.fy-input\{[^}]*min-width:0[^}]*max-width:100%/.test(cssText), '保留 select.fy-input 防溢出契约')

console.log('client-motion ✓  动效物理工具 / 双主题 Token / 统一苹果动效语法 / 原子卡片契约全部通过')
