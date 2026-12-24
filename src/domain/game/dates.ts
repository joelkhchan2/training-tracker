// Calendar helpers on YYYY-MM-DD strings, computed in UTC so they are timezone-stable.
const parse = (d: string) => new Date(`${d}T00:00:00Z`)
const key = (d: Date) => d.toISOString().slice(0, 10)

export function addDays(date: string, n: number): string {
  const d = parse(date)
  d.setUTCDate(d.getUTCDate() + n)
  return key(d)
}

/** Monday of the week containing `date`. */
export function weekStart(date: string): string {
  const dow = parse(date).getUTCDay() // 0 = Sun
  return addDays(date, dow === 0 ? -6 : 1 - dow)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000)
}

export function weeksBetween(a: string, b: string): number {
  return Math.round(daysBetween(weekStart(a), weekStart(b)) / 7)
}

export function dateOf(iso: string): string { return iso.slice(0, 10) }

export function isFriday13(date: string): boolean {
  const d = parse(date)
  return d.getUTCDay() === 5 && d.getUTCDate() === 13
}
