/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACHIEVEMENTS } from './achievements'
import { diffState, eventsForAction, foldEvents, type GameEvent } from './events'
import { applyGameAction } from './actions'
import { ARENA, monsterFor, runArena, simulateFight, heroCombat, energyBalance, zoneFor } from './arena'
import { bodyweightKey, cardioClass, holdKey, liftKey } from './classify'
import { hashString } from './rng'
import { computeGame } from './engine'
import { xpToNext } from './levels'
import { seededRng } from './rng'
import { RULESETS, RULESET_V1, rulesFor } from './rules'
import { emptyGameState, questTargetsFor, type GameInput, type GameSet } from './types'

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
    for (const [name, w, r] of [['Squat', 225 + i * 10, 5], ['Bench Press', 185 + i * 5, 5], ['Barbell Deadlift', 315 + i * 10, 3], ['Overhead Press', 115 + i * 5, 3], ['Pull-ups', 45, 3], ['Pull-ups', null, 12], ['Chin-ups', null, 12], ['Push-ups', null, 40], ['Parallel Bar Dips', null, 20], ['Parallel Bar Dips', 45, 5], ['Hanging Leg Raises', null, 15], ['Toe to Bars', null, 10], ['Hammer Curl', 30, 10]] as const) {
      sets.push(set(`st${i}`, name, w, r))
    }
    for (const [name, dur] of [['Plank', 120], ['Dead Hang', 60], ['Front Lever', 12], ['L-sit', 30], ['Handstand', 30]] as const) sets.push(set(`st${i}`, name, null, null, dur + i))
    sets.push(set(`st${i}`, 'Max Hang 20mm', 35, null, 8))
    sessions.push(sess(`cl${i}`, d, 'climbing'))
    climbs.push({ sessionId: `cl${i}`, grade: `V${Math.min(12, i + 2)}`, count: 12, attempts: 30, repeatCount: 0, repeatAttempts: 0 })
    climbs.push({ sessionId: `cl${i}`, grade: 'V3', count: 3, attempts: 4, repeatCount: 0, repeatAttempts: 0 })
    sessions.push(sess(`ca${i}`, d, 'cardio'))
    cardio.push({ sessionId: `ca${i}`, activity: ['Running', 'Swimming', 'Rowing', 'Cycling', 'Walking', 'Hiking'][i % 6], durationMinutes: 60, distanceKm: 12 })
  })
  climbs.push({ sessionId: 'cl7', grade: 'V17', count: 1, attempts: 1, repeatCount: 0, repeatAttempts: 0 })
  // Streak repair: hit the goal (3) in the week of Jan 3, miss Jan 10, then goal + 1 (4) from Jan 17.
  // The same early on (before any streak freeze can cover the miss), and one-off dates.
  for (const d of ['2027-05-03', '2027-05-04', '2027-05-05', '2027-05-17', '2027-05-18', '2027-05-19', '2027-05-20', '2028-02-14', '2027-03-14', '2028-01-03', '2028-01-04', '2028-01-05', '2028-01-17', '2028-01-18', '2028-01-19', '2028-01-20']) {
    sessions.push(sess(`r${d}`, d, 'strength'))
    sets.push(set(`r${d}`, 'Squat', 135, 5))
  }
  // Monthly challenge: 12 sessions in Feb 2028 (goal 3 x 4 weeks).
  for (let k = 1; k <= 12; k++) {
    const d = `2028-02-${String(k).padStart(2, '0')}`
    sessions.push(sess(`m${d}`, d, 'strength'))
    sets.push(set(`m${d}`, 'Squat', 135, 5))
  }
  sessions.push(sess('big', '2028-03-09', 'strength'))
  for (let k = 0; k < 41; k++) sets.push(set('big', 'Squat', 135, 5))
  sessions.push(sess('home', '2028-03-10', 'strength', 'Home workout'))
  sets.push(set('home', 'Push-ups', null, 20), set('home', 'Push-ups', null, 20), set('home', 'Push-ups', null, 20))
  const checkins = ['2028-03-06', '2028-03-07', '2028-03-08'].map(date => ({ date, steps: 12000, bodyWeight: 155 }))
  const questCompletions = ['2028-03-06', '2028-03-07', '2028-03-08'].flatMap(date => ['pushups', 'pullups'].map(questKey => ({ date, questKey, at: `${date}T20:00:00.000Z` })))
  return {
    userId: 'u', sessions, sets, climbs, cardio, checkins, questCompletions,
    state: { ...emptyGameState(), questTargetLog: [{ from: '2028-01-01', plan: { days: [0, 2], backup: 5 } }], bonus: { '2028-03-06': { key: 'b_walk', at: '2028-03-06T21:00:00.000Z', done: true } }, wagers: [{ week: '2028-01-17', stake: 10, at: '2028-01-17T00:00:00.000Z', date: '2028-01-17' }] },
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

  it('the clock never changes rewards already earned: a later "now" only adds, never alters, past entries', () => {
    const a = computeGame(richInput())
    const b = computeGame({ ...richInput(), today: '2031-06-01', now: '2031-06-01T00:00:00.000Z' })
    const cutoff = `${richInput().today}T00:00:00.000Z`
    const past = (x: typeof a) => x.ledger.filter(e => e.at < cutoff)
    expect(past(b)).toEqual(past(a))
    const unlockedBefore = (x: typeof a) => x.achievements.filter(t => t.unlockedAt && t.unlockedAt < cutoff).map(t => [t.def.key, t.unlockedAt])
    expect(unlockedBefore(b)).toEqual(unlockedBefore(a))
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

  it('any achievement added after the first release declares `since` (so additions never rewrite past rewards)', () => {
    const shipped = new Set<string>(JSON.parse(readFileSync(join(__dirname, 'achievementKeys.fixture.json'), 'utf8')))
    expect(ACHIEVEMENTS.filter(a => !shipped.has(a.key) && !a.since).map(a => a.key)).toEqual([])
  })

  it('an achievement with `since` unlocks on that date even if the criteria were met earlier', () => {
    const def = ACHIEVEMENTS.find(a => a.key === 'sessions.total:1')!
    const original = def.since
    ;(def as { since?: string }).since = '2028-03-01'
    try {
      const a = computeGame(richInput()).achievements.find(x => x.def.key === 'sessions.total:1')
      expect(a?.unlockedAt).toBe('2028-03-01T00:00:00.000Z')
    } finally { (def as { since?: string }).since = original }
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
        "freezeCap": 3,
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
          "rerollEvery": 5,
        },
        "monthly": {
          "chestFloor": "rare",
          "gp": 30,
          "weeksPerMonth": 4,
          "xp": 100,
        },
        "plausible": {
          "maxBodyWeight": 700,
          "maxGrade": 17,
          "maxHoldSeconds": 14400,
          "maxKm": 1000,
          "maxMinutes": 1440,
          "maxReps": 1000,
          "maxWeight": 1500,
          "minBodyWeight": 60,
        },
        "stepGoal": 10000,
        "wager": {
          "maxStake": 200,
          "payoutMultiplier": 2,
        },
        "weekly": {
          "cardioMinutesGoal": 60,
          "clearChestFloor": "uncommon",
          "clearsGoal": 3,
          "dailyQuestGoal": 10,
          "hardClimbAttemptsGoal": 15,
          "restDayGoal": 2,
          "rotating": 2,
          "sessionGoal": 3,
          "stepDaysGoal": 5,
          "varietyGoal": 2,
        },
        "xp": {
          "cardioMinuteCap": 120,
          "cardioPerMinute": 2,
          "climbAttempt": 3,
          "climbSend": 5,
          "climbingCap": 300,
          "comeback": 50,
          "comebackGapDays": 7,
          "critDay": 30,
          "dailyClear": 10,
          "freshStart": 15,
          "gradeFactors": [
            3,
            2,
            1,
            0.5,
          ],
          "homeSetCap": 20,
          "minutesPerKmFallback": 6,
          "pr": 20,
          "prCapPerDay": 3,
          "quest": 10,
          "repeatFactor": 0.3,
          "sameDaySessionFactors": [
            1,
            0.5,
            0.25,
            0,
          ],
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

describe('pinned primitives', () => {
  it('the RNG is pinned (changing it would change every unopened chest and shop)', () => {
    expect([hashString(''), hashString('u:chest:level:2'), Math.floor(seededRng('u:arena:0')() * 1e9)]).toEqual([1382371643, 1925164027, 809335024])
  })

  it('classification of real exercise names is pinned (a change re-scores history, so make it deliberately)', () => {
    const names = ['45° Leg Press', 'Ab Crunch Machine', 'Back Extension', 'Barbell Deadlift', 'Barbell Romanian Deadlift', 'Barbell Row', 'Bench Press', 'Cable Crunch', 'Chest-Supported Row', 'Chin-ups', 'Dead Hang', 'Front Lever Progression', 'Hand Plank', 'Hanging Leg Raises', 'Hexagon Deadlift', 'Incline Bench Press', 'Machine Chest Press', 'Machine Shoulder Press', 'Machine Squat Press', 'Max Hang 20mm', 'Overhead Press', 'Parallel Bar Dips', 'Pull-ups', 'Push-ups', 'Scapular Pull-ups', 'Shoulder Press', 'Squat', 'Toe to Bars']
    const out = Object.fromEntries(names.map(n => [n, liftKey(n) ?? bodyweightKey(n) ?? holdKey(n) ?? '-']))
    expect(out).toMatchInlineSnapshot(`
      {
        "45° Leg Press": "-",
        "Ab Crunch Machine": "-",
        "Back Extension": "-",
        "Barbell Deadlift": "deadlift",
        "Barbell Romanian Deadlift": "-",
        "Barbell Row": "-",
        "Bench Press": "bench",
        "Cable Crunch": "-",
        "Chest-Supported Row": "-",
        "Chin-ups": "chinups",
        "Dead Hang": "deadhang",
        "Front Lever Progression": "frontlever",
        "Hand Plank": "plank",
        "Hanging Leg Raises": "-",
        "Hexagon Deadlift": "-",
        "Incline Bench Press": "-",
        "Machine Chest Press": "-",
        "Machine Shoulder Press": "-",
        "Machine Squat Press": "-",
        "Max Hang 20mm": "-",
        "Overhead Press": "ohp",
        "Parallel Bar Dips": "dips",
        "Pull-ups": "pullups",
        "Push-ups": "pushups",
        "Scapular Pull-ups": "-",
        "Shoulder Press": "-",
        "Squat": "squat",
        "Toe to Bars": "-",
      }
    `)
    expect(['Running', 'Swimming', 'Rowing machine', 'Spin class', 'Hiking', 'Walk', 'Beep test', 'Yoga'].map(cardioClass)).toEqual(['run', 'swim', 'row', 'bike', 'hike', 'walk', 'run', 'other'])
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

  it('falls back a stage after losses, but never past a beaten boss, where it rests', () => {
    // Hopeless at 205: two losses per stage down to 201 (just after boss 200), then three and stop.
    const run = runArena({ userId: 'u', arena: { stage: 205, progress: 0, fights: 0, maxStage: 205, claims: [] }, hero, energy: 50, at: 't' })
    expect(run.claim.stageAfter).toBe(201)
    expect(run.claim.fights).toBe(4 * ARENA.fallAfterLosses + ARENA.retreatAfterLosses)
    expect(run.log.filter(l => l.fell)).toHaveLength(4)
  })

  it('one loss to a boss falls back one stage, a few wins short of a rematch', () => {
    const run = runArena({ userId: 'u', arena: { stage: 200, progress: 0, fights: 0, maxStage: 200, claims: [] }, hero, energy: 1, at: 't' })
    expect(run.claim).toMatchObject({ stageAfter: 199, progressAfter: ARENA.winsPerStage - ARENA.winsToRetryBoss, losses: 1 })
  })

  it('every logged session makes the hero stronger', () => {
    const p = { str: 14, dex: 13, con: 12, level: 5, gear: 10 }
    const t = { strength: 20, climbing: 20, sessions: 40, quests: 30 }
    const base = heroCombat({ ...p, training: t })
    expect(heroCombat({ ...p, training: { ...t, strength: 21, sessions: 41 } }).atk).toBeGreaterThan(base.atk)
    expect(heroCombat({ ...p, training: { ...t, climbing: 21, sessions: 41 } }).atk).toBeGreaterThan(base.atk)
  })

  it('zones never run out: stages past the last authored zone get generated zones', () => {
    expect(zoneFor(55).name).toBe('The Summit')
    expect(zoneFor(61).name).toBe('Ascension I')
    expect(zoneFor(75).name).toBe('Ascension II')
    expect(monsterFor(1000).name.length).toBeGreaterThan(0)
  })

  it('a stored claim replays to the same result', () => {
    const arena = { stage: 3, progress: 2, fights: 17, maxStage: 3, claims: [] }
    const run = runArena({ userId: 'u', arena, hero, energy: 40, at: 't' })
    const again = runArena({ userId: 'u', arena, hero: run.claim.hero ?? hero, energy: run.claim.fights, at: 't' })
    expect(again.claim).toEqual(run.claim)
  })

  it('energy comes only from training and banks up to the cap', () => {
    const earn = Array.from({ length: 20 }, (_, i) => ({ at: `2026-01-${String(i + 1).padStart(2, '0')}`, amount: 10, cap: 50 }))
    expect(energyBalance(earn, []).available).toBe(50)
    expect(energyBalance(earn, [{ at: '2026-01-25', fights: 30, fromFight: 0, wins: 30, losses: 0, gp: 0, stageBefore: 1, stageAfter: 31, progressAfter: 0, bosses: [] }]).available).toBe(20)
    expect(energyBalance([], []).available).toBe(0)
  })

  it('arenaFight spends energy, stores the result and awards boss chests', () => {
    const inp = richInput()
    const ctx = () => ({ userId: 'u', now: inp.now, today: inp.today, snapshot: computeGame({ ...inp, state }) })
    let state = emptyGameState()
    const energy = ctx().snapshot.arena.energy
    expect(energy).toBe(rulesFor(inp.today).energy.cap)
    state = applyGameAction(state, { type: 'arenaFight' }, ctx())
    const after = ctx().snapshot
    expect(state.arena.fights).toBeGreaterThan(0)
    expect(after.arena.energy).toBe(energy - state.arena.claims[0].fights)
    for (const b of state.arena.claims[0].bosses) expect(after.chests.some(c => c.key === `arena:boss:${b}`)).toBe(true)
  })
})

describe('event log', () => {
  it('folding the logged deltas reproduces the reducer state for every kind of action', () => {
    const inp = richInput()
    let state = emptyGameState()
    let events: GameEvent[] = []
    let clock = Date.UTC(2028, 2, 12, 12)
    const step = (action: Parameters<typeof applyGameAction>[1]) => {
      const now = new Date(clock += 1000).toISOString()
      const snapshot = computeGame({ ...inp, state, now })
      const next = applyGameAction(state, action, { userId: 'u', now, today: inp.today, snapshot })
      events = [...events, ...eventsForAction(diffState(state, next), now, `b${events.length}`)]
      state = next
      expect(foldEvents(events)).toEqual(state)
    }
    const chests = computeGame({ ...inp, state }).unopenedChests
    step({ type: 'openChest', chestKey: chests[0].key })
    step({ type: 'openChest', chestKey: chests[1].key })
    step({ type: 'equip', itemId: state.items[0].id })
    step({ type: 'equip', itemId: state.items[1].id })
    step({ type: 'enchant', itemId: state.items[0].id })
    step({ type: 'reforge', itemId: state.items[1].id })
    step({ type: 'buyConsumable', kind: 'reroll_token' })
    step({ type: 'rerollShop', payWith: 'gp' })
    step({ type: 'buyGear', index: 0 })
    step({ type: 'setQuestTargets', pushups: { sets: 3, reps: 21 }, pullups: { sets: 3, reps: 6 } })
    step({ type: 'setQuestTargets', pushups: { sets: 3, reps: 22 }, pullups: { sets: 3, reps: 6 } })
    step({ type: 'arenaFight' })
    const eqSlot = Object.entries(computeGame({ ...inp, state, now: '2030-01-01T00:00:00.000Z' }).equipped).find(([, i]) => i?.id === state.items[0].id)?.[0]
    if (eqSlot) step({ type: 'unequip', slot: eqSlot as 'head' })
    step({ type: 'sell', itemId: state.items[0].id })
    step({ type: 'openChest', chestKey: chests[2].key })
    step({ type: 'sellMany', maxRarity: 'legendary' })
    step({ type: 'unequip', slot: Object.keys(computeGame({ ...inp, state, now: '2030-01-01T00:00:00.000Z' }).equipped)[0] as 'head' })
  })

  it('wagers get a per-week id so a second wager the same week collides', () => {
    const evs = eventsForAction([{ t: 'wager', wager: { week: '2028-01-17', stake: 5, at: 'a', date: '2028-01-17' } }], 'a', 'batch')
    expect(evs[0].id).toBe('wager:2028-01-17:2028-01-17')
  })

  it('chest opens get deterministic ids so a second device collides instead of double-opening', () => {
    const evs = eventsForAction([{ t: 'opened', key: 'level:2', opened: {} as never }, { t: 'purchase', p: { at: 'a', kind: 'chest', cost: 1 } }], 'a', 'batch')
    expect(evs.map(e => e.id)).toEqual(['open:level:2', 'batch:001'])
  })

  it('skips malformed rows instead of throwing', () => {
    const bad = [{ id: '1', at: 'a', delta: null }, { id: '2', at: 'b', delta: { t: 'nope' } }] as unknown as GameEvent[]
    expect(foldEvents(bad)).toEqual(emptyGameState())
  })
})
