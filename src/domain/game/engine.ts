import { epley1RM, round1 } from '../oneRepMax'
import { formatDistance } from '../cardio'
import { newProblemShare, parseVGrade } from '../climbing'
import { strengthLevel } from '../strengthStandards'
import { muscleGroupFor } from '../volume'
import { HOME_WORKOUT_SESSION_TYPE, QUICK_SETS_SESSION_TYPE } from '../presets/homeWorkout'
import { ACHIEVEMENTS, achievementReward, type AchievementDef } from './achievements'
import { arenaBounties, energyBalance, gearScore, heroCombat, type EnergyEvent, type HeroCombat, type TrainingCounts } from './arena'
import { bonusQuestDef, bonusQuestFor } from './bonus'
import { bodyweightKey, cardioClass, holdKey, hangingCoreKey, isLoadedHang, liftKey, type LiftKey } from './classify'
import { addDays, dateOf, daysBetween, isFriday13 } from './dates'
import { levelFromXp, xpToNext, type LevelProgress } from './levels'
import { currentEquipped, gpMultiplier, makeBonusTimeline, pityStatus, sumBonuses, xpMultiplier, type Bonuses, type PityStatus, type XpCategory } from './loot'
import { rollD20, seededRng } from './rng'
import { QUICK_SESSION_MIN_SETS, RULESETS, rulesFor, type EnergyRefill, type Ruleset } from './rules'
import { computeStats, type CharacterStats } from './stats'
import { sanitizeInput } from './sanitize'
import { buildTrainingWeek, missedBefore, type TrainingWeek } from './trainingWeek'
import { chosenWeekStart, weekCalendar, weekdayOf } from './weeks'
import { assignWeeklyQuests, type AssignedQuest, type WeekCounter, type WeeklyQuestKey } from './weekly'
import {
  DAILY_QUEST_KEYS, EQUIP_SLOTS, questTargetsFor, rarityRank,
  type DailyQuestKey, type EquipSlot, type GameInput, type GameSession, type GameSet, type GearItem, type Rarity, type TrainingPlan,
} from './types'

/** Engine contract:
 *  - PURE and DETERMINISTIC: same input => same snapshot. No Date.now(), no Math.random().
 *  - ORDER-INDEPENDENT: input rows may arrive in any order (events are sorted by time, ties by
 *    stable content ids).
 *  - Rewards depend only on history + the stored game document, never on `now` (which only
 *    selects what is "current": today's quests, this week, equipped gear, energy on hand).
 *  - All tuning comes from the ruleset in force on each event's date (rules.ts). */

export const DAILY_QUEST_LABELS: Record<DailyQuestKey, string> = { pushups: 'Push-ups', pullups: 'Pull-ups', steps10k: 'Step goal' }

/** Self-set goals in force on a date, with ruleset defaults. */
export function goalsFor(log: GameInput['state']['questTargetLog'], date: string) {
  const t = questTargetsFor(log, date)
  const r = rulesFor(date)
  return { ...t, weeklySessions: t.weeklySessions ?? r.weekly.sessionGoal, steps: t.steps ?? r.stepGoal }
}

/** Weighted pull-up tiers on (body weight + added) e1RM / body weight. Approximate, own numbers. */
const WPULLUP_TIERS = [1.0, 1.15, 1.35, 1.6, 1.85]
const TIER_INDEX: Record<string, number> = { Beginner: 1, Novice: 2, Intermediate: 3, Advanced: 4, Elite: 5 }
const LIFT_STANDARD: Record<LiftKey, string> = { squat: 'Squat', bench: 'Bench Press', deadlift: 'Barbell Deadlift', ohp: 'Overhead Press' }

// ------------------------------------------------------------------ output types

export type RewardKind = 'session' | 'pr' | 'quest' | 'daily_clear' | 'weekly' | 'monthly' | 'bonus' | 'wager' | 'achievement' | 'level' | 'chest' | 'sale' | 'arena' | 'spend'
export interface RewardEvent { at: string; label: string; xp: number; gp: number; kind: RewardKind }
export interface ChestGrant { key: string; label: string; earnedAt: string; floor: Rarity | null; ilvl: number }
export interface AchievementStatus { def: AchievementDef; unlockedAt: string | null; value: number }
export interface DailyQuestStatus { key: DailyQuestKey; label: string; done: boolean; source: 'tap' | 'auto' | null; target: string }
export interface WeeklyQuestStatus { key: WeeklyQuestKey; label: string; progress: number; target: number; done: boolean }
export type { WeeklyQuestKey }

export type Currency = 'gp' | 'reroll' | 'scroll' | 'freeze'
export interface LedgerEntry { at: string; currency: Currency; amount: number; source: string }

export interface GameSnapshot {
  rules: Ruleset
  /** Local date the current game started, or null if it counts all history. */
  gameStart: string | null
  totalXp: number
  level: LevelProgress
  xpByCategory: Record<XpCategory | 'achievement', number>
  gp: number
  gpEarned: number
  rerollTokens: number
  enchantScrolls: number
  streakFreezes: number
  ledger: LedgerEntry[]
  chests: ChestGrant[]
  unopenedChests: ChestGrant[]
  achievements: AchievementStatus[]
  /** Every metric over the whole history, including what came before a new game: the all-time bests. */
  lifetime: Readonly<Record<string, number>>
  /** Closest locked achievements (goal-gradient: near goals motivate most). */
  nextGoals: AchievementStatus[]
  unlockedCount: number
  weeklyStreak: {
    current: number; best: number; thisWeekSessions: number; goal: number; alive: boolean
    /** A streak broken by exactly one missed week that can still be restored this week by
     *  logging goal + 1 sessions (null when nothing to repair). */
    repairable: { streak: number; sessionsNeeded: number } | null
  }
  monthly: { month: string; sessions: number; goal: number; done: boolean }
  /** This week's wager, if any. */
  wager: { stake: number; payout: number; status: 'open' | 'won' | 'lost' | 'void' } | null
  goals: { weeklySessions: number; nextWeeklySessions: number; steps: number }
  dailyQuests: DailyQuestStatus[]
  dailyClearStreak: number
  /** Today's extra quest (null before it existed). */
  bonusQuest: { key: string; label: string; hint: string; done: boolean } | null
  weeklyQuests: WeeklyQuestStatus[]
  /** Weekly quests that can stay undone and still earn the weekly chest. */
  weeklySlack: number
  trainingWeek: TrainingWeek
  stats: CharacterStats
  equipped: Partial<Record<EquipSlot, GearItem>>
  bonuses: Bonuses
  inventory: GearItem[]
  pity: PityStatus
  arena: {
    energy: number; energyCap: number; energyEarned: number
    /** Energy that comes back with time: how, when the next one is due, and until when it runs faster. */
    refill: EnergyRefill | null; nextEnergyAt: string | null; fastUntil: string | null
    /** This week's bounty, if there is one. */
    bounty: { wins: number; target: number; gp: number; rerollTokens: number } | null
    gearScore: number; hero: HeroCombat; training: TrainingCounts; energyDebt: number; stage: number; maxStage: number; fights: number; bossesCleared: number[]
  }
  feed: RewardEvent[]
  metrics: Record<string, number>
}

// ------------------------------------------------------------------ engine

type Ev =
  | { type: 'seed'; at: string; order: 0; id: string; pr: GameInput['seededPrs'][number] }
  | { type: 'session'; at: string; order: 1; id: string; s: GameSession }
  | { type: 'quest'; at: string; order: 2; id: string; date: string; key: DailyQuestKey; source: 'tap' | 'auto' }
  | { type: 'bonus'; at: string; order: 2; id: string; date: string; label: string }
  | { type: 'dayEnd'; at: string; order: 3; id: string; date: string }

export function computeGame(raw: GameInput): GameSnapshot {
  const input = sanitizeInput(raw)
  const { userId, state, today, now } = input
  const bonusAt = makeBonusTimeline(state.equipLog, state.items)
  const nowRules = rulesFor(today)
  const weeks = weekCalendar(state.questTargetLog)
  const weekRules = (week: string) => rulesFor(weeks.rulesDate(week))

  // ---- index rows
  const setsBySession = groupBy(input.sets, s => s.sessionId)
  const climbsBySession = groupBy(input.climbs, c => c.sessionId)
  const cardioBySession = groupBy(input.cardio, c => c.sessionId)

  const bwPoints = [
    ...input.sessions.filter(s => s.bodyWeight && s.bodyWeight > 0).map(s => ({ date: s.date, bw: s.bodyWeight as number })),
    ...input.checkins.filter(c => c.bodyWeight && c.bodyWeight > 0).map(c => ({ date: c.date, bw: c.bodyWeight as number })),
  ].sort((a, b) => cmp(a.date, b.date) || a.bw - b.bw)
  /** Latest known body weight on or before a date; the earliest known one before any record. */
  const bwAt = (date: string): number | null => {
    if (bwPoints.length === 0) return null
    let best = bwPoints[0].bw
    for (const p of bwPoints) { if (p.date <= date) best = p.bw; else break }
    return best
  }

  // A session only counts for the game if it has real content: working sets, climbing attempts,
  // or cardio time/distance. Empty or warm-up-only sessions earn and count nothing.
  const isMeaningful = (s: GameSession): boolean => {
    if (s.discipline === 'strength') return (setsBySession.get(s.id) ?? []).some(isWorkingSet)
    if (s.discipline === 'climbing') return (climbsBySession.get(s.id) ?? []).some(c => c.attempts > 0 || c.count > 0)
    if (s.discipline === 'cardio') return (cardioBySession.get(s.id) ?? []).some(c => (c.durationMinutes ?? 0) > 0 || (c.distanceKm ?? 0) > 0) || (s.durationMinutes ?? 0) > 0
    return true
  }
  const sessions = input.sessions.filter(isMeaningful)
  // A few sets added on their own earn XP per set and count for quests, records and volume, but they are
  // not a session: no bonus, energy or place in the weekly goal, and the day still counts as rest.
  const loose = new Set(sessions.filter(s => s.sessionType === QUICK_SETS_SESSION_TYPE && s.discipline === 'strength'
    && (setsBySession.get(s.id) ?? []).filter(isWorkingSet).length < QUICK_SESSION_MIN_SETS).map(s => s.id))

  // ---- daily quest completions: explicit taps + auto-detection, earliest per (date, key)
  const questAt = new Map<string, { at: string; source: 'tap' | 'auto' }>()
  const noteQuest = (date: string, key: DailyQuestKey, at: string, source: 'tap' | 'auto') => {
    const k = `${date}|${key}`
    const prev = questAt.get(k)
    if (!prev || at < prev.at || (at === prev.at && source === 'tap')) questAt.set(k, { at, source })
  }
  for (const q of input.questCompletions) {
    if ((DAILY_QUEST_KEYS as readonly string[]).includes(q.questKey)) noteQuest(q.date, q.questKey as DailyQuestKey, q.at, 'tap')
  }
  // Auto-detect per DATE across all of that day's sessions (sets spread over two home workouts
  // still count), with the targets in force on that date. Completes at the session that crossed it.
  const sessionsByDate = groupBy([...sessions].sort((a, b) => cmp(a.at, b.at) || cmp(a.id, b.id)), s => s.date)
  for (const [date, list] of sessionsByDate) {
    const t = questTargetsFor(state.questTargetLog, date)
    const count = { pushups: 0, pullups: 0 }
    for (const s of list) {
      for (const x of setsBySession.get(s.id) ?? []) {
        if (x.isWarmup) continue
        const b = bodyweightKey(x.exerciseName)
        if (b === 'pushups' && (x.reps ?? 0) >= t.pushups.reps) count.pushups++
        if ((b === 'pullups' || b === 'chinups') && (x.reps ?? 0) >= t.pullups.reps) count.pullups++
      }
      if (count.pushups >= t.pushups.sets) noteQuest(date, 'pushups', s.at, 'auto')
      if (count.pullups >= t.pullups.sets) noteQuest(date, 'pullups', s.at, 'auto')
    }
  }
  for (const c of input.checkins) if ((c.steps ?? 0) >= goalsFor(state.questTargetLog, c.date).steps) noteQuest(c.date, 'steps10k', `${c.date}T23:00:00.000Z`, 'auto')

  // ---- event list (stable content ids so input order never matters)
  const events: Ev[] = []
  for (const pr of input.seededPrs) events.push({ type: 'seed', at: `${pr.date}T12:00:00.000Z`, order: 0, id: `${pr.kind}|${pr.exerciseName}|${pr.value}|${pr.weight}|${pr.reps}`, pr })
  for (const s of sessions) events.push({ type: 'session', at: s.at, order: 1, id: s.id, s })
  for (const [k, v] of questAt) {
    const [date, key] = k.split('|') as [string, DailyQuestKey]
    events.push({ type: 'quest', at: v.at, order: 2, id: k, date, key, source: v.source })
  }
  for (const [date, b] of Object.entries(state.bonus)) {
    const def = b.done && date <= today && rulesFor(date).bonusQuest ? bonusQuestDef(b.key) : null
    if (def) events.push({ type: 'bonus', at: b.at, order: 2, id: `bonus:${date}`, date, label: def.label })
  }
  // Day-end markers (for rest days), only for days before today in weeks that have sessions:
  // an idle week earns nothing, and a typo'd year never makes the replay walk centuries. Whether a
  // day was a rest day is decided from session DATES, never from event order.
  const sessionDates = new Set(sessions.filter(s => !loose.has(s.id)).map(s => s.date))
  const activeWeeks = new Set([...sessionDates].map(weeks.start))
  for (const w of activeWeeks) for (let d = w, last = weeks.end(w); d <= last; d = addDays(d, 1)) {
    if (d < today) events.push({ type: 'dayEnd', at: `${d}T23:59:59.999Z`, order: 3, id: d, date: d })
  }
  events.sort((a, b) => cmp(a.at, b.at) || a.order - b.order || cmp(a.id, b.id))

  // Per-week facts known up front from dates (stable regardless of event order).
  const questsPerWeek = new Map<string, number>()
  const stepDaysPerWeek = new Map<string, number>()
  for (const k of questAt.keys()) {
    const [date, key] = k.split('|')
    const w = weeks.start(date)
    questsPerWeek.set(w, (questsPerWeek.get(w) ?? 0) + 1)
    if (key === 'steps10k') stepDaysPerWeek.set(w, (stepDaysPerWeek.get(w) ?? 0) + 1)
  }
  const sessionsPerWeek = new Map<string, number>()
  const disciplinesPerWeek = new Map<string, Map<string, number>>()
  for (const s of sessions) {
    const w = weeks.start(s.date)
    sessionsPerWeek.set(w, (sessionsPerWeek.get(w) ?? 0) + 1)
    // From v2 on, a session saved after its own week was over does not change which quests later weeks
    // drew (with a day of slack for time zones): logging a forgotten workout must never swap a quest.
    if (rulesFor(s.date).weekly.adaptive && s.savedAt && s.savedAt.slice(0, 10) > weeks.shift(w, 1)) continue
    const m = disciplinesPerWeek.get(w) ?? new Map<string, number>()
    m.set(s.discipline, (m.get(s.discipline) ?? 0) + 1)
    disciplinesPerWeek.set(w, m)
  }

  const planByDate = new Map<string, TrainingPlan | null>()
  const planFor = (date: string): TrainingPlan | null => {
    let p = planByDate.get(date)
    if (p === undefined) { p = questTargetsFor(state.questTargetLog, date).plan ?? null; planByDate.set(date, p) }
    return p
  }

  // ---- running state
  const metrics: Record<string, number> = {}
  const touched = new Set<string>()
  // New game: events before the start date earn nothing and count toward no game metric, but still
  // feed `life` (real lifetime records: ability scores, PR baselines, grade factors).
  const gameStart = state.gameStart ?? '0000-01-01'
  const life: Record<string, number> = {}
  let inGame = true
  const add = (m: string, d: number) => {
    if (!d) return
    life[m] = (life[m] ?? 0) + d
    if (inGame) { metrics[m] = (metrics[m] ?? 0) + d; touched.add(m) }
  }
  const max = (m: string, v: number) => {
    if (v > (life[m] ?? 0)) life[m] = v
    if (inGame && v > (metrics[m] ?? 0)) { metrics[m] = v; touched.add(m) }
  }
  /** Chest keys are namespaced per game so a new game's chests never collide with the old ones. */
  const ck = (k: string) => (state.gameStart ? `${state.gameStart}/${k}` : k)

  let totalXp = 0
  // Level tracked incrementally (levelFromXp walks from level 1, which is O(level) per call).
  let curLevel = 1
  let intoLevel = 0
  const xpByCategory: GameSnapshot['xpByCategory'] = { strength: 0, climbing: 0, cardio: 0, quest: 0, other: 0, achievement: 0 }
  const ledger: LedgerEntry[] = []
  let freezePending: LedgerEntry[] = []
  let freezeHeld = 0
  const credit = (at: string, currency: Currency, amount: number, source: string) => {
    if (!amount) return
    const e = { at, currency, amount, source }
    if (currency === 'freeze') freezePending.push(e)
    else ledger.push(e)
  }
  /** Streak freezes held at a moment. Settles pending grants up to it in time order: one earned at
   *  the cap is not banked (purchases are blocked at the cap instead). The cap has to be judged
   *  against the balance AFTER streak spending, so grants wait here until the streak walk. */
  const freezesAt = (at: string) => {
    const due = freezePending.filter(e => e.at <= at).sort((a, b) => cmp(a.at, b.at) || cmp(a.source, b.source))
    freezePending = freezePending.filter(e => e.at > at)
    for (const e of due) {
      if (e.amount > 0 && !e.source.startsWith('buy:') && freezeHeld >= rulesFor(dateOf(e.at)).freezeCap) continue
      freezeHeld += e.amount
      ledger.push(e)
    }
    return freezeHeld
  }
  const chests: ChestGrant[] = []
  const bossChests: ChestGrant[] = []
  const levelTimes: Record<number, string> = {}
  const feed: RewardEvent[] = []
  const unlocked = new Map<string, string>()
  const energyEarn: EnergyEvent[] = []

  /** XP/GP award. Gear bonuses (equipped at that moment) apply unless withBonus is false. */
  const award = (at: string, xp: number, gpBase: number, cat: XpCategory | 'achievement', label: string, kind: RewardKind, source: string, withBonus = true) => {
    if (!inGame) return
    const b = withBonus ? bonusAt(at) : null
    const xpFinal = Math.round(xp * (b && cat !== 'achievement' ? xpMultiplier(b, cat) : 1))
    const gpFinal = Math.round(gpBase * (b ? gpMultiplier(b) : 1))
    totalXp += xpFinal
    xpByCategory[cat] += xpFinal
    credit(at, 'gp', gpFinal, source)
    feed.push({ at, label, xp: xpFinal, gp: gpFinal, kind })
    const lvBefore = curLevel
    intoLevel += xpFinal
    while (intoLevel >= xpToNext(curLevel)) { intoLevel -= xpToNext(curLevel); curLevel++ }
    const lvAfter = curLevel
    const r = rulesFor(dateOf(at))
    for (let L = lvBefore + 1; L <= lvAfter; L++) {
      levelTimes[L] = at
      if (L % r.levelUp.rerollEvery === 0) credit(at, 'reroll', 1, `level:${L}`)
      if (L % r.levelUp.freezeEvery === 0) credit(at, 'freeze', 1, `level:${L}`)
      const lgp = r.gp.levelUpBase + L * r.gp.levelUpPerLevel
      credit(at, 'gp', lgp, `level:${L}`)
      chests.push({ key: ck(`level:${L}`), label: `Level ${L} chest`, earnedAt: at, floor: L % r.levelUp.rareChestEvery === 0 ? 'rare' : null, ilvl: L })
      feed.push({ at, label: `Reached level ${L}`, xp: 0, gp: lgp, kind: 'level' })
    }
  }

  const unlock = (def: AchievementDef, earliest: string) => {
    const at = def.since && earliest < `${def.since}T00:00:00.000Z` ? `${def.since}T00:00:00.000Z` : earliest
    unlocked.set(def.key, at)
    const r = achievementReward(def, rulesFor(dateOf(at)))
    if (def.meta) {
      credit(at, 'gp', r.gp, `ach:${def.key}`)
      feed.push({ at, label: `Achievement: ${def.name}`, xp: 0, gp: r.gp, kind: 'achievement' })
    } else {
      award(at, r.xp, r.gp, 'achievement', `Achievement: ${def.name}`, 'achievement', `ach:${def.key}`, false)
    }
    credit(at, 'reroll', r.rerollTokens, `ach:${def.key}`)
    credit(at, 'scroll', r.enchantScrolls, `ach:${def.key}`)
    credit(at, 'freeze', r.streakFreezes, `ach:${def.key}`)
    if (r.chestFloor) chests.push({ key: ck(`ach:${def.key}`), label: `Feat: ${def.name}`, earnedAt: at, floor: r.chestFloor, ilvl: curLevel })
  }

  // Easiest first, so the check can stop at the first step still out of reach.
  const defsByMetric = groupBy(ACHIEVEMENTS.filter(d => !d.meta), d => d.metric)
  const stepsDone = new Map<string, number>()
  const checkAchievements = (at: string) => {
    for (const m of [...touched].sort()) {
      const steps = defsByMetric.get(m) ?? []
      let i = stepsDone.get(m) ?? 0
      while (i < steps.length && (metrics[m] ?? 0) >= steps[i].threshold) unlock(steps[i++], at)
      stepsDone.set(m, i)
    }
    touched.clear()
  }

  // Store-side spends are part of the ledger from the start, so time-based balances (e.g. a
  // streak freeze bought before a missed week) are exact.
  state.purchases.forEach((p, i) => {
    credit(p.at, 'gp', -p.cost, `buy:${i}`)
    if (p.kind === 'reroll_token') credit(p.at, 'reroll', 1, `buy:${i}`)
    if (p.kind === 'enchant_scroll') credit(p.at, 'scroll', 1, `buy:${i}`)
    if (p.kind === 'streak_freeze') credit(p.at, 'freeze', 1, `buy:${i}`)
  })
  for (const u of state.tokenUses) credit(u.at, u.kind === 'reroll' ? 'reroll' : 'scroll', -1, `use:${u.ref}`)
  for (const s of state.sales) { credit(s.at, 'gp', s.gp, `sale:${s.itemId}`); feed.push({ at: s.at, label: 'Sold an item', xp: 0, gp: s.gp, kind: 'sale' }) }
  for (const o of Object.values(state.opened)) {
    credit(o.openedAt, 'gp', o.gp, `chest:${o.itemId}`)
    credit(o.openedAt, 'reroll', o.rerollTokens, `chest:${o.itemId}`)
    credit(o.openedAt, 'scroll', o.enchantScrolls, `chest:${o.itemId}`)
    feed.push({ at: o.openedAt, label: `Opened chest: ${o.rarity}${o.pity ? ' (pity)' : ''}`, xp: 0, gp: o.gp, kind: 'chest' })
  }
  for (const c of state.arena.claims) {
    credit(c.at, 'gp', c.gp, `arena:${c.fromFight}`)
    feed.push({ at: c.at, label: `Arena: ${c.wins} won, ${c.losses} lost (stage ${c.stageBefore} to ${c.stageAfter})`, xp: 0, gp: c.gp, kind: 'arena' })
    for (const b of c.bosses) bossChests.push({ key: ck(`arena:boss:${b}`), label: `Arena boss chest (stage ${b})`, earnedAt: c.at, floor: b % 50 === 0 ? 'epic' : 'rare', ilvl: 1 })
  }

  // ---- weekly quests, streak, wagers
  interface WeekState { assigned: AssignedQuest[]; goal: number; counters: Record<WeekCounter, number>; disciplines: Set<string>; done: Set<WeeklyQuestKey> }
  const weekStates = new Map<string, WeekState>()
  const weekOf = (week: string): WeekState => {
    let w = weekStates.get(week)
    if (!w) {
      const goal = goalsFor(state.questTargetLog, week).weeklySessions
      const previousSessions = [4, 3, 2, 1].map(k => [...(disciplinesPerWeek.get(weeks.shift(week, -k))?.values() ?? [])].reduce((a, b) => a + b, 0))
      // A discipline is "yours" with 2+ sessions in the 8 weeks before (one beep test is not a habit).
      const recentCounts = new Map<string, number>()
      for (let k = 1; k <= 8; k++) for (const [d, n] of disciplinesPerWeek.get(weeks.shift(week, -k)) ?? []) recentCounts.set(d, (recentCounts.get(d) ?? 0) + n)
      const recentDisciplines = new Set([...recentCounts].filter(([, n]) => n >= 2).map(([d]) => d))
      const prev4 = [4, 3, 2, 1].map(k => weeks.shift(week, -k))
      const previousDailyQuests = prev4.reduce((n, w) => n + (questsPerWeek.get(w) ?? 0), 0)
      const previousStepDays = prev4.reduce((n, w) => n + (stepDaysPerWeek.get(w) ?? 0), 0)
      const assigned = assignWeeklyQuests(userId, { week, rules: weekRules(week), sessionGoal: goal, previousSessions, recentDisciplines, previousDailyQuests, previousStepDays, plannedDays: planFor(week)?.days.length ?? 0 })
      w = { assigned, goal, counters: { sessions: 0, dailyQuests: 0, disciplines: 0, restDays: 0, clears: 0, stepDays: 0, prs: 0, cardioMinutes: 0, hardClimbAttempts: 0, plannedDays: 0, coreSets: 0, muscleGroups: 0, newSends: 0, climbGrades: 0 }, disciplines: new Set(), done: new Set() }
      weekStates.set(week, w)
    }
    return w
  }
  const bump = (week: string, counter: WeekCounter, amount: number, at: string) => {
    if (!amount || !inGame) return
    const w = weekOf(week)
    w.counters[counter] += amount
    const r = weekRules(week)
    for (const q of w.assigned) {
      if (q.counter !== counter || w.done.has(q.key) || w.counters[counter] < q.target) continue
      w.done.add(q.key)
      add('weekly.questsCompleted', 1)
      award(at, r.xp.weeklyQuest, r.gp.weeklyQuest, 'quest', `Weekly: ${q.label}`, 'weekly', `weekly:${week}:${q.key}`)
      if (w.done.size === w.assigned.length - (r.weekly.clearSlack ?? 0)) {
        add('weekly.clears', 1)
        chests.push({ key: ck(`weekly:${week}`), label: `Weekly clear chest (${week})`, earnedAt: at, floor: r.weekly.clearChestFloor, ilvl: curLevel })
      }
    }
  }
  const weekHitTime = new Map<string, string>()
  const weekPlusOneTime = new Map<string, string>()
  const sessionsPerDayCounted = new Map<string, number>()
  const wagersByWeek = new Map(state.wagers.filter(w => w.stake > 0).map(w => [w.week, { ...w, date: w.date ?? w.at.slice(0, 10) }]))
  for (const w of wagersByWeek.values()) credit(w.at, 'gp', -w.stake, `wager:${w.week}`)
  const wagerOutcome = new Map<string, 'won' | 'void' | 'lost'>()
  const weekHitAt = new Map<string, string>()

  // monthly challenge + comeback / fresh-start bonuses
  const monthSessions = new Map<string, number>()
  const monthsDone = new Set<string>()
  /** Monthly session goal: the weekly goal in force on the 1st, times weeksPerMonth. */
  const monthGoal = (month: string) => {
    const full = goalsFor(state.questTargetLog, `${month}-01`).weeklySessions * rulesFor(`${month}-01`).monthly.weeksPerMonth
    if (state.gameStart?.slice(0, 7) !== month) return full
    // A game started partway through a month gets that month's share of the goal.
    const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
    return Math.max(1, Math.ceil(full * (days - Number(state.gameStart.slice(8, 10)) + 1) / days))
  }
  let lastSessionDate: string | null = null
  /** Rank of each session among its day's sessions of the same discipline, biggest first, so the
   *  same-day factor always falls on the smaller ones: a morning set of push-ups can never halve the
   *  evening gym session, and logging more never earns less. */
  const sameDayRank = new Map<string, number>()
  {
    // Quick sets always give way to a real session.
    const size = (s: GameSession) => s.sessionType === QUICK_SETS_SESSION_TYPE ? -1 : s.discipline === 'strength'
      ? Math.min((setsBySession.get(s.id) ?? []).filter(isWorkingSet).length, s.sessionType === HOME_WORKOUT_SESSION_TYPE ? rulesFor(s.date).xp.homeSetCap : rulesFor(s.date).xp.strengthSetCap)
      : s.discipline === 'climbing' ? (climbsBySession.get(s.id) ?? []).reduce((n, c) => n + Math.max(c.attempts, c.count), 0)
      : (cardioBySession.get(s.id) ?? []).reduce((n, c) => n + (c.durationMinutes ?? (c.distanceKm ?? 0) * rulesFor(s.date).xp.minutesPerKmFallback), 0) || (s.durationMinutes ?? 0)
    for (const list of groupBy(sessions, s => `${s.date}|${s.discipline}`).values()) {
      list.map(s => ({ s, n: size(s) })).sort((a, b) => b.n - a.n || cmp(a.s.at, b.s.at) || cmp(a.s.id, b.s.id)).forEach(({ s }, i) => sameDayRank.set(s.id, i))
    }
  }
  let firstInGameDone = false
  const dayDisc = new Map<string, Set<string>>()

  // PR baselines (history-derived: a PR is a new best after the exercise already has history)
  const bestE1rm = new Map<string, number>()
  const bestReps = new Map<string, number>()
  const bestDur = new Map<string, number>()
  const seenExercise = new Set<string>()
  const displayName = new Map<string, string>()
  /** PR XP is capped per calendar day across all sessions, so splitting a workout cannot farm it. */
  const prsPerDay = new Map<string, number>()
  const awardPr = (week: string, at: string, date: string, r: Ruleset, cat: XpCategory, label: string, source: string) => {
    const n = prsPerDay.get(date) ?? 0
    prsPerDay.set(date, n + 1)
    if (n >= r.xp.prCapPerDay) return
    // Only PRs within the daily cap count anywhere (XP, PR achievements, the weekly PR quest).
    add('pr.count', 1)
    bump(week, 'prs', 1, at)
    award(at, r.xp.pr, r.gp.pr, cat, label, 'pr', source)
  }

  const dayDone = new Map<string, Set<DailyQuestKey>>()
  // Daily streaks are computed from the set of DATES, never from event order (time zones and
  // late check-ins can deliver an earlier day's event after a later one).
  const clearRuns = new Map<string, number>()
  const stepRuns = new Map<string, number>()
  const classesSeen = new Set<string>()

  const exercisesSeen = new Set<string>()
  const weekdaysSeen = new Set<number>()
  /** Days already judged against the plan (by the first session of the day). */
  const planJudged = new Set<string>()
  const keptPerWeek = new Map<string, number>()
  const weekGrades = new Map<string, Set<number>>()
  const GROUPS = ['Chest', 'Back', 'Shoulders', 'Legs', 'Core']

  // Muscle groups trained per week (this game), for the balanced-week achievements.
  const weekGroups = new Map<string, Set<string>>()
  const groupNames = new Map<string, string>()
  const groupOf = (name: string) => {
    let g = groupNames.get(name)
    if (g === undefined) { g = muscleGroupFor(name); groupNames.set(name, g) }
    return g
  }
  const groupsDone = (g: Set<string>) => GROUPS.filter(x => g.has(x)).length
  const fullBody = (g: Set<string>) => groupsDone(g) === GROUPS.length

  const recentFrom = addDays(today, -29)
  let recentCardioMinutes = 0
  let recentStepDays = 0

  const liftTier = (k: LiftKey, e1rm: number, bw: number | null) => {
    if (!bw) return
    const r = strengthLevel(e1rm, bw, LIFT_STANDARD[k])
    if (r && TIER_INDEX[r.level]) max(`tier.${k}`, TIER_INDEX[r.level])
    max(`ratio.${k}`, Math.round((e1rm / bw) * 100))
  }

  for (const ev of events) {
    inGame = (ev.type === 'seed' ? ev.pr.date : ev.type === 'session' ? ev.s.date : ev.date) >= gameStart
    if (ev.type === 'seed') {
      const pr = ev.pr
      const name = pr.exerciseName.toLowerCase()
      if (pr.kind === 'max_v_grade') max('climb.maxGradePlus1', pr.value + 1)
      else if (!pr.weight && (pr.reps ?? 0) > 0) {
        // A bodyweight record imported as e1rm with weight 0 is a rep record, not a load.
        const reps = pr.reps as number
        bestReps.set(name, Math.max(bestReps.get(name) ?? 0, reps))
        seenExercise.add(name)
        const bk = bodyweightKey(pr.exerciseName)
        if (bk) max(`set.maxReps.${bk}`, reps)
      } else {
        const k = liftKey(pr.exerciseName)
        bestE1rm.set(name, Math.max(bestE1rm.get(name) ?? 0, round1(pr.value)))
        seenExercise.add(name)
        if (k) {
          if (pr.weight && (pr.reps ?? 0) >= 1) max(`lift.max.${k}`, pr.weight)
          max(`e1rm.${k}`, pr.value)
          liftTier(k, pr.value, bwAt(pr.date))
        }
      }
      checkAchievements(ev.at)
      continue
    }

    if (ev.type === 'quest' && !inGame) {
      if (ev.key === 'steps10k' && ev.date >= recentFrom) recentStepDays++
      continue
    }
    if (ev.type === 'quest') {
      const r = rulesFor(ev.date)
      const done = dayDone.get(ev.date) ?? new Set<DailyQuestKey>()
      if (done.has(ev.key)) continue
      done.add(ev.key)
      dayDone.set(ev.date, done)
      add('quests.completed', 1)
      award(ev.at, r.xp.quest, r.gp.quest, 'quest', `Daily: ${DAILY_QUEST_LABELS[ev.key]}`, 'quest', `quest:${ev.id}`)
      if (inGame) energyEarn.push({ at: ev.at, amount: r.energy.perQuest, cap: r.energy.cap })
      if (ev.key === 'steps10k') {
        add('steps.days10k', 1)
        if (ev.date >= recentFrom) recentStepDays++
        max('steps.streak10k', addToRun(stepRuns, ev.date))
        bump(weeks.start(ev.date), 'stepDays', 1, ev.at)
      }
      const week = weeks.start(ev.date)
      bump(week, 'dailyQuests', 1, ev.at)
      if (done.size === DAILY_QUEST_KEYS.length) {
        add('quests.dailyClears', 1)
        max('quests.dailyClearStreak', addToRun(clearRuns, ev.date))
        const roll = rollD20(seededRng(`${userId}:daily:${ev.date}`))
        const crit = roll === 20
        if (crit) add('quests.critDays', 1)
        award(ev.at, r.xp.dailyClear + (crit ? r.xp.critDay : 0), r.gp.dailyClear, 'quest',
          crit ? `Daily clear: natural 20! (+${r.xp.critDay} XP)` : `Daily clear (d20: ${roll})`, 'daily_clear', `clear:${ev.date}`)
        bump(week, 'clears', 1, ev.at)
      }
      checkAchievements(ev.at)
      continue
    }

    if (ev.type === 'bonus') {
      if (!inGame) continue
      const r = rulesFor(ev.date)
      add('quests.bonus', 1)
      award(ev.at, r.xp.quest, r.gp.quest, 'quest', `Bonus quest: ${ev.label}`, 'quest', `quest:${ev.id}`)
      energyEarn.push({ at: ev.at, amount: r.energy.perQuest, cap: r.energy.cap })
      bump(weeks.start(ev.date), 'dailyQuests', 1, ev.at)
      checkAchievements(ev.at)
      continue
    }

    if (ev.type === 'dayEnd' && !inGame) continue
    if (ev.type === 'dayEnd') {
      const wk = weeks.start(ev.date)
      if (!sessionDates.has(ev.date) && weekOf(wk).counters.sessions >= 1) bump(wk, 'restDays', 1, ev.at)
      checkAchievements(ev.at)
      continue
    }

    // ---- session
    const s = ev.s
    const at = ev.at
    const r = rulesFor(s.date)
    const disc = s.discipline
    const whole = !loose.has(s.id)
    if (whole) {
      add('sessions.total', 1)
      add(`sessions.${disc}`, 1)
    }
    const isHome = s.sessionType === HOME_WORKOUT_SESSION_TYPE
    if (isHome) add('sessions.home', 1)
    // Same-day repeat sessions of one discipline earn less, energy included.
    {
      const nthE = sameDayRank.get(s.id) ?? 0
      const fE = r.xp.sameDaySessionFactors[Math.min(nthE, r.xp.sameDaySessionFactors.length - 1)]
      // Banked when it was SAVED: a session logged late must not be lost to a bank that was full
      // on the day it happened and has been spent since.
      if (fE > 0 && inGame && whole) energyEarn.push({ at: s.savedAt && s.savedAt > at ? s.savedAt : at, amount: Math.round(r.energy.perSession * fE), cap: r.energy.cap, session: true })
    }
    const md = whole ? s.date.slice(5) : ''
    if (md === '12-25') add('special.christmas', 1)
    if (md === '01-01') add('special.newyear', 1)
    if (md === '02-14') add('special.valentine', 1)
    if (md === '03-14') add('special.piday', 1)
    if (md === '05-04') add('special.maythe4th', 1)
    if (md === '10-31') add('special.halloween', 1)
    if (md === '02-29') add('special.leapday', 1)
    if (whole && isFriday13(s.date)) add('special.friday13', 1)

    const dd = dayDisc.get(s.date) ?? new Set<string>()
    const ddBefore = dd.size
    if (whole) dd.add(disc)
    dayDisc.set(s.date, dd)
    if (ddBefore === 1 && dd.size === 2) add('days.multiDiscipline', 1)

    const week = weeks.start(s.date)
    const wk = weekOf(week)
    const tri = (x: Set<string>) => ['strength', 'climbing', 'cardio'].every(d => x.has(d))
    const triBefore = tri(wk.disciplines)
    const discBefore = wk.disciplines.size
    if (inGame && whole) wk.disciplines.add(disc)
    if (!triBefore && tri(wk.disciplines)) add('weeks.allThree', 1)

    // The plan: training on a day you chose, and coming straight back after missing one.
    if (whole && inGame && r.plan && !planJudged.has(s.date)) {
      planJudged.add(s.date)
      const plan = planFor(s.date)
      const day = weekdayOf(s.date)
      const missed = missedBefore(s.date, r.plan.bounceDays, sessionDates, d => (d >= gameStart ? planFor(d) : null))
      const onPlan = !!plan?.days.includes(day)
      if (plan && (onPlan || (plan.backup === day && missed))) {
        add('plan.daysKept', 1)
        award(at, r.plan.xp, r.plan.gp, 'other', onPlan ? 'Trained on a planned day' : 'Backup day used', 'bonus', `plan:${s.date}`)
        bump(week, 'plannedDays', 1, at)
        if (onPlan) {
          const kept = (keptPerWeek.get(week) ?? 0) + 1
          keptPerWeek.set(week, kept)
          if (kept === plan.days.length) add('plan.fullWeeks', 1)
        }
      }
      if (missed) {
        add('plan.bounceBacks', 1)
        award(at, r.plan.bounceXp, r.plan.bounceGp, 'other', 'Bounced back after a missed day', 'bonus', `bounce:${s.date}`)
      }
    }
    if (whole && inGame) { weekdaysSeen.add(weekdayOf(s.date)); max('days.weekdays', weekdaysSeen.size) }

    // Comeback after a lapse (a welcome, not a punishment) and fresh start on a new month.
    if (whole && lastSessionDate && daysBetween(lastSessionDate, s.date) >= r.xp.comebackGapDays) {
      add('comebacks', 1)
      award(at, r.xp.comeback, 0, 'other', `Welcome back after ${daysBetween(lastSessionDate, s.date)} days`, 'bonus', `comeback:${s.id}`)
    }
    if (whole && inGame && !firstInGameDone) {
      firstInGameDone = true
      if (state.gameStart) award(at, r.xp.freshStart * 2, 0, 'other', 'New game: first session', 'bonus', 'fresh:new-game')
      else award(at, r.xp.freshStart, 0, 'other', `Fresh start: first session of ${s.date.slice(0, 7)}`, 'bonus', `fresh:${s.date.slice(0, 7)}`)
    } else if (whole && (!lastSessionDate || lastSessionDate.slice(0, 7) !== s.date.slice(0, 7))) {
      if (!lastSessionDate || s.date > lastSessionDate) award(at, r.xp.freshStart, 0, 'other', `Fresh start: first session of ${s.date.slice(0, 7)}`, 'bonus', `fresh:${s.date.slice(0, 7)}`)
    }
    if (whole && (!lastSessionDate || s.date > lastSessionDate)) lastSessionDate = s.date

    // Repeat sessions of the same discipline on the same day earn less (no reward for splitting).
    const nth = sameDayRank.get(s.id) ?? 0
    const f = r.xp.sameDaySessionFactors[Math.min(nth, r.xp.sameDaySessionFactors.length - 1)]
    const sessionLabel = (base: string) => (f < 1 ? `${base} (${Math.round(f * 100)}%: same-day repeat)` : base)

    if (disc === 'strength') {
      const sets = (setsBySession.get(s.id) ?? []).filter(isWorkingSet)
      const bw = bwAt(s.date) ?? s.bodyWeight
      add('sets.total', sets.length)
      max('session.maxSets', sets.length)
      let tonnage = 0
      const groups = weekGroups.get(week) ?? new Set<string>()
      weekGroups.set(week, groups)
      const groupsBefore = groupsDone(groups)
      let coreSets = 0
      const sessBest = new Map<string, { e1rm: number; reps: number; dur: number }>()
      for (const x of sets) {
        const reps = x.reps ?? 0
        const w = x.weight ?? 0
        add('reps.total', reps)
        if (w > 0) add('tonnage.total', w * reps)
        const name = x.exerciseName.toLowerCase()
        if (!displayName.has(name)) displayName.set(name, x.exerciseName)
        const best = sessBest.get(name) ?? { e1rm: 0, reps: 0, dur: 0 }
        if (w > 0 && reps >= 1 && reps <= 12) best.e1rm = Math.max(best.e1rm, round1(epley1RM(w, reps)))
        if (w <= 0 && reps > 0) best.reps = Math.max(best.reps, reps)
        if ((x.durationSeconds ?? 0) > 0) best.dur = Math.max(best.dur, x.durationSeconds as number)
        sessBest.set(name, best)

        const lk = liftKey(x.exerciseName)
        if (lk && w > 0 && reps >= 1) {
          max(`lift.max.${lk}`, w)
          if (reps <= 12) { const e = epley1RM(w, reps); max(`e1rm.${lk}`, e); liftTier(lk, e, bw) }
        }
        const bk = bodyweightKey(x.exerciseName)
        if (bk && reps > 0) {
          add(`reps.${bk}`, reps)
          max(`set.maxReps.${bk}`, reps)
          if (bk === 'pullups' || bk === 'chinups') {
            if (bk === 'pullups' && w > 0) max('pullup.addedMax', w)
            // Weighted pull-up tiers need added weight; bodyweight pull-ups and chin-ups feed STR
            // through bodyweight reps instead.
            if (bw && reps <= 10 && bk === 'pullups' && w > 0) {
              const ratio = epley1RM(bw + Math.max(0, w), reps) / bw
              let tier = 0
              WPULLUP_TIERS.forEach((t, i) => { if (ratio >= t) tier = i + 1 })
              if (tier) max('tier.wpullup', tier)
            }
          }
        }
        if (bk === 'dips' && reps > 0) max('dips.addedMax', w)
        const ck = hangingCoreKey(x.exerciseName)
        if (ck && reps > 0) max(`set.maxReps.${ck}`, reps)
        if ((x.durationSeconds ?? 0) >= 5 && isLoadedHang(x.exerciseName)) max('hang.addedMax', w)
        const group = groupOf(x.exerciseName)
        add(`sets.group.${group}`, 1)
        if (group === 'Core') coreSets++
        if (inGame) exercisesSeen.add(name)
        if (inGame) groups.add(group)
        tonnage += w * reps
        const hk = holdKey(x.exerciseName)
        if (hk && (x.durationSeconds ?? 0) > 0) max(`hold.max.${hk}`, x.durationSeconds as number)
      }
      max('session.tonnage', Math.round(tonnage))
      max('exercises.distinct', exercisesSeen.size)
      if (groupsBefore < GROUPS.length && fullBody(groups)) add('weeks.fullBody', 1)
      bump(week, 'muscleGroups', groupsDone(groups) - groupsBefore, at)
      bump(week, 'coreSets', coreSets, at)
      for (const m of inGame ? [metrics, life] : [life]) {
        // Only a total of all three lifts counts.
        if (m['e1rm.squat'] && m['e1rm.bench'] && m['e1rm.deadlift']) {
          m['total.big3'] = Math.round(m['e1rm.squat'] + m['e1rm.bench'] + m['e1rm.deadlift'])
          if (m === metrics) touched.add('total.big3')
        }
      }
      const cap = isHome ? r.xp.homeSetCap : r.xp.strengthSetCap
      award(at, Math.round((Math.min(sets.length, cap) * r.xp.strengthPerSet + (whole ? r.xp.sessionBonus : 0)) * f), whole ? Math.round(r.gp.session * f) : 0, 'strength', sessionLabel(whole ? `${s.sessionType || 'Strength'} session` : 'Quick sets'), 'session', `session:${s.id}`)

      for (const name of [...sessBest.keys()].sort()) {
        const b = sessBest.get(name) as { e1rm: number; reps: number; dur: number }
        const had = seenExercise.has(name)
        let isPr = false
        if (b.e1rm > 0) { if (had && b.e1rm > (bestE1rm.get(name) ?? Infinity)) isPr = true; bestE1rm.set(name, Math.max(bestE1rm.get(name) ?? 0, b.e1rm)) }
        if (b.reps > 0) { if (had && b.reps > (bestReps.get(name) ?? Infinity)) isPr = true; bestReps.set(name, Math.max(bestReps.get(name) ?? 0, b.reps)) }
        if (b.dur > 0) { if (had && b.dur > (bestDur.get(name) ?? Infinity)) isPr = true; bestDur.set(name, Math.max(bestDur.get(name) ?? 0, b.dur)) }
        seenExercise.add(name)
        if (isPr) {
          awardPr(week, at, s.date, r, 'strength', `PR: ${displayName.get(name) ?? name}`, `pr:${s.id}:${name}`)
        }
      }
    } else if (disc === 'climbing') {
      // Hardest first: a session's new best is one PR, whatever order its rows were stored in.
      const rows = [...(climbsBySession.get(s.id) ?? [])].sort((a, b) => (parseVGrade(b.grade) ?? -1) - (parseVGrade(a.grade) ?? -1))
      // Grade factor and grade PRs use the real lifetime max, not the new game's.
      const maxBefore = (life['climb.maxGradePlus1'] ?? 0) - 1
      const [fAt, f1, f2, fLow] = r.xp.gradeFactors
      let raw = 0
      let sessionSends = 0
      let sessionNew = 0
      const grades = new Set<number>()
      for (const c of rows) {
        const n = parseVGrade(c.grade)
        if (n == null) continue
        const att = Math.max(c.attempts, c.count)
        // Rows from before the new/repeat split (NULL repeat fields) are unknown, not new:
        // they earn full XP (the reward is not a progress measure) but never count toward
        // climb.newSends.
        const share = newProblemShare(c)
        const newAtt = share ? Math.max(0, share.attempts) : att
        const repAtt = Math.max(0, att - newAtt)
        const newSends = share ? Math.max(0, share.sends) : c.count
        const repSends = Math.max(0, c.count - newSends)
        const f = maxBefore < 0 ? 1 : n >= maxBefore ? fAt : n === maxBefore - 1 ? f1 : n === maxBefore - 2 ? f2 : fLow
        raw += f * (r.xp.climbAttempt * (newAtt + r.xp.repeatFactor * repAtt) + r.xp.climbSend * (newSends + r.xp.repeatFactor * repSends))
        add('climb.sends', c.count)
        add('climb.attempts', att)
        if (share) {
          add('climb.newSends', newSends)
          sessionNew += newSends
          // Tries are logged per grade, not per problem. A send that was not a flash took at least two
          // tries, so at least this many of the sends were flashes.
          const flashes = Math.max(0, 2 * newSends - newAtt)
          add('climb.flashes', flashes)
          if (flashes > 0) max('climb.maxFlashPlus1', n + 1)
          for (let g = 4; g <= n; g++) add(`climb.sendsFrom.${g}`, newSends)
        }
        if (maxBefore >= 0 && n >= maxBefore) add('climb.hardAttempts', att)
        if (maxBefore >= 0 && n >= maxBefore - 1) bump(week, 'hardClimbAttempts', att, at)
        sessionSends += c.count
        if (c.count > 0) {
          grades.add(n)
          if (maxBefore >= 0 && n > maxBefore && n + 1 > (life['climb.maxGradePlus1'] ?? 0)) {
            awardPr(week, at, s.date, r, 'climbing', `PR: first V${n} send`, `pr:${s.id}:grade`)
          }
          max('climb.maxGradePlus1', n + 1)
        }
      }
      max('climb.sessionSends', sessionSends)
      max('climb.sessionNew', sessionNew)
      max('climb.sessionGrades', grades.size)
      bump(week, 'newSends', sessionNew, at)
      if (inGame) {
        const seen = weekGrades.get(week) ?? new Set<number>()
        weekGrades.set(week, seen)
        const had = seen.size
        for (const g of grades) seen.add(g)
        bump(week, 'climbGrades', seen.size - had, at)
      }
      award(at, Math.round((Math.min(r.xp.climbingCap, Math.round(raw)) + r.xp.sessionBonus) * f), Math.round(r.gp.session * f), 'climbing', sessionLabel(`${s.sessionType || 'Climbing'} session`), 'session', `session:${s.id}`)
    } else if (disc === 'cardio') {
      const rows = cardioBySession.get(s.id) ?? []
      let minutes = 0
      const classesThisSession = new Set<string>()
      for (const c of rows) {
        const km = c.distanceKm ?? 0
        minutes += c.durationMinutes ?? (km > 0 ? km * r.xp.minutesPerKmFallback : 0)
        const k = cardioClass(c.activity)
        if (inGame) classesSeen.add(k)
        if (km > 0) {
          const prev = life[`${k}.longestKm`] ?? 0
          if (prev > 0 && km > prev && k !== 'other') {
            awardPr(week, at, s.date, r, 'cardio', `PR: longest ${k} (${formatDistance(c.activity, km)})`, `pr:${s.id}:${k}`)
          }
          add(`${k}.km`, km)
          max(`${k}.longestKm`, km)
        }
        if (!classesThisSession.has(k)) { add(`${k}.sessions`, 1); classesThisSession.add(k) }
      }
      if (rows.length === 0 && s.durationMinutes) minutes = s.durationMinutes
      add('cardio.minutes', minutes)
      max('cardio.classes', classesSeen.size)
      if (s.date >= recentFrom) recentCardioMinutes += minutes
      bump(week, 'cardioMinutes', Math.round(minutes), at)
      award(at, Math.round((Math.min(minutes, r.xp.cardioMinuteCap) * r.xp.cardioPerMinute + r.xp.sessionBonus) * f), Math.round(r.gp.session * f), 'cardio',
        sessionLabel(`${rows[0]?.activity ?? s.sessionType ?? 'Cardio'} session`), 'session', `session:${s.id}`)
    } else {
      award(at, Math.round(r.xp.sessionBonus * f), Math.round(r.gp.session * f), 'other', sessionLabel(`${s.sessionType || 'Session'}`), 'session', `session:${s.id}`)
    }

    if (!whole) { checkAchievements(at); continue }

    // monthly challenge
    const month = s.date.slice(0, 7)
    const countsForGoals = inGame && (sessionsPerDayCounted.get(s.date) ?? 0) < 2
    const ms = (monthSessions.get(month) ?? 0) + (countsForGoals ? 1 : 0)
    monthSessions.set(month, ms)
    if (countsForGoals && !monthsDone.has(month) && ms >= monthGoal(month)) {
      monthsDone.add(month)
      add('monthly.completed', 1)
      const mr = rulesFor(`${month}-01`)
      award(at, mr.monthly.xp, mr.monthly.gp, 'quest', `Monthly challenge ${month}: ${monthGoal(month)} sessions`, 'monthly', `monthly:${month}`)
      chests.push({ key: ck(`monthly:${month}`), label: `Monthly challenge chest (${month})`, earnedAt: at, floor: mr.monthly.chestFloor, ilvl: curLevel })
    }

    // weekly goal (at most 2 sessions a day count toward goals), wager; the streak itself is
    // computed after the replay, in calendar-week order.
    const nthToday = sessionsPerDayCounted.get(s.date) ?? 0
    sessionsPerDayCounted.set(s.date, nthToday + 1)
    if (nthToday < 2) {
      bump(week, 'sessions', 1, at)
      const ws = wk.counters.sessions
      if (ws === wk.goal) {
        weekHitAt.set(week, s.date)
        weekHitTime.set(week, at)
        add('weeks.goalMet', 1)
        const wager = wagersByWeek.get(week)
        // Judged by local DATE: a wager counts if placed on or before the day the goal was hit
        // (session timestamps can be coarse or in another time zone).
        if (wager && wager.date <= s.date) {
          const payout = wager.stake * weekRules(week).wager.payoutMultiplier
          credit(at, 'gp', payout, `wager:${week}`)
          wagerOutcome.set(week, 'won')
          add('wagers.won', 1)
          feed.push({ at, label: `Wager won: ${wager.stake} GP staked, ${payout} GP back`, xp: 0, gp: payout, kind: 'wager' })
        }
      }
      if (ws === wk.goal + 1) weekPlusOneTime.set(week, at)
    }
    if (wk.disciplines.size > discBefore) bump(week, 'disciplines', 1, at)
    checkAchievements(at)
  }

  // ---- weekly streak, walked in calendar-week order (order-independent: a backfilled or late-saved
  // week can neither break nor inflate it). A freeze covers a miss if it is held when the
  // next weekly goal is hit (what the streak card promises), so one bought after the miss counts; a single missed week is repaired by goal + 1 sessions the next week.
  let lastHitWeek: string | null = null
  let weekStreak = 0
  /** The streak lost by the latest single missed week (what goal + 1 sessions would restore). */
  let brokenStreak = 0
  for (const w of [...weekHitTime.keys()].sort()) {
    const at = weekHitTime.get(w) as string
    let when = at
    if (lastHitWeek == null) weekStreak = 1
    else {
      const missed = weeks.between(lastHitWeek, w) - 1
      if (missed <= 0) weekStreak += 1
      else if (freezesAt(at) >= missed) { credit(at, 'freeze', -missed, `streak:${w}`); weekStreak += 1 }
      else if (missed === 1 && weekStreak > 0 && weekPlusOneTime.has(w)) {
        weekStreak += 1
        when = weekPlusOneTime.get(w) as string
        add('streak.repairs', 1)
        feed.push({ at: when, label: `Streak repaired: ${weekStreak} weeks`, xp: 0, gp: 0, kind: 'bonus' })
      } else { brokenStreak = missed === 1 ? weekStreak : 0; weekStreak = 1 }
    }
    lastHitWeek = w
    max('weekly.streak', weekStreak)
    checkAchievements(when)
  }

  // ---- weekly arena bounty (game currency only)
  const bounties = arenaBounties(state.arena.claims, weeks)
  for (const b of bounties.met) {
    const x = weekRules(b.week).arenaBounty
    if (!x) continue
    credit(b.at, 'gp', x.gp, `bounty:${b.week}`)
    credit(b.at, 'reroll', x.rerollTokens, `bounty:${b.week}`)
    feed.push({ at: b.at, label: `Arena bounty: ${x.wins} fights won this week`, xp: 0, gp: x.gp, kind: 'arena' })
  }

  // ---- meta achievements (from game actions); GP/tokens/chests only, never XP
  const timelines = metaTimelines(input, levelTimes, ledger)
  const metaUnlocks = ACHIEVEMENTS.filter(d => d.meta)
    .map(def => ({ def, at: timelines[def.metric]?.[metaThresholdIndex(def) - 1] ?? null }))
    .filter((x): x is { def: AchievementDef; at: string } => !!x.at)
    .sort((a, b) => cmp(a.at, b.at) || cmp(a.def.key, b.def.key))
  for (const { def, at } of metaUnlocks) unlock(def, at)
  freezesAt('9999') // settle what is left

  // ---- arena boss chests carry the hero's level at the time of the fight
  const levelAt = (at: string) => { let L = 1; for (const [lv, t] of Object.entries(levelTimes)) if (t <= at && Number(lv) > L) L = Number(lv); return L }
  for (const c of bossChests) chests.push({ ...c, ilvl: levelAt(c.earnedAt) })

  // ---- shop chests
  state.purchases.forEach((p, i) => {
    if (p.kind === 'chest') chests.push({ key: ck(p.ref ?? `shop:chest:${i}`), label: 'Shop chest', earnedAt: p.at, floor: null, ilvl: curLevel })
  })

  // ---- wagers placed after the goal was already hit are void (refunded); the action blocks
  // this, the engine enforces it anyway.
  for (const w of wagersByWeek.values()) {
    const hitDate = weekHitAt.get(w.week)
    if (hitDate && w.date > hitDate && !wagerOutcome.has(w.week)) { credit(w.at, 'gp', w.stake, `wager:${w.week}:void`); wagerOutcome.set(w.week, 'void') }
    else if (!wagerOutcome.has(w.week) && w.week < weeks.start(today)) {
      wagerOutcome.set(w.week, 'lost')
      feed.push({ at: `${weeks.end(w.week)}T23:59:59.999Z`, label: `Wager lost: ${w.stake} GP (goal not met)`, xp: 0, gp: -w.stake, kind: 'wager' })
    }
  }

  // ---- current week / streak
  const curWeek = weeks.start(today)
  const total = (c: Currency) => ledger.reduce((s, e) => (e.currency === c ? s + e.amount : s), 0)
  const curGoals = goalsFor(state.questTargetLog, today)
  const curWeekState = weekOf(curWeek)
  let alive = false
  let current = 0
  let repairable: GameSnapshot['weeklyStreak']['repairable'] = null
  if (lastHitWeek) {
    const missed = weeks.between(lastHitWeek, curWeek) - 1
    if (missed <= 0) { alive = true; current = weekStreak }
    else if (total('freeze') >= missed) { alive = true; current = weekStreak }
    else if (missed === 1 && weekStreak > 0) repairable = { streak: weekStreak + 1, sessionsNeeded: curWeekState.goal + 1 }
    // This week was hit after a single missed week, but the repair (goal + 1) is still open.
    if (lastHitWeek === curWeek && weekStreak === 1 && !weekPlusOneTime.has(curWeek)) {
      if (brokenStreak > 0) repairable = { streak: brokenStreak + 1, sessionsNeeded: curWeekState.goal + 1 }
    }
  }

  const tToday = questTargetsFor(state.questTargetLog, today)
  const todayDone = dayDone.get(today) ?? new Set<DailyQuestKey>()
  const dailyQuests: DailyQuestStatus[] = DAILY_QUEST_KEYS.map(key => ({
    key,
    label: key === 'steps10k' ? `${curGoals.steps.toLocaleString('en-US')} steps` : DAILY_QUEST_LABELS[key],
    done: todayDone.has(key),
    source: questAt.get(`${today}|${key}`)?.source ?? null,
    target: key === 'steps10k' ? `${curGoals.steps.toLocaleString('en-US')} steps` : `${tToday[key].sets} x ${tToday[key].reps}`,
  }))
  const bonusState = state.bonus[today]
  // One already done keeps showing, even if an update changed what would be offered today.
  const bonusDef = nowRules.bonusQuest ? (bonusState?.done ? bonusQuestDef(bonusState.key) : null) ?? bonusQuestFor(userId, today) : null
  const bonusQuest = bonusDef ? { key: bonusDef.key, label: bonusDef.label, hint: bonusDef.hint, done: bonusState?.done === true } : null
  const dailyClearAlive = Math.max(clearRuns.get(today) ?? 0, clearRuns.get(addDays(today, -1)) ?? 0)

  const weeklyQuests: WeeklyQuestStatus[] = curWeekState.assigned.map(q => ({
    key: q.key, label: q.label, target: q.target,
    progress: Math.min(curWeekState.counters[q.counter], q.target),
    done: curWeekState.done.has(q.key),
  }))
  const curMonth = today.slice(0, 7)
  const curWager = wagersByWeek.get(curWeek)
  const wagerStatus: GameSnapshot['wager'] = curWager
    ? { stake: curWager.stake, payout: curWager.stake * weekRules(curWeek).wager.payoutMultiplier, status: wagerOutcome.get(curWeek) ?? 'open' }
    : null

  const level = levelFromXp(totalXp)
  const gpEarned = ledger.reduce((s, e) => (e.currency === 'gp' && e.amount > 0 ? s + e.amount : s), 0)
  const gpEarnedOutsideAchievements = ledger.reduce((s, e) => (e.currency === 'gp' && e.amount > 0 && !e.source.startsWith('ach:') && !e.source.endsWith(':void') ? s + e.amount : s), 0)
  const hiddenSteps = new Set<string>()
  const every: AchievementStatus[] = ACHIEVEMENTS.map(def => ({
    def,
    unlockedAt: unlocked.get(def.key) ?? null,
    value: def.meta ? metaValue(def, timelines, gpEarnedOutsideAchievements) : metrics[def.metric] ?? 0,
  }))
  // Generated steps appear one at a time: the next one after everything before it is done, or the first
  // of a ladder that has been started (a grade sent for the first time).
  const before = new Map<string, AchievementStatus>()
  for (const a of [...every].sort((x, y) => x.def.threshold - y.def.threshold)) {
    const prev = before.get(a.def.metric)
    if (a.def.grown && !a.unlockedAt && !(prev ? prev.unlockedAt : a.value > 0)) hiddenSteps.add(a.def.key)
    before.set(a.def.metric, a)
  }
  const achievements = every.filter(a => !hiddenSteps.has(a.def.key))

  const equipped = currentEquipped(state.equipLog, state.items, now)
  const equippedItems = Object.values(equipped).filter((x): x is GearItem => !!x)
  const bonuses = sumBonuses(equippedItems)
  const openedKeys = new Set(Object.keys(state.opened))
  // Ability scores come from REAL lifetime records, including before a new game started.
  const lifeStreak = (() => {
    let n = 0
    let w = (sessionsPerWeek.get(curWeek) ?? 0) >= curWeekState.goal ? curWeek : weeks.shift(curWeek, -1)
    while ((sessionsPerWeek.get(w) ?? 0) >= goalsFor(state.questTargetLog, w).weeklySessions) { n++; w = weeks.shift(w, -1) }
    return n
  })()
  const stats = computeStats({ metrics: life, recentCardioMinutes, recentStepDays, weeklyStreak: lifeStreak })
  const gs = gearScore(equippedItems)
  const training: TrainingCounts = { strength: metrics['sessions.strength'] ?? 0, climbing: metrics['sessions.climbing'] ?? 0, sessions: metrics['sessions.total'] ?? 0, quests: metrics['quests.completed'] ?? 0 }
  const startOf = (d: string) => `${d > gameStart ? d : gameStart}T00:00:00.000Z`
  const energy = energyBalance(energyEarn, state.arena.claims, RULESETS.flatMap(r => (r.energy.refill ? [{ from: startOf(r.effectiveFrom), refill: r.energy.refill }] : [])), now)
  const bounty = weekRules(curWeek).arenaBounty
  const goalSessions = new Map<string, number>()
  for (const [date, list] of sessionsByDate) {
    const w = weeks.start(date)
    goalSessions.set(w, (goalSessions.get(w) ?? 0) + Math.min(2, list.filter(s => !loose.has(s.id)).length))
  }
  const trainingWeek = buildTrainingWeek({ today, weeks, startDay: chosenWeekStart(state.questTargetLog), sessionDates, planFor, sessionsIn: w => goalSessions.get(w) ?? 0, goalFor: w => goalsFor(state.questTargetLog, w).weeklySessions })

  return {
    rules: nowRules,
    gameStart: state.gameStart,
    pity: pityStatus(Object.values(state.opened).sort((a, b) => cmp(a.openedAt, b.openedAt)).map(o => o.rarity)),
    totalXp,
    level,
    xpByCategory,
    gp: total('gp'),
    gpEarned,
    rerollTokens: total('reroll'),
    enchantScrolls: total('scroll'),
    streakFreezes: Math.max(0, total('freeze')),
    ledger,
    chests: [...chests].sort((a, b) => cmp(a.earnedAt, b.earnedAt) || cmp(a.key, b.key)),
    unopenedChests: chests.filter(c => !openedKeys.has(c.key)).sort((a, b) => cmp(a.earnedAt, b.earnedAt) || cmp(a.key, b.key)),
    achievements,
    lifetime: life,
    nextGoals: achievements
      .filter(a => !a.unlockedAt && !a.def.hidden && !a.def.meta && a.value > 0 && a.value < a.def.threshold)
      .sort((a, b) => b.value / b.def.threshold - a.value / a.def.threshold || cmp(a.def.key, b.def.key))
      .slice(0, 3),
    unlockedCount: unlocked.size,
    weeklyStreak: { current, best: metrics['weekly.streak'] ?? 0, thisWeekSessions: curWeekState.counters.sessions, goal: curWeekState.goal, alive, repairable },
    monthly: { month: curMonth, sessions: monthSessions.get(curMonth) ?? 0, goal: monthGoal(curMonth), done: monthsDone.has(curMonth) },
    wager: wagerStatus,
    goals: { weeklySessions: curWeekState.goal, nextWeeklySessions: goalsFor(state.questTargetLog, weeks.shift(curWeek, 1)).weeklySessions, steps: curGoals.steps },
    dailyQuests,
    dailyClearStreak: dailyClearAlive,
    bonusQuest,
    weeklyQuests,
    weeklySlack: weekRules(curWeek).weekly.clearSlack ?? 0,
    trainingWeek,
    stats,
    equipped,
    bonuses,
    inventory: state.items.filter(i => !i.soldAt),
    arena: {
      energy: energy.available,
      energyCap: nowRules.energy.cap,
      energyEarned: energy.earnedTotal,
      refill: nowRules.energy.refill ?? null,
      nextEnergyAt: energy.nextAt,
      fastUntil: energy.fastUntil,
      bounty: bounty ? { wins: bounties.wins.get(curWeek) ?? 0, target: bounty.wins, gp: bounty.gp, rerollTokens: bounty.rerollTokens } : null,
      gearScore: gs,
      hero: heroCombat({ str: stats.str.exact, dex: stats.dex.exact, con: stats.con.exact, level: level.level, gear: gs, training }),
      training,
      energyDebt: energy.debt,
      stage: state.arena.stage,
      maxStage: state.arena.maxStage,
      fights: state.arena.fights,
      bossesCleared: state.arena.claims.flatMap(c => c.bosses),
    },
    feed: [...feed].sort((a, b) => cmp(b.at, a.at) || cmp(a.label, b.label)).slice(0, 60),
    metrics,
  }
}

// ------------------------------------------------------------------ helpers

function isWorkingSet(x: GameSet): boolean {
  return !x.isWarmup && ((x.reps ?? 0) > 0 || (x.durationSeconds ?? 0) > 0)
}

/** For each meta metric, the sorted times at which its count went up by one (so the n-th
 *  achievement threshold unlocks at times[n-1]). */
export function metaTimelines(input: GameInput, levelTimes: Record<number, string>, ledger: LedgerEntry[]): Record<string, string[]> {
  const s = input.state
  const sortT = (xs: string[]) => [...xs].sort(cmp)
  const opened = Object.values(s.opened)
  const tl: Record<string, string[]> = {
    'chests.opened': sortT(opened.map(o => o.openedAt)),
    'loot.epic': sortT(s.items.filter(i => rarityRank(i.rarity) >= rarityRank('epic')).map(i => i.acquiredAt)),
    'loot.legendary': sortT(s.items.filter(i => i.rarity === 'legendary').map(i => i.acquiredAt)),
    enchants: sortT(s.tokenUses.filter(u => u.kind === 'enchant').map(u => u.at)),
    'shop.purchases': sortT(s.purchases.filter(p => p.kind !== 'shop_reroll').map(p => p.at)),
    'items.sold': sortT(s.sales.map(x => x.at)),
    'loot.critFail': sortT(opened.filter(o => o.natural === 1).map(o => o.openedAt)),
    'items.fullSet': [],
    level: [],
    'gp.earned': [],
    'arena.maxStage': [],
    'arena.bosses': sortT(s.arena.claims.flatMap(c => c.bosses.map(() => c.at))),
    'arena.wins': [],
    'arena.bounties': arenaBounties(s.arena.claims, weekCalendar(s.questTargetLog)).met.map(b => b.at),
  }
  // level: index n-1 holds the time level n was reached (level 1 = start).
  const maxLevel = Math.max(1, ...Object.keys(levelTimes).map(Number))
  for (let L = 1; L <= maxLevel; L++) tl.level.push(L === 1 ? '0000-01-01T00:00:00.000Z' : levelTimes[L])
  // gp.earned: GP earned outside achievements; one timeline slot per catalog threshold.
  const earned = ledger.filter(e => e.currency === 'gp' && e.amount > 0 && !e.source.startsWith('ach:') && !e.source.endsWith(':void')).sort((a, b) => cmp(a.at, b.at))
  const gpThresholds = ACHIEVEMENTS.filter(d => d.metric === 'gp.earned').map(d => d.threshold).sort((a, b) => a - b)
  let sum = 0, ti = 0
  for (const e of earned) { sum += e.amount; while (ti < gpThresholds.length && sum >= gpThresholds[ti]) { tl['gp.earned'][ti] = e.at; ti++ } }
  // arena.maxStage: index n-1 = time stage n was first reached; arena.wins: per 10 wins.
  tl['arena.maxStage'].push('0000-01-01T00:00:00.000Z')
  let best = 1, wins = 0
  for (const c of [...s.arena.claims].sort((a, b) => cmp(a.at, b.at))) {
    for (let st = best + 1; st <= c.stageAfter; st++) tl['arena.maxStage'].push(c.at)
    best = Math.max(best, c.stageAfter)
    for (let w = wins + 1; w <= wins + c.wins; w++) tl['arena.wins'].push(c.at)
    wins += c.wins
  }
  const cur = new Map<EquipSlot, string>()
  for (const e of [...s.equipLog].sort((a, b) => cmp(a.at, b.at))) {
    if (e.itemId) cur.set(e.slot, e.itemId); else cur.delete(e.slot)
    if (EQUIP_SLOTS.every(x => cur.has(x))) { tl['items.fullSet'].push(e.at); break }
  }
  return tl
}

/** Index into a meta timeline for an achievement: gp.earned has one slot per catalog threshold;
 *  every other timeline has one slot per unit. */
export function metaThresholdIndex(def: AchievementDef): number {
  if (def.metric !== 'gp.earned') return def.threshold
  return ACHIEVEMENTS.filter(d => d.metric === 'gp.earned').map(d => d.threshold).sort((a, b) => a - b).indexOf(def.threshold) + 1
}

function metaValue(def: AchievementDef, tl: Record<string, string[]>, gpEarned: number): number {
  return def.metric === 'gp.earned' ? gpEarned : tl[def.metric]?.length ?? 0
}

/** Adds a date to a map of date -> length of the consecutive-day run ending there, and returns the
 *  longest run touched. In-order dates are O(1); a date filling a gap re-numbers only the run after
 *  it. Order-independent: the final map is the same whatever order dates arrive in. */
function addToRun(runs: Map<string, number>, date: string): number {
  if (runs.has(date)) return runs.get(date) as number
  let len = (runs.get(addDays(date, -1)) ?? 0) + 1
  runs.set(date, len)
  let best = len
  for (let d = addDays(date, 1); runs.has(d); d = addDays(d, 1)) { len++; runs.set(d, len); best = len }
  return best
}

function groupBy<T>(xs: readonly T[], k: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const x of xs) { const key = k(x); const arr = m.get(key); if (arr) arr.push(x); else m.set(key, [x]) }
  return m
}

function cmp(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0 }
