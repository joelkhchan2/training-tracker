import { useNavigate } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { useToday } from '../../lib/useToday'
import { PLAN_NAMES, weekdayOf, type GameSnapshot, type WeekDay } from '../../domain/game'
import { weekText } from './weekText'

type Week = Pick<GameSnapshot, 'trainingWeek' | 'weeklyStreak'>

/** The week at a glance: seven days, sessions against the goal and what today is. Opens the plan. */
export function WeekStrip({ snapshot }: { snapshot: Week }) {
  const nav = useNavigate()
  const today = useToday()
  const w = snapshot.weeklyStreak
  const text = weekText(snapshot, today)
  return (
    <button type="button" onClick={() => nav('/week')} className="w-full space-y-1.5 text-left"
      aria-label={`This week: ${w.thisWeekSessions} of ${w.goal} sessions. ${text} Open your training days.`}>
      <span className="flex items-baseline justify-between gap-2 text-xs text-muted">
        <span>This week <span className="font-semibold text-text">{w.thisWeekSessions}/{w.goal}</span></span>
        {w.current > 0 ? <span>{w.current}-week streak</span> : null}
      </span>
      <WeekDays days={snapshot.trainingWeek.days} today={today} />
      <span className="flex items-baseline justify-between gap-2 text-sm text-text">
        <span className="min-w-0">{text}</span>
        <span className="shrink-0 text-xs text-accent">{snapshot.trainingWeek.nextPlan ? 'Edit' : 'Plan'}</span>
      </span>
    </button>
  )
}

export function WeekDays({ days, today }: { days: WeekDay[]; today: string }) {
  return (
    <span className="grid grid-cols-7 gap-1" aria-hidden="true">
      {days.map(d => (
        <span key={d.date} className="flex flex-col items-center gap-0.5">
          <span className={cn('text-[11px]', d.date === today ? 'font-bold text-accent' : 'text-muted')}>{PLAN_NAMES[weekdayOf(d.date)].slice(0, 1)}</span>
          <span className={cn('flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-bold',
            d.trained ? 'border-accent bg-accent text-accent-fg'
              : d.planned ? (d.date < today ? 'border-dashed border-muted text-muted' : 'border-accent')
                : d.backup ? 'border-dotted border-accent/60' : 'border-border')}>
            {d.trained ? '✓' : ''}
          </span>
        </span>
      ))}
    </span>
  )
}
