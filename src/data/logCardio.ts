import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { Cursor } from '../domain'
import { invalidateTraining } from './invalidateTraining'
import { getSupabase } from './supabase'
import type { TrainingMaxUpdate } from './mutations'
import { writeTrainingMaxBumps } from './trainingMaxes'

export interface LogCardioInput {
  clientId: string
  date: string
  activity: string
  /** Whole minutes, for older rows' sake. With `durationSeconds` the server derives it instead. */
  durationMinutes: number | null
  /** The exact time. Null = only whole minutes are known. */
  durationSeconds: number | null
  distanceKm: number | null
  notes: string | null
  /** Program-linked advance (from Home's day card). Omitted for ad-hoc tab logs. When present,
   *  the RPC advances program_state.cursor in the same transaction. */
  nextCursor?: Cursor
  lastAdvanceKey?: string
  /** Training-max bumps due because this save completes a bump point (see `planTrainingMaxBump`).
   *  Written directly after the RPC succeeds; omit/empty when none are due. */
  trainingMaxUpdates?: TrainingMaxUpdate[]
}

/** Saves a cardio session via the atomic, idempotent `log_cardio` RPC, then refreshes everything
 *  derived from training. Returns the
 *  session id. */
export function useLogCardio() {
  const queryClient = useQueryClient()
  return useMutation<string, Error, LogCardioInput>({
    mutationFn: async ({ clientId, date, activity, durationMinutes, durationSeconds, distanceKm, notes, nextCursor, lastAdvanceKey, trainingMaxUpdates }) => {
      const params: Record<string, unknown> = {
        p_client_id: clientId,
        p_date: date,
        p_activity: activity,
        p_duration_minutes: durationMinutes,
        p_duration_seconds: durationSeconds,
        p_distance_km: distanceKm,
        p_notes: notes,
      }
      if (nextCursor) {
        params.p_next_cursor = nextCursor
        params.p_last_advance_key = lastAdvanceKey ?? null
      }
      const { data, error } = await getSupabase().rpc('log_cardio', params)
      if (error) throw error
      if (nextCursor && trainingMaxUpdates) await writeTrainingMaxBumps(trainingMaxUpdates)
      return data as string
    },
    onSuccess: () => invalidateTraining(queryClient),
  })
}

/** Corrects a saved cardio session: activity, time, distance and date in one step. It is the same save
 *  under the session's own idempotency key, so the row is replaced, never duplicated, and the program
 *  is left alone. */
export function useUpdateCardio() {
  const queryClient = useQueryClient()
  return useMutation<void, Error, Omit<LogCardioInput, 'clientId' | 'nextCursor' | 'lastAdvanceKey' | 'trainingMaxUpdates'> & { sessionId: string }>({
    mutationFn: async ({ sessionId, date, activity, durationMinutes, durationSeconds, distanceKm, notes }) => {
      const sb = getSupabase()
      const { data, error } = await sb.from('sessions').select('client_id').eq('id', sessionId).maybeSingle()
      if (error) throw error
      if (!data) throw new Error('Session not found')
      const { error: saveError } = await sb.rpc('log_cardio', {
        p_client_id: (data as { client_id: string }).client_id,
        p_date: date,
        p_activity: activity,
        p_duration_minutes: durationMinutes,
        p_duration_seconds: durationSeconds,
        p_distance_km: distanceKm,
        p_notes: notes,
      })
      if (saveError) throw saveError
    },
    onSettled: () => invalidateTraining(queryClient),
  })
}
