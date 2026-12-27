import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { applyAutofill, buildExerciseHistory } from '../../data/exerciseHistory'
import type { PrescribedExercise } from '../../domain/types'
import { NextTargetLine } from './NextTargetLine'
import { useSessionStore } from './sessionStore'

const row = (session: string, date: string, type: string, n: number, weight: number | null, reps: number) => ({ session_id: session, date, session_type: type, set_number: n, weight, reps, duration_seconds: null, is_warmup: false })
const history = (rows: ReturnType<typeof row>[]) => buildExerciseHistory(rows, 40)

/** The real path: the plan, filled in with last session's numbers, started, then rendered. */
function line(ex: PrescribedExercise, h: ReturnType<typeof history>, unit: 'lb' | 'kg' = 'lb') {
  const last = h[0]?.sets ?? []
  useSessionStore.getState().startFromPrescription(applyAutofill([ex], { [ex.exerciseName]: last }), { sessionType: 'Gym A', dayName: 'Gym A', dayIndex: 1, clientId: 'c', startedAt: '2031-01-01T10:00:00Z' } as never)
  const { container } = render(<NextTargetLine exercise={useSessionStore.getState().exercises[0]} history={h} sessionType="Gym A" unit={unit} />)
  return container.textContent
}
const PULLUPS: PrescribedExercise = { exerciseName: 'Pull-ups', note: '4 sets of 3-5 reps.', sets: [{ reps: 5 }, { reps: 5 }, { reps: 5 }, { reps: 5 }] }
const day = (reps: number[]) => history(reps.map((r, i) => row('a', '2031-01-01', 'Gym A', i + 1, 35, r)))

describe('NextTargetLine', () => {
  it('follows the log even after last session\'s weight was filled into the plan', () => {
    expect(line(PULLUPS, day([5, 5, 5, 5]))).toBe('Next: 40 lb. You hit 5 on all 4 sets last Gym A at 35 lb.')
    expect(line(PULLUPS, day([5, 5, 4, 3]))).toBe('Next: 35 lb again. Hit 5 on all 4 sets to move up (last Gym A: 5, 5, 4, 3).')
  })
  it('uses the unit chosen', () => expect(line(PULLUPS, day([5, 5, 4, 3]), 'kg')).toContain('15.9 kg again'))
  it('stays out of the way when the program sets the weight or there is no history', () => {
    expect(line({ exerciseName: 'Squat', sets: [{ weight: 200, reps: 5 }] }, day([5]))).toBe('')
    expect(line(PULLUPS, [])).toBe('')
  })
})
