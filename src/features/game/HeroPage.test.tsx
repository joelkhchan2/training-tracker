import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computeGame, emptyGameState, type GameInput } from '../../domain/game'
import { HeroPage } from './HeroPage'
import { HeroHomeCard } from './HeroHomeCard'

const { mutate, toggleMutate, useGame } = vi.hoisted(() => ({ mutate: vi.fn(), toggleMutate: vi.fn(), useGame: vi.fn() }))

vi.mock('../../lib/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }))
vi.mock('../../lib/useToday', () => ({ useToday: () => '2026-12-24' }))
vi.mock('../../data/game', () => ({
  useGame,
  useGameAction: () => ({ mutate, isPending: false }),
  useToggleQuest: () => ({ mutate: toggleMutate, isPending: false }),
  todayLocal: () => '2026-12-24',
}))

function fixture(): GameInput {
  const sessions = Array.from({ length: 8 }, (_, i) => ({
    id: `s${i}`, discipline: i % 2 ? 'climbing' : 'strength', date: `2026-12-${String(i + 10).padStart(2, '0')}`,
    at: `2026-12-${String(i + 10).padStart(2, '0')}T10:00:00.000Z`, sessionType: null, bodyWeight: 155, durationMinutes: null,
  }))
  const sets = sessions.filter(s => s.discipline === 'strength').flatMap(s => [
    { sessionId: s.id, exerciseName: 'Squat', weight: 225, reps: 5, durationSeconds: null, isWarmup: false },
    { sessionId: s.id, exerciseName: 'Push-ups', weight: null, reps: 30, durationSeconds: null, isWarmup: false },
  ])
  const climbs = sessions.filter(s => s.discipline === 'climbing').map(s => ({ sessionId: s.id, grade: 'V4', count: 3, attempts: 5, repeatCount: 0, repeatAttempts: 0 }))
  return { userId: 'user-1', sessions, sets, climbs, cardio: [], seededPrs: [], checkins: [], questCompletions: [], state: emptyGameState(), today: '2026-12-24', now: '2026-12-24T12:00:00.000Z' }
}

function setup() {
  const input = fixture()
  const snapshot = computeGame(input)
  useGame.mockReturnValue({ data: { ...input, events: [], eventsCursor: null, gameTablesMissing: false }, snapshot, isLoading: false, isError: false })
  return snapshot
}

describe('HeroPage', () => {
  beforeEach(() => { mutate.mockReset(); toggleMutate.mockReset() })

  it('shows level, class and ability scores on the hero tab', () => {
    const snap = setup()
    render(<MemoryRouter><HeroPage /></MemoryRouter>)
    expect(screen.getByText(`Level ${snap.level.level}`)).toBeInTheDocument()
    expect(screen.getByText('STR')).toBeInTheDocument()
    expect(screen.getByText('DEX')).toBeInTheDocument()
    expect(screen.getByText('CON')).toBeInTheDocument()
  })

  it('starts a new game only after a confirm step', async () => {
    setup()
    render(<MemoryRouter><HeroPage /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Start a new game…' }))
    const confirm = screen.getByRole('button', { name: 'Start a new game' })
    expect(confirm).toBeDisabled() // armed after a short delay so a double tap cannot confirm
    await new Promise(r => setTimeout(r, 500))
    fireEvent.click(confirm)
    expect(mutate).toHaveBeenCalledWith({ type: 'startNewGame' }, expect.anything())
  })

  it('toggles a daily quest from the quests tab', () => {
    setup()
    render(<MemoryRouter initialEntries={['/hero?tab=quests']}><HeroPage /></MemoryRouter>)
    const row = screen.getByText('10,000 steps', { selector: 'p.font-medium' }).closest('li') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: /^Mark done/ }))
    expect(toggleMutate).toHaveBeenCalledWith({ key: 'steps10k', done: true, date: '2026-12-24' }, expect.anything())
  })

  it('places a weekly wager and saves self-set goals from the quests tab', () => {
    setup()
    render(<MemoryRouter initialEntries={['/hero?tab=quests']}><HeroPage /></MemoryRouter>)
    const stakeBtn = screen.queryByRole('button', { name: /^Stake 25 GP to get 50 GP back/ })
    if (stakeBtn) {
      fireEvent.click(stakeBtn)
      expect(mutate).toHaveBeenCalledWith({ type: 'placeWager', stake: 25 }, expect.anything())
    }
    fireEvent.click(screen.getByRole('button', { name: 'Edit your goals' }))
    fireEvent.change(screen.getByLabelText('Weekly sessions'), { target: { value: '' } })
    expect(screen.getByRole('button', { name: 'Save targets' })).toBeDisabled()
    expect(screen.getByText('Required')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Weekly sessions'), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText('Daily steps'), { target: { value: '8000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save targets' }))
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ type: 'setQuestTargets', weeklySessions: 4, steps: 8000 }), expect.anything())
  })

  it('lists achievement categories and expands one', () => {
    setup()
    render(<MemoryRouter initialEntries={['/hero?tab=achievements']}><HeroPage /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: /Consistency/ }))
    const ladder = screen.getByRole('button', { name: /sessions? of any kind/, expanded: false })
    expect(within(ladder).getByRole('img', { name: /of 8 steps done/ })).toBeInTheDocument()
    fireEvent.click(ladder)
    expect(screen.getAllByText('First Steps').length).toBeGreaterThan(0)
    expect(screen.getByText('Thousand Sessions')).toBeInTheDocument()
  })

  it('opens a chest from the bag', () => {
    const snap = setup()
    expect(snap.unopenedChests.length).toBeGreaterThan(0)
    render(<MemoryRouter initialEntries={['/hero?tab=bag']}><HeroPage /></MemoryRouter>)
    fireEvent.click(screen.getAllByRole('button', { name: /^Roll d20/ })[0])
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({ type: 'openChest' }), expect.anything())
  })

  it('fights in the arena with banked energy', () => {
    const snap = setup()
    render(<MemoryRouter initialEntries={['/hero?tab=arena']}><HeroPage /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: `Auto-battle (${snap.arena.energy})` }))
    expect(mutate).toHaveBeenCalledWith({ type: 'arenaFight', count: undefined }, expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Fight once' }))
    expect(mutate).toHaveBeenCalledWith({ type: 'arenaFight', count: 1 }, expect.anything())
    expect(screen.getByText(/Next boss:/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Zone map/ })).toBeInTheDocument()
  })

  it('explains when the game tables are missing', () => {
    const input = fixture()
    useGame.mockReturnValue({ data: { ...input, events: [], eventsCursor: null, gameTablesMissing: true }, snapshot: computeGame(input), isLoading: false, isError: false })
    render(<MemoryRouter><HeroPage /></MemoryRouter>)
    expect(screen.getByText(/not set up on the server yet/)).toBeInTheDocument()
  })

  it('shows shop stock with prices', () => {
    setup()
    render(<MemoryRouter initialEntries={['/hero?tab=shop']}><HeroPage /></MemoryRouter>)
    expect(screen.getByText("Today's gear")).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /GP/ }).length).toBeGreaterThan(0)
  })
})

describe('HeroHomeCard', () => {
  it('shows level and quick quest toggles', () => {
    const snap = setup()
    render(<MemoryRouter><HeroHomeCard /></MemoryRouter>)
    expect(screen.getByText(new RegExp(`Level ${snap.level.level}`))).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /10,000 steps/ }))
    expect(toggleMutate).toHaveBeenCalledWith({ key: 'steps10k', done: true, date: '2026-12-24' }, expect.anything())
  })
})
