import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, computeGame, emptyGameState, type GameInput, type QuestTargetEntry, type TrainingPlan } from '../../domain/game'
import { BottomNav } from '../shell/BottomNav'
import { HeroPage } from '../game/HeroPage'
import { HeroHomeCard } from '../game/HeroHomeCard'
import { SavedScreen } from '../game/SavedScreen'
import { usePrefs } from '../settings/usePrefs'
import { WeekCard } from './WeekCard'
import { WeekPage } from './WeekPage'
import { goalRate, planFit, weekText } from './weekText'

// Wednesday.
const TODAY = '2027-02-03'
const { mutate, useGame, records } = vi.hoisted(() => ({ mutate: vi.fn(), useGame: vi.fn(), records: new Map() }))
vi.mock('../../lib/useAuth', () => ({ useAuth: () => ({ user: { id: 'u' } }) }))
vi.mock('../../lib/useToday', () => ({ useToday: () => '2027-02-03' }))
vi.mock('../../data/training', () => ({ useTraining: () => ({ training: { records } }) }))
vi.mock('../../data/game', () => ({
  useGame,
  useGameAction: () => ({ mutate, reset: vi.fn(), isPending: false, isError: false, isSuccess: false }),
  useToggleQuest: () => ({ mutate: vi.fn(), isPending: false }),
}))

function game(dates: string[], plan?: TrainingPlan, today = TODAY, log: QuestTargetEntry[] = plan ? [{ from: '2027-01-01', plan }] : []) {
  const sessions = dates.map((date, i) => ({ id: `s${i}`, discipline: 'strength', date, at: `${date}T15:00:00.000Z`, sessionType: null, bodyWeight: 155, durationMinutes: null }))
  const input: GameInput = {
    userId: 'u', sessions, sets: sessions.map(s => ({ sessionId: s.id, exerciseName: 'Squat', weight: 135, reps: 5, durationSeconds: null, isWarmup: false })),
    climbs: [], cardio: [], seededPrs: [], checkins: [], questCompletions: [],
    state: { ...emptyGameState(), questTargetLog: log }, today, now: `${today}T20:00:00.000Z`,
  }
  return computeGame(input)
}
const show = (snapshot: ReturnType<typeof game>) => useGame.mockReturnValue({ data: { gameTablesMissing: false, state: emptyGameState() }, snapshot, dataUpdatedAt: 10, isFetching: false })
const wrap = (ui: React.ReactNode, at = '/') => render(<MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter>)

// Mondays, Wednesdays and Fridays in January; this Monday trained.
const habit = [0, 1, 2, 3].flatMap(k => [0, 2, 4].map(d => addDays('2027-01-04', k * 7 + d)))

beforeEach(() => { mutate.mockReset(); usePrefs.setState({ gameEnabled: true }) })

describe('Your week', () => {
  it('suggests the days you train most and saves days, a backup and the goal together', () => {
    show(game([...habit, '2027-02-01']))
    wrap(<WeekPage />)
    expect(screen.getByText('4 of the last 4 weeks reached the goal.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /Use the days you train most: Mon, Wed, Fri/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Backup Saturday' }))
    fireEvent.click(screen.getByRole('button', { name: 'One session more' }))
    expect(screen.getByText('Your goal is 4 sessions, so 1 more day would cover it.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate).toHaveBeenCalledWith({ type: 'setQuestTargets', weeklySessions: 4, plan: { days: [0, 2, 4], backup: 5 } }, expect.anything())
  })
  it('drops the backup day when it becomes a training day, and sends only what changed', () => {
    show(game(habit, { days: [0, 2], backup: 5 }))
    wrap(<WeekPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Saturday' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(mutate).toHaveBeenCalledWith({ type: 'setQuestTargets', plan: { days: [0, 2, 5], backup: null } }, expect.anything())
  })
  it('words the day from the plan and the log', () => {
    const plan = { days: [0, 2, 4], backup: 5 }
    expect(weekText(game(['2027-02-01'], plan), TODAY)).toBe('Planned for today.')
    expect(weekText(game(['2027-02-01', TODAY], plan), TODAY)).toBe('Done for today. Next planned: Friday.')
    expect(weekText(game([], plan, '2027-02-02'), '2027-02-02')).toBe('Monday did not happen. Today works just as well, or use your backup day, Saturday.')
    expect(weekText(game(['2027-02-01'], plan, '2027-02-06'), '2027-02-06')).toBe('Friday did not happen, and today is your backup day.')
    expect(weekText(game(['2027-02-01'], plan, '2027-02-02'), '2027-02-02')).toBe('Rest day. Next planned: Wednesday.')
    expect(weekText(game([]), TODAY)).toBe("Pick the days you'll train.")
    expect(weekText(game(['2027-02-01', '2027-02-02', TODAY], plan, '2027-02-04'), '2027-02-04')).toBe("This week's goal is met. Next planned: Friday.")
  })
  it('puts the days in the order of a week that starts on Sunday', () => {
    const log: QuestTargetEntry[] = [{ from: '2027-01-01', plan: { days: [0, 6], backup: 2 } }, { from: '2027-01-10', weekStart: 'sunday' }]
    const s = game(['2027-01-31', '2027-02-02'], undefined, TODAY, log)
    show(s)
    wrap(<WeekPage />)
    const days = screen.getByRole('group', { name: 'Training days' })
    expect(within(days).getAllByRole('button').map(b => b.textContent)).toEqual(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'])
    expect(within(days).getAllByRole('button', { pressed: true }).map(b => b.getAttribute('aria-label'))).toEqual(['Sunday', 'Monday'])
    expect(s.trainingWeek.days.filter(d => d.trained).map(d => d.date)).toEqual(['2027-01-31', '2027-02-02'])
    expect(s.weeklyStreak.thisWeekSessions).toBe(2)
    expect(screen.getByText(/a changed goal next Sunday/)).toBeInTheDocument()
    expect(screen.queryByText(/stay in their week/)).toBeNull()
    expect(weekText(s, TODAY)).toBe('Rest day. Next planned: Sunday.')
    // Sunday comes first: missing Monday is not made up for by the Sunday before it.
    expect(weekText(game(['2027-01-31'], undefined, TODAY, log), TODAY)).toBe('Monday did not happen, and today is your backup day.')
  })
  it('compares days with the goal', () => {
    expect([planFit(0, 3), planFit(3, 3), planFit(5, 3)]).toEqual(['No plan: any day counts.', '3 days for a goal of 3. A backup day covers a miss.', '5 days for a goal of 3: 2 can slip.'])
    expect(goalRate([])).toBeNull()
  })
})

describe('with the game switched off', () => {
  beforeEach(() => usePrefs.setState({ gameEnabled: false }))
  it('hides the Hero tab and keeps the others', () => {
    wrap(<BottomNav onLog={() => {}} />)
    expect(screen.queryByRole('link', { name: 'Hero' })).toBeNull()
    expect(screen.getAllByRole('link')).toHaveLength(5)
  })
  it('shows a way back on at the hero address', () => {
    show(game(habit))
    wrap(<HeroPage />, '/hero?tab=arena')
    expect(screen.queryByRole('tab')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Turn the game on' }))
    expect(usePrefs.getState().gameEnabled).toBe(true)
    expect(screen.getAllByRole('tab').length).toBeGreaterThan(3)
  })
  it('keeps the week on Home, with nothing from the game in it', () => {
    show(game([...habit, '2027-02-01']))
    const { container } = wrap(<WeekCard />)
    expect(screen.getByRole('button', { name: /This week: 1 of 3 sessions/ })).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/XP|GP|Level|energy|quest/i)
  })
  it('confirms a save with the week only: no XP, chests or battles', () => {
    const before = game([...habit, '2027-02-01'])
    show(game([...habit, '2027-02-01', TODAY]))
    const { container } = wrap(<SavedScreen title="Climb saved" saved={{ before, savedAt: 5 }} doneTo="/" />)
    expect(screen.getByText('1 more this week for your goal')).toBeInTheDocument()
    expect(screen.getAllByRole('button').map(b => b.textContent)).toEqual(['Done'])
    expect(container.textContent).not.toMatch(/XP|chest|Battle|energy/i)
    expect(container.querySelector('img')).toBeNull()
  })
})

describe('the hero card with the game on', () => {
  it('shows the week and marks the bonus quest', () => {
    const snapshot = game([...habit, '2027-02-01'], { days: [0, 2, 4], backup: null })
    show(snapshot)
    wrap(<HeroHomeCard />)
    expect(screen.getByText('Planned for today.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: `Bonus: ${snapshot.bonusQuest!.label}` }))
    expect(mutate).toHaveBeenCalledWith({ type: 'setBonusQuest', key: snapshot.bonusQuest!.key, done: true }, expect.anything())
  })
})
