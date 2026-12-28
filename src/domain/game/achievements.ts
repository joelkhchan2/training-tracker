import type { Rarity } from './types'
import type { Ruleset } from './rules'

export type AchievementCategory =
  | 'Consistency' | 'Strength' | 'Bodyweight' | 'Holds' | 'Climbing' | 'Cardio' | 'Running' | 'Swimming'
  | 'Rowing' | 'Cycling' | 'Walking & Hiking' | 'Steps' | 'Quests' | 'Character' | 'Loot' | 'Arena' | 'Secret'

export interface AchievementDef {
  key: string
  name: string
  desc: string
  category: AchievementCategory
  rarity: Rarity
  /** Metric name the engine tracks; unlocked once metric >= threshold. */
  metric: string
  threshold: number
  hidden?: boolean
  /** Meta achievements come from game actions (chests, shop, levels). They never grant XP,
   *  only GP / tokens / chests, so levels cannot feed back into themselves. */
  meta?: boolean
  /** Local date the achievement was added. REQUIRED for any achievement added after the first
   *  release (a test enforces it): if its criteria were already met earlier, it unlocks on this
   *  date, so adding content never rewrites past rewards (e.g. a freeze that would retroactively
   *  have saved an old streak). */
  since?: string
  /** Generated past the last authored step, so a ladder never ends. Listed only once it is next. */
  grown?: boolean
}

export interface AchievementReward { xp: number; gp: number; rerollTokens: number; enchantScrolls: number; streakFreezes: number; chestFloor: Rarity | null }

/** Rewards for unlocking, from the ruleset in force on the unlock date. Meta achievements never
 *  grant XP, so levels cannot feed back into themselves. */
export function achievementReward(def: AchievementDef, rules: Ruleset): AchievementReward {
  const r = rules.achievement[def.rarity]
  return { xp: def.meta ? 0 : r.xp, gp: r.gp, rerollTokens: r.reroll, enchantScrolls: r.scroll, streakFreezes: r.freeze, chestFloor: r.chestFloor }
}

type Tier = [threshold: number, rarity: Rarity, name?: string]
const defs: AchievementDef[] = []
const families = new Map<string, { last: AchievementDef; count: number; name: (x: { t: number; i: number }) => string; desc: (t: number) => string }>()

function family(
  category: AchievementCategory, metric: string, tiers: Tier[],
  name: (x: { t: number; i: number }) => string, desc: (t: number) => string, extra: Partial<AchievementDef> = {},
) {
  tiers.forEach(([threshold, rarity, custom], i) => {
    defs.push({ key: `${metric}:${threshold}`, name: custom ?? name({ t: threshold, i }), desc: desc(threshold), category, rarity, metric, threshold, ...extra })
  })
  families.set(metric, { last: defs[defs.length - 1], count: tiers.length, name, desc })
}

/** Local release date of the additions of December 2026 (see `since`). */
const DEC_2026 = { since: '2026-12-28' }

/** Training days, bonus quests and bounties. */
const PLAN_2026 = { since: '2026-12-29' }

/** Roman numeral of i + 1. */
export function roman(i: number): string {
  let n = i + 1, out = ''
  for (const [v, s] of [[50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) while (n >= v) { out += s; n -= v }
  return out
}
const fmt = (n: number) => n >= 1_000_000 ? `${n / 1_000_000}M` : n >= 10_000 ? `${n / 1000}k` : n.toLocaleString('en-US')

// ---------------- Consistency
family('Consistency', 'sessions.total', [[1, 'common', 'First Steps'], [10, 'common'], [25, 'uncommon'], [50, 'uncommon'], [100, 'rare', 'Centurion'], [250, 'epic'], [500, 'epic'], [1000, 'legendary', 'Thousand Sessions']],
  ({ i }) => `Dedicated ${roman(i)}`, t => `Log ${fmt(t)} session${t === 1 ? '' : 's'} of any kind.`)
family('Consistency', 'weekly.streak', [[2, 'common'], [4, 'uncommon', 'Month of Iron'], [8, 'rare'], [12, 'rare', 'Quarter Strong'], [26, 'epic', 'Half-Year Hero'], [52, 'legendary', 'Year of Discipline']],
  ({ t }) => `${t}-Week Streak`, t => `Hit your weekly session goal ${t} weeks in a row.`)
family('Consistency', 'sessions.strength', [[10, 'common'], [50, 'uncommon'], [100, 'rare'], [250, 'epic']], ({ i }) => `Iron Regular ${roman(i)}`, t => `Log ${t} strength sessions.`)
family('Consistency', 'sessions.climbing', [[10, 'common'], [50, 'uncommon'], [100, 'rare'], [250, 'epic']], ({ i }) => `Gym Rat of the Wall ${roman(i)}`, t => `Log ${t} climbing sessions.`)
family('Consistency', 'sessions.cardio', [[1, 'common', 'Heart Starter'], [10, 'common'], [50, 'uncommon'], [100, 'rare'], [250, 'epic']], ({ i }) => `Engine Builder ${roman(i)}`, t => `Log ${t} cardio session${t === 1 ? '' : 's'}.`)
family('Consistency', 'sessions.home', [[1, 'common', 'Home Field'], [10, 'common'], [50, 'uncommon'], [100, 'rare']], ({ i }) => `Living Room Legend ${roman(i)}`, t => `Log ${t} home workout${t === 1 ? '' : 's'}.`)
family('Consistency', 'days.multiDiscipline', [[1, 'common', 'Double Duty'], [10, 'uncommon'], [50, 'rare']], ({ i }) => `Hybrid Athlete ${roman(i)}`, t => `Train two different disciplines on the same day, ${t} time${t === 1 ? '' : 's'}.`)
family('Consistency', 'weeks.allThree', [[1, 'uncommon', 'Triathlete of the Week'], [10, 'rare'], [26, 'epic']], ({ i }) => `Jack of All Trades ${roman(i)}`, t => `Do strength, climbing and cardio in the same week, ${t} time${t === 1 ? '' : 's'}.`)

// ---------------- Strength volume and PRs
family('Strength', 'sets.total', [[100, 'common'], [500, 'uncommon'], [1000, 'uncommon'], [2500, 'rare'], [5000, 'epic'], [10000, 'legendary']], ({ i }) => `Set Collector ${roman(i)}`, t => `Complete ${fmt(t)} working sets.`)
family('Strength', 'reps.total', [[1000, 'common'], [5000, 'uncommon'], [10000, 'rare'], [25000, 'epic'], [100000, 'legendary']], ({ i }) => `Rep Machine ${roman(i)}`, t => `Complete ${fmt(t)} total reps.`)
family('Strength', 'tonnage.total', [[10000, 'common'], [100000, 'uncommon'], [250000, 'rare'], [500000, 'rare'], [1000000, 'epic', 'Million Pound Club'], [5000000, 'legendary']], ({ i }) => `Tonnage ${roman(i)}`, t => `Move ${fmt(t)} lb in total (weight x reps).`)
family('Strength', 'pr.count', [[1, 'common', 'Personal Best'], [10, 'uncommon'], [25, 'rare'], [50, 'epic'], [100, 'legendary', 'Record Breaker']], ({ i }) => `PR Hunter ${roman(i)}`, t => `Set ${t} personal record${t === 1 ? '' : 's'}.`)
family('Strength', 'session.maxSets', [[40, 'rare', 'Volume Junkie']], () => '', t => `Log ${t}+ working sets in one session.`, { hidden: true })

const PLATES: Record<string, { label: string; tiers: Tier[] }> = {
  bench: { label: 'Bench', tiers: [[135, 'common', 'One-Plate Bench'], [185, 'uncommon'], [225, 'rare', 'Two-Plate Bench'], [275, 'epic'], [315, 'legendary', 'Three-Plate Bench']] },
  squat: { label: 'Squat', tiers: [[135, 'common', 'One-Plate Squat'], [225, 'uncommon', 'Two-Plate Squat'], [315, 'rare', 'Three-Plate Squat'], [405, 'epic', 'Four-Plate Squat'], [495, 'legendary', 'Five-Plate Squat']] },
  deadlift: { label: 'Deadlift', tiers: [[135, 'common', 'One-Plate Pull'], [225, 'common', 'Two-Plate Pull'], [315, 'uncommon', 'Three-Plate Pull'], [405, 'rare', 'Four-Plate Pull'], [495, 'epic', 'Five-Plate Pull'], [585, 'legendary', 'Six-Plate Pull']] },
  ohp: { label: 'Overhead Press', tiers: [[95, 'common'], [135, 'uncommon', 'One-Plate Press'], [185, 'rare'], [225, 'legendary', 'Two-Plate Press']] },
}
for (const [lift, p] of Object.entries(PLATES)) {
  family('Strength', `lift.max.${lift}`, p.tiers, ({ t }) => `${p.label} ${t}`, t => `${p.label} ${t} lb for at least one rep.`)
}

const TIER_NAMES = ['Beginner', 'Novice', 'Intermediate', 'Advanced', 'Elite'] as const
const TIER_RARITY: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary']
for (const [lift, label] of [['squat', 'Squat'], ['bench', 'Bench'], ['deadlift', 'Deadlift'], ['ohp', 'Overhead Press'], ['wpullup', 'Weighted Pull-up']] as const) {
  family('Strength', `tier.${lift}`, TIER_NAMES.map((n, i) => [i + 1, TIER_RARITY[i], `${label}: ${n}`] as Tier), () => '',
    t => `Reach ${TIER_NAMES[t - 1]} on ${label} (estimated 1RM relative to body weight).`)
}
family('Strength', 'pullup.addedMax', [[25, 'uncommon'], [45, 'rare', 'Plate on the Belt'], [70, 'epic'], [90, 'epic', 'Two Plates Hanging'], [135, 'legendary']],
  ({ t }) => `Weighted Pull-up +${t}`, t => `Do a pull-up with +${t} lb added.`)

family('Strength', 'total.big3', [[500, 'common'], [750, 'uncommon'], [1000, 'rare', 'Thousand Pound Club'], [1250, 'epic'], [1500, 'legendary']],
  ({ t }) => `Big Three ${fmt(t)}`, t => `Reach ${fmt(t)} lb on squat, bench and deadlift added together (estimated 1RMs).`, DEC_2026)
family('Strength', 'session.tonnage', [[5000, 'common'], [10000, 'uncommon'], [20000, 'rare'], [40000, 'epic']],
  ({ t }) => `${fmt(t)} lb Day`, t => `Move ${fmt(t)} lb in one session (weight x reps).`, DEC_2026)
for (const [group, title] of [['Chest', 'Chest Builder'], ['Back', 'Back Builder'], ['Shoulders', 'Boulder Shoulders'], ['Arms', 'Arm Farm'], ['Legs', 'Never Skips Leg Day'], ['Core', 'Core of Steel']] as const) {
  family('Strength', `sets.group.${group}`, [[50, 'common'], [250, 'uncommon'], [1000, 'rare'], [2500, 'epic']],
    ({ i }) => `${title} ${roman(i)}`, t => `Complete ${fmt(t)} working sets for ${group.toLowerCase()}.`, DEC_2026)
}
family('Strength', 'weeks.fullBody', [[1, 'common', 'Nothing Left Out'], [10, 'uncommon'], [26, 'rare'], [52, 'epic']],
  ({ i }) => `Balanced ${roman(i)}`, t => `Train chest, back, shoulders, legs and core in the same week${t === 1 ? '' : `, ${t} times`}.`, DEC_2026)

// Weeks at your goal add up and are never lost, unlike a streak. The steps sit where the evidence puts the
// hard part: about 6 weeks to build a gym habit, half of all streaks broken by week 6, half a year to settle.
family('Consistency', 'weeks.goalMet', [[1, 'common', 'On Target'], [6, 'uncommon', 'Past the Drop-off'], [12, 'uncommon'], [26, 'rare', 'Second Nature'], [52, 'epic']],
  ({ t }) => `${t} Good Weeks`, t => `Reach your weekly session goal in ${t} week${t === 1 ? '' : 's'}. Missed weeks never take any away.`, PLAN_2026)
family('Consistency', 'plan.daysKept', [[1, 'common', 'Said and Done'], [10, 'common'], [50, 'uncommon'], [150, 'rare'], [400, 'epic']],
  ({ i }) => `On Schedule ${roman(i)}`, t => `Train on ${t === 1 ? 'a day' : `${t} days`} you planned.`, PLAN_2026)
family('Consistency', 'plan.fullWeeks', [[1, 'common', 'To the Letter'], [10, 'uncommon'], [26, 'rare'], [52, 'epic']],
  ({ i }) => `To the Letter ${roman(i)}`, t => `Train on every planned day of the week${t === 1 ? '' : `, ${t} times`}.`, PLAN_2026)
family('Consistency', 'plan.bounceBacks', [[1, 'common', 'Bounce Back'], [10, 'uncommon'], [30, 'rare']],
  ({ i }) => `Bounce Back ${roman(i)}`, t => `Train within 3 days of a planned day you missed${t === 1 ? '' : `, ${t} times`}.`, PLAN_2026)
family('Consistency', 'days.weekdays', [[7, 'uncommon', 'Any Day Works']], () => '', () => 'Train on each day of the week at least once.', PLAN_2026)

family('Consistency', 'comebacks', [[1, 'common', 'Welcome Back'], [5, 'uncommon', 'Never Out for Long']], () => '', t => `Return to training after a week or more away${t === 1 ? '' : `, ${t} times`}.`)
family('Consistency', 'streak.repairs', [[1, 'uncommon', 'Comeback Kid'], [5, 'rare', 'Unbreakable']], () => '', t => `Repair a broken weekly streak${t === 1 ? '' : ` ${t} times`}.`)
family('Consistency', 'monthly.completed', [[1, 'uncommon', 'Month Conquered'], [6, 'rare', 'Half a Year of Months'], [12, 'epic', 'Twelve for Twelve']], () => '', t => `Complete the monthly session challenge ${t} time${t === 1 ? '' : 's'}.`)
family('Quests', 'wagers.won', [[1, 'common', 'Put Your Money Where Your Squat Is'], [10, 'uncommon', 'High Roller'], [25, 'rare', 'House Always Loses']], () => '', t => `Win ${t} weekly wager${t === 1 ? '' : 's'}.`)

family('Strength', 'exercises.distinct', [[10, 'common'], [25, 'uncommon'], [50, 'rare'], [100, 'epic']],
  ({ i }) => `Toolbox ${roman(i)}`, t => `Log ${t} different exercises.`, PLAN_2026)

// ---------------- Bodyweight
const BW_LABEL = { pushups: 'Push-ups', pullups: 'Pull-ups', chinups: 'Chin-ups', dips: 'Dips' } as const
family('Bodyweight', 'set.maxReps.pushups', [[10, 'common'], [25, 'uncommon'], [40, 'rare'], [60, 'epic'], [100, 'legendary', 'Hundred Push-ups']], ({ t }) => `${t} Push-ups`, t => `${t} push-ups in one set.`)
family('Bodyweight', 'set.maxReps.pullups', [[1, 'common', 'First Pull-up'], [5, 'common'], [10, 'uncommon'], [15, 'rare'], [20, 'epic'], [30, 'legendary']], ({ t }) => `${t} Pull-ups`, t => `${t} pull-up${t === 1 ? '' : 's'} in one set.`)
family('Bodyweight', 'set.maxReps.chinups', [[5, 'common'], [10, 'uncommon'], [15, 'rare'], [20, 'epic'], [30, 'legendary']], ({ t }) => `${t} Chin-ups`, t => `${t} chin-ups in one set.`)
family('Bodyweight', 'set.maxReps.dips', [[10, 'common'], [20, 'uncommon'], [30, 'rare'], [50, 'epic']], ({ t }) => `${t} Dips`, t => `${t} dips in one set.`)
family('Bodyweight', 'dips.addedMax', [[25, 'uncommon'], [45, 'rare'], [90, 'epic']], ({ t }) => `Weighted Dip +${t}`, t => `Do a dip with +${t} lb added.`, DEC_2026)
family('Bodyweight', 'set.maxReps.legraises', [[10, 'common'], [15, 'uncommon'], [20, 'rare'], [30, 'epic']], ({ t }) => `${t} Leg Raises`, t => `${t} hanging leg or knee raises in one set.`, DEC_2026)
family('Bodyweight', 'set.maxReps.toestobar', [[1, 'common', 'Toes, Meet Bar'], [5, 'uncommon'], [10, 'rare'], [20, 'epic']], ({ t }) => `${t} Toes to Bar`, t => `${t} toes-to-bar in one set.`, DEC_2026)
for (const k of ['pushups', 'pullups', 'chinups', 'dips'] as const) {
  const tiers: Tier[] = k === 'pushups'
    ? [[100, 'common'], [1000, 'uncommon'], [5000, 'rare'], [10000, 'epic'], [50000, 'legendary']]
    : [[100, 'common'], [1000, 'uncommon'], [2500, 'rare'], [5000, 'epic'], [10000, 'legendary']]
  family('Bodyweight', `reps.${k}`, tiers, ({ i }) => `${BW_LABEL[k]} Lifetime ${roman(i)}`, t => `${fmt(t)} lifetime ${BW_LABEL[k].toLowerCase()}.`)
}

// ---------------- Holds
const HOLDS: [string, string, Tier[]][] = [
  ['plank', 'Plank', [[60, 'common'], [120, 'uncommon'], [300, 'rare'], [600, 'epic']]],
  ['deadhang', 'Dead Hang', [[30, 'common'], [60, 'uncommon'], [120, 'rare'], [180, 'epic']]],
  ['frontlever', 'Front Lever', [[3, 'uncommon'], [10, 'rare'], [20, 'epic'], [30, 'legendary']]],
  ['lsit', 'L-sit', [[10, 'common'], [30, 'uncommon'], [60, 'rare']]],
  ['handstand', 'Handstand', [[10, 'uncommon'], [30, 'rare'], [60, 'epic']]],
]
for (const [k, label, tiers] of HOLDS) family('Holds', `hold.max.${k}`, tiers, ({ t }) => `${label} ${t >= 60 ? `${t / 60} min` : `${t}s`}`, t => k === 'frontlever' ? `Hold a front lever, or a progression towards it, for ${t} seconds.` : `Hold ${k === 'lsit' ? 'an L-sit' : `a ${label.toLowerCase()}`} for ${t} seconds.`)

family('Holds', 'hang.addedMax', [[10, 'common'], [25, 'uncommon'], [45, 'rare'], [70, 'epic'], [100, 'legendary']],
  ({ t }) => `Iron Fingers +${t}`, t => `Hang for at least 5 seconds with +${t} lb added (max hangs, hangboard, dead hangs).`, DEC_2026)

// ---------------- Climbing
const GRADES = 18 // V0 to V17, the hardest boulder climbed so far
const GRADE_RARITY: Rarity[] = ['common', 'common', 'common', 'uncommon', 'uncommon', 'rare', 'rare', 'epic', 'epic', 'epic', 'legendary', 'legendary', 'legendary']
family('Climbing', 'climb.maxGradePlus1', GRADE_RARITY.map((r, g) => [g + 1, r] as Tier), ({ t }) => `Send V${t - 1}`, t => `Send a V${t - 1} boulder.`)
for (let g = GRADE_RARITY.length; g < GRADES; g++) family('Climbing', 'climb.maxGradePlus1', [[g + 1, 'legendary']], ({ t }) => `Send V${t - 1}`, t => `Send a V${t - 1} boulder.`, { ...DEC_2026, grown: true })
family('Climbing', 'climb.sends', [[10, 'common'], [50, 'uncommon'], [100, 'uncommon'], [250, 'rare'], [500, 'epic'], [1000, 'legendary']], ({ i }) => `Sender ${roman(i)}`, t => `${fmt(t)} total sends.`)
family('Climbing', 'climb.attempts', [[100, 'common'], [500, 'uncommon'], [1000, 'rare'], [5000, 'epic']], ({ i }) => `Try Hard ${roman(i)}`, t => `${fmt(t)} total attempts.`)
family('Climbing', 'climb.newSends', [[25, 'uncommon'], [100, 'rare'], [250, 'epic']], ({ i }) => `New Ground ${roman(i)}`, t => `${t} sends on new problems (repeats excluded).`)
family('Climbing', 'climb.sessionSends', [[10, 'uncommon'], [20, 'rare'], [30, 'epic']], ({ t }) => `${t}-Send Session`, t => `${t} sends in a single session.`)
family('Climbing', 'climb.sessionNew', [[3, 'common'], [6, 'uncommon'], [10, 'rare'], [15, 'epic']], ({ t }) => `${t} Fresh Sends`, t => `Send ${t} new problems in one session.`, PLAN_2026)
family('Climbing', 'climb.sessionGrades', [[3, 'common'], [5, 'uncommon'], [7, 'rare']], ({ t }) => `${t}-Grade Pyramid`, t => `Send boulders at ${t} different grades in one session.`, PLAN_2026)
family('Climbing', 'climb.hardAttempts', [[50, 'uncommon'], [200, 'rare'], [500, 'epic']], ({ i }) => `Projector ${roman(i)}`, t => `${t} attempts at or above your max grade at the time.`)

family('Climbing', 'climb.flashes', [[5, 'common'], [25, 'uncommon'], [100, 'rare'], [250, 'epic']],
  ({ i }) => `Flash ${roman(i)}`, t => `Flash ${t} new problems. Counts the first-try sends your logged tries prove.`, DEC_2026)
family('Climbing', 'climb.maxFlashPlus1', [[3, 'common'], [4, 'uncommon'], [5, 'uncommon'], [6, 'rare'], [7, 'epic'], [8, 'epic'], [9, 'legendary']],
  ({ t }) => `Flash V${t - 1}`, t => `Send a new V${t - 1} on the first try.`, DEC_2026)
for (let g = 9; g < GRADES; g++) family('Climbing', 'climb.maxFlashPlus1', [[g + 1, 'legendary']], ({ t }) => `Flash V${t - 1}`, t => `Send a new V${t - 1} on the first try.`, { ...DEC_2026, grown: true })
for (const [g, tiers] of [
  [4, [[25, 'common'], [100, 'uncommon'], [250, 'rare']]], [5, [[10, 'common'], [50, 'uncommon'], [150, 'rare']]],
  [6, [[5, 'uncommon'], [25, 'rare'], [100, 'epic']]], [7, [[5, 'rare'], [25, 'epic'], [100, 'legendary']]], [8, [[5, 'epic'], [25, 'legendary']]],
] as [number, Tier[]][]) {
  family('Climbing', `climb.sendsFrom.${g}`, tiers, ({ i }) => `V${g} Regular ${roman(i)}`, t => `Send ${t} new problems at V${g} or harder.`, DEC_2026)
}
for (let g = 9; g < GRADES; g++) family('Climbing', `climb.sendsFrom.${g}`, [[5, 'epic'], [25, 'legendary']], ({ i }) => `V${g} Regular ${roman(i)}`, t => `Send ${t} new problems at V${g} or harder.`, { ...DEC_2026, grown: true })

// ---------------- Cardio (general + per sport)
family('Cardio', 'cardio.minutes', [[60, 'common'], [600, 'uncommon'], [3000, 'rare'], [10000, 'epic'], [30000, 'legendary']], ({ i }) => `Endurance ${roman(i)}`, t => `${fmt(t)} total cardio minutes.`)
family('Cardio', 'cardio.classes', [[3, 'uncommon', 'Cross-Trainer'], [5, 'rare', 'Decathlete']], () => '', t => `Log ${t} different kinds of cardio.`)
family('Running', 'run.longestKm', [[1, 'common', 'First Kilometre'], [5, 'uncommon', '5K'], [10, 'rare', '10K'], [21.0975, 'epic', 'Half Marathon'], [42.195, 'legendary', 'Marathon']], () => '', t => `Run ${t} km in one session.`)
family('Running', 'run.km', [[10, 'common'], [50, 'uncommon'], [100, 'uncommon'], [500, 'rare'], [1000, 'epic'], [5000, 'legendary']], ({ i }) => `Road Runner ${roman(i)}`, t => `Run ${fmt(t)} km in total.`)
family('Swimming', 'swim.sessions', [[1, 'common', 'Into the Deep'], [10, 'uncommon'], [50, 'rare']], ({ i }) => `Swimmer ${roman(i)}`, t => `Log ${t} swim${t === 1 ? '' : 's'}.`)
family('Swimming', 'swim.longestKm', [[0.5, 'common'], [1, 'uncommon'], [2, 'rare'], [3.8, 'epic', 'Ironman Swim']], ({ t }) => `Swim ${t} km`, t => `Swim ${t} km in one session.`)
family('Swimming', 'swim.km', [[10, 'uncommon'], [50, 'rare'], [100, 'epic']], ({ i }) => `Channel Crosser ${roman(i)}`, t => `Swim ${t} km in total.`)
family('Rowing', 'row.longestKm', [[2, 'uncommon', '2K Erg Test'], [5, 'uncommon'], [10, 'rare'], [21.0975, 'epic', 'Half Marathon Row'], [42.195, 'legendary', 'Marathon Row']], ({ t }) => `Row ${t} km`, t => `Row ${t} km in one session.`)
family('Rowing', 'row.km', [[10, 'common'], [100, 'uncommon'], [500, 'rare'], [1000, 'epic']], ({ i }) => `Oarsman ${roman(i)}`, t => `Row ${t} km in total.`)
family('Cycling', 'bike.longestKm', [[20, 'common'], [50, 'uncommon'], [100, 'rare', 'Metric Century'], [160.9, 'epic', 'Century Ride']], ({ t }) => `Ride ${t} km`, t => `Ride ${t} km in one session.`)
family('Cycling', 'bike.km', [[100, 'common'], [1000, 'uncommon'], [5000, 'rare'], [10000, 'epic']], ({ i }) => `Road Warrior ${roman(i)}`, t => `Ride ${fmt(t)} km in total.`)
family('Walking & Hiking', 'hike.sessions', [[1, 'common', 'Trailhead'], [10, 'uncommon'], [50, 'rare']], ({ i }) => `Hiker ${roman(i)}`, t => `Log ${t} hike${t === 1 ? '' : 's'}.`)
family('Walking & Hiking', 'hike.longestKm', [[10, 'uncommon'], [20, 'rare'], [40, 'epic']], ({ t }) => `Trek ${t} km`, t => `Hike ${t} km in one outing.`)
family('Walking & Hiking', 'walk.km', [[50, 'common'], [500, 'uncommon'], [2000, 'rare']], ({ i }) => `Wanderer ${roman(i)}`, t => `Walk ${fmt(t)} km in total (logged walks).`)

// ---------------- Steps
family('Steps', 'steps.days10k', [[1, 'common', 'Step Goal Met'], [7, 'uncommon'], [30, 'rare'], [100, 'epic'], [365, 'legendary', 'Year of Steps']], ({ i }) => `Stepper ${roman(i)}`, t => `Hit your daily step goal on ${t} day${t === 1 ? '' : 's'}.`)
family('Steps', 'steps.streak10k', [[7, 'uncommon', 'Week of Walking'], [30, 'rare'], [100, 'epic']], ({ t }) => `${t}-Day Step Streak`, t => `Hit your step goal ${t} days in a row.`)

// ---------------- Quests
family('Quests', 'quests.completed', [[1, 'common', 'Quest Accepted'], [50, 'uncommon'], [250, 'rare'], [1000, 'epic']], ({ i }) => `Adventurer ${roman(i)}`, t => `Complete ${t} daily quest${t === 1 ? '' : 's'}.`)
family('Quests', 'quests.dailyClears', [[1, 'common', 'Daily Clear'], [7, 'common'], [30, 'uncommon'], [100, 'rare'], [365, 'legendary']], ({ i }) => `Completionist ${roman(i)}`, t => `Clear all daily quests on ${t} day${t === 1 ? '' : 's'}.`)
family('Quests', 'quests.dailyClearStreak', [[3, 'common'], [7, 'uncommon'], [30, 'rare'], [100, 'epic'], [365, 'legendary']], ({ t }) => `${t}-Day Clear Streak`, t => `Clear all daily quests ${t} days in a row.`)
family('Quests', 'weekly.questsCompleted', [[3, 'common'], [30, 'uncommon'], [100, 'rare']], ({ i }) => `Weekly Warrior ${roman(i)}`, t => `Complete ${t} weekly quests.`)
family('Quests', 'quests.bonus', [[1, 'common', 'Extra Mile'], [10, 'common'], [30, 'uncommon'], [100, 'rare'], [250, 'epic']], ({ i }) => `Extra Mile ${roman(i)}`, t => `Complete ${t} daily bonus quest${t === 1 ? '' : 's'}.`, PLAN_2026)
family('Quests', 'weekly.clears', [[1, 'common', 'Clean Sweep'], [10, 'uncommon'], [26, 'rare'], [52, 'epic']], ({ i }) => `Clean Sweep ${roman(i)}`, t => `Earn ${t} weekly chest${t === 1 ? '' : 's'}.`, PLAN_2026)
family('Quests', 'quests.critDays', [[1, 'uncommon', 'Natural 20'], [10, 'rare', 'Blessed by the Dice']], () => '', t => `Roll a natural 20 on a daily clear ${t} time${t === 1 ? '' : 's'}.`)

// ---------------- Character (meta)
family('Character', 'level', [[2, 'common'], [5, 'common'], [10, 'uncommon'], [15, 'uncommon'], [20, 'rare'], [25, 'rare'], [30, 'epic', 'Paragon'], [40, 'epic'], [50, 'legendary'], [75, 'legendary'], [100, 'legendary', 'Living Legend']],
  ({ t }) => `Level ${t}`, t => `Reach character level ${t}.`, { meta: true })
family('Character', 'gp.earned', [[1000, 'uncommon'], [10000, 'rare'], [50000, 'epic']], ({ i }) => `Treasure Hoard ${roman(i)}`, t => `Earn ${fmt(t)} GP in total.`, { meta: true })

// ---------------- Loot (meta)
family('Loot', 'chests.opened', [[1, 'common', 'Loot Goblin'], [10, 'uncommon'], [50, 'rare'], [100, 'epic']], ({ i }) => `Chest Cracker ${roman(i)}`, t => `Open ${t} chest${t === 1 ? '' : 's'}.`, { meta: true })
family('Loot', 'loot.epic', [[1, 'uncommon', 'Purple Haze']], () => '', () => 'Obtain an epic item.', { meta: true })
family('Loot', 'loot.legendary', [[1, 'epic', 'Orange Glow'], [5, 'legendary', 'Legend Collector']], () => '', t => `Obtain ${t} legendary item${t === 1 ? '' : 's'}.`, { meta: true })
family('Loot', 'items.fullSet', [[1, 'uncommon', 'Fully Geared']], () => '', () => 'Have an item equipped in all 7 slots.', { meta: true })
family('Loot', 'enchants', [[1, 'common', 'Enchanter'], [10, 'rare', 'Arcane Smith']], () => '', t => `Enchant ${t} item${t === 1 ? '' : 's'}.`, { meta: true })
family('Loot', 'shop.purchases', [[1, 'common', 'First Purchase'], [10, 'uncommon'], [50, 'rare']], ({ i }) => `Patron ${roman(i)}`, t => `Buy ${t} thing${t === 1 ? '' : 's'} from the shop.`, { meta: true })
family('Loot', 'items.sold', [[1, 'common', 'Pawnbroker'], [25, 'uncommon']], ({ i }) => `Merchant ${roman(i)}`, t => `Sell ${t} item${t === 1 ? '' : 's'}.`, { meta: true })
family('Loot', 'loot.critFail', [[1, 'uncommon', 'Critical Fail']], () => '', () => 'Roll a natural 1 on a chest.', { meta: true, hidden: true })

// ---------------- Arena (meta)
family('Arena', 'arena.maxStage', [[5, 'common', 'First Blood'], [10, 'common'], [25, 'uncommon'], [50, 'rare'], [100, 'epic'], [200, 'legendary']], ({ t }) => `Stage ${t}`, t => `Reach arena stage ${t}.`, { meta: true })
family('Arena', 'arena.bosses', [[1, 'uncommon', 'Giant Slayer'], [5, 'rare'], [10, 'epic'], [20, 'legendary']], ({ i }) => `Boss Hunter ${roman(i)}`, t => `Defeat ${t} arena boss${t === 1 ? '' : 'es'}.`, { meta: true })
family('Arena', 'arena.wins', [[10, 'common'], [100, 'uncommon'], [500, 'rare'], [2000, 'epic']], ({ i }) => `Gladiator ${roman(i)}`, t => `Win ${t} arena fights.`, { meta: true })

family('Arena', 'arena.bounties', [[1, 'common', 'Bounty Hunter'], [10, 'uncommon'], [26, 'rare'], [52, 'epic']], ({ i }) => `Bounty Hunter ${roman(i)}`, t => `Complete ${t} weekly arena bount${t === 1 ? 'y' : 'ies'}.`, { ...PLAN_2026, meta: true })

// ---------------- Secret
const SECRETS: [string, string, string, Rarity][] = [
  ['special.christmas', 'Festive Gains', 'Train on December 25.', 'rare'],
  ['special.newyear', 'Resolution Keeper', 'Train on January 1.', 'uncommon'],
  ['special.halloween', 'Spooky Strong', 'Train on October 31.', 'uncommon'],
  ['special.leapday', 'Leap of Faith', 'Train on February 29.', 'epic'],
  ['special.friday13', 'Unlucky? Never', 'Train on a Friday the 13th.', 'rare'],
]
for (const [metric, name, desc, rarity] of SECRETS) defs.push({ key: `${metric}:1`, name, desc, category: 'Secret', rarity, metric, threshold: 1, hidden: true })
for (const [metric, name, desc] of [
  ['special.valentine', 'Self Love', 'Train on February 14.'], ['special.piday', 'Slice of Strength', 'Train on March 14.'], ['special.maythe4th', 'Use the Force', 'Train on May 4.'],
]) defs.push({ key: `${metric}:1`, name, desc, category: 'Secret', rarity: 'uncommon', metric, threshold: 1, hidden: true, ...PLAN_2026 })

// ---------------- Steps past the last authored one
/** Totals keep growing on the 1, 2.5, 5, 10 scale; the rest climb by a fixed amount. */
const NICE = [1, 2.5, 5]
function nextNice(n: number): number {
  for (let mag = 10 ** Math.floor(Math.log10(n)); ; mag *= 10) for (const m of NICE) if (m * mag > n * 1.2 && Number.isInteger(m * mag)) return m * mag
}
const GROW_STEPS = 12
const LINEAR: Record<string, number> = {
  'weeks.goalMet': 52, 'climb.sessionNew': 5,
  'weekly.streak': 52, 'monthly.completed': 12, 'steps.streak10k': 100, 'quests.dailyClearStreak': 365, level: 25, 'arena.maxStage': 100, 'arena.bosses': 10,
  'lift.max.bench': 45, 'lift.max.squat': 90, 'lift.max.deadlift': 90, 'lift.max.ohp': 45, 'pullup.addedMax': 45, 'dips.addedMax': 45, 'hang.addedMax': 25, 'total.big3': 250,
  'set.maxReps.pushups': 25, 'set.maxReps.pullups': 5, 'set.maxReps.chinups': 5, 'set.maxReps.dips': 10, 'set.maxReps.legraises': 10, 'set.maxReps.toestobar': 5,
  'hold.max.plank': 300, 'hold.max.deadhang': 60, 'hold.max.frontlever': 10, 'hold.max.lsit': 30, 'hold.max.handstand': 60, 'climb.sessionSends': 10,
  'run.longestKm': 10, 'row.longestKm': 10, 'bike.longestKm': 50, 'swim.longestKm': 2, 'hike.longestKm': 10, 'session.tonnage': 20000,
}
/** Ladders with a natural end: levels, grades, one-offs. */
const ENDS = /^(tier\.|special\.|climb\.max|cardio\.classes|days\.weekdays|climb\.sessionGrades|session\.maxSets|loot\.epic|loot\.critFail|items\.fullSet)/
for (const [metric, f] of families) {
  if (ENDS.test(metric)) continue
  let t = f.last.threshold
  for (let k = 0; k < GROW_STEPS; k++) {
    t = LINEAR[metric] ? Number((t + LINEAR[metric]).toFixed(4)) : nextNice(t)
    const i = f.count + k
    defs.push({ ...f.last, key: `${metric}:${t}`, name: f.name({ t, i }) || `${f.last.name} ${roman(k + 1)}`, desc: f.desc(t), threshold: t, since: f.last.since ?? DEC_2026.since, grown: true })
  }
}

export const ACHIEVEMENTS: readonly AchievementDef[] = defs

export const ACHIEVEMENT_CATEGORIES: readonly AchievementCategory[] = [
  'Consistency', 'Strength', 'Bodyweight', 'Holds', 'Climbing', 'Cardio', 'Running', 'Swimming', 'Rowing',
  'Cycling', 'Walking & Hiking', 'Steps', 'Quests', 'Character', 'Loot', 'Arena', 'Secret',
]
