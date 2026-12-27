import { formatDuration, formatWeight, LB_PER_KG } from '../../domain'
import type { ExerciseProgress, Measure, SetMark, WeightUnit } from '../../domain'

/** A weight with its unit always shown (the shared formatter leaves lb bare). */
export function weightText(lb: number, unit: WeightUnit): string {
  return unit === 'kg' ? formatWeight(lb, unit) : `${formatWeight(Math.round(lb * 10) / 10, unit)} lb`
}

/** Turns canonical lb into the unit shown, unrounded, for chart axes. */
export const unitScale = (unit: WeightUnit) => (unit === 'kg' ? LB_PER_KG : 1)

/** What an exercise's number means. */
export function measureLabel(e: Pick<ExerciseProgress, 'measure' | 'estimates1rm'>): string {
  if (e.measure === 'hold') return 'longest hold'
  if (e.measure === 'reps') return 'most reps in a set'
  if (e.measure === 'added') return 'est. max added weight'
  return e.estimates1rm ? 'est. 1-rep max' : 'best set score (weight and reps)'
}

export function valueText(measure: Measure, value: number, unit: WeightUnit): string {
  if (measure === 'hold') return formatDuration(value)
  if (measure === 'reps') return `${value} rep${value === 1 ? '' : 's'}`
  if (measure === 'added') return value < 0 ? `${weightText(-value, unit)} short of 1 rep` : `+${weightText(Math.round(value), unit)}`
  return weightText(Math.round(value), unit)
}

/** '365 lb × 1', '+45 lb × 5', '14 reps', '0:18', '+35 lb for 0:09'. */
export function setText(s: SetMark, measure: Measure, unit: WeightUnit): string {
  const plus = measure === 'added' || measure === 'hold' ? '+' : ''
  const load = s.weight ? `${plus}${weightText(s.weight, unit)}` : null
  if (s.seconds) return load ? `${load} for ${formatDuration(s.seconds)}` : formatDuration(s.seconds)
  const reps = s.reps ?? 0
  return load ? `${load} × ${reps}` : `${reps} rep${reps === 1 ? '' : 's'}`
}

/** 'Up 9 lb' / 'Down 2 reps' / 'Level' between two periods. */
export function changeText(measure: Measure, from: number, to: number, unit: WeightUnit): string {
  const d = Math.round(to) - Math.round(from)
  if (d === 0) return 'Level'
  const n = Math.abs(d)
  const amount = measure === 'hold' ? formatDuration(n) : measure === 'reps' ? `${n} rep${n === 1 ? '' : 's'}` : weightText(n, unit)
  return `${d > 0 ? 'Up' : 'Down'} ${amount}`
}

export const exercisePath = (key: string) => `/progress/exercise/${encodeURIComponent(key)}`
