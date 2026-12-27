import type { QueryClient } from '@tanstack/react-query'

/** Everything derived from logged training. Call after any session is saved, edited or deleted, so
 *  History, records, prefills, the exercise list and the game never show the old numbers. */
export function invalidateTraining(queryClient: QueryClient): void {
  for (const key of ['activeWorkout', 'sessionHistory', 'sessionDetail', 'exerciseHistory', 'game', 'exerciseCatalog', 'quickSets']) {
    queryClient.invalidateQueries({ queryKey: [key] })
  }
}
