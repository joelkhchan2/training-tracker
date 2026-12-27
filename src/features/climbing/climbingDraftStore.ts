import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { localDateString } from '../../domain'

/** Per-grade counts. `attempts`/`sends` are new problems; `repeatAttempts`/`repeatSends` are
 *  problems already sent before. The repeat fields are optional so a draft persisted before they
 *  existed still loads (read as 0). */
export interface GradeEntry {
  attempts: number
  sends: number
  repeatAttempts?: number
  repeatSends?: number
}

export interface ClimbingDraftState {
  /** Stable idempotency key for the save RPC — minted once per draft (see `ensureStarted`) and
   *  persisted, so a save retried after an app restart hits the same on-conflict row instead of
   *  minting a duplicate session. Reset to a fresh id when the draft is cleared. */
  clientId: string | null
  /** Per-grade attempts/sends, keyed by V-grade number. */
  entries: Record<number, GradeEntry>
  notes: string
  date: string
  /** The user chose the date themselves, so entering counts must not change it. */
  datePicked?: boolean
  /** Highest grade tried in the last saved session (an easy day lowers it by one at most): which grades to offer first next time. */
  lastTopGrade?: number
  /** Mints `clientId` on first use and returns the id to save under. Idempotent: an already
   *  started draft keeps its id, so calling this on every mount + at save time is safe. */
  ensureStarted: () => string
  patch: (grade: number, field: keyof GradeEntry, value: number) => void
  /** One tap: a send (which is also an attempt) or a try, on a new problem or a repeat. `delta` -1
   *  takes it back. */
  tap: (grade: number, kind: 'sent' | 'tried', repeat: boolean, delta?: 1 | -1) => void
  setNotes: (notes: string) => void
  setDate: (date: string) => void
  /** Clears the draft back to a fresh, empty state with a new idempotency key — called after a
   *  successful save so the next climbing log starts blank rather than resurrecting saved numbers. */
  reset: () => void
}

function freshDraft(): Pick<ClimbingDraftState, 'clientId' | 'entries' | 'notes' | 'date' | 'datePicked'> {
  return { clientId: null, entries: {}, notes: '', date: localDateString(), datePicked: false }
}

const isEmpty = (entries: Record<number, GradeEntry>) =>
  Object.values(entries).every((e) => !e.attempts && !e.sends && !e.repeatAttempts && !e.repeatSends)

/** A session's day is the day of its first climb, not the day the blank draft was created (the last
 *  save): otherwise a session done days later is filed under the old date. */
const dateOnFirstEntry = (s: Pick<ClimbingDraftState, 'entries' | 'datePicked'>) =>
  (!s.datePicked && isEmpty(s.entries) ? { date: localDateString() } : {})

/** Persisted draft for the in-progress climbing log. Mirrors the workout session store's
 *  localStorage persistence so a half-entered climbing session survives closing/backgrounding
 *  the app (and a mid-entry reload) instead of resetting — the same "resume where you left off"
 *  behavior the strength workout screen already has. Cleared on a successful save. */
export const useClimbingDraft = create<ClimbingDraftState>()(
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
      patch: (grade, field, value) => {
        set((state) => {
          const current = state.entries[grade] ?? { attempts: 0, sends: 0 }
          return { ...dateOnFirstEntry(state), entries: { ...state.entries, [grade]: { ...current, [field]: value } } }
        })
      },
      tap: (grade, kind, repeat, delta = 1) => {
        set((state) => {
          const e = state.entries[grade] ?? { attempts: 0, sends: 0 }
          const a = repeat ? 'repeatAttempts' : 'attempts', s = repeat ? 'repeatSends' : 'sends'
          const next = { ...e, [a]: Math.max(0, (e[a] ?? 0) + delta), [s]: Math.max(0, (e[s] ?? 0) + (kind === 'sent' ? delta : 0)) }
          return { ...dateOnFirstEntry(state), entries: { ...state.entries, [grade]: next } }
        })
      },
      setNotes: (notes) => set({ notes }),
      setDate: (date) => { if (date) set({ date, datePicked: true }) },
      reset: () => set((state) => {
        const tried = Object.entries(state.entries).filter(([, e]) => (e.attempts || e.repeatAttempts || e.sends || e.repeatSends)).map(([g]) => Number(g))
        return { ...freshDraft(), lastTopGrade: tried.length > 0 ? Math.max(...tried, (state.lastTopGrade ?? 0) - 1) : state.lastTopGrade }
      }),
    }),
    {
      name: 'tt-climbing-draft',
      partialize: (state) => ({
        clientId: state.clientId,
        entries: state.entries,
        notes: state.notes,
        date: state.date,
        datePicked: state.datePicked,
        lastTopGrade: state.lastTopGrade,
      }),
    },
  ),
)
