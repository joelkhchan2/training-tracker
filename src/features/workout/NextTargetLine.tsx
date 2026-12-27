import { formatDuration, nextTarget, type PastSession, type WeightUnit } from '../../domain'
import { weightText } from '../progress/progressFormat'
import type { SessionExercise } from './sessionStore'

/** Micro plates come in 2.5 kg pairs or 5 lb pairs; used only until the log shows the real jump. */
const FALLBACK_STEP: Record<WeightUnit, number> = { lb: 5, kg: 5.5 }

/** What to aim for on an exercise the program sets no weight for, worked out from the log. */
export function NextTargetLine({ exercise, history, sessionType, unit }: { exercise: SessionExercise; history: PastSession[] | undefined; sessionType: string | null; unit: WeightUnit }) {
  // A percentage or linear lift already has its weight; an added exercise has no plan to follow.
  if (exercise.adhoc || !exercise.open) return null
  const t = nextTarget(history ?? [], { ...exercise.open, note: exercise.coachNote, sessionType }, FALLBACK_STEP[unit])
  if (!t) return null
  const when = t.sameDay ? `last ${sessionType}` : 'last time'
  const sets = (n: number) => (n === 1 ? 'the set' : `all ${n} sets`)
  const text = t.kind === 'add' ? `${weightText(t.weight, unit)}. You hit ${t.reps} on ${sets(t.sets)} ${when} at ${weightText(t.from, unit)}.`
    : t.kind === 'repeat' ? `${weightText(t.weight, unit)} again. Hit ${t.reps} on ${sets(t.sets)} to move up (${when}: ${t.last.join(', ')}).`
    : t.kind === 'deload' ? `${weightText(t.weight, unit)}. No gain in ${t.sessions} sessions at ${weightText(t.from, unit)}, so drop back and build up.`
    : t.kind === 'hold' ? `beat ${t.last.map(s => formatDuration(s)).join(', ')} (${when}). Longest so far ${formatDuration(t.best)}.`
    : t.done ? `add weight or a harder version. Every set reached ${t.top} ${when} (${t.last.join(', ')}).`
    : `beat ${t.last.join(', ')} (${when}). Top of the range is ${t.top}.`
  return <p className="text-sm text-text"><span className="font-semibold">Next:</span> {text}</p>
}
