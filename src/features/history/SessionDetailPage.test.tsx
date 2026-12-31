import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { SessionDetailPage } from './SessionDetailPage'
import { usePrefs } from '../settings/usePrefs'

const { useSessionDetail } = vi.hoisted(() => ({ useSessionDetail: vi.fn() }))
const { useDeleteSession, updateMutate, updateCardio } = vi.hoisted(() => ({ updateCardio: vi.fn(), useDeleteSession: vi.fn(), updateMutate: vi.fn() }))
const { useTraining } = vi.hoisted(() => ({ useTraining: vi.fn(() => ({ training: null as unknown })) }))
const nav = vi.fn()

vi.mock('../../data/training', () => ({ useTraining }))
vi.mock('../../lib/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))
vi.mock('../../data/sessionDetail', async () => {
  const actual = await vi.importActual<typeof import('../../data/sessionDetail')>('../../data/sessionDetail')
  return { ...actual, useSessionDetail }
})
vi.mock('../../data/logCardio', () => ({ useUpdateCardio: () => ({ mutate: updateCardio, isPending: false }) }))
vi.mock('../../data/sessionHistory', () => ({ useDeleteSession, useUpdateSession: () => ({ mutate: updateMutate, isPending: false }) }))
vi.mock('react-router-dom', () => ({
  useNavigate: () => nav,
  useLocation: () => ({ state: null }),
  useParams: () => ({ sessionId: 's1' }),
}))

const mutate = vi.fn()

const header = {
  discipline: 'strength' as const,
  date: '2026-07-20',
  sessionType: null,
  programVariant: null,
  programWeek: null,
  durationMinutes: null,
  bodyWeight: null,
  notes: null,
}

beforeEach(() => {
  mutate.mockReset()
  updateMutate.mockReset()
  updateCardio.mockReset()
  nav.mockReset()
  useSessionDetail.mockReset()
  useDeleteSession.mockReturnValue({ mutate, isPending: false })
})

describe('SessionDetailPage', () => {
  it('marks the exercise that set a record and links to its progress', () => {
    const point = { sessionId: 's1', date: '2026-07-20', value: 15, weight: null, reps: 15, seconds: null }
    useTraining.mockReturnValue({ training: {
      records: new Map([['s1', [{ key: 'pull up', name: 'Pull-ups', measure: 'reps', estimates1rm: false, point, previous: 12 }]]]),
      gradeRecords: new Map(), exercises: [{ key: 'pull up' }],
    } })
    useSessionDetail.mockReturnValue({ isLoading: false, data: { kind: 'strength', header, exercises: [
      { exerciseName: 'Pull-ups', sets: [{ weight: null, reps: 15, durationSeconds: null, isWarmup: false }] },
      { exerciseName: 'Squat', sets: [{ weight: 200, reps: 5, durationSeconds: null, isWarmup: false }] },
    ] } })
    render(<SessionDetailPage />)
    expect(screen.getAllByText('New best')).toHaveLength(1)
    expect(screen.getByText('15 reps (was 12 reps)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Progress for Pull-ups' }))
    expect(nav).toHaveBeenCalledWith('/progress/exercise/pull%20up')
    useTraining.mockReturnValue({ training: null })
  })

  it('renders Loading… while the query is loading', () => {
    useSessionDetail.mockReturnValue({ data: undefined, isLoading: true })
    render(<SessionDetailPage />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('renders Session not found when data is null', () => {
    useSessionDetail.mockReturnValue({ data: null, isLoading: false })
    render(<SessionDetailPage />)
    expect(screen.getByText('Session not found.')).toBeInTheDocument()
  })

  it('renders a strength detail with exercise names, formatSet lines, read-only until Edit', () => {
    useSessionDetail.mockReturnValue({
      data: {
        kind: 'strength',
        header,
        exercises: [
          {
            exerciseName: 'Back Squat',
            sets: [
              { weight: 100, reps: 5, rpe: 8, isWarmup: false },
              { weight: 40, reps: 10, rpe: null, isWarmup: true },
            ],
          },
        ],
      },
      isLoading: false,
    })
    render(<SessionDetailPage />)
    expect(screen.getByText('Back Squat')).toBeInTheDocument()
    expect(screen.getByText('Set 1')).toBeInTheDocument()
    expect(screen.getByText('100×5 @8')).toBeInTheDocument()
    expect(screen.getByText('Set 2')).toBeInTheDocument()
    expect(screen.getByText('40×10')).toBeInTheDocument()
    expect(screen.getByText('Warm-up')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete session' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(document.querySelector('input')).not.toBeInTheDocument()
    expect(document.querySelector('button[aria-label*="Remove"]')).not.toBeInTheDocument()
  })

  it('renders a mixed weighted/timed/weighted_time set list in one exercise group, in order', () => {
    useSessionDetail.mockReturnValue({
      data: {
        kind: 'strength',
        header,
        exercises: [
          {
            exerciseName: 'Front Lever Practice',
            sets: [
              { weight: 100, reps: 5, rpe: null, isWarmup: false, durationSeconds: null },
              { weight: null, reps: null, rpe: null, isWarmup: false, durationSeconds: 45 },
              { weight: 25, reps: null, rpe: null, isWarmup: false, durationSeconds: 30 },
            ],
          },
        ],
      },
      isLoading: false,
    })
    render(<SessionDetailPage />)
    expect(screen.getByText('100×5')).toBeInTheDocument()
    expect(screen.getByText('0:45')).toBeInTheDocument()
    expect(screen.getByText('25 × 0:30')).toBeInTheDocument()
  })

  it('renders a cardio detail with activity + Delete button; confirming delete calls mutate and navigates on success', () => {
    useSessionDetail.mockReturnValue({
      data: {
        kind: 'cardio',
        header,
        activity: 'Run',
        distanceKm: 5,
        durationMinutes: 30,
        durationSeconds: null,
        pace: '6:00 /km',
      },
      isLoading: false,
    })
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(true))
    mutate.mockImplementation((_id, opts) => {
      opts.onSuccess()
    })
    render(<SessionDetailPage />)
    expect(screen.getByText('Run')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Delete session' }))
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate.mock.calls[0][0]).toBe('s1')
    expect(nav).toHaveBeenCalledWith('/history')
    vi.unstubAllGlobals()
  })

  it('renders a climbing detail with sent/tried lines and total sends + attempts', () => {
    useSessionDetail.mockReturnValue({
      data: {
        kind: 'climbing',
        header: { discipline: 'climbing', date: '2026-07-27', sessionType: null, programVariant: null, programWeek: null, durationMinutes: null, bodyWeight: null, notes: null },
        sends: [{ grade: 'V5', count: 2, attempts: 8 }, { grade: 'V3', count: 1, attempts: 1 }],
        totalSends: 3,
        totalAttempts: 9,
      },
      isLoading: false,
    })
    render(<SessionDetailPage />)
    expect(screen.getByText('V5 · 2 sent / 8 tried')).toBeInTheDocument()
    expect(screen.getByText(/3 sends · 9 attempts/)).toBeInTheDocument()
  })
})

describe('SessionDetailPage — correcting cardio', () => {
  const run = { kind: 'cardio', header: { ...header, discipline: 'cardio', date: '2026-07-30', durationMinutes: 28, notes: 'easy' }, activity: 'Run', distanceKm: 5, durationMinutes: 28, durationSeconds: null, pace: '5:36 /km' }
  const open = (data: object) => {
    useSessionDetail.mockReturnValue({ data, isLoading: false })
    render(<SessionDetailPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit activity, time or distance' }))
  }

  it('sets the exact time of a run saved in whole minutes', () => {
    open(run)
    expect(screen.getByLabelText('Minutes')).toHaveValue('28')
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '27' } })
    fireEvent.change(screen.getByLabelText('Seconds'), { target: { value: '52' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(updateCardio.mock.calls[0][0]).toEqual({ sessionId: 's1', date: '2026-07-30', activity: 'Run', durationMinutes: null, durationSeconds: 1672, distanceKm: 5, notes: 'easy' })
  })

  it('keeps an untouched time as it was, also one that was never recorded, and a custom name', () => {
    open({ ...run, activity: 'Beep test', distanceKm: null, durationMinutes: null, pace: null })
    expect(screen.getByLabelText('Activity name')).toHaveValue('Beep test')
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-07-29' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(updateCardio.mock.calls[0][0]).toMatchObject({ date: '2026-07-29', activity: 'Beep test', durationMinutes: null, durationSeconds: null, distanceKm: null })
  })

  it('shows the exact time once, not also the rounded minutes', () => {
    useSessionDetail.mockReturnValue({ data: { ...run, durationSeconds: 1672, pace: '5:34 /km' }, isLoading: false })
    render(<SessionDetailPage />)
    expect(screen.getByText('5 km · 27:52 · 5:34 /km')).toBeInTheDocument()
    expect(screen.queryByText(/28 min/)).not.toBeInTheDocument()
  })
})

describe('SessionDetailPage — corrections', () => {
  const strength = { data: { kind: 'strength', header: { ...header, durationMinutes: 2890 }, exercises: [] }, isLoading: false }

  it('fixes the date and length of a session left open for days', () => {
    useSessionDetail.mockReturnValue(strength)
    render(<SessionDetailPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit date or length' }))
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-07-18' } })
    fireEvent.change(screen.getByRole('textbox', { name: /^Length/ }), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(updateMutate).toHaveBeenCalledWith({ sessionId: 's1', date: '2026-07-18', durationMinutes: null }, expect.anything())
  })

  it('never saves a future date', () => {
    useSessionDetail.mockReturnValue(strength)
    render(<SessionDetailPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit date or length' }))
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2999-01-01' } })
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('a strength session can be deleted, after a warning that the program is not rewound', () => {
    useSessionDetail.mockReturnValue(strength)
    const confirm = vi.fn().mockReturnValue(true)
    vi.stubGlobal('confirm', confirm)
    render(<SessionDetailPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Delete session' }))
    expect(confirm.mock.calls[0][0]).toMatch(/program stays on its current day/)
    expect(mutate).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })

  it('offers a retry when the session cannot be loaded', () => {
    const refetch = vi.fn()
    useSessionDetail.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch })
    render(<SessionDetailPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refetch).toHaveBeenCalled()
  })
})

describe('SessionDetailPage — climbing repeats', () => {
  it('splits a grade into new problems and repeats when the row records repeats', () => {
    useSessionDetail.mockReturnValue({
      data: {
        kind: 'climbing',
        header: { discipline: 'climbing', date: '2026-12-08', sessionType: null, programVariant: null, programWeek: null, durationMinutes: null, bodyWeight: null, notes: null },
        sends: [
          { grade: 'V5', count: 3, attempts: 7, repeatCount: 2, repeatAttempts: 3 },
          { grade: 'V4', count: 2, attempts: 3, repeatCount: 0, repeatAttempts: 0 },
          { grade: 'V3', count: 1, attempts: 1, repeatCount: null, repeatAttempts: null },
        ],
        totalSends: 6,
        totalAttempts: 11,
      },
      isLoading: false,
    })
    render(<SessionDetailPage />)
    expect(screen.getByText('V5 · new 1 sent / 4 tried · repeats 2 sent / 3 tried')).toBeInTheDocument()
    // No repeats, or logged before the split: plain totals.
    expect(screen.getByText('V4 · 2 sent / 3 tried')).toBeInTheDocument()
    expect(screen.getByText('V3 · 1 sent / 1 tried')).toBeInTheDocument()
  })
})

describe('SessionDetailPage — kg mode', () => {
  afterEach(() => usePrefs.setState({ weightUnit: 'lb' }))

  it('converts weights in formatSet lines and the header BW', () => {
    usePrefs.setState({ weightUnit: 'kg' })
    useSessionDetail.mockReturnValue({
      data: {
        kind: 'strength',
        header: { ...header, bodyWeight: 200 },
        exercises: [{ exerciseName: 'Back Squat', sets: [{ weight: 100, reps: 5, rpe: null, isWarmup: false, durationSeconds: null }] }],
      },
      isLoading: false,
    })
    render(<SessionDetailPage />)
    expect(screen.getByText('45.4 kg×5')).toBeInTheDocument()
    expect(screen.getByText(/BW 90.7 kg/)).toBeInTheDocument() // 200 lb -> 90.7 kg
  })
})
