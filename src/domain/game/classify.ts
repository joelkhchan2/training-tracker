/** Name-based classification of exercises and cardio activities for achievements and stats. */

export type LiftKey = 'squat' | 'bench' | 'deadlift' | 'ohp'
export type BodyweightKey = 'pushups' | 'pullups' | 'chinups' | 'dips'
export type HoldKey = 'plank' | 'deadhang' | 'frontlever' | 'lsit' | 'handstand'
export type CardioClass = 'run' | 'swim' | 'row' | 'bike' | 'walk' | 'hike' | 'other'

const norm = (s: string) => s.toLowerCase().trim()

export function liftKey(name: string): LiftKey | null {
  const n = norm(name)
  if (/\bsquat\b/.test(n) && !/(split|goblet|machine|hack|smith|jump|pistol|bulgarian|sissy|wall|air|front|overhead|box|zercher|belt|press)/.test(n)) return 'squat'
  if (/bench press/.test(n) && !/(dumbbell|incline|decline|machine|close|smith|floor|db\b)/.test(n)) return 'bench'
  if (/deadlift/.test(n) && !/(romanian|rdl|stiff|single|trap|hex|dumbbell|kettlebell|machine)/.test(n)) return 'deadlift'
  // Conservative: a bare "Shoulder Press" is often dumbbells or a machine, so only clearly barbell
  // overhead pressing counts toward the barbell OHP standard.
  if (/^(barbell |standing )?(overhead|military) press$|^ohp$|^barbell (standing )?shoulder press$/.test(n)) return 'ohp'
  return null
}

export function bodyweightKey(name: string): BodyweightKey | null {
  const n = norm(name)
  if (/chin-?\s?ups?/.test(n)) return 'chinups'
  if (/pull-?\s?ups?/.test(n) && !/(scapular|band|assisted|negative|machine)/.test(n)) return 'pullups'
  if (/push-?\s?ups?/.test(n) && !/(knee|wall)/.test(n)) return 'pushups'
  if (/\bdips?\b/.test(n) && !/(machine|assisted)/.test(n)) return 'dips'
  return null
}

export function holdKey(name: string): HoldKey | null {
  const n = norm(name)
  if (/plank/.test(n)) return 'plank'
  if (/dead\s?-?hang/.test(n)) return 'deadhang'
  if (/front lever/.test(n)) return 'frontlever'
  if (/l-?\s?sit/.test(n)) return 'lsit'
  if (/handstand/.test(n)) return 'handstand'
  return null
}

export function cardioClass(activity: string): CardioClass {
  const n = norm(activity)
  if (/swim/.test(n)) return 'swim'
  if (/row|erg/.test(n)) return 'row'
  if (/bike|cycl|spin|peloton/.test(n)) return 'bike'
  if (/hike|hiking/.test(n)) return 'hike'
  if (/walk/.test(n)) return 'walk'
  if (/run|jog|treadmill|beep|shuttle|sprint|\b5k\b|\b10k\b/.test(n)) return 'run'
  return 'other'
}
