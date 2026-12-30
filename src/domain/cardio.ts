/** How long a cardio activity took. `durationSeconds` is the exact time; null/absent means only whole
 *  minutes are known (rows saved before seconds were recorded), so never read it as zero. */
export interface CardioTime {
  durationMinutes: number | null | undefined
  durationSeconds?: number | null
}

/** Total seconds of an activity, from the exact time when there is one. Null when no time is recorded. */
export function cardioSeconds({ durationMinutes, durationSeconds }: CardioTime): number | null {
  if (durationSeconds != null) return durationSeconds
  return durationMinutes == null ? null : durationMinutes * 60
}

const two = (n: number) => String(n).padStart(2, '0')

/** "27:52", or "1:05:30" from an hour up. A row that only knows whole minutes stays "28 min": showing
 *  28:00 would claim a precision nobody entered. Null when no time is recorded. */
export function formatCardioTime(time: CardioTime): string | null {
  if (time.durationSeconds == null) return time.durationMinutes ? `${time.durationMinutes} min` : null
  const s = Math.max(0, Math.round(time.durationSeconds))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/** Pace as "m:ss" per kilometre, rounded to whole seconds. Null without a time and a distance. */
export function formatPace(seconds: number | null | undefined, distanceKm: number | null | undefined): string | null {
  if (!seconds || distanceKm == null || distanceKm <= 0) return null
  const perKm = Math.round(seconds / distanceKm)
  return `${Math.floor(perKm / 60)}:${two(perKm % 60)}`
}
