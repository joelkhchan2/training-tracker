import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { testCatalog } from '../../data/testCatalog'
import { ExercisePickerSheet } from './ExercisePickerSheet'
import { SubstituteSheet } from './SubstituteSheet'

vi.mock('../../lib/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))
vi.mock('../../data/exerciseCatalog', () => ({ useExerciseCatalog: () => testCatalog([{ id: 'sq', name: 'Squat' }, { id: 'lp', name: 'Leg Press' }]) }))
vi.mock('../../data/favoriteExercises', () => ({ useFavoriteIds: () => [], isFavorite: () => false, useToggleFavorite: () => ({ mutate: vi.fn() }) }))

describe('ExercisePickerSheet', () => {
  it('passes the pick on and can be closed', () => {
    const onPick = vi.fn(), onClose = vi.fn()
    render(<ExercisePickerSheet onPick={onPick} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /^Squat/ }))
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ exerciseName: 'Squat' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('SubstituteSheet', () => {
  const props = { currentExerciseId: 'sq', currentName: 'Squat', onClose: vi.fn() }
  it('lists stand-ins and swaps for this session only by default', () => {
    const onPick = vi.fn()
    render(<SubstituteSheet {...props} canPersist onPick={onPick} />)
    expect(screen.getByText('Instead of Squat')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Leg Press/ }))
    expect(onPick).toHaveBeenLastCalledWith(expect.objectContaining({ exerciseId: 'lp' }), false)
    fireEvent.click(screen.getByRole('checkbox', { name: /Change in my program/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Leg Press/ }))
    expect(onPick).toHaveBeenLastCalledWith(expect.objectContaining({ exerciseId: 'lp' }), true)
  })
  it('hides the program option where there is no program slot', () => {
    render(<SubstituteSheet {...props} canPersist={false} onPick={vi.fn()} />)
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })
})
