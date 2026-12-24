const PAGE = 1000

export type Page = (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown; count?: number | null }>

/** PostgREST caps a response at max-rows (1000 on Supabase). The first page asks for an exact
 *  count, then every remaining page is fetched in parallel, so a long history costs ~2 round
 *  trips instead of one per 1000 rows. Requires a stable ORDER BY in `build`. */
export async function fetchAll<T>(build: Page): Promise<T[]> {
  const first = await build(0, PAGE - 1)
  if (first.error) throw first.error
  const rows = (first.data ?? []) as T[]
  const total = first.count ?? rows.length
  if (rows.length < PAGE || total <= PAGE) return rows
  const pages = Math.ceil(total / PAGE)
  const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => build((i + 1) * PAGE, (i + 2) * PAGE - 1)))
  for (const r of rest) { if (r.error) throw r.error; rows.push(...((r.data ?? []) as T[])) }
  return rows
}
