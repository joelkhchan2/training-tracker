import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/ui/AppShell'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { useGame, useGameAction } from '../../data/game'
import { PLAN_NAMES, weekdayOf, type GameSnapshot, type TrainingPlan } from '../../domain/game'
import { cn } from '../../lib/cn'
import { useAuth } from '../../lib/useAuth'
import { useToday } from '../../lib/useToday'
import { errorMessage } from '../game/gameUi'
import { usePrefs } from '../settings/usePrefs'
import { WeekDays } from './WeekStrip'
import { goalRate, nextWeekDay, planFit, weekChangeNote, weekText } from './weekText'

/** Your training week: how it is going, which days you mean to train and how many sessions you aim for.
 *  Works the same with the game switched off. */
export function WeekPage() {
  const nav = useNavigate()
  const { user } = useAuth()
  const { snapshot, data, isError, refetch } = useGame(user?.id)
  return (
    <AppShell title="Your week" onBack={() => nav('/')}>
      {snapshot ? <WeekContent snapshot={snapshot} userId={user?.id} readOnly={!!data?.gameTablesMissing} />
        : isError ? (
          <Card className="space-y-3">
            <p role="alert" className="text-text">Could not load your week.</p>
            <Button fullWidth onClick={() => void refetch()}>Try again</Button>
          </Card>
        ) : <p className="text-muted">Loading…</p>}
    </AppShell>
  )
}

function WeekContent({ snapshot, userId, readOnly }: { snapshot: GameSnapshot; userId: string | undefined; readOnly: boolean }) {
  const today = useToday()
  const w = snapshot.weeklyStreak
  const tw = snapshot.trainingWeek
  const rate = goalRate(tw.recent)
  const note = weekChangeNote(tw)
  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <p className="text-sm text-muted">This week <span className="font-semibold text-text">{w.thisWeekSessions} of {w.goal} sessions</span></p>
        <WeekDays days={tw.days} today={today} />
        <p className="text-sm text-text">{weekText(snapshot, today)}</p>
        {note ? <p className="text-xs text-muted">{note}</p> : null}
      </Card>
      <PlanForm snapshot={snapshot} userId={userId} readOnly={readOnly} />
      {rate ? (
        <Card className="space-y-3">
          <h2 className="font-semibold text-text">Recent weeks</h2>
          <p className="text-sm text-text">{rate}</p>
          <ul className="flex gap-1">
            {tw.recent.map(r => {
              const met = r.sessions >= r.goal
              const label = new Date(`${r.week}T12:00:00`).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })
              return (
                <li key={r.week} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-[9px] text-muted min-[360px]:text-[11px]">
                  <span className={cn('flex h-9 w-full items-center justify-center rounded-lg border text-sm font-semibold', met ? 'border-accent bg-accent text-accent-fg' : 'border-border text-text')}>
                    <span aria-hidden="true">{r.sessions}</span><span className="sr-only">{r.sessions} of {r.goal} sessions</span>
                  </span>
                  <span>{label}</span>
                </li>
              )
            })}
          </ul>
          <p className="text-xs text-muted">Sessions per week, by the day the week started. Filled: goal reached.</p>
        </Card>
      ) : null}
    </div>
  )
}

const dayButton = (on: boolean) => cn('min-h-11 rounded-xl border text-sm', on ? 'border-accent bg-accent font-semibold text-accent-fg' : 'border-border text-text')

function PlanForm({ snapshot, userId, readOnly }: { snapshot: GameSnapshot; userId: string | undefined; readOnly: boolean }) {
  const tw = snapshot.trainingWeek
  /** Weekdays in the order of the user's week. */
  const order = tw.days.map(d => weekdayOf(d.date))
  const action = useGameAction(userId)
  const gameOn = usePrefs(s => s.gameEnabled)
  const saved: { plan: TrainingPlan; goal: number } = { plan: tw.nextPlan ?? { days: [], backup: null }, goal: snapshot.goals.nextWeeklySessions }
  // Edits only: what is not touched keeps following what is saved.
  const [draft, setDraft] = useState<{ days?: number[]; backup?: number | null; goal?: number }>({})
  const days = draft.days ?? saved.plan.days
  const picked = draft.backup === undefined ? saved.plan.backup : draft.backup
  const backup = picked !== null && !days.includes(picked) ? picked : null
  const goal = draft.goal ?? saved.goal
  const planChanged = JSON.stringify([days, backup]) !== JSON.stringify([saved.plan.days, saved.plan.backup])
  const changed = planChanged || goal !== saved.goal
  const suggest = tw.usual.length > 0 && JSON.stringify(tw.usual) !== JSON.stringify(days)
  const toggle = (i: number) => { action.reset(); setDraft({ ...draft, days: days.includes(i) ? days.filter(d => d !== i) : [...days, i].sort((a, b) => a - b) }) }
  const changeGoal = (n: number) => { action.reset(); setDraft({ ...draft, goal: Math.max(1, Math.min(7, n)) }) }
  const save = () => action.mutate({ type: 'setQuestTargets', ...(goal !== saved.goal ? { weeklySessions: goal } : {}), ...(planChanged ? { plan: { days, backup } } : {}) }, { onSuccess: () => setDraft({}) })

  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <h2 className="font-semibold text-text">Training days</h2>
        <p className="text-sm text-muted">Deciding the days ahead of time makes it more likely that you go.</p>
      </div>
      <div className="grid grid-cols-7 gap-1" role="group" aria-label="Training days">
        {order.map(i => (
          <button key={i} type="button" aria-label={PLAN_NAMES[i]} aria-pressed={days.includes(i)} disabled={readOnly} onClick={() => toggle(i)} className={dayButton(days.includes(i))}>{PLAN_NAMES[i].slice(0, 2)}</button>
        ))}
      </div>
      {suggest ? (
        <button type="button" disabled={readOnly} className="min-h-11 text-left text-sm text-accent underline" onClick={() => { action.reset(); setDraft({ ...draft, days: tw.usual }) }}>
          Use the days you train most: {order.filter(i => tw.usual.includes(i)).map(i => PLAN_NAMES[i].slice(0, 3)).join(', ')}
        </button>
      ) : null}
      {days.length > 0 && days.length < 7 ? (
        <div className="space-y-1">
          <h3 className="text-sm font-medium text-text">If you miss one, the backup is</h3>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Backup day">
            {[null, ...order.filter(i => !days.includes(i))].map(i => (
              <button key={i ?? 'none'} type="button" aria-label={i === null ? 'No backup day' : `Backup ${PLAN_NAMES[i]}`} aria-pressed={backup === i} disabled={readOnly}
                onClick={() => { action.reset(); setDraft({ ...draft, backup: i }) }} className={cn(dayButton(backup === i), 'px-3')}>{i === null ? 'None' : PLAN_NAMES[i].slice(0, 3)}</button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-text">Weekly goal</h3>
          <p className="text-xs text-muted">{planFit(days.length, goal)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" aria-label="One session fewer" disabled={readOnly || goal <= 1} onClick={() => changeGoal(goal - 1)} className="h-11 w-11 rounded-xl border border-border text-lg text-text disabled:opacity-40">−</button>
          <span className="w-6 text-center text-lg font-bold text-text" aria-live="polite">{goal}</span>
          <button type="button" aria-label="One session more" disabled={readOnly || goal >= 7} onClick={() => changeGoal(goal + 1)} className="h-11 w-11 rounded-xl border border-border text-lg text-text disabled:opacity-40">+</button>
        </div>
      </div>
      {readOnly ? <p className="text-sm text-muted">This cannot be saved yet: the server update for it is missing.</p> : (
        <Button fullWidth disabled={!changed || action.isPending} onClick={save}>{action.isPending ? 'Saving…' : 'Save'}</Button>
      )}
      {action.isError ? <p role="alert" className="text-sm text-danger">{errorMessage(action.error)}</p> : null}
      {action.isSuccess && !changed ? <p role="status" className="text-sm text-accent">Saved.</p> : null}
      <p className="text-xs text-muted">
        Changed days start tomorrow, a changed goal next {nextWeekDay(snapshot)}.
        {gameOn && snapshot.rules.plan ? ` A planned day gives +${snapshot.rules.plan.xp} XP. So does coming back within ${snapshot.rules.plan.bounceDays} days of one you missed.` : ''}
      </p>
    </Card>
  )
}
