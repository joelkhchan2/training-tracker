import { useGame, useGameAction } from '../../data/game'
import { useAuth } from '../../lib/useAuth'
import { cn } from '../../lib/cn'
import { errorMessage } from '../game/gameUi'
import { weekChangeNote } from '../week/weekText'

const DAYS = ['monday', 'sunday'] as const

/** The day the week starts on. Saved with the goals, not with the display preferences, because weekly
 *  goals, quests and streaks count in these weeks: a change needs a date. */
export function WeekStartSetting() {
  const { user } = useAuth()
  const { snapshot, data, isError } = useGame(user?.id)
  const action = useGameAction(user?.id)
  const chosen = snapshot?.trainingWeek.startDay
  const readOnly = !snapshot || !!data?.gameTablesMissing
  const note = snapshot ? weekChangeNote(snapshot.trainingWeek) : null
  return (
    <div className="space-y-2" role="group" aria-label="Week start">
      <h3 className="text-sm font-medium text-muted">Week start</h3>
      <div className="flex flex-wrap gap-2">
        {DAYS.map(day => (
          <button key={day} type="button" aria-pressed={chosen === day} disabled={readOnly || action.isPending}
            onClick={() => { if (day !== chosen) action.mutate({ type: 'setWeekStart', day }) }}
            className={cn('min-h-[44px] rounded-xl border border-border px-4 py-2 text-sm capitalize text-text transition-colors disabled:opacity-60',
              chosen === day ? 'border-accent ring-2 ring-accent' : 'hover:border-accent/50')}>
            {day}
          </button>
        ))}
      </div>
      {action.isError ? <p role="alert" className="text-sm text-danger">{errorMessage(action.error)}</p> : null}
      <p className="text-xs text-muted">
        {!snapshot ? (isError ? 'Could not load your week. Check your signal.' : 'Loading…')
          : readOnly ? 'This cannot be saved yet: the server update for it is missing.'
            : `For your week on Home, weekly goal, streak and weekly quests.${note ? ` ${note}` : ''}`}
      </p>
    </div>
  )
}
