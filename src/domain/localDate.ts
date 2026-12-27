/** Local-calendar YYYY-MM-DD. `toISOString().slice(0, 10)` would report the UTC date, which flips
 *  to "tomorrow" for anyone logging late at night in a timezone behind UTC. */
export function localDateString(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** A date a session may be logged on: a real calendar date, not in the future, not a typo year. */
export function isLoggableDate(date: string, today: string = localDateString()): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && date >= '1990-01-01' && date <= today
}

/** 'Mon, Dec 28', with the year added when it is not this one. Falls back to the raw text. */
export function formatDay(date: string, today: string = localDateString()): string {
  const d = new Date(`${date}T12:00:00`)
  if (Number.isNaN(d.getTime())) return date
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) })
}
