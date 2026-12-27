import { describe, expect, it } from 'vitest'
import { applyGameAction, GameActionError } from './actions'
import { computeGame } from './engine'
import { RULESET_V1 } from './rules'
import { assignWeeklyQuests } from './weekly'
import { DEFAULT_QUEST_TARGETS, emptyGameState, type GameInput, type GameState } from './types'

const sess = (id: string, date: string, discipline = 'strength') =>
  ({ id, discipline, date, at: `${date}T10:00:00.000Z`, sessionType: null, bodyWeight: 155, durationMinutes: null })
const set = (sessionId: string) => ({ sessionId, exerciseName: 'Squat', weight: 135, reps: 5, durationSeconds: null, isWarmup: false })
function input(dates: string[], today: string, state: GameState = emptyGameState(), discipline = 'strength'): GameInput {
  const sessions = dates.map((d, i) => sess(`s${i}`, d, discipline))
  return { userId: 'u', sessions, sets: sessions.map(s => set(s.id)), climbs: [], cardio: [], seededPrs: [], checkins: [], questCompletions: [], state, today, now: `${today}T12:00:00.000Z` }
}

describe('streak repair', () => {
  const hit = ['2026-11-02', '2026-11-03', '2026-11-04'] // week of Nov 2: goal 3
  it('a single missed week is repaired by goal + 1 sessions the following week', () => {
    const snap = computeGame(input([...hit, '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'], '2026-11-20'))
    expect(snap.weeklyStreak.current).toBe(2)
    expect(snap.metrics['streak.repairs']).toBe(1)
  })
  it('only goal sessions after the miss starts over, and says how to repair', () => {
    const snap = computeGame(input([...hit, '2026-11-16', '2026-11-17', '2026-11-18'], '2026-11-19'))
    expect(snap.weeklyStreak.current).toBe(1)
    expect(snap.weeklyStreak.repairable).toEqual({ streak: 2, sessionsNeeded: 4 })
  })
  it('a missed week with no sessions yet this week is shown as repairable, not silently lost', () => {
    const snap = computeGame(input(hit, '2026-11-17'))
    expect(snap.weeklyStreak.repairable).toEqual({ streak: 2, sessionsNeeded: 4 })
  })
})

describe('bonuses', () => {
  it('rewards a comeback after 7+ days and the first session of a month', () => {
    const snap = computeGame(input(['2026-10-01', '2026-10-20'], '2026-10-21'))
    expect(snap.metrics.comebacks).toBe(1)
    expect(snap.feed.some(f => f.label.startsWith('Welcome back after 19 days'))).toBe(true)
    expect(snap.feed.some(f => f.label.startsWith('Fresh start: first session of 2026-10'))).toBe(true)
  })
  it('a second same-discipline session on one day earns half', () => {
    const one = computeGame(input(['2026-10-01'], '2026-10-02')).xpByCategory.strength
    const two = computeGame(input(['2026-10-01', '2026-10-01'], '2026-10-02')).xpByCategory.strength
    expect(two - one).toBe(Math.round(one * RULESET_V1.xp.sameDaySessionFactors[1]))
  })
  it('completes the monthly challenge at weekly goal x 4 sessions and grants a chest', () => {
    const dates = Array.from({ length: 12 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`)
    const snap = computeGame(input(dates, '2026-10-20'))
    expect(snap.monthly).toEqual({ month: '2026-10', sessions: 12, goal: 12, done: true })
    expect(snap.chests.some(c => c.key === 'monthly:2026-10')).toBe(true)
  })
})

describe('self-set goals', () => {
  it('a weekly goal takes effect from the next week start and drives the streak quest', () => {
    const state: GameState = { ...emptyGameState(), questTargetLog: [{ from: '2026-11-09', pushups: { sets: 3, reps: 15 }, pullups: { sets: 3, reps: 5 }, weeklySessions: 2 }] }
    const snap = computeGame(input(['2026-11-09', '2026-11-10'], '2026-11-11', state))
    expect(snap.weeklyStreak.goal).toBe(2)
    expect(snap.weeklyQuests.find(q => q.key === 'w_sessions')).toMatchObject({ target: 2, done: true })
  })
  it('a step goal changes what counts as a step-goal day', () => {
    const state: GameState = { ...emptyGameState(), questTargetLog: [{ from: '2026-01-01', pushups: { sets: 3, reps: 15 }, pullups: { sets: 3, reps: 5 }, steps: 8000 }] }
    const base = input(['2026-11-09'], '2026-11-09', state)
    const snap = computeGame({ ...base, checkins: [{ date: '2026-11-09', steps: 8500, bodyWeight: null }] })
    expect(snap.dailyQuests.find(q => q.key === 'steps10k')).toMatchObject({ done: true, label: '8,000 steps' })
  })
})

describe('rotating weekly quests', () => {
  const ctx = (recent: string[], prev = [0, 0, 0, 0]) => ({ week: '2026-11-09', rules: RULESET_V1, sessionGoal: 3, previousSessions: prev, recentDisciplines: new Set(recent) })
  it('is deterministic per week and always includes the session goal', () => {
    const a = assignWeeklyQuests('u', ctx(['strength', 'climbing']))
    expect(assignWeeklyQuests('u', ctx(['strength', 'climbing']))).toEqual(a)
    expect(a[0].key).toBe('w_sessions')
    expect(a).toHaveLength(1 + RULESET_V1.weekly.rotating)
  })
  it('never assigns a discipline you have not trained recently', () => {
    for (let w = 0; w < 52; w++) {
      const week = new Date(Date.UTC(2026, 0, 5) + w * 7 * 86_400_000).toISOString().slice(0, 10)
      const keys = assignWeeklyQuests('u', { ...ctx(['strength']), week }).map(q => q.key)
      expect(keys).not.toContain('w_climb')
      expect(keys).not.toContain('w_cardio')
    }
  })
  it('counts rest days only on days with no session', () => {
    const snap = computeGame(input(['2026-11-09', '2026-11-11'], '2026-11-14'))
    // Nov 9 and 11 trained; Nov 10, 12, 13 are past rest days (today, the 14th, is not over yet).
    const rest = snap.weeklyQuests.find(q => q.key === 'w_rest')
    if (rest) expect(rest.progress).toBe(Math.min(3, rest.target))
  })
})

describe('wager', () => {
  const ctxFor = (inp: GameInput) => ({ userId: 'u', now: inp.now, today: inp.today, snapshot: computeGame(inp) })
  const many = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 8, 1) + i * 2 * 86_400_000).toISOString().slice(0, 10))
  it('pays out multiplier x stake when the week goal is hit after the wager', () => {
    const inp = input(many, '2026-11-09')
    const state = applyGameAction(inp.state, { type: 'placeWager', stake: 50 }, ctxFor(inp))
    const before = computeGame({ ...inp, state }).gp
    const after = computeGame({ ...input([...many, '2026-11-09', '2026-11-10', '2026-11-11'], '2026-11-11'), state, now: '2026-11-11T12:00:00.000Z' })
    expect(after.wager).toMatchObject({ stake: 50, status: 'won' })
    expect(after.metrics['wagers.won']).toBe(1)
    expect(after.gp).toBeGreaterThan(before + 100)
  })
  it('loses the stake when the week ends without hitting the goal', () => {
    const inp = input(many, '2026-11-09')
    const state = applyGameAction(inp.state, { type: 'placeWager', stake: 50 }, ctxFor(inp))
    const later = computeGame({ ...input(many, '2026-11-20'), state })
    const without = computeGame(input(many, '2026-11-20'))
    expect(later.gp).toBe(without.gp - 50)
  })
  it('cannot be placed twice a week, after the goal is met, or above the cap', () => {
    const inp = input(many, '2026-11-09')
    const state = applyGameAction(inp.state, { type: 'placeWager', stake: 10 }, ctxFor(inp))
    expect(() => applyGameAction(state, { type: 'placeWager', stake: 10 }, ctxFor({ ...inp, state }))).toThrow(GameActionError)
    expect(() => applyGameAction(inp.state, { type: 'placeWager', stake: RULESET_V1.wager.maxStake + 1 }, ctxFor(inp))).toThrow(GameActionError)
    const met = input([...many, '2026-11-09', '2026-11-10', '2026-11-11'], '2026-11-11')
    expect(() => applyGameAction(met.state, { type: 'placeWager', stake: 10 }, ctxFor(met))).toThrow("This week's goal is already met")
  })
  it('a wager stored after the goal was already hit is void and refunded', () => {
    const met = input([...many, '2026-11-09', '2026-11-10', '2026-11-11'], '2026-11-12')
    const bad: GameState = { ...met.state, wagers: [{ week: '2026-11-09', stake: 50, at: '2026-11-12T00:00:00.000Z', date: '2026-11-12' }] }
    expect(computeGame({ ...met, state: bad }).gp).toBe(computeGame(met).gp)
  })
})

describe('loot randomness', () => {
  it('the slot bag covers all 6 slots in every 6 consecutive chests', async () => {
    const { slotFromBag } = await import('./loot')
    for (let cycle = 0; cycle < 5; cycle++) {
      const slots = new Set(Array.from({ length: 6 }, (_, i) => slotFromBag('u', cycle * 6 + i)))
      expect(slots.size).toBe(6)
    }
  })
  it('soft pity raises the roll after a drought, before the hard cap', async () => {
    const { pityStatus, SOFT_PITY_START, EPIC_PITY } = await import('./loot')
    const dry = (n: number) => Array(n).fill('common')
    expect(pityStatus(dry(SOFT_PITY_START - 1)).softBonus).toBe(0)
    expect(pityStatus(dry(SOFT_PITY_START)).softBonus).toBe(1)
    expect(pityStatus(dry(EPIC_PITY - 2)).epicGuaranteedIn).toBe(2)
    expect(pityStatus([...dry(5), 'epic']).sinceEpic).toBe(0)
  })
  it('never repeats a legendary unique until all have been found', async () => {
    const { generateItem, UNIQUES } = await import('./loot')
    const { seededRng } = await import('./rng')
    const owned = new Set<string>()
    for (let i = 0; i < UNIQUES.length; i++) {
      const it = generateItem({ id: `x${i}`, rng: seededRng(`s${i}`), rarity: 'legendary', ilvl: 1, source: 's', at: 'a', ownedUniques: owned })
      expect(owned.has(it.unique!.key)).toBe(false)
      owned.add(it.unique!.key)
    }
    expect(owned.size).toBe(UNIQUES.length)
  })
})

describe('quick sets', () => {
  const day = '2027-02-03'
  const quick = (n: number, name = 'Push-ups', reps = 20) => ({ s: { ...sess('q', day), sessionType: 'Quick sets' }, sets: Array.from({ length: n }, () => ({ sessionId: 'q', exerciseName: name, weight: null, reps, durationSeconds: null, isWarmup: false })) })
  const play = (n: number, dates: string[] = [], reps = 20) => {
    const base = input(dates, '2027-02-04')
    const q = quick(n, 'Push-ups', reps)
    return computeGame(n ? { ...base, sessions: [...base.sessions, q.s], sets: [...base.sets, ...q.sets] } : base)
  }
  it('a few are worth their sets and the daily quest, but are not a session', () => {
    const { sets, reps } = DEFAULT_QUEST_TARGETS.pushups
    const snap = play(sets, [], reps)
    const xp = snap.rules.xp
    expect(snap.feed.filter(e => e.kind !== 'achievement').reduce((n, e) => n + e.xp, 0)).toBe(sets * xp.strengthPerSet + xp.quest)
    expect(snap.metrics['reps.pushups']).toBe(sets * reps)
    expect(snap.metrics['sessions.total'] ?? 0).toBe(0)
    expect(snap.weeklyStreak.thisWeekSessions).toBe(0)
  })
  it('five make a session', () => {
    expect(play(5).weeklyStreak.thisWeekSessions).toBe(1)
    expect(play(5).metrics['sessions.total']).toBe(1)
  })
  it('never take anything from a workout that day, however many there are', () => {
    const gym = play(0, [day]).totalXp
    for (const n of [1, 4, 5, 12]) expect(play(n, [day], 1).totalXp).toBeGreaterThan(gym)
    expect(play(12, [day], 1).feed.some(f => f.label.startsWith('Strength session') && f.label.includes('same-day'))).toBe(false)
  })
  it('one more set never earns less', () => {
    for (const dates of [[], [day]]) for (let n = 1, last = 0; n <= 12; n++) { const xp = play(n, dates).totalXp; expect(xp).toBeGreaterThanOrEqual(last); last = xp }
  })
  it('leave a rest day a rest day', () => {
    const base = input([...Array.from({ length: 12 }, (_, i) => `2027-01-${String(i + 11)}`), '2027-02-01'], '2027-02-04')
    const q = quick(2)
    const rest = Array.from({ length: 40 }, (_, i) => computeGame({ ...base, userId: `u${i}`, sessions: [...base.sessions, q.s], sets: [...base.sets, ...q.sets] }).weeklyQuests.find(w => w.key === 'w_rest')).filter(w => w != null)
    expect(rest.length).toBeGreaterThan(0)
    for (const w of rest) expect(w.progress).toBe(Math.min(2, w.target)) // the 2nd and the 3rd
  })
})
