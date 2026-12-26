import { heroLook, type GameSnapshot } from '../../domain/game'

/** What the hero looked like the last time the user saw the arena, kept on this device, so the
 *  app can say "your training powered up your hero" after a workout. Presentation only. */
export interface HeroSeen { gameStart: string | null; energyEarned: number; str: number; dex: number; con: number; level: number }
const KEY = 'tt-hero-seen'

export function readHeroSeen(): HeroSeen | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as HeroSeen | null
    return v && typeof v.energyEarned === 'number' ? v : null
  } catch { return null }
}

export function heroSeenOf(s: GameSnapshot): HeroSeen {
  return { gameStart: s.gameStart, energyEarned: s.arena.energyEarned, str: s.stats.str.score, dex: s.stats.dex.score, con: s.stats.con.score, level: s.level.level }
}

export function markHeroSeen(s: GameSnapshot): void {
  try { localStorage.setItem(KEY, JSON.stringify(heroSeenOf(s))) } catch { /* storage full or blocked: nothing to remember */ }
}

export interface PowerUp { energy: number; stats: { key: 'STR' | 'DEX' | 'CON'; from: number; to: number }[]; level: { from: number; to: number } | null; newLook: string | null }

/** Gains since `seen`, or null when there is nothing new (or nothing seen yet). */
export function powerUpSince(seen: HeroSeen | null, s: GameSnapshot): PowerUp | null {
  if (!seen || seen.gameStart !== s.gameStart) return null
  const now = heroSeenOf(s)
  const stats = (['str', 'dex', 'con'] as const).filter(k => now[k] > seen[k]).map(k => ({ key: k.toUpperCase() as 'STR' | 'DEX' | 'CON', from: seen[k], to: now[k] }))
  const energy = Math.max(0, now.energyEarned - seen.energyEarned)
  const level = now.level > seen.level ? { from: seen.level, to: now.level } : null
  const newLook = level && heroLook(now.level).id !== heroLook(seen.level).id ? heroLook(now.level).name : null
  return energy > 0 || stats.length > 0 || level ? { energy, stats, level, newLook } : null
}
