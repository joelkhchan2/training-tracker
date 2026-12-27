import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { exerciseKey, localDateString, QUICK_SETS_SESSION_TYPE } from '../domain'
import type { DraftExerciseKind } from '../domain/programDraft'
import type { GameData } from './game'
import { invalidateTraining } from './invalidateTraining'
import { resolveExercisesByName } from './resolveDraftExercises'
import type { DetailSet } from './sessionDetail'
import { getSupabase } from './supabase'

export interface QuickSetValues { weight: number | null; reps: number | null; durationSeconds: number | null }
export interface QuickSet extends QuickSetValues { id: string; exerciseName: string }
export interface QuickSetInput extends QuickSetValues {
  /** Made by the client, so saving the same set again after a lost reply adds nothing. */
  id: string
  exercise: { exerciseName: string; kind: DraftExerciseKind; exerciseId?: string }
  /** When it was done. */
  at: Date
}

type SessionWithSets = { id: string; strength_sets: { id: string; exercise_id: string | null }[] }

/** The day's quick-set session, found by type and date so one that was re-dated in History is left alone. */
async function findSession(userId: string, date: string): Promise<SessionWithSets | null> {
  const { data, error } = await getSupabase().from('sessions').select('id, strength_sets(id, exercise_id)')
    .eq('user_id', userId).eq('session_type', QUICK_SETS_SESSION_TYPE).eq('date', date).order('created_at').limit(1)
  if (error) throw error
  return (data as unknown as SessionWithSets[] | null)?.[0] ?? null
}

/** Adds one set to the day's quick-set session, creating the session with the first one. Each write is
 *  an insert of its own row, so a set never replaces another one logged on a second device. */
export async function addQuickSet(set: QuickSetInput, userId: string): Promise<void> {
  const sb = getSupabase()
  const { exerciseName, kind } = set.exercise
  const exerciseId = set.exercise.exerciseId ?? (await resolveExercisesByName([{ name: exerciseName, kind }], userId))[exerciseName]
  const date = localDateString(set.at)
  let session = await findSession(userId, date)
  if (!session) {
    const { error } = await sb.from('sessions').upsert({
      user_id: userId, client_id: `quick-${set.id}`, discipline: 'strength', session_type: QUICK_SETS_SESSION_TYPE,
      date, start_time: set.at.toISOString(), status: 'completed',
    }, { onConflict: 'user_id,client_id', ignoreDuplicates: true })
    if (error) throw error
    session = await findSession(userId, date)
    if (!session) throw new Error('Could not save. Please try again.')
  }
  const { error } = await sb.from('strength_sets').upsert({
    id: set.id, user_id: userId, session_id: session.id, exercise_id: exerciseId,
    set_number: session.strength_sets.filter(s => s.exercise_id === exerciseId && s.id !== set.id).length + 1,
    order_index: session.strength_sets.length,
    weight: set.weight, reps: set.reps, duration_seconds: set.durationSeconds, is_warmup: false,
  }, { onConflict: 'id', ignoreDuplicates: true })
  if (error) throw error
}

/** Takes a set back, and the session with it when it was the only one. */
export async function removeQuickSet(id: string, userId: string, date: string): Promise<void> {
  const sb = getSupabase()
  const { error } = await sb.from('strength_sets').delete().eq('id', id)
  if (error) throw error
  const session = await findSession(userId, date)
  if (!session || session.strength_sets.length > 0) return
  const { error: sessionError } = await sb.from('sessions').delete().eq('id', session.id)
  if (sessionError) throw sessionError
}

/** The sets quick-added on a day, oldest first. */
export function useQuickSets(userId: string | undefined, date: string) {
  return useQuery<QuickSet[]>({
    queryKey: ['quickSets', userId, date],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await getSupabase().from('strength_sets')
        .select('id, weight, reps, duration_seconds, exercises(name), sessions!inner(session_type, date)')
        .eq('user_id', userId as string).eq('sessions.session_type', QUICK_SETS_SESSION_TYPE).eq('sessions.date', date).order('order_index').order('created_at')
      if (error) throw error
      type Row = { id: string; weight: number | null; reps: number | null; duration_seconds: number | null; exercises: { name: string } | null }
      return ((data ?? []) as unknown as Row[]).map(s => ({
        id: s.id, exerciseName: s.exercises?.name ?? 'Exercise', weight: s.weight == null ? null : Number(s.weight), reps: s.reps, durationSeconds: s.duration_seconds,
      }))
    },
  })
}

export function useAddQuickSet(userId: string | undefined) {
  const qc = useQueryClient()
  return useMutation<void, Error, QuickSetInput>({
    mutationFn: async (set) => { if (userId) await addQuickSet(set, userId) },
    onSuccess: () => invalidateTraining(qc),
  })
}

export function useRemoveQuickSet(userId: string | undefined) {
  const qc = useQueryClient()
  return useMutation<void, Error, { id: string; date: string }>({
    mutationFn: async ({ id, date }) => { if (userId) await removeQuickSet(id, userId, date) },
    onSettled: () => invalidateTraining(qc),
  })
}

/** What was done last time for this exercise (its last working set), to start the fields from. */
export function lastSetOf(data: Pick<GameData, 'sessions' | 'sets'> | undefined, exerciseName: string): QuickSetValues | null {
  if (!data) return null
  const at = new Map(data.sessions.map(s => [s.id, s.at]))
  const key = exerciseKey(exerciseName)
  let best: { at: string; set: QuickSetValues } | null = null
  for (const s of data.sets) {
    const when = at.get(s.sessionId)
    if (s.isWarmup || !when || exerciseKey(s.exerciseName) !== key || (best && when < best.at)) continue
    best = { at: when, set: { weight: s.weight, reps: s.reps, durationSeconds: s.durationSeconds } }
  }
  return best?.set ?? null
}

/** In the shape `formatSet` prints. */
export const asDetailSet = (s: QuickSetValues): DetailSet => ({ weight: s.weight, reps: s.reps, durationSeconds: s.durationSeconds, rpe: null, isWarmup: false })
