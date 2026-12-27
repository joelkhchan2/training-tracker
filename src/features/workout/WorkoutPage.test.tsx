import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import * as dndCore from '@dnd-kit/core'
import { WorkoutPage } from './WorkoutPage'
import { useSessionStore } from './sessionStore'
import { useRestTimer } from './restTimer'
import { usePrefs } from '../settings/usePrefs'
import { resolveExercisesByName } from '../../data/resolveDraftExercises'
import type { PrescribedExercise } from '../../domain/types'
import type { LinearProgressionConfig } from '../../domain/types'
import type { ActiveWorkoutBundle } from '../../data/queries'
import type { ExerciseListItem } from '../../data/exerciseCatalog'

const { usePersonalRecords, mockNavigate, useActiveWorkout, useSaveWorkout, mockMutate, mutateAsync, mockSwapMutate, useSwapProgramExercise, fetchLastSetsByExercise, useExerciseSearch } = vi.hoisted(() => {
  const mockMutate = vi.fn()
  const mockSwapMutate = vi.fn()
  // The page awaits mutateAsync; tests settle it through the familiar onSuccess/onError pair.
  const mutateAsync = (payload: unknown) => new Promise((resolve, reject) => { mockMutate(payload, { onSuccess: resolve, onError: reject }) })
  return {
    mutateAsync,
    usePersonalRecords: vi.fn((): { data: unknown } => ({ data: { strength: [], climbingMaxGrade: null, cardio: [] } })),
    mockNavigate: vi.fn(),
    useActiveWorkout: vi.fn(),
    useSaveWorkout: vi.fn(() => ({ mutateAsync, isPending: false })),
    mockMutate,
    mockSwapMutate,
    useSwapProgramExercise: vi.fn(() => ({ mutate: mockSwapMutate, isPending: false })),
    fetchLastSetsByExercise: vi.fn(),
    useExerciseSearch: vi.fn((): { data: ExerciseListItem[] } => ({ data: [] })),
  }
})

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router-dom')>()
  return { ...actual, useNavigate: () => mockNavigate }
})

vi.mock('../../lib/useAuth', () => ({
  useAuth: () => ({
    session: null,
    user: { id: 'user-1' },
    loading: false,
    signInWithGoogle: vi.fn(),
    signOut: vi.fn(),
  }),
}))

// What the session earned has its own tests (SessionRewards).
vi.mock('../game/useGameBefore', () => ({ useGameBefore: () => null }))
vi.mock('../game/SessionRewards', () => ({ SessionRewards: ({ doneTo }: { doneTo: string }) => <button onClick={() => mockNavigate(doneTo)}>Done</button> }))
vi.mock('../../data/queries', () => ({ useActiveWorkout }))
vi.mock('../../data/mutations', () => ({ useSaveWorkout }))
vi.mock('../../data/personalRecords', () => ({ usePersonalRecords }))
vi.mock('../../data/saveProgram', () => ({ useSwapProgramExercise }))
// The in-session "+ Log" button (LogMenuSheet) reads enabled disciplines via useProfile
// (react-query); this test harness has no QueryClientProvider, so stub it out.
vi.mock('../../data/profile', () => ({ useProfile: () => ({ data: { enabled_disciplines: ['strength', 'climbing', 'cardio'] } }) }))
vi.mock('../../data/exerciseHistory', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../data/exerciseHistory')>()
  // Real buildTodayExerciseIdMap (pure, used by WorkoutPage itself); useExerciseHistory
  // stubbed with no data so ExerciseCard's hint/sheet don't need a QueryClientProvider here.
  // fetchLastSetsByExercise (swap re-prefill) is mocked so tests control its resolution timing.
  return { ...actual, useExerciseHistory: () => ({ data: undefined, isLoading: false }), fetchLastSetsByExercise }
})
vi.mock('../../data/exerciseCatalog', () => ({ useExerciseSearch }))
// Replace-mode now renders SubstituteSheet, which calls useAlternateExercises (a real
// useQuery); this test harness has no QueryClientProvider, so stub it out. Non-empty so
// SubstituteSheet's mapped `suggested` list is non-empty and ExercisePicker renders the
// "Suggested alternates" heading (it omits the section entirely when suggested is empty).
vi.mock('../../data/alternateExercises', () => ({
  useAlternateExercises: () => ({
    data: [{ id: 'ex-dl', name: 'Barbell Deadlift', exerciseType: 'weighted', primaryMuscles: null, equipment: null, sharedCount: 3 }],
    isLoading: false,
  }),
}))
// ExercisePicker (embedded by both SubstituteSheet and ExercisePickerSheet) now calls these
// two hooks itself; this test harness has no QueryClientProvider, so stub them out too.
vi.mock('../../data/favoriteExercises', () => ({
  useFavoriteExercises: () => ({ items: [], ids: new Set() }),
  useToggleFavorite: () => ({ mutate: vi.fn() }),
}))
vi.mock('../../data/recentExercises', () => ({ useRecentExercises: () => ({ data: [] }) }))
vi.mock('../../data/commonExercises', () => ({ useCommonExercises: () => ({ data: [] }) }))
vi.mock('../../data/resolveDraftExercises', () => ({
  resolveExercisesByName: vi.fn(async () => ({ 'Face Pulls': 'ex-facepulls' })),
}))
// Spies on useSensor's real implementation so a test can assert which sensor CLASSES
// WorkoutPage registers (MouseSensor + TouchSensor, not PointerSensor) without needing
// jsdom to reproduce dnd-kit's pointerdown/touchstart activation race.
vi.mock('@dnd-kit/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/core')>()
  return { ...actual, useSensor: vi.fn(actual.useSensor) }
})

const prescription: PrescribedExercise[] = [
  {
    exerciseName: 'Squat',
    tmKey: 'squat',
    sets: [
      { weight: 135, reps: 5 },
      { weight: 155, reps: 5, isFsl: true },
      { weight: 175, reps: 3 },
    ],
  },
  {
    exerciseName: 'Push-up',
    sets: [
      { reps: 10 },
      { reps: 10 },
    ],
  },
]

const meta = {
  sessionType: '5/3/1',
  dayName: 'Squat Day',
  dayIndex: 0,
  clientId: 'client-123',
  startedAt: new Date().toISOString(),
}

const bundle: ActiveWorkoutBundle = {
  program: { name: 'Test Program', discipline: 'strength', days: [] },
  programId: 'prog-fixture',
  programDescription: '',
  days: [],
  programExercises: [
    {
      id: 'pe-1',
      program_day_id: 'day-1',
      exercise_id: 'ex-squat',
      role_key: null,
      order_index: 0,
      scheme: { type: 'fixed', sets: [{ reps: 5 }] },
      exercise_name: null,
      exercise_type: null,
    },
    {
      id: 'pe-2',
      program_day_id: 'day-1',
      exercise_id: 'ex-pushup',
      role_key: null,
      order_index: 1,
      scheme: { type: 'fixed', sets: [{ reps: 10 }] },
      exercise_name: null,
      exercise_type: null,
    },
  ],
  exercisesById: {
    'ex-squat': {
      id: 'ex-squat',
      user_id: null,
      name: 'Squat',
      primary_muscles: null,
      equipment: null,
      movement_pattern: null,
      exercise_type: 'weighted',
      popularity: null,
      is_active: true,
      created_at: '',
      canonical_id: null,
    },
    'ex-pushup': {
      id: 'ex-pushup',
      user_id: null,
      name: 'Push-up',
      primary_muscles: null,
      equipment: null,
      movement_pattern: null,
      exercise_type: 'bodyweight',
      popularity: null,
      is_active: true,
      created_at: '',
      canonical_id: null,
    },
  },
  trainingMaxes: {},
  cursor: { dayIndex: 0, week: 2, cycle: 1 },
  personalRecords: [
    {
      id: 'pr-1',
      user_id: 'user-1',
      exercise_id: 'ex-squat',
      pr_type: 'e1rm',
      value: 250,
      reps: null,
      weight: null,
      date_achieved: '2026-01-01',
      previous_value: null,
      session_id: null,
    },
  ],
  workingWeights: {},
  workingWeightValues: {},
}

function renderAtWorkout() {
  return render(
    <MemoryRouter initialEntries={['/workout']}>
      <Routes>
        <Route path="/" element={<p>Home</p>} />
        <Route path="/workout" element={<WorkoutPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  useSessionStore.getState().reset()
  mockNavigate.mockReset()
  mockMutate.mockReset()
  useActiveWorkout.mockReset()
  useActiveWorkout.mockReturnValue({ data: bundle, isLoading: false })
  useSaveWorkout.mockReset()
  useSaveWorkout.mockReturnValue({ mutateAsync, isPending: false })
  vi.mocked(resolveExercisesByName).mockClear()
  vi.mocked(resolveExercisesByName).mockImplementation(async () => ({ 'Face Pulls': 'ex-facepulls' }))
  fetchLastSetsByExercise.mockReset()
  useExerciseSearch.mockReset()
  useExerciseSearch.mockReturnValue({ data: [] })
})

describe('WorkoutPage', () => {
  it('renders an ExerciseCard per exercise and a SetRow per set with prefilled values', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    expect(screen.getByRole('heading', { name: 'Squat Day' })).toBeInTheDocument()
    expect(screen.getByText('Squat')).toBeInTheDocument()
    expect(screen.getByText('Push-up')).toBeInTheDocument()

    const squatCard = screen.getByTestId('exercise-card-0')
    expect(within(squatCard).getAllByTestId(/^set-row-0-/)).toHaveLength(3)

    const firstSet = screen.getByTestId('set-row-0-0')
    expect(within(firstSet).getByLabelText('Weight')).toHaveValue('135')
    expect(within(firstSet).getByLabelText('Reps')).toHaveValue('5')

    // FSL tag on the second squat set only
    const secondSet = screen.getByTestId('set-row-0-1')
    expect(within(secondSet).getByText('FSL')).toBeInTheDocument()
    expect(within(firstSet).queryByText('FSL')).not.toBeInTheDocument()

    const pushupCard = screen.getByTestId('exercise-card-1')
    expect(within(pushupCard).getAllByTestId(/^set-row-1-/)).toHaveLength(2)
  })

  it('editing the weight field updates the session store and the displayed value', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    const firstSet = screen.getByTestId('set-row-0-0')
    const weightInput = within(firstSet).getByLabelText('Weight')
    fireEvent.change(weightInput, { target: { value: '140' } })

    expect(weightInput).toHaveValue('140')
    expect(useSessionStore.getState().exercises[0].sets[0].weight).toBe(140)
  })

  it('toggling done marks the set as done in the store and visually', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    const firstSet = screen.getByTestId('set-row-0-0')
    const doneToggle = within(firstSet).getByLabelText('Set 1 done')
    expect(doneToggle).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(doneToggle)

    expect(doneToggle).toHaveAttribute('aria-pressed', 'true')
    expect(useSessionStore.getState().exercises[0].sets[0].done).toBe(true)
  })

  it('"+ Add set" appends a new row to the target exercise only', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    const squatCard = screen.getByTestId('exercise-card-0')
    fireEvent.click(within(squatCard).getByRole('button', { name: '+ Add set' }))

    expect(screen.getByTestId('set-row-0-3')).toBeInTheDocument()
    expect(useSessionStore.getState().exercises[0].sets).toHaveLength(4)
    expect(useSessionStore.getState().exercises[1].sets).toHaveLength(2)
  })

  it('renders with an empty exercise list (all removed): + Add exercise + Finish still present', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useSessionStore.getState().removeExercise(1)
    useSessionStore.getState().removeExercise(0)
    renderAtWorkout()

    expect(useSessionStore.getState().exercises).toHaveLength(0)
    expect(screen.getByRole('button', { name: '+ Add exercise' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Finish workout/i })).toBeInTheDocument()
  })

  it('redirects Home when there is no active session (deep link without starting)', () => {
    // store is idle after reset — no startFromPrescription call
    renderAtWorkout()

    expect(screen.getByText('Home')).toBeInTheDocument()
    expect(screen.queryByText('Squat')).not.toBeInTheDocument()
  })

  it('Finish workout calls the save mutation with a correctly-shaped payload', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    // Bump the first squat set's weight high enough to clear the mocked
    // existing e1RM PR (250) once saved.
    const firstSet = screen.getByTestId('set-row-0-0')
    fireEvent.change(within(firstSet).getByLabelText('Weight'), { target: { value: '300' } })

    fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

    expect(mockMutate).toHaveBeenCalledTimes(1)
    const [payload] = mockMutate.mock.calls[0]

    expect(payload.clientId).toBe('client-123')
    expect(payload.program).toBe(bundle.program)
    expect(payload.cursor).toBe(bundle.cursor)
    expect(payload.session).toMatchObject({
      discipline: 'strength',
      session_type: 'Squat Day',
      status: 'completed',
      program_variant: 'Test Program',
      program_week: 2,
    })
    expect(payload.session.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    // The three squat sets carry their logged weight; the two weightless-but-repped
    // push-up sets are still included (bodyweight accessories), persisted with no weight (null, not 0 lb) and
    // resolved to the real push-up exercise_id from the bundle (never null — see the
    // no-null-exercise_id guard in handleFinish).
    expect(payload.sets).toEqual([
      { exercise_id: 'ex-squat', set_number: 1, weight: 300, reps: 5, duration_seconds: null, rpe: null, is_warmup: false, order_index: 0, prescription_index: 0 },
      { exercise_id: 'ex-squat', set_number: 2, weight: 155, reps: 5, duration_seconds: null, rpe: null, is_warmup: false, order_index: 1, prescription_index: 1 },
      { exercise_id: 'ex-squat', set_number: 3, weight: 175, reps: 3, duration_seconds: null, rpe: null, is_warmup: false, order_index: 2, prescription_index: 2 },
      { exercise_id: 'ex-pushup', set_number: 1, weight: null, reps: 10, duration_seconds: null, rpe: null, is_warmup: false, order_index: 3, prescription_index: 0 },
      { exercise_id: 'ex-pushup', set_number: 2, weight: null, reps: 10, duration_seconds: null, rpe: null, is_warmup: false, order_index: 4, prescription_index: 1 },
    ])
    // progressionSets excludes nothing here (neither exercise is adhoc) — it should equal sets.
    expect(payload.progressionSets).toEqual(payload.sets)
  })

  it('excludes a prescribed exercise from progressionSets after it is overridden to timed mid-session, but still saves its shaped set', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useSessionStore.getState().setInputType(0, 'timed') // override Squat (prescribed) to timed
    useSessionStore.getState().updateSet(0, 0, { durationSeconds: 45 })
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

    const [payload] = mockMutate.mock.calls[0]
    expect(payload.progressionSets.some((s: { exercise_id: string | null }) => s.exercise_id === 'ex-squat')).toBe(false)

    const squatRows = payload.sets.filter((s: { exercise_id: string | null }) => s.exercise_id === 'ex-squat')
    // Only the overridden set 0 had a duration typed in — sets 1/2 have no durationSeconds
    // and inputType 'timed' requires it, so shapeSetForSave drops them (nothing typed → nothing saved).
    expect(squatRows).toEqual([
      { exercise_id: 'ex-squat', set_number: 1, weight: null, reps: null, duration_seconds: 45, rpe: null, is_warmup: false, order_index: 0, prescription_index: 0 },
    ])
  })

  it('produces zero tonnage and no fabricated PR for a session containing only timed sets, and an empty progressionSets', async () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useSessionStore.getState().setInputType(0, 'timed')
    useSessionStore.getState().updateSet(0, 0, { durationSeconds: 45 })
    useSessionStore.getState().setInputType(1, 'timed')
    useSessionStore.getState().updateSet(1, 0, { durationSeconds: 20 })
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

    const [payload, options] = mockMutate.mock.calls[0]
    expect(payload.progressionSets).toEqual([])

    await act(async () =>
      options.onSuccess({ sessionId: 'session-1', cycleComplete: false, nextCursor: bundle.cursor, progressionOutcomes: [], trainingMaxUpdates: [] }),
    )

    const tonnageLabel = screen.getByText('tonnage')
    expect(tonnageLabel.previousElementSibling).toHaveTextContent('0')
    expect(screen.queryByText(/new e1RM/)).not.toBeInTheDocument()
  })

  it('shapes a weighted_time set with weight + duration and reps forced null', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useSessionStore.getState().setInputType(0, 'weighted_time')
    useSessionStore.getState().updateSet(0, 0, { weight: 45, durationSeconds: 30 })
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

    const [payload] = mockMutate.mock.calls[0]
    const squatRows = payload.sets.filter((s: { exercise_id: string | null }) => s.exercise_id === 'ex-squat')
    expect(squatRows).toEqual([
      { exercise_id: 'ex-squat', set_number: 1, weight: 45, reps: null, duration_seconds: 30, rpe: null, is_warmup: false, order_index: 0, prescription_index: 0 },
    ])
  })

  it('shows the SummarySheet with tonnage and a detected PR on save success', async () => {
    // The best comes from every logged set, not just the stored personal_records rows.
    usePersonalRecords.mockReturnValue({ data: { strength: [{ exerciseName: 'Squat', bestE1rm: 250, bestVolume: 99999 }] } })
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    const firstSet = screen.getByTestId('set-row-0-0')
    fireEvent.change(within(firstSet).getByLabelText('Weight'), { target: { value: '300' } })

    fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

    const [, options] = mockMutate.mock.calls[0]
    await act(async () =>
      options.onSuccess({
        sessionId: 'session-1',
        cycleComplete: false,
        nextCursor: bundle.cursor,
        progressionOutcomes: [],
        trainingMaxUpdates: [],
      }),
    )

    expect(screen.getByRole('dialog', { name: 'Workout summary' })).toBeInTheDocument()
    // tonnage = 300*5 + 155*5 + 175*3 = 2800
    // The session is cleared by the save itself, so closing the app here cannot re-save it.
    expect(useSessionStore.getState().status).toBe('idle')
    expect(screen.getByText('2,800')).toBeInTheDocument()
    expect(screen.getByText(/New record: Squat e1RM 350 \(was 250\)/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    expect(useSessionStore.getState().status).toBe('idle')
    expect(mockNavigate).toHaveBeenCalledWith('/')
  })

  it('shows an error and keeps the session intact when the save mutation fails', async () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

    const [, options] = mockMutate.mock.calls[0]
    await act(async () => options.onError(new Error('network down')))

    expect(screen.getByRole('alert')).toHaveTextContent('network down')
    expect(useSessionStore.getState().status).toBe('active')
    expect(useSessionStore.getState().clientId).toBe('client-123')
    expect(useSessionStore.getState().exercises[0].sets).toHaveLength(3)
    expect(screen.queryByRole('dialog', { name: 'Workout summary' })).not.toBeInTheDocument()
  })
})

describe('WorkoutPage — finishing', () => {
  const DAY = { cycle: 7, week: 2, dayIndex: 1 }
  const start = (startedAt: string, cursor = DAY) =>
    useSessionStore.getState().startFromPrescription(prescription, { ...meta, startedAt, programId: 'prog-fixture', cursor })
  const finish = () => fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

  it('files a workout left open for two days under the day it was started, with no fake duration', () => {
    const begun = new Date(Date.now() - 42 * 3_600_000)
    start(begun.toISOString())
    renderAtWorkout()
    finish()
    expect(mockMutate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Save workout' }))
    const local = `${begun.getFullYear()}-${String(begun.getMonth() + 1).padStart(2, '0')}-${String(begun.getDate()).padStart(2, '0')}`
    expect(mockMutate.mock.calls[0][0].session).toMatchObject({ date: local, duration_minutes: null, end_time: null })
  })

  it('asks when only some sets are ticked, and can save just those', () => {
    start(new Date().toISOString())
    useSessionStore.getState().toggleDone(0, 0)
    renderAtWorkout()
    finish()
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 ticked set' }))
    expect(mockMutate.mock.calls[0][0].sets).toHaveLength(1)
  })

  it('does not advance the program when it has moved past the day the workout was started on', () => {
    start(new Date().toISOString(), { ...DAY, dayIndex: 9 })
    renderAtWorkout()
    finish()
    expect(mockMutate.mock.calls[0][0]).toMatchObject({ advance: false, cursor: { dayIndex: 9 } })
  })

  it('refuses to save an empty workout and offers a discard', () => {
    useSessionStore.getState().startAdHoc({ clientId: 'c', startedAt: new Date().toISOString() })
    renderAtWorkout()
    finish()
    expect(screen.getByRole('alert')).toHaveTextContent('Nothing to save yet')
    fireEvent.click(screen.getByRole('button', { name: 'Discard workout' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(useSessionStore.getState().status).toBe('idle')
    expect(mockMutate).not.toHaveBeenCalled()
  })
})

describe('WorkoutPage — drag sensors + insert-in-place', () => {
  it('configures MouseSensor + TouchSensor + KeyboardSensor, not PointerSensor', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    const usedSensors = vi.mocked(dndCore.useSensor).mock.calls.map((call) => call[0] as unknown)
    expect(usedSensors).toContain(dndCore.MouseSensor)
    expect(usedSensors).toContain(dndCore.TouchSensor)
    expect(usedSensors).toContain(dndCore.KeyboardSensor)
    expect(usedSensors).not.toContain(dndCore.PointerSensor)
  })

  it('renders a "+ Add exercise here" affordance above each card; picking from it inserts at that index', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useExerciseSearch.mockReturnValue({ data: [{ id: 'ex-fp', name: 'Face Pulls', exerciseType: 'weighted', primaryMuscles: null, equipment: null }] })
    renderAtWorkout()

    const gapButtons = screen.getAllByRole('button', { name: '+ Add exercise here' })
    expect(gapButtons).toHaveLength(2) // one per exercise: Squat, Push-up

    fireEvent.click(gapButtons[1]) // the gap above Push-up, index 1
    // Results only render once a term is submitted (Suggested/Favorites/Recent occupy the
    // empty-term state) — the mocked useExerciseSearch ignores the term and always returns
    // Face Pulls, so any submitted term surfaces it.
    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'face' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(screen.getByRole('button', { name: 'Face Pulls' }))

    const names = useSessionStore.getState().exercises.map((e) => e.exerciseName)
    expect(names).toEqual(['Squat', 'Face Pulls', 'Push-up'])
  })

  it('the trailing "+ Add exercise" button still appends via addExercise', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useExerciseSearch.mockReturnValue({ data: [{ id: 'ex-fp', name: 'Face Pulls', exerciseType: 'weighted', primaryMuscles: null, equipment: null }] })
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: '+ Add exercise' }))
    // Results only render once a term is submitted (Suggested/Favorites/Recent occupy the
    // empty-term state) — the mocked useExerciseSearch ignores the term and always returns
    // Face Pulls, so any submitted term surfaces it.
    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'face' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(screen.getByRole('button', { name: 'Face Pulls' }))

    const names = useSessionStore.getState().exercises.map((e) => e.exerciseName)
    expect(names).toEqual(['Squat', 'Push-up', 'Face Pulls'])
  })
})

/** Seeds an adhoc "Face Pulls" exercise (as `addExercise` would from the exercise picker) with
 *  one logged set, appended after the given prescription's exercises. */
function addAdhocFacePulls() {
  useSessionStore.getState().addExercise({ exerciseName: 'Face Pulls', kind: 'bodyweight' })
  const adhocIdx = useSessionStore.getState().exercises.length - 1
  useSessionStore.getState().updateSet(adhocIdx, 0, { reps: 12, weight: 20 })
}

describe('WorkoutPage — save-path resolution of added exercises', () => {
  it('resolves an added exercise to a minted id and excludes it from progressionSets', async () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    addAdhocFacePulls()
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: /Finish workout/i }))
    await waitFor(() => expect(mockMutate).toHaveBeenCalled())

    expect(resolveExercisesByName).toHaveBeenCalledWith([{ name: 'Face Pulls', kind: 'bodyweight' }], 'user-1')

    const [payload] = mockMutate.mock.calls[0]
    const faceIds = payload.sets.filter((s: { exercise_id: string | null }) => s.exercise_id === 'ex-facepulls')
    expect(faceIds.length).toBeGreaterThan(0) // adhoc saved with the minted id (not null)
    expect(payload.progressionSets.some((s: { exercise_id: string | null }) => s.exercise_id === 'ex-facepulls')).toBe(false) // excluded from progression matching
    expect(payload.sets.every((s: { exercise_id: string | null }) => s.exercise_id != null)).toBe(true) // no null ids
  })

  it('drops sets whose exercise cannot be resolved rather than saving a null id, and warns the user visibly on the summary', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {}) // suppress the expected dev-only drop warning
    useSessionStore.getState().startFromPrescription(prescription, meta)
    addAdhocFacePulls()
    vi.mocked(resolveExercisesByName).mockResolvedValueOnce({})
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: /Finish workout/i }))
    await waitFor(() => expect(mockMutate).toHaveBeenCalled())

    const [payload, options] = mockMutate.mock.calls[0]
    expect(payload.sets.every((s: { exercise_id: string | null }) => s.exercise_id != null)).toBe(true)
    // The unresolved Face Pulls set is dropped entirely, not saved with a null/placeholder id.
    expect(payload.sets.some((s: { exercise_id: string | null }) => s.exercise_id === 'ex-facepulls')).toBe(false)
    expect(payload.sets).toHaveLength(5) // 3 squat + 2 push-up; the face-pulls set is gone

    // The rest of the workout still saves — and the drop is surfaced to the user, not silent.
    await act(async () =>
      options.onSuccess({ sessionId: 'session-drop', cycleComplete: false, nextCursor: bundle.cursor, progressionOutcomes: [], trainingMaxUpdates: [] }),
    )
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent("Couldn't save 1 exercise")
    expect(alert).toHaveTextContent('Face Pulls')

    warnSpy.mockRestore()
  })

  it('disables Finish while resolving and does not double-submit on a second click', async () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    addAdhocFacePulls()
    let release!: (v: Record<string, string>) => void
    vi.mocked(resolveExercisesByName).mockReturnValueOnce(new Promise((r) => { release = r }))
    renderAtWorkout()

    const btn = screen.getByRole('button', { name: /Finish workout/i })
    fireEvent.click(btn)

    expect(btn).toBeDisabled() // isResolving guard
    fireEvent.click(btn) // second tap while resolving
    expect(resolveExercisesByName).toHaveBeenCalledTimes(1) // no double resolve/mint

    release({ 'Face Pulls': 'ex-facepulls' })
    await waitFor(() => expect(mockMutate).toHaveBeenCalledTimes(1))
  })
})

const LINEAR_CONFIG: LinearProgressionConfig = { increment: 5, failsBeforeDeload: 3, deloadPercent: 0.1 }

const linearScheme = {
  type: 'linear' as const,
  sets: [{ reps: 5 }, { reps: 5 }, { reps: 5, amrap: true, targetReps: 5 }],
  progression: LINEAR_CONFIG,
}

// The prescription a wired-up useTodaysPrescription would hand off for this day: the
// AMRAP set carries isAmrap/targetReps, and every set's weight is the working weight.
const linearPrescription: PrescribedExercise[] = [
  {
    exerciseName: 'Squat',
    tmKey: 'squat',
    sets: [
      { weight: 100, reps: 5 },
      { weight: 100, reps: 5 },
      { weight: 100, reps: 5, isAmrap: true, targetReps: 5 },
    ],
  },
]

const linearMeta = {
  sessionType: 'Squat Day',
  dayName: 'Squat Day',
  dayIndex: 0,
  clientId: 'client-lp',
  startedAt: new Date().toISOString(),
}

const linearBundle: ActiveWorkoutBundle = {
  programId: 'prog-fixture',
  programDescription: '',
  program: {
    name: 'Linear Program',
    discipline: 'strength',
    days: [{ name: 'Squat Day', exercises: [{ exerciseName: 'Squat', tmKey: 'squat', order: 0, scheme: linearScheme }] }],
  },
  days: [{ id: 'day-1', program_id: 'prog-1', name: 'Squat Day', discipline: 'strength', target: null, order_index: 0 }],
  programExercises: [
    { id: 'pe-1', program_day_id: 'day-1', exercise_id: 'ex-squat', role_key: 'squat', order_index: 0, scheme: linearScheme, exercise_name: null, exercise_type: null },
  ],
  exercisesById: {
    'ex-squat': {
      id: 'ex-squat',
      user_id: null,
      name: 'Squat',
      primary_muscles: null,
      equipment: null,
      movement_pattern: null,
      exercise_type: 'weighted',
      popularity: null,
      is_active: true,
      created_at: '',
      canonical_id: null,
    },
  },
  trainingMaxes: {},
  cursor: { dayIndex: 0, week: 1, cycle: 1 },
  personalRecords: [],
  workingWeights: { squat: { weight: 100, fails: 0 } },
  workingWeightValues: { squat: 100 },
}

describe('WorkoutPage — AMRAP display and linear-progression wiring', () => {
  it('renders the AMRAP label with its target on the AMRAP set, at the resolved working weight', () => {
    useSessionStore.getState().startFromPrescription(linearPrescription, linearMeta)
    useActiveWorkout.mockReturnValue({ data: linearBundle, isLoading: false })
    renderAtWorkout()

    const firstSet = screen.getByTestId('set-row-0-0')
    expect(within(firstSet).getByLabelText('Weight')).toHaveValue('100')
    expect(within(firstSet).queryByText(/AMRAP/)).not.toBeInTheDocument()

    const amrapSet = screen.getByTestId('set-row-0-2')
    expect(within(amrapSet).getByLabelText('Weight')).toHaveValue('100')
    expect(within(amrapSet).getByText('AMRAP · 5+ reps')).toBeInTheDocument()
  })

  it('Finish workout on a linear-progression day sends programId/progressionExercises/workingWeights, and the summary renders the returned outcome', async () => {
    useSessionStore.getState().startFromPrescription(linearPrescription, linearMeta)
    useActiveWorkout.mockReturnValue({ data: linearBundle, isLoading: false })
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

    expect(mockMutate).toHaveBeenCalledTimes(1)
    const [payload, options] = mockMutate.mock.calls[0]

    expect(payload.programId).toBe('prog-1')
    expect(payload.progressionExercises).toEqual([
      { exerciseId: 'ex-squat', exerciseName: 'Squat', tmKey: 'squat', scheme: linearScheme },
    ])
    expect(payload.workingWeights).toEqual({ squat: { weight: 100, fails: 0 } })

    await act(async () =>
      options.onSuccess({
        sessionId: 'session-lp',
        cycleComplete: false,
        nextCursor: linearBundle.cursor,
        progressionOutcomes: [{ exerciseName: 'Squat', action: 'increase', nextWeight: 105 }],
        trainingMaxUpdates: [],
      }),
    )

    expect(screen.getByText('Squat 100 → 105 (+5)')).toBeInTheDocument()
  })
})

describe('WorkoutPage — rpe/warmup threading and session timer/notes/bodyweight', () => {
  it('threads rpe + is_warmup, excludes warmup from loggedSets/progressionSets, and sets session timer/notes/bodyweight', () => {
    const startedAt = new Date(Date.now() - 20 * 60 * 1000).toISOString()
    useSessionStore.getState().startFromPrescription(linearPrescription, { ...linearMeta, startedAt })
    useSessionStore.getState().updateSet(0, 0, { isWarmup: true, rpe: 8 })
    useSessionStore.getState().setNotes('note')
    useSessionStore.getState().setBodyWeight(180)
    useActiveWorkout.mockReturnValue({ data: linearBundle, isLoading: false })
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

    expect(mockMutate).toHaveBeenCalledTimes(1)
    const [payload] = mockMutate.mock.calls[0]

    const warmupRow = payload.sets.find((s: { is_warmup: boolean }) => s.is_warmup === true)
    expect(warmupRow).toBeTruthy() // warmup saved to p_sets
    expect(payload.sets.some((s: { rpe: number | null }) => s.rpe === 8)).toBe(true) // rpe threaded
    expect(payload.progressionSets.some((s: { is_warmup?: boolean }) => s.is_warmup)).toBe(false) // warmup out of progression
    expect(payload.progressionSets.length).toBeGreaterThan(0)
    expect(
      payload.progressionSets.some(
        (s: { set_number: number; reps: number; weight: number | null; is_warmup?: boolean }) =>
          s.set_number === 2 && s.reps === 5 && s.weight === 100 && !s.is_warmup,
      ),
    ).toBe(true) // the prescribed working set (set 2, non-warmup) is present in progressionSets
    expect(payload.session.notes).toBe('note')
    expect(payload.session.body_weight).toBe(180)
    expect(payload.session.duration_minutes).toBeGreaterThanOrEqual(19) // ~20 from startedAt (parsed)
    expect(payload.session.start_time).toBeTruthy()
    expect(payload.session.end_time).toBeTruthy()
  })
})

const legPressResult: ExerciseListItem = { id: 'ex-lp', name: 'Leg Press', exerciseType: 'weighted', primaryMuscles: null, equipment: null }

/** Opens the replace sheet for exercise 0 (Squat) and clicks the "Leg Press" search result,
 *  which is how `ExercisePicker` invokes `onPick({ exerciseName, kind, exerciseId })` for a
 *  catalog swap (as opposed to a typed custom-name pick, which has no exerciseId). Results
 *  only render once a term is submitted (Suggested/Favorites/Recent occupy the empty-term
 *  state) — the mocked useExerciseSearch ignores the term, so any submitted term surfaces it. */
function replaceExercise0WithLegPress() {
  fireEvent.click(screen.getByRole('button', { name: 'Replace Squat' }))
  fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'leg' } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  fireEvent.click(screen.getByRole('button', { name: 'Leg Press' }))
}

describe('WorkoutPage — swap re-prefill (with race guard)', () => {
  it('prefills the swapped-in exercise from its last session once the fetch resolves', async () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useExerciseSearch.mockReturnValue({ data: [legPressResult] })
    fetchLastSetsByExercise.mockResolvedValue({
      'ex-lp': [
        { weight: 200, reps: 10 },
        { weight: 200, reps: 10 },
      ],
    })
    renderAtWorkout()

    replaceExercise0WithLegPress()

    // Synchronous clear (Spec A) happens immediately, before the fetch resolves.
    expect(useSessionStore.getState().exercises[0].exerciseName).toBe('Leg Press')
    expect(useSessionStore.getState().exercises[0].sets.every((s) => s.weight == null)).toBe(true)

    await waitFor(() => expect(useSessionStore.getState().exercises[0].sets[0].weight).toBe(200))

    expect(fetchLastSetsByExercise).toHaveBeenCalledWith(['ex-lp'], 'user-1')
    const sets = useSessionStore.getState().exercises[0].sets
    expect(sets[0]).toMatchObject({ weight: 200, reps: 10 })
    expect(sets[1]).toMatchObject({ weight: 200, reps: 10 })
    // Third set has no matching last-session index (only 2 last sets), but it still ends
    // up at 200/10 via updateSet's own smart carry-forward from set[0] (all three fresh,
    // post-replace sets share the same undefined prescribedWeight/prescribedReps target).
    expect(sets[2]).toMatchObject({ weight: 200, reps: 10 })
  })

  it('drops the prefill if the user edits a set before the fetch resolves (race guard)', async () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useExerciseSearch.mockReturnValue({ data: [legPressResult] })
    let resolveFetch!: (value: Record<string, { weight: number | null; reps: number | null }[]>) => void
    fetchLastSetsByExercise.mockReturnValue(new Promise((resolve) => { resolveFetch = resolve }))
    renderAtWorkout()

    replaceExercise0WithLegPress()

    // User edits the first set before the history fetch has resolved.
    act(() => useSessionStore.getState().updateSet(0, 0, { weight: 999 }))

    act(() => resolveFetch({ 'ex-lp': [{ weight: 200, reps: 10 }, { weight: 200, reps: 10 }] }))
    await Promise.resolve()
    await Promise.resolve()

    // Prefill (200) never lands: the user's edit (which the store's own smart
    // carry-forward propagates to the other untouched sets) is preserved as-is.
    const sets = useSessionStore.getState().exercises[0].sets
    expect(sets[0].weight).toBe(999)
    expect(sets[1].weight).toBe(999)
    expect(sets[1].weight).not.toBe(200)
  })

  it('drops a stale fetch from an earlier swap when a second swap lands first (race guard keys on exerciseId, not the preserved slot id)', async () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    const exBResult: ExerciseListItem = { id: 'ex-b', name: 'Exercise B', exerciseType: 'weighted', primaryMuscles: null, equipment: null }
    const exCResult: ExerciseListItem = { id: 'ex-c', name: 'Exercise C', exerciseType: 'weighted', primaryMuscles: null, equipment: null }
    useExerciseSearch.mockReturnValue({ data: [exBResult, exCResult] })

    let resolveB!: (v: Record<string, { weight: number | null; reps: number | null }[]>) => void
    let resolveC!: (v: Record<string, { weight: number | null; reps: number | null }[]>) => void
    fetchLastSetsByExercise.mockImplementation((ids: string[]) => {
      if (ids[0] === 'ex-b') return new Promise((resolve) => { resolveB = resolve })
      if (ids[0] === 'ex-c') return new Promise((resolve) => { resolveC = resolve })
      return Promise.resolve({})
    })
    renderAtWorkout()

    // Swap slot 0 to B — fetch₁ (for ex-b) starts and is left pending. Results only render
    // once a term is submitted; the mocked useExerciseSearch ignores the term.
    fireEvent.click(screen.getByRole('button', { name: 'Replace Squat' }))
    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'ex' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(screen.getByRole('button', { name: 'Exercise B' }))
    expect(useSessionStore.getState().exercises[0].exerciseId).toBe('ex-b')

    // Before fetch₁ resolves, swap the same slot again to C — clears sets synchronously,
    // sets exerciseId to ex-c, and starts fetch₂ (for ex-c), also left pending.
    fireEvent.click(screen.getByRole('button', { name: 'Replace Exercise B' }))
    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'ex' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(screen.getByRole('button', { name: 'Exercise C' }))
    expect(useSessionStore.getState().exercises[0].exerciseId).toBe('ex-c')
    expect(useSessionStore.getState().exercises[0].sets.every((s) => s.weight == null)).toBe(true)

    // fetch₁ (B's stale fetch) resolves first. Old buggy guard (id === slotId, preserved
    // across swaps, plus "all sets untouched") would incorrectly prefill C's slot with B's
    // history here. New guard checks exerciseId and must drop it.
    act(() => resolveB({ 'ex-b': [{ weight: 999, reps: 3 }] }))
    await Promise.resolve()
    await Promise.resolve()
    expect(useSessionStore.getState().exercises[0].sets[0].weight).not.toBe(999)
    expect(useSessionStore.getState().exercises[0].sets.every((s) => s.weight == null)).toBe(true)

    // fetch₂ (C's own fetch) then resolves and correctly prefills C's slot.
    act(() => resolveC({ 'ex-c': [{ weight: 50, reps: 8 }] }))
    await waitFor(() => expect(useSessionStore.getState().exercises[0].sets[0].weight).toBe(50))
    expect(useSessionStore.getState().exercises[0].sets[0]).toMatchObject({ weight: 50, reps: 8 })
  })

  it('does not fetch or prefill when swapping in a custom-typed name (no exerciseId)', async () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Replace Squat' }))
    fireEvent.click(screen.getByRole('button', { name: '+ Custom exercise' }))
    fireEvent.change(screen.getByLabelText('Custom exercise name'), { target: { value: 'Sled Push' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add exercise' }))

    expect(useSessionStore.getState().exercises[0].exerciseName).toBe('Sled Push')
    expect(fetchLastSetsByExercise).not.toHaveBeenCalled()
    expect(useSessionStore.getState().exercises[0].sets.every((s) => s.weight == null)).toBe(true)
  })

  it('opens the SubstituteSheet (with suggested alternates) from the ⇄ button', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Substitute Squat' }))

    expect(screen.getByText('Suggested alternates')).toBeInTheDocument()
  })
})

describe('WorkoutPage — permanent exercise swap', () => {
  // A day-populated bundle: findTodayProgramExercise needs bundle.days[cursor.dayIndex] to
  // resolve the today's-day slot, so the default fixture (days: []) can't drive the permanent
  // path. cursor.dayIndex 0 -> day-1, which holds Squat (pe-1) and Push-up (pe-2).
  const dayBundle: ActiveWorkoutBundle = {
    ...bundle,
    days: [{ id: 'day-1', program_id: 'prog-fixture', name: 'Squat Day', discipline: 'strength', target: null, order_index: 0 }],
  }

  beforeEach(() => {
    mockSwapMutate.mockReset()
    useSwapProgramExercise.mockReturnValue({ mutate: mockSwapMutate, isPending: false })
    useActiveWorkout.mockReturnValue({ data: dayBundle, isLoading: false })
    fetchLastSetsByExercise.mockResolvedValue({}) // swap re-prefill: no history, resolves cleanly
  })

  it('does not write to the program when the "Change in my program" box is left unchecked', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useExerciseSearch.mockReturnValue({ data: [legPressResult] })
    renderAtWorkout()

    replaceExercise0WithLegPress()

    expect(useSessionStore.getState().exercises[0].exerciseName).toBe('Leg Press')
    expect(mockSwapMutate).not.toHaveBeenCalled()
  })

  it('repoints the program slot when the box is checked before picking', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useExerciseSearch.mockReturnValue({ data: [legPressResult] })
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Replace Squat' }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Change in my program/i }))
    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'leg' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.click(screen.getByRole('button', { name: 'Leg Press' }))

    // In-session swap still happens…
    expect(useSessionStore.getState().exercises[0].exerciseName).toBe('Leg Press')
    // …and the permanent write targets Squat's slot (pe-1) on today's day.
    expect(mockSwapMutate).toHaveBeenCalledTimes(1)
    expect(mockSwapMutate.mock.calls[0][0]).toEqual({
      programExerciseId: 'pe-1',
      newExerciseName: 'Leg Press',
      newKind: 'strength',
    })
  })

  it('hides the permanent-swap checkbox for an adhoc-added exercise (no program slot)', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    // Add an exercise not in the program, then open its Substitute sheet.
    fireEvent.click(screen.getByRole('button', { name: '+ Add exercise' }))
    fireEvent.click(screen.getByRole('button', { name: '+ Custom exercise' }))
    fireEvent.change(screen.getByLabelText('Custom exercise name'), { target: { value: 'Sled Push' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add exercise' }))

    fireEvent.click(screen.getByRole('button', { name: 'Substitute Sled Push' }))
    expect(screen.queryByRole('checkbox', { name: /Change in my program/i })).not.toBeInTheDocument()
  })
})

describe('WorkoutPage — timer popup', () => {
  it('opens TimerPopup from the session timer button and closes it via Done', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    expect(screen.queryByRole('dialog', { name: 'Adjust workout timer' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Adjust workout timer' }))
    expect(screen.getByRole('dialog', { name: 'Adjust workout timer' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog', { name: 'Adjust workout timer' })).not.toBeInTheDocument()
  })
})

describe('WorkoutPage — in-session "+ Log" button', () => {
  it('offers Climbing and Cardio but not Strength (current page)', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Log another session' }))
    expect(screen.getByRole('button', { name: 'Climbing' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cardio' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Strength workout' })).not.toBeInTheDocument()
  })

  it('picking Climbing navigates there without touching the in-progress workout', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Log another session' }))
    fireEvent.click(screen.getByRole('button', { name: 'Climbing' }))
    expect(mockNavigate).toHaveBeenCalledWith('/climbing/new')
    expect(useSessionStore.getState().status).toBe('active')
  })
})

describe('WorkoutPage — rest timer default wiring', () => {
  afterEach(() => {
    usePrefs.setState({ restTimerDefaultSeconds: 120 }) // restore default so later files aren't polluted
  })

  it('Start rest timer uses restTimerDefaultSeconds, not the timer\'s stale lastDuration', () => {
    useSessionStore.getState().startFromPrescription(prescription, meta)
    useRestTimer.getState().start(45) // simulate a prior manual use that set lastDuration to 45
    useRestTimer.getState().skip()
    usePrefs.getState().setRestTimerDefaultSeconds(180)

    renderAtWorkout()
    fireEvent.click(screen.getByLabelText('Start rest timer'))

    expect(useRestTimer.getState().remaining).toBe(180)
  })
})

describe('WorkoutPage — ad-hoc session', () => {
  it('finishing an ad-hoc session saves without advancing the program', async () => {
    useSessionStore.getState().startAdHoc({ clientId: 'adhoc-1', startedAt: new Date().toISOString() })
    useSessionStore.getState().addExercise({ exerciseName: 'Face Pulls', kind: 'strength' })
    useSessionStore.getState().updateSet(0, 0, { weight: 50, reps: 12 })
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

    await waitFor(() => expect(mockMutate).toHaveBeenCalledTimes(1))
    const [payload] = mockMutate.mock.calls[0]
    expect(payload.adhoc).toBe(true)
    expect(payload.session.program_variant).toBeNull()
    expect(payload.session.program_week).toBeNull()
    expect(payload.session.session_type).toBe('Ad-hoc workout')
    expect(payload.progressionExercises).toEqual([])
  })
})

describe('WorkoutPage — prescribed exercise with no program exercise_id', () => {
  it('mints it by name and saves its sets instead of silently dropping them', async () => {
    // "Face Pulls" isn't in the bundle's programExercises (no exercise_id), and it's prescribed
    // (not adhoc). It must still be resolved/minted so its sets are saved.
    useSessionStore.getState().startFromPrescription(
      [{ exerciseName: 'Face Pulls', sets: [{ weight: 30, reps: 15 }] }],
      meta,
    )
    renderAtWorkout()

    fireEvent.click(screen.getByRole('button', { name: 'Finish workout' }))

    await waitFor(() => expect(mockMutate).toHaveBeenCalledTimes(1))
    expect(resolveExercisesByName).toHaveBeenCalled()
    const [payload] = mockMutate.mock.calls[0]
    const facePullSets = payload.sets.filter((s: { exercise_id: string | null }) => s.exercise_id === 'ex-facepulls')
    expect(facePullSets.length).toBeGreaterThan(0)
  })
})
