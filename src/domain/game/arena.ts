import { slotsForItem } from './loot'
import { rarityRank, type ArenaClaim, type ArenaState, type EquipSlot, type GearItem } from './types'
import { seededRng, type Rng } from './rng'
import { rulesFor, type EnergyRefill } from './rules'
import { dateOf } from './dates'
import type { WeekCalendar } from './weeks'

/** Idle arena: a pure, seeded auto-battler.
 *
 *  - The hero's combat stats come from real ability scores (STR/DEX/CON, which come only from
 *    training data), character level and equipped gear score. Getting stronger in real life is
 *    the main way to push further.
 *  - Fights cost energy. Training (sessions, daily quests) earns most of it and banks up to a cap; a
 *    few also come back with time, faster in the days after a session, up to a much lower limit.
 *  - Every fight is seeded by (user, global fight index), so the same hero facing the same stage
 *    always gets the same result; results are stored in the claim, so later stat changes never
 *    rewrite past fights. */

export const ARENA = {
  bossEvery: 10,
  /** Monsters grow linearly and damage varies a lot (30%), so odds fall off gently over many stages
   *  instead of going from 100% to 0% within one boss. Tuned with year-long simulations of real
   *  histories: about half of all fights are close, and there is always one worth fighting.
   *  Past claims keep their stored results, so these numbers can change without a ruleset. */
  monsterHp: 170,
  monsterHpPerStage: 16,
  monsterAtk: 26,
  monsterAtkPerStage: 1.4,
  bossHp: 1.3,
  bossAtk: 1.1,
  /** Wins needed to clear a normal stage; a boss needs one. */
  winsPerStage: 5,
  maxRounds: 30,
  variance: 0.3,
  critMultiplier: 2,
  /** Losing pushes the hero back one stage (never past a beaten boss): after one loss to a boss, or
   *  this many in a row to anyone else. So a wall never leaves energy with nothing to win. */
  fallAfterLosses: 2,
  /** Wins needed to be back at the stage you fell from: after a boss / after a normal monster. */
  winsToRetryBoss: 3,
  winsToRetry: 2,
  /** Stop a claim after this many losses in a row with nowhere to fall back to (the stage just
   *  after a boss), keeping the remaining energy for after you have trained. */
  retreatAfterLosses: 3,
  winGpBase: 2,
  winGpPerFifteenStages: 1,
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
  const name = boss ? zone.boss : zone.monsters[n % zone.monsters.length]
  return {
    stage, name, boss,
    hp: Math.round((ARENA.monsterHp + ARENA.monsterHpPerStage * n) * (boss ? ARENA.bossHp : 1)),
    atk: Math.round((ARENA.monsterAtk + ARENA.monsterAtkPerStage * n) * (boss ? ARENA.bossAtk : 1) * 10) / 10,
  }
}

const RARITY_SCORE = [1, 2, 4, 7, 12]
/** Gear score: rarity-weighted, item level counts up to 50, so gear cannot outgrow real stats. */
export function gearScore(items: GearItem[]): number {
  return Math.round(items.reduce((s, it) => s + RARITY_SCORE[rarityRank(it.rarity)] * (1 + Math.min(it.ilvl, 50) / 50), 0) * 10) / 10
}

export interface HeroCombat { hp: number; atk: number; crit: number; dodge: number }

/** What this game's logged training adds to the hero. Counts only go up, so every session makes the
 *  hero measurably stronger even in months when a strength tier or grade does not move. */
export interface TrainingCounts { strength: number; climbing: number; sessions: number; quests: number }
const NO_TRAINING: TrainingCounts = { strength: 0, climbing: 0, sessions: 0, quests: 0 }

export function heroCombat(p: { str: number; dex: number; con: number; level: number; gear: number; training?: TrainingCounts }): HeroCombat {
  const t = p.training ?? NO_TRAINING
  const r1 = (x: number) => Math.round(x * 10) / 10
  return {
    // Training (ability scores, sessions, level) is the biggest lever; gear helps less.
    atk: r1(2 + 2.2 * p.str + 4 * Math.sqrt(p.level) + 0.3 * p.gear + 3 * Math.sqrt(t.strength) + 2 * Math.sqrt(t.climbing)),
    hp: Math.round(30 + 9 * p.con + 20 * Math.sqrt(p.level) + 1.3 * p.gear + 10 * Math.sqrt(t.sessions) + 3 * Math.sqrt(t.quests)),
    crit: Math.min(0.5, 0.05 + Math.max(0, p.dex - 10) * 0.015 + 0.01 * Math.sqrt(t.climbing)),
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
  // Rounded up, so nobody ever stands at 0 HP and still strikes.
  const hp = (x: number) => Math.max(0, Math.ceil(x))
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
  /** The loss pushed the hero back a stage. */
  fell: boolean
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
    const entry: ArenaFightLog = { fight, stage, monster: m.name, boss: m.boss, monsterHp: m.hp, win: r.win, rounds: r.rounds, turns: r.turns, progressAfter: progress, cleared: false, firstClear: false, gp: 0, fell: false }
    log.push(entry)
    if (r.win) {
      wins++
      lossStreak = 0
      let won = ARENA.winGpBase + Math.floor(stage / 15) * ARENA.winGpPerFifteenStages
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
      if (m.boss || (lossStreak >= ARENA.fallAfterLosses && stage > 1 && !isBossStage(stage - 1))) {
        stage--
        progress = ARENA.winsPerStage - (m.boss ? ARENA.winsToRetryBoss : ARENA.winsToRetry)
        entry.progressAfter = progress
        entry.fell = true
        lossStreak = 0
      }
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
export interface EnergyEvent { at: string; amount: number; cap: number; /** A session: energy refills faster for a while. */ session?: boolean }
/** The refill in force from a moment on (none before the first). */
export interface RefillPeriod { from: string; refill: EnergyRefill }

export interface EnergyBalance {
  available: number
  /** Earned by training. What came back with time is not in it. */
  earnedTotal: number
  debt: number
  /** When time gives the next one, or null while there is enough for the refill to rest. */
  nextAt: string | null
  /** The refill runs faster until then (null when it does not). */
  fastUntil: string | null
}

/** Energy at `now`: earn events (capped bank), claim spends and the refill with time, in time order. */
export function energyBalance(earn: EnergyEvent[], claims: ArenaClaim[], refills: RefillPeriod[] = [], now = ''): EnergyBalance {
  const ev = [
    ...refills.filter(r => r.from <= now).map(r => ({ at: r.from, d: 0, order: 0, cap: 0, session: false, rule: r.refill })),
    ...earn.map(e => ({ at: e.at, d: e.amount, order: 1, cap: e.cap, session: e.session === true, rule: null })),
    ...claims.map(c => ({ at: c.at, d: -c.fights, order: 2, cap: Infinity, session: false, rule: null })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.order - b.order))
  const HOUR = 3_600_000
  let bank = 0
  let earnedTotal = 0
  let rule: EnergyRefill | null = null
  let clock = 0
  let fastUntil = 0
  /** Time served towards the next one, in ms at normal speed. */
  let carry = 0
  const pass = (to: number) => {
    if (rule) for (const [end, speed] of [[Math.min(to, fastUntil), rule.fasterTimes], [to, 1]]) {
      if (!(end > clock)) continue
      const full = rule.everyHours * HOUR
      if (bank < rule.upTo) {
        carry += (end - clock) * speed
        const n = Math.min(Math.floor(carry / full), rule.upTo - bank)
        bank += n
        carry -= n * full
      }
      // The clock only runs while there is room, so a full refill never saves up time.
      if (bank >= rule.upTo) carry = 0
      clock = end
    }
    if (to > clock) clock = to
  }
  for (const e of ev) {
    if (refills.length) pass(Date.parse(e.at))
    if (e.rule) rule = e.rule
    // No floor on spends: if energy that paid for fights is later taken back (a quest undone, a
    // session deleted), the bank goes into debt and what comes in next repays it first. Clamping
    // here would let undo-and-redo mint free fights.
    if (e.d < 0) bank += e.d
    else if (e.d > 0) { earnedTotal += e.d; bank = Math.max(bank, Math.min(e.cap, bank + e.d)) }
    if (e.session && rule) fastUntil = Math.max(fastUntil, clock + rule.fasterForHours * HOUR)
  }
  pass(Date.parse(now))
  let nextAt: number | null = null
  if (rule && bank < rule.upTo) {
    const left = rule.everyHours * HOUR - carry
    const fast = Math.max(0, fastUntil - clock)
    nextAt = left <= fast * rule.fasterTimes ? clock + left / rule.fasterTimes : clock + fast + (left - fast * rule.fasterTimes)
  }
  return {
    available: Math.max(0, bank), earnedTotal, debt: Math.max(0, -bank),
    nextAt: nextAt == null ? null : new Date(Math.ceil(nextAt)).toISOString(), fastUntil: fastUntil > clock ? new Date(fastUntil).toISOString() : null,
  }
}

/** Fights won per week towards the weekly bounty, and when each bounty was met. */
export function arenaBounties(claims: readonly ArenaClaim[], weeks: WeekCalendar): { wins: Map<string, number>; met: { week: string; at: string }[] } {
  const wins = new Map<string, number>()
  const met: { week: string; at: string }[] = []
  for (const c of [...claims].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) {
    const week = weeks.start(c.date ?? dateOf(c.at))
    const target = rulesFor(weeks.rulesDate(week)).arenaBounty?.wins
    const before = wins.get(week) ?? 0
    wins.set(week, before + c.wins)
    if (target && before < target && before + c.wins >= target) met.push({ week, at: c.at })
  }
  return { wins, met }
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

export interface HeroParams { str: number; dex: number; con: number; level: number; gear: number; training?: TrainingCounts; strBasis?: 'lifts' | 'bodyweight' }

/** What would move the odds against a monster: one more point of each real stat, five more
 *  levels, and a better piece of gear. Deterministic (same seeds as winChance). */
export function upgradeOdds(p: HeroParams, m: Monster): { key: string; label: string; chance: number }[] {
  const at = (q: Partial<HeroParams>) => winChance(heroCombat({ ...p, ...q }), m)
  const t = p.training ?? NO_TRAINING
  return [
    { key: 'gym', label: '4 more gym sessions', chance: at({ training: { ...t, strength: t.strength + 4, sessions: t.sessions + 4 } }) },
    { key: 'climb', label: '4 more climbing sessions', chance: at({ training: { ...t, climbing: t.climbing + 4, sessions: t.sessions + 4 } }) },
    { key: 'str', label: p.strBasis === 'bodyweight' ? '+1 STR (more push-ups, pull-ups, dips in a set)' : '+1 STR (heavier lifts)', chance: at({ str: p.str + 1 }) },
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

/** The hero as the equipment planner needs it (a GameSnapshot satisfies this). */
export interface GearContext {
  equipped: Partial<Record<EquipSlot, GearItem>>
  inventory: GearItem[]
  level: { level: number }
  stats: { str: { exact: number }; dex: { exact: number }; con: { exact: number } }
  arena: { hero: HeroCombat; training: TrainingCounts }
}

const combatWith = (s: GearContext, equipped: GearContext['equipped']) => heroCombat({
  str: s.stats.str.exact, dex: s.stats.dex.exact, con: s.stats.con.exact, level: s.level.level, training: s.arena.training,
  gear: gearScore(Object.values(equipped).filter((i): i is GearItem => !!i)),
})

/** What equipping an item would change in the arena, in its best slot (the empty or weaker one). */
export function equipPreview(s: GearContext, item: GearItem): { slot: EquipSlot; atk: number; hp: number; from: HeroCombat; to: HeroCombat } | null {
  if (Object.values(s.equipped).some(i => i?.id === item.id)) return null
  const slots = slotsForItem(item)
  const slot = [...slots].sort((a, b) => gearScore(s.equipped[a] ? [s.equipped[a]] : []) - gearScore(s.equipped[b] ? [s.equipped[b]] : []))[0]
  if (!slot) return null
  const from = combatWith(s, s.equipped), to = combatWith(s, { ...s.equipped, [slot]: item })
  return { slot, atk: Math.round((to.atk - from.atk) * 10) / 10, hp: to.hp - from.hp, from, to }
}

/** Changes that put the strongest item in every slot; empty when the hero already wears them. */
export function bestLoadout(s: GearContext): { slot: EquipSlot; itemId: string }[] {
  const equipped = { ...s.equipped }
  const out: { slot: EquipSlot; itemId: string }[] = []
  const items = [...s.inventory].sort((a, b) => gearScore([b]) - gearScore([a]))
  for (const item of items) {
    const p = equipPreview({ ...s, equipped }, item)
    if (!p || p.atk <= 0) continue
    equipped[p.slot] = item
    const i = out.findIndex(o => o.slot === p.slot)
    if (i >= 0) out.splice(i, 1)
    out.push({ slot: p.slot, itemId: item.id })
  }
  return out
}
