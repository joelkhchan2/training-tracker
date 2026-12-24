import { epley1RM, round1 } from '../oneRepMax'
import { newProblemShare, parseVGrade } from '../climbing'
import { strengthLevel } from '../strengthStandards'
import { HOME_WORKOUT_SESSION_TYPE } from '../presets/homeWorkout'
import { ACHIEVEMENTS, achievementReward, type AchievementDef } from './achievements'
import { energyBalance, gearScore, heroCombat, type EnergyEvent, type HeroCombat } from './arena'
import { bodyweightKey, cardioClass, holdKey, liftKey, type LiftKey } from './classify'
import { addDays, dateOf, daysBetween, isFriday13, weekStart, weeksBetween } from './dates'
import { levelFromXp, xpToNext, type LevelProgress } from './levels'
import { currentEquipped, gpMultiplier, makeBonusTimeline, sumBonuses, xpMultiplier, type Bonuses, type XpCategory } from './loot'
import { rollD20, seededRng } from './rng'
import { rulesFor, type Ruleset } from './rules'
import { computeStats, type CharacterStats } from './stats'
import {
  DAILY_QUEST_KEYS, EQUIP_SLOTS, questTargetsFor, rarityRank,
  type DailyQuestKey, type EquipSlot, type GameInput, type GameSession, type GameSet, type GearItem, type Rarity,
} from './types'

/** Engine contract:
 *  - PURE and DETERMINISTIC: same input => same snapshot. No Date.now(), no Math.random().
 *  - ORDER-INDEPENDENT: input rows may arrive in any order (events are sorted by time, ties by
 *    stable content ids).
 *  - Rewards depend only on history + the stored game document, never on `now` (which only
 *    selects what is "current": today's quests, this week, equipped gear, energy on hand).
 *  - All tuning comes from the ruleset in force on each event's date (rules.ts). */

export const WEEKLY_QUEST_KEYS = ['w_sessions', 'w_daily', 'w_variety'] as const
export type WeeklyQuestKey = (typeof WEEKLY_QUEST_KEYS)[number]
export function weeklyQuestLabel(key: WeeklyQuestKey, r: Ruleset): string {
  return key === 'w_sessions' ? `Complete ${r.weekly.sessionGoal} sessions`
    : key === 'w_daily' ? `Complete ${r.weekly.dailyQuestGoal} daily quests`
      : `Train ${r.weekly.varietyGoal} different disciplines`
}
function weeklyTarget(key: WeeklyQuestKey, r: Ruleset): number {
  return key === 'w_sessions' ? r.weekly.sessionGoal : key === 'w_daily' ? r.weekly.dailyQuestGoal : r.weekly.varietyGoal
}

export const DAILY_QUEST_LABELS: Record<DailyQuestKey, string> = { pushups: 'Push-ups', pullups: 'Pull-ups', steps10k: '10,000 steps' }

/** Weighted pull-up tiers on (body weight + added) e1RM / body weight. Approximate, own numbers. */
const WPULLUP_TIERS = [1.0, 1.15, 1.35, 1.6, 1.85]
const TIER_INDEX: Record<string, number> = { Beginner: 1, Novice: 2, Intermediate: 3, Advanced: 4, Elite: 5 }
const LIFT_STANDARD: Record<LiftKey, string> = { squat: 'Squat', bench: 'Bench Press', deadlift: 'Barbell Deadlift', ohp: 'Overhead Press' }

// ------------------------------------------------------------------ output types

export type RewardKind = 'session' | 'pr' | 'quest' | 'daily_clear' | 'weekly' | 'achievement' | 'level' | 'chest' | 'sale' | 'arena' | 'spend'
export interface RewardEvent { at: string; label: string; xp: number; gp: number; kind: RewardKind }
export interface ChestGrant { key: string; label: string; earnedAt: string; floor: Rarity | null; ilvl: number }
export interface AchievementStatus { def: AchievementDef; unlockedAt: string | null; value: number }
export interface DailyQuestStatus { key: DailyQuestKey; label: string; done: boolean; source: 'tap' | 'auto' | null; target: string }
export interface WeeklyQuestStatus { key: WeeklyQuestKey; label: string; progress: number; target: number; done: boolean }

export type Currency = 'gp' | 'reroll' | 'scroll' | 'freeze'
export interface LedgerEntry { at: string; currency: Currency; amount: number; source: string }

export interface GameSnapshot {
  rules: Ruleset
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
  unlockedCount: number
  weeklyStreak: { current: number; best: number; thisWeekSessions: number; goal: number; alive: boolean }
  dailyQuests: DailyQuestStatus[]
  dailyClearStreak: number
  weeklyQuests: WeeklyQuestStatus[]
  stats: CharacterStats
  equipped: Partial<Record<EquipSlot, GearItem>>
  bonuses: Bonuses
  inventory: GearItem[]
  arena: { energy: number; energyCap: number; energyEarned: number; gearScore: number; hero: HeroCombat; stage: number; maxStage: number; fights: number; bossesCleared: number[] }
  feed: RewardEvent[]
  metrics: Record<string, number>
}

// ------------------------------------------------------------------ engine

type Ev =
  | { type: 'seed'; at: string; order: 0; id: string; pr: GameInput['seededPrs'][number] }
  | { type: 'session'; at: string; order: 1; id: string; s: GameSession }
  | { type: 'quest'; at: string; order: 2; id: string; date: string; key: DailyQuestKey; source: 'tap' | 'auto' }

export function computeGame(input: GameInput): GameSnapshot {
  const { userId, state, today, now } = input
  const bonusAt = makeBonusTimeline(state.equipLog, state.items)
  const nowRules = rulesFor(today)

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
  const sessionsByDate = groupBy([...input.sessions].sort((a, b) => cmp(a.at, b.at) || cmp(a.id, b.id)), s => s.date)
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
  for (const c of input.checkins) if ((c.steps ?? 0) >= 10_000) noteQuest(c.date, 'steps10k', `${c.date}T23:00:00.000Z`, 'auto')

  // ---- event list (stable content ids so input order never matters)
  const events: Ev[] = []
  for (const pr of input.seededPrs) events.push({ type: 'seed', at: `${pr.date}T12:00:00.000Z`, order: 0, id: `${pr.kind}|${pr.exerciseName}|${pr.value}|${pr.weight}|${pr.reps}`, pr })
  for (const s of input.sessions) events.push({ type: 'session', at: s.at, order: 1, id: s.id, s })
  for (const [k, v] of questAt) {
    const [date, key] = k.split('|') as [string, DailyQuestKey]
    events.push({ type: 'quest', at: v.at, order: 2, id: k, date, key, source: v.source })
  }
  events.sort((a, b) => cmp(a.at, b.at) || a.order - b.order || cmp(a.id, b.id))

  // ---- running state
  const metrics: Record<string, number> = {}
  const touched = new Set<string>()
  const add = (m: string, d: number) => { if (d) { metrics[m] = (metrics[m] ?? 0) + d; touched.add(m) } }
  const max = (m: string, v: number) => { if (v > (metrics[m] ?? 0)) { metrics[m] = v; touched.add(m) } }

  let totalXp = 0
  // Level tracked incrementally (levelFromXp walks from level 1, which is O(level) per call).
  let curLevel = 1
  let intoLevel = 0
  const xpByCategory: GameSnapshot['xpByCategory'] = { strength: 0, climbing: 0, cardio: 0, quest: 0, other: 0, achievement: 0 }
  const ledger: LedgerEntry[] = []
  const freezeEntries: LedgerEntry[] = []
  const credit = (at: string, currency: Currency, amount: number, source: string) => {
    if (!amount) return
    const e = { at, currency, amount, source }
    ledger.push(e)
    if (currency === 'freeze') freezeEntries.push(e)
  }
  /** Streak freezes held at a moment (the only balance the replay needs mid-stream). */
  const freezesAt = (at: string) => freezeEntries.reduce((s, e) => (e.at <= at ? s + e.amount : s), 0)
  const chests: ChestGrant[] = []
  const levelTimes: Record<number, string> = {}
  const feed: RewardEvent[] = []
  const unlocked = new Map<string, string>()
  const energyEarn: EnergyEvent[] = []

  /** XP/GP award. Gear bonuses (equipped at that moment) apply unless withBonus is false. */
  const award = (at: string, xp: number, gpBase: number, cat: XpCategory | 'achievement', label: string, kind: RewardKind, source: string, withBonus = true) => {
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
      chests.push({ key: `level:${L}`, label: `Level ${L} chest`, earnedAt: at, floor: L % r.levelUp.rareChestEvery === 0 ? 'rare' : null, ilvl: L })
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
    if (r.chestFloor) chests.push({ key: `ach:${def.key}`, label: `Feat: ${def.name}`, earnedAt: at, floor: r.chestFloor, ilvl: curLevel })
  }

  const defsByMetric = groupBy(ACHIEVEMENTS.filter(d => !d.meta), d => d.metric)
  const checkAchievements = (at: string) => {
    for (const m of [...touched].sort()) {
      for (const def of defsByMetric.get(m) ?? []) {
        if (!unlocked.has(def.key) && (metrics[m] ?? 0) >= def.threshold) unlock(def, at)
      }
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
    for (const b of c.bosses) chests.push({ key: `arena:boss:${b}`, label: `Arena boss chest (stage ${b})`, earnedAt: c.at, floor: b % 50 === 0 ? 'epic' : 'rare', ilvl: curLevel })
  }

  // weekly tracking
  const weekSessions = new Map<string, number>()
  const weekDisc = new Map<string, Set<string>>()
  const weekQuestCount = new Map<string, number>()
  const weeklyDone = new Map<string, Set<string>>()
  const dayDisc = new Map<string, Set<string>>()
  let lastHitWeek: string | null = null
  let weekStreak = 0

  const completeWeekly = (at: string, week: string, key: WeeklyQuestKey) => {
    const done = weeklyDone.get(week) ?? new Set<string>()
    if (done.has(key)) return
    done.add(key)
    weeklyDone.set(week, done)
    add('weekly.questsCompleted', 1)
    const r = rulesFor(week)
    award(at, r.xp.weeklyQuest, r.gp.weeklyQuest, 'quest', `Weekly: ${weeklyQuestLabel(key, r)}`, 'weekly', `weekly:${week}:${key}`)
    if (done.size === WEEKLY_QUEST_KEYS.length) {
      chests.push({ key: `weekly:${week}`, label: `Weekly clear chest (${week})`, earnedAt: at, floor: r.weekly.clearChestFloor, ilvl: curLevel })
    }
  }

  // PR baselines (history-derived: a PR is a new best after the exercise already has history)
  const bestE1rm = new Map<string, number>()
  const bestReps = new Map<string, number>()
  const bestDur = new Map<string, number>()
  const seenExercise = new Set<string>()

  const dayDone = new Map<string, Set<DailyQuestKey>>()
  let lastClear: string | null = null
  let clearStreak = 0
  let lastSteps: string | null = null
  let stepStreak = 0
  const classesSeen = new Set<string>()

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

    if (ev.type === 'quest') {
      const r = rulesFor(ev.date)
      const done = dayDone.get(ev.date) ?? new Set<DailyQuestKey>()
      if (done.has(ev.key)) continue
      done.add(ev.key)
      dayDone.set(ev.date, done)
      add('quests.completed', 1)
      award(ev.at, r.xp.quest, r.gp.quest, 'quest', `Daily: ${DAILY_QUEST_LABELS[ev.key]}`, 'quest', `quest:${ev.id}`)
      energyEarn.push({ at: ev.at, amount: r.energy.perQuest, cap: r.energy.cap })
      if (ev.key === 'steps10k') {
        add('steps.days10k', 1)
        if (ev.date >= recentFrom) recentStepDays++
        stepStreak = lastSteps && daysBetween(lastSteps, ev.date) === 1 ? stepStreak + 1 : 1
        lastSteps = ev.date
        max('steps.streak10k', stepStreak)
      }
      const week = weekStart(ev.date)
      const wq = (weekQuestCount.get(week) ?? 0) + 1
      weekQuestCount.set(week, wq)
      if (wq >= rulesFor(week).weekly.dailyQuestGoal) completeWeekly(ev.at, week, 'w_daily')
      if (done.size === DAILY_QUEST_KEYS.length) {
        add('quests.dailyClears', 1)
        clearStreak = lastClear && daysBetween(lastClear, ev.date) === 1 ? clearStreak + 1 : 1
        lastClear = ev.date
        max('quests.dailyClearStreak', clearStreak)
        const roll = rollD20(seededRng(`${userId}:daily:${ev.date}`))
        const crit = roll === 20
        if (crit) add('quests.critDays', 1)
        award(ev.at, r.xp.dailyClear + (crit ? r.xp.critDay : 0), r.gp.dailyClear, 'quest',
          crit ? `Daily clear: natural 20! (+${r.xp.critDay} XP)` : `Daily clear (d20: ${roll})`, 'daily_clear', `clear:${ev.date}`)
      }
      checkAchievements(ev.at)
      continue
    }

    // ---- session
    const s = ev.s
    const at = ev.at
    const r = rulesFor(s.date)
    const disc = s.discipline
    add('sessions.total', 1)
    add(`sessions.${disc}`, 1)
    const isHome = s.sessionType === HOME_WORKOUT_SESSION_TYPE
    if (isHome) add('sessions.home', 1)
    energyEarn.push({ at, amount: r.energy.perSession, cap: r.energy.cap })
    const md = s.date.slice(5)
    if (md === '12-25') add('special.christmas', 1)
    if (md === '01-01') add('special.newyear', 1)
    if (md === '10-31') add('special.halloween', 1)
    if (md === '02-29') add('special.leapday', 1)
    if (isFriday13(s.date)) add('special.friday13', 1)

    const dd = dayDisc.get(s.date) ?? new Set<string>()
    const ddBefore = dd.size
    dd.add(disc)
    dayDisc.set(s.date, dd)
    if (ddBefore === 1 && dd.size === 2) add('days.multiDiscipline', 1)

    const week = weekStart(s.date)
    const wd = weekDisc.get(week) ?? new Set<string>()
    const tri = (x: Set<string>) => ['strength', 'climbing', 'cardio'].every(d => x.has(d))
    const triBefore = tri(wd)
    wd.add(disc)
    weekDisc.set(week, wd)
    if (!triBefore && tri(wd)) add('weeks.allThree', 1)

    if (disc === 'strength') {
      const sets = (setsBySession.get(s.id) ?? []).filter(isWorkingSet)
      const bw = bwAt(s.date) ?? s.bodyWeight
      add('sets.total', sets.length)
      max('session.maxSets', sets.length)
      const sessBest = new Map<string, { e1rm: number; reps: number; dur: number }>()
      for (const x of sets) {
        const reps = x.reps ?? 0
        const w = x.weight ?? 0
        add('reps.total', reps)
        if (w > 0) add('tonnage.total', w * reps)
        const name = x.exerciseName.toLowerCase()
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
            if (bw && reps <= 10) {
              const ratio = epley1RM(bw + Math.max(0, w), reps) / bw
              let tier = 0
              WPULLUP_TIERS.forEach((t, i) => { if (ratio >= t) tier = i + 1 })
              if (tier) max('tier.wpullup', tier)
            }
          }
        }
        const hk = holdKey(x.exerciseName)
        if (hk && (x.durationSeconds ?? 0) > 0) max(`hold.max.${hk}`, x.durationSeconds as number)
      }
      const cap = isHome ? r.xp.homeSetCap : r.xp.strengthSetCap
      award(at, Math.min(sets.length, cap) * r.xp.strengthPerSet + r.xp.sessionBonus, r.gp.session, 'strength', `${s.sessionType || 'Strength'} session`, 'session', `session:${s.id}`)

      let prs = 0
      for (const name of [...sessBest.keys()].sort()) {
        const b = sessBest.get(name) as { e1rm: number; reps: number; dur: number }
        const had = seenExercise.has(name)
        let isPr = false
        if (b.e1rm > 0) { if (had && b.e1rm > (bestE1rm.get(name) ?? Infinity)) isPr = true; bestE1rm.set(name, Math.max(bestE1rm.get(name) ?? 0, b.e1rm)) }
        if (b.reps > 0) { if (had && b.reps > (bestReps.get(name) ?? Infinity)) isPr = true; bestReps.set(name, Math.max(bestReps.get(name) ?? 0, b.reps)) }
        if (b.dur > 0) { if (had && b.dur > (bestDur.get(name) ?? Infinity)) isPr = true; bestDur.set(name, Math.max(bestDur.get(name) ?? 0, b.dur)) }
        seenExercise.add(name)
        if (isPr) {
          add('pr.count', 1)
          if (prs < r.xp.prCapPerSession) award(at, r.xp.pr, r.gp.pr, 'strength', `PR: ${titleCase(name)}`, 'pr', `pr:${s.id}:${name}`)
          prs++
        }
      }
    } else if (disc === 'climbing') {
      const rows = climbsBySession.get(s.id) ?? []
      const maxBefore = (metrics['climb.maxGradePlus1'] ?? 0) - 1
      const [fAt, f1, f2, fLow] = r.xp.gradeFactors
      let raw = 0
      let sessionSends = 0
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
        if (share) add('climb.newSends', Math.max(0, share.sends))
        if (maxBefore >= 0 && n >= maxBefore) add('climb.hardAttempts', att)
        sessionSends += c.count
        if (c.count > 0) max('climb.maxGradePlus1', n + 1)
      }
      max('climb.sessionSends', sessionSends)
      award(at, Math.min(r.xp.climbingCap, Math.round(raw)) + r.xp.sessionBonus, r.gp.session, 'climbing', `${s.sessionType || 'Climbing'} session`, 'session', `session:${s.id}`)
    } else if (disc === 'cardio') {
      const rows = cardioBySession.get(s.id) ?? []
      let minutes = 0
      const classesThisSession = new Set<string>()
      for (const c of rows) {
        const km = c.distanceKm ?? 0
        minutes += c.durationMinutes ?? (km > 0 ? km * r.xp.minutesPerKmFallback : 0)
        const k = cardioClass(c.activity)
        classesSeen.add(k)
        if (km > 0) { add(`${k}.km`, km); max(`${k}.longestKm`, km) }
        if (!classesThisSession.has(k)) { add(`${k}.sessions`, 1); classesThisSession.add(k) }
      }
      if (rows.length === 0 && s.durationMinutes) minutes = s.durationMinutes
      add('cardio.minutes', minutes)
      max('cardio.classes', classesSeen.size)
      if (s.date >= recentFrom) recentCardioMinutes += minutes
      award(at, Math.min(minutes, r.xp.cardioMinuteCap) * r.xp.cardioPerMinute + r.xp.sessionBonus, r.gp.session, 'cardio',
        `${rows[0]?.activity ?? s.sessionType ?? 'Cardio'} session`, 'session', `session:${s.id}`)
    } else {
      award(at, r.xp.sessionBonus, r.gp.session, 'other', `${s.sessionType || 'Session'}`, 'session', `session:${s.id}`)
    }

    // weekly goal + streak (freezes are consumed from the ledger at the moment they are needed)
    const wr = rulesFor(week)
    const ws = (weekSessions.get(week) ?? 0) + 1
    weekSessions.set(week, ws)
    if (ws === wr.weekly.sessionGoal) {
      if (lastHitWeek == null) weekStreak = 1
      else {
        const missed = weeksBetween(lastHitWeek, week) - 1
        if (missed <= 0) weekStreak += 1
        else if (freezesAt(at) >= missed) { credit(at, 'freeze', -missed, `streak:${week}`); weekStreak += 1 }
        else weekStreak = 1
      }
      lastHitWeek = week
      max('weekly.streak', weekStreak)
      completeWeekly(at, week, 'w_sessions')
    }
    if (wd.size >= wr.weekly.varietyGoal) completeWeekly(at, week, 'w_variety')
    checkAchievements(at)
  }

  // ---- meta achievements (from game actions); GP/tokens/chests only, never XP
  const timelines = metaTimelines(input, levelTimes, ledger)
  const metaUnlocks = ACHIEVEMENTS.filter(d => d.meta)
    .map(def => ({ def, at: timelines[def.metric]?.[metaThresholdIndex(def) - 1] ?? null }))
    .filter((x): x is { def: AchievementDef; at: string } => !!x.at)
    .sort((a, b) => cmp(a.at, b.at) || cmp(a.def.key, b.def.key))
  for (const { def, at } of metaUnlocks) unlock(def, at)

  // ---- shop chests
  state.purchases.forEach((p, i) => {
    if (p.kind === 'chest') chests.push({ key: p.ref ?? `shop:chest:${i}`, label: 'Shop chest', earnedAt: p.at, floor: null, ilvl: curLevel })
  })

  // ---- current week / streak
  const curWeek = weekStart(today)
  const total = (c: Currency) => ledger.reduce((s, e) => (e.currency === c ? s + e.amount : s), 0)
  let alive = false
  let current = 0
  if (lastHitWeek) {
    const missed = weeksBetween(lastHitWeek, curWeek) - 1
    if (missed <= 0 || total('freeze') >= missed) { alive = true; current = weekStreak }
  }

  const tToday = questTargetsFor(state.questTargetLog, today)
  const todayDone = dayDone.get(today) ?? new Set<DailyQuestKey>()
  const dailyQuests: DailyQuestStatus[] = DAILY_QUEST_KEYS.map(key => ({
    key,
    label: DAILY_QUEST_LABELS[key],
    done: todayDone.has(key),
    source: questAt.get(`${today}|${key}`)?.source ?? null,
    target: key === 'steps10k' ? '10,000 steps' : `${tToday[key].sets} x ${tToday[key].reps}`,
  }))
  const dailyClearAlive = lastClear && daysBetween(lastClear, today) <= 1 ? clearStreak : 0

  const wRules = rulesFor(curWeek)
  const wDone = weeklyDone.get(curWeek) ?? new Set<string>()
  const weeklyQuests: WeeklyQuestStatus[] = WEEKLY_QUEST_KEYS.map(key => {
    const target = weeklyTarget(key, wRules)
    const progress = key === 'w_sessions' ? weekSessions.get(curWeek) ?? 0 : key === 'w_daily' ? weekQuestCount.get(curWeek) ?? 0 : weekDisc.get(curWeek)?.size ?? 0
    return { key, label: weeklyQuestLabel(key, wRules), progress: Math.min(progress, target), target, done: wDone.has(key) }
  })

  const level = levelFromXp(totalXp)
  const gpEarned = ledger.reduce((s, e) => (e.currency === 'gp' && e.amount > 0 ? s + e.amount : s), 0)
  const gpEarnedOutsideAchievements = ledger.reduce((s, e) => (e.currency === 'gp' && e.amount > 0 && !e.source.startsWith('ach:') ? s + e.amount : s), 0)
  const achievements: AchievementStatus[] = ACHIEVEMENTS.map(def => ({
    def,
    unlockedAt: unlocked.get(def.key) ?? null,
    value: def.meta ? metaValue(def, timelines, gpEarnedOutsideAchievements) : metrics[def.metric] ?? 0,
  }))

  const equipped = currentEquipped(state.equipLog, state.items, now)
  const equippedItems = Object.values(equipped).filter((x): x is GearItem => !!x)
  const bonuses = sumBonuses(equippedItems)
  const openedKeys = new Set(Object.keys(state.opened))
  const stats = computeStats({ metrics, recentCardioMinutes, recentStepDays, weeklyStreak: current })
  const gs = gearScore(equippedItems)
  const energy = energyBalance(energyEarn, state.arena.claims)

  return {
    rules: nowRules,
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
    unlockedCount: unlocked.size,
    weeklyStreak: { current, best: metrics['weekly.streak'] ?? 0, thisWeekSessions: weekSessions.get(curWeek) ?? 0, goal: wRules.weekly.sessionGoal, alive },
    dailyQuests,
    dailyClearStreak: dailyClearAlive,
    weeklyQuests,
    stats,
    equipped,
    bonuses,
    inventory: state.items.filter(i => !i.soldAt),
    arena: {
      energy: energy.available,
      energyCap: nowRules.energy.cap,
      energyEarned: energy.earnedTotal,
      gearScore: gs,
      hero: heroCombat({ str: stats.str.score, dex: stats.dex.score, con: stats.con.score, level: level.level, gear: gs }),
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
  }
  // level: index n-1 holds the time level n was reached (level 1 = start).
  const maxLevel = Math.max(1, ...Object.keys(levelTimes).map(Number))
  for (let L = 1; L <= maxLevel; L++) tl.level.push(L === 1 ? '0000-01-01T00:00:00.000Z' : levelTimes[L])
  // gp.earned: GP earned outside achievements; one timeline slot per catalog threshold.
  const earned = ledger.filter(e => e.currency === 'gp' && e.amount > 0 && !e.source.startsWith('ach:')).sort((a, b) => cmp(a.at, b.at))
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

function groupBy<T>(xs: readonly T[], k: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const x of xs) { const key = k(x); const arr = m.get(key); if (arr) arr.push(x); else m.set(key, [x]) }
  return m
}

function cmp(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0 }
function titleCase(s: string): string { return s.replace(/\b\w/g, c => c.toUpperCase()) }
