import { epley1RM, round1 } from './oneRepMax'
import { hardNormalizeExerciseName } from './exerciseName'
import { bodyweightKey, liftKey, normalizeName, type LiftKey } from './game/classify'
import { muscleGroupFor } from './volume'

/** Per-exercise progress, derived from every logged set (plus imported records older than the log). */

export interface TrainingRows {
  sessions: { id: string; date: string; at?: string; discipline: string; bodyWeight: number | null }[]
  sets: { sessionId: string; exerciseName: string; weight: number | null; reps: number | null; durationSeconds: number | null; isWarmup: boolean }[]
  checkins: { date: string; bodyWeight: number | null }[]
  seededPrs: { exerciseName: string; kind: 'e1rm' | 'max_v_grade'; value: number; weight: number | null; reps: number | null; date: string }[]
}

/** What an exercise is judged by: estimated 1RM, added load on a bodyweight move (estimated 1RM of body
 *  weight + load, minus body weight), most reps at body weight, or longest hold. */
export type Measure = 'load' | 'added' | 'reps' | 'hold'

export interface SetMark { date: string; weight: number | null; reps: number | null; seconds: number | null }
export interface ProgressPoint extends SetMark { sessionId: string; value: number }
export interface RepMax { reps: number; weight: number; date: string }

export interface ExerciseProgress {
  /** Spelling variants ("Push Up", "Push-ups") share one key. */
  key: string
  name: string
  group: string
  lift: LiftKey | 'pullups' | null
  measure: Measure
  /** False when the lift is only trained above 12 reps, where a 1RM estimate means little: the value is
   *  still comparable session to session, but should not be shown as a 1RM. */
  estimates1rm: boolean
  sessionCount: number
  lastDate: string
  /** Best of each session, oldest first. */
  points: ProgressPoint[]
  /** For each point, the best of the 8 weeks up to it. Light days and deloads make single sessions jump
   *  about; this is the line that shows strength going up or down. */
  trend: number[]
  /** The best set of every session, oldest first, comparable or not. */
  sessions: (SetMark & { sessionId: string })[]
  /** Best ever, including records imported from before the log (sessionId ''). */
  best: ProgressPoint
  bestReps: SetMark | null
  bestHold: SetMark | null
  heaviest: SetMark | null
  repMaxes: RepMax[]
  /** Best of the last 8 weeks, and of the 8 weeks before. */
  recent: number | null
  previous: number | null
}

export interface SessionRecord { key: string; name: string; measure: Measure; estimates1rm: boolean; point: ProgressPoint; previous: number }

export const TREND_DAYS = 56
const REP_MAXES = [1, 3, 5, 8, 10, 12]
/** Above this, rep-max formulas overestimate badly, so longer sets count as 12. */
const MAX_ESTIMATE_REPS = 12

function shift(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

/** One key per exercise whatever its spelling: "Push-ups", "Push Up" and "Pushup" are one. */
export function exerciseKey(name: string): string {
  return hardNormalizeExerciseName(name.toLowerCase().replace(/\b(push|pull|chin|sit|press|muscle|step)[\s-]*ups?\b/g, '$1 up'))
}

export interface WeightPoint { date: string; weight: number }

/** One body weight per day, oldest first, from sessions and check-ins. */
export function bodyWeightSeries(rows: Pick<TrainingRows, 'sessions' | 'checkins'>, today: string): WeightPoint[] {
  const by = new Map<string, number>()
  for (const c of [...rows.sessions, ...rows.checkins]) {
    if (c.bodyWeight && c.bodyWeight >= 60 && c.bodyWeight <= 700 && c.date <= today) by.set(c.date, c.bodyWeight)
  }
  return [...by].map(([date, weight]) => ({ date, weight })).sort((a, b) => (a.date < b.date ? -1 : 1))
}

/** Latest known body weight on or before a date (the first known one before any record). */
export function bodyWeightAt(series: WeightPoint[], date: string): number | null {
  let w = series[0]?.weight ?? null
  for (const p of series) { if (p.date > date) break; w = p.weight }
  return w
}

interface Row extends SetMark { sessionId: string }

export function exerciseProgress(rows: TrainingRows, today: string): ExerciseProgress[] {
  const sessions = new Map(rows.sessions.filter(s => s.discipline === 'strength' && s.date <= today).map(s => [s.id, s]))
  const bw = bodyWeightSeries(rows, today)
  const byKey = new Map<string, { names: Map<string, number>; rows: Row[]; seeded: Row[] }>()
  const entry = (name: string) => {
    const key = exerciseKey(name)
    let e = byKey.get(key)
    if (!e) { e = { names: new Map(), rows: [], seeded: [] }; byKey.set(key, e) }
    return e
  }
  for (const x of rows.sets) {
    const s = sessions.get(x.sessionId)
    if (!s || x.isWarmup || (!x.reps && !x.durationSeconds)) continue
    const e = entry(x.exerciseName)
    const n = normalizeName(x.exerciseName)
    e.names.set(n, (e.names.get(n) ?? 0) + 1)
    e.rows.push({ sessionId: s.id, date: s.date, weight: x.weight || null, reps: x.reps || null, seconds: x.durationSeconds || null })
  }
  for (const p of rows.seededPrs) {
    if (p.kind !== 'e1rm' || !p.reps || p.date > today) continue
    const e = byKey.get(exerciseKey(p.exerciseName))
    if (e) e.seeded.push({ sessionId: '', date: p.date, weight: p.weight || null, reps: p.reps, seconds: null })
  }

  const cut = shift(today, -TREND_DAYS), before = shift(today, -2 * TREND_DAYS)
  const out: ExerciseProgress[] = []
  for (const [key, e] of byKey) {
    const name = [...e.names].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0]
    if (!name) continue
    const bk = bodyweightKey(name)
    const count = (f: (r: Row) => boolean) => new Set(e.rows.filter(f).map(r => r.sessionId)).size
    const total = count(() => true)
    const loaded = count(r => !!r.weight && !!r.reps)
    const held = count(r => !!r.seconds)
    const measure: Measure = held * 2 > total ? 'hold'
      : loaded > 0 && bk && bw.length > 0 ? 'added'
      : loaded * 2 >= total ? 'load' : 'reps'
    const lowRep = count(r => !!r.weight && !!r.reps && r.reps <= MAX_ESTIMATE_REPS) * 2 >= loaded
    const value = (r: Row): number | null => {
      if (measure === 'hold') return r.seconds
      if (!r.reps) return null
      if (measure === 'reps') return r.reps // with weight added it is at least this many without
      if (measure === 'added') {
        const w = bodyWeightAt(bw, r.date) as number
        return round1(epley1RM(w + (r.weight ?? 0), Math.min(r.reps, MAX_ESTIMATE_REPS)) - w)
      }
      if (!r.weight) return null
      // 15 reps prove at least what 12 do; estimates from more reps than that run too high.
      return round1(epley1RM(r.weight, lowRep ? Math.min(r.reps, MAX_ESTIMATE_REPS) : r.reps))
    }
    const points = new Map<string, ProgressPoint>()
    const tops = new Map<string, Row>()
    for (const r of e.rows) {
      const v = value(r)
      const cur = points.get(r.sessionId)
      if (v != null && (!cur || v > cur.value || (v === cur.value && (r.reps ?? 0) > (cur.reps ?? 0)))) points.set(r.sessionId, { ...r, value: v })
      // Sessions with nothing comparable (reps only, for a lift judged by weight) are still listed.
      const top = tops.get(r.sessionId)
      if (!top || (r.weight ?? 0) > (top.weight ?? 0) || ((r.weight ?? 0) === (top.weight ?? 0) && (r.reps ?? r.seconds ?? 0) > (top.reps ?? top.seconds ?? 0))) tops.set(r.sessionId, r)
    }
    const inOrder = <T extends { date: string; sessionId: string }>(xs: Iterable<T>) => [...xs].sort((a, b) => (a.date === b.date ? cmpAt(sessions.get(a.sessionId)?.at, sessions.get(b.sessionId)?.at) : a.date < b.date ? -1 : 1))
    const sorted = inOrder(points.values())
    if (sorted.length === 0) continue
    let best = sorted[0]
    for (const p of sorted) if (p.value > best.value) best = p
    for (const r of e.seeded) { const v = value(r); if (v != null && v > best.value) best = { ...r, value: v } }
    const all = [...e.rows, ...e.seeded]
    const top = (f: (r: Row) => number | null) => {
      let hit: Row | null = null, m = 0
      for (const r of all) { const v = f(r); if (v != null && (v > m || (v === m && hit && r.date < hit.date))) { m = v; hit = r } }
      return hit
    }
    const maxIn = (from: string, to: string) => {
      const v = sorted.filter(p => p.date > from && p.date <= to).map(p => p.value)
      return v.length > 0 ? Math.max(...v) : null
    }
    out.push({
      key, name, measure,
      group: muscleGroupFor(name),
      lift: liftKey(name) ?? (bk === 'pullups' ? 'pullups' : null),
      estimates1rm: measure === 'added' || (measure === 'load' && lowRep),
      sessionCount: total,
      lastDate: e.rows.reduce((m, r) => (r.date > m ? r.date : m), ''),
      points: sorted, trend: rollingBest(sorted), best,
      sessions: inOrder(tops.values()).map(r => points.get(r.sessionId) ?? r),
      bestReps: top(r => (r.weight ? null : r.reps)),
      bestHold: top(r => r.seconds),
      heaviest: top(r => (r.reps ? r.weight : null)),
      repMaxes: REP_MAXES.flatMap(n => {
        const hit = top(r => (r.reps && r.reps >= n ? r.weight : null))
        return hit ? [{ reps: n, weight: hit.weight as number, date: hit.date }] : []
      }),
      recent: maxIn(cut, today), previous: maxIn(before, cut),
    })
  }
  return out.sort((a, b) => b.sessionCount - a.sessionCount || (a.name < b.name ? -1 : 1))
}

function rollingBest(points: ProgressPoint[]): number[] {
  let from = 0
  return points.map((p, i) => {
    const cut = shift(p.date, -TREND_DAYS)
    while (points[from].date <= cut) from++
    let v = p.value
    for (let k = from; k < i; k++) v = Math.max(v, points[k].value)
    return v
  })
}

const cmpAt = (a = '', b = '') => (a < b ? -1 : a > b ? 1 : 0)

/** Records by session: the sessions in which an exercise beat every earlier one. The first time an
 *  exercise is logged is a baseline, not a record. */
export function recordsBySession(all: ExerciseProgress[]): Map<string, SessionRecord[]> {
  const out = new Map<string, SessionRecord[]>()
  for (const e of all) {
    // An imported record from before the log is the bar to beat from day one.
    let bar = e.best.sessionId === '' ? e.best.value : null
    for (const point of e.points) {
      if (bar != null && point.value > bar) {
        const list = out.get(point.sessionId) ?? []
        list.push({ key: e.key, name: e.name, measure: e.measure, estimates1rm: e.estimates1rm, point, previous: bar })
        out.set(point.sessionId, list)
      }
      bar = Math.max(bar ?? 0, point.value)
    }
  }
  return out
}

/** The five lifts with strength standards, in a fixed order; the most-trained variant of each. */
export function mainLifts(all: ExerciseProgress[]): ExerciseProgress[] {
  return (['squat', 'bench', 'deadlift', 'ohp', 'pullups'] as const).flatMap(k => all.find(e => e.lift === k) ?? [])
}

export const MUSCLE_GROUPS = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core', 'Forearms'] as const

export interface GroupVolume { group: string; perWeek: number; previousPerWeek: number }

/** Average working sets a week per muscle group: the last 4 weeks (28 days) against the 4 before. */
export function weeklySetsByGroup(rows: Pick<TrainingRows, 'sessions' | 'sets'>, today: string): GroupVolume[] {
  const dates = new Map(rows.sessions.map(s => [s.id, s.date]))
  const cut = shift(today, -28), before = shift(today, -56)
  const by = new Map<string, { now: number; prev: number }>()
  for (const x of rows.sets) {
    const d = dates.get(x.sessionId)
    if (!d || x.isWarmup || (!x.reps && !x.durationSeconds) || d <= before || d > today) continue
    const g = muscleGroupFor(x.exerciseName)
    const e = by.get(g) ?? { now: 0, prev: 0 }
    if (d > cut) e.now++; else e.prev++
    by.set(g, e)
  }
  return [...MUSCLE_GROUPS, 'Unknown'].filter(g => g !== 'Unknown' || by.has(g))
    .map(g => ({ group: g === 'Unknown' ? 'Other' : g, perWeek: round1((by.get(g)?.now ?? 0) / 4), previousPerWeek: round1((by.get(g)?.prev ?? 0) / 4) }))
}
