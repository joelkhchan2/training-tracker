import { seededRng } from './rng'
import type { Ruleset } from './rules'

/** Weekly quests: one fixed quest (your session goal) plus a few rotating ones, drawn per week
 *  from a pool with a seeded shuffle. Rotation counters the novelty effect; eligibility uses only
 *  what you actually trained in the 8 weeks BEFORE the week, so the draw is stable once the week
 *  starts and never asks a non-climber to climb. */

export type WeekCounter = 'sessions' | 'dailyQuests' | 'disciplines' | 'restDays' | 'clears' | 'stepDays' | 'prs' | 'cardioMinutes' | 'hardClimbAttempts'
  | 'plannedDays' | 'coreSets' | 'muscleGroups' | 'newSends' | 'climbGrades'
export type WeeklyQuestKey = 'w_sessions' | 'w_daily' | 'w_variety' | 'w_rest' | 'w_clears' | 'w_steps' | 'w_pr' | 'w_cardio' | 'w_climb' | 'w_beat'
  | 'w_plan' | 'w_core' | 'w_balance' | 'w_newsends' | 'w_grades'

export interface WeekContext {
  week: string
  rules: Ruleset
  /** Session goal in force for this week (self-set or default). */
  sessionGoal: number
  /** Sessions in each of the 4 weeks before this one (oldest first). */
  previousSessions: number[]
  /** Disciplines with 2+ sessions in the 8 weeks before this one. */
  recentDisciplines: Set<string>
  /** Daily quests completed / step-goal days in the 4 weeks before this one (quests that depend
   *  on daily quests are only drawn for someone who actually does them). */
  previousDailyQuests?: number
  previousStepDays?: number
  /** Training days in the plan in force when the week starts. */
  plannedDays?: number
}

export interface AssignedQuest { key: WeeklyQuestKey; counter: WeekCounter; target: number; label: string }

interface Def {
  key: WeeklyQuestKey
  counter: WeekCounter
  target: (c: WeekContext) => number
  label: (t: number) => string
  eligible?: (c: WeekContext) => boolean
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

const pool2 = (c: WeekContext) => (c.rules.weekly.pool ?? 1) >= 2

const FIXED: Def = { key: 'w_sessions', counter: 'sessions', target: c => c.sessionGoal, label: t => `Complete ${t} session${t === 1 ? '' : 's'}` }

/** Rotating pool. Order matters only as the input to the seeded shuffle; append new entries at the end. */
const POOL: readonly Def[] = [
  { key: 'w_daily', counter: 'dailyQuests', target: c => (c.rules.weekly.adaptive ? clamp(Math.round((c.previousDailyQuests ?? 0) / 4) + 1, 3, 14) : c.rules.weekly.dailyQuestGoal), label: t => `Complete ${t} daily quests`, eligible: c => (c.previousDailyQuests ?? 0) >= 7 },
  { key: 'w_variety', counter: 'disciplines', target: c => c.rules.weekly.varietyGoal, label: t => `Train ${t} different disciplines`, eligible: c => c.recentDisciplines.size >= 2 },
  // Rest days count only after a session in that week, and only for people training regularly.
  { key: 'w_rest', counter: 'restDays', target: c => (c.rules.weekly.adaptive && avg(c.previousSessions) > 5 ? 1 : c.rules.weekly.restDayGoal), label: t => `Train, and take ${t} full rest day${t === 1 ? '' : 's'}`, eligible: c => c.sessionGoal >= 3 && c.previousSessions.reduce((a, b) => a + b, 0) >= 8 },
  { key: 'w_clears', counter: 'clears', target: c => c.rules.weekly.clearsGoal, label: t => `Clear all daily quests on ${t} days`, eligible: c => (c.previousDailyQuests ?? 0) >= (c.rules.weekly.adaptive ? 40 : 7) },
  { key: 'w_steps', counter: 'stepDays', target: c => (c.rules.weekly.adaptive ? clamp(Math.round((c.previousStepDays ?? 0) / 4) + 1, 2, 6) : c.rules.weekly.stepDaysGoal), label: t => `Hit your step goal on ${t} days`, eligible: c => (c.previousStepDays ?? 0) >= 3 },
  { key: 'w_pr', counter: 'prs', target: () => 1, label: () => 'Set a personal record', eligible: c => c.recentDisciplines.has('strength') },
  { key: 'w_cardio', counter: 'cardioMinutes', target: c => c.rules.weekly.cardioMinutesGoal, label: t => `Log ${t} minutes of cardio`, eligible: c => c.recentDisciplines.has('cardio') },
  { key: 'w_climb', counter: 'hardClimbAttempts', target: c => c.rules.weekly.hardClimbAttemptsGoal, label: t => `${t} attempts at or near your max grade`, eligible: c => c.recentDisciplines.has('climbing') },
  {
    key: 'w_beat', counter: 'sessions',
    target: c => Math.max(c.sessionGoal + 1, Math.round(avg(c.previousSessions))),
    label: t => `Beat your recent weeks: ${t} sessions`,
    // Only for someone already averaging at least their goal: a stretch, not a guilt trip.
    eligible: c => !c.rules.weekly.adaptive && c.previousSessions.length === 4 && avg(c.previousSessions) >= c.sessionGoal,
  },
  // Pool 2: ways to round a week out inside the sessions you were going to do, never extra ones.
  // One planned day may slip.
  { key: 'w_plan', counter: 'plannedDays', target: c => Math.max(2, (c.plannedDays ?? 0) - 1), label: t => `Train on ${t} of your planned days`, eligible: c => pool2(c) && (c.plannedDays ?? 0) >= 2 },
  { key: 'w_core', counter: 'coreSets', target: () => 6, label: t => `Do ${t} sets for your core`, eligible: c => pool2(c) && c.recentDisciplines.has('strength') },
  { key: 'w_balance', counter: 'muscleGroups', target: () => 5, label: () => 'Train chest, back, shoulders, legs and core', eligible: c => pool2(c) && c.recentDisciplines.has('strength') },
  { key: 'w_newsends', counter: 'newSends', target: () => 5, label: t => `Send ${t} new boulder problems`, eligible: c => pool2(c) && c.recentDisciplines.has('climbing') },
  { key: 'w_grades', counter: 'climbGrades', target: () => 4, label: t => `Send boulders at ${t} different grades`, eligible: c => pool2(c) && c.recentDisciplines.has('climbing') },
]

export function assignWeeklyQuests(userId: string, c: WeekContext): AssignedQuest[] {
  const eligible = POOL.filter(d => !d.eligible || d.eligible(c))
  const rng = seededRng(`${userId}:weekly:${c.week}`)
  // Adaptive weeks draw each quest from its own seed, so a late-logged session that makes one more
  // quest eligible cannot reshuffle the others.
  const order = eligible.map(d => ({ d, k: c.rules.weekly.adaptive ? seededRng(`${userId}:weekly:${c.week}:${d.key}`)() : rng() })).sort((a, b) => a.k - b.k).map(x => x.d)
  const picked = [FIXED, ...order.slice(0, c.rules.weekly.rotating)]
  return picked.map(d => { const target = Math.max(1, d.target(c)); return { key: d.key, counter: d.counter, target, label: d.label(target) } })
}

export const WEEKLY_POOL_KEYS: readonly WeeklyQuestKey[] = [FIXED.key, ...POOL.map(d => d.key)]
