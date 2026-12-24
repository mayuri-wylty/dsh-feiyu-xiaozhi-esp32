export const MEM_PLATFORMS = {
  bilibili: { label: 'B站', light: '#e14d7c', dark: '#fb7299' },
  douyin: { label: '抖音', light: '#0ea5a4', dark: '#2dd4bf' },
  qq: { label: 'QQ', light: '#2563eb', dark: '#60a5fa' },
  wechat: { label: '微信', light: '#059669', dark: '#34d399' },
  esp32: { label: '小智语音', light: '#0284c7', dark: '#38bdf8' },
  desktop: { label: '桌面栖境', light: '#4d6bfe', dark: '#818cf8' },
  misc: { label: '其他', light: '#64748b', dark: '#94a3b8' },
}

export const MEM_DEMO_NOTICE = '演示星海：仅预览，不写入真实记忆'

export function memDemoGalaxy() {
  const now = Date.now()
  const H = 3600000
  const topics = [
    { id: 'tp-whale', kind: 'topic', label: '深海蓝鲸', epCount: 9, kw: ['蓝鲸', 'DeepSeek'], strength: 1 },
    { id: 'tp-rice', kind: 'topic', label: '白饭与饭钱', epCount: 7, kw: ['白饭', 'token'], strength: 1 },
    { id: 'tp-code', kind: 'topic', label: '深夜写代码', epCount: 8, kw: ['重构', 'ESP32'], strength: 1 },
    { id: 'tp-sea', kind: 'topic', label: '周末看海', epCount: 5, kw: ['水族馆', '咖啡'], strength: 1 },
  ]
  const plats = ['qq', 'bilibili', 'esp32', 'wechat', 'douyin', 'desktop']
  const nodes = [...topics]
  const edges = []
  for (let i = 0; i < 24; i++) {
    const tp = topics[i % topics.length]
    const id = 'ep-demo-' + (i + 1)
    nodes.push({
      id,
      kind: 'episode',
      label: tp.label + ' · 片段 #' + (i + 1),
      summary: '在 ' + MEM_PLATFORMS[plats[i % plats.length]].label + ' 聊到了关于「' + tp.label + '」的细节。',
      at: now - (i + 1) * 4 * H,
      day: new Date(now - (i + 1) * 4 * H).toLocaleDateString('sv-SE'),
      platform: plats[i % plats.length],
      salience: 0.4 + ((i * 17) % 6) * 0.1,
      strength: i % 5 === 0 ? 0.48 : 0.88,
      due: i % 5 === 0,
      decayed: i % 5 === 0,
      topics: [tp.id],
    })
    edges.push({ from: id, to: tp.id, kind: 'topic' })
  }
  nodes.push(
    { id: 'f-demo-1', kind: 'fact', label: '主人深夜爱喝手冲咖啡', conf: 0.92, epIds: ['ep-demo-3'], strength: 1 },
    { id: 'f-demo-2', kind: 'fact', label: '大肥鱼饭点能炫三大碗白饭', conf: 0.98, epIds: ['ep-demo-2'], strength: 1 },
    { id: 'd-demo-1', kind: 'dream', label: '梦见在钴蓝星渊追发光米粒', text: '昨夜漂在很安静的钴蓝色深海里，尾巴卷着几颗发光的白饭星辰。', at: now - 10 * H, conf: 0.84, prov: ['ep-demo-1'], strength: 1 },
  )
  edges.push(
    { from: 'f-demo-1', to: 'ep-demo-3', kind: 'evidence' },
    { from: 'f-demo-2', to: 'ep-demo-2', kind: 'evidence' },
    { from: 'd-demo-1', to: 'ep-demo-1', kind: 'dream-prov' },
  )
  return {
    nodes,
    edges,
    stats: { totalNodes: nodes.length, totalEdges: edges.length, episodes: 128, today: 6, due: 4, alarms: 2, mode: 'demo' },
  }
}
