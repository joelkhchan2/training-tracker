import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { HOME_WORKOUT } from '../../domain'
import type { DraftExerciseKind } from '../../domain'

/** One template exercise in the draft. `reps[i]` is set i's reps; 0 = not done yet. */
export interface HomeDraftExercise {
  exerciseName: string
  kind: DraftExerciseKind
  reps: number[]
}

/** Local-calendar YYYY-MM-DD (not UTC, so a late-evening set doesn't land on tomorrow). */
function todayLocal(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export interface HomeWorkoutDraftState {
  /** Idempotency key for the save RPC, minted on first use and persisted, so a save retried
   *  after an app restart reuses the same session row. */
  clientId: string | null
  date: string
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

function freshDraft(): Pick<HomeWorkoutDraftState, 'clientId' | 'date' | 'notes' | 'exercises'> {
  return { clientId: null, date: todayLocal(), notes: '', exercises: templateExercises() }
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
        set((state) => mapExercise(state, exIdx, (r) => r.map((v, i) => (i === setIdx ? reps : v)))),
      addSet: (exIdx) => set((state) => mapExercise(state, exIdx, (r) => [...r, 0])),
      removeSet: (exIdx, setIdx) =>
        set((state) => mapExercise(state, exIdx, (r) => (r.length <= 1 ? r : r.filter((_, i) => i !== setIdx)))),
      setDate: (date) => set({ date }),
      setNotes: (notes) => set({ notes }),
      reset: () => set({ ...freshDraft() }),
    }),
    {
      name: 'tt-home-workout-draft',
      partialize: (state) => ({
        clientId: state.clientId,
        date: state.date,
        notes: state.notes,
        exercises: state.exercises,
      }),
    },
  ),
)
