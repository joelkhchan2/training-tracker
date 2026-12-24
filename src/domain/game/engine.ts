import { epley1RM } from '../oneRepMax'
import { newProblemShare, parseVGrade } from '../climbing'
import { strengthLevel } from '../strengthStandards'
import { ACHIEVEMENTS, achievementReward, type AchievementDef } from './achievements'
import { bodyweightKey, cardioClass, holdKey, liftKey, type LiftKey } from './classify'
import { addDays, daysBetween, isFriday13, weekStart, weeksBetween } from './dates'
import { levelFromXp, type LevelProgress } from './levels'
import { currentEquipped, gpMultiplier, makeBonusTimeline, sumBonuses, xpMultiplier, type Bonuses, type XpCategory } from './loot'
import { rollD20, seededRng } from './rng'
import { computeStats, type CharacterStats } from './stats'
import {
  DAILY_QUEST_KEYS, EQUIP_SLOTS, rarityRank,
  type DailyQuestKey, type EquipSlot, type GameInput, type GameSession, type GameSet, type GearItem, type Rarity,
} from './types'

// ------------------------------------------------------------------ tuning

export const XP_RULES = {
  strengthPerSet: 10,
  strengthSetCap: 30,
  homeSetCap: 10,
  sessionBonus: 25,
  climbingCap: 300,
  cardioPerMinute: 2,
  cardioMinuteCap: 120,
  prXp: 20,
  prCapPerSession: 3,
  questXp: 10,
  dailyClearXp: 10,
  critDayXp: 30,
  weeklyQuestXp: 50,
} as const

export const GP_RULES = { session: 10, pr: 5, quest: 3, dailyClear: 5, weeklyQuest: 15, levelUp: 20 } as const

/** Sessions per week that count toward the weekly streak. */
export const WEEKLY_SESSION_GOAL = 3
export const WEEKLY_QUEST_DEFS = [
  { key: 'w_sessions', label: `Complete ${WEEKLY_SESSION_GOAL} sessions`, target: WEEKLY_SESSION_GOAL },
  { key: 'w_daily', label: 'Complete 10 daily quests', target: 10 },
  { key: 'w_variety', label: 'Train 2 different disciplines', target: 2 },
] as const
export type WeeklyQuestKey = (typeof WEEKLY_QUEST_DEFS)[number]['key']

export const DAILY_QUEST_LABELS: Record<DailyQuestKey, string> = {
  pushups: 'Push-ups', pullups: 'Pull-ups', steps10k: '10,000 steps',
}

/** Weighted pull-up tiers on (body weight + added) e1RM / body weight. Approximate, own numbers. */
const WPULLUP_TIERS = [1.0, 1.15, 1.35, 1.6, 1.85]
const TIER_INDEX: Record<string, number> = { Beginner: 1, Novice: 2, Intermediate: 3, Advanced: 4, Elite: 5 }
const LIFT_STANDARD: Record<LiftKey, string> = { squat: 'Squat', bench: 'Bench Press', deadlift: 'Barbell Deadlift', ohp: 'Overhead Press' }

// ------------------------------------------------------------------ output types

export type RewardKind = 'session' | 'pr' | 'quest' | 'daily_clear' | 'weekly' | 'achievement' | 'level' | 'chest' | 'sale'
export interface RewardEvent { at: string; label: string; xp: number; gp: number; kind: RewardKind }
export interface ChestGrant { key: string; label: string; earnedAt: string; floor: Rarity | null; ilvl: number }
export interface AchievementStatus { def: AchievementDef; unlockedAt: string | null; value: number }
export interface DailyQuestStatus { key: DailyQuestKey; label: string; done: boolean; source: 'tap' | 'auto' | null; target: string }
export interface WeeklyQuestStatus { key: WeeklyQuestKey; label: string; progress: number; target: number; done: boolean }

export interface GameSnapshot {
  totalXp: number
  level: LevelProgress
  xpByCategory: Record<XpCategory | 'achievement', number>
  gp: number
  gpEarned: number
  rerollTokens: number
  enchantScrolls: number
  streakFreezes: number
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
  const targets = state.questTargets

  // ---- index rows
  const setsBySession = groupBy(input.sets, s => s.sessionId)
  const climbsBySession = groupBy(input.climbs, c => c.sessionId)
  const cardioBySession = groupBy(input.cardio, c => c.sessionId)

  const bwPoints = [
    ...input.sessions.filter(s => s.bodyWeight && s.bodyWeight > 0).map(s => ({ date: s.date, bw: s.bodyWeight as number })),
    ...input.checkins.filter(c => c.bodyWeight && c.bodyWeight > 0).map(c => ({ date: c.date, bw: c.bodyWeight as number })),
  ].sort((a, b) => cmp(a.date, b.date))
  const bwAt = (date: string): number | null => {
    if (bwPoints.length === 0) return null
    let best = bwPoints[0].bw
    for (const p of bwPoints) { if (p.date <= date) best = p.bw; else break }
    return best
  }

  // ---- daily quest completions (explicit taps + auto-detection), earliest per (date, key)
  const questAt = new Map<string, { at: string; source: 'tap' | 'auto' }>()
  const noteQuest = (date: string, key: DailyQuestKey, at: string, source: 'tap' | 'auto') => {
    const k = `${date}|${key}`
    const prev = questAt.get(k)
    if (!prev || at < prev.at) questAt.set(k, { at, source })
  }
  for (const q of input.questCompletions) {
    if ((DAILY_QUEST_KEYS as readonly string[]).includes(q.questKey)) noteQuest(q.date, q.questKey as DailyQuestKey, q.at, 'tap')
  }
  for (const s of input.sessions) {
    const sets = (setsBySession.get(s.id) ?? []).filter(x => !x.isWarmup)
    const qualifying = (k: 'pushups' | 'pullups') => sets.filter(x => {
      const b = bodyweightKey(x.exerciseName)
      const match = k === 'pushups' ? b === 'pushups' : b === 'pullups' || b === 'chinups'
      return match && (x.reps ?? 0) >= targets[k].reps
    }).length
    if (qualifying('pushups') >= targets.pushups.sets) noteQuest(s.date, 'pushups', s.at, 'auto')
    if (qualifying('pullups') >= targets.pullups.sets) noteQuest(s.date, 'pullups', s.at, 'auto')
  }
  for (const c of input.checkins) if ((c.steps ?? 0) >= 10_000) noteQuest(c.date, 'steps10k', `${c.date}T23:00:00.000Z`, 'auto')

  // ---- event list
  const events: Ev[] = []
  input.seededPrs.forEach((pr, i) => events.push({ type: 'seed', at: `${pr.date}T12:00:00.000Z`, order: 0, id: `seed${i}`, pr }))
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
  let gp = 0
  let gpEarned = 0
  const gpTimeline: { at: string; amount: number }[] = []
  const xpByCategory: GameSnapshot['xpByCategory'] = { strength: 0, climbing: 0, cardio: 0, quest: 0, other: 0, achievement: 0 }
  let rerollEarned = 0, enchantEarned = 0, freezeEarned = 0
  const freezeEarnTimes: string[] = []
  const chests: ChestGrant[] = []
  const levelTimes: Record<number, string> = {}
  const feed: RewardEvent[] = []
  const unlocked = new Map<string, string>()

  const earnGp = (at: string, amount: number, countsTowardEarned = true) => {
    if (amount <= 0) return
    gp += amount
    if (countsTowardEarned) { gpEarned += amount; gpTimeline.push({ at, amount }) }
  }

  const award = (at: string, xp: number, gpBase: number, cat: XpCategory | 'achievement', label: string, kind: RewardKind, withBonus = true) => {
    const b = withBonus ? bonusAt(at) : null
    const xpFinal = Math.round(xp * (b && cat !== 'achievement' ? xpMultiplier(b, cat) : 1))
    const gpFinal = Math.round(gpBase * (b ? gpMultiplier(b) : 1))
    const before = totalXp
    totalXp += xpFinal
    xpByCategory[cat] += xpFinal
    earnGp(at, gpFinal)
    feed.push({ at, label, xp: xpFinal, gp: gpFinal, kind })
    const lvBefore = levelFromXp(before).level
    const lvAfter = levelFromXp(totalXp).level
    for (let L = lvBefore + 1; L <= lvAfter; L++) {
      levelTimes[L] = at
      if (L % 2 === 0) rerollEarned += 1
      if (L % 5 === 0) { freezeEarned += 1; freezeEarnTimes.push(at) }
      const lgp = GP_RULES.levelUp + L
      earnGp(at, lgp)
      chests.push({ key: `level:${L}`, label: `Level ${L} chest`, earnedAt: at, floor: L % 10 === 0 ? 'rare' : null, ilvl: L })
      feed.push({ at, label: `Reached level ${L}`, xp: 0, gp: lgp, kind: 'level' })
    }
  }

  const defsByMetric = groupBy(ACHIEVEMENTS.filter(d => !d.meta), d => d.metric)
  const checkAchievements = (at: string) => {
    for (const m of touched) {
      for (const def of defsByMetric.get(m) ?? []) {
        if (unlocked.has(def.key) || (metrics[m] ?? 0) < def.threshold) continue
        unlocked.set(def.key, at)
        const r = achievementReward(def)
        award(at, r.xp, r.gp, 'achievement', `Achievement: ${def.name}`, 'achievement', false)
        rerollEarned += r.rerollTokens
        enchantEarned += r.enchantScrolls
        if (r.streakFreezes) { freezeEarned += r.streakFreezes; freezeEarnTimes.push(at) }
        if (r.chestFloor) chests.push({ key: `ach:${def.key}`, label: `Feat: ${def.name}`, earnedAt: at, floor: r.chestFloor, ilvl: levelFromXp(totalXp).level })
      }
    }
    touched.clear()
  }

  // weekly tracking
  const weekSessions = new Map<string, number>()
  const weekDisc = new Map<string, Set<string>>()
  const weekQuestCount = new Map<string, number>()
  const weeklyDone = new Map<string, Set<string>>()
  const dayDisc = new Map<string, Set<string>>()
  let lastHitWeek: string | null = null
  let weekStreak = 0
  let freezesConsumed = 0
  const boughtFreezeTimes = state.purchases.filter(p => p.kind === 'streak_freeze').map(p => p.at)
  const freezesAvailableAt = (at: string) =>
    freezeEarnTimes.filter(t => t <= at).length + boughtFreezeTimes.filter(t => t <= at).length - freezesConsumed

  const completeWeekly = (at: string, week: string, key: WeeklyQuestKey) => {
    const done = weeklyDone.get(week) ?? new Set<string>()
    if (done.has(key)) return
    done.add(key)
    weeklyDone.set(week, done)
    add('weekly.questsCompleted', 1)
    const def = WEEKLY_QUEST_DEFS.find(d => d.key === key)
    award(at, XP_RULES.weeklyQuestXp, GP_RULES.weeklyQuest, 'quest', `Weekly: ${def?.label ?? key}`, 'weekly')
    if (done.size === WEEKLY_QUEST_DEFS.length) {
      chests.push({ key: `weekly:${week}`, label: `Weekly clear chest (${week})`, earnedAt: at, floor: 'uncommon', ilvl: levelFromXp(totalXp).level })
    }
  }

  // PR baselines
  const bestE1rm = new Map<string, number>()
  const bestReps = new Map<string, number>()
  const bestDur = new Map<string, number>()
  const seenExercise = new Set<string>()

  // daily quest tracking
  const dayDone = new Map<string, Set<DailyQuestKey>>()
  let lastClear: string | null = null
  let clearStreak = 0
  let lastSteps: string | null = null
  let stepStreak = 0
  const classesSeen = new Set<string>()

  const recentFrom = addDays(today, -29)
  let recentCardioMinutes = 0
  let recentStepDays = 0

  const setTier = (k: string, tier: number) => max(`tier.${k}`, tier)
  const liftTier = (k: LiftKey, e1rm: number, bw: number | null) => {
    if (!bw) return
    const r = strengthLevel(e1rm, bw, LIFT_STANDARD[k])
    if (r && TIER_INDEX[r.level]) setTier(k, TIER_INDEX[r.level])
    max(`ratio.${k}`, Math.round((e1rm / bw) * 100))
  }

  for (const ev of events) {
    if (ev.type === 'seed') {
      const pr = ev.pr
      if (pr.kind === 'max_v_grade') { max('climb.maxGradePlus1', pr.value + 1) }
      else if (!pr.weight && (pr.reps ?? 0) > 0) {
        // A bodyweight record imported as e1rm with weight 0 is a rep record, not a load.
        const name = pr.exerciseName.toLowerCase()
        const reps = pr.reps as number
        bestReps.set(name, Math.max(bestReps.get(name) ?? 0, reps))
        seenExercise.add(name)
        const bk = bodyweightKey(pr.exerciseName)
        if (bk) max(`set.maxReps.${bk}`, reps)
      } else {
        const k = liftKey(pr.exerciseName)
        const name = pr.exerciseName.toLowerCase()
        bestE1rm.set(name, Math.max(bestE1rm.get(name) ?? 0, pr.value))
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
      const done = dayDone.get(ev.date) ?? new Set<DailyQuestKey>()
      if (done.has(ev.key)) continue
      done.add(ev.key)
      dayDone.set(ev.date, done)
      add('quests.completed', 1)
      award(ev.at, XP_RULES.questXp, GP_RULES.quest, 'quest', `Daily: ${DAILY_QUEST_LABELS[ev.key]}`, 'quest')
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
      if (wq >= 10) completeWeekly(ev.at, week, 'w_daily')
      if (done.size === DAILY_QUEST_KEYS.length) {
        add('quests.dailyClears', 1)
        clearStreak = lastClear && daysBetween(lastClear, ev.date) === 1 ? clearStreak + 1 : 1
        lastClear = ev.date
        max('quests.dailyClearStreak', clearStreak)
        const roll = rollD20(seededRng(`${userId}:daily:${ev.date}`))
        const crit = roll === 20
        if (crit) add('quests.critDays', 1)
        award(ev.at, XP_RULES.dailyClearXp + (crit ? XP_RULES.critDayXp : 0), GP_RULES.dailyClear, 'quest',
          crit ? `Daily clear: natural 20! (+${XP_RULES.critDayXp} XP)` : `Daily clear (d20: ${roll})`, 'daily_clear')
      }
      checkAchievements(ev.at)
      continue
    }

    // ---- session
    const s = ev.s
    const at = ev.at
    const disc = s.discipline
    add('sessions.total', 1)
    add(`sessions.${disc}`, 1)
    const isHome = /home/i.test(s.sessionType ?? '')
    if (isHome) add('sessions.home', 1)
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
    const triBefore = ['strength', 'climbing', 'cardio'].every(d => wd.has(d))
    wd.add(disc)
    weekDisc.set(week, wd)
    if (!triBefore && ['strength', 'climbing', 'cardio'].every(d => wd.has(d))) add('weeks.allThree', 1)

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
        if (w > 0 && reps >= 1 && reps <= 12) best.e1rm = Math.max(best.e1rm, epley1RM(w, reps))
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
              if (tier) setTier('wpullup', tier)
            }
          }
        }
        const hk = holdKey(x.exerciseName)
        if (hk && (x.durationSeconds ?? 0) > 0) max(`hold.max.${hk}`, x.durationSeconds as number)
      }
      const cap = isHome ? XP_RULES.homeSetCap : XP_RULES.strengthSetCap
      award(at, Math.min(sets.length, cap) * XP_RULES.strengthPerSet + XP_RULES.sessionBonus, GP_RULES.session, 'strength', `${s.sessionType || 'Strength'} session`, 'session')

      let prs = 0
      for (const [name, b] of sessBest) {
        const had = seenExercise.has(name)
        let isPr = false
        if (b.e1rm > 0) { if (had && b.e1rm > (bestE1rm.get(name) ?? Infinity)) isPr = true; bestE1rm.set(name, Math.max(bestE1rm.get(name) ?? 0, b.e1rm)) }
        if (b.reps > 0) { if (had && b.reps > (bestReps.get(name) ?? Infinity)) isPr = true; bestReps.set(name, Math.max(bestReps.get(name) ?? 0, b.reps)) }
        if (b.dur > 0) { if (had && b.dur > (bestDur.get(name) ?? Infinity)) isPr = true; bestDur.set(name, Math.max(bestDur.get(name) ?? 0, b.dur)) }
        seenExercise.add(name)
        if (isPr) {
          add('pr.count', 1)
          if (prs < XP_RULES.prCapPerSession) award(at, XP_RULES.prXp, GP_RULES.pr, 'strength', `PR: ${titleCase(name)}`, 'pr')
          prs++
        }
      }
    } else if (disc === 'climbing') {
      const rows = climbsBySession.get(s.id) ?? []
      const maxBefore = (metrics['climb.maxGradePlus1'] ?? 0) - 1
      let raw = 0
      let sessionSends = 0
      for (const r of rows) {
        const n = parseVGrade(r.grade)
        if (n == null) continue
        const att = Math.max(r.attempts, r.count)
        const share = newProblemShare(r)
        const newAtt = share ? Math.max(0, share.attempts) : att
        const repAtt = Math.max(0, att - newAtt)
        const newSends = share ? Math.max(0, share.sends) : r.count
        const repSends = Math.max(0, r.count - newSends)
        const f = maxBefore < 0 ? 1 : n >= maxBefore ? 3 : n === maxBefore - 1 ? 2 : n === maxBefore - 2 ? 1 : 0.5
        raw += f * (3 * newAtt + 0.9 * repAtt + 5 * newSends + 1.5 * repSends)
        add('climb.sends', r.count)
        add('climb.attempts', att)
        if (share) add('climb.newSends', Math.max(0, share.sends))
        if (maxBefore >= 0 && n >= maxBefore) add('climb.hardAttempts', att)
        sessionSends += r.count
        if (r.count > 0) max('climb.maxGradePlus1', n + 1)
      }
      max('climb.sessionSends', sessionSends)
      award(at, Math.min(XP_RULES.climbingCap, Math.round(raw)) + XP_RULES.sessionBonus, GP_RULES.session, 'climbing', `${s.sessionType || 'Climbing'} session`, 'session')
    } else if (disc === 'cardio') {
      const rows = cardioBySession.get(s.id) ?? []
      let minutes = 0
      const classesThisSession = new Set<string>()
      for (const r of rows) {
        const km = r.distanceKm ?? 0
        const mins = r.durationMinutes ?? (km > 0 ? km * 6 : 0)
        minutes += mins
        const c = cardioClass(r.activity)
        classesSeen.add(c)
        if (km > 0) { add(`${c}.km`, km); max(`${c}.longestKm`, km) }
        if (!classesThisSession.has(c)) { add(`${c}.sessions`, 1); classesThisSession.add(c) }
      }
      if (rows.length === 0 && s.durationMinutes) minutes = s.durationMinutes
      add('cardio.minutes', minutes)
      max('cardio.classes', classesSeen.size)
      if (s.date >= recentFrom) recentCardioMinutes += minutes
      award(at, Math.min(minutes, XP_RULES.cardioMinuteCap) * XP_RULES.cardioPerMinute + XP_RULES.sessionBonus, GP_RULES.session, 'cardio',
        `${rows[0]?.activity ?? s.sessionType ?? 'Cardio'} session`, 'session')
    } else {
      award(at, XP_RULES.sessionBonus, GP_RULES.session, 'other', `${s.sessionType || 'Session'}`, 'session')
    }

    // weekly goal + streak
    const ws = (weekSessions.get(week) ?? 0) + 1
    weekSessions.set(week, ws)
    if (ws === WEEKLY_SESSION_GOAL) {
      if (lastHitWeek == null) weekStreak = 1
      else {
        const missed = weeksBetween(lastHitWeek, week) - 1
        if (missed <= 0) weekStreak += 1
        else if (freezesAvailableAt(at) >= missed) { freezesConsumed += missed; weekStreak += 1 }
        else weekStreak = 1
      }
      lastHitWeek = week
      max('weekly.streak', weekStreak)
      completeWeekly(at, week, 'w_sessions')
    }
    if (wd.size >= 2) completeWeekly(at, week, 'w_variety')
    checkAchievements(at)
  }

  // ---- chest openings (before meta, so their GP counts toward gp.earned)
  for (const o of Object.values(state.opened)) {
    earnGp(o.openedAt, o.gp)
    rerollEarned += o.rerollTokens
    enchantEarned += o.enchantScrolls
    feed.push({ at: o.openedAt, label: `Opened chest: ${o.rarity}${o.pity ? ' (pity)' : ''}`, xp: 0, gp: o.gp, kind: 'chest' })
  }

  // ---- meta achievements (from game actions), GP/tokens/chests only
  const timelines = metaTimelines(input)
  const metaDefs = ACHIEVEMENTS.filter(d => d.meta)
  const metaUnlocks: { def: AchievementDef; at: string }[] = []
  for (const def of metaDefs) {
    if (def.metric === 'level') { const at = levelTimes[def.threshold]; if (at) metaUnlocks.push({ def, at }) }
    else if (def.metric === 'gp.earned') { const at = crossingTime(gpTimeline, def.threshold); if (at) metaUnlocks.push({ def, at }) }
    else { const t = timelines[def.metric]?.[def.threshold - 1]; if (t) metaUnlocks.push({ def, at: t }) }
  }
  metaUnlocks.sort((a, b) => cmp(a.at, b.at))
  for (const { def, at } of metaUnlocks) {
    unlocked.set(def.key, at)
    const r = achievementReward(def)
    gp += r.gp
    feed.push({ at, label: `Achievement: ${def.name}`, xp: 0, gp: r.gp, kind: 'achievement' })
    rerollEarned += r.rerollTokens
    enchantEarned += r.enchantScrolls
    freezeEarned += r.streakFreezes
    if (r.chestFloor) chests.push({ key: `ach:${def.key}`, label: `Feat: ${def.name}`, earnedAt: at, floor: r.chestFloor, ilvl: levelFromXp(totalXp).level })
  }

  // ---- sales and purchases
  for (const sale of state.sales) { gp += sale.gp; feed.push({ at: sale.at, label: 'Sold an item', xp: 0, gp: sale.gp, kind: 'sale' }) }
  let rerollBought = 0, enchantBought = 0, freezeBought = 0
  state.purchases.forEach((p, i) => {
    gp -= p.cost
    if (p.kind === 'reroll_token') rerollBought++
    if (p.kind === 'enchant_scroll') enchantBought++
    if (p.kind === 'streak_freeze') freezeBought++
    if (p.kind === 'chest') chests.push({ key: p.ref ?? `shop:chest:${i}`, label: 'Shop chest', earnedAt: p.at, floor: null, ilvl: levelFromXp(totalXp).level })
  })
  const rerollUsed = state.tokenUses.filter(u => u.kind === 'reroll').length
  const enchantUsed = state.tokenUses.filter(u => u.kind === 'enchant').length

  // ---- current week / streak
  const curWeek = weekStart(today)
  let alive = false
  let current = 0
  if (lastHitWeek) {
    const missed = weeksBetween(lastHitWeek, curWeek) - 1
    const freezesLeft = freezeEarned + freezeBought - freezesConsumed
    if (missed <= 0 || freezesLeft >= missed) { alive = true; current = weekStreak }
  }

  const todayDone = dayDone.get(today) ?? new Set<DailyQuestKey>()
  const dailyQuests: DailyQuestStatus[] = DAILY_QUEST_KEYS.map(key => ({
    key,
    label: DAILY_QUEST_LABELS[key],
    done: todayDone.has(key),
    source: questAt.get(`${today}|${key}`)?.source ?? null,
    target: key === 'steps10k' ? '10,000 steps' : `${targets[key].sets} x ${targets[key].reps}`,
  }))
  const dailyClearAlive = lastClear && daysBetween(lastClear, today) <= 1 ? clearStreak : 0

  const wDone = weeklyDone.get(curWeek) ?? new Set<string>()
  const weeklyQuests: WeeklyQuestStatus[] = WEEKLY_QUEST_DEFS.map(d => {
    const progress = d.key === 'w_sessions' ? weekSessions.get(curWeek) ?? 0 : d.key === 'w_daily' ? weekQuestCount.get(curWeek) ?? 0 : weekDisc.get(curWeek)?.size ?? 0
    return { key: d.key, label: d.label, progress: Math.min(progress, d.target), target: d.target, done: wDone.has(d.key) }
  })

  const achievements: AchievementStatus[] = ACHIEVEMENTS.map(def => ({
    def,
    unlockedAt: unlocked.get(def.key) ?? null,
    value: def.meta ? metaValue(def, timelines, levelFromXp(totalXp).level, gpEarned) : metrics[def.metric] ?? 0,
  }))

  const equipped = currentEquipped(state.equipLog, state.items, now)
  const bonuses = sumBonuses(Object.values(equipped).filter((x): x is GearItem => !!x))
  const openedKeys = new Set(Object.keys(state.opened))

  return {
    totalXp,
    level: levelFromXp(totalXp),
    xpByCategory,
    gp,
    gpEarned,
    rerollTokens: rerollEarned + rerollBought - rerollUsed,
    enchantScrolls: enchantEarned + enchantBought - enchantUsed,
    streakFreezes: Math.max(0, freezeEarned + freezeBought - freezesConsumed),
    chests: chests.sort((a, b) => cmp(a.earnedAt, b.earnedAt)),
    unopenedChests: chests.filter(c => !openedKeys.has(c.key)),
    achievements,
    unlockedCount: unlocked.size,
    weeklyStreak: { current, best: metrics['weekly.streak'] ?? 0, thisWeekSessions: weekSessions.get(curWeek) ?? 0, goal: WEEKLY_SESSION_GOAL, alive },
    dailyQuests,
    dailyClearStreak: dailyClearAlive,
    weeklyQuests,
    stats: computeStats({ metrics, recentCardioMinutes, recentStepDays, weeklyStreak: current }),
    equipped,
    bonuses,
    inventory: state.items.filter(i => !i.soldAt),
    feed: feed.sort((a, b) => cmp(b.at, a.at)).slice(0, 60),
    metrics,
  }
}

// ------------------------------------------------------------------ helpers

function isWorkingSet(x: GameSet): boolean {
  return !x.isWarmup && ((x.reps ?? 0) > 0 || (x.durationSeconds ?? 0) > 0)
}

function metaTimelines(input: GameInput): Record<string, string[]> {
  const s = input.state
  const sortT = (xs: string[]) => xs.sort(cmp)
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
  }
  const cur = new Map<EquipSlot, string>()
  for (const e of [...s.equipLog].sort((a, b) => cmp(a.at, b.at))) {
    if (e.itemId) cur.set(e.slot, e.itemId); else cur.delete(e.slot)
    if (EQUIP_SLOTS.every(x => cur.has(x))) { tl['items.fullSet'].push(e.at); break }
  }
  return tl
}

function metaValue(def: AchievementDef, tl: Record<string, string[]>, level: number, gpEarned: number): number {
  if (def.metric === 'level') return level
  if (def.metric === 'gp.earned') return gpEarned
  return tl[def.metric]?.length ?? 0
}

function crossingTime(tl: { at: string; amount: number }[], threshold: number): string | null {
  let sum = 0
  for (const e of [...tl].sort((a, b) => cmp(a.at, b.at))) { sum += e.amount; if (sum >= threshold) return e.at }
  return null
}

function groupBy<T>(xs: readonly T[], k: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const x of xs) { const key = k(x); const arr = m.get(key); if (arr) arr.push(x); else m.set(key, [x]) }
  return m
}

function cmp(a: string, b: string): number { return a < b ? -1 : a > b ? 1 : 0 }
function titleCase(s: string): string { return s.replace(/\b\w/g, c => c.toUpperCase()) }
