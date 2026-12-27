import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../lib/useAuth'
import type { CatalogItem } from '../domain'
import { getSupabase } from './supabase'

/** Ids of the user's starred exercises, newest first. An id can belong to an entry merged since, so
 *  compare with every id of a `CatalogItem`, not only its own (see `isFavorite`). */
export function useFavoriteIds(userId: string | undefined): string[] {
  const { data } = useQuery({
    queryKey: ['favorites', userId],
    enabled: !!userId,
    queryFn: async (): Promise<string[]> => {
      const { data: rows, error } = await getSupabase()
        .from('favorite_exercises').select('exercise_id').eq('user_id', userId as string).order('created_at', { ascending: false })
      if (error) throw error
      return (rows ?? []).map(r => r.exercise_id as string)
    },
  })
  return data ?? NONE
}
const NONE: string[] = []

export const isFavorite = (item: CatalogItem, ids: string[]): boolean => item.ids.some(id => ids.includes(id))

/** Star or unstar, shown at once and put back if the save fails. */
export function useToggleFavorite() {
  const { user } = useAuth()
  const userId = user?.id
  const queryClient = useQueryClient()
  const key = ['favorites', userId]

  return useMutation<void, Error, { item: CatalogItem; isFavorited: boolean }, { previous: string[] | undefined }>({
    mutationFn: async ({ item, isFavorited }) => {
      const table = getSupabase().from('favorite_exercises')
      const { error } = isFavorited
        ? await table.delete().eq('user_id', userId as string).in('exercise_id', item.ids)
        : await table.insert({ user_id: userId, exercise_id: item.id })
      if (error) throw error
    },
    onMutate: async ({ item, isFavorited }) => {
      // Cancel any in-flight refetch so it can't land after and clobber the optimistic write.
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<string[]>(key)
      const ids = previous ?? NONE
      queryClient.setQueryData(key, isFavorited ? ids.filter(id => !item.ids.includes(id)) : [item.id, ...ids])
      return { previous }
    },
    onError: (_error, _vars, context) => {
      if (!context) return
      if (context.previous === undefined) queryClient.removeQueries({ queryKey: key })
      else queryClient.setQueryData(key, context.previous)
    },
    onSettled: () => { void queryClient.invalidateQueries({ queryKey: key }) },
  })
}
