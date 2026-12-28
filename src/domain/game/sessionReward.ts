import type { GameSnapshot, RewardEvent } from './engine'

/** What one save changed in the game, for the victory screen. */
export interface SessionReward {
  xp: number
  gp: number
  energy: number
  level: { from: number; to: number }
  /** XP progress bar endpoints, each 0..1 within its own level. */
  bar: { from: number; to: number }
  chests: { key: string; label: string }[]
  feats: { key: string; name: string }[]
  /** Weekly / monthly quests that this save completed. */
  quests: string[]
  week: { done: number; goal: number; hitNow: boolean }
  stats: { key: 'STR' | 'DEX' | 'CON'; from: number; to: number }[]
  power: { atk: number; hp: number }
  /** Where the XP came from, biggest first. */
  lines: { label: string; xp: number }[]
}

const eventKey = (e: RewardEvent) => `${e.at}|${e.label}|${e.xp}|${e.gp}`

/** Compares the game before and after a save. Null when nothing was gained (e.g. a session dated
 *  before the current game started). */
export function sessionReward(before: GameSnapshot, after: GameSnapshot): SessionReward | null {
  const had = new Set(before.chests.map(c => c.key))
  const unlocked = new Set(before.achievements.filter(a => a.unlockedAt).map(a => a.def.key))
  const seen = new Set(before.feed.map(eventKey))
  const fresh = after.feed.filter(e => !seen.has(eventKey(e)))
  const r1 = (x: number) => Math.round(x * 10) / 10
  const xp = after.totalXp - before.totalXp
  const reward: SessionReward = {
    xp,
    gp: after.gp - before.gp,
    // What came back with time in the meantime was not earned by the session.
    energy: Math.min(after.arena.energy - before.arena.energy, after.arena.energyEarned - before.arena.energyEarned),
    level: { from: before.level.level, to: after.level.level },
    bar: { from: before.level.intoLevel / before.level.needed, to: after.level.intoLevel / after.level.needed },
    chests: after.chests.filter(c => !had.has(c.key)).map(c => ({ key: c.key, label: c.label })),
    feats: after.achievements.filter(a => a.unlockedAt && !unlocked.has(a.def.key)).map(a => ({ key: a.def.key, name: a.def.name })),
    quests: fresh.filter(e => e.kind === 'weekly' || e.kind === 'monthly' || e.kind === 'quest').map(e => e.label),
    week: {
      done: after.weeklyStreak.thisWeekSessions, goal: after.weeklyStreak.goal,
      hitNow: before.weeklyStreak.thisWeekSessions < before.weeklyStreak.goal && after.weeklyStreak.thisWeekSessions >= after.weeklyStreak.goal,
    },
    stats: (['str', 'dex', 'con'] as const)
      .filter(k => after.stats[k].exact > before.stats[k].exact)
      .map(k => ({ key: k.toUpperCase() as 'STR' | 'DEX' | 'CON', from: before.stats[k].exact, to: after.stats[k].exact })),
    power: { atk: r1(after.arena.hero.atk - before.arena.hero.atk), hp: after.arena.hero.hp - before.arena.hero.hp },
    lines: fresh.filter(e => e.xp > 0).map(e => ({ label: e.label, xp: e.xp })).sort((a, b) => b.xp - a.xp).slice(0, 6),
  }
  return xp > 0 || reward.gp > 0 || reward.chests.length > 0 || reward.energy > 0 ? reward : null
}
