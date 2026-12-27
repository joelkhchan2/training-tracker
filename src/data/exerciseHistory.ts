import { useQuery } from '@tanstack/react-query'
import { epley1RM, openSlot, round1 } from '../domain'
import { getSupabase } from './supabase'
import type { ActiveWorkoutBundle } from './queries'
import type { PrescribedExercise } from '../domain/types'

export interface ExerciseHistorySession {
  sessionId: string
  date: string
  /** The program day it was logged as ("Gym A"), or 'Ad-hoc'. */
  sessionType?: string | null
  sets: { weight: number | null; reps: number | null; durationSeconds: number | null; isWarmup: boolean }[]
  e1rm: number
  volume: number
}

interface HistoryRow {
  session_id: string
  date: string
  session_type?: string | null
  set_number: number
  weight: number | null
  reps: number | null
  duration_seconds: number | null
  is_warmup: boolean
}

/** Pure: group flat rows (each carrying its session date) into sessions newest-first (up to `limit`). Sets
 *  are ordered by set_number; e1RM (top epley) + volume computed over non-warmup sets only (warmup
 *  sets stay in `sets` for display). */
export function buildExerciseHistory(rows: HistoryRow[], limit = 10): ExerciseHistorySession[] {
  const bySession = new Map<string, ExerciseHistorySession>()
  for (const r of rows) {
    let s = bySession.get(r.session_id)
    if (!s) { s = { sessionId: r.session_id, date: r.date, ...(r.session_type ? { sessionType: r.session_type } : {}), sets: [], e1rm: 0, volume: 0 }; bySession.set(r.session_id, s) }
    s.sets.push({ weight: r.weight, reps: r.reps, durationSeconds: r.duration_seconds, isWarmup: r.is_warmup })
  }
  const sessions = [...bySession.values()]
  for (const s of sessions) {
    let top = 0
    let vol = 0
    for (const set of s.sets) {
      if (set.isWarmup || set.weight == null || set.reps == null) continue
      top = Math.max(top, epley1RM(set.weight, set.reps))
      vol += set.weight * set.reps
    }
    s.e1rm = round1(top)
    s.volume = vol
  }
  sessions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)) // newest-first
  return sessions.slice(0, limit)
}

/** Flattens the `select` (embeds `sessions(date)`), ordered by set_number, into HistoryRows. */
function toHistoryRows(data: unknown[]): HistoryRow[] {
  return (data ?? []).map((r) => {
    const row = r as { session_id: string; set_number: number; weight: number | null; reps: number | null; duration_seconds: number | null; is_warmup: boolean; sessions: { date: string; session_type?: string | null } | null }
    return { session_id: row.session_id, set_number: row.set_number, weight: row.weight, reps: row.reps, duration_seconds: row.duration_seconds ?? null, is_warmup: row.is_warmup, date: row.sessions?.date ?? '', session_type: row.sessions?.session_type ?? null }
  })
}

/** Enough sessions to see a stall on an exercise trained on several program days. */
const HISTORY_KEPT = 40

/** Render-time hook: an exercise's recent-session history (hint + history sheet). */
export function useExerciseHistory(exerciseId: string | null, userId: string | undefined) {
  return useQuery({
    queryKey: ['exerciseHistory', exerciseId, userId],
    enabled: !!exerciseId && !!userId,
    queryFn: async (): Promise<ExerciseHistorySession[]> => {
      const { data, error } = await getSupabase()
        .from('strength_sets')
        .select('session_id, set_number, weight, reps, duration_seconds, is_warmup, sessions(date, session_type)')
        .eq('exercise_id', exerciseId!)
        .eq('user_id', userId!)
        .order('set_number', { ascending: true })
      if (error) throw error
      return buildExerciseHistory(toHistoryRows(data ?? []), HISTORY_KEPT)
    },
  })
}

/** Event-handler fetch (start autofill + swap re-prefill): each exercise's LAST session's ordered
 *  non-warmup working sets, preferring the last session of the same program day (`sessionType`): pull-ups
 *  can be heavy on one day and unweighted on another. Not a hook — called imperatively. */
export async function fetchLastSetsByExercise(
  exerciseIds: string[],
  userId: string,
  sessionType?: string,
): Promise<Record<string, { weight: number | null; reps: number | null; durationSeconds: number | null }[]>> {
  const result: Record<string, { weight: number | null; reps: number | null; durationSeconds: number | null }[]> = {}
  if (exerciseIds.length === 0) return result
  const { data, error } = await getSupabase()
    .from('strength_sets')
    .select('exercise_id, session_id, set_number, weight, reps, duration_seconds, is_warmup, sessions(date, session_type)')
    .in('exercise_id', exerciseIds)
    .eq('user_id', userId)
    .order('set_number', { ascending: true })
  if (error) throw error
  const byExercise = new Map<string, HistoryRow[]>()
  for (const r of data ?? []) {
    const row = r as { exercise_id: string } & Record<string, unknown>
    const list = byExercise.get(row.exercise_id) ?? []
    list.push(toHistoryRows([r])[0])
    byExercise.set(row.exercise_id, list)
  }
  for (const [id, rows] of byExercise) {
    const sessions = buildExerciseHistory(rows, Infinity)
    const latest = sessions.find((s) => sessionType && s.sessionType === sessionType) ?? sessions[0]
    if (!latest) continue
    result[id] = latest.sets.filter((s) => !s.isWarmup).map((s) => ({ weight: s.weight, reps: s.reps, durationSeconds: s.durationSeconds }))
  }
  return result
}

/** Pure: prefill each prescribed set from the same-index set of that exercise's last session,
 *  matched by NAME. What carries over depends on how the exercise loads:
 *   - Weighted (last set had a weight): fill the missing load; the prescribed reps stay the target.
 *   - Bodyweight (slot has no prescribed load and last set had none): reps ARE the progression, so carry last session's reps —
 *     overriding any prescribed rep count, which for bodyweight is only a soft target.
 *   - Timed (last set had a duration): the hold IS the progression, so carry last session's
 *     duration, overriding the prescribed hold (also a soft target). Runs independently so a
 *     weighted-time hold carries both its load and its duration.
 *  A weighted lift's own %-weight and rep target stay authoritative; unmatched indices untouched. */
export function applyAutofill(
  prescription: PrescribedExercise[],
  lastSetsByName: Record<string, { weight: number | null; reps: number | null; durationSeconds: number | null }[]>,
): PrescribedExercise[] {
  const empty = (v: number | null | undefined) => v == null || v === 0
  const used: Record<string, number> = {}
  return prescription.map((ex) => {
    const all = lastSetsByName[ex.exerciseName]
    if (!all) return ex
    // The same exercise twice in a day (top sets, then back-off): the later slot was done after the
    // earlier one's sets, so it must not start again from the first.
    const before = used[ex.exerciseName] ?? 0
    used[ex.exerciseName] = before + ex.sets.length
    const last = before > 0 ? all.slice(Math.max(before, all.length - ex.sets.length)) : all
    const open = openSlot(ex.sets)
    return {
      ...ex,
      ...(open ? { open } : {}),
      sets: ex.sets.map((s, i) => {
        const l = last[i]
        if (!l) return s
        let next = s
        if (empty(s.weight) && !empty(l.weight)) {
          next = { ...next, weight: l.weight as number } // weighted: carry last load, keep prescribed reps
        } else if (s.weight == null && empty(l.weight) && l.reps != null) {
          next = { ...next, reps: l.reps } // bodyweight: reps are the load — carry them (override target)
        }
        if (l.durationSeconds != null) {
          next = { ...next, durationSeconds: l.durationSeconds } // timed: hold is the progression — carry it (override)
        }
        return next
      }),
    }
  })
}

/** Pure: name→exercise_id for TODAY's program day only (not the whole program), for read-only
 *  hint/history resolution. */
export function buildTodayExerciseIdMap(bundle: ActiveWorkoutBundle): Record<string, string> {
  const todayDayId = bundle.days[bundle.cursor.dayIndex]?.id
  const map: Record<string, string> = {}
  if (!todayDayId) return map
  for (const pe of bundle.programExercises) {
    if (pe.program_day_id !== todayDayId || !pe.exercise_id) continue
    const name = bundle.exercisesById[pe.exercise_id]?.name
    if (name) map[name] = pe.exercise_id
  }
  return map
}
