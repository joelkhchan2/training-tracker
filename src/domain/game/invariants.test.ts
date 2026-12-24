/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACHIEVEMENTS } from './achievements'
import { applyGameAction } from './actions'
import { ARENA, monsterFor, runArena, simulateFight, heroCombat, energyBalance } from './arena'
import { computeGame } from './engine'
import { xpToNext } from './levels'
import { seededRng } from './rng'
import { RULESETS, RULESET_V1, rulesFor } from './rules'
import { coerceGameState, emptyGameState, questTargetsFor, type GameInput, type GameSet } from './types'

// ---------------------------------------------------------------- rich fixture

const sess = (id: string, date: string, discipline: string, sessionType: string | null = null) =>
  ({ id, discipline, date, at: `${date}T10:00:00.000Z`, sessionType, bodyWeight: 155, durationMinutes: null })
const set = (sessionId: string, exerciseName: string, weight: number | null, reps: number | null, durationSeconds: number | null = null): GameSet =>
  ({ sessionId, exerciseName, weight, reps, durationSeconds, isWarmup: false })

/** Exercises every achievement metric the engine can produce. */
function richInput(): GameInput {
  const sessions: GameInput['sessions'] = []
  const sets: GameSet[] = []
  const climbs: GameInput['climbs'] = []
  const cardio: GameInput['cardio'] = []
  const dates = ['2027-12-25', '2028-01-01', '2027-10-31', '2028-02-29', '2027-08-13', '2028-03-06', '2028-03-07', '2028-03-08']
  dates.forEach((d, i) => {
    sessions.push(sess(`st${i}`, d, 'strength'))
    for (const [name, w, r] of [['Squat', 225 + i * 10, 5], ['Bench Press', 185 + i * 5, 5], ['Barbell Deadlift', 315 + i * 10, 3], ['Overhead Press', 115 + i * 5, 3], ['Pull-ups', 45, 3], ['Pull-ups', null, 12], ['Chin-ups', null, 12], ['Push-ups', null, 40], ['Parallel Bar Dips', null, 20]] as const) {
      sets.push(set(`st${i}`, name, w, r))
    }
    for (const [name, dur] of [['Plank', 120], ['Dead Hang', 60], ['Front Lever', 12], ['L-sit', 30], ['Handstand', 30]] as const) sets.push(set(`st${i}`, name, null, null, dur + i))
    sessions.push(sess(`cl${i}`, d, 'climbing'))
    climbs.push({ sessionId: `cl${i}`, grade: `V${Math.min(12, i + 2)}`, count: 12, attempts: 30, repeatCount: 0, repeatAttempts: 0 })
    sessions.push(sess(`ca${i}`, d, 'cardio'))
    cardio.push({ sessionId: `ca${i}`, activity: ['Running', 'Swimming', 'Rowing', 'Cycling', 'Walking', 'Hiking'][i % 6], durationMinutes: 60, distanceKm: 12 })
  })
  sessions.push(sess('big', '2028-03-09', 'strength'))
  for (let k = 0; k < 41; k++) sets.push(set('big', 'Squat', 135, 5))
  sessions.push(sess('home', '2028-03-10', 'strength', 'Home workout'))
  sets.push(set('home', 'Push-ups', null, 20), set('home', 'Push-ups', null, 20), set('home', 'Push-ups', null, 20))
  const checkins = ['2028-03-06', '2028-03-07', '2028-03-08'].map(date => ({ date, steps: 12000, bodyWeight: 155 }))
  const questCompletions = ['2028-03-06', '2028-03-07', '2028-03-08'].flatMap(date => ['pushups', 'pullups'].map(questKey => ({ date, questKey, at: `${date}T20:00:00.000Z` })))
  return {
    userId: 'u', sessions, sets, climbs, cardio, checkins, questCompletions, state: emptyGameState(),
    seededPrs: [{ exerciseName: 'Squat', kind: 'e1rm', value: 365, weight: 365, reps: 1, date: '2024-11-26' }],
    today: '2028-03-12', now: '2028-03-12T12:00:00.000Z',
  }
}

function shuffle<T>(xs: T[], seed: string): T[] {
  const rng = seededRng(seed)
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

// ---------------------------------------------------------------- invariants

describe('engine invariants', () => {
  it('is pure: the same input gives the same snapshot', () => {
    expect(computeGame(richInput())).toEqual(computeGame(richInput()))
  })

  it('is order-independent: shuffled input rows give the same snapshot', () => {
    const a = richInput()
    const b = { ...a, sessions: shuffle(a.sessions, 's'), sets: shuffle(a.sets, 't'), climbs: shuffle(a.climbs, 'c'), cardio: shuffle(a.cardio, 'k'), checkins: shuffle(a.checkins, 'h'), questCompletions: shuffle(a.questCompletions, 'q'), seededPrs: shuffle(a.seededPrs, 'p') }
    expect(computeGame(b)).toEqual(computeGame(a))
  })

  it('rewards do not depend on the clock: a later "now" changes no XP, GP or unlocks', () => {
    const a = computeGame(richInput())
    const b = computeGame({ ...richInput(), today: '2031-06-01', now: '2031-06-01T00:00:00.000Z' })
    expect(b.totalXp).toBe(a.totalXp)
    expect(b.gpEarned).toBe(a.gpEarned)
    expect(b.achievements.map(x => x.unlockedAt)).toEqual(a.achievements.map(x => x.unlockedAt))
  })

  it('every non-meta achievement metric is produced by the engine (catalog and engine cannot drift)', () => {
    const snap = computeGame(richInput())
    const missing = [...new Set(ACHIEVEMENTS.filter(d => !d.meta).map(d => d.metric))].filter(m => !(snap.metrics[m] > 0))
    expect(missing).toEqual([])
  })

  it('every meta achievement metric has a timeline', () => {
    const snap = computeGame(richInput())
    const metaMetrics = [...new Set(ACHIEVEMENTS.filter(d => d.meta).map(d => d.metric))]
    for (const m of metaMetrics) expect(snap.achievements.some(a => a.def.metric === m)).toBe(true)
  })

  it('never drops an achievement key that has shipped (keys back chest ids and unlock history)', () => {
    const shipped: string[] = JSON.parse(readFileSync(join(__dirname, 'achievementKeys.fixture.json'), 'utf8'))
    const keys = new Set(ACHIEVEMENTS.map(a => a.key))
    expect(shipped.filter(k => !keys.has(k))).toEqual([])
  })

  it('balances fold from the ledger', () => {
    const snap = computeGame(richInput())
    const sum = (c: string) => snap.ledger.filter(e => e.currency === c).reduce((s, e) => s + e.amount, 0)
    expect(snap.gp).toBe(sum('gp'))
    expect(snap.rerollTokens).toBe(sum('reroll'))
    expect(snap.enchantScrolls).toBe(sum('scroll'))
  })
})

describe('pinned rules', () => {
  it('RULESET_V1 is never edited in place (append a new ruleset instead)', () => {
    expect(RULESET_V1).toMatchInlineSnapshot(`
      {
        "achievement": {
          "common": {
            "chestFloor": null,
            "freeze": 0,
            "gp": 2,
            "reroll": 0,
            "scroll": 0,
            "xp": 5,
          },
          "epic": {
            "chestFloor": "rare",
            "freeze": 0,
            "gp": 25,
            "reroll": 1,
            "scroll": 1,
            "xp": 50,
          },
          "legendary": {
            "chestFloor": "epic",
            "freeze": 1,
            "gp": 50,
            "reroll": 1,
            "scroll": 1,
            "xp": 100,
          },
          "rare": {
            "chestFloor": "uncommon",
            "freeze": 0,
            "gp": 10,
            "reroll": 0,
            "scroll": 0,
            "xp": 25,
          },
          "uncommon": {
            "chestFloor": null,
            "freeze": 0,
            "gp": 5,
            "reroll": 0,
            "scroll": 0,
            "xp": 10,
          },
        },
        "effectiveFrom": "0000-01-01",
        "energy": {
          "cap": 50,
          "perQuest": 2,
          "perSession": 10,
        },
        "gp": {
          "dailyClear": 5,
          "levelUpBase": 20,
          "levelUpPerLevel": 1,
          "pr": 5,
          "quest": 3,
          "session": 10,
          "weeklyQuest": 15,
        },
        "id": "v1",
        "levelUp": {
          "freezeEvery": 5,
          "rareChestEvery": 10,
          "rerollEvery": 2,
        },
        "weekly": {
          "clearChestFloor": "uncommon",
          "dailyQuestGoal": 10,
          "sessionGoal": 3,
          "varietyGoal": 2,
        },
        "xp": {
          "cardioMinuteCap": 120,
          "cardioPerMinute": 2,
          "climbAttempt": 3,
          "climbSend": 5,
          "climbingCap": 300,
          "critDay": 30,
          "dailyClear": 10,
          "gradeFactors": [
            3,
            2,
            1,
            0.5,
          ],
          "homeSetCap": 10,
          "minutesPerKmFallback": 6,
          "pr": 20,
          "prCapPerSession": 3,
          "quest": 10,
          "repeatFactor": 0.3,
          "sessionBonus": 25,
          "strengthPerSet": 10,
          "strengthSetCap": 30,
          "weeklyQuest": 50,
        },
      }
    `)
  })

  it('rulesets are in effectiveFrom order with unique ids, and the first starts at the beginning', () => {
    expect(RULESETS[0].effectiveFrom).toBe('0000-01-01')
    expect(new Set(RULESETS.map(r => r.id)).size).toBe(RULESETS.length)
    for (let i = 1; i < RULESETS.length; i++) expect(RULESETS[i].effectiveFrom > RULESETS[i - 1].effectiveFrom).toBe(true)
    expect(rulesFor('2026-12-24').id).toBe(RULESETS[RULESETS.length - 1].effectiveFrom <= '2026-12-24' ? RULESETS[RULESETS.length - 1].id : 'v1')
  })

  it('the level curve is pinned', () => {
    expect([1, 10, 19, 20, 25, 29, 30, 99].map(xpToNext)).toEqual([100, 1000, 1900, 2090, 3366, 4928, 4928, 4928])
  })
})

describe('quest target history', () => {
  it('new targets apply from their date, so past days keep their result', () => {
    const base = richInput()
    const before = computeGame(base)
    const state = { ...emptyGameState(), questTargetLog: [{ from: '2028-03-11', pushups: { sets: 3, reps: 100 }, pullups: { sets: 3, reps: 100 } }] }
    const after = computeGame({ ...base, state })
    expect(after.metrics['quests.completed']).toBe(before.metrics['quests.completed'])
    expect(questTargetsFor(state.questTargetLog, '2028-03-10').pushups.reps).toBe(15)
    expect(questTargetsFor(state.questTargetLog, '2028-03-11').pushups.reps).toBe(100)
  })

  it('migrates a legacy single questTargets document', () => {
    const s = coerceGameState({ v: 1, questTargets: { pushups: { sets: 3, reps: 21 }, pullups: { sets: 3, reps: 6 } } })
    expect(questTargetsFor(s.questTargetLog, '2026-01-01').pushups.reps).toBe(21)
  })

  it('auto-detects across two sessions on the same day', () => {
    const base = { ...richInput(), sessions: [sess('a', '2028-03-12', 'strength', 'Home workout'), sess('b', '2028-03-12', 'strength', 'Home workout')], sets: [set('a', 'Push-ups', null, 15), set('b', 'Push-ups', null, 15), set('b', 'Push-ups', null, 15)], questCompletions: [], checkins: [] }
    const q = computeGame({ ...base, sessions: [{ ...base.sessions[0], at: '2028-03-12T08:00:00.000Z' }, { ...base.sessions[1], at: '2028-03-12T18:00:00.000Z' }] }).dailyQuests.find(d => d.key === 'pushups')
    expect(q?.done).toBe(true)
  })
})

describe('arena', () => {
  const hero = heroCombat({ str: 13, dex: 13, con: 13, level: 24, gear: 0 })

  it('fights are deterministic per seed', () => {
    const m = monsterFor(7)
    expect(simulateFight(hero, m, seededRng('x'))).toEqual(simulateFight(hero, m, seededRng('x')))
  })

  it('monsters scale and bosses are tougher', () => {
    expect(monsterFor(11).hp).toBeGreaterThan(monsterFor(9).hp)
    expect(monsterFor(10).boss).toBe(true)
    expect(monsterFor(10).hp).toBeGreaterThan(monsterFor(9).hp * 1.2)
  })

  it('a stronger real-life hero gets further with the same energy', () => {
    const weak = runArena({ userId: 'u', arena: emptyGameState().arena, hero: heroCombat({ str: 10, dex: 10, con: 10, level: 24, gear: 0 }), energy: 200, at: 't' })
    const strong = runArena({ userId: 'u', arena: emptyGameState().arena, hero: heroCombat({ str: 16, dex: 16, con: 16, level: 24, gear: 0 }), energy: 200, at: 't' })
    expect(strong.claim.stageAfter).toBeGreaterThan(weak.claim.stageAfter)
  })

  it('retreats after repeated losses and keeps the rest of the energy', () => {
    const run = runArena({ userId: 'u', arena: { stage: 200, progress: 0, fights: 0, maxStage: 200, claims: [] }, hero, energy: 50, at: 't' })
    expect(run.claim.fights).toBe(ARENA.retreatAfterLosses)
  })

  it('a stored claim replays to the same result', () => {
    const arena = { stage: 3, progress: 2, fights: 17, maxStage: 3, claims: [] }
    const run = runArena({ userId: 'u', arena, hero, energy: 40, at: 't' })
    const again = runArena({ userId: 'u', arena, hero: run.claim.hero ?? hero, energy: run.claim.fights, at: 't' })
    expect(again.claim).toEqual(run.claim)
  })

  it('energy comes only from training and banks up to the cap', () => {
    const earn = Array.from({ length: 20 }, (_, i) => ({ at: `2026-01-${String(i + 1).padStart(2, '0')}`, amount: 10 }))
    expect(energyBalance(earn, [], 50).available).toBe(50)
    expect(energyBalance(earn, [{ at: '2026-01-25', fights: 30, fromFight: 0, wins: 30, losses: 0, gp: 0, stageBefore: 1, stageAfter: 31, progressAfter: 0, bosses: [] }], 50).available).toBe(20)
    expect(energyBalance([], [], 50).available).toBe(0)
  })

  it('arenaFight spends energy, stores the result and awards boss chests', () => {
    const inp = richInput()
    const ctx = () => ({ userId: 'u', now: inp.now, today: inp.today, snapshot: computeGame({ ...inp, state }) })
    let state = emptyGameState()
    const energy = ctx().snapshot.arena.energy
    expect(energy).toBe(RULESET_V1.energy.cap)
    state = applyGameAction(state, { type: 'arenaFight' }, ctx())
    const after = ctx().snapshot
    expect(state.arena.fights).toBeGreaterThan(0)
    expect(after.arena.energy).toBe(energy - state.arena.claims[0].fights)
    for (const b of state.arena.claims[0].bosses) expect(after.chests.some(c => c.key === `arena:boss:${b}`)).toBe(true)
  })
})
