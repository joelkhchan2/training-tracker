import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { CardioLogPage } from './CardioLogPage'

const { useLogCardio } = vi.hoisted(() => ({ useLogCardio: vi.fn() }))
const { useProfile } = vi.hoisted(() => ({ useProfile: vi.fn() }))
const { useActiveWorkout } = vi.hoisted(() => ({ useActiveWorkout: vi.fn() }))
const nav = vi.fn()
let locationState: unknown = null

vi.mock('../../data/logCardio', () => ({ useLogCardio }))
vi.mock('../../data/profile', () => ({ useProfile }))
vi.mock('../../data/queries', () => ({ useActiveWorkout }))
vi.mock('../../lib/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }))
// The victory screen has its own tests; here it only has to appear and lead on.
vi.mock('../game/useGameBefore', () => ({ useGameBefore: () => null }))
vi.mock('../game/SavedScreen', () => ({
  SavedScreen: ({ title, doneTo }: { title: string; doneTo: string }) => <div><p>{title}</p><button onClick={() => nav(doneTo)}>Done</button></div>,
}))
vi.mock('react-router-dom', () => ({
  useNavigate: () => nav,
  useLocation: () => ({ state: locationState }),
  Navigate: ({ to }: { to: string }) => <div>redirect-to-{to}</div>,
}))

const mutate = vi.fn()

// Two days so buildSavePlan's real advanceCursor moves dayIndex 0 -> 1 within the same
// week/cycle (a single-day program would wrap to a new cycle instead — see task-6-report.md).
const cardioBundle = {
  program: {
    name: 'Mixed',
    discipline: 'mixed',
    days: [
      { name: 'Run', discipline: 'cardio', target: '5k easy', exercises: [] },
      { name: 'Rest', discipline: 'strength', exercises: [] },
    ],
  },
  cursor: { dayIndex: 0, week: 1, cycle: 1 },
}

beforeEach(() => {
  mutate.mockReset()
  nav.mockReset()
  locationState = null
  useLogCardio.mockReturnValue({ mutate, isPending: false })
  useProfile.mockReturnValue({ data: { enabled_disciplines: ['strength', 'cardio'] }, isLoading: false })
  useActiveWorkout.mockReturnValue({ data: undefined })
})

describe('CardioLogPage', () => {
  it('redirects to Home when cardio is not enabled', () => {
    useProfile.mockReturnValue({ data: { enabled_disciplines: ['strength'] }, isLoading: false })
    render(<CardioLogPage />)
    expect(screen.getByText('redirect-to-/')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Activity' })).not.toBeInTheDocument()
  })

  it('the in-session "+ Log" button offers Strength and Climbing but not Cardio (current page)', () => {
    useProfile.mockReturnValue({ data: { enabled_disciplines: ['strength', 'climbing', 'cardio'] }, isLoading: false })
    render(<CardioLogPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Log another session' }))
    expect(screen.getByRole('button', { name: 'Strength workout' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Climbing' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cardio' })).not.toBeInTheDocument()
  })

  it('picking Climbing from the in-session menu navigates there', () => {
    useProfile.mockReturnValue({ data: { enabled_disciplines: ['strength', 'climbing', 'cardio'] }, isLoading: false })
    render(<CardioLogPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Log another session' }))
    fireEvent.click(screen.getByRole('button', { name: 'Climbing' }))
    expect(nav).toHaveBeenCalledWith('/climbing/new')
  })

  it('shows a pace preview once duration and distance are set', () => {
    render(<CardioLogPage />)
    // Defaults: activity Run, 30:00. Set distance to 5 → 30min/5km = 6:00 /km.
    fireEvent.change(screen.getByLabelText('Distance (km, optional)'), { target: { value: '5' } })
    expect(screen.getByText('Pace: 6:00 /km')).toBeInTheDocument()
  })

  it('reveals a custom activity field when Other is chosen', () => {
    render(<CardioLogPage />)
    expect(screen.queryByLabelText('Activity name')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Other' }))
    expect(screen.getByLabelText('Activity name')).toBeInTheDocument()
  })

  it('saves a valid entry via the RPC hook with the expected payload', () => {
    render(<CardioLogPage />)
    fireEvent.change(screen.getByLabelText('Distance (km, optional)'), { target: { value: '5.2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate).toHaveBeenCalledTimes(1)
    const [payload] = mutate.mock.calls[0]
    expect(payload).toMatchObject({ activity: 'Run', durationMinutes: 30, durationSeconds: 1800, distanceKm: 5.2, notes: null })
    expect(typeof payload.clientId).toBe('string')
    expect(payload.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('logs any of the listed activities, with the time to the second', () => {
    render(<CardioLogPage />)
    for (const name of ['Run', 'Walk', 'Bike', 'Swim', 'Row', 'Hike', 'Elliptical', 'Stairs', 'Other']) expect(screen.getByRole('button', { name })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Swim' }))
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '27' } })
    fireEvent.change(screen.getByLabelText('Seconds'), { target: { value: '52' } })
    fireEvent.change(screen.getByLabelText('Distance (m, optional)'), { target: { value: '1500' } })
    expect(screen.getByText('Pace: 1:51 /100 m')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate.mock.calls[0][0]).toMatchObject({ activity: 'Swim', durationSeconds: 1672, durationMinutes: 28, distanceKm: 1.5 })
  })

  it('keeps the distance when the activity changes, in the units of the new one', () => {
    render(<CardioLogPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Row' }))
    fireEvent.change(screen.getByLabelText('Distance (m, optional)'), { target: { value: '7500' } })
    expect(screen.getByText('Pace: 2:00 /500 m')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Bike' }))
    expect(screen.getByLabelText('Distance (km, optional)')).toHaveValue('7.5')
    expect(screen.getByText('Speed: 15.0 km/h')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Run' }))
    expect(screen.getByText('Pace: 4:00 /km')).toBeInTheDocument()
  })

  it('reuses the same clientId across repeated saves (idempotent retry)', () => {
    render(<CardioLogPage />)
    fireEvent.change(screen.getByLabelText('Distance (km, optional)'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate).toHaveBeenCalledTimes(2)
    expect(mutate.mock.calls[0][0].clientId).toBe(mutate.mock.calls[1][0].clientId)
  })

  it('blocks save and shows an error when Other is selected but no name is typed', () => {
    render(<CardioLogPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Other' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('blocks save and shows an error when duration is set to 0', () => {
    render(<CardioLogPage />)
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('sends distanceKm: null when the distance is left at its default of 0', () => {
    render(<CardioLogPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate).toHaveBeenCalledTimes(1)
    const [payload] = mutate.mock.calls[0]
    expect(payload).toMatchObject({ distanceKm: null })
  })

  it('program-linked: passes cursor params and routes to / on save', () => {
    locationState = { programLinked: true }
    useActiveWorkout.mockReturnValue({ data: cardioBundle })
    mutate.mockImplementation((_input, opts) => opts.onSuccess('sess-1'))
    render(<CardioLogPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const [payload] = mutate.mock.calls[0]
    expect(payload.nextCursor).toEqual({ dayIndex: 1, week: 1, cycle: 1 })
    expect(payload.lastAdvanceKey).toBe('1-1-1')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(nav).toHaveBeenCalledWith('/')
  })

  it('program-linked: Save is disabled until the bundle resolves', () => {
    locationState = { programLinked: true }
    useActiveWorkout.mockReturnValue({ data: undefined })
    render(<CardioLogPage />)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('ad-hoc: passes no cursor params and routes to /history', () => {
    mutate.mockImplementation((_input, opts) => opts.onSuccess('sess-2'))
    render(<CardioLogPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    const [payload] = mutate.mock.calls[0]
    expect(payload.nextCursor).toBeUndefined()
    expect(screen.getByText('Cardio saved')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(nav).toHaveBeenCalledWith('/history')
  })

  it('logged from the + menu on a cardio day, it completes that day unless unticked', () => {
    useActiveWorkout.mockReturnValue({ data: cardioBundle })
    render(<CardioLogPage />)
    const box = screen.getByRole('checkbox', { name: /Counts as today's program day \(Run\)/ })
    expect(box).toBeChecked()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate.mock.calls[0][0].nextCursor).toEqual({ dayIndex: 1, week: 1, cycle: 1 })
    fireEvent.click(box)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate.mock.calls[1][0].nextCursor).toBeUndefined()
  })

  it('refuses a future date', () => {
    render(<CardioLogPage />)
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2999-01-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate).not.toHaveBeenCalled()
  })
})
