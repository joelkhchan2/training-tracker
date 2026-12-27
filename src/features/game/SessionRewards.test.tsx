import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computeGame, emptyGameState } from '../../domain/game'
import { SessionRewards } from './SessionRewards'

const { useGame, nav, useTraining } = vi.hoisted(() => ({ useGame: vi.fn(), nav: vi.fn(), useTraining: vi.fn(() => ({ training: null as unknown })) }))
vi.mock('../../data/training', () => ({ useTraining }))
vi.mock('../../lib/useAuth', () => ({ useAuth: () => ({ user: { id: 'u' } }) }))
vi.mock('../../data/game', () => ({ useGame }))
vi.mock('react-router-dom', () => ({ useNavigate: () => nav }))

function game(n: number) {
  const sessions = ['2027-02-01', '2027-02-03', '2027-02-05'].slice(0, n).map((date, i) => ({ id: `s${i}`, discipline: 'strength', date, at: `${date}T15:00:00.000Z`, sessionType: null, bodyWeight: 155, durationMinutes: null }))
  return computeGame({
    userId: 'u', sessions, climbs: [], cardio: [], seededPrs: [], checkins: [], questCompletions: [], state: emptyGameState(), today: '2027-02-05', now: '2027-02-05T20:00:00.000Z',
    sets: sessions.map(s => ({ sessionId: s.id, exerciseName: 'Squat', weight: 135, reps: 5, durationSeconds: null, isWarmup: false })),
  })
}
const loaded = (n: number, at: number, missing = false) => ({ snapshot: game(n), data: { gameTablesMissing: missing }, dataUpdatedAt: at, isFetching: false })

describe('SessionRewards', () => {
  beforeEach(() => { vi.useFakeTimers(); nav.mockReset() })
  afterEach(() => vi.useRealTimers())

  it('waits for the refreshed game, then shows the XP, energy and weekly goal', () => {
    useGame.mockReturnValue(loaded(2, 50))
    const saved = { before: game(2), savedAt: 100 }
    const { rerender } = render(<SessionRewards saved={saved} doneTo="/history" />)
    expect(screen.getByText('Adding up your rewards…')).toBeInTheDocument()
    useGame.mockReturnValue(loaded(3, 150))
    rerender(<SessionRewards saved={saved} doneTo="/history" />)
    act(() => { vi.advanceTimersByTime(3000) })
    expect(screen.queryByText('Adding up your rewards…')).not.toBeInTheDocument()
    expect(screen.getByText(/^\+\d+ XP$/)).toBeInTheDocument()
    expect(screen.getByText('Weekly goal reached!')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Battle/ }))
    expect(nav).toHaveBeenCalledWith('/hero?tab=arena')
  })

  it('never traps anyone: Done works while waiting, and the wait gives up when offline', () => {
    useGame.mockReturnValue(loaded(2, 50))
    render(<SessionRewards saved={{ before: game(2), savedAt: 100 }} doneTo="/history" />)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(nav).toHaveBeenCalledWith('/history')
    act(() => { vi.advanceTimersByTime(9000) })
    expect(screen.queryByText('Adding up your rewards…')).not.toBeInTheDocument()
  })

  it('leads with the records the session set, once the refreshed history is in', () => {
    const point = { sessionId: 's2', date: '2027-02-05', value: 15, weight: null, reps: 15, seconds: null }
    useTraining.mockReturnValue({ training: { records: new Map([['s2', [{ key: 'pull up', name: 'Pull-ups', measure: 'reps', estimates1rm: false, point, previous: 12 }]]]) } })
    useGame.mockReturnValue(loaded(2, 50))
    const saved = { before: game(2), savedAt: 100, sessionId: 's2' }
    const { rerender } = render(<SessionRewards saved={saved} doneTo="/" />)
    expect(screen.queryByText('New best')).not.toBeInTheDocument()
    useGame.mockReturnValue(loaded(3, 150))
    rerender(<SessionRewards saved={saved} doneTo="/" />)
    expect(screen.getByRole('region', { name: 'New bests' })).toHaveTextContent('Pull-ups: 15 reps (was 12 reps)')
    useTraining.mockReturnValue({ training: null })
  })
})
