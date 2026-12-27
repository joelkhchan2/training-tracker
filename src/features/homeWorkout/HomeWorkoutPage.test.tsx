import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { usePrefs } from '../settings/usePrefs'
import { DEFAULT_PREFS } from '../settings/prefs'
import { HomeWorkoutPage } from './HomeWorkoutPage'
import { useHomeWorkoutDraft } from './homeWorkoutDraftStore'

const { mutateAsync, resolveExercisesByName } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  resolveExercisesByName: vi.fn(),
}))
const nav = vi.fn()

vi.mock('../../data/mutations', () => ({ useSaveWorkout: () => ({ mutateAsync, isPending: false }) }))
vi.mock('../../data/resolveDraftExercises', () => ({ resolveExercisesByName }))
vi.mock('../../lib/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }))
// The victory screen has its own tests; here it only has to appear and lead on.
vi.mock('../game/useGameBefore', () => ({ useGameBefore: () => null }))
vi.mock('../game/SavedScreen', () => ({
  SavedScreen: ({ title, doneTo }: { title: string; doneTo: string }) => <div><p>{title}</p><button onClick={() => nav(doneTo)}>Done</button></div>,
}))
vi.mock('../workout/ExercisePickerSheet', () => ({
  ExercisePickerSheet: ({ onPick }: { onPick: (p: object) => void }) => <>
    <button onClick={() => onPick({ exerciseName: 'Plank', kind: 'strength', exerciseType: 'timed' })}>pick plank</button>
    <button onClick={() => onPick({ exerciseName: 'Push Up', kind: 'bodyweight' })}>pick push up</button>
  </>,
}))
vi.mock('react-router-dom', () => ({ useNavigate: () => nav }))

beforeEach(() => {
  localStorage.clear()
  usePrefs.setState(DEFAULT_PREFS)
  useHomeWorkoutDraft.getState().reset()
  mutateAsync.mockReset()
  mutateAsync.mockResolvedValue({ sessionId: 's1' })
  resolveExercisesByName.mockReset()
  resolveExercisesByName.mockImplementation(async (items: { name: string }[]) =>
    Object.fromEntries(items.map((it) => [it.name, `ex-${it.name}`])),
  )
  nav.mockReset()
})

describe('HomeWorkoutPage', () => {
  it('shows the template with three sets each and no timer; Finish waits for a logged set', () => {
    render(<HomeWorkoutPage />)
    for (const name of ['Push-ups', 'Chin-ups', 'Toe to Bars', 'Hanging Oblique Knee Raise']) {
      expect(screen.getByText(name)).toBeInTheDocument()
      expect(screen.getByLabelText(`${name} set 3 reps`)).toHaveValue('0')
    }
    expect(screen.queryByText(/\d+:\d\d/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Push-ups set 1 reps'), { target: { value: '20' } })
    expect(screen.getByRole('button', { name: 'Finish' })).not.toBeDisabled()
  })

  it('remembers entered reps across closing and reopening the screen', () => {
    const { unmount } = render(<HomeWorkoutPage />)
    fireEvent.change(screen.getByLabelText('Chin-ups set 2 reps'), { target: { value: '8' } })
    unmount()
    render(<HomeWorkoutPage />)
    expect(screen.getByLabelText('Chin-ups set 2 reps')).toHaveValue('8')
    expect(JSON.parse(localStorage.getItem('tt-home-workout-draft')!).state.exercises[1].reps).toEqual([0, 8, 0])
  })

  it('adds and removes sets', () => {
    render(<HomeWorkoutPage />)
    fireEvent.click(screen.getAllByRole('button', { name: '+ Add set' })[0])
    expect(screen.getByLabelText('Push-ups set 4 reps')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Push-ups set 4' }))
    expect(screen.queryByLabelText('Push-ups set 4 reps')).not.toBeInTheDocument()
  })

  it('Finish saves an untimed "Home workout" with only the logged sets, then clears the draft', async () => {
    render(<HomeWorkoutPage />)
    fireEvent.change(screen.getByLabelText('Push-ups set 1 reps'), { target: { value: '20' } })
    fireEvent.change(screen.getByLabelText('Push-ups set 3 reps'), { target: { value: '15' } })
    fireEvent.change(screen.getByLabelText('Toe to Bars set 1 reps'), { target: { value: '8' } })
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(resolveExercisesByName).toHaveBeenCalledWith(
      [{ name: 'Push-ups', kind: 'bodyweight' }, { name: 'Toe to Bars', kind: 'bodyweight' }],
      'user-1',
    )
    const [payload] = mutateAsync.mock.calls[0]
    expect(payload.adhoc).toBe(true)
    expect(payload.session).toMatchObject({ discipline: 'strength', session_type: 'Home workout', program_variant: null })
    expect(payload.session).not.toHaveProperty('duration_minutes')
    expect(payload.session).not.toHaveProperty('start_time')
    expect(payload.sets.map((s: { exercise_id: string; set_number: number; reps: number; weight: number | null }) =>
      [s.exercise_id, s.set_number, s.reps, s.weight])).toEqual([
      ['ex-Push-ups', 1, 20, null],
      ['ex-Push-ups', 2, 15, null],
      ['ex-Toe to Bars', 1, 8, null],
    ])
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
    expect(nav).toHaveBeenCalledWith('/history')
    expect(useHomeWorkoutDraft.getState().exercises[0].reps).toEqual([0, 0, 0])
  })

  it('keeps the draft and shows an error when the save fails', async () => {
    mutateAsync.mockRejectedValueOnce(new Error('offline'))
    render(<HomeWorkoutPage />)
    fireEvent.change(screen.getByLabelText('Push-ups set 1 reps'), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('offline')
    expect(useHomeWorkoutDraft.getState().exercises[0].reps).toEqual([20, 0, 0])
    expect(nav).not.toHaveBeenCalled()
  })
})

describe('editing the list', () => {
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const names = () => useHomeWorkoutDraft.getState().exercises.map((e) => e.exerciseName)

  it('adds, reorders and removes exercises, and remembers the list', () => {
    render(<HomeWorkoutPage />)
    click('Edit list')
    click('+ Add exercise')
    click('pick plank')
    click('Move Plank up')
    click('Remove Chin-ups')
    fireEvent.change(screen.getByLabelText('Push-ups sets'), { target: { value: '5' } })
    click('Done')
    expect(screen.getByLabelText('Push-ups set 5 reps')).toBeInTheDocument()
    expect(names()).toEqual(['Push-ups', 'Toe to Bars', 'Plank', 'Hanging Oblique Knee Raise'])
    expect(JSON.parse(localStorage.getItem('tt-prefs')!).homeWorkout[2]).toEqual({ exerciseName: 'Plank', kind: 'bodyweight', sets: 3, timed: true })
  })

  it('does not add an exercise twice under another spelling', () => {
    render(<HomeWorkoutPage />)
    click('Edit list')
    click('+ Add exercise')
    click('pick push up')
    expect(screen.getByRole('status')).toHaveTextContent('Push Up is already in your list.')
    expect(usePrefs.getState().homeWorkout).toHaveLength(4)
  })

  it('keeps logged sets of a removed exercise until they are saved', async () => {
    render(<HomeWorkoutPage />)
    fireEvent.change(screen.getByLabelText('Chin-ups set 1 reps'), { target: { value: '9' } })
    click('Edit list')
    click('Remove Chin-ups')
    click('Remove Toe to Bars')
    click('Done')
    expect(screen.getByText(/No longer in your list/)).toBeInTheDocument()
    expect(names()).toEqual(['Push-ups', 'Hanging Oblique Knee Raise', 'Chin-ups'])
    click('Finish')
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync.mock.calls[0][0].sets).toMatchObject([{ exercise_id: 'ex-Chin-ups', reps: 9 }])
    await screen.findByText('Home workout saved')
    expect(names()).toEqual(['Push-ups', 'Hanging Oblique Knee Raise'])
  })

  it('saves held sets as time, not reps', async () => {
    usePrefs.getState().setHomeWorkout([{ exerciseName: 'Plank', kind: 'bodyweight', sets: 1, timed: true }])
    render(<HomeWorkoutPage />)
    fireEvent.change(screen.getByLabelText('Plank set 1 seconds'), { target: { value: '45' } })
    click('Finish')
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    expect(mutateAsync.mock.calls[0][0].sets).toMatchObject([{ reps: null, duration_seconds: 45, weight: null }])
  })

  it('can be emptied', () => {
    usePrefs.getState().setHomeWorkout([])
    render(<HomeWorkoutPage />)
    expect(screen.getByText(/Your list is empty/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Finish' })).toBeDisabled()
  })
})
