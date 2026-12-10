import { beforeEach, describe, expect, it } from 'vitest'
import { useSessionStore } from '../workout/sessionStore'
import { useHomeWorkoutDraft } from './homeWorkoutDraftStore'
import { migrateLegacyHomeSession } from './migrateLegacyHomeSession'

function legacyHomeSession(reps: Record<string, (number | null)[]>) {
  useSessionStore.getState().startAdHoc({ clientId: 'legacy', startedAt: '2026-12-09T08:00:00.000Z' })
  for (const [name, r] of Object.entries(reps)) {
    useSessionStore.getState().addExercise({ exerciseName: name, kind: 'bodyweight' })
    const exIdx = useSessionStore.getState().exercises.length - 1
    r.forEach((v, setIdx) => useSessionStore.getState().updateSet(exIdx, setIdx, { reps: v }, false))
  }
  useSessionStore.setState({ sessionType: 'Home workout' })
}

beforeEach(() => {
  localStorage.clear()
  useSessionStore.getState().reset()
  useHomeWorkoutDraft.getState().reset()
})

describe('migrateLegacyHomeSession', () => {
  it('moves an old home session out of the shared session store into the home draft', () => {
    legacyHomeSession({ 'Push-ups': [20, 18, null], 'Chin-ups': [null, null, null] })
    useHomeWorkoutDraft.getState().setReps(0, 0, 25) // already logged in the new draft: kept
    migrateLegacyHomeSession()

    expect(useSessionStore.getState().status).not.toBe('active')
    const draft = useHomeWorkoutDraft.getState().exercises
    expect(draft[0]).toMatchObject({ exerciseName: 'Push-ups', reps: [25, 20, 18] })
    expect(draft[1].reps).toEqual([0, 0, 0])
  })

  it('leaves any other in-progress session alone', () => {
    useSessionStore.getState().startAdHoc({ clientId: 'gym', startedAt: '2026-12-09T08:00:00.000Z' })
    useSessionStore.getState().addExercise({ exerciseName: 'Squat', kind: 'strength' })
    migrateLegacyHomeSession()
    expect(useSessionStore.getState().exercises.map((e) => e.exerciseName)).toEqual(['Squat'])
    expect(useHomeWorkoutDraft.getState().exercises[0].reps).toEqual([0, 0, 0])
  })
})
