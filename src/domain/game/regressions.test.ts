// Regression tests for the bug-bash findings (7 simulated user profiles). Each test pins a fixed bug.
import { describe, expect, it } from 'vitest'
import { applyGameAction } from './actions'
import { bodyweightKey, cardioClass, gradeNumber, holdKey, liftKey } from './classify'
import { computeGame } from './engine'
import { diffState, eventsForAction, foldEvents, type GameEvent } from './events'
import { makeBonusTimeline, sellValue, BUY_PRICE } from './loot'
import { consumableOffers } from './shop'
import { emptyGameState, type GameInput, type GameSet, type GameState, type GearItem } from './types'

const sess = (id: string, date: string, discipline = 'strength', at = `${date}T10:00:00.000Z`) =>
  ({ id, discipline, date, at, sessionType: null, bodyWeight: 155, durationMinutes: null })
const set = (sessionId: string, exerciseName = 'Squat', weight: number | null = 135, reps: number | null = 5, durationSeconds: number | null = null): GameSet =>
  ({ sessionId, exerciseName, weight, reps, durationSeconds, isWarmup: false })
function inp(p: Partial<GameInput> & { sessions?: GameInput['sessions'] }, today = '2026-12-24'): GameInput {
  const sessions = p.sessions ?? []
  return {
    userId: 'u', sets: p.sets ?? sessions.map(s => set(s.id)), climbs: [], cardio: [], seededPrs: [], checkins: [], questCompletions: [],
    state: emptyGameState(), today, now: `${today}T12:00:00.000Z`, ...p, sessions,
  }
}
const ctx = (i: GameInput, state: GameState, now = i.now) => ({ userId: 'u', now, today: i.today, snapshot: computeGame({ ...i, state, now }) })
const item = (over: Partial<GearItem> = {}): GearItem => ({ id: 'g1', slot: 'head', rarity: 'rare', name: 'x', ilvl: 1, affixes: [{ stat: 'xp_strength', value: 10 }], enchantCount: 0, source: 's', acquiredAt: '2025-01-01T00:00:00.000Z', ...over })

describe('crash-proofing', () => {
  it('malformed event rows are skipped and never crash the game', () => {
    const bad = [
      { t: 'item', item: null }, { t: 'equip', ev: null }, { t: 'arena', claim: null }, { t: 'opened', key: 'k', opened: null },
      { t: 'purchase', p: null }, { t: 'wager', wager: null }, { t: 'item', item: { id: 'x', slot: 'head', rarity: 'rare' } },
      { t: 'purchase', p: { at: 'a', kind: 'gear', cost: -100000 } }, { t: 'sale', s: { at: 'a', itemId: 'z', gp: 1e9 } },
      { t: 'item', item: { ...item(), affixes: [{ stat: 'xp_all', value: -1000 }] } },
    ].map((delta, i) => ({ id: `e${i}`, at: `2026-01-0${(i % 9) + 1}T00:00:00.000Z`, delta })) as unknown as GameEvent[]
    const state = foldEvents(bad)
    expect(state.items).toEqual([])
    expect(state.purchases).toEqual([])
    expect(() => computeGame(inp({ sessions: [sess('a', '2026-12-01')], state }))).not.toThrow()
  })
  it('malformed dates, future dates and typo years are ignored (and stay fast)', () => {
    const t0 = performance.now()
    const snap = computeGame(inp({ sessions: [sess('a', '2026/12/01'), sess('b', '2027-06-01'), sess('c', '0201-01-01'), sess('d', '2026-12-01')] }))
    expect(performance.now() - t0).toBeLessThan(1000)
    expect(snap.metrics['sessions.total']).toBe(1)
  })
  it('implausible values (typos) never pay out', () => {
    const s = sess('a', '2026-12-01')
    const snap = computeGame(inp({ sessions: [s], sets: [set('a', 'Squat', 1000 * 10, 1), set('a', 'Push-ups', null, 5000), set('a', 'Squat', 135, 5)] }))
    expect(snap.metrics['lift.max.squat']).toBe(135)
    expect(snap.metrics['set.maxReps.pushups']).toBeUndefined()
  })
})

describe('reward exploits', () => {
  it('a single stray 1999 session does not pay out rest-day quests for every idle week', () => {
    const base = computeGame(inp({ sessions: [sess('a', '2026-12-01')] }))
    const withStray = computeGame(inp({ sessions: [sess('old', '1999-01-01'), sess('a', '2026-12-01')] }))
    expect(withStray.totalXp - base.totalXp).toBeLessThan(500)
  })
  it('empty and warm-up-only sessions earn and count nothing', () => {
    const s = Array.from({ length: 12 }, (_, i) => sess(`w${i}`, '2026-12-01'))
    const snap = computeGame(inp({ sessions: s, sets: s.map(x => ({ ...set(x.id), isWarmup: true })) }))
    expect(snap.totalXp).toBe(0)
    expect(snap.weeklyStreak.thisWeekSessions).toBe(0)
  })
  it('PRs are capped per day across sessions, and a 4th same-day session earns nothing', () => {
    const s = Array.from({ length: 20 }, (_, i) => sess(`p${i}`, '2026-11-18', 'strength', `2026-11-18T${String(i).padStart(2, '0')}:00:00.000Z`))
    const sets = s.flatMap((x, i) => ['Junk A', 'Junk B', 'Junk C'].map(n => set(x.id, n, 0, i + 1)))
    const snap = computeGame(inp({ sessions: s, sets }, '2026-11-19'))
    expect(snap.metrics['pr.count']).toBe(3)
    expect(snap.totalXp).toBeLessThan(200)
  })
  it('only 2 sessions a day count toward weekly and monthly goals', () => {
    const s = Array.from({ length: 6 }, (_, i) => sess(`d${i}`, '2026-12-01', i % 2 ? 'climbing' : 'strength'))
    expect(computeGame(inp({ sessions: s })).monthly.sessions).toBe(2)
  })
  it('undoing a quest after spending its energy leaves an energy debt (no free fights)', () => {
    const i = inp({ sessions: [], questCompletions: [{ date: '2026-12-24', questKey: 'steps10k', at: '2026-12-24T08:00:00.000Z' }] })
    const state = applyGameAction(emptyGameState(), { type: 'arenaFight' }, ctx(i, emptyGameState()))
    const undone = { ...i, questCompletions: [] }
    expect(computeGame({ ...undone, state }).arena.energy).toBe(0)
    const redo = { ...i, questCompletions: [{ date: '2026-12-24', questKey: 'steps10k', at: '2026-12-24T09:00:00.000Z' }] }
    expect(computeGame({ ...redo, state, now: '2026-12-24T10:00:00.000Z' }).arena.energy).toBe(0)
  })
  it('two devices cannot spend the same arena energy twice (claims form a chain)', () => {
    const i = inp({ sessions: [sess('a', '2026-12-20'), sess('b', '2026-12-21')] })
    const a = applyGameAction(emptyGameState(), { type: 'arenaFight' }, ctx(i, emptyGameState(), '2026-12-24T12:00:01.000Z'))
    const b = applyGameAction(emptyGameState(), { type: 'arenaFight' }, ctx(i, emptyGameState(), '2026-12-24T12:00:02.000Z'))
    const evs = [...eventsForAction(diffState(emptyGameState(), a), '2026-12-24T12:00:01.000Z', 'A'), ...eventsForAction(diffState(emptyGameState(), b), '2026-12-24T12:00:02.000Z', 'B')]
    expect(foldEvents(evs).arena.claims).toHaveLength(1)
  })
  it('buy-open-sell of a mystery chest cannot make GP at any level', () => {
    for (const level of [1, 50, 150, 300]) {
      const price = consumableOffers(30, level).find(o => o.kind === 'chest')!.price
      const bestCase = sellValue({ ...item({ rarity: 'legendary', ilvl: level }) }) * 0.15 + sellValue(item({ rarity: 'common', ilvl: level })) * 0.85 + 40
      expect(price).toBeGreaterThan(bestCase)
      expect(BUY_PRICE.common).toBeGreaterThan(sellValue(item({ rarity: 'common', ilvl: level })) - level)
    }
  })
  it('enchanting or reforging never rewrites XP earned before the change', () => {
    const dates = Array.from({ length: 20 }, (_, k) => `2026-0${1 + Math.floor(k / 5)}-1${k % 5}`)
    const i = inp({ sessions: dates.map((d, k) => sess(`r${k}`, d)), sets: dates.flatMap((_, k) => Array.from({ length: 20 }, () => set(`r${k}`))) })
    let state: GameState = { ...emptyGameState(), items: [item()], equipLog: [{ slot: 'head', itemId: 'g1', at: '2025-06-01T00:00:00.000Z' }], purchases: [] }
    const rich = (s: GameState) => { const c = ctx(i, s); return { ...c, snapshot: { ...c.snapshot, enchantScrolls: 5, rerollTokens: 5 } } }
    const before = computeGame({ ...i, state }).totalXp
    state = applyGameAction(state, { type: 'enchant', itemId: 'g1' }, rich(state))
    state = applyGameAction(state, { type: 'reforge', itemId: 'g1' }, rich(state))
    expect(computeGame({ ...i, state }).totalXp).toBe(before)
  })
  it('a sold item stops boosting, and one item in both trinket slots counts once', () => {
    const t = item({ id: 't', slot: 'trinket', affixes: [{ stat: 'gp', value: 10 }], soldAt: '2026-06-01T00:00:00.000Z' })
    const at = makeBonusTimeline([{ slot: 'trinket1', itemId: 't', at: '2026-01-01' }, { slot: 'trinket2', itemId: 't', at: '2026-01-02' }], [t])
    expect(at('2026-03-01').gp).toBe(10)
    expect(at('2026-07-01').gp).toBe(0)
  })
  it('two devices enchanting with one scroll are charged once; two chest buys get distinct chests', () => {
    const u = (ref: string) => ({ t: 'tokenUse', u: { at: 'a', kind: 'enchant', ref } }) as const
    expect(foldEvents([{ id: '1', at: 'a', delta: u('g1:0') }, { id: '2', at: 'b', delta: u('g1:0') }]).tokenUses).toHaveLength(1)
    const i = inp({ sessions: [] })
    const rich = { ...ctx(i, emptyGameState()), snapshot: { ...ctx(i, emptyGameState()).snapshot, gp: 10_000 } }
    const a = applyGameAction(emptyGameState(), { type: 'buyConsumable', kind: 'chest' }, { ...rich, now: '2026-12-24T12:00:00.001Z' })
    const b = applyGameAction(emptyGameState(), { type: 'buyConsumable', kind: 'chest' }, { ...rich, now: '2026-12-24T12:00:00.002Z' })
    expect(a.purchases[0].ref).not.toBe(b.purchases[0].ref)
  })
})

describe('time, goals, streaks, wagers', () => {
  it('a weekly goal change on a Monday applies from NEXT Monday; daily targets from tomorrow', () => {
    const i = inp({ sessions: [] }, '2026-11-09')
    const s = applyGameAction(emptyGameState(), { type: 'setQuestTargets', weeklySessions: 1, pushups: { sets: 3, reps: 40 } }, ctx(i, emptyGameState()))
    expect(s.questTargetLog.find(e => e.weeklySessions != null)?.from).toBe('2026-11-16')
    expect(s.questTargetLog.find(e => e.pushups)?.from).toBe('2026-11-10')
  })
  it('invalid goal values are rejected, not silently clamped', () => {
    const i = inp({ sessions: [] })
    expect(() => applyGameAction(emptyGameState(), { type: 'setQuestTargets', weeklySessions: 0 }, ctx(i, emptyGameState()))).toThrow()
    expect(() => applyGameAction(emptyGameState(), { type: 'setQuestTargets', steps: 12.5 }, ctx(i, emptyGameState()))).toThrow()
  })
  it('a wager is won by an evening session whose UTC timestamp is the next day', () => {
    const dates = ['2026-11-02', '2026-11-03']
    const i = inp({ sessions: dates.map((d, k) => sess(`a${k}`, d)) }, '2026-11-04')
    const state = applyGameAction(emptyGameState(), { type: 'placeWager', stake: 10 }, { ...ctx(i, emptyGameState()), snapshot: { ...ctx(i, emptyGameState()).snapshot, gp: 100 } })
    const after = computeGame({ ...i, sessions: [...i.sessions, sess('ev', '2026-11-04', 'strength', '2026-11-05T05:00:00.000Z')], sets: [...i.sets, set('ev')], state, today: '2026-11-05' })
    expect(after.metrics['wagers.won']).toBe(1)
  })
  it('the weekly streak is order-independent: backfilled weeks neither break nor inflate it', () => {
    const wk = (mon: string, p: string, at?: string) => [0, 1, 2].map(d => { const day = new Date(Date.parse(`${mon}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10); return sess(`${p}${d}`, day, 'strength', at ?? `${day}T10:00:00.000Z`) })
    const sessions = [...wk('2026-11-02', 'a'), ...wk('2026-11-09', 'b', '2026-11-18T09:00:00.000Z'), ...wk('2026-11-16', 'c')]
    expect(computeGame(inp({ sessions }, '2026-11-20')).weeklyStreak.current).toBe(3)
  })
  it('daily clear and step streaks follow dates, not the order events arrive', () => {
    const q = (date: string, key: string, at: string) => ({ date, questKey: key, at })
    const questCompletions = [
      q('2026-11-02', 'pushups', '2026-11-02T08:00:00.000Z'), q('2026-11-02', 'pullups', '2026-11-02T08:00:00.000Z'), q('2026-11-02', 'steps10k', '2026-11-03T23:00:00.000Z'),
      q('2026-11-03', 'pushups', '2026-11-02T19:00:00.000Z'), q('2026-11-03', 'pullups', '2026-11-02T19:00:00.000Z'), q('2026-11-03', 'steps10k', '2026-11-02T19:00:00.000Z'),
    ]
    const snap = computeGame(inp({ sessions: [], questCompletions }, '2026-11-03'))
    expect(snap.metrics['quests.dailyClearStreak']).toBe(2)
    expect(snap.metrics['steps.streak10k']).toBe(2)
  })
})

describe('fairness and classification', () => {
  it('logging your first lift or climb never makes a stat lower than untested', () => {
    const snap = computeGame(inp({ sessions: [sess('a', '2026-12-01'), sess('c', '2026-12-02', 'climbing')], sets: [set('a', 'Squat', 45, 5)], climbs: [{ sessionId: 'c', grade: 'V0', count: 1, attempts: 1, repeatCount: 0, repeatAttempts: 0 }] }))
    expect(snap.stats.str.score).toBeGreaterThanOrEqual(10)
    expect(snap.stats.dex.score).toBeGreaterThanOrEqual(10)
  })
  it("logging body weight never lowers a calisthenics athlete's STR", () => {
    const sets = [set('a', 'Pull-ups', null, 20), set('a', 'Push-ups', null, 60), set('a', 'Pull-ups', null, 1)]
    const noBw = computeGame(inp({ sessions: [{ ...sess('a', '2026-12-01'), bodyWeight: null }], sets }))
    const bw = computeGame(inp({ sessions: [{ ...sess('a', '2026-12-01'), bodyWeight: 165 }], sets }))
    expect(bw.stats.str.score).toBeGreaterThanOrEqual(noBw.stats.str.score)
    expect(bw.stats.str.score).toBeGreaterThan(12)
  })
  it('official marathon distances unlock the marathon feats', () => {
    const snap = computeGame(inp({ sessions: [sess('m', '2026-12-01', 'cardio')], cardio: [{ sessionId: 'm', activity: 'Marathon', durationMinutes: 230, distanceKm: 42.195 }] }))
    expect(snap.achievements.find(a => a.def.name === 'Marathon')?.unlockedAt).not.toBeNull()
  })
  it('classifies real-world names', () => {
    expect(['Gravel ride', 'BikeErg', 'Zwift ride', 'Marathon', 'Run/walk intervals', 'SkiErg', 'Indoor rowing'].map(cardioClass)).toEqual(['bike', 'bike', 'bike', 'run', 'run', 'other', 'row'])
    expect(['Back Squats', 'Bench', 'Benchpress', 'Overhead Press (Barbell)', 'Strict Press'].map(liftKey)).toEqual(['squat', 'bench', 'bench', 'ohp', 'ohp'])
    expect(['Assisted Chin-up', 'Negative chin-ups', 'Scap pull-up', 'Australian pull-up', 'Incline push-up', 'Bench Dips', 'Handstand push-up', 'Press-up', 'Pull\u2011up'].map(bodyweightKey))
      .toEqual([null, null, null, null, null, null, null, 'pushups', 'pullups'])
    expect([holdKey('Wall sit'), holdKey('L-sit')]).toEqual([null, 'lsit'])
    expect(['v10', 'V5+', 'V0-', 'VB', '6C+', 'Font 7A', 'V44x'].map(gradeNumber)).toEqual([10, 5, 0, 0, 5, 6, null])
  })
  it('PR identity ignores spacing and case', () => {
    const snap = computeGame(inp({ sessions: [sess('a', '2026-12-01'), sess('b', '2026-12-08')], sets: [set('a', 'Squat', 135, 5), set('b', 'squat  ', 145, 5)] }))
    expect(snap.metrics['pr.count']).toBe(1)
  })
  it('climbing and cardio can set PRs', () => {
    const c = (id: string, grade: string) => ({ sessionId: id, grade, count: 1, attempts: 2, repeatCount: 0, repeatAttempts: 0 })
    const snap = computeGame(inp({ sessions: [sess('a', '2026-12-01', 'climbing'), sess('b', '2026-12-08', 'climbing')], climbs: [c('a', 'V3'), c('b', 'V4')] }))
    expect(snap.metrics['pr.count']).toBe(1)
  })
  it('arena boss chests carry the hero level at the time of the fight', () => {
    const many = Array.from({ length: 60 }, (_, k) => sess(`s${k}`, new Date(Date.UTC(2026, 6, 1) + k * 86_400_000).toISOString().slice(0, 10)))
    const i = inp({ sessions: many, sets: many.flatMap(s => Array.from({ length: 25 }, () => set(s.id))) })
    const claim = { at: '2026-12-24T12:00:00.000Z', fights: 50, fromFight: 0, wins: 50, losses: 0, gp: 100, stageBefore: 1, stageAfter: 11, progressAfter: 0, bosses: [10] }
    const state: GameState = { ...emptyGameState(), arena: { stage: 11, progress: 0, fights: 50, maxStage: 11, claims: [claim] } }
    const snap = computeGame({ ...i, state })
    const boss = snap.chests.filter(ch => ch.key.startsWith('arena:boss:'))
    expect(boss).toHaveLength(1)
    expect(boss[0].ilvl).toBe(snap.level.level)
    for (const b of boss) expect(b.ilvl).toBeGreaterThan(1)
  })
})
