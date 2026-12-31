/** The kinds of cardio offered as buttons. "Other" asks for a name. The game groups activities by name
 *  (`cardioClass`), so a new entry here should be a word it knows, or it counts as "other". */
export const ACTIVITIES = ['Run', 'Walk', 'Bike', 'Swim', 'Row', 'Hike', 'Elliptical', 'Stairs', 'Other'] as const

/** What the shared cardio fields edit. */
export interface CardioForm {
  choice: string
  custom: string
  seconds: number
  /** Kilometres, whatever unit the field shows. */
  distance: number
}

export const NEW_CARDIO: CardioForm = { choice: 'Run', custom: '', seconds: 30 * 60, distance: 0 }

/** The form for an activity that is already saved. A name that is not on the list opens as "Other". */
export function cardioFormFor(activity: string, seconds: number | null, distanceKm: number | null): CardioForm {
  const listed = activity !== 'Other' && (ACTIVITIES as readonly string[]).includes(activity)
  return { choice: listed ? activity : 'Other', custom: listed ? '' : activity, seconds: seconds ?? 0, distance: distanceKm ?? 0 }
}

export const activityName = (f: CardioForm) => (f.choice === 'Other' ? f.custom.trim() : f.choice)

/** Named, and within the limits of a day and 500 km. Whether a time is required is up to the caller. */
export const isCardioFormValid = (f: CardioForm) => activityName(f).length > 0 && f.seconds >= 0 && f.seconds <= 86_400 && f.distance >= 0 && f.distance <= 500
