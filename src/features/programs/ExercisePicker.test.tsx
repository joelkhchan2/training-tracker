import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExerciseCatalog } from '../../data/exerciseCatalog'
import { testCatalog } from '../../data/testCatalog'
import { exerciseUsage } from '../../domain'
import { ExercisePicker } from './ExercisePicker'

const h = vi.hoisted(() => ({ useExerciseCatalog: vi.fn<() => ExerciseCatalog>(), favorites: [] as string[], toggle: vi.fn() }))
vi.mock('../../data/exerciseCatalog', () => ({ useExerciseCatalog: h.useExerciseCatalog }))
vi.mock('../../data/favoriteExercises', async (original) => ({ ...(await original<object>()), useFavoriteIds: () => h.favorites, useToggleFavorite: () => ({ mutate: h.toggle }) }))
vi.mock('../../lib/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))
vi.mock('../../lib/useToday', () => ({ useToday: () => '2030-01-10' }))

const ROWS = ['Squat', 'Leg Press', 'Bench Press', 'Pull-ups', 'Dead Hang', 'Hammer Curl', 'Cable Crunch', 'Front Squat'].map(name => ({ id: name, name }))
const logged = (names: string[]) => exerciseUsage({
  sessions: names.map((_, i) => ({ id: `s${i}`, date: `2030-01-0${i + 1}` })),
  sets: names.map((exerciseName, i) => ({ sessionId: `s${i}`, exerciseName, weight: 50, reps: 5, durationSeconds: null })),
}, '2030-01-10')
const type = (value: string) => fireEvent.change(screen.getByLabelText('Search exercises'), { target: { value } })
const listed = () => screen.getAllByRole('listitem').map(li => within(li).getAllByRole('button')[0].firstChild?.textContent)
const sections = () => screen.getAllByRole('heading', { level: 3 }).map(x => x.textContent)

beforeEach(() => {
  h.favorites = []
  h.toggle.mockReset()
  h.useExerciseCatalog.mockReturnValue(testCatalog(ROWS, logged(['Hammer Curl', 'Hammer Curl', 'Bench Press'])))
})

describe('ExercisePicker', () => {
  it('opens on what the user trains most, then favorites, then well-known ones, each once', () => {
    h.favorites = ['Cable Crunch', 'Bench Press']
    render(<ExercisePicker onPick={vi.fn()} />)
    expect(sections()).toEqual(['Your most used', 'Favorites', 'Well known'])
    expect(listed().slice(0, 3)).toEqual(['Hammer Curl', 'Bench Press', 'Cable Crunch'])
    expect(new Set(listed()).size).toBe(ROWS.length)
    expect(screen.getByText(/Biceps · 2 sessions, last/)).toBeInTheDocument()
  })
  it('has something to show a new user', () => {
    h.useExerciseCatalog.mockReturnValue(testCatalog(ROWS))
    render(<ExercisePicker onPick={vi.fn()} />)
    expect(sections()).toEqual(['Well known'])
  })
  it('leads with stand-ins when replacing an exercise', () => {
    render(<ExercisePicker onPick={vi.fn()} similarTo={{ id: null, name: 'Squat' }} />)
    expect(sections()[0]).toBe('Instead of Squat')
    expect(listed()[0]).not.toBe('Squat')
    expect(listed().slice(0, 2).sort()).toEqual(['Front Squat', 'Leg Press'])
  })
  it('searches while typing', () => {
    render(<ExercisePicker onPick={vi.fn()} />)
    type('pullup')
    expect(listed()).toEqual(['Pull-ups'])
    type('')
    expect(sections()).toContain('Your most used')
  })
  it('filters by muscle and equipment, and says so when nothing fits', () => {
    render(<ExercisePicker onPick={vi.fn()} />)
    fireEvent.click(within(screen.getByRole('group', { name: 'Muscle' })).getByRole('button', { name: 'Legs' }))
    expect(listed().sort()).toEqual(['Front Squat', 'Leg Press', 'Squat'])
    fireEvent.click(within(screen.getByRole('group', { name: 'Equipment' })).getByRole('button', { name: 'Cable' }))
    expect(screen.getByRole('status')).toHaveTextContent('No exercises fit these filters.')
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(sections()).toContain('Your most used')
  })
  it('gives the pick its id and how its sets are entered', () => {
    const onPick = vi.fn()
    render(<ExercisePicker onPick={onPick} />)
    for (const [q, name] of [['squat', 'Squat'], ['pull', 'Pull-ups'], ['hang', 'Dead Hang']]) { type(q); fireEvent.click(screen.getAllByRole('button', { name: new RegExp(`^${name}`) })[0]) }
    expect(onPick.mock.calls.map(c => c[0])).toEqual([
      { exerciseName: 'Squat', kind: 'strength', exerciseId: 'Squat', exerciseType: 'weighted' },
      { exerciseName: 'Pull-ups', kind: 'bodyweight', exerciseId: 'Pull-ups', exerciseType: 'bodyweight' },
      { exerciseName: 'Dead Hang', kind: 'strength', exerciseId: 'Dead Hang', exerciseType: 'timed' },
    ])
  })
  it('stars without picking', () => {
    const onPick = vi.fn()
    h.favorites = ['Bench Press']
    render(<ExercisePicker onPick={onPick} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unfavorite Bench Press' }))
    fireEvent.click(screen.getByRole('button', { name: 'Favorite Squat' }))
    expect(h.toggle.mock.calls.map(c => [c[0].item.name, c[0].isFavorited])).toEqual([['Bench Press', true], ['Squat', false]])
    expect(onPick).not.toHaveBeenCalled()
  })

  it('carries an unmatched search into the custom form and can add a timed one', () => {
    const onPick = vi.fn()
    render(<ExercisePicker onPick={onPick} />)
    type('Wall sit')
    expect(screen.getByText(/No match for “Wall sit”/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '+ Add “Wall sit” as a custom exercise' }))
    fireEvent.change(screen.getByLabelText('Counted in'), { target: { value: 'timed' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add exercise' }))
    expect(onPick).toHaveBeenCalledWith({ exerciseName: 'Wall sit', kind: 'bodyweight', exerciseType: 'timed' })
  })
  it('uses the existing exercise for a custom name that is only another spelling', () => {
    const onPick = vi.fn()
    render(<ExercisePicker onPick={onPick} />)
    fireEvent.click(screen.getByRole('button', { name: '+ Custom exercise' }))
    fireEvent.change(screen.getByLabelText('Custom exercise name'), { target: { value: 'pullups' } })
    expect(screen.getByText(/Already in the list as/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Add Pull-ups' }))
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ exerciseId: 'Pull-ups' }))
  })
  it('does nothing for a blank custom name', () => {
    const onPick = vi.fn()
    render(<ExercisePicker onPick={onPick} />)
    fireEvent.click(screen.getByRole('button', { name: '+ Custom exercise' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add exercise' }))
    expect(onPick).not.toHaveBeenCalled()
  })
  it('says when the list is loading or failed, and still lets a name be typed', () => {
    const refetch = vi.fn()
    h.useExerciseCatalog.mockReturnValue({ ...testCatalog([]), isLoading: true })
    const { rerender } = render(<ExercisePicker onPick={vi.fn()} />)
    expect(screen.getByText('Loading exercises…')).toBeInTheDocument()
    h.useExerciseCatalog.mockReturnValue({ ...testCatalog([]), isError: true, refetch })
    rerender(<ExercisePicker onPick={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refetch).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '+ Custom exercise' })).toBeInTheDocument()
  })
})
