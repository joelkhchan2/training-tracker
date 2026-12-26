import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyGameState, heroCombat, runArena } from '../../domain/game'
import { BattleView } from './BattleView'

const hero = heroCombat({ str: 15, dex: 13, con: 14, level: 1, gear: 0 })

describe('BattleView', () => {
  afterEach(() => vi.useRealTimers())

  it('plays the fights blow by blow and ends on the results', () => {
    vi.useFakeTimers()
    const run = runArena({ userId: 'u', arena: emptyGameState().arena, hero, energy: 6, at: '2026-12-26T10:00:00.000Z' })
    const onClose = vi.fn()
    render(<BattleView fights={run.log} claim={run.claim} hero={hero} level={1} onClose={onClose} />)
    expect(screen.getByText('Fight 1 of 6')).toBeInTheDocument()
    for (let i = 0; i < 400 && !screen.queryByText("Battle results"); i++) act(() => { vi.advanceTimersByTime(1000) })
    expect(screen.getByText('Battle results')).toBeInTheDocument()
    expect(screen.getByText(`+${run.claim.gp}`)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('can be skipped straight to the results', () => {
    const run = runArena({ userId: 'u', arena: emptyGameState().arena, hero, energy: 3, at: 't' })
    render(<BattleView fights={run.log} claim={run.claim} hero={hero} level={1} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(screen.getByText('Battle results')).toBeInTheDocument()
  })
})
