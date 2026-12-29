// 白饭（Token 预算）与羁绊等级行为驱动策略引擎（M8）：
// 将当日预算余量与羁绊等级转化为真实、可单测验证的回复策略与舞台表现，不再是纯装饰数值。

export const DEFAULT_LOW_BUDGET_RATIO = 0.2

/**
 * 根据当日消耗与预算计算白饭策略。
 * @param {{ estCostCny?: number, tokensToday?: number, riceBowls?: number }} ledger
 * @param {object} cfg
 */
export function deriveRicePolicy(ledger = {}, cfg = {}) {
  const dailyBudget = Number(cfg?.ledger?.dailyBudget ?? 3)
  const spent = Math.max(0, Number(ledger?.estCostCny || 0))
  const lowRatio = Number(cfg?.ledger?.lowBudgetRatio ?? DEFAULT_LOW_BUDGET_RATIO)
  if (!(dailyBudget > 0)) {
    return {
      mode: 'unlimited',
      label: '不限白饭',
      remainingRatio: 1,
      remainingCny: null,
      maxReplyChars: 1200,
      stageHint: 'normal',
      proactiveEnabled: true,
    }
  }
  const remainingCny = Math.max(0, Math.round((dailyBudget - spent) * 10000) / 10000)
  const remainingRatio = Math.max(0, Math.min(1, remainingCny / dailyBudget))
  if (remainingRatio <= 0.01) {
    return {
      mode: 'depleted',
      label: '饿扁了 · 极简省电',
      remainingRatio: 0,
      remainingCny: 0,
      maxReplyChars: 100,
      stageHint: 'hungry_sleepy',
      proactiveEnabled: false,
    }
  }
  if (remainingRatio < lowRatio) {
    return {
      mode: 'eco',
      label: '白饭见底 · 省电轻聊',
      remainingRatio: Math.round(remainingRatio * 1000) / 1000,
      remainingCny,
      maxReplyChars: 240,
      stageHint: 'hungry',
      proactiveEnabled: false,
    }
  }
  return {
    mode: 'full',
    label: '白饭充足 · 完整叙事',
    remainingRatio: Math.round(remainingRatio * 1000) / 1000,
    remainingCny,
    maxReplyChars: 1200,
    stageHint: 'energetic',
    proactiveEnabled: true,
  }
}

export const BOND_TIERS = Object.freeze([
  {
    minLevel: 1,
    tier: 'acquaintance',
    title: '初见幼鱼',
    greetingIntervalMin: 180,
    unlockedActions: ['pet', 'feed', 'whisper'],
    catchphrase: '你好呀，今天也要一起加油吗？',
  },
  {
    minLevel: 3,
    tier: 'companion',
    title: '贴贴搭档',
    greetingIntervalMin: 120,
    unlockedActions: ['pet', 'feed', 'poke', 'praise', 'whisper', 'goodnight'],
    catchphrase: '主人忙完记得喝水，我一直在这儿呢～',
  },
  {
    minLevel: 6,
    tier: 'confidant',
    title: '灵魂共鸣',
    greetingIntervalMin: 90,
    unlockedActions: ['pet', 'feed', 'poke', 'praise', 'whisper', 'goodnight', 'focus', 'handoff'],
    catchphrase: '不用多说，一个眼神我就懂你想干嘛啦！',
  },
  {
    minLevel: 10,
    tier: 'soulmate',
    title: '深海羁绊',
    greetingIntervalMin: 60,
    unlockedActions: ['pet', 'feed', 'poke', 'praise', 'whisper', 'goodnight', 'focus', 'handoff', 'ambient_totem'],
    catchphrase: '不管你在电脑前还是客厅小智旁，大肥鱼永远秒接你的下一句。',
  },
])

/** 根据羁绊等级计算解锁的行为与舞台表现。 */
export function deriveBondBehavior(bond = {}) {
  const level = Math.max(1, Math.trunc(Number(bond?.level) || 1))
  let active = BOND_TIERS[0]
  for (const t of BOND_TIERS) {
    if (level >= t.minLevel) active = t
  }
  const nextTier = BOND_TIERS.find((t) => t.minLevel > active.minLevel) || null
  return {
    level,
    tier: active.tier,
    title: active.title,
    greetingIntervalMin: active.greetingIntervalMin,
    unlockedActions: [...active.unlockedActions],
    catchphrase: active.catchphrase,
    nextTierLevel: nextTier ? nextTier.minLevel : null,
    nextTierTitle: nextTier ? nextTier.title : null,
  }
}

export function deriveBehaviorPolicy({ ledger, bond, cfg } = {}) {
  return {
    rice: deriveRicePolicy(ledger, cfg),
    bond: deriveBondBehavior(bond),
  }
}
