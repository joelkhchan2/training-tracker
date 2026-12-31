import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cardioSeconds, formatPace, parseVGrade } from '../domain'
import { getSupabase } from './supabase'
import { invalidateTraining } from './invalidateTraining'
import { fetchAll } from './fetchAll'
import type { CardioActivityRow, SessionRow } from './types'

export interface CardioHistoryRow {
  kind: 'cardio'
  id: string
  date: string
  activity: string
  durationMinutes: number | null
  durationSeconds: number | null
  distanceKm: number | null
  pace: string | null
}

export interface StrengthHistoryRow {
  kind: 'strength'
  id: string
  date: string
  label: string
  setCount: number
}

export interface ClimbingHistoryRow {
  kind: 'climbing'
  id: string
  date: string
  breakdown: string
  totalSends: number
  totalAttempts: number
}

export type HistoryRow = CardioHistoryRow | StrengthHistoryRow | ClimbingHistoryRow

type HistorySession = Pick<SessionRow, 'id' | 'discipline' | 'date' | 'session_type' | 'duration_minutes'>
type HistoryActivity = Pick<CardioActivityRow, 'activity' | 'duration_minutes' | 'duration_seconds' | 'distance_km'>

/** Pure: renders SENT grades (count > 0) as a highest-grade-first summary ("V4×3, V3×2") and the
 *  session's total sends + attempts. Zero-send (projecting) grades are excluded from the string
 *  (no "×0"); the view uses totalAttempts to describe a projecting-only session. Unparseable
 *  grades are dropped. */
export function buildClimbingBreakdown(
  grades: { grade: string; count: number; attempts: number }[],
): { breakdown: string; totalSends: number; totalAttempts: number } {
  const parsed = grades
    .map((g) => ({ n: parseVGrade(g.grade), count: g.count, attempts: g.attempts }))
    .filter((g): g is { n: number; count: number; attempts: number } => g.n !== null)
    .sort((a, b) => b.n - a.n)
  const breakdown = parsed.filter((g) => g.count > 0).map((g) => `V${g.n}×${g.count}`).join(', ')
  const totalSends = parsed.reduce((sum, g) => sum + g.count, 0)
  const totalAttempts = parsed.reduce((sum, g) => sum + g.attempts, 0)
  return { breakdown, totalSends, totalAttempts }
}

/** Pure: turns already-fetched sessions (ordered newest-first) + their joined cardio
 *  activity / strength set-count / climbing sends into display rows; order is preserved. */
export function buildHistoryRows(
  sessions: HistorySession[],
  cardioBySession: Map<string, HistoryActivity>,
  setCountBySession: Map<string, number>,
  climbingBySession: Map<string, { grade: string; count: number; attempts: number }[]> = new Map(),
): HistoryRow[] {
  const rows: HistoryRow[] = []
  for (const s of sessions) {
    if (s.discipline === 'cardio') {
      const act = cardioBySession.get(s.id)
      const time = { durationMinutes: act?.duration_minutes ?? s.duration_minutes ?? null, durationSeconds: act?.duration_seconds ?? null }
      const distance = act?.distance_km ?? null
      rows.push({
        kind: 'cardio',
        id: s.id,
        date: s.date,
        activity: act?.activity ?? 'Cardio',
        ...time,
        distanceKm: distance,
        pace: formatPace(act?.activity ?? 'Cardio', cardioSeconds(time), distance),
      })
    } else if (s.discipline === 'strength') {
      rows.push({
        kind: 'strength',
        id: s.id,
        date: s.date,
        label: s.session_type ?? 'Strength',
        setCount: setCountBySession.get(s.id) ?? 0,
      })
    } else if (s.discipline === 'climbing') {
      const { breakdown, totalSends, totalAttempts } = buildClimbingBreakdown(climbingBySession.get(s.id) ?? [])
      rows.push({ kind: 'climbing', id: s.id, date: s.date, breakdown, totalSends, totalAttempts })
    }
  }
  return rows
}

/** Fetches the viewer's strength + cardio + climbing sessions newest-first and assembles History
 *  rows. Batches the child reads (activities, set counts, sends) by session id, like fetchActiveWorkout. */
export function useSessionHistory(userId: string | undefined) {
  return useQuery({
    queryKey: ['sessionHistory', userId],
    enabled: !!userId,
    queryFn: async (): Promise<HistoryRow[]> => {
      const supabase = getSupabase()
      const { data, error } = await supabase
        .from('sessions')
        .select('id, discipline, date, session_type, duration_minutes, start_time')
        .eq('user_id', userId as string)
        .in('discipline', ['strength', 'cardio', 'climbing'])
        .order('date', { ascending: false })
        .order('start_time', { ascending: false })
      if (error) throw error
      const sessions = (data ?? []) as (HistorySession & { start_time: string })[]

      const cardioIds = sessions.filter(s => s.discipline === 'cardio').map(s => s.id)
      const strengthIds = sessions.filter(s => s.discipline === 'strength').map(s => s.id)
      const cardioBySession = new Map<string, HistoryActivity>()
      const setCountBySession = new Map<string, number>()

      if (cardioIds.length > 0) {
        const { data: acts, error: aErr } = await supabase
          .from('cardio_activities')
          .select('session_id, activity, duration_minutes, duration_seconds, distance_km')
          .in('session_id', cardioIds)
        if (aErr) throw aErr
        for (const a of acts ?? []) cardioBySession.set(a.session_id as string, a as HistoryActivity)
      }

      if (strengthIds.length > 0) {
        // Paged: PostgREST caps a response at 1000 rows, which silently showed "0 sets" on the
        // sessions past the cap. By user, not an id list, so the URL stays short as history grows.
        const sets = await fetchAll<{ session_id: string }>((f, t) => supabase
          .from('strength_sets')
          .select('session_id', { count: 'exact' })
          .eq('user_id', userId as string)
          .order('id')
          .range(f, t))
        for (const row of sets) {
          const id = row.session_id
          setCountBySession.set(id, (setCountBySession.get(id) ?? 0) + 1)
        }
      }

      const climbingIds = sessions.filter(s => s.discipline === 'climbing').map(s => s.id)
      const climbingBySession = new Map<string, { grade: string; count: number; attempts: number }[]>()
      if (climbingIds.length > 0) {
        const sends = await fetchAll<{ session_id: string; grade: string; count: number; attempts: number }>((f, t) => supabase
          .from('climbing_sends')
          .select('session_id, grade, count, attempts', { count: 'exact' })
          .eq('user_id', userId as string)
          .order('id')
          .range(f, t))
        for (const row of sends) {
          const id = row.session_id as string
          const arr = climbingBySession.get(id) ?? []
          arr.push({ grade: row.grade as string, count: row.count as number, attempts: row.attempts as number })
          climbingBySession.set(id, arr)
        }
      }

      return buildHistoryRows(sessions, cardioBySession, setCountBySession, climbingBySession)
    },
  })
}

/** After a climbing session that set the stored hardest-grade record is deleted (or loses that
 *  grade), rebuilds the record from the sends that are left, so a mistyped V12 does not count
 *  forever. `previous` is what the record was before that session: a grade that predates the
 *  logged history is kept. */
export async function rebuildMaxGradeRecord(record: { id: string; previous_value: number | null }, userId: string): Promise<void> {
  const sb = getSupabase()
  const sends = await fetchAll<{ grade: string; session_id: string; sessions: { date: string } | null }>((f, t) => sb
    .from('climbing_sends')
    .select('grade, session_id, sessions(date)', { count: 'exact' })
    .eq('user_id', userId)
    .gt('count', 0)
    .order('id')
    .range(f, t) as never)
  let best: { value: number; sessionId: string; date: string } | null = null
  for (const s of sends) {
    const value = parseVGrade(s.grade)
    if (value == null || !s.sessions) continue
    if (!best || value > best.value || (value === best.value && s.sessions.date < best.date)) best = { value, sessionId: s.session_id, date: s.sessions.date }
  }
  const prev = record.previous_value == null ? null : Number(record.previous_value)
  const patch = best && (prev == null || best.value >= prev)
    ? { value: best.value, previous_value: null, session_id: best.sessionId, date_achieved: best.date }
    : prev != null ? { value: prev, previous_value: null, session_id: null } : null
  const { error } = patch
    ? await sb.from('personal_records').update(patch).eq('id', record.id)
    : await sb.from('personal_records').delete().eq('id', record.id)
  if (error) throw error
}

/** Deletes a session of any discipline; RLS restricts it to the owner and the DB cascades to the
 *  child rows. The program cursor and training maxes are not rewound. */
export function useDeleteSession() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, string>({
    mutationFn: async (sessionId) => {
      const sb = getSupabase()
      const { data: records, error: prError } = await sb
        .from('personal_records').select('id, user_id, previous_value').eq('session_id', sessionId).eq('pr_type', 'max_v_grade')
      if (prError) throw prError
      const { error } = await sb.from('sessions').delete().eq('id', sessionId)
      if (error) throw error
      for (const r of records ?? []) await rebuildMaxGradeRecord(r, r.user_id)
    },
    onSettled: () => invalidateTraining(queryClient),
  })
}

/** Corrects a saved session's date or length (own-row update; the sets and sends are untouched). */
export function useUpdateSession() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, { sessionId: string; date: string; durationMinutes?: number | null }>({
    mutationFn: async ({ sessionId, date, durationMinutes }) => {
      const patch: Record<string, unknown> = { date }
      if (durationMinutes !== undefined) patch.duration_minutes = durationMinutes
      const { data, error } = await getSupabase().from('sessions').update(patch).eq('id', sessionId).select('id')
      if (error) throw error
      if (!data || data.length === 0) throw new Error('Session not found')
    },
    onSettled: () => invalidateTraining(queryClient),
  })
}
