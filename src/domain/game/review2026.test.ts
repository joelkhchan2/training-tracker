// Bugs found by the December 2026 review (fuzzing, a year of simulated play, driving the real app).
import { describe, expect, it } from 'vitest'
import { addDays } from './dates'
import { applyGameAction, type GameAction } from './actions'
import { computeGame } from './engine'
import { diffState, eventsForAction, foldEvents, type GameEvent } from './events'
import { ACHIEVEMENTS } from './achievements'
import { heroCombat, monsterFor, simulateFight } from './arena'
import { seededRng } from './rng'
import { gearStock } from './shop'
import { emptyGameState, type GameInput, type GameSet, type GameState } from './types'

const sess = (id: string, date: string, discipline = 'strength', at = `${date}T15:00:00.000Z`, sessionType: string | null = null) =>
  ({ id, discipline, date, at, sessionType, bodyWeight: 155, durationMinutes: null as number | null })
const set = (sessionId: string, exerciseName = 'Squat', weight: number | null = 135, reps: number | null = 5): GameSet =>
  ({ sessionId, exerciseName, weight, reps, durationSeconds: null, isWarmup: false })
const sets = (id: string, n: number, name = 'Squat', w: number | null = 135, r = 5) => Array.from({ length: n }, () => set(id, name, w, r))
function inp(p: Partial<GameInput>, today: string, now = `${today}T20:00:00.000Z`): GameInput {
  const sessions = p.sessions ?? []
  return { userId: 'u', sets: sessions.filter(s => s.discipline === 'strength').map(s => set(s.id)), climbs: [], cardio: [], seededPrs: [], checkins: [], questCompletions: [], state: emptyGameState(), today, now, ...p, sessions }
}
/** Mirrors useGameAction: event time -> snapshot -> reducer -> deltas -> primary-key check -> refold. */
class Sim {
  events: GameEvent[] = []
  n = 0
  /** Reducer output of the last action, before refolding. */
  reduced: GameState = emptyGameState()
  get state(): GameState { return foldEvents(this.events) }
  snap(i: GameInput) { return computeGame({ ...i, state: this.state }) }
  act(input: GameInput, a: GameAction, patch: object = {}) {
    const last = this.events.reduce((m, e) => (e.at > m ? e.at : m), '')
    const i = input.now > last ? input : { ...input, now: new Date(Date.parse(last) + 1).toISOString() }
    const before = this.state
    const snapshot = { ...computeGame({ ...i, state: before }), ...patch }
    const after = applyGameAction(before, a, { userId: i.userId, now: i.now, today: i.today, snapshot })
    this.reduced = after
    const rows = eventsForAction(diffState(before, after), i.now, `b${this.n++}x${(this.n * 7919) % 9973}`, after.gameStart)
    const ids = new Set(this.events.map(e => e.id))
    if (rows.some(r => ids.has(r.id))) throw new Error('23505 duplicate key')
    this.events = [...this.events, ...rows]
    return { before, after: this.state }
  }
}

const week = (mon: string, n: number, p: string) => Array.from({ length: n }, (_, d) => sess(`${p}${d}`, addDays(mon, d)))
const climb = (sessionId: string, grade: string, count = 1, attempts = 2) => ({ sessionId, grade, count, attempts, repeatCount: 0, repeatAttempts: 0 })

describe('climbing PR', () => {
  it('B1 first V5 send pays a PR when log_climbing has also written the max_v_grade row', () => {
    const sessions = [sess('a', '2026-12-01', 'climbing', '2026-12-01T23:30:00.000Z'), sess('b', '2026-12-08', 'climbing', '2026-12-08T23:30:00.000Z')]
    const climbs = [climb('a', 'V4'), climb('b', 'V5')]
    const seededPrs = [{ exerciseName: 'Climbing', kind: 'max_v_grade' as const, value: 4, weight: null, reps: null, date: '2026-12-08' }] // data/game.ts seeds the PREVIOUS value while the record's session exists
    expect(computeGame(inp({ sessions, climbs }, '2026-12-09')).metrics['pr.count']).toBe(1)
    expect(computeGame(inp({ sessions, climbs, seededPrs }, '2026-12-09')).metrics['pr.count']).toBe(1)
  })
})

describe('same-day home workout', () => {
  it('B2 a small home workout in the morning never lowers the day total', () => {
    const gym = sess('gym', '2026-12-28', 'strength', '2026-12-28T23:00:00.000Z')
    const home = sess('home', '2026-12-28', 'strength', '2026-12-28T13:00:00.000Z', 'Home workout')
    const g = sets('gym', 24)
    const xp = (i: GameInput) => { const s = computeGame(i); return s.totalXp - s.xpByCategory.achievement }
    const only = xp(inp({ sessions: [gym], sets: g }, '2026-12-28'))
    const both = xp(inp({ sessions: [home, gym], sets: [...sets('home', 3, 'Push-ups', null, 10), ...g] }, '2026-12-28'))
    expect(both).toBeGreaterThanOrEqual(only)
  })
})

describe('streak freezes', () => {
  // goal 3. Hit weeks of Nov 2, 9, 16; miss Nov 23.
  const base = [...week('2026-11-02', 3, 'a'), ...week('2026-11-09', 3, 'b'), ...week('2026-11-16', 3, 'c')]
  const freeze = (at: string): GameState => ({ ...emptyGameState(), purchases: [{ at, kind: 'streak_freeze', cost: 0 }] })
  it('B3 a streak shown as alive is still alive after hitting the goal', () => {
    const state = freeze('2026-12-02T15:00:00.000Z') // bought on Wednesday after the missed week
    const before = computeGame(inp({ sessions: base, state }, '2026-12-02')).weeklyStreak
    const after = computeGame(inp({ sessions: [...base, ...week('2026-12-02', 3, 'd')], state }, '2026-12-04')).weeklyStreak
    expect(before).toMatchObject({ alive: true, current: 3 })
    expect(after.current).toBeGreaterThanOrEqual(before.current)
  })
  it('B4 a freeze earned after another was used is banked (cap looks at freezes actually held)', () => {
    // 3 freezes bought up front (cap 3); one is consumed by the missed week of Nov 23.
    const state: GameState = { ...emptyGameState(), purchases: [0, 1, 2].map(k => ({ at: `2026-11-01T0${k}:00:00.000Z`, kind: 'streak_freeze' as const, cost: 0 })) }
    const sessions = [...base, ...week('2026-11-30', 3, 'd')]
    const used = computeGame(inp({ sessions, state }, '2026-12-03'))
    expect(used.weeklyStreak.current).toBe(4)
    expect(used.streakFreezes).toBe(2)
    // Then train until the next multiple-of-5 level, which grants a freeze.
    const more = Array.from({ length: 12 }, (_, k) => sess(`m${k}`, addDays('2026-12-07', k)))
    const all = [...sessions, ...more]
    const after = computeGame(inp({ sessions: all, sets: all.flatMap(s => sets(s.id, s.id[0] === 'm' ? 30 : 1)), state }, '2026-12-20'))
    const l0 = used.level.level
    const gained = Math.floor(after.level.level / 5) - Math.floor(l0 / 5)
    expect(gained).toBeGreaterThanOrEqual(1)
    expect(after.ledger.filter(e => e.currency === 'freeze' && e.source.startsWith('level:')).length).toBeGreaterThanOrEqual(1)
  })
  it('B5 the repair offer names the real streak when an earlier week was itself repaired', () => {
    // hit Oct 5, 12; miss 19; repair Oct 26 (4); hit Nov 2; miss Nov 9; hit Nov 16 -> offer.
    const s = [...week('2026-10-05', 3, 'a'), ...week('2026-10-12', 3, 'b'), ...week('2026-10-26', 4, 'c'), ...week('2026-11-02', 3, 'd')]
    expect(computeGame(inp({ sessions: s }, '2026-11-06')).weeklyStreak.current).toBe(4)
    const offered = computeGame(inp({ sessions: [...s, ...week('2026-11-16', 3, 'e')] }, '2026-11-19')).weeklyStreak
    const done = computeGame(inp({ sessions: [...s, ...week('2026-11-16', 4, 'e')] }, '2026-11-19')).weeklyStreak.current
    expect(offered.repairable?.streak ?? offered.current).toBe(done)
  })
})

describe('new game', () => {
  const started = (d: string): GameState => ({ ...emptyGameState(), gameStart: d })
  it('B6 cardio kinds from before the new game do not count toward its feats', () => {
    const acts = ['Running', 'Swimming', 'Cycling', 'Rowing', 'Hiking']
    const old = acts.map((_, k) => sess(`o${k}`, addDays('2026-11-02', k), 'cardio'))
    const sessions = [...old, sess('n', '2026-12-27', 'cardio')]
    const cardio = [...acts.map((activity, k) => ({ sessionId: `o${k}`, activity, durationMinutes: 20, distanceKm: 1 })), { sessionId: 'n', activity: 'Running', durationMinutes: 20, distanceKm: 1 }]
    const s = computeGame(inp({ sessions, cardio, state: started('2026-12-26') }, '2026-12-27'))
    expect(s.metrics['cardio.classes']).toBe(1)
  })
  it('B7 a wager can be placed in a new game on the day the old game had one', () => {
    const i = inp({ sessions: [] }, '2026-12-28')
    const sim = new Sim()
    const rich = { gp: 100 }
    sim.act({ ...i, now: '2026-12-28T10:00:00.000Z' }, { type: 'placeWager', stake: 5 }, rich)
    sim.act({ ...i, now: '2026-12-28T11:00:00.000Z' }, { type: 'startNewGame' })
    expect(sim.state.wagers).toEqual([])
    expect(() => sim.act({ ...i, now: '2026-12-28T12:00:00.000Z' }, { type: 'placeWager', stake: 5 }, rich)).not.toThrow()
  })
  it('B8 an action after New game counts even if this device clock is slightly behind', () => {
    const i = inp({ sessions: [sess('a', '2026-12-26')] }, '2026-12-26')
    const sim = new Sim()
    sim.act({ ...i, now: '2026-12-26T18:00:30.000Z' }, { type: 'startNewGame' })
    sim.act({ ...i, now: '2026-12-26T18:00:00.000Z' }, { type: 'arenaFight', count: 1 })
    expect(sim.state.arena.fights).toBe(1)
  })
  it('B9 the monthly challenge is reachable when a new game starts late in the month', () => {
    const s = computeGame(inp({ sessions: [], state: started('2026-12-30') }, '2026-12-30'))
    const maxPossible = 2 * 2 // two days left, at most two counted sessions a day
    expect(s.monthly.goal).toBeLessThanOrEqual(maxPossible)
  })
})

describe('shop and loot', () => {
  it('B10 "open all" keeps the pity counter after the event log is reloaded', () => {
    let bad = 0, worst = ''
    for (let u = 0; u < 40; u++) {
      const sessions = Array.from({ length: 40 }, (_, k) => sess(`s${k}`, addDays('2026-10-01', k)))
      const i = { ...inp({ sessions, sets: sessions.flatMap(s => sets(s.id, 20)) }, '2026-12-01'), userId: `u${u}` }
      const sim = new Sim()
      sim.act(i, { type: 'openMany', max: 20 })
      const reduced = computeGame({ ...i, state: sim.reduced }).pity
      const folded = sim.snap(i).pity
      if (JSON.stringify(reduced) !== JSON.stringify(folded)) { bad++; worst ||= `${i.userId}: ${JSON.stringify(reduced)} -> ${JSON.stringify(folded)}` }
    }
    expect({ bad, worst }).toEqual({ bad: 0, worst: '' })
  })
  it('B11 buying never sells a different item than the one shown', () => {
    const i1 = inp({ sessions: [] }, '2026-12-27'), i2 = inp({ sessions: [] }, '2026-12-28', '2026-12-28T05:00:10.000Z')
    const shown = gearStock({ userId: 'u', date: '2026-12-27', rerolls: 0, ilvl: 1, discountPct: 0, bought: [], now: i1.now })[0]
    const buy = { type: 'buyGear' as const, index: 0, itemId: shown.item.id, price: shown.price }
    const sim = new Sim()
    expect(() => sim.act(i2, buy, { gp: 5000 })).toThrow(/shop has changed/)
    sim.act(i1, buy, { gp: 5000 })
    expect(sim.state.items[0].name).toBe(shown.item.name)
  })
  it('B12 a reroll paid after the local date went back (westward travel, clock fix) changes the stock', () => {
    const sim = new Sim()
    sim.act(inp({ sessions: [] }, '2026-12-28', '2026-12-28T10:00:00.000Z'), { type: 'rerollShop', payWith: 'gp' }, { gp: 500 })
    const back = inp({ sessions: [] }, '2026-12-27', '2026-12-28T10:30:00.000Z')
    sim.act(back, { type: 'rerollShop', payWith: 'gp' }, { gp: 500 })
    expect(sim.state.shop).toEqual(sim.reduced.shop)
  })
})

describe('energy', () => {
  it('B13 logging yesterday\'s workout late gives energy when the bank has room now', () => {
    const past = Array.from({ length: 5 }, (_, k) => sess(`p${k}`, addDays('2026-12-14', k)))
    const i = inp({ sessions: past }, '2026-12-28', '2026-12-28T14:00:00.000Z')
    const sim = new Sim()
    expect(sim.snap(i).arena.energy).toBe(50)
    sim.act(i, { type: 'arenaFight', count: 1 })
    while (sim.snap(i).arena.energy > 0) { i.now = new Date(Date.parse(i.now) + 1000).toISOString(); sim.act(i, { type: 'arenaFight' }) }
    const all = [...past, sess('late', '2026-12-27', 'strength', '2026-12-27T12:00:00.000Z')].map(s => (s.id === 'late' ? { ...s, savedAt: '2026-12-28T14:30:00.000Z' } : s))
    const j = inp({ sessions: all }, '2026-12-28', '2026-12-28T15:00:00.000Z')
    expect(sim.snap(j).arena.energy).toBe(10)
  })
})

describe('logging late', () => {
  it('B14 logging last week\'s forgotten workout does not swap this week\'s quests or take back XP', () => {
    let swapped = 0, lostXp = 0, n = 0
    for (let u = 0; u < 60; u++) {
      const s: GameInput['sessions'] = []
      for (let w = 0; w < 6; w++) for (let d = 0; d < 3; d++) s.push(sess(`h${w}${d}`, addDays('2027-01-04', w * 7 + d), d === 2 ? 'climbing' : 'strength'))
      s.push(sess('run1', '2027-02-04', 'cardio'))
      const cur = [sess('n0', '2027-02-15'), sess('n1', '2027-02-16', 'climbing'), sess('n2', '2027-02-17')]
      const late = { ...sess('late', '2027-02-14', 'cardio'), savedAt: '2027-02-17T12:00:00.000Z' }
      const mk = (ss: GameInput['sessions']) => ({ ...inp({ sessions: ss, climbs: ss.filter(x => x.discipline === 'climbing').map(x => climb(x.id, 'V4', 2, 8)), cardio: ss.filter(x => x.discipline === 'cardio').map(x => ({ sessionId: x.id, activity: 'Running', durationMinutes: 5, distanceKm: null })) }, '2027-02-18'), userId: `u${u}` })
      const a = computeGame(mk([...s, ...cur])), b = computeGame(mk([...s, late, ...cur]))
      n++
      const lost = a.weeklyQuests.filter(q => q.done && !b.weeklyQuests.some(x => x.key === q.key))
      if (lost.length) swapped++
      if (b.totalXp < a.totalXp) lostXp++
    }
    expect({ n, swapped, lostXp }).toEqual({ n, swapped: 0, lostXp: 0 })
  })
})

describe('wager', () => {
  it('B17 a returned stake is not "earned" GP: value and unlock of the GP feats agree', () => {
    // 3 sessions by Tuesday (two on Tuesday), wager on Wednesday -> void refund.
    const s = [sess('a', '2026-12-21'), sess('b', '2026-12-22'), sess('c', '2026-12-22', 'climbing', '2026-12-22T18:00:00.000Z')]
    const climbs = [climb('c', 'V1')]
    const none = computeGame(inp({ sessions: s, climbs }, '2026-12-24'))
    const state: GameState = { ...emptyGameState(), wagers: [{ week: '2026-12-21', stake: 200, at: '2026-12-23T10:00:00.000Z', date: '2026-12-23' }] }
    const v = computeGame(inp({ sessions: s, climbs, state }, '2026-12-24'))
    expect(v.gp).toBe(none.gp)
    const key = ACHIEVEMENTS.find(a => a.metric === 'gp.earned')!.key
    expect(v.achievements.find(a => a.def.key === key)!.value).toBe(none.achievements.find(a => a.def.key === key)!.value)
  })
})

describe('arena playback', () => {
  it('B18 nobody at 0 HP keeps fighting in the blow-by-blow record', () => {
    let zombies = 0, fights = 0, ex = ''
    for (let st = 1; st <= 60; st++) for (let k = 0; k < 200; k++) {
      const hero = heroCombat({ str: 14, dex: 13, con: 13, level: 2 + (st >> 2), gear: st })
      const r = simulateFight(hero, monsterFor(st), seededRng(`z:${st}:${k}`))
      fights++
      const mid = r.turns.slice(0, -1).find(t => t.monsterHp === 0 || t.heroHp === 0)
      if (mid) { zombies++; ex ||= `stage ${st} seed z:${st}:${k} win=${r.win}` }
    }
    expect({ zombies, fights, ex }).toEqual({ zombies: 0, fights, ex: '' })
  })
})

describe('found by fuzzing', () => {
  it('B19 climbing PRs do not depend on the row order inside a session', () => {
    const sessions = [sess('a', '2026-12-01', 'climbing'), sess('b', '2026-12-08', 'climbing')]
    const x = computeGame(inp({ sessions, climbs: [climb('a', 'V3'), climb('b', 'V4'), climb('b', 'V5')] }, '2026-12-09'))
    const y = computeGame(inp({ sessions, climbs: [climb('a', 'V3'), climb('b', 'V5'), climb('b', 'V4')] }, '2026-12-09'))
    expect(x.totalXp).toBe(y.totalXp)
  })
  it('B20 a freeze bought on Sunday evening New York time covers the week that just ended', () => {
    // Weeks of Nov 30, Dec 7 hit; Dec 14 to 20 missed; freeze bought Sunday Dec 20, 9 pm EST.
    const s = [...week('2026-11-30', 3, 'a'), ...week('2026-12-07', 3, 'b'), ...week('2026-12-21', 3, 'c')]
    const state = (at: string): GameState => ({ ...emptyGameState(), purchases: [{ at, kind: 'streak_freeze', cost: 0 }] })
    expect(computeGame(inp({ sessions: s, state: state('2026-12-20T22:00:00.000Z') }, '2026-12-24')).weeklyStreak.current).toBe(3) // 5 pm: works
    expect(computeGame(inp({ sessions: s, state: state('2026-12-21T02:00:00.000Z') }, '2026-12-24')).weeklyStreak.current).toBe(3) // 9 pm: lost
  })
})

describe('clock', () => {
  it('B22 a fight is not dropped when the device clock was corrected backwards by a few seconds', () => {
    const i = inp({ sessions: [sess('a', '2026-12-26')], sets: sets('a', 5) }, '2026-12-26')
    const sim = new Sim()
    sim.act({ ...i, now: '2026-12-26T18:00:30.000Z' }, { type: 'arenaFight', count: 1 })
    sim.act({ ...i, now: '2026-12-26T18:00:20.000Z' }, { type: 'arenaFight', count: 1 })
    expect(sim.state.arena.fights).toBe(2)
  })
})
