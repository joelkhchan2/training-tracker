import { bodyweightKey, hangingCoreKey, holdKey, liftKey } from './game/classify'
import { muscleGroupFor } from './volume'

/** The exercise catalog as the picker needs it: one entry per exercise, with muscle, equipment and set
 *  type worked out from its name first, because the catalog's own columns are often empty or wrong. */

export type CatalogExerciseType = 'weighted' | 'bodyweight' | 'timed' | 'weighted_time'
export const EQUIPMENT = ['Barbell', 'Dumbbell', 'Machine', 'Cable', 'Bodyweight', 'Kettlebell', 'Band'] as const
export type Equipment = (typeof EQUIPMENT)[number]

export interface CatalogRow {
  id: string
  name: string
  canonicalId: string | null
  /** Made by the user rather than shipped with the app. */
  own: boolean
  active: boolean
  exerciseType: string | null
  primaryMuscles: string | null
  equipment: string | null
  popularity: number | null
}

export interface CatalogItem {
  id: string
  name: string
  exerciseType: CatalogExerciseType
  /** Muscle group, as on the Progress screens. 'Other' when unknown. */
  group: string
  /** The main muscle or area, for the line under the name. */
  muscle: string | null
  movement: string | null
  equipment: Equipment | null
  popularity: number
  own: boolean
  /** Other names of the same exercise: merged entries and spelling variants. */
  aliases: string[]
  /** Every catalog id that means this exercise, its own first. */
  ids: string[]
  usage: ExerciseUse | null
}

export interface ExerciseUse {
  sessions: number
  lastDate: string
  /** Sessions with recent ones counting more (half after 90 days): what is trained now ranks above what
   *  was trained a lot long ago. */
  score: number
  /** How its sets were entered lately: with weight if any set of the last three sessions had some. */
  type: CatalogExerciseType
}

// ---- Names -------------------------------------------------------------------------------------

const SPELLINGS: [RegExp, string][] = [
  [/°/g, ''],
  [/\bresistance bands?\b|\bmini ?-?bands?\b|\bbanded\b/g, 'band'],
  [/\b(push|pull|chin|sit|step|muscle|roll|walk|press)[\s-]*(up|down|out)s?\b/g, '$1$2'],
  [/\bdead[\s-]+lifts?\b/g, 'deadlift'], [/\bskull[\s-]+crush/g, 'skullcrush'], [/\bcross[\s-]+over/g, 'crossover'],
  [/\bt[\s-]+bar\b/g, 'tbar'], [/\bl[\s-]+sit\b/g, 'lsit'], [/\bv[\s-]+up/g, 'vup'], [/\bpec[\s-]+dec?k\b/g, 'pecdeck'],
  [/\btoes?[\s-]+(to[\s-]+)?bars?\b/g, 'toe bar'],
]
const WORDS: Record<string, string> = {
  calve: 'calf', calves: 'calf', flye: 'fly', flyes: 'fly', flies: 'fly', laying: 'lying', delt: 'deltoid', pec: 'pectoral',
  quad: 'quadricep', ham: 'hamstring', tri: 'tricep', bi: 'bicep', grippe: 'grip', pushdown: 'pushdown',
}

/** Words of a name in one spelling: "Pull-Ups", "pull up" and "pullups" are all ["pullup"]. */
export function nameWords(name: string): string[] {
  let s = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  for (const [re, to] of SPELLINGS) s = s.replace(re, to)
  return s.split(/[^a-z0-9]+/).filter(Boolean).map(w => {
    const one = w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w
    return WORDS[w] ?? WORDS[one] ?? one
  })
}

/** Same key = same name written differently (order, plural, hyphens, case). */
export function sameNameKey(name: string): string {
  return [...new Set(nameWords(name))].sort().join(' ')
}

// ---- What an exercise is -----------------------------------------------------------------------

/** First match wins, so specific movements come before the general ones. `words` are extra search words. */
const MOVEMENTS: { id: string; re: RegExp; muscle: string; words?: string }[] = [
  { id: 'calf', re: /\bcalf\b|tibialis/, muscle: 'Calves' },
  { id: 'wrist', re: /wrist|forearm curl|finger|gripper|farmer|plate pinch/, muscle: 'Forearms', words: 'forearm grip' },
  { id: 'leg curl', re: /(leg|hamstring|nordic).* curl/, muscle: 'Hamstrings' },
  { id: 'leg extension', re: /leg extension/, muscle: 'Quads' },
  { id: 'twist', re: /russian twist|wood ?chop|pallof|oblique|side bend/, muscle: 'Obliques', words: 'abs core' },
  { id: 'leg raise', re: /(leg|knee|hip) raise\b|toe bar|vup|flutter/, muscle: 'Abs', words: 'abs core' },
  { id: 'plank', re: /plank|dead bug|hollow|\blsit\b|front lever|ab wheel|rollout|mountain climber|dragon flag/, muscle: 'Core', words: 'abs core' },
  { id: 'crunch', re: /crunch|situp|\bab\b|jackknife/, muscle: 'Abs', words: 'abs core' },
  { id: 'hip side', re: /(hip )?(abduct|adduct)|clamshell/, muscle: 'Hips', words: 'glute' },
  { id: 'hip extension', re: /hip thrust|glute bridge|hip extension|kickback (glute|cable)/, muscle: 'Glutes', words: 'hip' },
  { id: 'hinge', re: /deadlift|\brdl\b|good morning|swing|back extension|hyperextension|glute ham|lower back|rack pull/, muscle: 'Hamstrings', words: 'glute back' },
  { id: 'single leg', re: /lunge|split squat|stepup|pistol|step up/, muscle: 'Quads', words: 'glute leg' },
  { id: 'squat', re: /squat(?! hold)|leg press|squat press/, muscle: 'Quads', words: 'glute leg' },
  { id: 'rear delts', re: /face pull|rear (delt|deltoid) (fly|raise)|reverse (cable )?fly|reverse pecdeck/, muscle: 'Rear delts', words: 'shoulder' },
  { id: 'cuff', re: /(external|internal) rotation|\bcuff\b/, muscle: 'Rotator cuff', words: 'shoulder' },
  { id: 'side raise', re: /(lateral|side|deltoid|\by|scap) (full )?raise|upright row/, muscle: 'Side delts', words: 'shoulder' },
  { id: 'front raise', re: /front .*raise|front raise|shoulder raise/, muscle: 'Front delts', words: 'shoulder' },
  { id: 'overhead press', re: /overhead (press|bb press)|shoulder press|military|push press|strict press|\bohp\b|arnold|landmine press|neutral overhead press|pike pushup|handstand/, muscle: 'Shoulders' },
  { id: 'triceps', re: /tricep|pushdown|skullcrush|french press|close grip bench|kickback|bench dip/, muscle: 'Triceps', words: 'arm' },
  { id: 'shrug', re: /shrug/, muscle: 'Traps', words: 'back' },
  { id: 'dip', re: /\bdip\b/, muscle: 'Chest', words: 'tricep' },
  { id: 'press', re: /bench press|chest press|pushup|pressup|floor press|(incline|decline|smith) .*press|svend/, muscle: 'Chest' },
  { id: 'fly', re: /\bfly\b|crossover|pecdeck/, muscle: 'Chest' },
  { id: 'pulldown', re: /pullup|chinup|pulldown|muscleup|pull over|pullover/, muscle: 'Lats', words: 'back' },
  { id: 'row', re: /\brow\b/, muscle: 'Back', words: 'lat' },
  { id: 'hang', re: /\bhang\b|hangboard/, muscle: 'Grip', words: 'forearm' },
  { id: 'curl', re: /curl/, muscle: 'Biceps', words: 'arm' },
]
const MOVEMENT_GROUP: Record<string, string> = {
  calf: 'Legs', 'leg curl': 'Legs', 'leg extension': 'Legs', 'hip side': 'Legs', 'hip extension': 'Legs', hinge: 'Legs', 'single leg': 'Legs', squat: 'Legs',
  wrist: 'Forearms', hang: 'Forearms', twist: 'Core', 'leg raise': 'Core', plank: 'Core', crunch: 'Core',
  'rear delts': 'Shoulders', cuff: 'Shoulders', 'side raise': 'Shoulders', 'front raise': 'Shoulders', 'overhead press': 'Shoulders',
  triceps: 'Arms', curl: 'Arms', dip: 'Chest', press: 'Chest', fly: 'Chest', shrug: 'Back', pulldown: 'Back', row: 'Back',
}

const movementFor = (name: string) => MOVEMENTS.find(m => m.re.test(nameWords(name).join(' '))) ?? null

export function equipmentFor(name: string, column: string | null): Equipment | null {
  const n = ` ${nameWords(name).join(' ')} `
  if (/ band /.test(n)) return 'Band'
  if (/ (kettlebell|kb) /.test(n)) return 'Kettlebell'
  if (/ (dumbbell|db) /.test(n)) return 'Dumbbell'
  if (/ (smith|machine|leverage|lever|nautilus|pecdeck|selectorized|sled) /.test(n) && !/ front lever /.test(n)) return 'Machine'
  if (/ (cable|rope|pulley) /.test(n)) return 'Cable'
  if (/ (barbell|bb|landmine|ez|trap bar|hex bar|tbar) /.test(n)) return 'Barbell'
  if (/ bodyweight /.test(n) || bodyweightKey(name) || holdKey(name) || hangingCoreKey(name)) return 'Bodyweight'
  const c = (column ?? '').toLowerCase()
  if (/barbell|curl bar|landmine/.test(c)) return 'Barbell'
  if (/dumbbell/.test(c)) return 'Dumbbell'
  if (/kettlebell/.test(c)) return 'Kettlebell'
  if (/cable/.test(c)) return 'Cable'
  if (/machine/.test(c)) return 'Machine'
  if (/band/.test(c)) return 'Band'
  if (/body|none|rings|bench/.test(c)) return 'Bodyweight'
  if (liftKey(name)) return 'Barbell'
  if (/ (face pull|pushdown|pulldown) /.test(n)) return 'Cable'
  return null
}

const HOLD = /\b(hang|hold|lsit|wall sit)$|^(?!.*(shift|walkout)).*\bplank$|dead ?hang|max hang|^(front|back) lever/

/** Which fields a set needs. A row the user made keeps its own type. */
export function typeFor(row: Pick<CatalogRow, 'name' | 'own' | 'exerciseType'>, equipment: Equipment | null): CatalogExerciseType {
  const given = row.exerciseType === 'timed' || row.exerciseType === 'bodyweight' || row.exerciseType === 'weighted' ? row.exerciseType : null
  if (row.own && given) return given
  if (HOLD.test(nameWords(row.name).join(' '))) return 'timed'
  if (equipment === 'Bodyweight') return 'bodyweight'
  if (equipment) return 'weighted'
  // A shipped row marked 'timed' that is not a hold is a mistake in the catalog.
  return given === 'bodyweight' ? 'bodyweight' : 'weighted'
}

// ---- What the user trains ----------------------------------------------------------------------

interface UseRows {
  sessions: { id: string; date: string }[]
  sets: { sessionId: string; exerciseName: string; weight: number | null; reps: number | null; durationSeconds: number | null }[]
}

/** How much each exercise is trained, by the exact name it is logged under. */
export function exerciseUsage(rows: UseRows, today: string): Map<string, ExerciseUse> {
  const dates = new Map(rows.sessions.map(s => [s.id, s.date]))
  const by = new Map<string, Map<string, UseRows['sets']>>()
  for (const s of rows.sets) {
    const date = dates.get(s.sessionId)
    if (!date || date > today) continue
    const sessions = by.get(s.exerciseName) ?? new Map<string, UseRows['sets']>()
    by.set(s.exerciseName, sessions)
    sessions.set(s.sessionId, [...(sessions.get(s.sessionId) ?? []), s])
  }
  const out = new Map<string, ExerciseUse>()
  for (const [name, sessions] of by) {
    const byDate = [...sessions].map(([id, sets]) => ({ date: dates.get(id) as string, sets })).sort((a, b) => (a.date < b.date ? 1 : -1))
    const score = byDate.reduce((n, s) => n + 0.5 ** ((Date.parse(today) - Date.parse(s.date)) / 86_400_000 / 90), 0)
    const last = byDate.slice(0, 3).flatMap(s => s.sets)
    const timed = last.some(s => s.durationSeconds) && !last.some(s => s.reps)
    const loaded = last.some(s => (s.weight ?? 0) > 0)
    out.set(name, { sessions: sessions.size, lastDate: byDate[0].date, score, type: timed ? (loaded ? 'weighted_time' : 'timed') : loaded ? 'weighted' : 'bodyweight' })
  }
  return out
}

const addUse = (a: ExerciseUse | null, b: ExerciseUse | undefined): ExerciseUse | null =>
  !b ? a : !a ? b : { sessions: a.sessions + b.sessions, score: a.score + b.score, ...(b.lastDate > a.lastDate ? { lastDate: b.lastDate, type: b.type } : { lastDate: a.lastDate, type: a.type }) }

// ---- The catalog -------------------------------------------------------------------------------

/** The one shared row the climbing screen hangs its hardest-grade record on; not an exercise to log. */
const isClimbingRow = (r: CatalogRow) => !r.own && r.name === 'Climbing'

/** One entry per exercise. Merged rows become other names of the row they point to, and rows whose names
 *  differ only in spelling are shown once, under the one the user logs, else the best known. */
export function buildCatalog(rows: CatalogRow[], usage: Map<string, ExerciseUse> = new Map()): CatalogItem[] {
  const byId = new Map(rows.map(r => [r.id, r]))
  const merged = new Map<string, CatalogRow[]>()
  const main: CatalogRow[] = []
  for (const r of rows) {
    if (isClimbingRow(r)) continue
    const target = r.canonicalId && r.canonicalId !== r.id ? byId.get(r.canonicalId) : undefined
    if (target) merged.set(target.id, [...(merged.get(target.id) ?? []), r])
    else if (r.active) main.push(r)
  }
  const spellings = new Map<string, CatalogRow[]>()
  for (const r of main) { const k = sameNameKey(r.name); spellings.set(k, [...(spellings.get(k) ?? []), r]) }

  const items: CatalogItem[] = []
  for (const same of spellings.values()) {
    const used = (r: CatalogRow) => usage.get(r.name)?.sessions ?? 0
    same.sort((a, b) => used(b) - used(a) || Number(a.own) - Number(b.own) || (b.popularity ?? 0) - (a.popularity ?? 0) || (a.name < b.name ? -1 : 1))
    const r = same[0]
    const all = [...same, ...same.flatMap(x => merged.get(x.id) ?? [])]
    const names = [...new Set(all.map(x => x.name))]
    const use = names.reduce<ExerciseUse | null>((u, n) => addUse(u, usage.get(n)), null)
    const equipment = equipmentFor(r.name, r.equipment)
    const movement = movementFor(r.name)
    const group = muscleGroupFor(r.name, r.primaryMuscles ?? '')
    const text = r.primaryMuscles?.split(',')[0]?.trim() || null
    items.push({
      id: r.id, name: r.name, own: r.own, equipment, movement: movement?.id ?? null,
      exerciseType: use?.type ?? typeFor(r, equipment),
      group: group !== 'Unknown' ? group : (movement && MOVEMENT_GROUP[movement.id]) || 'Other',
      muscle: movement?.muscle ?? (text ? text[0].toUpperCase() + text.slice(1) : null),
      popularity: Math.max(0, ...same.map(x => x.popularity ?? 0)) || 50,
      aliases: names.slice(1), ids: all.map(x => x.id), usage: use,
    })
  }
  return items.sort(byStanding)
}

/** What a user most likely wants with nothing typed: what they train, then what is best known. */
export function standing(i: CatalogItem): number {
  const u = i.usage?.score ?? 0
  return 40 * (u / (u + 3)) + (i.usage ? 5 : 0) + i.popularity * 0.35 - nameWords(i.name).length
}
const byStanding = (a: CatalogItem, b: CatalogItem) => standing(b) - standing(a) || (a.name < b.name ? -1 : 1)

export const mostUsed = (items: CatalogItem[], limit = 10): CatalogItem[] =>
  items.filter(i => i.usage).sort((a, b) => (b.usage as ExerciseUse).score - (a.usage as ExerciseUse).score || byStanding(a, b)).slice(0, limit)

export function findExercise(items: CatalogItem[], id: string | null | undefined, name: string): CatalogItem | null {
  const key = sameNameKey(name)
  return (id && items.find(i => i.ids.includes(id))) || items.find(i => i.name === name) ||
    items.find(i => [i.name, ...i.aliases].some(n => sameNameKey(n) === key)) || null
}

/** Stand-ins for an exercise: the same movement first, then the same muscle group, each led by what the
 *  user already trains and what is best known. */
export function alternatesFor(current: CatalogItem | null, items: CatalogItem[], limit = 6): CatalogItem[] {
  if (!current) return []
  const score = (i: CatalogItem) =>
    (i.movement && i.movement === current.movement ? 60 : 0) + (i.group === current.group ? 15 : 0) + standing(i)
  return items
    .filter(i => i.id !== current.id && ((i.movement && i.movement === current.movement) || (i.group === current.group && i.group !== 'Other')))
    .sort((a, b) => score(b) - score(a)).slice(0, limit)
}

/** Name, muscle and equipment in one line: "Quads · Barbell". */
export const describeExercise = (i: Pick<CatalogItem, 'muscle' | 'equipment'>): string =>
  [i.muscle, i.equipment].filter(Boolean).join(' · ')
