import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { SummarySheet } from './SummarySheet'
import type { ProgressionOutcomeDisplay } from './SummarySheet'
import { usePrefs } from '../settings/usePrefs'
import type { DetectedPR } from '../../domain'

describe('SummarySheet progression outcomes', () => {
  it('renders an increase outcome as "Name prev → next (+delta)"', () => {
    const outcomes: ProgressionOutcomeDisplay[] = [
      { exerciseName: 'Squat', action: 'increase', previousWeight: 100, nextWeight: 105 },
    ]
    render(
      <SummarySheet
        tonnage={0}
        setCount={0}
        exerciseCount={0}
        prs={[]}
        progressionOutcomes={outcomes}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByText('Squat 100 → 105 (+5)')).toBeInTheDocument()
  })

  it('renders a hold outcome with the fails count when known', () => {
    const outcomes: ProgressionOutcomeDisplay[] = [
      { exerciseName: 'Bench Press', action: 'hold', previousWeight: 135, nextWeight: 135, fails: 2, failsBeforeDeload: 3 },
    ]
    render(
      <SummarySheet
        tonnage={0}
        setCount={0}
        exerciseCount={0}
        prs={[]}
        progressionOutcomes={outcomes}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByText('Bench Press held (2/3 fails)')).toBeInTheDocument()
  })

  it('renders a hold outcome without a fails count as plain "held"', () => {
    const outcomes: ProgressionOutcomeDisplay[] = [
      { exerciseName: 'Bench Press', action: 'hold', previousWeight: 135, nextWeight: 135 },
    ]
    render(
      <SummarySheet
        tonnage={0}
        setCount={0}
        exerciseCount={0}
        prs={[]}
        progressionOutcomes={outcomes}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByText('Bench Press held')).toBeInTheDocument()
  })

  it('renders a deload outcome as "Name deload → next"', () => {
    const outcomes: ProgressionOutcomeDisplay[] = [
      { exerciseName: 'Deadlift', action: 'deload', previousWeight: 100, nextWeight: 90 },
    ]
    render(
      <SummarySheet
        tonnage={0}
        setCount={0}
        exerciseCount={0}
        prs={[]}
        progressionOutcomes={outcomes}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByText('Deadlift deload → 90')).toBeInTheDocument()
  })

  it('renders nothing progression-related when there are no outcomes', () => {
    render(
      <SummarySheet tonnage={0} setCount={0} exerciseCount={0} prs={[]} onClose={vi.fn()} />,
    )

    expect(screen.queryByText(/held|deload|→/)).not.toBeInTheDocument()
  })
})

describe('SummarySheet — weight unit (kg)', () => {
  afterEach(() => usePrefs.setState({ weightUnit: 'lb' }))

  it('progression delta equals the difference of the two DISPLAYED (converted) endpoints', () => {
    usePrefs.setState({ weightUnit: 'kg' })
    const outcomes: ProgressionOutcomeDisplay[] = [
      { exerciseName: 'Squat', action: 'increase', previousWeight: 100, nextWeight: 105 },
    ]
    render(<SummarySheet tonnage={0} setCount={0} exerciseCount={0} prs={[]} progressionOutcomes={outcomes} onClose={vi.fn()} />)
    // 100->45.4, 105->47.6, delta = round1(47.6 - 45.4) = 2.2 (NOT 2.3 from converting the raw lb delta)
    expect(screen.getByText('Squat 45.4 kg → 47.6 kg (+2.2)')).toBeInTheDocument()
  })

  it('formatPr converts e1RM/volume values but leaves a V-grade PR unconverted', () => {
    usePrefs.setState({ weightUnit: 'kg' })
    const prs: DetectedPR[] = [
      { exerciseName: 'Squat', prType: 'e1rm', oldValue: 250, newValue: 265 },
      { exerciseName: 'Climbing', prType: 'max_v_grade', oldValue: 4, newValue: 5 },
    ]
    render(<SummarySheet tonnage={0} setCount={0} exerciseCount={0} prs={prs} onClose={vi.fn()} />)
    // 265 -> 120.2 kg, 250 -> 113.4 kg
    expect(screen.getByText('New record: Squat e1RM 120.2 kg (was 113.4 kg)')).toBeInTheDocument()
    expect(screen.getByText('New record: Climbing max V-grade 5 (was 4)')).toBeInTheDocument()
  })
})

describe('SummarySheet — cycle training-max bumps', () => {
  it('renders each bump as "🔺 Name prev → next" under a New cycle header', () => {
    render(
      <SummarySheet
        tonnage={0}
        setCount={0}
        exerciseCount={0}
        prs={[]}
        trainingMaxBumps={[
          { name: 'Squat', previous: 200, next: 210 },
          { name: 'Bench Press', previous: 100, next: 105 },
        ]}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByText('New cycle — training max increased')).toBeInTheDocument()
    expect(screen.getByText('🔺 Squat 200 → 210')).toBeInTheDocument()
    expect(screen.getByText('🔺 Bench Press 100 → 105')).toBeInTheDocument()
  })

  it('omits the New cycle section entirely when there are no bumps', () => {
    render(<SummarySheet tonnage={0} setCount={0} exerciseCount={0} prs={[]} onClose={vi.fn()} />)
    expect(screen.queryByText('New cycle — training max increased')).not.toBeInTheDocument()
  })
})

describe('SummarySheet — dropped-exercise warning', () => {
  it('shows a visible alert naming the exercise when one set was dropped', () => {
    render(
      <SummarySheet
        tonnage={0}
        setCount={0}
        exerciseCount={0}
        prs={[]}
        droppedExerciseNames={['Front Lever Progression']}
        onClose={vi.fn()}
      />,
    )

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent("Couldn't save 1 exercise")
    expect(alert).toHaveTextContent('Front Lever Progression')
    expect(alert).toHaveTextContent('re-log')
  })

  it('pluralizes and lists multiple dropped exercises', () => {
    render(
      <SummarySheet
        tonnage={0}
        setCount={0}
        exerciseCount={0}
        prs={[]}
        droppedExerciseNames={['Front Lever Progression', 'Scapular Pull-ups']}
        onClose={vi.fn()}
      />,
    )

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent("Couldn't save 2 exercises")
    expect(alert).toHaveTextContent('Front Lever Progression, Scapular Pull-ups')
  })

  it('shows no warning when nothing was dropped', () => {
    render(<SummarySheet tonnage={0} setCount={0} exerciseCount={0} prs={[]} onClose={vi.fn()} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('SummarySheet — tonnage tile', () => {
  afterEach(() => usePrefs.setState({ weightUnit: 'lb' }))

  it('keeps thousands grouping in lb mode', () => {
    render(<SummarySheet tonnage={1000} setCount={0} exerciseCount={0} prs={[]} onClose={vi.fn()} />)
    expect(screen.getByText('1,000')).toBeInTheDocument()
  })

  it('converts (and keeps grouping) in kg mode', () => {
    usePrefs.setState({ weightUnit: 'kg' })
    render(<SummarySheet tonnage={1000} setCount={0} exerciseCount={0} prs={[]} onClose={vi.fn()} />)
    expect(screen.getByText('453.6 kg')).toBeInTheDocument() // toDisplayWeight(1000, 'kg')
  })
})
