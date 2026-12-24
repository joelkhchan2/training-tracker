import { describe, expect, it } from 'vitest'
import { ACHIEVEMENTS } from './achievements'
import { applyGameAction, GameActionError } from './actions'
import { bodyweightKey, cardioClass, holdKey, liftKey } from './classify'
import { computeGame } from './engine'
import { RULESET_V1 } from './rules'
import { levelFromXp, totalXpForLevel, xpToNext } from './levels'
import { EPIC_PITY, makeBonusTimeline, openChest, rarityFromRoll, sumBonuses, xpMultiplier } from './loot'
import { hashString, seededRng } from './rng'
import { gearStock, shopRerollGpCost } from './shop'
import { emptyGameState, type GameInput, type GameState, type Rarity } from './types'

function input(partial: Partial<GameInput> = {}): GameInput {
  return {
    userId: 'u1', sessions: [], sets: [], climbs: [], cardio: [], seededPrs: [], checkins: [], questCompletions: [],
    state: emptyGameState(), today: '2026-12-24', now: '2026-12-24T12:00:00.000Z', ...partial,
  }
}

const sess = (id: string, date: string, discipline = 'strength', extra: Partial<GameInput['sessions'][number]> = {}) =>
  ({ id, discipline, date, at: `${date}T10:00:00.000Z`, sessionType: null, bodyWeight: 155, durationMinutes: null, ...extra })
const set = (sessionId: string, exerciseName: string, weight: number | null, reps: number | null, durationSeconds: number | null = null) =>
  ({ sessionId, exerciseName, weight, reps, durationSeconds, isWarmup: false })

describe('levels', () => {
  it('is linear to 20, x1.1 to 30, then flat', () => {
    expect(xpToNext(1)).toBe(100)
    expect(xpToNext(19)).toBe(1900)
    expect(xpToNext(20)).toBe(Math.round(1900 * 1.1))
    expect(xpToNext(29)).toBe(Math.round(1900 * Math.pow(1.1, 10)))
    expect(xpToNext(30)).toBe(xpToNext(29))
    expect(xpToNext(200)).toBe(xpToNext(29))
  })
  it('levelFromXp inverts totalXpForLevel', () => {
    for (const L of [1, 2, 5, 19, 20, 25, 31, 60]) {
      expect(levelFromXp(totalXpForLevel(L)).level).toBe(L)
      expect(levelFromXp(totalXpForLevel(L) - 1).level).toBe(Math.max(1, L - 1))
    }
  })
})

describe('rng', () => {
  it('is deterministic per key', () => {
    expect(hashString('a')).toBe(hashString('a'))
    expect(seededRng('k')()).toBe(seededRng('k')())
    expect(seededRng('k')()).not.toBe(seededRng('j')())
  })
})

describe('classify', () => {
  it('recognises main lifts and excludes variants', () => {
    expect(liftKey('Squat')).toBe('squat')
    expect(liftKey('Bulgarian Split Squat')).toBeNull()
    expect(liftKey('Bench Press')).toBe('bench')
    expect(liftKey('Incline Bench Press')).toBeNull()
    expect(liftKey('Barbell Deadlift')).toBe('deadlift')
    expect(liftKey('Romanian Deadlift')).toBeNull()
    expect(liftKey('Overhead Press')).toBe('ohp')
    expect(bodyweightKey('Pull-ups')).toBe('pullups')
    expect(bodyweightKey('Scapular Pull-ups')).toBeNull()
    expect(bodyweightKey('Chin-ups')).toBe('chinups')
    expect(bodyweightKey('Push-ups')).toBe('pushups')
    expect(bodyweightKey('Parallel Bar Dips')).toBe('dips')
    expect(holdKey('Front Lever')).toBe('frontlever')
    expect(cardioClass('Swimming')).toBe('swim')
    expect(cardioClass('Rowing machine')).toBe('row')
    expect(cardioClass('Beep test')).toBe('run')
  })
})

describe('achievement catalog', () => {
  it('has unique keys, names and a large catalog', () => {
    expect(new Set(ACHIEVEMENTS.map(a => a.key)).size).toBe(ACHIEVEMENTS.length)
    expect(ACHIEVEMENTS.every(a => a.name.length > 0 && a.desc.length > 0)).toBe(true)
    expect(ACHIEVEMENTS.length).toBeGreaterThan(200)
  })
})

describe('loot', () => {
  it('maps d20 rolls to rarity with crit confirmation', () => {
    expect(rarityFromRoll(1, 1, null, 0)).toBe('common')
    expect(rarityFromRoll(11, 11, null, 0)).toBe('uncommon')
    expect(rarityFromRoll(16, 16, null, 0)).toBe('rare')
    expect(rarityFromRoll(19, 19, null, 0)).toBe('epic')
    expect(rarityFromRoll(20, 20, 14, 0)).toBe('epic')
    expect(rarityFromRoll(20, 20, 15, 0)).toBe('legendary')
    expect(rarityFromRoll(18, 20, null, 2)).toBe('epic') // luck helps, but only a natural 20 can be legendary
  })
  it('opening is deterministic and honours floors and pity', () => {
    const base = { userId: 'u', chestKey: 'c1', floor: null, luck: 0, ilvl: 3, now: 'n', priorRarities: [] as Rarity[] }
    expect(openChest(base)).toEqual(openChest(base))
    expect(['epic', 'legendary']).toContain(openChest({ ...base, floor: 'epic' }).opened.rarity)
    const dry: Rarity[] = Array(EPIC_PITY - 1).fill('common')
    const r = openChest({ ...base, priorRarities: dry })
    expect(['epic', 'legendary']).toContain(r.opened.rarity)
  })
  it('caps combined XP bonuses', () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ id: `i${i}`, slot: 'head' as const, rarity: 'epic' as const, name: 'x', ilvl: 1, affixes: [{ stat: 'xp_strength' as const, value: 10 }], enchantCount: 0, source: 's', acquiredAt: 'a' }))
    const b = sumBonuses(items)
    expect(b.xp_strength).toBe(25)
    expect(xpMultiplier(b, 'strength')).toBe(1.25)
  })
  it('applies bonuses only from the time an item was equipped', () => {
    const item = { id: 'i', slot: 'head' as const, rarity: 'rare' as const, name: 'x', ilvl: 1, affixes: [{ stat: 'gp' as const, value: 10 }], enchantCount: 0, source: 's', acquiredAt: '2025-12-01' }
    const at = makeBonusTimeline([{ slot: 'head', itemId: 'i', at: '2026-02-01' }], [item])
    expect(at('2026-01-01').gp).toBe(0)
    expect(at('2026-03-01').gp).toBe(10)
  })
})

describe('computeGame', () => {
  it('awards session XP, retroactive achievements and level chests', () => {
    const sessions = Array.from({ length: 12 }, (_, i) => sess(`s${i}`, `2026-11-${String(i + 1).padStart(2, '0')}`))
    const sets = sessions.flatMap(s => [set(s.id, 'Squat', 225, 5), set(s.id, 'Squat', 225, 5), set(s.id, 'Push-ups', null, 20)])
    const snap = computeGame(input({ sessions, sets }))
    const perSession = 3 * RULESET_V1.xp.strengthPerSet + RULESET_V1.xp.sessionBonus
    expect(snap.xpByCategory.strength).toBeGreaterThanOrEqual(12 * perSession)
    const unlocked = new Set(snap.achievements.filter(a => a.unlockedAt).map(a => a.def.key))
    expect(unlocked.has('sessions.total:1')).toBe(true)
    expect(unlocked.has('sessions.total:10')).toBe(true)
    expect(unlocked.has('lift.max.squat:225')).toBe(true)
    expect(unlocked.has('set.maxReps.pushups:10')).toBe(true)
    expect(snap.level.level).toBeGreaterThan(1)
    expect(snap.unopenedChests.some(c => c.key.startsWith('level:'))).toBe(true)
  })

  it('counts a PR only after an exercise has history', () => {
    const sessions = [sess('a', '2026-11-01'), sess('b', '2026-11-08')]
    const sets = [set('a', 'Bench Press', 135, 5), set('b', 'Bench Press', 145, 5)]
    const snap = computeGame(input({ sessions, sets }))
    expect(snap.metrics['pr.count']).toBe(1)
  })

  it('auto-completes daily quests from logged sets and taps', () => {
    const sessions = [sess('h', '2026-12-24', 'strength', { sessionType: 'Home workout' })]
    const sets = [set('h', 'Push-ups', null, 15), set('h', 'Push-ups', null, 15), set('h', 'Push-ups', null, 16)]
    const snap = computeGame(input({ sessions, sets, questCompletions: [{ date: '2026-12-24', questKey: 'steps10k', at: '2026-12-24T20:00:00.000Z' }] }))
    const q = Object.fromEntries(snap.dailyQuests.map(d => [d.key, d]))
    expect(q.pushups.done).toBe(true)
    expect(q.pushups.source).toBe('auto')
    expect(q.steps10k.done).toBe(true)
    expect(q.pullups.done).toBe(false)
  })

  it('weights climbing XP by grade relative to max and discounts repeats', () => {
    const base = [sess('c0', '2026-10-01', 'climbing')]
    const climbs0 = [{ sessionId: 'c0', grade: 'V5', count: 1, attempts: 1, repeatCount: 0, repeatAttempts: 0 }]
    const hard = computeGame(input({ sessions: [...base, sess('c1', '2026-10-08', 'climbing')], climbs: [...climbs0, { sessionId: 'c1', grade: 'V6', count: 0, attempts: 10, repeatCount: 0, repeatAttempts: 0 }] }))
    const easy = computeGame(input({ sessions: [...base, sess('c1', '2026-10-08', 'climbing')], climbs: [...climbs0, { sessionId: 'c1', grade: 'V2', count: 0, attempts: 10, repeatCount: 0, repeatAttempts: 0 }] }))
    const rep = computeGame(input({ sessions: [...base, sess('c1', '2026-10-08', 'climbing')], climbs: [...climbs0, { sessionId: 'c1', grade: 'V6', count: 0, attempts: 10, repeatCount: 0, repeatAttempts: 10 }] }))
    expect(hard.xpByCategory.climbing).toBeGreaterThan(easy.xpByCategory.climbing)
    expect(hard.xpByCategory.climbing).toBeGreaterThan(rep.xpByCategory.climbing)
  })

  it('tracks the weekly streak and consumes freezes for a missed week', () => {
    const weeks = ['2026-11-02', '2026-11-09', '2026-11-23'] // 16th week missed
    const sessions = weeks.flatMap((w, i) => [0, 1, 2].map(d => sess(`w${i}d${d}`, addDaysIso(w, d))))
    const sets = sessions.map(x => set(x.id, 'Squat', 135, 5))
    const noFreeze = computeGame(input({ sessions, sets, today: '2026-11-25' }))
    expect(noFreeze.weeklyStreak.best).toBe(2)
    const state: GameState = { ...emptyGameState(), purchases: [{ at: '2026-11-01T00:00:00.000Z', kind: 'streak_freeze', cost: 0 }] }
    const withFreeze = computeGame(input({ sessions, sets, state, today: '2026-11-25' }))
    expect(withFreeze.weeklyStreak.best).toBe(3)
    expect(withFreeze.streakFreezes).toBe(0)
  })
})

describe('actions', () => {
  const sessions = Array.from({ length: 30 }, (_, i) => sess(`s${i}`, addDaysIso('2026-09-01', i * 2)))
  const sets = sessions.flatMap(s => Array.from({ length: 10 }, () => set(s.id, 'Squat', 185, 5)))
  const ctxFor = (state: GameState) => {
    const inp = input({ sessions, sets, state })
    return { userId: 'u1', now: inp.now, today: inp.today, snapshot: computeGame(inp) }
  }

  it('opens a chest, equips, sells and is idempotent per chest', () => {
    let state = emptyGameState()
    const ctx = ctxFor(state)
    const chest = ctx.snapshot.unopenedChests[0]
    state = applyGameAction(state, { type: 'openChest', chestKey: chest.key }, ctx)
    expect(state.items).toHaveLength(1)
    expect(() => applyGameAction(state, { type: 'openChest', chestKey: chest.key }, ctxFor(state))).toThrow(GameActionError)
    const item = state.items[0]
    state = applyGameAction(state, { type: 'equip', itemId: item.id }, ctxFor(state))
    expect(Object.values(ctxFor(state).snapshot.equipped).map(i => i?.id)).toContain(item.id)
    const gpBefore = ctxFor(state).snapshot.gp
    // An equipped item must be unequipped before it can be sold.
    expect(() => applyGameAction(state, { type: 'sell', itemId: item.id }, ctxFor(state))).toThrow('Unequip it before selling.')
    const slot = Object.entries(ctxFor(state).snapshot.equipped).find(([, i]) => i?.id === item.id)![0] as 'head'
    state = applyGameAction(state, { type: 'unequip', slot }, ctxFor(state))
    state = applyGameAction(state, { type: 'sell', itemId: item.id }, ctxFor(state))
    const after = ctxFor(state).snapshot
    expect(after.gp).toBeGreaterThan(gpBefore)
    expect(Object.values(after.equipped)).toHaveLength(0)
  })

  it('buys from the shop only with enough GP and rerolls deterministically', () => {
    let state = emptyGameState()
    const ctx = ctxFor(state)
    const stock = gearStock({ userId: 'u1', date: ctx.today, rerolls: 0, ilvl: ctx.snapshot.level.level, discountPct: 0, bought: [], now: ctx.now })
    const cheapest = [...stock].sort((a, b) => a.price - b.price)[0]
    if (ctx.snapshot.gp >= cheapest.price) {
      state = applyGameAction(state, { type: 'buyGear', index: cheapest.index }, ctx)
      expect(state.items).toHaveLength(1)
      // +2 GP from the "First Purchase" meta achievement the purchase itself unlocks
      expect(ctxFor(state).snapshot.gp).toBe(ctx.snapshot.gp - cheapest.price + 2)
    }
    const poor = { ...ctx, snapshot: { ...ctx.snapshot, gp: 0 } }
    expect(() => applyGameAction(emptyGameState(), { type: 'buyGear', index: 0 }, poor)).toThrow('Not enough GP.')
    expect(shopRerollGpCost(0)).toBe(20)
    expect(shopRerollGpCost(10)).toBe(320)
  })

  it('enchant and reforge consume tokens and change bonuses', () => {
    let state = emptyGameState()
    state = applyGameAction(state, { type: 'openChest', chestKey: ctxFor(state).snapshot.unopenedChests[0].key }, ctxFor(state))
    const id = state.items[0].id
    const rich = (s: GameState) => { const c = ctxFor(s); return { ...c, snapshot: { ...c.snapshot, enchantScrolls: 1, rerollTokens: 1 } } }
    state = applyGameAction(state, { type: 'enchant', itemId: id }, rich(state))
    expect(state.items[0].enchant).toBeDefined()
    state = applyGameAction(state, { type: 'reforge', itemId: id }, rich(state))
    expect(state.items[0].reforgeCount).toBe(1)
    expect(state.tokenUses.map(u => u.kind)).toEqual(['enchant', 'reroll'])
  })
})

function addDaysIso(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
