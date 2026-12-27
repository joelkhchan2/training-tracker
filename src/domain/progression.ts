import type { OpenSlot, PrescribedSet } from './types'

/** What to do next on an exercise the program leaves open (sets and reps, no set weight): worked out
 *  from what was logged, so it moves on by itself. Double progression: reach the top of the rep range
 *  on every set, then add weight; no gain for STALL sessions at one weight, drop back 10%. */

export interface PastSet { weight: number | null; reps: number | null; durationSeconds: number | null; isWarmup: boolean }
/** What the program asks for when it sets no weight, or undefined when it does (percentage, linear). */
export function openSlot(sets: PrescribedSet[]): OpenSlot | undefined {
  return sets.length > 0 && sets.every(s => !s.weight) ? { reps: sets[0].reps ?? null, sets: sets.length } : undefined
}

/** Newest first. */
export interface PastSession { date: string; sessionType?: string | null; sets: PastSet[] }

export type NextTarget =
  | { kind: 'add'; weight: number; from: number; reps: number; sets: number }
  | { kind: 'repeat'; weight: number; reps: number; sets: number; last: number[] }
  | { kind: 'deload'; weight: number; from: number; sessions: number }
  | { kind: 'reps'; last: number[]; top: number; done: boolean }
  | { kind: 'hold'; last: number[]; best: number }

export const STALL = 6
const DEFAULT_STEP = 5

/** The rep range a coaching note asks for ("8-12 reps"), else null. Ignores "2-3 reps in reserve". */
export function repRange(note: string | undefined): [number, number] | null {
  const m = /(\d+)\s*[-\u2013]\s*(\d+)\s*reps?\b(?!\s*(in reserve|short|from failure|left))/i.exec(note ?? '')
  const lo = Number(m?.[1]), hi = Number(m?.[2])
  return m && lo > 0 && hi >= lo && hi <= 100 ? [lo, hi] : null
}

/** The weight most sets were done with (the heavier on a tie), so ramp-up sets do not count. */
function workingWeight(sets: PastSet[]): number | null {
  const n = new Map<number, number>()
  for (const s of sets) if (s.weight && s.reps) n.set(s.weight, (n.get(s.weight) ?? 0) + 1)
  return [...n].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null
}

/** The smallest jump this lifter has made on this exercise: a machine's plates or micro plates. */
function stepFor(weights: number[], fallback: number): number {
  const w = [...new Set(weights)].sort((a, b) => a - b)
  const gaps = w.slice(1).map((x, i) => Math.round((x - w[i]) * 10) / 10).filter(g => g >= 2)
  return gaps.length > 0 ? Math.min(10, ...gaps) : fallback
}

export function nextTarget(history: PastSession[], slot: { reps: number | null; sets: number; note?: string; sessionType?: string | null }, fallbackStep = DEFAULT_STEP): (NextTarget & { sameDay: boolean }) | null {
  const work = history.map(h => ({ ...h, sets: h.sets.filter(s => !s.isWarmup && (s.reps || s.durationSeconds)) })).filter(h => h.sets.length > 0)
  // The same exercise can be heavy on one program day and light on another: compare like with like.
  const same = slot.sessionType ? work.filter(h => h.sessionType === slot.sessionType) : []
  const sameDay = same.length > 0
  const past = sameDay ? same : work
  const last = past[0]
  if (!last) return null

  const holds = last.sets.flatMap(s => (s.durationSeconds ? [s.durationSeconds] : []))
  if (holds.length > 0) return { kind: 'hold', last: holds, best: Math.max(...work.flatMap(h => h.sets.map(s => s.durationSeconds ?? 0))), sameDay }

  const top = repRange(slot.note)?.[1] ?? slot.reps
  if (!top) return null
  const w = workingWeight(last.sets)
  if (w == null) {
    const reps = last.sets.map(s => s.reps ?? 0)
    return { kind: 'reps', last: reps, top, done: reps.length >= Math.min(2, slot.sets) && reps.every(r => r >= top), sameDay }
  }
  // The best of the planned number of sets, in the order done: a ramp-up set at the same weight is not one.
  const repsAt = (h: PastSession) => {
    const all = h.sets.filter(s => s.weight === w).map((s, i) => ({ r: s.reps ?? 0, i }))
    return [...all].sort((a, b) => b.r - a.r).slice(0, slot.sets).sort((a, b) => a.i - b.i).map(x => x.r)
  }
  const reps = repsAt(last)
  const step = stepFor(past.flatMap(h => workingWeight(h.sets) ?? []), fallbackStep)
  if (reps.filter(r => r >= top).length >= slot.sets) return { kind: 'add', weight: w + step, from: w, reps: top, sets: slot.sets, sameDay }
  const run: number[] = []
  for (const h of past) { if (workingWeight(h.sets) !== w) break; run.push(repsAt(h).reduce((a, b) => a + b, 0)) }
  if (run.length >= STALL && Math.max(...run.slice(0, STALL - 1)) <= run[STALL - 1]) {
    return { kind: 'deload', weight: Math.max(step, w - Math.max(step, Math.round((w * 0.1) / step) * step)), from: w, sessions: STALL, sameDay }
  }
  return { kind: 'repeat', weight: w, reps: top, sets: slot.sets, last: reps, sameDay }
}
