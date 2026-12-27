import { describe, expect, it } from 'vitest'
import { buildExerciseHistory, applyAutofill, buildTodayExerciseIdMap } from './exerciseHistory'

const rows = [
  // session B (newer) — 2 working sets + 1 warmup
  { session_id: 'sB', date: '2026-07-20', set_number: 1, weight: 45, reps: 5, duration_seconds: null, is_warmup: true },
  { session_id: 'sB', date: '2026-07-20', set_number: 2, weight: 135, reps: 5, duration_seconds: null, is_warmup: false },
  { session_id: 'sB', date: '2026-07-20', set_number: 3, weight: 155, reps: 3, duration_seconds: null, is_warmup: false },
  // session A (older) — 1 working set
  { session_id: 'sA', date: '2026-07-13', set_number: 1, weight: 125, reps: 5, duration_seconds: null, is_warmup: false },
]

describe('buildExerciseHistory', () => {
  it('groups by session, newest-first, e1RM+volume over non-warmup, warmup listed but not counted', () => {
    const out = buildExerciseHistory(rows)
    expect(out.map(s => s.sessionId)).toEqual(['sB', 'sA']) // newest first
    expect(out[0].sets).toHaveLength(3) // warmup still listed
    expect(out[0].volume).toBe(135 * 5 + 155 * 3) // warmup excluded
    expect(out[0].e1rm).toBeGreaterThan(155) // epley top set, > raw top weight
    expect(out[1].volume).toBe(125 * 5)
  })
  it('carries duration_seconds through to the session sets', () => {
    const timed = [
      { session_id: 's1', date: '2026-07-20', set_number: 1, weight: null, reps: null, duration_seconds: 12, is_warmup: false },
      { session_id: 's1', date: '2026-07-20', set_number: 2, weight: null, reps: null, duration_seconds: 10, is_warmup: false },
    ]
    expect(buildExerciseHistory(timed)[0].sets.map(s => s.durationSeconds)).toEqual([12, 10])
  })
  it('caps at 10 sessions', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({
      session_id: `s${i}`, date: `2026-07-${String(i + 1).padStart(2, '0')}`, set_number: 1, weight: 100, reps: 5, duration_seconds: null, is_warmup: false,
    }))
    expect(buildExerciseHistory(many)).toHaveLength(10)
  })
})

describe('applyAutofill (per-set: weight, reps, duration; fills empties only)', () => {
  const last = { Curl: [{ weight: 30, reps: 12, durationSeconds: null }, { weight: 30, reps: 10, durationSeconds: null }] }
  it('fills weight for no-prescribed-weight sets by set index; never overrides a real weight', () => {
    const rx = [
      { exerciseName: 'Squat', sets: [{ weight: 135, reps: 5 }, { weight: 135, reps: 5 }] }, // prescribed → untouched
      { exerciseName: 'Curl', sets: [{ weight: undefined, reps: 12 }, { weight: 0, reps: 10 }, { weight: undefined, reps: 10 }] },
    ] as never
    const out = applyAutofill(rx, last) as never as { exerciseName: string; sets: { weight?: number; reps: number }[] }[]
    expect(out[0].sets.map(s => s.weight)).toEqual([135, 135]) // program weight authoritative
    expect(out[1].sets[0].weight).toBe(30) // undefined → filled from last set 1
    expect(out[1].sets[1].weight).toBe(30) // 0 → filled from last set 2
    expect(out[1].sets[2].weight).toBeUndefined() // today has more sets than last → blank
    expect(out[1].sets[0].reps).toBe(12) // prescribed reps target unchanged
  })
  it('carries a timed set\'s duration from last session, overriding the prescribed hold', () => {
    const lastTimed = { 'Front Lever': [
      { weight: null, reps: null, durationSeconds: 12 },
      { weight: null, reps: null, durationSeconds: 9 },
      { weight: null, reps: null, durationSeconds: 15 },
    ] }
    const rx = [
      { exerciseName: 'Front Lever', sets: [{ durationSeconds: undefined }, { durationSeconds: 0 }, { durationSeconds: 8 }] },
    ] as never
    const out = applyAutofill(rx, lastTimed) as never as { sets: { durationSeconds?: number }[] }[]
    expect(out[0].sets[0].durationSeconds).toBe(12) // undefined → carried
    expect(out[0].sets[1].durationSeconds).toBe(9)  // 0 → carried
    expect(out[0].sets[2].durationSeconds).toBe(15) // last actual overrides prescribed 8
  })
  it('carries a bodyweight set\'s reps from last session, overriding the prescribed rep target', () => {
    const lastBw = { 'Pull-up': [{ weight: null, reps: 11, durationSeconds: null }, { weight: null, reps: 9, durationSeconds: null }] }
    const rx = [{ exerciseName: 'Pull-up', sets: [{ weight: undefined, reps: 8 }, { weight: undefined, reps: 8 }] }] as never
    const out = applyAutofill(rx, lastBw) as never as { sets: { reps?: number }[] }[]
    expect(out[0].sets[0].reps).toBe(11) // last actual reps win over prescribed 8
    expect(out[0].sets[1].reps).toBe(9)
  })
  it('does NOT override a weighted exercise\'s prescribed reps (reps-fill is bodyweight-only)', () => {
    const lastWeighted = { Bench: [{ weight: 100, reps: 10, durationSeconds: null }] }
    const rx = [{ exerciseName: 'Bench', sets: [{ weight: 135, reps: 5 }] }] as never
    const out = applyAutofill(rx, lastWeighted) as never as { sets: { weight?: number; reps?: number }[] }[]
    expect(out[0].sets[0].reps).toBe(5) // prescribed reps stay the target for a weighted lift
    expect(out[0].sets[0].weight).toBe(135)
  })
  it('no-op when exercise has no last data', () => {
    const rx = [{ exerciseName: 'Dip', sets: [{ weight: undefined, reps: 8 }] }] as never
    expect((applyAutofill(rx, {}) as never as { sets: { weight?: number }[] }[])[0].sets[0].weight).toBeUndefined()
  })
  it('never overrides a real prescribed weight, but still fills a sibling no-weight set', () => {
    const lastWithData = { Bench: [{ weight: 95, reps: 8, durationSeconds: null }, { weight: 95, reps: 8, durationSeconds: null }] }
    const rx = [
      { exerciseName: 'Bench', sets: [{ weight: 135, reps: 5 }, { weight: undefined, reps: 5 }] },
    ] as never
    const out = applyAutofill(rx, lastWithData) as never as { sets: { weight?: number }[] }[]
    expect(out[0].sets[0].weight).toBe(135) // real prescribed weight — not overridden
    expect(out[0].sets[1].weight).toBe(95) // sibling no-weight set — filled
  })
})

describe('applyAutofill with the same exercise twice in a day', () => {
  const plan = [
    { exerciseName: 'Bench Press', sets: [{ weight: 120, reps: 5 }, { weight: 140, reps: 3 }, { weight: 155, reps: 1 }] },
    { exerciseName: 'Bench Press', sets: [{ reps: 10 }, { reps: 10 }, { reps: 10 }] },
  ]
  const done = (weights: number[]) => ({ 'Bench Press': weights.map((weight) => ({ weight, reps: 10, durationSeconds: null })) })
  it.each([[[115, 135, 155, 110, 110, 110]], [[120, 140, 160, 160, 110, 110, 110]]])('fills the back-off sets from the back-off sets: %j', (weights) => {
    const [top, backOff] = applyAutofill(plan, done(weights))
    expect(top.sets.map((s) => s.weight)).toEqual([120, 140, 155])
    expect(backOff.sets.map((s) => s.weight)).toEqual([110, 110, 110])
  })
})

describe('buildTodayExerciseIdMap', () => {
  it("maps today's program-day exercise names to ids (not other days)", () => {
    const bundle = {
      cursor: { dayIndex: 0 },
      days: [{ id: 'day-0' }, { id: 'day-1' }],
      programExercises: [
        { program_day_id: 'day-0', exercise_id: 'ex-squat' },
        { program_day_id: 'day-1', exercise_id: 'ex-bench' }, // other day — excluded
      ],
      exercisesById: { 'ex-squat': { name: 'Squat' }, 'ex-bench': { name: 'Bench Press' } },
    } as never
    expect(buildTodayExerciseIdMap(bundle)).toEqual({ Squat: 'ex-squat' })
  })
})
