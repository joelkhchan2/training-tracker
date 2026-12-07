import { useMutation, useQueryClient } from '@tanstack/react-query'
import { getSupabase } from './supabase'

export interface TrainingMaxEdit {
  key: string
  /** New training-max value, in lb (canonical). */
  value: number
  /** The value before this edit, stored as `prev_value` for history/display. Null when the
   *  user had no max on file for this key yet. */
  prevValue: number | null
}

export interface UpdateTrainingMaxesInput {
  updates: TrainingMaxEdit[]
}

/**
 * Directly edits the user's training maxes — the weights every percentage-scheme lift (5/3/1
 * etc.) is calculated from. Until now the only thing that changed a training max was the
 * automatic per-cycle bump; there was no way to set one by hand after testing a new max,
 * deloading, or correcting a bad number. This upserts each edited `training_maxes` row as
 * `auth.uid()` (own-row RLS), recording the previous value in `prev_value`, and invalidates the
 * active-workout bundle so the next prescription reflects the new numbers immediately.
 */
export function useUpdateTrainingMaxes() {
  const queryClient = useQueryClient()

  return useMutation<{ userId: string }, Error, UpdateTrainingMaxesInput>({
    mutationFn: async ({ updates }) => {
      const supabase = getSupabase()

      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError) throw userError
      const userId = userData?.user?.id
      if (!userId) throw new Error('Not authenticated')

      if (updates.length === 0) return { userId }

      const rows = updates.map((u) => ({
        user_id: userId,
        key: u.key,
        value: u.value,
        prev_value: u.prevValue,
      }))

      const { error } = await supabase.from('training_maxes').upsert(rows, { onConflict: 'user_id,key' })
      if (error) throw error

      return { userId }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['activeWorkout'] })
    },
  })
}

/** One automatic bump row — absolute new value plus the pre-bump value (same shape the
 *  `log_workout` RPC takes as `p_training_maxes`). */
export interface TrainingMaxBumpRow {
  key: string
  value: number
  prev_value: number
}

/** Writes automatic training-max bumps directly (own-row upsert), for the save paths that have no
 *  RPC slot for them: climbing/cardio logs and a skipped day. `log_workout` is the exception — it
 *  takes the bumps in-transaction. Values are ABSOLUTE, so a replay re-writes the same numbers
 *  rather than bumping twice.
 *
 *  Not atomic with the cursor advance that triggered it, so it never throws: by the time this
 *  runs the session/cursor write has already succeeded, and surfacing an error would invite a
 *  retry of the whole action. A failed bump is logged and returns false; the maxes can still be
 *  corrected with `useUpdateTrainingMaxes`. */
export async function writeTrainingMaxBumps(updates: TrainingMaxBumpRow[]): Promise<boolean> {
  if (updates.length === 0) return true
  try {
    const supabase = getSupabase()
    const { data: userData, error: userError } = await supabase.auth.getUser()
    if (userError) throw userError
    const userId = userData?.user?.id
    if (!userId) throw new Error('Not authenticated')
    const rows = updates.map((u) => ({ user_id: userId, key: u.key, value: u.value, prev_value: u.prev_value }))
    const { error } = await supabase.from('training_maxes').upsert(rows, { onConflict: 'user_id,key' })
    if (error) throw error
    return true
  } catch (err) {
    console.error('Training-max bump failed; adjust maxes by hand if needed', err)
    return false
  }
}
