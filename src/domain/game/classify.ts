/** Name-based classification of exercises and cardio activities for achievements and stats.
 *  Changing anything here re-scores all history; real names are pinned in invariants.test.ts. */

export type LiftKey = 'squat' | 'bench' | 'deadlift' | 'ohp'
export type BodyweightKey = 'pushups' | 'pullups' | 'chinups' | 'dips'
export type HoldKey = 'plank' | 'deadhang' | 'frontlever' | 'lsit' | 'handstand'
export type CardioClass = 'run' | 'swim' | 'row' | 'bike' | 'walk' | 'hike' | 'other'

/** Trimmed, single-spaced, ASCII dashes. Used for PR identity too ("Squat " == "Squat"). */
export function normalizeName(name: string): string {
  return name.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, ' ').trim()
}
const norm = (s: string) => normalizeName(s).toLowerCase()

export function liftKey(name: string): LiftKey | null {
  const n = norm(name)
  if (/\bsquats?\b/.test(n) && !/(split|goblet|machine|hack|smith|jump|pistol|bulgarian|sissy|wall|air|front|overhead|box|zercher|belt|press|cossack|hindu|shrimp)/.test(n)) return 'squat'
  if (/^(barbell )?bench(-| )?(press)?( \(barbell\)| \(paused\)|, paused| paused)?$|^bench press\b/.test(n) && !/(dumbbell|incline|decline|machine|close|smith|floor|\bdb\b|dip|pin)/.test(n)) return 'bench'
  if (/deadlift/.test(n) && !/(romanian|rdl|stiff|single|trap|hex|dumbbell|kettlebell|machine|deficit|rack pull)/.test(n)) return 'deadlift'
  // Clearly barbell overhead pressing only; a bare "Shoulder Press" is often dumbbells or a machine.
  if (/^(barbell |standing )?(overhead|military|strict) press( \(barbell\))?$|^ohp$|^barbell (standing )?shoulder press$|^overhead press \(barbell\)$/.test(n)) return 'ohp'
  return null
}

export function bodyweightKey(name: string): BodyweightKey | null {
  const n = norm(name)
  const easier = /(assist|band|negative|eccentric|machine|scap|australian|inverted|jumping|ring row)/
  if (/chin-?\s?ups?\b/.test(n)) return easier.test(n) ? null : 'chinups'
  if (/pull-?\s?ups?\b/.test(n)) return easier.test(n) ? null : 'pullups'
  if (/(push|press)-?\s?ups?\b/.test(n)) return /(knee|wall|incline|handstand|pike|hspu)/.test(n) ? null : 'pushups'
  if (/\bdips?\b/.test(n)) return /(machine|assist|bench|band)/.test(n) ? null : 'dips'
  return null
}

export function holdKey(name: string): HoldKey | null {
  const n = norm(name)
  if (/\bplank\b/.test(n)) return 'plank'
  if (/dead\s?-?hang/.test(n)) return 'deadhang'
  if (/front lever/.test(n)) return 'frontlever'
  if (/\bl-?\s?sit\b/.test(n)) return 'lsit'
  if (/handstand/.test(n) && !/push/.test(n)) return 'handstand'
  return null
}

/** Hanging leg raises (straight or bent) and toes-to-bar, judged by reps in a set. */
export function hangingCoreKey(name: string): 'legraises' | 'toestobar' | null {
  const n = norm(name)
  if (/toes?[- ]to[- ]?bars?/.test(n)) return 'toestobar'
  if (/hanging .*(leg|knee) raises?/.test(n)) return 'legraises'
  return null
}

/** A finger or bar hang with load on the harness ("Max Hang 20mm"), not a hanging leg raise. */
export function isLoadedHang(name: string): boolean {
  return /hangboard|fingerboard|\bhangs?\b/.test(norm(name))
}

export function cardioClass(activity: string): CardioClass {
  const n = norm(activity)
  if (/swim/.test(n)) return 'swim'
  // Bikes before rowing: "BikeErg" is a bike, not a rower.
  if (/bike|cycl|spin\b|spin class|peloton|zwift|gravel|\bride\b|\bmtb\b|velo/.test(n)) return 'bike'
  if (/ski\s?-?erg/.test(n)) return 'other'
  if (/\brow|rowing|rower|concept\s?2|\berg\b/.test(n)) return 'row'
  if (/hike|hiking|ruck/.test(n)) return 'hike'
  // Runs before walks: "Run/walk intervals" is a run.
  if (/run|jog|treadmill|beep|shuttle|sprint|marathon|parkrun|\b5k\b|\b10k\b|trail/.test(n)) return 'run'
  if (/walk/.test(n)) return 'walk'
  return 'other'
}

// Font (fontainebleau) boulder grades -> V scale (common conversion).
const FONT: Record<string, number> = {
  '3': 0, '4': 0, '4+': 0, '5': 1, '5+': 2, '6a': 3, '6a+': 3, '6b': 4, '6b+': 4, '6c': 5, '6c+': 5,
  '7a': 6, '7a+': 7, '7b': 8, '7b+': 8, '7c': 9, '7c+': 10, '8a': 11, '8a+': 12, '8b': 13, '8b+': 14, '8c': 15, '8c+': 16,
}

/** Tolerant grade parser for the game: "V5", "v5", "V5+", "V5-", "VB" (=0), "V0-", Font "6C+". */
export function gradeNumber(grade: unknown): number | null {
  if (typeof grade !== 'string') return null
  const g = grade.trim().toLowerCase()
  if (g === 'vb' || g === 'v-easy') return 0
  const v = /^v(\d{1,2})\s*[+-]?$/.exec(g)
  if (v) return Number(v[1])
  const f = /^(?:font\s*|f)?(\d[abc]?\+?)$/.exec(g)
  if (f && f[1] in FONT) return FONT[f[1]]
  return null
}
