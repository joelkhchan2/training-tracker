/** Character level curve.
 *
 *  - Levels 1-19: linear, 100 x level XP to reach the next level (fast early level-ups).
 *  - Levels 20-29: each level costs 1.1x the one before.
 *  - Level 30+: flat cost (the level-29 cost), uncapped ("paragon" levels), so levelling never
 *    hits an exponential wall. A pure 1.1x curve doubles every ~7 levels and makes level 50+
 *    take most of a year per level.
 */
export const LINEAR_UNTIL = 20
export const EXPONENTIAL_UNTIL = 30
export const GROWTH = 1.1

/** XP needed to go from `level` to `level + 1`. */
export function xpToNext(level: number): number {
  if (level < 1) return 100
  if (level < LINEAR_UNTIL) return 100 * level
  const base = 100 * (LINEAR_UNTIL - 1)
  const capped = Math.min(level, EXPONENTIAL_UNTIL - 1)
  return Math.round(base * Math.pow(GROWTH, capped - (LINEAR_UNTIL - 1)))
}

/** Total XP needed to reach `level` from level 1. */
export function totalXpForLevel(level: number): number {
  let total = 0
  for (let l = 1; l < level; l++) total += xpToNext(l)
  return total
}

export interface LevelProgress {
  level: number
  /** XP earned inside the current level. */
  intoLevel: number
  /** XP the current level needs in total. */
  needed: number
  /** 0..1 */
  fraction: number
  /** True once past the exponential band (flat-cost levels). */
  paragon: boolean
}

export function levelFromXp(totalXp: number): LevelProgress {
  let level = 1
  let remaining = Math.max(0, Math.floor(totalXp))
  while (remaining >= xpToNext(level)) {
    remaining -= xpToNext(level)
    level++
  }
  const needed = xpToNext(level)
  return { level, intoLevel: remaining, needed, fraction: needed > 0 ? remaining / needed : 0, paragon: level >= EXPONENTIAL_UNTIL }
}

/** Every level boundary crossed when XP rises from `before` to `after`. */
export function levelsGained(before: number, after: number): number[] {
  const a = levelFromXp(before).level
  const b = levelFromXp(after).level
  const out: number[] = []
  for (let l = a + 1; l <= b; l++) out.push(l)
  return out
}
