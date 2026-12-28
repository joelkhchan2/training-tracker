import type { Rarity } from './types'

/** All reward tuning lives here, as append-only rulesets.
 *
 *  The engine replays history every load, so editing a number in place would silently rewrite
 *  every past reward (levels could drop, earned chests could vanish). Instead:
 *    - NEVER edit a ruleset once its date has come (a test pins RULESET_V1).
 *    - To retune, append a new ruleset with a later `effectiveFrom` date. Events on or after that
 *      local date use it; everything before keeps the rules it was earned under.
 *  The level curve (levels.ts) is deliberately NOT versioned: it maps total XP to a level and is
 *  pinned by tests. */
export interface Ruleset {
  id: string
  /** Local date (YYYY-MM-DD) from which this ruleset applies. */
  effectiveFrom: string
  xp: {
    strengthPerSet: number
    strengthSetCap: number
    homeSetCap: number
    sessionBonus: number
    climbingCap: number
    /** XP per climbing attempt / send on a NEW problem, before the grade factor. */
    climbAttempt: number
    climbSend: number
    /** Multiplier for repeats (problems already sent on an earlier day). */
    repeatFactor: number
    /** Grade factor by distance below your max grade before the session: [at/above, -1, -2, lower]. */
    gradeFactors: [number, number, number, number]
    cardioPerMinute: number
    cardioMinuteCap: number
    /** Minutes assumed per km when a cardio row has distance but no duration. */
    minutesPerKmFallback: number
    pr: number
    /** PR XP is paid for at most this many PRs per calendar day (not per session), so splitting
     *  a workout into many tiny sessions cannot farm PRs. */
    prCapPerDay: number
    quest: number
    dailyClear: number
    critDay: number
    weeklyQuest: number
    /** First session after a gap of `comebackGapDays`+ days (no punishment for lapses; a
     *  welcome back instead). */
    comeback: number
    comebackGapDays: number
    /** First session of a calendar month (fresh-start effect). */
    freshStart: number
    /** Session XP multiplier for the 1st, 2nd, 3rd+ session of the SAME discipline on one day,
     *  so splitting one workout into many sessions is not rewarded. */
    sameDaySessionFactors: number[]
  }
  gp: { session: number; pr: number; quest: number; dailyClear: number; weeklyQuest: number; levelUpBase: number; levelUpPerLevel: number }
  levelUp: { rerollEvery: number; freezeEvery: number; rareChestEvery: number }
  achievement: Record<Rarity, { xp: number; gp: number; reroll: number; scroll: number; freeze: number; chestFloor: Rarity | null }>
  weekly: {
    /** Default weekly session goal; the user can set their own (dated). */
    sessionGoal: number
    dailyQuestGoal: number
    varietyGoal: number
    restDayGoal: number
    clearsGoal: number
    stepDaysGoal: number
    cardioMinutesGoal: number
    hardClimbAttemptsGoal: number
    /** How many rotating quests join the fixed session quest each week. */
    rotating: number
    /** Targets follow your own last 4 weeks instead of fixed numbers, full-clear quests are drawn
     *  only for people who do nearly all of them, and no quest asks for more sessions than your
     *  goal (training more than planned should never be what a quest pays for). */
    adaptive?: boolean
    /** Which quests can be drawn: quests of a later pool wait for the ruleset that names it. */
    pool?: number
    /** Quests that may be left undone and still earn the weekly chest. A little slack keeps people
     *  going after a miss (Sharif & Shu, "emergency reserves"). */
    clearSlack?: number
    clearChestFloor: Rarity
  }
  monthly: { weeksPerMonth: number; xp: number; gp: number; chestFloor: Rarity }
  wager: { maxStake: number; payoutMultiplier: number
    /** Sessions that must still be missing from the goal when staking (default 1), so it is a bet
     *  and not a formality. */
    minSessionsLeft?: number }
  /** Default daily step goal; the user can set their own (dated). */
  stepGoal: number
  /** Most streak freezes you can hold (extra ones earned are not banked), so a pile of freezes
   *  cannot make the streak meaningless. */
  freezeCap: number
  /** Minimum plausible values; anything outside is ignored by the game (typos never pay). */
  plausible: { maxWeight: number; maxReps: number; maxHoldSeconds: number; minBodyWeight: number; maxBodyWeight: number; maxGrade: number; maxKm: number; maxMinutes: number }
  energy: { perSession: number; perQuest: number; cap: number
    /** Energy that comes back with time, up to `upTo`: far below the bank's cap, so training stays the
     *  main source. A session makes it refill `fasterTimes` as fast for `fasterForHours`. */
    refill?: EnergyRefill }
  /** Training on a day you planned, and coming back within `bounceDays` of a planned day you missed
   *  (the most effective nudge in a 61,000-person gym study). The two pay the same, so missing a
   *  day on purpose never earns more. */
  plan?: { xp: number; gp: number; bounceXp: number; bounceGp: number; bounceDays: number }
  /** One extra recovery or habit quest a day. Never part of the daily clear. */
  bonusQuest?: boolean
  /** Arena fights to win in a week for a one-off reward (game currency only, never XP). */
  arenaBounty?: { wins: number; gp: number; rerollTokens: number }
}

export interface EnergyRefill { everyHours: number; fasterTimes: number; fasterForHours: number; upTo: number }

export const RULESET_V1: Ruleset = {
  id: 'v1',
  effectiveFrom: '0000-01-01',
  xp: {
    strengthPerSet: 10, strengthSetCap: 30, homeSetCap: 20, sessionBonus: 25,
    climbingCap: 300, climbAttempt: 3, climbSend: 5, repeatFactor: 0.3, gradeFactors: [3, 2, 1, 0.5],
    cardioPerMinute: 2, cardioMinuteCap: 120, minutesPerKmFallback: 6,
    pr: 20, prCapPerDay: 3,
    quest: 10, dailyClear: 10, critDay: 30, weeklyQuest: 50,
    comeback: 50, comebackGapDays: 7, freshStart: 15, sameDaySessionFactors: [1, 0.5, 0.25, 0],
  },
  gp: { session: 10, pr: 5, quest: 3, dailyClear: 5, weeklyQuest: 15, levelUpBase: 20, levelUpPerLevel: 1 },
  levelUp: { rerollEvery: 5, freezeEvery: 5, rareChestEvery: 10 },
  achievement: {
    common: { xp: 5, gp: 2, reroll: 0, scroll: 0, freeze: 0, chestFloor: null },
    uncommon: { xp: 10, gp: 5, reroll: 0, scroll: 0, freeze: 0, chestFloor: null },
    rare: { xp: 25, gp: 10, reroll: 0, scroll: 0, freeze: 0, chestFloor: 'uncommon' },
    epic: { xp: 50, gp: 25, reroll: 1, scroll: 1, freeze: 0, chestFloor: 'rare' },
    legendary: { xp: 100, gp: 50, reroll: 1, scroll: 1, freeze: 1, chestFloor: 'epic' },
  },
  weekly: {
    sessionGoal: 3, dailyQuestGoal: 10, varietyGoal: 2, restDayGoal: 2, clearsGoal: 3, stepDaysGoal: 5,
    cardioMinutesGoal: 60, hardClimbAttemptsGoal: 15, rotating: 2, clearChestFloor: 'uncommon',
  },
  monthly: { weeksPerMonth: 4, xp: 100, gp: 30, chestFloor: 'rare' },
  wager: { maxStake: 200, payoutMultiplier: 2 },
  stepGoal: 10_000,
  freezeCap: 3,
  plausible: { maxWeight: 1500, maxReps: 1000, maxHoldSeconds: 4 * 3600, minBodyWeight: 60, maxBodyWeight: 700, maxGrade: 17, maxKm: 1000, maxMinutes: 24 * 60 },
  energy: { perSession: 10, perQuest: 2, cap: 50 },
}

/** Something to do between workouts: energy that also refills with time, planned training days and a
 *  daily bonus quest. */
export const RULESET_V1_1: Ruleset = {
  ...RULESET_V1,
  id: 'v1.1',
  effectiveFrom: '2026-12-29',
  energy: { ...RULESET_V1.energy, refill: { everyHours: 12, fasterTimes: 2, fasterForHours: 72, upTo: 8 } },
  plan: { xp: 20, gp: 3, bounceXp: 20, bounceGp: 3, bounceDays: 3 },
  bonusQuest: true,
}

/** After year-long simulations: quests people can reach, a wager that is a real bet and not 40% of all
 *  gold, and energy that gets spent. Starts on a Monday, so no week is judged by two rulesets. */
export const RULESET_V2: Ruleset = {
  ...RULESET_V1_1,
  id: 'v2',
  effectiveFrom: '2027-01-04',
  weekly: { ...RULESET_V1.weekly, hardClimbAttemptsGoal: 10, adaptive: true, pool: 2, rotating: 3, clearSlack: 1 },
  wager: { maxStake: 50, payoutMultiplier: 2, minSessionsLeft: 2 },
  energy: { perSession: 6, perQuest: 1, cap: 30, refill: RULESET_V1_1.energy.refill },
  arenaBounty: { wins: 20, gp: 25, rerollTokens: 1 },
}

/** Working sets that make a day's quick sets count as a session. Not versioned: changing it re-scores the past. */
export const QUICK_SESSION_MIN_SETS = 5

export const RULESETS: readonly Ruleset[] = [RULESET_V1, RULESET_V1_1, RULESET_V2]

/** The ruleset in force on a local date (latest effectiveFrom <= date). */
export function rulesFor(date: string): Ruleset {
  let r = RULESETS[0]
  for (const x of RULESETS) if (x.effectiveFrom <= date) r = x
  return r
}

/** The ruleset in force now (for display text). */
export function currentRules(today: string): Ruleset { return rulesFor(today) }
