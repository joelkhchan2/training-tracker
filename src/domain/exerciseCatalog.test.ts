import { describe, expect, it } from 'vitest'
import fixture from './exerciseCatalog.fixture.json'
import { alternatesFor, buildCatalog, describeExercise, exerciseUsage, findExercise, mostUsed, nameWords, sameNameKey, type CatalogRow } from './exerciseCatalog'
import { indexCatalog, lookAlikes, sameExercise, searchExercises } from './exerciseSearch'

/** The shipped catalog as migration 0022 leaves it, so ranking is judged on real names. */
const shipped: CatalogRow[] = (fixture as (string | number | null)[][]).map(([name, type, muscles, equipment, popularity, canonical]) => ({
  id: name as string, name: name as string, exerciseType: type as string, primaryMuscles: muscles as string | null, equipment: equipment as string | null,
  popularity: popularity as number | null, canonicalId: canonical as string | null, own: false, active: true,
}))
const row = (name: string, over: Partial<CatalogRow> = {}): CatalogRow => ({ id: name, name, canonicalId: null, own: false, active: true, exerciseType: null, primaryMuscles: null, equipment: null, popularity: null, ...over })
const log = (entries: [string, string, number?, number?][]) => ({
  sessions: entries.map(([, date], i) => ({ id: `s${i}`, date })),
  sets: entries.map(([exerciseName, , weight, seconds], i) => ({ sessionId: `s${i}`, exerciseName, weight: weight ?? null, reps: seconds ? null : 5, durationSeconds: seconds ?? null })),
})

const plain = buildCatalog(shipped)
const index = indexCatalog(plain)
const top = (q: string, n = 1, from = index) => searchExercises(from, q).items.slice(0, n).map(i => i.name)

describe('names', () => {
  it('reads every spelling of a name the same way', () => {
    for (const n of ['Pull-ups', 'pull up', 'PULLUPS', 'Pull Ups']) expect(nameWords(n)).toEqual(['pullup'])
    expect(sameNameKey('Incline Cable Flyes')).toBe(sameNameKey('cable incline fly'))
    expect(sameNameKey('Lat Pull-down')).toBe(sameNameKey('Lat Pulldowns'))
    expect(sameNameKey('Leg Press')).not.toBe(sameNameKey('Leg Raise'))
  })
})

describe('buildCatalog', () => {
  it('shows merged rows and spelling variants once, under the name the user logs', () => {
    const rows = [row('Push Up', { popularity: 100 }), row('Push-ups'), row('Squat'), row('Barbell Back Squat', { canonicalId: 'Squat' })]
    expect(buildCatalog(rows).map(i => i.name).sort()).toEqual(['Push Up', 'Squat'])
    const mine = buildCatalog(rows, exerciseUsage(log([['Push-ups', '2030-01-01']]), '2030-01-02'))
    expect(mine.map(i => i.name)).toContain('Push-ups')
    expect(mine.find(i => i.name === 'Push-ups')).toMatchObject({ ids: ['Push-ups', 'Push Up'], usage: { sessions: 1 } })
    expect(findExercise(mine, 'Barbell Back Squat', '')?.name).toBe('Squat')
  })
  it('leaves out retired rows and the row climbing records hang on', () => {
    expect(buildCatalog([row('Climbing'), row('Old', { active: false }), row('Row')]).map(i => i.name)).toEqual(['Row'])
  })
  it('works out muscle, equipment and set type where the catalog is empty or wrong', () => {
    const of = (name: string, over: Partial<CatalogRow> = {}) => buildCatalog([row(name, over)])[0]
    expect(of('Squat')).toMatchObject({ group: 'Legs', equipment: 'Barbell', exerciseType: 'weighted' })
    expect(of('Pull-ups')).toMatchObject({ group: 'Back', equipment: 'Bodyweight', exerciseType: 'bodyweight' })
    expect(of('Barbell Bench Press', { exerciseType: 'bodyweight' }).exerciseType).toBe('weighted')
    expect(of('Barbell Romanian Deadlift', { exerciseType: 'timed' }).exerciseType).toBe('weighted')
    expect(of('Dead Hang', { exerciseType: 'weighted' }).exerciseType).toBe('timed')
    expect(of('Plank Jack').exerciseType).not.toBe('timed')
    expect(describeExercise(of('Barbell Calf Raises', { primaryMuscles: 'shoulders, calves' }))).toBe('Calves · Barbell')
    expect(plain.filter(i => i.group === 'Other').length).toBeLessThan(5)
  })
  it('keeps the type of an exercise the user made', () => {
    expect(buildCatalog([row('Sled Drag', { own: true, exerciseType: 'timed' })])[0].exerciseType).toBe('timed')
  })
})

describe('usage', () => {
  it('counts recent sessions more, and enters sets the way they were logged lately', () => {
    const use = exerciseUsage(log([['Old Lift', '2029-01-01', 50], ['Old Lift', '2029-01-03', 50], ['Old Lift', '2029-01-05', 50], ['New Lift', '2030-01-01', 50],
      ['New Lift', '2030-01-03'], ['Hang', '2030-01-03', 0, 30], ['Loaded Hang', '2030-01-03', 20, 10], ['Tomorrow', '2030-02-01']]), '2030-01-05')
    expect(use.get('Old Lift')?.sessions).toBe(3)
    expect(use.get('New Lift')!.score).toBeGreaterThan(use.get('Old Lift')!.score)
    expect(use.get('New Lift')?.type).toBe('weighted') // one recent session had weight
    expect(use.get('Hang')?.type).toBe('timed')
    expect(use.get('Loaded Hang')?.type).toBe('weighted_time')
    expect(use.has('Tomorrow')).toBe(false)
  })
  it('puts what the user trains first, in the list, in search and in stand-ins, whatever it is', () => {
    const often = Array.from({ length: 12 }, (_, i): [string, string, number] => ['Landmine Bicep Curl', `2033-03-${String(i + 1).padStart(2, '0')}`, 40])
    const items = buildCatalog(shipped, exerciseUsage(log(often), '2033-03-20'))
    expect(items[0].name).toBe('Landmine Bicep Curl')
    expect(mostUsed(items).map(i => i.name)).toEqual(['Landmine Bicep Curl'])
    expect(top('curl', 1, indexCatalog(items))).toEqual(['Landmine Bicep Curl'])
    expect(alternatesFor(findExercise(items, null, 'Hammer Curl'), items)[0].name).toBe('Landmine Bicep Curl')
  })
})

describe('search on the shipped catalog', () => {
  it.each([
    ['squat', 'Squat'], ['bench', 'Bench Press'], ['bench press', 'Bench Press'], ['press bench', 'Bench Press'], ['pullup', 'Pull-ups'], ['pull ups', 'Pull-ups'], ['chin up', 'Chin-ups'],
    ['push up', 'Push-ups'], ['ohp', 'Overhead Press'], ['rdl', 'Romanian Deadlift'], ['db bench', 'Dumbbell Bench Press'], ['bench dumbbell', 'Dumbbell Bench Press'],
    ['lat pulldown', 'Lat Pull-down'], ['facepull', 'Face Pulls'], ['legpress', 'Leg Press'], ['toes to bar', 'Toe to Bars'], ['t2b', 'Toe to Bars'], ['dips', 'Parallel Bar Dips'],
    ['ab wheel', 'Ab Wheel Roll-out'], ['barbell back squat', 'Squat'], ['calf raises', 'Calf Raise'], ['bulgarian', 'Bulgarian Split Squat'], ['incline db press', 'Incline Dumbbell Press'],
    ['dumbbell row', 'Dumbbell Row'], ['hack squat', 'Hack Squat'], ['trap bar', 'Trap Bar Deadlift'], ['hammer curl', 'Dumbbell Hammer Curl'], ['curl', 'Dumbbell Curl'], ['lunge', 'Walking Lunge'], ['row', 'Barbell Row'], ['shoulder press', 'Dumbbell Shoulder Press'],
    ['sqaut', 'Squat'], ['deadlfit', 'Barbell Deadlift'], ['dumbell curl', 'Dumbbell Curl'], ['benhc', 'Bench Press'],
  ])('%s finds %s first', (query, name) => expect(top(query)).toEqual([name]))

  it('finds by muscle and equipment words', () => {
    const all = (q: string) => searchExercises(index, q).items
    expect(all('abs').every(i => i.group === 'Core')).toBe(true)
    expect(all('hamstring').map(i => i.name)).toEqual(expect.arrayContaining(['Romanian Deadlift', 'Lying Leg Curl']))
    expect(all('kettlebell shoulders').length).toBeGreaterThan(0)
  })
  it('filters by group and equipment, with and without words', () => {
    const chest = searchExercises(index, '', { group: 'Chest', equipment: 'Dumbbell' }).items
    expect(chest[0].name).toBe('Dumbbell Bench Press')
    expect(chest.every(i => i.group === 'Chest' && i.equipment === 'Dumbbell')).toBe(true)
    expect(searchExercises(index, 'press', { group: 'Legs', equipment: null }).items[0].name).toBe('Leg Press')
  })
  it('offers the nearest when nothing has every word, and nothing for nonsense', () => {
    const r = searchExercises(index, 'moonwalk squat')
    expect(r.near).toBe(true)
    expect(r.items[0].name).toBe('Squat')
    expect(searchExercises(index, 'xqzv')).toEqual({ items: [], near: true })
  })
  it('takes any text as plain text', () => {
    for (const q of ['%', '_', '(', '\\', '  ', '💪', '45°', '*.*']) expect(() => searchExercises(index, q)).not.toThrow()
  })
  it('knows a typed name that already exists', () => {
    expect(sameExercise(index, 'pushups')?.name).toBe('Push-ups')
    expect(sameExercise(index, 'Curl, Dumbbell')?.name).toBe('Dumbbell Curl')
    expect(sameExercise(index, 'Moonwalk Squat')).toBeNull()
    expect(sameExercise(index, ' ')).toBeNull()
  })
  it('is quick enough for every keystroke', () => {
    const start = performance.now()
    for (const q of ['b', 'be', 'ben', 'benc', 'bench', 'bench p', 'zzzz zzzz', 'dumbell shuolder pres']) searchExercises(index, q)
    expect(performance.now() - start).toBeLessThan(800) // about 40 ms in practice
  })
})

describe('stand-ins and look-alikes', () => {
  it('suggests the same movement for lifts the catalog says nothing about', () => {
    const names = (n: string) => alternatesFor(findExercise(plain, null, n), plain).map(i => i.name)
    expect(names('Squat')).toContain('Leg Press')
    expect(names('Pull-ups')).toEqual(expect.arrayContaining(['Chin-ups', 'Lat Pull-down']))
    expect(names('Squat')).not.toContain('Squat')
    expect(alternatesFor(null, plain)).toEqual([])
  })
  it('points out logged exercises that may be the same one, never a different load', () => {
    const names = ['Machine Pulldown', 'Machine Plate Loaded Pulldown', 'Barbell Curl', 'Dumbbell Curl', 'Leg Press']
    const items = buildCatalog(shipped, exerciseUsage(log(names.map(n => [n, '2030-01-01', 50])), '2030-01-02'))
    const like = (n: string) => lookAlikes(findExercise(items, null, n)!, items).map(i => i.name)
    expect(like('Machine Pulldown')).toEqual(['Machine Plate Loaded Pulldown'])
    expect(like('Barbell Curl')).toEqual([])
    expect(like('Leg Press')).toEqual([])
  })
})
