import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { buildCatalog, exerciseUsage, indexCatalog, type CatalogIndex, type CatalogItem, type CatalogRow } from '../domain'
import { useToday } from '../lib/useToday'
import { fetchAll } from './fetchAll'
import { useGameData } from './game'
import { getSupabase } from './supabase'

/** The whole exercise list (a few hundred rows) is read once and searched on the device, so results come
 *  with every keystroke, are ranked by what the user trains, and work with no signal at the gym: the last
 *  copy is kept on the device. */

const STORE = 'tt-exercise-catalog'

interface Row {
  id: string; name: string; user_id: string | null; canonical_id: string | null; is_active: boolean
  exercise_type: string | null; primary_muscles: string | null; equipment: string | null; popularity: number | null
}

async function fetchCatalog(userId: string): Promise<CatalogRow[]> {
  const sb = getSupabase()
  const rows = await fetchAll<Row>((f, t) => sb.from('exercises')
    .select('id, name, user_id, canonical_id, is_active, exercise_type, primary_muscles, equipment, popularity', { count: 'exact' })
    .or(`user_id.is.null,user_id.eq.${userId}`).order('id').range(f, t))
  const catalog = rows.map(r => ({
    id: r.id, name: r.name, canonicalId: r.canonical_id, own: r.user_id !== null, active: r.is_active,
    exerciseType: r.exercise_type, primaryMuscles: r.primary_muscles, equipment: r.equipment, popularity: r.popularity,
  }))
  try { localStorage.setItem(STORE, JSON.stringify({ userId, rows: catalog })) } catch { /* no room: only the offline copy is lost */ }
  return catalog
}

/** The copy from an earlier visit, if it is this user's and still has the expected shape. */
export function savedCatalog(userId: string | undefined): CatalogRow[] | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? 'null') as { userId?: string; rows?: CatalogRow[] } | null
    const ok = saved && saved.userId === userId && Array.isArray(saved.rows) && saved.rows.length > 0 &&
      saved.rows.every(r => typeof r?.id === 'string' && typeof r.name === 'string' && 'canonicalId' in r && 'active' in r && 'own' in r)
    return ok ? saved.rows : undefined
  } catch { return undefined }
}

export interface ExerciseCatalog {
  items: CatalogItem[]
  index: CatalogIndex
  isLoading: boolean
  isError: boolean
  refetch: () => void
}

export function useExerciseCatalog(userId: string | undefined): ExerciseCatalog {
  const today = useToday()
  const { data: rows, isLoading, isError, refetch } = useQuery({
    queryKey: ['exerciseCatalog', userId], enabled: !!userId, staleTime: 60 * 60_000,
    queryFn: () => fetchCatalog(userId as string),
    initialData: () => savedCatalog(userId), initialDataUpdatedAt: 0,
  })
  const { data: training } = useGameData(userId)
  return useMemo(() => {
    const items = rows ? buildCatalog(rows, training ? exerciseUsage(training, today) : undefined) : []
    return { items, index: indexCatalog(items), isLoading, isError: isError && !rows, refetch: () => { void refetch() } }
  }, [rows, training, today, isLoading, isError, refetch])
}
