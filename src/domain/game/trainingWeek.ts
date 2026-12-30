import { addDays } from './dates'
import type { TrainingPlan, WeekStartDay } from './types'
import { calendarWeek, weekdayOf, type WeekCalendar } from './weeks'

/** The training week as the calendar shows it: which days you trained, which you planned, and how often
 *  you reach your goal. Facts from the log only, so it works with the game switched off. */

export interface WeekDay { date: string; trained: boolean; planned: boolean; backup: boolean }
export interface PastWeek { week: string; sessions: number; goal: number }

export interface TrainingWeek {
  /** The day the user's weeks start on. */
  startDay: WeekStartDay
  /** The seven days of the current week, from that day on. */
  days: WeekDay[]
  /** First and last day of the week being counted, and the first day of the next one. The same days as
   *  `days`, except in the week the start day is changed. */
  counted: { from: string; to: string; next: string }
  plan: TrainingPlan | null
  /** The plan from tomorrow on, when it differs (what the form edits). */
  nextPlan: TrainingPlan | null
  /** Up to 8 finished weeks, oldest first, from the first week with a session. */
  recent: PastWeek[]
  /** The weekdays you have trained on most in the last 8 weeks, as many as your goal. */
  usual: number[]
}

export function buildTrainingWeek(p: {
  today: string
  weeks: WeekCalendar
  startDay: WeekStartDay
  sessionDates: ReadonlySet<string>
  /** Sessions that count towards the goal in a week. */
  sessionsIn: (week: string) => number
  goalFor: (week: string) => number
  planFor: (date: string) => TrainingPlan | null
}): TrainingWeek {
  const { today, sessionDates, weeks, startDay } = p
  const week = weeks.start(today)
  const days = calendarWeek(today, startDay).map(date => {
    const i = weekdayOf(date)
    const plan = p.planFor(date)
    return { date, trained: sessionDates.has(date), planned: !!plan?.days.includes(i), backup: plan?.backup === i }
  })
  let first = ''
  for (const d of sessionDates) if (d <= today && (!first || d < first)) first = d
  const recent: PastWeek[] = []
  for (let k = 8; k >= 1; k--) {
    const w = weeks.shift(week, -k)
    if (first && w >= weeks.start(first)) recent.push({ week: w, sessions: p.sessionsIn(w), goal: p.goalFor(w) })
  }
  const counts = [0, 0, 0, 0, 0, 0, 0]
  const from = addDays(today, -56)
  for (const d of sessionDates) if (d > from && d <= today) counts[weekdayOf(d)]++
  const usual = counts.map((n, i) => ({ n, i })).filter(x => x.n >= 2).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, p.goalFor(week)).map(x => x.i).sort((a, b) => a - b)
  return { startDay, days, counted: { from: week, to: weeks.end(week), next: weeks.shift(week, 1) }, plan: nonEmpty(p.planFor(today)), nextPlan: nonEmpty(p.planFor(addDays(today, 1))), recent, usual }
}

const nonEmpty = (p: TrainingPlan | null) => (p && p.days.length > 0 ? p : null)

/** The planned day this session makes up for: the latest one missed in the `within` days before, with no
 *  training since. */
export function missedBefore(date: string, within: number, sessionDates: ReadonlySet<string>, planFor: (date: string) => TrainingPlan | null): string | null {
  for (let k = 1; k <= within; k++) {
    const d = addDays(date, -k)
    if (sessionDates.has(d)) return null
    if (planFor(d)?.days.includes(weekdayOf(d))) return d
  }
  return null
}

export type DayStatus =
  | { kind: 'trained'; next: number | null }
  | { kind: 'planned' }
  /** A planned day passed without training. `backup`: today is the backup day; `next`: what comes next. */
  | { kind: 'missed'; day: number; backup: number | null; next: number | null }
  | { kind: 'rest'; next: number | null }
  | { kind: 'noPlan' }

/** What today is, for the line under the week. A missed day matters only until you train again.
 *  Days in the result are weekdays (0 = Monday). */
export function dayStatus(w: TrainingWeek, today: string): DayStatus {
  const i = w.days.findIndex(d => d.date === today)
  const weekday = (k: number) => (k >= 0 ? weekdayOf(w.days[k].date) : null)
  const first = weekdayOf(w.days[0].date)
  const nextWeek = [...(w.nextPlan?.days ?? [])].sort((a, b) => (a - first + 7) % 7 - (b - first + 7) % 7)
  const upcoming = weekday(w.days.findIndex((d, k) => k > i && d.planned)) ?? nextWeek[0] ?? null
  if (w.days[i]?.trained) return { kind: 'trained', next: w.plan || w.nextPlan ? upcoming : null }
  if (w.days[i]?.planned) return { kind: 'planned' }
  for (let k = i - 1; k >= 0 && !w.days[k].trained; k--) {
    if (w.days[k].planned) return { kind: 'missed', day: weekdayOf(w.days[k].date), backup: weekday(w.days.findIndex((d, x) => x >= i && d.backup)), next: upcoming }
  }
  return w.plan || w.nextPlan ? { kind: 'rest', next: upcoming } : { kind: 'noPlan' }
}
