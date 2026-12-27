import { describe, expect, it } from 'vitest'
import { nextTarget, repRange, type PastSession } from './progression'

const s = (date: string, weight: number | null, reps: number[], sessionType = 'A'): PastSession => ({ date, sessionType, sets: reps.map(r => ({ weight, reps: r, durationSeconds: null, isWarmup: false })) })
const slot = { reps: 5, sets: 4, note: 'Weight = added load. 4 sets of 3-5 reps.', sessionType: 'A' }

describe('repRange', () => {
  it('reads the range a note asks for and ignores reps in reserve', () => {
    expect(repRange('Back-off: 8-12 reps, stop 1-3 reps short of failure.')).toEqual([8, 12])
    expect(repRange('10–12 reps, 1-3 RIR.')).toEqual([10, 12])
    expect(repRange('2-3 reps in reserve')).toBeNull()
    expect(repRange('Hold for time')).toBeNull()
    expect(repRange(undefined)).toBeNull()
  })
})

describe('nextTarget', () => {
  it('adds the jump this lifter has used before once every set hits the top', () => {
    expect(nextTarget([s('2031-02-08', 35, [5, 5, 5, 5]), s('2031-02-01', 32.5, [5, 5, 5, 5])], slot)).toMatchObject({ kind: 'add', weight: 37.5, from: 35, reps: 5 })
    expect(nextTarget([s('2031-02-08', 35, [5, 5, 5, 5])], slot)).toMatchObject({ kind: 'add', weight: 40 })
  })
  it('repeats the weight until then, and never on fewer sets than planned', () => {
    expect(nextTarget([s('2031-02-08', 35, [5, 5, 4, 3])], slot)).toMatchObject({ kind: 'repeat', weight: 35, last: [5, 5, 4, 3] })
    expect(nextTarget([s('2031-02-08', 35, [5, 5])], slot)).toMatchObject({ kind: 'repeat' })
  })
  it('drops back after 6 sessions without a gain, and not while reps still climb', () => {
    const flat = Array.from({ length: 6 }, (_, i) => s(`2031-02-${20 - i}`, 50, [4, 4, 4, 3]))
    expect(nextTarget(flat, slot)).toMatchObject({ kind: 'deload', weight: 45, from: 50, sessions: 6 })
    expect(nextTarget([s('2031-02-21', 50, [5, 4, 4, 4]), ...flat.slice(0, 5)], slot)).toMatchObject({ kind: 'repeat' })
  })
  it('compares with the same program day when it was logged there', () => {
    const history = [s('2031-02-09', null, [14, 10], 'Ad-hoc'), s('2031-02-08', 35, [5, 5, 5, 4])]
    expect(nextTarget(history, slot)).toMatchObject({ kind: 'repeat', weight: 35, sameDay: true })
    expect(nextTarget(history, { ...slot, sessionType: 'B' })).toMatchObject({ kind: 'reps', last: [14, 10], sameDay: false })
  })
  it('uses the back-off weight, not the ramp of single sets before it', () => {
    const day: PastSession = { date: '2031-02-08', sets: [[135, 5], [155, 5], [175, 5], [140, 12], [140, 12], [140, 12]].map(([weight, reps]) => ({ weight, reps, durationSeconds: null, isWarmup: false })) }
    expect(nextTarget([day], { reps: 10, sets: 3, note: '8-12 reps' })).toMatchObject({ kind: 'add', weight: 145, from: 140, reps: 12 })
  })
  it('leaves out a ramp-up set done at the same weight', () => {
    expect(nextTarget([s('2031-02-08', 115, [3, 10, 10, 10])], { reps: 10, sets: 3, note: '8-12 reps' })).toMatchObject({ kind: 'repeat', last: [10, 10, 10] })
  })
  it('moves on from reps far past the range, even on a short day', () => {
    expect(nextTarget([s('2031-02-08', null, [22, 18])], { reps: 10, sets: 3, note: '8-12 reps' })).toMatchObject({ kind: 'reps', done: true })
  })
  it('counts reps for bodyweight work and time for holds', () => {
    expect(nextTarget([s('2031-02-08', null, [10, 9, 8])], { reps: 10, sets: 3, note: '8-12 reps' })).toMatchObject({ kind: 'reps', last: [10, 9, 8], top: 12, done: false })
    expect(nextTarget([s('2031-02-08', null, [12, 12, 12])], { reps: 10, sets: 3, note: '8-12 reps' })).toMatchObject({ kind: 'reps', done: true })
    const hold = (date: string, sec: number): PastSession => ({ date, sets: [{ weight: null, reps: null, durationSeconds: sec, isWarmup: false }] })
    expect(nextTarget([hold('2031-02-08', 10), hold('2031-02-01', 18)], { reps: null, sets: 1 })).toMatchObject({ kind: 'hold', last: [10], best: 18 })
  })
  it('says nothing without history', () => expect(nextTarget([], slot)).toBeNull())
})
