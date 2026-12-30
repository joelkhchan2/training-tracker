import { cardioSeconds, type CardioTime } from '../domain'

export interface CardioRecord {
  activity: string
  bestDistanceKm: number // 0 = none
  /** The longest time, as recorded (exact or whole minutes). Null = none. */
  longest: CardioTime | null
  /** The fastest seconds per kilometre. Null = no activity with both a time and a distance. */
  bestPaceSeconds: number | null
}

export interface LiveCardioRow extends CardioTime {
  activity: string
  distanceKm: number | null
}

/** Pure: per-activity cardio records from every logged activity. Each field is on its own: an activity
 *  with only a time still has a longest time and no distance or pace. Sorted by distance, longest first. */
export function buildCardioRecords(rows: LiveCardioRow[]): CardioRecord[] {
  const acc = new Map<string, CardioRecord>()
  for (const r of rows) {
    if (!r.activity) continue
    const a = acc.get(r.activity) ?? { activity: r.activity, bestDistanceKm: 0, longest: null, bestPaceSeconds: null }
    acc.set(r.activity, a)
    const km = r.distanceKm ?? 0
    const seconds = cardioSeconds(r) ?? 0
    if (km > a.bestDistanceKm) a.bestDistanceKm = km
    if (seconds > ((a.longest && cardioSeconds(a.longest)) || 0)) a.longest = { durationMinutes: r.durationMinutes, durationSeconds: r.durationSeconds }
    // A missing time must not win as a 0:00 pace.
    if (km > 0 && seconds > 0 && (a.bestPaceSeconds == null || seconds / km < a.bestPaceSeconds)) a.bestPaceSeconds = seconds / km
  }
  return [...acc.values()]
    .filter(a => a.bestDistanceKm > 0 || a.longest)
    .sort((x, y) => y.bestDistanceKm - x.bestDistanceKm)
}
