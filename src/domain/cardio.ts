import { cardioClass, type CardioClass } from './game/classify'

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

/** How a sport is usually measured. Distances are stored in kilometres whatever is shown. */
interface CardioUnits {
  /** What a distance is entered and shown in, and one tap of the + button, in that unit. */
  distance: 'km' | 'm'
  step: number
  /** Time per this many metres, or null for a speed in km/h. */
  paceMeters: number | null
}

const ON_FOOT: CardioUnits = { distance: 'km', step: 0.1, paceMeters: 1000 }
const UNITS: Partial<Record<CardioClass, CardioUnits>> = {
  swim: { distance: 'm', step: 50, paceMeters: 100 },
  row: { distance: 'm', step: 100, paceMeters: 500 },
  bike: { distance: 'km', step: 1, paceMeters: null },
}

/** The units for an activity, by name, so "Rowing" and "BikeErg" get the ones of their sport. */
export const cardioUnits = (activity: string): CardioUnits => UNITS[cardioClass(activity)] ?? ON_FOOT

/** Kilometres as the number shown for an activity, and back. */
export const toShownDistance = (activity: string, km: number): number =>
  cardioUnits(activity).distance === 'm' ? Math.round(km * 1000) : km
export const fromShownDistance = (activity: string, shown: number): number =>
  cardioUnits(activity).distance === 'm' ? shown / 1000 : shown

/** "5.2 km", or "1,500 m" for a swim or a row. Null without a distance. */
export function formatDistance(activity: string, distanceKm: number | null | undefined): string | null {
  if (distanceKm == null) return null
  const { distance } = cardioUnits(activity)
  return distance === 'm' ? `${toShownDistance(activity, distanceKm).toLocaleString('en-US')} m` : `${Number(distanceKm.toFixed(2))} km`
}

/** How fast, the way the sport says it: "5:34 /km", "1:45 /100 m" (swim), "2:05 /500 m" (row) or
 *  "28.4 km/h" (bike). Null without a time and a distance. */
export function formatPace(activity: string, seconds: number | null | undefined, distanceKm: number | null | undefined): string | null {
  if (!seconds || distanceKm == null || distanceKm <= 0) return null
  const { paceMeters } = cardioUnits(activity)
  if (paceMeters == null) return `${(distanceKm / (seconds / 3600)).toFixed(1)} km/h`
  const s = Math.round((seconds / (distanceKm * 1000)) * paceMeters)
  return `${Math.floor(s / 60)}:${two(s % 60)} ${paceMeters === 1000 ? '/km' : `/${paceMeters} m`}`
}
