import { rarityRank, type ArenaClaim, type ArenaState, type GearItem } from './types'
import { seededRng, type Rng } from './rng'

/** Idle arena: a pure, seeded auto-battler.
 *
 *  - The hero's combat stats come from real ability scores (STR/DEX/CON, which come only from
 *    training data), character level and equipped gear score. Getting stronger in real life is
 *    the main way to push further.
 *  - Fights cost energy, and energy is earned ONLY by training (sessions, daily quests), never by
 *    wall-clock time. Unspent energy banks up to a cap.
 *  - Every fight is seeded by (user, global fight index), so the same hero facing the same stage
 *    always gets the same result; results are stored in the claim, so later stat changes never
 *    rewrite past fights. */

export const ARENA = {
  bossEvery: 10,
  /** Monster stats grow roughly quadratically (not exponentially), so every real stat point or
   *  level keeps buying a few more stages instead of hitting a wall that only grows. */
  /** Tuned so a normal fight lasts about 3 blows, a boss 6 to 9, and the hero takes real damage
   *  (fights are tense, bosses are the gates). Past claims keep their stored results. */
  monsterHp: 90,
  monsterHpPerStage: 13,
  monsterAtk: 9,
  monsterAtkPerStage: 1.1,
  /** Extra steepening per stage (1% per stage). */
  curve: 0.01,
  bossHp: 1.3,
  bossAtk: 1.1,
  /** Wins needed to clear a normal stage; a boss needs one. */
  winsPerStage: 5,
  maxRounds: 30,
  variance: 0.15,
  critMultiplier: 2,
  /** Stop a claim after this many losses in a row at the same stage (the hero "rests"),
   *  keeping the remaining energy for after you have trained and got stronger. */
  retreatAfterLosses: 3,
  winGpBase: 2,
  winGpPerFiveStages: 1,
  /** First time a stage is cleared: a one-off GP reward (base + stage). */
  firstClearGpBase: 5,
} as const

export const ZONES = [
  { from: 1, name: 'Foothills', monsters: ['Boulder Imp', 'Scree Rat', 'Chalk Wisp'], boss: 'The Sandbagger' },
  { from: 11, name: 'The Crag', monsters: ['Crimp Goblin', 'Sloper Slime', 'Pinch Harpy'], boss: 'Overhang Ogre' },
  { from: 21, name: 'Iron Caverns', monsters: ['Barbell Golem', 'Plate Spider', 'Rack Wraith'], boss: 'The Plateau King' },
  { from: 31, name: 'Glacier', monsters: ['Frost Pumper', 'Ice Dyno', 'Rime Wolf'], boss: 'Glacier Wyrm' },
  { from: 41, name: 'Storm Ridge', monsters: ['Thunder Ram', 'Gale Hawk', 'Squall Shade'], boss: 'Tempest Titan' },
  { from: 51, name: 'The Summit', monsters: ['Summit Sentinel', 'Cloud Lich', 'Altitude Hydra'], boss: 'The Final Rep' },
] as const

export interface Zone { from: number; name: string; monsters: readonly string[]; boss: string }

/** Zone for a stage. Past the last authored zone, zones are generated ("Ascension I, II, ...")
 *  so stages never run out and no content update is needed. */
export function zoneFor(stage: number): Zone {
  const last = ZONES[ZONES.length - 1]
  const lastEnd = last.from + ARENA.bossEvery
  if (stage >= lastEnd) {
    const n = Math.floor((stage - lastEnd) / ARENA.bossEvery) + 1
    return { from: lastEnd + (n - 1) * ARENA.bossEvery, name: `Ascension ${roman(n)}`, monsters: last.monsters, boss: `${last.boss} (Ascension ${roman(n)})` }
  }
  let z: Zone = ZONES[0]
  for (const x of ZONES) if (stage >= x.from) z = x
  return z
}

function roman(n: number): string {
  const map: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  let out = ''
  for (const [v, s] of map) while (n >= v) { out += s; n -= v }
  return out
}

export function isBossStage(stage: number): boolean { return stage % ARENA.bossEvery === 0 }

export interface Monster { stage: number; name: string; boss: boolean; hp: number; atk: number }

export function monsterFor(stage: number): Monster {
  const zone = zoneFor(stage)
  const boss = isBossStage(stage)
  const n = stage - 1
  const steep = 1 + n * ARENA.curve
  const name = boss ? zone.boss : zone.monsters[n % zone.monsters.length]
  return {
    stage, name, boss,
    hp: Math.round((ARENA.monsterHp + ARENA.monsterHpPerStage * n * steep) * (boss ? ARENA.bossHp : 1)),
    atk: Math.round((ARENA.monsterAtk + ARENA.monsterAtkPerStage * n * steep) * (boss ? ARENA.bossAtk : 1) * 10) / 10,
  }
}

const RARITY_SCORE = [1, 2, 4, 7, 12]
/** Gear score: rarity-weighted, item level counts up to 50, so gear cannot outgrow real stats. */
export function gearScore(items: GearItem[]): number {
  return Math.round(items.reduce((s, it) => s + RARITY_SCORE[rarityRank(it.rarity)] * (1 + Math.min(it.ilvl, 50) / 50), 0) * 10) / 10
}

export interface HeroCombat { hp: number; atk: number; crit: number; dodge: number }

export function heroCombat(p: { str: number; dex: number; con: number; level: number; gear: number }): HeroCombat {
  return {
    // Real ability scores are the biggest lever; level and gear help but flatten out.
    atk: Math.round(2 + 2.2 * p.str + 4 * Math.sqrt(p.level) + 0.5 * p.gear),
    hp: Math.round(30 + 9 * p.con + 20 * Math.sqrt(p.level) + 2 * p.gear),
    crit: Math.min(0.4, 0.05 + Math.max(0, p.dex - 10) * 0.015),
    dodge: Math.min(0.25, Math.max(0, p.dex - 10) * 0.01),
  }
}

/** One blow in a fight, for playback. HP values are what is left after the blow (rounded). */
export interface FightTurn { by: 'hero' | 'monster'; dmg: number; crit: boolean; miss: boolean; heroHp: number; monsterHp: number }
export interface FightResult { win: boolean; rounds: number; heroHpLeft: number; crits: number; turns: FightTurn[] }

const vary = (rng: Rng) => 1 - ARENA.variance + rng() * 2 * ARENA.variance

/** One deterministic fight. Hero strikes first each round. The turn list is a record of the same
 *  random draws, so playback shows exactly the fight that was resolved. */
export function simulateFight(hero: HeroCombat, m: Monster, rng: Rng): FightResult {
  let hhp = hero.hp
  let mhp = m.hp
  let crits = 0
  const turns: FightTurn[] = []
  const hp = (x: number) => Math.max(0, Math.round(x))
  for (let round = 1; round <= ARENA.maxRounds; round++) {
    const crit = rng() < hero.crit
    if (crit) crits++
    const dmg = hero.atk * vary(rng) * (crit ? ARENA.critMultiplier : 1)
    mhp -= dmg
    turns.push({ by: 'hero', dmg: Math.max(1, Math.round(dmg)), crit, miss: false, heroHp: hp(hhp), monsterHp: hp(mhp) })
    if (mhp <= 0) return { win: true, rounds: round, heroHpLeft: hp(hhp), crits, turns }
    if (rng() >= hero.dodge) {
      const md = m.atk * vary(rng)
      hhp -= md
      turns.push({ by: 'monster', dmg: Math.max(1, Math.round(md)), crit: false, miss: false, heroHp: hp(hhp), monsterHp: hp(mhp) })
    } else turns.push({ by: 'monster', dmg: 0, crit: false, miss: true, heroHp: hp(hhp), monsterHp: hp(mhp) })
    if (hhp <= 0) return { win: false, rounds: round, heroHpLeft: 0, crits, turns }
  }
  return { win: false, rounds: ARENA.maxRounds, heroHpLeft: hp(hhp), crits, turns }
}

export interface ArenaFightLog {
  fight: number; stage: number; monster: string; boss: boolean; monsterHp: number; win: boolean; rounds: number
  turns: FightTurn[]
  /** Wins at this stage after the fight, and whether it cleared the stage. */
  progressAfter: number; cleared: boolean; firstClear: boolean; gp: number
}
export interface ArenaRun { claim: ArenaClaim; log: ArenaFightLog[] }

/** Resolves up to `energy` fights from the arena's current position. Pure and deterministic. */
export function runArena(opts: { userId: string; arena: ArenaState; hero: HeroCombat; energy: number; at: string }): ArenaRun {
  const { userId, arena, hero, at } = opts
  let stage = arena.stage
  let progress = arena.progress
  let fight = arena.fights
  let wins = 0, losses = 0, gp = 0, lossStreak = 0
  let best = Math.max(arena.maxStage, arena.stage)
  const bosses: number[] = []
  const cleared = new Set(arena.claims.flatMap(c => c.bosses))
  const log: ArenaRun['log'] = []
  const budget = Math.max(0, Math.floor(opts.energy))
  for (let i = 0; i < budget; i++) {
    const m = monsterFor(stage)
    const r = simulateFight(hero, m, seededRng(`${userId}:arena:${fight}`))
    fight++
    const entry: ArenaFightLog = { fight, stage, monster: m.name, boss: m.boss, monsterHp: m.hp, win: r.win, rounds: r.rounds, turns: r.turns, progressAfter: progress, cleared: false, firstClear: false, gp: 0 }
    log.push(entry)
    if (r.win) {
      wins++
      lossStreak = 0
      let won = ARENA.winGpBase + Math.floor(stage / 5) * ARENA.winGpPerFiveStages
      progress++
      entry.progressAfter = progress
      if (progress >= (m.boss ? 1 : ARENA.winsPerStage)) {
        if (m.boss && !cleared.has(stage)) { bosses.push(stage); cleared.add(stage) }
        entry.cleared = true
        if (stage + 1 > best) { entry.firstClear = true; won += ARENA.firstClearGpBase + stage; best = stage + 1 }
        stage++
        progress = 0
      }
      entry.gp = won
      gp += won
    } else {
      losses++
      lossStreak++
      if (lossStreak >= ARENA.retreatAfterLosses) break
    }
  }
  return {
    claim: { at, fights: wins + losses, fromFight: arena.fights, wins, losses, gp, stageBefore: arena.stage, stageAfter: stage, progressAfter: progress, bosses, hero },
    log,
  }
}

export function applyArenaRun(arena: ArenaState, run: ArenaRun): ArenaState {
  return {
    stage: run.claim.stageAfter,
    progress: run.claim.progressAfter,
    fights: arena.fights + run.claim.fights,
    maxStage: Math.max(arena.maxStage, run.claim.stageAfter),
    claims: [...arena.claims, run.claim],
  }
}

/** Energy earned at a moment, with the bank cap of the ruleset in force then. */
export interface EnergyEvent { at: string; amount: number; cap: number }

/** Energy available at the end, folding earn events (capped bank) and claim spends in time order. */
export function energyBalance(earn: EnergyEvent[], claims: ArenaClaim[]): { available: number; earnedTotal: number; debt: number } {
  const ev = [
    ...earn.map(e => ({ at: e.at, d: e.amount, spend: false, cap: e.cap })),
    ...claims.map(c => ({ at: c.at, d: -c.fights, spend: true, cap: Infinity })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : Number(a.spend) - Number(b.spend)))
  let bank = 0
  let earnedTotal = 0
  for (const e of ev) {
    // No floor on spends: if energy that paid for fights is later taken back (a quest undone, a
    // session deleted), the bank goes into debt and future training repays it first. Clamping
    // here would let undo-and-redo mint free fights.
    if (e.spend) bank += e.d
    else { earnedTotal += e.d; bank = Math.min(e.cap, bank + e.d) }
  }
  return { available: Math.max(0, bank), earnedTotal, debt: Math.max(0, -bank) }
}

/** The next boss stage at or after `stage`. */
export function nextBossStage(stage: number): number { return Math.ceil(Math.max(1, stage) / ARENA.bossEvery) * ARENA.bossEvery }

/** Chance (0..1) that this hero beats this monster, from a fixed set of seeded simulations, so the
 *  number is stable and two heroes are compared on the same dice (a stat gain always shows). */
export function winChance(hero: HeroCombat, m: Monster, sims = 200): number {
  let w = 0
  for (let i = 0; i < sims; i++) if (simulateFight(hero, m, seededRng(`odds:${m.stage}:${i}`)).win) w++
  return w / sims
}

export interface HeroParams { str: number; dex: number; con: number; level: number; gear: number }

/** What would move the odds against a monster: one more point of each real stat, five more
 *  levels, and a better piece of gear. Deterministic (same seeds as winChance). */
export function upgradeOdds(p: HeroParams, m: Monster): { key: string; label: string; chance: number }[] {
  const at = (q: Partial<HeroParams>) => winChance(heroCombat({ ...p, ...q }), m)
  return [
    { key: 'str', label: '+1 STR (stronger lifts)', chance: at({ str: p.str + 1 }) },
    { key: 'con', label: '+1 CON (cardio, steps, streak)', chance: at({ con: p.con + 1 }) },
    { key: 'dex', label: '+1 DEX (a harder send)', chance: at({ dex: p.dex + 1 }) },
    { key: 'level', label: '+5 levels', chance: at({ level: p.level + 5 }) },
    { key: 'gear', label: '+1 rare item', chance: at({ gear: p.gear + 4 * (1 + Math.min(p.level, 50) / 50) }) },
  ]
}

/** The hero's look by level: the outfit upgrades at milestones. */
export const HERO_LOOKS = [
  { from: 1, id: 'villager', name: 'Villager' },
  { from: 5, id: 'fighter', name: 'Fighter' },
  { from: 10, id: 'ranger', name: 'Ranger' },
  { from: 20, id: 'knight', name: 'Knight' },
  { from: 30, id: 'paladin', name: 'Paladin' },
  { from: 50, id: 'wizard', name: 'Archmage' },
] as const

export function heroLook(level: number): { id: string; name: string; next: { from: number; name: string } | null } {
  let i = 0
  for (let k = 0; k < HERO_LOOKS.length; k++) if (level >= HERO_LOOKS[k].from) i = k
  const n = HERO_LOOKS[i + 1]
  return { id: HERO_LOOKS[i].id, name: HERO_LOOKS[i].name, next: n ? { from: n.from, name: n.name } : null }
}
