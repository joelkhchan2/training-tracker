import { readdirSync, readFileSync, statSync } from 'fs'
import { join } from 'path'
import { describe, expect, it, vi } from 'vitest'
import { addDays, ACHIEVEMENTS, computeGame, emptyGameState } from '../domain/game'
import { insightText } from '../features/progress/insightText'
import { buildTraining } from './training'

vi.mock('./supabase', () => ({ getSupabase: () => ({}) }))

/** The app must keep itself up to date from the log. This athlete shares nothing with whoever the code
 *  was written for: another decade, other lifts, harder grades. If a screen needs a code change to
 *  describe them, these tests fail. */
const TODAY = '2033-05-20'
const ago = (n: number) => addDays(TODAY, -n)
type Day = { date: string; sets?: [string, number | null, number][]; climbs?: [string, number, number][] }
function athlete(days: Day[]) {
  const sessions = days.map((d, i) => ({ id: `s${i}`, date: d.date, at: `${d.date}T10:00:00.000Z`, discipline: d.climbs ? 'climbing' : 'strength', sessionType: null, bodyWeight: 180, durationMinutes: null }))
  return {
    sessions, cardio: [], checkins: [], seededPrs: [],
    sets: days.flatMap((d, i) => (d.sets ?? []).map(([exerciseName, weight, reps]) => ({ sessionId: `s${i}`, exerciseName, weight, reps, durationSeconds: null, isWarmup: false }))),
    climbs: days.flatMap((d, i) => (d.climbs ?? []).map(([grade, count, attempts]) => ({ sessionId: `s${i}`, grade, count, attempts, repeatCount: 0, repeatAttempts: 0 }))),
  }
}
const LOG = athlete([
  ...[100, 90, 80, 70].map(n => ({ date: ago(n), sets: [['Sandbag Carry Press', 100, 5], ['Zercher Squat', 200, 5]] as [string, number, number][] })),
  ...[40, 30, 20, 10].map(n => ({ date: ago(n), sets: [['Sandbag Carry Press', 130, 5], ['Zercher Squat', 200, 5]] as [string, number, number][] })),
  { date: ago(120), climbs: [['V9', 1, 9]] }, { date: ago(15), climbs: [['V9', 4, 12], ['V10', 0, 7]] },
])
const text = (log: Parameters<typeof buildTraining>[0], today = TODAY) => buildTraining(log, today).insights.map(i => insightText(i, today, 'lb').join(' '))

describe('the app describes any athlete from the log alone', () => {
  it('words progress on lifts and grades nobody wrote code for', () => {
    expect(text(LOG)).toEqual([
      'Time off last session 10 days ago',
      'V9 4 sends in 90 days, up from 1 before',
      'V10 7 tries in 90 days, not sent yet',
      'Sandbag Carry Press up 35 lb to 152 lb',
    ])
  })

  it('changes by itself when the next session is logged', () => {
    const next = athlete([{ date: TODAY, sets: [['Zercher Squat', 260, 5]] }])
    const later = { ...LOG, sessions: [...LOG.sessions, ...next.sessions.map(s => ({ ...s, id: 'new' }))], sets: [...LOG.sets, ...next.sets.map(s => ({ ...s, sessionId: 'new' }))] }
    expect(text(later)).toContain('Zercher Squat up 70 lb to 303 lb')
    expect(text(later)).toContain('1 new best in 4 weeks: Zercher Squat')
  })

  it('notices a break without being told', () => {
    expect(text(LOG, addDays(TODAY, 20))[0]).toBe('Time off last session 30 days ago')
  })
})

describe('achievements never run out', () => {
  const game = (log: ReturnType<typeof athlete>) => computeGame({ ...log, userId: 'u', questCompletions: [], state: emptyGameState(), today: TODAY, now: `${TODAY}T20:00:00.000Z` })

  it('always lists a next step after the last authored one', () => {
    const big = athlete([{ date: ago(3), sets: [['Bench Press', 405, 1]] }])
    const bench = game(big).achievements.filter(a => a.def.metric === 'lift.max.bench')
    expect(bench.filter(a => !a.unlockedAt).map(a => a.def.threshold)).toEqual([450])
  })

  it('opens goals for a grade the first time it is sent, up to V17', () => {
    expect(game(LOG).achievements.some(a => a.def.metric === 'climb.sendsFrom.9')).toBe(true)
    expect(game(LOG).achievements.some(a => a.def.metric === 'climb.sendsFrom.10')).toBe(false)
    expect(ACHIEVEMENTS.some(a => a.name === 'Send V17')).toBe(true)
  })

  it('has unique keys, a name and rising steps on every ladder', () => {
    expect(new Set(ACHIEVEMENTS.map(a => a.key)).size).toBe(ACHIEVEMENTS.length)
    expect(ACHIEVEMENTS.filter(a => !a.name.trim() || /undefined|NaN/.test(a.name + a.desc)).map(a => a.key)).toEqual([])
    const last = new Map<string, number>()
    for (const a of ACHIEVEMENTS) { expect(a.threshold, a.key).toBeGreaterThan(last.get(a.metric) ?? 0); last.set(a.metric, a.threshold) }
  })
})

it('no screen or rule carries a hand-written date', () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap(f => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : [] })
  // Release dates of game rules and achievements are data the engine needs, not status text.
  const allowed = /game[\\/](rules|achievements)\.ts$/
  const src = join(__dirname, '..')
  const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
  expect(files(src).filter(f => !allowed.test(f) && /\b20\d\d-\d\d-\d\d\b/.test(code(f)))).toEqual([])
})
