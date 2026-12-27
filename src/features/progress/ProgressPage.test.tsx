import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testCatalog } from '../../data/testCatalog'
import { exerciseUsage, localDateString } from '../../domain'
import { usePrefs } from '../settings/usePrefs'
import { ExercisePage } from './ExercisePage'
import { ProgressPage } from './ProgressPage'

const { useGameData, mergeMutate } = vi.hoisted(() => ({ useGameData: vi.fn(), mergeMutate: vi.fn() }))
vi.mock('../../data/game', () => ({ useGameData }))
vi.mock('../../data/exerciseCatalog', () => ({
  useExerciseCatalog: () => testCatalog([{ id: 'sq', name: 'Squat' }, { id: 'bp', name: 'Bench Press' }, { id: 'mbp', name: 'Barbell Bench Press' }], exerciseUsage(DATA, localDateString(new Date()))),
}))
vi.mock('../../data/favoriteExercises', () => ({ useFavoriteIds: () => [], isFavorite: () => false, useToggleFavorite: () => ({ mutate: vi.fn() }) }))
vi.mock('../../data/mergeExercises', () => ({ useMergeExercises: () => ({ mutate: mergeMutate, isPending: false, isError: false, reset: vi.fn() }) }))
vi.mock('../../lib/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))

const ago = (days: number) => { const d = new Date(); d.setDate(d.getDate() - days); return localDateString(d) }
const session = (id: string, days: number, discipline: string) => ({ id, date: ago(days), at: `${ago(days)}T10:00:00.000Z`, discipline, sessionType: null, bodyWeight: 150, durationMinutes: null })
const set = (sessionId: string, exerciseName: string, weight: number | null, reps: number | null, durationSeconds: number | null = null) => ({ sessionId, exerciseName, weight, reps, durationSeconds, isWarmup: false })
const DATA = {
  sessions: [session('old', 80, 'strength'), session('new', 5, 'strength'), session('c1', 70, 'climbing'), session('c2', 3, 'climbing'), session('r', 2, 'cardio')],
  sets: [set('old', 'Squat', 240, 1), set('new', 'Squat', 260, 1), set('old', 'Toe to Bars', null, 8), set('new', 'Toe to Bars', null, 10), set('new', 'Front Lever Progression', null, null, 18), set('old', 'Bench Press', 100, 5)],
  climbs: [{ sessionId: 'c1', grade: 'V4', count: 3, attempts: 5, repeatCount: 0, repeatAttempts: 0 }, { sessionId: 'c2', grade: 'V5', count: 1, attempts: 4, repeatCount: 0, repeatAttempts: 0 }, { sessionId: 'c2', grade: 'V6', count: 0, attempts: 7, repeatCount: 0, repeatAttempts: 0 }],
  cardio: [{ sessionId: 'r', activity: 'Run', durationMinutes: 20, distanceKm: 5 }],
  checkins: [], seededPrs: [],
}

function show(path = '/progress') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/progress" element={<ProgressPage />} />
        <Route path="/progress/exercise/:key" element={<ExercisePage />} />
        <Route path="/progress/calculator" element={<p>calculator page</p>} />
        <Route path="/history/:id" element={<p>session page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => { localStorage.clear(); useGameData.mockReturnValue({ data: DATA, isLoading: false, isError: false }) })
afterEach(() => usePrefs.setState({ weightUnit: 'lb' }))

describe('ProgressPage', () => {
  it('shows loading, then an error with a retry', () => {
    useGameData.mockReturnValue({ data: undefined, isLoading: true, isError: false })
    const { unmount } = show()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    unmount()
    const refetch = vi.fn()
    useGameData.mockReturnValue({ data: undefined, isLoading: false, isError: true, refetch })
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refetch).toHaveBeenCalled()
  })

  it('shows each main lift now, its change, its level and its best', () => {
    show()
    const squat = screen.getByRole('button', { name: /^Squat/ })
    expect(squat).toHaveTextContent('269 lb est. 1-rep max')
    expect(squat).toHaveTextContent('Intermediate')
    expect(squat).toHaveTextContent('31 lb to Advanced') // 300 at 150 lb body weight
    expect(squat).toHaveTextContent('Up 21 lb on the 8 weeks before · At your all-time best')
    expect(screen.getByRole('button', { name: /^Bench Press/ })).toHaveTextContent('Not trained in the last 8 weeks')
  })

  it('converts to kg', () => {
    usePrefs.setState({ weightUnit: 'kg' })
    show()
    expect(screen.getByRole('button', { name: /^Squat/ })).toHaveTextContent('122 kg est. 1-rep max')
  })

  it('opens the calculator', () => {
    show()
    fireEvent.click(screen.getByText('1RM Calculator'))
    expect(screen.getByText('calculator page')).toBeInTheDocument()
  })

  it('remembers the tab used last', () => {
    const { unmount } = show()
    fireEvent.click(screen.getByRole('tab', { name: 'Climbing' }))
    unmount()
    show()
    expect(screen.getByRole('tab', { name: 'Climbing' })).toHaveAttribute('aria-selected', 'true')
  })

  it('shows the hardest grade, the project above it, months and first sends', () => {
    show('/progress?tab=climbing')
    expect(screen.getByText('Hardest send')).toBeInTheDocument()
    expect(screen.getByText('V6: 7 tries, not sent yet')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /V5, \d+ V4/ }).length).toBeGreaterThan(1)
    expect(screen.getByText('Strength for climbing')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Front Lever Progression.*0:18/ })).toBeInTheDocument()
  })

  it('lists records for bodyweight moves and holds too, with search, muscle filter and cardio', () => {
    show('/progress?tab=records')
    expect(screen.getByRole('button', { name: /Toe to Bars.*10 reps/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Front Lever Progression.*0:18/ })).toBeInTheDocument()
    expect(screen.getByText('5 km · 4:00 /km · 20 min')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Filter by muscle'), { target: { value: 'Core' } })
    expect(screen.queryByRole('button', { name: /Squat/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Cardio')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search records'), { target: { value: 'zzz' } })
    expect(screen.getByText('No matching records.')).toBeInTheDocument()
  })

  it('has an empty state on every tab', () => {
    useGameData.mockReturnValue({ data: { sessions: [], sets: [], climbs: [], cardio: [], checkins: [], seededPrs: [] }, isLoading: false, isError: false })
    show('/progress?tab=records')
    expect(screen.getByText('Log some workouts to see your records here.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Climbing' }))
    expect(screen.getByText(/Log a climbing session/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Strength' }))
    expect(screen.getByText(/to follow them here/)).toBeInTheDocument()
  })
})

describe('ExercisePage', () => {
  it('merges into another exercise only after a confirmation that says what moves', () => {
    show('/progress/exercise/squat')
    fireEvent.click(screen.getByRole('button', { name: 'Merge into another exercise' }))
    fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value: 'barbell bench' } })
    fireEvent.click(screen.getAllByRole('button', { name: /^Bench Press/ })[0])
    expect(screen.getByRole('group', { name: 'Confirm merge' })).toHaveTextContent('Move 2 sessions of Squat into Bench Press?')
    expect(mergeMutate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Merge' }))
    expect(mergeMutate.mock.calls[0][0]).toMatchObject({ from: { id: 'sq' }, into: { id: 'bp' } })
  })
  it('shows the trend, records and sessions, and reads points with the arrow keys', () => {
    show('/progress')
    fireEvent.click(screen.getByRole('button', { name: /^Squat/ }))
    const chart = screen.getByRole('slider', { name: /Squat/ })
    expect(chart).toHaveAttribute('aria-valuetext', expect.stringContaining('269 lb · 260 lb × 1'))
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(chart).toHaveAttribute('aria-valuetext', expect.stringContaining('248 lb · 240 lb × 1'))
    expect(screen.getByText('Sessions (2)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /260 lb × 1.*Best/ }))
    expect(screen.getByText('session page')).toBeInTheDocument()
  })

  it('says so when there is no history', () => {
    show('/progress/exercise/nothing')
    expect(screen.getByText('No history for this exercise yet.')).toBeInTheDocument()
  })
})
