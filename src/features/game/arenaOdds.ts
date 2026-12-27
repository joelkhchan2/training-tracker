import { monsterFor, nextBossStage, upgradeOdds, winChance, type GameSnapshot, type Monster } from '../../domain/game'

/** Win chances for the arena screen: the current monster, the next boss, and how much each kind
 *  of gain would move the boss odds (sorted, biggest first). Pure and deterministic. */
export function arenaOdds(s: GameSnapshot): { now: number; vsBoss: number; boss: Monster; ups: { key: string; label: string; chance: number; gain: number }[] } {
  const a = s.arena
  const boss = monsterFor(nextBossStage(a.stage))
  const vsBoss = winChance(a.hero, boss)
  const params = { str: s.stats.str.exact, dex: s.stats.dex.exact, con: s.stats.con.exact, level: s.level.level, gear: a.gearScore, training: a.training, strBasis: s.stats.strBasis }
  const ups = upgradeOdds(params, boss).map(u => ({ ...u, gain: u.chance - vsBoss })).sort((x, y) => y.gain - x.gain)
  return { now: winChance(a.hero, monsterFor(a.stage)), vsBoss, boss, ups }
}
