import { climbingProgress, type ClimbRow, type GradeMilestone } from './climbingProgress'
import { mainLifts, TREND_DAYS, type ExerciseProgress, type GroupVolume, type Measure, type SessionRecord, type WeightPoint } from './exerciseProgress'

/** Where someone stands, worked out from their log. Facts only, no wording: the UI words them in the
 *  unit chosen. Nothing here may name a person's lifts, grades or numbers. */
export type Tone = 'up' | 'level' | 'down' | 'note'
export type Insight = { tone: Tone; area: 'climbing' | 'strength' | 'volume' | 'body' } & (
  | { kind: 'idle'; days: number }
  | { kind: 'topGrade'; grade: number; sends: number; previous: number }
  | { kind: 'project'; grade: number; attempts: number }
  | { kind: 'bests'; count: number; names: string[] }
  | { kind: 'lift'; key: string; name: string; measure: Measure; from: number; to: number }
  | { kind: 'untrained'; key: string; name: string; lastDate: string }
  | { kind: 'volume'; group: string; from: number; to: number }
  | { kind: 'weighIn'; date: string }
)

export interface InsightInput {
  today: string
  /** Latest session of any kind. */
  lastSession: string | null
  exercises: ExerciseProgress[]
  records: Map<string, SessionRecord[]>
  climbs: ClimbRow[]
  grades: GradeMilestone[]
  weeklySets: GroupVolume[]
  bodyWeights: WeightPoint[]
}

const IDLE_DAYS = 10, BESTS_DAYS = 28, WEIGH_IN_DAYS = 42
const UP = 0.015, DOWN = -0.03, VOLUME_CHANGE = 0.3, VOLUME_MIN = 1.5
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000)

/** The lifts to follow: the big barbell lifts and pull-ups while they are trained, then whatever else
 *  has been trained most in the last 8 weeks. Changes by itself when the training does. */
export function followedLifts(all: ExerciseProgress[], today: string): { main: ExerciseProgress[]; also: ExerciseProgress[] } {
  const known = mainLifts(all)
  const current = known.filter(e => daysBetween(e.lastDate, today) < 2 * TREND_DAYS)
  const main = current.length > 0 ? current : known
  const lately = (e: ExerciseProgress) => e.sessions.filter(s => daysBetween(s.date, today) < TREND_DAYS).length
  const also = all.filter(e => !main.includes(e)).map(e => ({ e, n: lately(e) })).filter(x => x.n >= 3)
    .sort((a, b) => b.n - a.n || b.e.sessionCount - a.e.sessionCount || (a.e.key < b.e.key ? -1 : 1)).slice(0, 4).map(x => x.e)
  return { main, also }
}

export function trainingInsights(t: InsightInput): Insight[] {
  const { today } = t
  const out: Insight[] = []
  const idle = t.lastSession ? daysBetween(t.lastSession, today) : 0
  if (idle >= IDLE_DAYS) out.push({ tone: 'note', area: 'strength', kind: 'idle', days: idle })

  const recent = climbingProgress(t.climbs, today).grades
  const top = t.grades[0]?.grade
  if (top != null) {
    const g = recent.find(x => x.grade === top)
    if (g && (g.sends > 0 || g.previousSends > 0)) out.push({ tone: g.sends > g.previousSends ? 'up' : g.sends < g.previousSends ? 'down' : 'level', area: 'climbing', kind: 'topGrade', grade: top, sends: g.sends, previous: g.previousSends })
    const project = recent.filter(x => x.grade > top && x.attempts > 0).at(-1)
    if (project) out.push({ tone: 'note', area: 'climbing', kind: 'project', grade: project.grade, attempts: project.attempts })
  }

  const fresh = [...t.records.values()].flat().filter(r => daysBetween(r.point.date, today) < BESTS_DAYS)
    .sort((a, b) => (a.point.date < b.point.date ? 1 : a.point.date > b.point.date ? -1 : 0))
  const names = [...new Set(fresh.map(r => r.name))]
  if (names.length > 0) out.push({ tone: 'up', area: 'strength', kind: 'bests', count: names.length, names: names.slice(0, 3) })

  const { main, also } = followedLifts(t.exercises, today)
  const bw = t.bodyWeights.at(-1)?.weight ?? 0
  const lifts = [...main, ...also].flatMap(e => {
    if (e.recent == null || e.previous == null || (e.measure === 'load' && !e.estimates1rm)) return []
    // Added weight is judged against everything lifted, body included.
    const base = e.measure === 'added' ? e.previous + bw : e.previous
    const change = base > 0 ? (e.recent - e.previous) / base : 0
    const tone: Tone = change >= UP ? 'up' : change <= DOWN ? 'down' : 'level'
    return [{ change, main: main.includes(e), i: { tone, area: 'strength', kind: 'lift', key: e.key, name: e.name, measure: e.measure, from: e.previous, to: e.recent } as Insight }]
  })
  const order: Record<Tone, number> = { up: 0, down: 1, level: 2, note: 3 }
  // Accessories are only worth a line when they move.
  out.push(...lifts.filter(l => l.main || l.i.tone !== 'level').sort((a, b) => order[a.i.tone] - order[b.i.tone] || Math.abs(b.change) - Math.abs(a.change)).map(l => l.i))
  for (const e of main) {
    if (e.recent == null) out.push({ tone: 'note', area: 'strength', kind: 'untrained', key: e.key, name: e.name, lastDate: e.lastDate })
  }

  if (t.weeklySets.some(g => g.perWeek > 0)) {
    out.push(...t.weeklySets.filter(g => g.group !== 'Other').flatMap((g): (Insight & { by: number })[] => {
      const d = g.perWeek - g.previousPerWeek
      if (g.perWeek === 0 && g.previousPerWeek > 0) return [{ tone: 'down', area: 'volume', kind: 'volume', group: g.group, from: g.previousPerWeek, to: 0, by: d }]
      if (Math.abs(d) < VOLUME_MIN || Math.abs(d) < VOLUME_CHANGE * g.previousPerWeek) return []
      return [{ tone: d > 0 ? 'up' : 'down', area: 'volume', kind: 'volume', group: g.group, from: g.previousPerWeek, to: g.perWeek, by: d }]
    }).sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).map(({ by: _, ...i }) => i as Insight))
  }

  const weighed = t.bodyWeights.at(-1)
  if (weighed && daysBetween(weighed.date, today) >= WEIGH_IN_DAYS) out.push({ tone: 'note', area: 'body', kind: 'weighIn', date: weighed.date })
  return out
}
