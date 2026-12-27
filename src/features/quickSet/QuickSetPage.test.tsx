import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QuickSetInput } from '../../data/quickSets'
import { testCatalog } from '../../data/testCatalog'
import { QuickSetPage } from './QuickSetPage'

const h = vi.hoisted(() => ({ add: vi.fn(), remove: vi.fn(), sets: [] as unknown[], error: null as Error | null }))
vi.mock('../../lib/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))
vi.mock('../../data/exerciseCatalog', () => ({ useExerciseCatalog: () => testCatalog([{ id: 'pu', name: 'Push-ups' }, { id: 'cu', name: 'Dumbbell Curl' }, { id: 'dh', name: 'Dead Hang' }]) }))
vi.mock('../../data/favoriteExercises', () => ({ useFavoriteIds: () => [], isFavorite: () => false, useToggleFavorite: () => ({ mutate: vi.fn() }) }))
vi.mock('../../data/game', () => ({
  useGame: () => ({
    snapshot: { dailyQuests: [{ key: 'pushups', label: 'Push-ups', target: '2 x 20', done: true }, { key: 'pullups', label: 'Pull-ups', target: '2 x 5', done: false }, { key: 'steps10k', label: '10,000 steps', target: '', done: false }] },
    data: { sessions: [{ id: 's', at: '2030-01-01T10:00:00.000Z' }], sets: [{ sessionId: 's', exerciseName: 'Dumbbell Curl', weight: 25, reps: 12, durationSeconds: null, isWarmup: false }] },
  }),
}))
vi.mock('../../data/quickSets', async (original) => ({
  ...(await original<object>()),
  useQuickSets: () => ({ data: h.sets }),
  useAddQuickSet: () => ({ mutate: h.add, isPending: false, isPaused: false, isError: !!h.error, error: h.error }),
  useRemoveQuickSet: () => ({ mutate: h.remove, isPending: false, isError: false }),
}))
const show = () => render(<MemoryRouter><QuickSetPage /></MemoryRouter>)
const pick = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }))
const save = () => fireEvent.click(screen.getByRole('button', { name: /^Save/ }))
const sent = (n: number) => h.add.mock.calls[n][0] as QuickSetInput

beforeEach(() => { h.add.mockReset(); h.remove.mockReset(); h.sets = []; h.error = null })

describe('QuickSetPage', () => {
  it('starts from the last set, saves it at once and is ready for another', async () => {
    h.add.mockImplementation((_: unknown, o: { onSuccess: () => void }) => o.onSuccess())
    show()
    pick('Dumbbell Curl')
    save()
    expect(sent(0)).toMatchObject({ exercise: { exerciseId: 'cu' }, weight: 25, reps: 12, durationSeconds: null })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Saved: 25/))
    fireEvent.click(screen.getByRole('button', { name: 'Save another set' }))
    expect(sent(1).id).not.toBe(sent(0).id)
  })
  it('sends the same id again after an error, so nothing is added twice', () => {
    show()
    pick('Dumbbell Curl')
    save()
    save()
    expect(sent(1).id).toBe(sent(0).id)
  })
  it('asks for reps or time by exercise, needs a number, and can add weight', () => {
    show()
    pick('Push-ups')
    expect(screen.queryByLabelText(/^Weight/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save set' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Reps'), { target: { value: '20' } })
    fireEvent.blur(screen.getByLabelText('Reps'))
    save()
    expect(sent(0)).toMatchObject({ weight: null, reps: 20 })
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    pick('Dead Hang')
    fireEvent.click(screen.getByRole('button', { name: 'Add weight' }))
    expect(screen.getByLabelText('Time held')).toBeInTheDocument()
    expect(screen.getByLabelText(/^Weight/)).toBeInTheDocument()
  })
  it('lists the day so far with what it did for the daily quests, and takes a set back', () => {
    h.sets = [{ id: 'q1', exerciseName: 'Push-ups', weight: null, reps: 20, durationSeconds: null }]
    show()
    expect(within(screen.getByText('Added today').closest('div')!).getByText('BW×20')).toBeInTheDocument()
    expect(screen.getByText('Daily quests: Push-ups done, Pull-ups (2 x 5) to do.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Push-ups BW×20' }))
    expect(h.remove).toHaveBeenCalledWith(expect.objectContaining({ id: 'q1' }))
  })
})
