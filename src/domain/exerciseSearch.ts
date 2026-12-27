import { nameWords, sameNameKey, standing, type CatalogItem, type Equipment } from './exerciseCatalog'

/** Search over the whole catalog on the device: any word order, part words, gym abbreviations, muscle and
 *  equipment words, merged names and small typos. Good matches come first and, among them, the exercises
 *  the user trains and the well-known ones. */

export interface ExerciseFilter { group: string | null; equipment: Equipment | null }
export interface SearchResult {
  items: CatalogItem[]
  /** Nothing matched every word: these are the nearest. */
  near: boolean
}

const SHORT: Record<string, string> = {
  db: 'dumbbell', bb: 'barbell', kb: 'kettlebell', bw: 'bodyweight', ohp: 'overhead press', rdl: 'romanian deadlift',
  sldl: 'stiff leg deadlift', dl: 'deadlift', bss: 'bulgarian split squat', cgbp: 'close grip bench press', ghr: 'glute ham raise',
  hspu: 'handstand pushup', ttb: 'toe bar', t2b: 'toe bar', hlr: 'hanging leg raise', bp: 'bench press', er: 'external rotation', sa: 'single arm',
}
/** Other everyday names for a movement, added to every exercise whose name has the words. */
const ALSO: [RegExp, string][] = [
  [/(overhead|shoulder|military) press/, 'overhead shoulder military press'],
  [/lat pulldown|\bpulldown\b/, 'lat pulldown'],
  [/\brow\b/, 'rowing'],
  [/deadlift/, 'dl'],
  [/hexagon|trap bar/, 'hex trap bar'],
  [/parallel bar dip|\bdip\b/, 'chest tricep dip'],
  [/skullcrush/, 'lying tricep extension'],
  [/pecdeck|machine .*fly/, 'pecdeck butterfly'],
  [/\bcrunch\b|situp|leg raise|plank/, 'abdominal'],
  [/hip thrust/, 'glute'],
]

interface Entry { item: CatalogItem; name: string[]; alias: string[][]; meta: string[]; joined: string; phrases: string; keys: string[]; standing: number }

/** Work done once per catalog, so that each keystroke is cheap. */
export function indexCatalog(items: CatalogItem[]): Entry[] {
  return items.map(item => {
    const name = nameWords(item.name)
    const text = [item.name, ...item.aliases].map(n => nameWords(n).join(' ')).join(' | ')
    const also = ALSO.filter(([re]) => re.test(text)).map(([, w]) => w)
    return {
      item, name,
      alias: [...item.aliases.map(nameWords), ...also.map(w => w.split(' '))],
      phrases: ` ${[text, ...also].join(' | ')}`,
      meta: [...nameWords(`${item.muscle ?? ''} ${item.group} ${item.equipment ?? ''}`), ...(META[item.movement ?? ''] ?? []), ...(item.group === 'Core' ? ['ab', 'abs', 'core'] : [])],
      joined: [name.join(''), ...item.aliases.map(a => nameWords(a).join(''))].join('|'),
      keys: [item.name, ...item.aliases].map(sameNameKey),
      standing: standing(item),
    }
  })
}
const META: Record<string, string[]> = {
  hinge: ['glute', 'back'], squat: ['glute', 'leg'], 'single leg': ['glute', 'leg'], 'hip side': ['glute'], 'rear delts': ['shoulder', 'deltoid'],
  'side raise': ['shoulder', 'deltoid'], 'front raise': ['shoulder', 'deltoid'], cuff: ['shoulder'], shrug: ['back', 'trap'], pulldown: ['back', 'lat'],
  row: ['back', 'lat'], dip: ['tricep'], wrist: ['forearm', 'grip'], hang: ['forearm', 'grip'], twist: ['ab', 'abs'],
}

/** Edits between two words, counting a swap of neighbours as one; stops caring past 2. */
function edits(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}
/** A slip in a word being typed counts against the start of the longer word too: "delt" typos in "deadl". */
const close = (q: string, w: string) => {
  const allowed = q.length >= 8 ? 2 : q.length >= 4 ? 1 : 0
  return allowed > 0 && q[0] === w[0] && (edits(q, w) <= allowed || (w.length > q.length && edits(q, w.slice(0, q.length)) <= allowed))
}

function wordScore(q: string, e: Entry, typos: boolean): number {
  if (e.name.includes(q)) return 10
  if (e.meta.includes(q)) return 8
  if (e.name.some(w => w.startsWith(q))) return 8
  if (e.alias.some(a => a.includes(q))) return 7
  if (e.alias.some(a => a.some(w => w.startsWith(q)))) return 6
  if (q.length >= 5 && e.joined.includes(q)) return 6
  if (q.length >= 3 && e.meta.some(w => w.startsWith(q))) return 5
  if (typos && [...e.name, ...e.alias.flat(), ...e.meta].some(w => close(q, w))) return 4
  return 0
}

export function queryWords(term: string): string[] {
  return nameWords(term.toLowerCase().split(/\s+/).map(w => SHORT[w.replace(/[^a-z0-9]/g, '')] ?? w).join(' '))
}

const passes = (i: CatalogItem, f: ExerciseFilter) => (!f.group || i.group === f.group) && (!f.equipment || i.equipment === f.equipment)

export function searchExercises(index: Entry[], term: string, filter: ExerciseFilter = { group: null, equipment: null }): SearchResult {
  const pool = index.filter(e => passes(e.item, filter))
  const words = queryWords(term)
  if (words.length === 0) return { items: pool.map(e => e.item), near: false }
  const key = [...new Set(words)].sort().join(' ')
  const phrase = ` ${words.join(' ')}`

  const rank = (typos: boolean, needed: number) => pool.flatMap(e => {
    const scores = words.map(w => wordScore(w, e, typos))
    const hit = scores.filter(s => s > 0).length
    if (hit < needed) return []
    const quality = scores.reduce((a, b) => a + b, 0) / words.length
    const covered = e.name.filter(w => words.some(q => w === q || w.startsWith(q))).length / e.name.length
    const exact = e.keys[0] === key ? 60 : e.keys.includes(key) ? 45 : 0
    return [{ item: e.item, score: hit * 100 + quality * 10 + covered * 20 + (words.length > 1 && e.phrases.includes(phrase) ? 20 : 0) + exact + e.standing }]
  }).sort((a, b) => b.score - a.score || (a.item.name < b.item.name ? -1 : 1)).map(x => x.item)

  for (const typos of [false, true]) {
    const items = rank(typos, words.length)
    if (items.length > 0) return { items, near: false }
  }
  return { items: words.length > 1 ? rank(true, Math.ceil(words.length / 2)).slice(0, 10) : [], near: true }
}

/** The exercise a typed name already means, if there is one: same words in any spelling or order. */
export function sameExercise(index: Entry[], name: string): CatalogItem | null {
  const key = [...new Set(queryWords(name))].sort().join(' ')
  return key ? index.find(e => e.keys.includes(key))?.item ?? null : null
}

/** Likely duplicates of an exercise among others the user logs: the names differ only in words that do not
 *  change the movement. Only a suggestion; the user decides. */
const MINOR = new Set(['machine', 'cable', 'barbell', 'dumbbell', 'plate', 'loaded', 'seated', 'standing', 'selectorized', 'the', 'with', 'grip', 'bodyweight', 'hand', 'elbow', 'lat', 'leverage', '45'])
const stack = (e: CatalogItem['equipment']) => (e === 'Cable' ? 'Machine' : e)
export function lookAlikes(item: CatalogItem, items: CatalogItem[]): CatalogItem[] {
  const core = (n: string) => [...new Set(nameWords(n).filter(w => !MINOR.has(w)))].sort().join(' ')
  const mine = core(item.name)
  return mine ? items.filter(i => i.id !== item.id && i.usage && i.group === item.group && core(i.name) === mine &&
    (!i.equipment || !item.equipment || stack(i.equipment) === stack(item.equipment))) : []
}

export type CatalogIndex = Entry[]
