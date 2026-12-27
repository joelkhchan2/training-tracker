import type { LoggedSet } from './types'

const MUSCLE_OVERRIDES: Record<string, string> = {
  'Squat': 'Legs', 'Bench Press': 'Chest', 'Barbell Deadlift': 'Legs', 'Overhead Press': 'Shoulders',
  'Pull-ups': 'Back', 'Chest-Supported Row': 'Back', 'Face Pulls': 'Shoulders',
  'Hanging Leg Raises': 'Core', 'Toe to Bars': 'Core', 'External Rotation': 'Shoulders', 'Romanian Deadlift': 'Legs',
  'Bulgarian Split Squat': 'Legs', 'Calf Raise': 'Legs',
}

/** Name rules, first match wins, so the specific ones ("leg curl", "chest-supported row") come before
 *  the general ones ("curl", "chest"). Catalog muscle text is only the fallback: it is missing for the
 *  most-used lifts and often lists assisting muscles first. */
const NAME_RULES: [RegExp, string][] = [
  [/plank|crunch|sit ?up|leg raise|leg lift|knee raise|knee tuck|hip raise|toes? to bar|russian twist|\bab\b|\babs\b|hollow|\bl sit\b|ab wheel|roll ?out|pallof|wood ?chop|\bv ?up|dragon flag|side bend|dead bug|mountain climber|flutter|\bcore\b|oblique/, 'Core'],
  [/wrist|forearm|dead ?hang|max hang|weighted hang|hangboard|finger (curl|roll)|gripper|farmer|plate pinch|reverse curl/, 'Forearms'],
  [/\bcal(f|ve|ves)\b|tibialis|leg (curl|press|extension)|squat|lunge|dead ?lift|\brdl\b|good morning|hip (thrust|abduct|adduct|extension)|glute|hamstring|step ?up|back extension|hyperextension|pistol|sled|swing/, 'Legs'],
  [/upright row|face pull|rear delt|reverse fly|external rotation|internal rotation|(lateral|side|front|deltoid|\by|scap|dumbbell|cable) raise|front .*raise|shoulder|overhead press|military|\bohp\b|arnold|handstand|pike push|strict press|push press|landmine press/, 'Shoulders'],
  [/tricep|push ?down|skull|close grip bench|kick ?back|french press|bench dip/, 'Arms'],
  [/\brows?\b|rowing|pull ?up|chin ?up|muscle ?up|pull ?down|pull ?over|front lever|shrug|\blats?\b/, 'Back'],
  [/bench press|chest|push ?up|press ?up|\bdips?\b|\bfl(y|ye|ies|yes)\b|\bpec\b|floor press|cross ?over|cross over|(incline|decline) .*press/, 'Chest'],
  [/curl|bicep/, 'Arms'],
]

export function muscleGroupFor(name: string, musclesText = ''): string {
  if (MUSCLE_OVERRIDES[name]) return MUSCLE_OVERRIDES[name]
  const n = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  for (const [re, group] of NAME_RULES) if (re.test(n)) return group
  const m = String(musclesText).toLowerCase()
  if (/chest|pec/.test(m)) return 'Chest'
  if (/lat|back|trap|rhomboid|row/.test(m)) return 'Back'
  if (/quad|hamstring|glute|calf|\bleg/.test(m)) return 'Legs'
  if (/delt|shoulder/.test(m)) return 'Shoulders'
  if (/bicep|tricep|forearm/.test(m)) return 'Arms'
  if (/\bab|core|oblique/.test(m)) return 'Core'
  return 'Unknown'
}

export function sessionTonnage(sets: LoggedSet[]): number {
  return sets.reduce((sum, s) => sum + s.weight * s.reps, 0)
}

export function setsByMuscleGroup(sets: Array<{ exerciseName: string; muscles?: string }>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const s of sets) { const g = muscleGroupFor(s.exerciseName, s.muscles); out[g] = (out[g] ?? 0) + 1 }
  return out
}
