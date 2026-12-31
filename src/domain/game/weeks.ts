import { addDays, daysBetween, weekStart } from './dates'
import type { QuestTargetEntry, WeekStartDay } from './types'

/** Weekdays are numbered from Monday (0) to Sunday (6) everywhere, whatever day the week starts on. */
export const PLAN_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

export const weekdayOf = (date: string): number => daysBetween(weekStart(date), date)

const DAY_INDEX: Record<WeekStartDay, number> = { monday: 0, sunday: 6 }
export const DEFAULT_WEEK_START: WeekStartDay = 'monday'

/** The latest date on or before `date` that falls on `day`. */
const lastOn = (date: string, day: WeekStartDay) => addDays(date, -((weekdayOf(date) - DAY_INDEX[day] + 7) % 7))

/** The calendar week (seven days) that `date` falls in when weeks start on `day`. */
export function calendarWeek(date: string, day: WeekStartDay): string[] {
  const first = lastOn(date, day)
  return Array.from({ length: 7 }, (_, i) => addDays(first, i))
}

/** The weeks that goals, streaks, weekly quests and wagers count in. A week is named by its first day. */
export interface WeekCalendar {
  /** First day of the week `date` belongs to. */
  start: (date: string) => string
  /** The week `n` weeks after (or, negative, before) the week that starts on `week`. */
  shift: (week: string, n: number) => string
  /** Last day of the week that starts on `week`. */
  end: (week: string) => string
  /** Whole weeks from the week of `a` to the week of `b`. */
  between: (a: string, b: string) => number
  /** The date that decides which ruleset a week uses: its Monday. Rulesets for whole weeks start on a
   *  Monday, so every week start gets the same rules for (nearly) the same days. */
  rulesDate: (week: string) => string
}

/** The user can change the day the week starts on. Weeks already counted keep their days, because chests,
 *  wagers and streaks are tied to them: a change applies from a date (a first day of the new kind), and
 *  the week before that date is a day shorter or longer. */
export function weekCalendar(log: readonly QuestTargetEntry[]): WeekCalendar {
  const changes: { from: string; day: WeekStartDay }[] = []
  let day = DEFAULT_WEEK_START
  for (const e of [...log].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))) {
    // A date that is not a first day of the new kind cannot come from the app: ignore it.
    if (!e.weekStart || e.weekStart === day || weekdayOf(e.from) !== DAY_INDEX[e.weekStart]) continue
    day = e.weekStart
    changes.push({ from: e.from, day })
  }
  const find = (date: string): string => {
    if (changes.length === 0) return weekStart(date)
    const next = changes.findIndex(c => c.from > date)
    const cur = changes[(next < 0 ? changes.length : next) - 1]
    const first = lastOn(date, cur?.day ?? DEFAULT_WEEK_START)
    // A day or two left over before the change belongs to the week before it.
    const leftover = next >= 0 && daysBetween(first, changes[next].from) < 4 && first !== cur?.from
    return leftover ? addDays(first, -7) : first
  }
  // A replay asks for the same few thousand dates many times over.
  const known = new Map<string, string>()
  const start = (date: string): string => {
    let week = known.get(date)
    if (week === undefined) known.set(date, week = find(date))
    return week
  }
  // Weeks are 6 to 8 days long and drift by at most one day, so the middle of a week finds it.
  const shift = (week: string, n: number) => start(addDays(week, 7 * n + 3))
  return {
    start,
    shift,
    end: week => addDays(shift(week, 1), -1),
    between: (a, b) => Math.round(daysBetween(start(a), start(b)) / 7),
    rulesDate: week => (weekdayOf(week) === 0 ? week : addDays(week, 7 - weekdayOf(week))),
  }
}

/** The day the user has chosen, including a change that has yet to start counting. */
export function chosenWeekStart(log: readonly QuestTargetEntry[]): WeekStartDay {
  let from = ''
  let day = DEFAULT_WEEK_START
  for (const e of log) if (e.weekStart && e.from >= from) { from = e.from; day = e.weekStart }
  return day
}

/** When a change made today starts to count: the next first day of the new kind that leaves the week
 *  under way at least 6 days long. */
export function weekStartChangeDate(log: readonly QuestTargetEntry[], today: string, day: WeekStartDay): string {
  // Changing your mind before the last change started counting replaces it.
  const pending = log.find(e => e.weekStart && e.from > today)
  if (pending) return pending.from
  const current = weekCalendar(log).start(today)
  let from = addDays(lastOn(today, day), 7)
  while (daysBetween(current, from) < 6) from = addDays(from, 7)
  return from
}
