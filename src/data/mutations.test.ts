import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinearProgressionConfig, Program } from '../domain'
import { buildProgressionUpdates, buildSavePlan, buildTrainingMaxUpdates, planTrainingMaxBump, useSaveWorkout } from './mutations'
import type { ProgressionExerciseInput, WorkingWeights } from './mutations'

// Percentage (5/3/1-style) program with a cycle_tm_bump rule and a single 1-week day, so a
// save at cursor day 0 completes the cycle deterministically (advanceCursor rolls cycle).
const PERCENT_PROGRAM: Program = {
  name: '531-ish',
  discipline: 'strength',
  progressionRule: { type: 'cycle_tm_bump', bumps: { squat: 10, benchPress: 5 } },
  days: [
    {
      name: 'A',
      exercises: [
        { exerciseName: 'Squat', tmKey: 'squat', order: 0, scheme: { type: 'percentage', tmKey: 'squat', weeks: [{ sets: [{ pct: 0.65, reps: 5 }] }] } },
      ],
    },
  ],
}

// Minimal 2-day, 1-week (fixed scheme) program: no percentage scheme, so
// programWeekCount defaults to 1 and cursor math is deterministic.
const TWO_DAY_PROGRAM: Program = {
  name: 'test',
  discipline: 'strength',
  days: [
    { name: 'A', exercises: [{ exerciseName: 'Squat', order: 0, scheme: { type: 'fixed', sets: [{ reps: 5 }] } }] },
    { name: 'B', exercises: [{ exerciseName: 'Bench Press', order: 0, scheme: { type: 'fixed', sets: [{ reps: 5 }] } }] },
  ],
}

describe('buildSavePlan', () => {
  it('advances within the cycle without completing it', () => {
    const plan = buildSavePlan(TWO_DAY_PROGRAM, { dayIndex: 0, week: 1, cycle: 1 })
    expect(plan).toEqual({
      nextCursor: { dayIndex: 1, week: 1, cycle: 1 },
      cycleComplete: false,
      lastAdvanceKey: '1-1-1',
    })
  })

  it('rolls the cycle after the last day of the last week', () => {
    const plan = buildSavePlan(TWO_DAY_PROGRAM, { dayIndex: 1, week: 1, cycle: 1 })
    expect(plan).toEqual({
      nextCursor: { dayIndex: 0, week: 1, cycle: 2 },
      cycleComplete: true,
      lastAdvanceKey: '2-1-0',
    })
  })
})

describe('buildTrainingMaxUpdates', () => {
  it('applies a cycle_tm_bump to the existing maxes, as absolute values carrying prev_value', () => {
    const updates = buildTrainingMaxUpdates(PERCENT_PROGRAM, { squat: 200, benchPress: 100 })
    expect(updates).toEqual([
      { key: 'squat', value: 210, prev_value: 200 },
      { key: 'benchPress', value: 105, prev_value: 100 },
    ])
  })

  it('skips a bump key the user never set a max for (no prev value to bump from)', () => {
    const updates = buildTrainingMaxUpdates(PERCENT_PROGRAM, { squat: 200 })
    expect(updates).toEqual([{ key: 'squat', value: 210, prev_value: 200 }])
  })

  it('returns [] for a program with no progressionRule', () => {
    expect(buildTrainingMaxUpdates(TWO_DAY_PROGRAM, { squat: 200 })).toEqual([])
  })
})

const { rpc } = vi.hoisted(() => {
  const rpc = vi.fn().mockResolvedValue({ data: 'session-123', error: null })
  return { rpc }
})

vi.mock('./supabase', () => ({
  getSupabase: () => ({ rpc }),
}))

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient()
  return createElement(QueryClientProvider, { client: queryClient }, children)
}

describe('useSaveWorkout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    rpc.mockResolvedValue({ data: 'session-123', error: null })
  })

  it('calls log_workout with the session/sets AND the next-cursor args in one atomic RPC call', async () => {
    const { result } = renderHook(() => useSaveWorkout(), { wrapper })

    const session = { discipline: 'strength' as const, status: 'active' as const }
    const sets = [{ exercise_id: 'ex-1', set_number: 1, weight: 135, reps: 5 }]

    await act(async () => {
      result.current.mutate({
        clientId: 'client-abc',
        session,
        sets,
        program: TWO_DAY_PROGRAM,
        cursor: { dayIndex: 0, week: 1, cycle: 1 },
      })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('log_workout', {
      p_client_id: 'client-abc',
      p_session: session,
      p_sets: sets,
      p_next_cursor: { dayIndex: 1, week: 1, cycle: 1 },
      p_last_advance_key: '1-1-1',
    })
    expect(result.current.data).toEqual({
      sessionId: 'session-123',
      cycleComplete: false,
      nextCursor: { dayIndex: 1, week: 1, cycle: 1 },
      progressionOutcomes: [],
      trainingMaxUpdates: [],
    })
  })

  it('sends p_training_maxes with the bumped absolute maxes when a cycle completes (5/3/1 progression)', async () => {
    const { result } = renderHook(() => useSaveWorkout(), { wrapper })

    await act(async () => {
      result.current.mutate({
        clientId: 'client-cycle',
        session: { discipline: 'strength', status: 'completed' },
        sets: [{ exercise_id: 'ex-1', set_number: 1, weight: 130, reps: 5 }],
        program: PERCENT_PROGRAM,
        cursor: { dayIndex: 0, week: 1, cycle: 1 }, // 1 day / 1 week -> this save completes the cycle
        trainingMaxes: { squat: 200, benchPress: 100 },
      })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const [, params] = rpc.mock.calls[0]
    expect(params.p_training_maxes).toEqual([
      { key: 'squat', value: 210, prev_value: 200 },
      { key: 'benchPress', value: 105, prev_value: 100 },
    ])
    expect(result.current.data?.trainingMaxUpdates).toEqual([
      { key: 'squat', value: 210, prev_value: 200 },
      { key: 'benchPress', value: 105, prev_value: 100 },
    ])
  })

  it('omits p_training_maxes when the cycle completes but the program has no progressionRule', async () => {
    const { result } = renderHook(() => useSaveWorkout(), { wrapper })

    await act(async () => {
      result.current.mutate({
        clientId: 'client-norule',
        session: { discipline: 'strength', status: 'completed' },
        sets: [{ exercise_id: 'ex-1', set_number: 1, weight: 135, reps: 5 }],
        program: TWO_DAY_PROGRAM,
        cursor: { dayIndex: 1, week: 1, cycle: 1 }, // last day -> cycle completes
        trainingMaxes: { squat: 200 },
      })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const [, params] = rpc.mock.calls[0]
    expect(params).not.toHaveProperty('p_training_maxes')
  })

  it('omits p_training_maxes mid-cycle even for a progression program (no cycle completion)', async () => {
    // A 2-day variant of the percentage program: finishing day 0 advances within the cycle,
    // so no TM bump is written yet.
    const twoDayPercent: Program = {
      ...PERCENT_PROGRAM,
      days: [PERCENT_PROGRAM.days[0], { name: 'B', exercises: [{ exerciseName: 'Bench Press', tmKey: 'benchPress', order: 0, scheme: { type: 'percentage', tmKey: 'benchPress', weeks: [{ sets: [{ pct: 0.65, reps: 5 }] }] } }] }],
    }
    const { result } = renderHook(() => useSaveWorkout(), { wrapper })

    await act(async () => {
      result.current.mutate({
        clientId: 'client-mid',
        session: { discipline: 'strength', status: 'completed' },
        sets: [{ exercise_id: 'ex-1', set_number: 1, weight: 130, reps: 5 }],
        program: twoDayPercent,
        cursor: { dayIndex: 0, week: 1, cycle: 1 }, // day 0 of 2 -> mid-cycle
        trainingMaxes: { squat: 200, benchPress: 100 },
      })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const [, params] = rpc.mock.calls[0]
    expect(params).not.toHaveProperty('p_training_maxes')
    expect(result.current.data?.trainingMaxUpdates).toEqual([])
  })

  it('an ad-hoc save omits the cursor advance, progression, and TM bump', async () => {
    const { result } = renderHook(() => useSaveWorkout(), { wrapper })

    await act(async () => {
      result.current.mutate({
        clientId: 'client-adhoc',
        session: { discipline: 'strength', status: 'completed' },
        sets: [{ exercise_id: 'ex-1', set_number: 1, weight: 100, reps: 5 }],
        program: PERCENT_PROGRAM,
        cursor: { dayIndex: 0, week: 1, cycle: 1 },
        trainingMaxes: { squat: 200 },
        adhoc: true,
      })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const [, params] = rpc.mock.calls[0]
    expect(params).not.toHaveProperty('p_next_cursor')
    expect(params).not.toHaveProperty('p_last_advance_key')
    expect(params).not.toHaveProperty('p_progress')
    expect(params).not.toHaveProperty('p_training_maxes')
    expect(result.current.data?.cycleComplete).toBe(false)
    expect(result.current.data?.trainingMaxUpdates).toEqual([])
  })

  it('surfaces an rpc error (the cursor never partially advances since it is the same call)', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
    const { result } = renderHook(() => useSaveWorkout(), { wrapper })

    await act(async () => {
      result.current.mutate({
        clientId: 'client-err',
        session: { discipline: 'strength' },
        sets: [],
        program: TWO_DAY_PROGRAM,
        cursor: { dayIndex: 0, week: 1, cycle: 1 },
      })
    })

    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})

// Squat: 3x5, last set AMRAP with target 5 — matches the Basic Beginner / StrongLifts-style
// linear progressions applyLinearProgression already covers.
const SQUAT_LINEAR_CONFIG: LinearProgressionConfig = { increment: 5, failsBeforeDeload: 3, deloadPercent: 0.1 }
const squatExercise: ProgressionExerciseInput = {
  exerciseId: 'ex-squat',
  exerciseName: 'Squat',
  tmKey: 'squat',
  scheme: {
    type: 'linear',
    sets: [{ reps: 5 }, { reps: 5 }, { reps: 5, amrap: true, targetReps: 5 }],
    progression: SQUAT_LINEAR_CONFIG,
  },
}
// Same session's other exercise: a percentage scheme, which never contributes to p_progress.
const benchPercentageExercise: ProgressionExerciseInput = {
  exerciseId: 'ex-bench',
  exerciseName: 'Bench Press',
  tmKey: 'benchPress',
  scheme: { type: 'percentage', tmKey: 'benchPress', weeks: [{ sets: [{ pct: 0.65, reps: 5 }, { pct: 0.75, reps: 3 }, { pct: 0.85, reps: 1 }] }] },
}
const squatWorkingWeights: WorkingWeights = { squat: { weight: 100, fails: 0 } }

describe('buildProgressionUpdates', () => {
  it('skips a malformed linear scheme (non-array sets) instead of crashing the save', () => {
    // Regression: `ex.scheme.sets.forEach(...)` threw on the Finish-Workout save when a
    // linear scheme had a non-array `sets` (the same `sets: 4` shape as the preview crash).
    const malformed: ProgressionExerciseInput = {
      exerciseId: 'ex-bad', exerciseName: 'Bad', tmKey: 'bad',
      scheme: { type: 'linear', sets: 4 as unknown as never, progression: SQUAT_LINEAR_CONFIG },
    }
    const loggedSets = [{ exercise_id: 'ex-bad', set_number: 1, prescription_index: 0, reps: 5 }]

    const plan = buildProgressionUpdates('prog-1', [malformed], loggedSets, {})

    expect(plan.updates).toEqual([])
    expect(plan.outcomes).toEqual([])
  })

  it('all sets (incl. AMRAP) met: increases the working weight and resets fails', () => {
    const loggedSets = [
      { exercise_id: 'ex-squat', set_number: 1, prescription_index: 0, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 2, prescription_index: 1, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 3, prescription_index: 2, reps: 5 },
    ]

    const plan = buildProgressionUpdates('prog-1', [squatExercise], loggedSets, squatWorkingWeights)

    expect(plan.updates).toEqual([
      { program_id: 'prog-1', exercise_id: 'ex-squat', current_weight: 105, consecutive_fails: 0 },
    ])
    expect(plan.outcomes).toEqual([
      { exerciseName: 'Squat', action: 'increase', nextWeight: 105 },
    ])
  })

  it('AMRAP set missed its target: holds the weight and increments fails', () => {
    const loggedSets = [
      { exercise_id: 'ex-squat', set_number: 1, prescription_index: 0, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 2, prescription_index: 1, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 3, prescription_index: 2, reps: 3 },
    ]

    const plan = buildProgressionUpdates('prog-1', [squatExercise], loggedSets, squatWorkingWeights)

    expect(plan.updates).toEqual([
      { program_id: 'prog-1', exercise_id: 'ex-squat', current_weight: 100, consecutive_fails: 1 },
    ])
    expect(plan.outcomes).toEqual([
      { exerciseName: 'Squat', action: 'hold', nextWeight: 100 },
    ])
  })

  it('a percentage-scheme exercise in the same session contributes no progress update', () => {
    const loggedSets = [
      { exercise_id: 'ex-squat', set_number: 1, prescription_index: 0, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 2, prescription_index: 1, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 3, prescription_index: 2, reps: 5 },
      { exercise_id: 'ex-bench', set_number: 1, prescription_index: 0, reps: 5 },
      { exercise_id: 'ex-bench', set_number: 2, prescription_index: 1, reps: 3 },
      { exercise_id: 'ex-bench', set_number: 3, prescription_index: 2, reps: 1 },
    ]

    const plan = buildProgressionUpdates(
      'prog-1',
      [squatExercise, benchPercentageExercise],
      loggedSets,
      squatWorkingWeights,
    )

    expect(plan.updates).toEqual([
      { program_id: 'prog-1', exercise_id: 'ex-squat', current_weight: 105, consecutive_fails: 0 },
    ])
    expect(plan.updates.some(u => u.exercise_id === 'ex-bench')).toBe(false)
  })

  it('skips an exercise with no logged sets in this session', () => {
    expect(buildProgressionUpdates('prog-1', [squatExercise], [], squatWorkingWeights)).toEqual({
      updates: [], outcomes: [],
    })
  })

  it('AMRAP survives a removed middle set: matches by prescription_index, not the shifted set_number', () => {
    // The middle straight set (scheme index 1) was removed mid-session, so the AMRAP set
    // (scheme index 2) now logs at the shifted set_number 2 — but it still carries its
    // original prescription_index of 2. The removed set leaves scheme index 1 unmatched.
    const loggedSets = [
      { exercise_id: 'ex-squat', set_number: 1, prescription_index: 0, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 2, prescription_index: 2, reps: 8 },
    ]

    const plan = buildProgressionUpdates('prog-1', [squatExercise], loggedSets, squatWorkingWeights)

    // amrapReps must be read as 8 (from the correctly-matched AMRAP set), not 0 (which is
    // what the old set_number-keyed lookup would produce, since nothing logs set_number 3).
    // Because prescribed index 1 has no matching logged set, allWorkingSetsMet is false, so
    // the action is 'hold' (not yet at failsBeforeDeload) with the weight unchanged — and
    // critically not a deload driven by a spurious amrapReps=0.
    expect(plan.updates).toEqual([
      { program_id: 'prog-1', exercise_id: 'ex-squat', current_weight: 100, consecutive_fails: 1 },
    ])
    expect(plan.outcomes).toEqual([
      { exerciseName: 'Squat', action: 'hold', nextWeight: 100 },
    ])
  })

  it('AMRAP misread avoided when a set inserted before it shifts its set_number (old code would wrongly deload)', () => {
    // A set was inserted mid-session BEFORE the AMRAP set (e.g. an extra back-off set), so
    // the real AMRAP now logs at set_number 4 instead of 3, while the inserted set occupies
    // set_number 3. The old set_number-keyed match would read amrapReps from the INSERTED
    // set (3 reps) instead of the real AMRAP (8 reps, well above target) — producing a wrong
    // 'deload' at the fails-before-deload threshold. Matching by prescription_index reads the
    // real AMRAP set correctly and produces the correct 'increase'.
    const loggedSets = [
      { exercise_id: 'ex-squat', set_number: 1, prescription_index: 0, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 2, prescription_index: 1, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 3, prescription_index: null, reps: 3 },
      { exercise_id: 'ex-squat', set_number: 4, prescription_index: 2, reps: 8 },
    ]
    const workingWeightsAtTwoFails: WorkingWeights = { squat: { weight: 100, fails: 2 } }

    const plan = buildProgressionUpdates('prog-1', [squatExercise], loggedSets, workingWeightsAtTwoFails)

    expect(plan.updates).toEqual([
      { program_id: 'prog-1', exercise_id: 'ex-squat', current_weight: 105, consecutive_fails: 0 },
    ])
    expect(plan.outcomes).toEqual([
      { exerciseName: 'Squat', action: 'increase', nextWeight: 105 },
    ])
  })

  it('an added extra set (no prescription_index) is ignored and does not break a clean progression', () => {
    const loggedSets = [
      { exercise_id: 'ex-squat', set_number: 1, prescription_index: 0, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 2, prescription_index: 1, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 3, prescription_index: 2, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 4, prescription_index: null, reps: 5 },
    ]

    const plan = buildProgressionUpdates('prog-1', [squatExercise], loggedSets, squatWorkingWeights)

    expect(plan.updates).toEqual([
      { program_id: 'prog-1', exercise_id: 'ex-squat', current_weight: 105, consecutive_fails: 0 },
    ])
    expect(plan.outcomes).toEqual([
      { exerciseName: 'Squat', action: 'increase', nextWeight: 105 },
    ])
  })
})

describe('useSaveWorkout progression wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    rpc.mockResolvedValue({ data: 'session-456', error: null })
  })

  it('passes a correctly-shaped p_progress to the log_workout RPC when progression inputs are given', async () => {
    const { result } = renderHook(() => useSaveWorkout(), { wrapper })

    const session = { discipline: 'strength' as const, status: 'active' as const }
    const sets = [
      { exercise_id: 'ex-squat', set_number: 1, prescription_index: 0, weight: 100, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 2, prescription_index: 1, weight: 100, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 3, prescription_index: 2, weight: 100, reps: 5 },
    ]

    await act(async () => {
      result.current.mutate({
        clientId: 'client-lp',
        session,
        sets,
        program: TWO_DAY_PROGRAM,
        cursor: { dayIndex: 0, week: 1, cycle: 1 },
        programId: 'prog-1',
        progressionExercises: [squatExercise],
        workingWeights: squatWorkingWeights,
      })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(rpc).toHaveBeenCalledWith('log_workout', {
      p_client_id: 'client-lp',
      p_session: session,
      p_sets: sets,
      p_next_cursor: { dayIndex: 1, week: 1, cycle: 1 },
      p_last_advance_key: '1-1-1',
      p_progress: [
        { program_id: 'prog-1', exercise_id: 'ex-squat', current_weight: 105, consecutive_fails: 0 },
      ],
    })
    expect(result.current.data?.progressionOutcomes).toEqual([
      { exerciseName: 'Squat', action: 'increase', nextWeight: 105 },
    ])
  })

  it('omits p_progress (letting the RPC default to null) when there is nothing to update', async () => {
    const { result } = renderHook(() => useSaveWorkout(), { wrapper })

    await act(async () => {
      result.current.mutate({
        clientId: 'client-no-lp',
        session: { discipline: 'strength' as const },
        sets: [],
        program: TWO_DAY_PROGRAM,
        cursor: { dayIndex: 0, week: 1, cycle: 1 },
        programId: 'prog-1',
        progressionExercises: [benchPercentageExercise],
        workingWeights: {},
      })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const [, params] = rpc.mock.calls[0]
    expect(params).not.toHaveProperty('p_progress')
  })

  it('uses progressionSets (not sets) for buildProgressionUpdates so an adhoc set with a coincidental linear exercise_id cannot deload', async () => {
    const { result } = renderHook(() => useSaveWorkout(), { wrapper })

    const session = { discipline: 'strength' as const, status: 'active' as const }
    // The real prescribed Squat sets: all working sets met, AMRAP hits its target of 5 — a
    // clean 'increase'.
    const prescribedSets = [
      { exercise_id: 'ex-squat', set_number: 1, prescription_index: 0, weight: 100, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 2, prescription_index: 1, weight: 100, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 3, prescription_index: 2, weight: 100, reps: 5 },
    ]
    // An adhoc/added exercise set that happens to resolve to the SAME catalog exercise_id as
    // the programmed linear Squat, carrying a colliding prescription_index (2 — the AMRAP
    // slot) with 0 reps. If this were included in progression matching, `buildProgressionUpdates`'s
    // `new Map(...)` construction would let it win the AMRAP slot over the real, met AMRAP set
    // (later entries overwrite earlier ones for the same key), reading amrapReps as 0 instead
    // of 5.
    const adhocCollidingSet = { exercise_id: 'ex-squat', set_number: 4, prescription_index: 2, weight: 0, reps: 0 }
    const sets = [...prescribedSets, adhocCollidingSet]
    // Start two fails in (one below failsBeforeDeload: 3) so a spurious miss would tip into
    // an actual 'deload', not just a 'hold' — making the wrong-vs-right outcomes unmistakably
    // different.
    const workingWeightsNearDeload: WorkingWeights = { squat: { weight: 100, fails: 2 } }

    await act(async () => {
      result.current.mutate({
        clientId: 'client-adhoc-collision',
        session,
        sets,
        progressionSets: prescribedSets,
        program: TWO_DAY_PROGRAM,
        cursor: { dayIndex: 0, week: 1, cycle: 1 },
        programId: 'prog-1',
        progressionExercises: [squatExercise],
        workingWeights: workingWeightsNearDeload,
      })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const [, params] = rpc.mock.calls[0]
    // p_sets still saves everything the user logged, including the adhoc set.
    expect(params.p_sets).toEqual(sets)
    // p_progress reflects the real AMRAP (met) — an increase, not the deload that would
    // result from the adhoc set's 0 reps winning the AMRAP slot.
    expect(params.p_progress).toEqual([
      { program_id: 'prog-1', exercise_id: 'ex-squat', current_weight: 105, consecutive_fails: 0 },
    ])
    expect(result.current.data?.progressionOutcomes).toEqual([
      { exerciseName: 'Squat', action: 'increase', nextWeight: 105 },
    ])
  })

  it('falls back to sets for progression matching when progressionSets is omitted', async () => {
    const { result } = renderHook(() => useSaveWorkout(), { wrapper })

    const sets = [
      { exercise_id: 'ex-squat', set_number: 1, prescription_index: 0, weight: 100, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 2, prescription_index: 1, weight: 100, reps: 5 },
      { exercise_id: 'ex-squat', set_number: 3, prescription_index: 2, weight: 100, reps: 5 },
    ]

    await act(async () => {
      result.current.mutate({
        clientId: 'client-fallback',
        session: { discipline: 'strength' as const, status: 'active' as const },
        sets, // progressionSets intentionally omitted
        program: TWO_DAY_PROGRAM,
        cursor: { dayIndex: 0, week: 1, cycle: 1 },
        programId: 'prog-1',
        progressionExercises: [squatExercise],
        workingWeights: squatWorkingWeights,
      })
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const [, params] = rpc.mock.calls[0]
    expect(params.p_progress).toEqual([
      { program_id: 'prog-1', exercise_id: 'ex-squat', current_weight: 105, consecutive_fails: 0 },
    ])
  })
})

describe('planTrainingMaxBump', () => {
  // 3-day program, 7-week percentage scheme, bump after weeks 3 and 6 (the last day is not a strength day).
  const SEVEN_WEEK: Program = {
    name: 'seven', discipline: 'mixed',
    progressionRule: { type: 'cycle_tm_bump', bumps: { squat: 10, benchPress: 5 }, bumpAfterWeeks: [3, 6] },
    days: [
      { name: 'Gym', discipline: 'strength', exercises: [
        { exerciseName: 'Squat', tmKey: 'squat', order: 0, scheme: { type: 'percentage', tmKey: 'squat', weeks: Array.from({ length: 7 }, () => ({ sets: [{ pct: 0.65, reps: 5 }] })) } },
      ] },
      { name: 'Climb', discipline: 'climbing', exercises: [] },
      { name: 'Climb 2', discipline: 'climbing', exercises: [] },
    ],
  }
  const MAXES = { squat: 300, benchPress: 180 }

  it('returns absolute bumps at a bump point, even when the completing day is a climbing day', () => {
    expect(planTrainingMaxBump(SEVEN_WEEK, { dayIndex: 2, week: 3, cycle: 1 }, MAXES)).toEqual([
      { key: 'squat', value: 310, prev_value: 300 },
      { key: 'benchPress', value: 185, prev_value: 180 },
    ])
  })

  it('returns [] mid-week, in non-bump weeks, and at the deload week that ends the cycle', () => {
    expect(planTrainingMaxBump(SEVEN_WEEK, { dayIndex: 1, week: 3, cycle: 1 }, MAXES)).toEqual([])
    expect(planTrainingMaxBump(SEVEN_WEEK, { dayIndex: 2, week: 4, cycle: 1 }, MAXES)).toEqual([])
    expect(planTrainingMaxBump(SEVEN_WEEK, { dayIndex: 2, week: 7, cycle: 1 }, MAXES)).toEqual([])
  })
})
