import { gradeNumber, normalizeName } from './classify'
import { rulesFor } from './rules'
import type { GameInput, GameSession, GameSet } from './types'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const validDate = (d: unknown): d is string => typeof d === 'string' && DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))
const finite = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) ? n : null)

/** The game is a reward system, so it only trusts plausible data. This drops or neutralizes rows
 *  that would crash the engine or pay out for typos, WITHOUT touching the training data itself:
 *  - malformed dates, and anything dated after today (future typos are rewarded on their date);
 *  - dates before 1990 (typo years would otherwise make the replay walk centuries);
 *  - implausible numbers (rules.plausible): such a set or row is ignored, never clamped up;
 *  - negative numbers become 0; exercise names are normalized (case, spacing, unicode dashes);
 *  - duplicate session ids keep the first;
 *  - climbing grades are parsed tolerantly (v5, V5+, VB, Font) into a V number. */
export function sanitizeInput(input: GameInput): GameInput {
  const p = rulesFor(input.today).plausible
  const inRange = (d: string) => d >= '1990-01-01' && d <= input.today
  const seen = new Set<string>()
  const sessions: GameSession[] = []
  for (const s of input.sessions) {
    if (!s || typeof s.id !== 'string' || seen.has(s.id) || !validDate(s.date) || !inRange(s.date)) continue
    seen.add(s.id)
    const bw = finite(s.bodyWeight)
    sessions.push({
      ...s,
      at: typeof s.at === 'string' && !Number.isNaN(Date.parse(s.at)) ? s.at : `${s.date}T12:00:00.000Z`,
      bodyWeight: bw != null && bw >= p.minBodyWeight && bw <= p.maxBodyWeight ? bw : null,
      durationMinutes: (() => { const m = finite(s.durationMinutes); return m != null && m > 0 && m <= p.maxMinutes ? m : null })(),
    })
  }
  const sets: GameSet[] = []
  for (const x of input.sets) {
    if (!x || !seen.has(x.sessionId)) continue
    const w = finite(x.weight), r = finite(x.reps), d = finite(x.durationSeconds)
    if ((w != null && w > p.maxWeight) || (r != null && r > p.maxReps) || (d != null && d > p.maxHoldSeconds)) continue
    sets.push({
      ...x,
      exerciseName: normalizeName(typeof x.exerciseName === 'string' ? x.exerciseName : ''),
      weight: w == null ? null : Math.max(0, w),
      reps: r == null ? null : Math.max(0, Math.floor(r)),
      durationSeconds: d == null ? null : Math.max(0, d),
      isWarmup: x.isWarmup === true,
    })
  }
  const climbs = input.climbs.flatMap(c => {
    if (!c || !seen.has(c.sessionId)) return []
    const n = gradeNumber(c.grade)
    if (n == null || n > p.maxGrade) return []
    const count = Math.max(0, Math.floor(finite(c.count) ?? 0))
    const attempts = Math.max(count, Math.floor(finite(c.attempts) ?? 0))
    const rc = finite(c.repeatCount), ra = finite(c.repeatAttempts)
    return [{
      ...c, grade: `V${n}`, count, attempts,
      repeatCount: rc == null || ra == null ? null : Math.min(count, Math.max(0, Math.floor(rc))),
      repeatAttempts: rc == null || ra == null ? null : Math.min(attempts, Math.max(0, Math.floor(ra))),
    }]
  })
  const cardio = input.cardio.flatMap(c => {
    if (!c || !seen.has(c.sessionId)) return []
    const km = finite(c.distanceKm), min = finite(c.durationMinutes)
    if ((km != null && km > p.maxKm) || (min != null && min > p.maxMinutes)) return []
    return [{ ...c, activity: typeof c.activity === 'string' ? c.activity : 'Cardio', distanceKm: km == null ? null : Math.max(0, km), durationMinutes: min == null ? null : Math.max(0, min) }]
  })
  const seededPrs = input.seededPrs.flatMap(pr => {
    if (!pr || !validDate(pr.date) || !inRange(pr.date)) return []
    const v = finite(pr.value)
    if (v == null || v < 0) return []
    if (pr.kind === 'max_v_grade' ? v > p.maxGrade : v > p.maxWeight * 1.4) return []
    const w = finite(pr.weight), r = finite(pr.reps)
    if ((w != null && w > p.maxWeight) || (r != null && r > p.maxReps)) return []
    return [{ ...pr, exerciseName: normalizeName(pr.exerciseName ?? ''), value: v, weight: w, reps: r }]
  })
  const checkins = input.checkins.flatMap(c => {
    if (!c || !validDate(c.date) || !inRange(c.date)) return []
    const steps = finite(c.steps), bw = finite(c.bodyWeight)
    return [{
      date: c.date,
      steps: steps != null && steps >= 0 && steps <= 200_000 ? steps : null,
      bodyWeight: bw != null && bw >= p.minBodyWeight && bw <= p.maxBodyWeight ? bw : null,
    }]
  })
  const questCompletions = input.questCompletions.filter(q => q && validDate(q.date) && inRange(q.date) && typeof q.at === 'string')
  return { ...input, sessions, sets, climbs, cardio, seededPrs, checkins, questCompletions }
}
