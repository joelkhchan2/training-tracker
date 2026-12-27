import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { HOME_WORKOUT, localDateString } from '../../domain'
import type { DraftExerciseKind } from '../../domain'

/** One template exercise in the draft. `reps[i]` is set i's reps; 0 = not done yet. */
export interface HomeDraftExercise {
  exerciseName: string
  kind: DraftExerciseKind
  reps: number[]
}

export interface HomeWorkoutDraftState {
  /** Idempotency key for the save RPC, minted on first use and persisted, so a save retried
   *  after an app restart reuses the same session row. */
  clientId: string | null
  date: string
  /** The user chose the date themselves, so entering sets must not change it. */
  datePicked?: boolean
  notes: string
  exercises: HomeDraftExercise[]
  ensureStarted: () => string
  setReps: (exIdx: number, setIdx: number, reps: number) => void
  addSet: (exIdx: number) => void
  removeSet: (exIdx: number, setIdx: number) => void
  setDate: (date: string) => void
  setNotes: (notes: string) => void
  /** Back to a blank template with a new key, after a successful save. */
  reset: () => void
}

export function templateExercises(): HomeDraftExercise[] {
  return HOME_WORKOUT.map((item) => ({
    exerciseName: item.exerciseName,
    kind: item.kind,
    reps: Array.from({ length: Math.max(1, item.sets) }, () => 0),
  }))
}

function freshDraft(): Pick<HomeWorkoutDraftState, 'clientId' | 'date' | 'datePicked' | 'notes' | 'exercises'> {
  return { clientId: null, datePicked: false, date: localDateString(), notes: '', exercises: templateExercises() }
}

function mapExercise(state: HomeWorkoutDraftState, exIdx: number, fn: (reps: number[]) => number[]) {
  return { exercises: state.exercises.map((ex, i) => (i === exIdx ? { ...ex, reps: fn(ex.reps) } : ex)) }
}

/** The home workout's own draft, persisted to localStorage so sets entered at different times
 *  of the day survive closing the app. Deliberately separate from the gym/climbing strength
 *  session store: it has no timer, no program link, and never shows up on those screens.
 *  Cleared only by a successful save. */
export const useHomeWorkoutDraft = create<HomeWorkoutDraftState>()(
  persist(
    (set, get) => ({
      ...freshDraft(),
      ensureStarted: () => {
        const existing = get().clientId
        if (existing) return existing
        const id = crypto.randomUUID()
        set({ clientId: id })
        return id
      },
      setReps: (exIdx, setIdx, reps) =>
        set((state) => ({
          ...mapExercise(state, exIdx, (r) => r.map((v, i) => (i === setIdx ? reps : v))),
          // The workout's day is the day of its first set, not the day the draft was created (the
          // last save): otherwise a session done days later is filed under the old date.
          ...(!state.datePicked && state.exercises.every((ex) => ex.reps.every((n) => n === 0)) ? { date: localDateString() } : {}),
        })),
      addSet: (exIdx) => set((state) => mapExercise(state, exIdx, (r) => [...r, 0])),
      removeSet: (exIdx, setIdx) =>
        set((state) => mapExercise(state, exIdx, (r) => (r.length <= 1 ? r : r.filter((_, i) => i !== setIdx)))),
      setDate: (date) => { if (date) set({ date, datePicked: true }) },
      setNotes: (notes) => set({ notes }),
      reset: () => set({ ...freshDraft() }),
    }),
    {
      name: 'tt-home-workout-draft',
      partialize: (state) => ({
        clientId: state.clientId,
        date: state.date,
        datePicked: state.datePicked,
        notes: state.notes,
        exercises: state.exercises,
      }),
    },
  ),
)
