/**
 * V3 双生反例测试套件 ③：好奇心夜间觅食双向品味权重 + 昨夜梦境漂流瓶（零 /L[1-8]/）+ 双层记忆页重构 + Outbox 改稿 Diff 自学习与社交面具生效
 * 覆盖 T08, T09, T10 核心验收判据与并发幂等反例。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-v3-brain-outbox-'))
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, 'data')
process.env.DSH_HOME = path.join(TMP, 'dsh')
process.env.USERPROFILE = TMP
process.env.HOME = TMP
process.env.FEIYU_BRAIN_MIRROR = '0'

fs.mkdirSync(process.env.FEIYU_DATA_DIR, { recursive: true })
fs.mkdirSync(process.env.DSH_HOME, { recursive: true })
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  owner: { qq: '10001' },
  brain: { ownerIds: ['10001'], enabled: true },
  platforms: { bilibili: false, qq: false, wechat: false, douyin: false, esp32: false },
}))

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

test('T08 好奇心夜间觅食与品味画像飞轮：觅食卡片生成后点击 like / dislike 驱动 taste-profile.json 权重严格单调增减', async () => {
  const {
    runCuriosityForage,
    recordForageFeedback,
    loadTasteProfile,
  } = await import('../lib/brain-forager.js')

  const boxPath = path.join(TMP, 'data', 'brain', 'forage-box.jsonl')
  const profilePath = path.join(TMP, 'data', 'brain', 'taste-profile.json')

  const forageRes = await runCuriosityForage({
    recentBiliDouyinLog: [
      { title: '深入理解【Rust异步运行时】与零拷贝通信', platform: 'bilibili', tags: ['Rust异步', '系统架构'] },
      { title: '周末无聊刷到的【娱乐八卦杂谈】', platform: 'douyin', tags: ['娱乐八卦'] },
    ],
    limit: 2,
    boxPath,
    profilePath,
  })

  assert.equal(forageRes.ok, true)
  assert.equal(forageRes.created.length, 2)
  assert.equal(forageRes.unreadCount, 2)

  const itemRust = forageRes.created.find((x) => x.tags.includes('Rust异步'))
  const itemGossip = forageRes.created.find((x) => x.tags.includes('娱乐八卦'))
  assert.ok(itemRust && itemGossip)

  const beforeProfile = loadTasteProfile(profilePath)
  const wRust0 = beforeProfile.weights['Rust异步'] ?? 1.0
  const wGossip0 = beforeProfile.weights['娱乐八卦'] ?? 1.0

  const fbLike = recordForageFeedback({ itemId: itemRust.id, action: 'like', boxPath, profilePath })
  assert.equal(fbLike.ok, true)
  const afterLike = loadTasteProfile(profilePath)
  assert.ok(afterLike.weights['Rust异步'] > wRust0, `like 后权重必须单调上升：${wRust0} -> ${afterLike.weights['Rust异步']}`)

  const fbDislike = recordForageFeedback({ itemId: itemGossip.id, action: 'dislike', boxPath, profilePath })
  assert.equal(fbDislike.ok, true)
  const afterDislike = loadTasteProfile(profilePath)
  assert.ok(afterDislike.weights['娱乐八卦'] < wGossip0, `dislike 后权重必须单调下降：${wGossip0} -> ${afterDislike.weights['娱乐八卦']}`)
  assert.equal(fbDislike.unreadCount, 0)
})

test('T09 昨夜梦境漂流瓶：对抗输入下 SVG 明信片与全文输出 100% 零匹配 /L[1-8]/，且支持一键收藏进手账', async () => {
  const {
    synthesizeDreamBottle,
    saveDreamBottleToJournal,
    getLatestDreamBottle,
  } = await import('../lib/dream-bottle.js')

  const bottlePath = path.join(TMP, 'data', 'brain', 'dream-bottles.jsonl')
  const journalPath = path.join(TMP, 'data', 'brain', 'dream-journal.jsonl')

  const syn = await synthesizeDreamBottle({
    motifs: ['深夜代码重构 L1', '热腾腾的白饭', '深海星云 L7'],
    bottlePath,
    journalPath,
  })
  assert.equal(syn.ok, true)
  assert.ok(syn.bottle.svg.startsWith('<svg'))
  assert.equal(/L[1-8]/.test(syn.bottle.svg), false, 'SVG 明信片字符串绝不能出现 L1-L8（所有 path L 指令必须带空格）')
  assert.equal(/L[1-8]/.test(JSON.stringify(syn.bottle)), false, '整个漂流瓶 JSON 序列化结果必须零匹配 /L[1-8]/')

  const latest = await getLatestDreamBottle({ bottlePath })
  assert.equal(latest.bottle.id, syn.bottle.id)

  const saved = saveDreamBottleToJournal({ bottleId: syn.bottle.id, bottlePath, journalPath })
  assert.equal(saved.ok, true)
  assert.equal(saved.bottle.savedToJournal, true)
  assert.ok(saved.journalEntry.svgCard.includes('<svg'))

  // 回归：2 个意象不得出现字面 "undefined"
  const twoMotifs = await synthesizeDreamBottle({ motifs: ['极光', '深海'], bottlePath, journalPath })
  assert.equal(twoMotifs.bottle.prose.includes('undefined'), false)
  assert.equal(twoMotifs.bottle.motifs.length, 3)

  // 回归：save_journal 拒绝非对象脏数据
  assert.equal(saveDreamBottleToJournal({ bottle: 'abc', bottlePath, journalPath }).ok, false)

  // 回归：微信联系人私密记录绝不能进入梦境意象
  const fakeEpDir = path.join(TMP, 'dream-ep-wx')
  fs.mkdirSync(fakeEpDir, { recursive: true })
  fs.writeFileSync(path.join(fakeEpDir, '2026-12.jsonl'), [
    JSON.stringify({ id: 'wx1', where: { platform: 'wechat', chatId: 'wx_secret' }, aud: ['owner', 'contact:wechat:wx_secret'], summary: '微信机密并购方案 WX_LEAK_999' }),
    JSON.stringify({ id: 'qq1', where: { platform: 'qq', chatId: 'qq:10001', isOwner: true }, aud: ['owner'], summary: '和主人聊了「手冲蓝山咖啡」' }),
  ].join('\n') + '\n', 'utf8')
  const wxCheck = await synthesizeDreamBottle({ customEpDir: fakeEpDir, save: false, bottlePath, journalPath })
  assert.equal(JSON.stringify(wxCheck.bottle).includes('WX_LEAK_999'), false, '微信联系人隐私严禁进入梦境明信片')
})

test('T09 双层记忆页重构、1–6 快捷键兼容与共同梗跨日动态聚类', async () => {
  const wrapped = new WeakMap()
  const slots = new Map()
  const counters = new Map()
  let cur = null
  function wrap(type) {
    let w = wrapped.get(type)
    if (!w) {
      const nm = type.displayName || type.name || 'anon'
      w = function Wrapped(props) {
        const n = counters.get(nm) || 0
        counters.set(nm, n + 1)
        const prev = cur
        cur = { id: nm + '#' + n, idx: 0 }
        try { return type(props) } finally { cur = prev }
      }
      wrapped.set(type, w)
    }
    return w
  }
  const slotKey = () => cur.id + ':' + (cur.idx++)
  const keyListeners = []
  globalThis.window = {
    __ModuleLoader__: { load(spec) { globalThis.__v3Spec3 = spec } },
    addEventListener(ev, fn) { if (ev === 'keydown') keyListeners.push(fn) },
    removeEventListener(ev, fn) {
      const i = keyListeners.indexOf(fn)
      if (i >= 0) keyListeners.splice(i, 1)
    },
  }
  globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: () => ({ dataset: {}, remove() {} }) }
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ ok: true, data: { nodes: [], edges: [] }, items: [], masks: [], bindings: {} }),
  })

  require(path.join(ROOT, 'client.js'))
  const reactStub = {
    Fragment: Symbol.for('react.fragment'),
    createElement(type, props, ...children) {
      const flat = children.flat(Infinity)
      const merged = Object.assign({}, props || {})
      if (flat.length) merged.children = flat.length === 1 ? flat[0] : flat
      if (typeof type === 'function') return wrap(type)(merged)
      return { type, props: merged, children: flat }
    },
    useState(init) {
      const key = slotKey()
      if (!slots.has(key)) slots.set(key, { v: typeof init === 'function' ? init() : init })
      const s = slots.get(key)
      return [s.v, (v) => { s.v = typeof v === 'function' ? v(s.v) : v }]
    },
    useEffect(fn, deps) {
      const key = slotKey()
      const prev = slots.get(key)
      const changed = !prev || !deps || !prev.deps || deps.some((d, i) => d !== prev.deps[i])
      if (!changed) return
      if (prev && typeof prev.cleanup === 'function') prev.cleanup()
      slots.set(key, { deps, cleanup: fn() })
    },
    useCallback(fn) { return fn },
    useMemo(fn) { return fn() },
    useRef(v) { const key = slotKey(); if (!slots.has(key)) slots.set(key, { current: v }); return slots.get(key) },
  }
  const T = globalThis.__v3Spec3.factory((n) => {
    if (n === 'react') return reactStub
    throw new Error('unexpected require: ' + n)
  }).__test

  const renderMem = () => {
    counters.clear(); cur = null
    return wrap(T.MemoryPage)({})
  }
  const collect = (node, pred, acc = []) => {
    if (!node || typeof node !== 'object') return acc
    if (node.props && pred(node)) acc.push(node)
    for (const k of node.children || []) collect(k, pred, acc)
    return acc
  }
  const textOf = (n) => (n == null ? '' : (typeof n === 'string' || typeof n === 'number' ? String(n) : (n.children || []).map(textOf).join(' ')))

  let tree = renderMem()
  assert.equal(tree.props['data-tier'], 'companion')
  assert.equal(T.COMPANION_VIEWS.length, 4)
  assert.equal(T.AUDIT_VIEWS.length, 3)

  const auditBtn = collect(tree, (n) => n.type === 'button' && textOf(n).includes('脑科学审计'))[0]
  assert.ok(auditBtn, '顶栏右侧必须提供独立的「🛡️ 脑科学审计」模式切换键')
  auditBtn.props.onClick()
  tree = renderMem()
  assert.equal(tree.props['data-tier'], 'audit')
  assert.equal(tree.props['data-view'], 'privacy')

  const fireKey = (k) => { for (const fn of [...keyListeners]) fn({ key: k, target: { tagName: 'DIV' } }) }
  fireKey('6')
  tree = renderMem()
  assert.equal(tree.props['data-view'], 'persona')
  assert.equal(tree.props['data-tier'], 'audit')

  fireKey('2')
  tree = renderMem()
  assert.equal(tree.props['data-view'], 'timeline')
  assert.equal(tree.props['data-tier'], 'companion')

  const memes = T.extractJournalMemes([
    { id: '1', summary: '今晚一起吃「热腾腾的白饭」然后调算力温泉粒子' },
    { id: '2', summary: '半夜编译时算力温泉又沸腾起来啦' },
  ])
  const words = memes.map((m) => m.word)
  assert.ok(words.includes('热腾腾的白饭'), '必须完整保留书名号/引号共同梗提取契约')
  assert.ok(words.includes('算力温泉'), '跨条目重复出现的 4 字专属短语必须完整聚类为「算力温泉」，实际：' + JSON.stringify(words))
})

test('T10 Outbox 改稿 Diff 自学习与社交关系面具闭环：删减字数/去颜文字/改尊称自动落盘规则，下一轮 assemble 精准生效且跨联系人硬隔离 + 并发 approve 幂等', async () => {
  const { createOutbox } = await import('../lib/outbox.js')
  const { listLearnedRules } = await import('../lib/outbox-learner.js')
  const { setMaskBinding } = await import('../lib/social-masks.js')
  const assemble = await import('../tools/brain/assemble.mjs')

  const queueFile = path.join(TMP, 'data', 'outbox', 'queue.jsonl')
  const rulesFile = path.join(TMP, 'data', 'outbox', 'learned-rules.jsonl')
  let deliveredCount = 0

  const outbox = createOutbox({
    filePath: queueFile,
    learnedRulesPath: rulesFile,
    deliver: async () => { deliveredCount++; return { ok: true, delivered: true } },
  })

  const draft = outbox.enqueue({
    platform: 'wechat',
    targetId: 'wx_prof_wang',
    targetLabel: '王老师',
    draftText: '好的呀～(^ω^)本鲸马上帮你把那份超级详细的实验方案和进度排期整理好发给你看哈，不用着急捏！！',
  })

  const editedText = '收到，王老师，实验方案这就整理发您。'
  const [r1, r2] = await Promise.all([
    outbox.approve(draft.id, { editedText }),
    outbox.approve(draft.id, { editedText }),
  ])
  assert.equal(r1.ok, true)
  assert.equal(r2.ok, true)
  assert.equal(deliveredCount, 1, '并发重复 approve 必须严格幂等，仅真实投递 1 次')

  const rules = listLearnedRules({ platform: 'wechat', targetId: 'wx_prof_wang', rulesPath: rulesFile })
  assert.ok(rules.length >= 2, `应自动提炼字数精简、去撒娇颜文字与尊称规则，实际提炼 ${rules.length} 条`)
  assert.ok(rules.some((r) => r.ruleText.includes('王老师')), '应自动锁定「王老师」尊称偏好')
  assert.ok(rules.some((r) => r.ruleText.includes('本鲸') || r.ruleText.includes('精炼')), '应提炼去撒娇自称或字数精炼规则')

  await outbox.approve(draft.id, { editedText })
  const rulesAfterRetry = listLearnedRules({ platform: 'wechat', targetId: 'wx_prof_wang', rulesPath: rulesFile })
  assert.equal(rulesAfterRetry.length, rules.length, '重复 approve 不得重复写入相同 sourceOutboxId 的学习规则')

  setMaskBinding({ platform: 'wechat', targetId: 'wx_prof_wang', maskId: 'polite_work' })

  const promptWang = assemble.assemble({
    platform: 'wechat',
    chatId: 'wx_prof_wang',
    userId: 'wx_prof_wang',
    userText: '方案发我了吗？',
  }).messages[0].content

  assert.ok(promptWang.includes('【社交面具：克制礼貌】'), '发往王老师的 Prompt 必须自动挂载克制礼貌社交面具')
  assert.ok(promptWang.includes('王老师'), '发往王老师的 Prompt 必须自动注入刚从改稿中学到的尊称社交红线')

  const promptOther = assemble.assemble({
    platform: 'wechat',
    chatId: 'wx_stranger',
    userId: 'wx_stranger',
    userText: '你好',
  }).messages[0].content
  assert.equal(promptOther.includes('王老师'), false, '针对特定联系人的社交红线严禁跨联系人串味泄漏')

  // 回归反例：英文单词 status/aware/away 不得误触发颜文字红线；「下周总结」不得误锁「周总」；空 targetId 不得生成 * 通配规则
  const { extractRulesFromDiff, learnFromApproval } = await import('../lib/outbox-learner.js')
  const fpRules = extractRulesFromDiff('Please check the status and stay aware before away.', 'Please verify status quickly.')
  assert.equal(fpRules.some((r) => r.kind === 'tone_restraint'), false, '普通英文词 status/aware/away 不得误判为颜文字撒娇')
  const titleFp = extractRulesFromDiff('好的我整理一下汇报发给你看哈', '收到，下周总结按时发您审阅。')
  assert.equal(titleFp.some((r) => r.ruleText.includes('周总')), false, '「下周总结」不得误锁为尊称「周总」')
  const emptyTarget = learnFromApproval({ id: 'obx_empty_tid', platform: 'wechat', targetId: '', draftText: '好的呀～本鲸马上办', editedText: '收到' }, { rulesPath: rulesFile })
  assert.equal(emptyTarget.learned.length, 0, '空 targetId 绝不能生成污染全平台的 * 通配规则')
})
