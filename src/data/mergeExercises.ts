import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { CatalogItem } from '../domain'
import { invalidateTraining } from './invalidateTraining'
import { getSupabase } from './supabase'

/** Moves everything the user logged under one exercise to another (`merge_exercises`, migration 0021). */
export function useMergeExercises() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ from, into }: { from: CatalogItem; into: CatalogItem }) => {
      const { error } = await getSupabase().rpc('merge_exercises', { p_from: from.ids, p_into: into.id })
      if (error) throw error
    },
    onSuccess: () => {
      invalidateTraining(queryClient)
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ['favorites'] }),
        // The page that opens next is the merged exercise, so wait for its new history.
        queryClient.refetchQueries({ queryKey: ['game'], type: 'active' }),
      ])
    },
  })
}
