import { buildCatalog, indexCatalog, type CatalogRow, type ExerciseUse } from '../domain'
import type { ExerciseCatalog } from './exerciseCatalog'

/** Test helper: the catalog a screen would get for these rows. */
export function testCatalog(rows: (Partial<CatalogRow> & { id: string; name: string })[], usage?: Map<string, ExerciseUse>): ExerciseCatalog {
  const items = buildCatalog(rows.map(r => ({ canonicalId: null, own: false, active: true, exerciseType: null, primaryMuscles: null, equipment: null, popularity: null, ...r })), usage)
  return { items, index: indexCatalog(items), isLoading: false, isError: false, refetch: () => {} }
}
