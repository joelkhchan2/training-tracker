import { newProblemShare, parseVGrade } from './climbing'

export interface ClimbRow { date: string; grade: string; count: number; attempts: number; repeatCount: number | null; repeatAttempts: number | null }

export interface GradeProgress {
  grade: number
  sends: number
  attempts: number
  /** Sends / attempts over the window, or null with no attempts. */
  rate: number | null
  /** Sends in the window of the same length just before. */
  previousSends: number
}

/** Sends and send rate per grade over the last `days`, hardest first, next to the period before.
 *  Counts new problems only where the split was recorded (repeats inflate the rate); older rows have
 *  no split, so their totals are used. `mixed` says whether that happened. */
export function climbingProgress(rows: ClimbRow[], today: string, days = 90): { grades: GradeProgress[]; mixed: boolean } {
  const cut = shift(today, -days), before = shift(today, -2 * days)
  const by = new Map<number, GradeProgress>()
  let mixed = false
  for (const r of rows) {
    const g = parseVGrade(r.grade)
    if (g == null || r.date <= before || r.date > today) continue
    const fresh = newProblemShare(r)
    const sends = fresh ? fresh.sends : r.count, attempts = fresh ? fresh.attempts : r.attempts
    const e = by.get(g) ?? { grade: g, sends: 0, attempts: 0, rate: null, previousSends: 0 }
    if (r.date > cut) { e.sends += sends; e.attempts += attempts; if (!fresh) mixed = true } else e.previousSends += sends
    by.set(g, e)
  }
  const grades = [...by.values()].filter(e => e.attempts > 0 || e.previousSends > 0)
    .map(e => ({ ...e, rate: e.attempts > 0 ? e.sends / e.attempts : null }))
    .sort((a, b) => b.grade - a.grade)
  return { grades, mixed }
}

export interface GradeMilestone { grade: number; firstSent: string; sends: number }

/** Every grade sent, hardest first: the day it was first sent and how many sends since. */
export function gradeMilestones(rows: ClimbRow[], today: string): GradeMilestone[] {
  const by = new Map<number, GradeMilestone>()
  for (const r of rows) {
    const g = parseVGrade(r.grade)
    if (g == null || r.count <= 0 || r.date > today) continue
    const e = by.get(g) ?? { grade: g, firstSent: r.date, sends: 0 }
    e.sends += r.count
    if (r.date < e.firstSent) e.firstSent = r.date
    by.set(g, e)
  }
  return [...by.values()].sort((a, b) => b.grade - a.grade)
}

export interface MonthSends { month: string; /** Sends at the hardest grade, and at the one below it. */ top: number; second: number; sessions: number }

/** Sends per month at the two hardest grades sent, for the last `months` months (empty ones included). */
export function hardSendsByMonth(rows: ClimbRow[], today: string, months = 8): { grade: number; months: MonthSends[] } | null {
  const grade = gradeMilestones(rows, today)[0]?.grade
  if (grade == null) return null
  const list: MonthSends[] = []
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1
  for (let i = months - 1; i >= 0; i--) {
    const month = new Date(Date.UTC(y, m - i, 1)).toISOString().slice(0, 7)
    const mine = rows.filter(r => r.date.slice(0, 7) === month && r.date <= today)
    const at = (g: number) => mine.filter(r => parseVGrade(r.grade) === g).reduce((n, r) => n + r.count, 0)
    list.push({ month, top: at(grade), second: at(grade - 1), sessions: new Set(mine.map(r => r.date)).size })
  }
  while (list.length > 1 && list[0].sessions === 0) list.shift()
  return { grade, months: list }
}

function shift(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}
