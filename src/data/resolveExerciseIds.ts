import { resolveExercisesByName } from './resolveDraftExercises'

/** Catalog ids for a preset's exercise names, keyed by the names as given. Same matching and minting as
 *  `resolveExercisesByName`; presets are strength-only, so a name the catalog lacks is made as one. */
export async function resolveExerciseIds(names: string[], userId: string): Promise<Map<string, string>> {
  const ids = await resolveExercisesByName([...new Set(names)].map(name => ({ name, kind: 'strength' as const })), userId)
  return new Map(Object.entries(ids))
}
