import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import type { DailyQuestKey, GameSnapshot, ResolvedTargets } from '../../domain/game'
import { Burst } from './Effects'
import { ProgressBar } from './GameBits'
import { questIcon } from './icons'
import { playSfx } from './sfx'
import { localDateString } from '../../domain'
import { Sprite } from './Sprite'
import { HIGHLIGHT_BORDER, HIGHLIGHT_TEXT, formatMonth } from './gameUi'
import { nextWeekDay } from '../week/weekText'

type Targets = ResolvedTargets

export interface QuestsTabProps {
  snapshot: GameSnapshot
  today: string
  currentTargets: Targets
  /** Targets in force from tomorrow: what the goals form edits. */
  nextTargets: Targets
  onToggle: (key: DailyQuestKey, done: boolean) => void
  onSaveTargets: (t: Targets) => void
  onBonus: (key: string, done: boolean) => void
  onWager: (stake: number) => void
  busy: boolean
}

type Draft = { puSets: string; puReps: string; plSets: string; plReps: string; weekly: string; steps: string }
const FIELDS: { key: keyof Draft; label: string; min: number; max: number }[] = [
  { key: 'puSets', label: 'Push-up sets', min: 1, max: 20 },
  { key: 'puReps', label: 'Push-up reps', min: 1, max: 500 },
  { key: 'plSets', label: 'Pull-up sets', min: 1, max: 20 },
  { key: 'plReps', label: 'Pull-up reps', min: 1, max: 500 },
  { key: 'weekly', label: 'Weekly sessions', min: 1, max: 7 },
  { key: 'steps', label: 'Daily steps', min: 1000, max: 50000 },
]
/** Returns an error message for a field, or null when it is a whole number in range. */
function fieldError(value: string, min: number, max: number): string | null {
  if (value.trim() === '') return 'Required'
  const n = Number(value)
  if (!Number.isInteger(n)) return 'Whole number'
  if (n < min || n > max) return `${min.toLocaleString()}-${max.toLocaleString()}`
  return null
}

const chip = (active: boolean) => cn('min-h-11 rounded-full border px-3 text-sm', active ? 'border-accent font-semibold text-accent' : 'border-border text-muted')

export function QuestsTab({ snapshot, today, currentTargets, nextTargets, onToggle, onSaveTargets, onBonus, onWager, busy }: QuestsTabProps) {
  const [editing, setEditing] = useState(false)
  // Quest just completed on this screen: plays a sparkle burst on it (presentation only).
  const [celebrate, setCelebrate] = useState<{ key: string; n: number } | null>(null)
  const toDraft = (): Draft => ({
    puSets: String(nextTargets.pushups.sets), puReps: String(nextTargets.pushups.reps),
    plSets: String(nextTargets.pullups.sets), plReps: String(nextTargets.pullups.reps),
    weekly: String(snapshot.goals.nextWeeklySessions), steps: String(nextTargets.steps ?? snapshot.goals.steps),
  })
  const [draft, setDraft] = useState<Draft>(toDraft)
  const [stake, setStake] = useState(25)
  const best = { pushups: snapshot.metrics['set.maxReps.pushups'] ?? 0, pullups: Math.max(snapshot.metrics['set.maxReps.pullups'] ?? 0, snapshot.metrics['set.maxReps.chinups'] ?? 0) }
  const allDone = snapshot.dailyQuests.every(q => q.done)
  const clearRoll = snapshot.feed.find(e => e.kind === 'daily_clear' && localDateString(new Date(e.at)) === today) ?? null
  const changed = JSON.stringify([nextTargets.pushups, nextTargets.pullups, nextTargets.steps]) !== JSON.stringify([currentTargets.pushups, currentTargets.pullups, currentTargets.steps])
  const { weeklyStreak, bonusQuest: bonus } = snapshot
  const weekly = snapshot.weeklyQuests
  const weekDay = nextWeekDay(snapshot)
  const weeklyLeft = Math.max(0, weekly.length - snapshot.weeklySlack - weekly.filter(w => w.done).length)
  const xp = snapshot.rules.xp
  const errors = Object.fromEntries(FIELDS.map(f => [f.key, fieldError(draft[f.key], f.min, f.max)])) as Record<keyof Draft, string | null>
  const valid = Object.values(errors).every(e => e == null)
  const maxStake = snapshot.rules.wager.maxStake
  const stakeOptions = [10, 25, 50, 100, maxStake].filter((v, i, a) => v <= maxStake && a.indexOf(v) === i)
  const minLeft = Math.min(snapshot.rules.wager.minSessionsLeft ?? 1, weeklyStreak.goal)
  const tooLate = weeklyStreak.goal - weeklyStreak.thisWeekSessions < minLeft

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold text-text">Daily quests</h3>
          <span className="text-xs text-muted">Clear streak: {snapshot.dailyClearStreak} day{snapshot.dailyClearStreak === 1 ? '' : 's'}</span>
        </div>
        <ul className="space-y-2">
          {snapshot.dailyQuests.map(q => (
            <li key={q.key} className={cn('relative flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border p-3', q.done ? 'border-accent bg-bg' : 'border-border')}>
              <div key={q.done ? 'done' : 'todo'} className={cn('relative shrink-0', q.done ? 'game-pop' : 'opacity-70 grayscale-[60%]')}>
                <Sprite id={questIcon(q.key)} size={34} />
                {celebrate?.key === q.key && q.done ? <Burst key={celebrate.n} /> : null}
              </div>
              <div className="min-w-0 flex-1 basis-28">
                <p className={cn('font-medium', q.done ? 'text-accent' : 'text-text')}>{q.done ? 'Done: ' : ''}{q.label}</p>
                <p className="text-xs text-muted">{q.key === 'steps10k' ? 'Tap when you hit it' : q.target}{q.source === 'auto' ? ' · detected from your log' : ''} · +{xp.quest} XP</p>
              </div>
              {q.source === 'auto' ? null : (
                <Button size="sm" variant="secondary" disabled={busy} aria-label={`${q.done ? 'Undo' : 'Mark done'}: ${q.label}`} onClick={() => { if (!q.done) { setCelebrate({ key: q.key, n: Date.now() }); playSfx('quest') } onToggle(q.key, !q.done) }}>
                  {q.done ? 'Undo' : 'Mark done'}
                </Button>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          {allDone ? (clearRoll ? `All clear today: ${clearRoll.label.replace(/^.*?: /, '')} (+${clearRoll.xp} XP).` : 'All clear today.') : `Clear all three for +${xp.dailyClear} XP and a d20 roll: a natural 20 adds +${xp.critDay} XP.`}
          {' '}Sets you log in a home workout or gym session count automatically.
        </p>

        {editing ? (
          <form className="space-y-2 rounded-xl border border-border p-3" onSubmit={e => { e.preventDefault(); if (valid) { onSaveTargets({
            pushups: { sets: Number(draft.puSets), reps: Number(draft.puReps) }, pullups: { sets: Number(draft.plSets), reps: Number(draft.plReps) },
            weeklySessions: Number(draft.weekly), steps: Number(draft.steps),
          }); setEditing(false) } }}>
            <div className="grid grid-cols-2 gap-2">
              {FIELDS.map(f => (
                <label key={f.key} className="space-y-1 text-sm text-text">
                  <span className="block text-xs text-muted">{f.label}</span>
                  <input aria-label={f.label} aria-invalid={!!errors[f.key]} inputMode="numeric" type="number" min={f.min} max={f.max}
                    step={1}
                    className={cn('min-h-11 w-full rounded-lg border bg-bg px-2 text-text', errors[f.key] ? 'border-danger' : 'border-border')}
                    value={draft[f.key]} onChange={e => setDraft({ ...draft, [f.key]: e.target.value })} />
                  {errors[f.key] ? <span className="block text-xs text-danger">{errors[f.key]}</span> : null}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted">Goals you set yourself work better than fixed ones. Push-up, pull-up and step targets start tomorrow; the weekly goal starts next {weekDay}. Days already under way keep the targets they were judged by.</p>
            <p className="text-xs text-muted">
              Suggested: about half your best set ({best.pushups ? `push-ups ${Math.max(1, Math.round(best.pushups / 2))}` : 'log a set of push-ups'}; {best.pullups ? `pull-ups ${Math.max(1, Math.round(best.pullups / 2))}` : 'log a set of pull-ups'}).
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => { setDraft(toDraft()); setEditing(false) }}>Cancel</Button>
              <Button size="sm" type="submit" disabled={busy || !valid}>Save targets</Button>
            </div>
          </form>
        ) : (
          <div>
            <button type="button" className="min-h-11 text-sm text-accent underline" onClick={() => { setDraft(toDraft()); setEditing(true) }}>Edit your goals</button>
            {changed ? <p className="text-xs text-muted">From tomorrow: push-ups {nextTargets.pushups.sets}x{nextTargets.pushups.reps}, pull-ups {nextTargets.pullups.sets}x{nextTargets.pullups.reps}, {(nextTargets.steps ?? snapshot.goals.steps).toLocaleString()} steps.</p> : null}
          </div>
        )}
      </Card>

      {bonus ? (
        <Card className="space-y-2">
          <h3 className="font-semibold text-text">Bonus quest</h3>
          <div className={cn('relative flex items-center gap-3 rounded-xl border p-3', bonus.done ? 'border-accent bg-bg' : 'border-border')}>
            <div key={bonus.done ? 'done' : 'todo'} className={cn('relative shrink-0', bonus.done ? 'game-pop' : 'opacity-70 grayscale-[60%]')}>
              <Sprite id={questIcon(bonus.key)} size={34} />
              {celebrate?.key === bonus.key && bonus.done ? <Burst key={celebrate.n} /> : null}
            </div>
            <div className="min-w-0 flex-1">
              <p className={cn('font-medium', bonus.done ? 'text-accent' : 'text-text')}>{bonus.done ? 'Done: ' : ''}{bonus.label}</p>
              <p className="text-xs text-muted">{bonus.hint} · +{xp.quest} XP</p>
            </div>
            <Button size="sm" variant="secondary" disabled={busy} aria-label={`${bonus.done ? 'Undo' : 'Mark done'}: ${bonus.label}`}
              onClick={() => { if (!bonus.done) { setCelebrate({ key: bonus.key, n: Date.now() }); playSfx('quest') } onBonus(bonus.key, !bonus.done) }}>
              {bonus.done ? 'Undo' : 'Mark done'}
            </Button>
          </div>
          <p className="text-xs text-muted">A different one every day, for rest days too. Skipping it costs nothing: it is not part of the daily clear.</p>
        </Card>
      ) : null}

      <Card className="space-y-3">
        <h3 className="font-semibold text-text">Weekly quests</h3>
        <ul className="space-y-3">
          {snapshot.weeklyQuests.map(w => (
            <li key={w.key} className="flex items-center gap-3">
              <div className={cn('shrink-0', w.done ? '' : 'opacity-70 grayscale-[60%]')}><Sprite id={questIcon(w.key)} size={34} /></div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className={w.done ? 'text-accent' : 'text-text'}>{w.done ? 'Done: ' : ''}{w.label}</span>
                  <span className="shrink-0 text-xs text-muted">{w.progress}/{w.target}</span>
                </div>
                <ProgressBar fraction={w.progress / w.target} label={w.label} />
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">Each one gives +{xp.weeklyQuest} XP. The session goal is there every week; the rest change every {weekDay}, picked from what you actually train. {snapshot.weeklySlack > 0 ? `Clear any ${weekly.length - snapshot.weeklySlack} of the ${weekly.length} for a weekly chest (uncommon or better)` : 'Clear all of them for a weekly chest (uncommon or better)'}{weeklyLeft === 0 ? ': done.' : `: ${weeklyLeft} to go.`}</p>
      </Card>

      <Card className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold text-text">Monthly challenge</h3>
          <span className="text-xs text-muted">{formatMonth(snapshot.monthly.month)}</span>
        </div>
        <div className="flex items-baseline justify-between text-sm">
          <span className={snapshot.monthly.done ? 'text-accent' : 'text-text'}>{snapshot.monthly.done ? 'Done: ' : ''}{snapshot.monthly.goal} sessions this month</span>
          <span className="text-xs text-muted">{Math.min(snapshot.monthly.sessions, snapshot.monthly.goal)}/{snapshot.monthly.goal}</span>
        </div>
        <ProgressBar fraction={snapshot.monthly.sessions / snapshot.monthly.goal} label="Monthly challenge" />
        <p className="text-xs text-muted">Your weekly goal on the 1st, times 4 (less for a month you started partway). +{snapshot.rules.monthly.xp} XP and a rare-or-better chest. The first session of each month also gives a fresh-start bonus.</p>
      </Card>

      <Card className="space-y-2">
        <h3 className="font-semibold text-text">Weekly streak</h3>
        <p className="text-3xl font-bold text-text">{weeklyStreak.current} <span className="text-base font-normal text-muted">week{weeklyStreak.current === 1 ? '' : 's'}</span></p>
        <p className="text-sm text-muted">
          This week: {weeklyStreak.thisWeekSessions}/{weeklyStreak.goal} sessions · best {weeklyStreak.best} week{weeklyStreak.best === 1 ? '' : 's'} · {snapshot.streakFreezes} freeze{snapshot.streakFreezes === 1 ? '' : 's'} (max {snapshot.rules.freezeCap})
        </p>
        {snapshot.goals.nextWeeklySessions !== weeklyStreak.goal ? <p className="text-xs text-muted">Your new goal of {snapshot.goals.nextWeeklySessions} sessions starts next {weekDay}.</p> : null}
        {weeklyStreak.repairable ? (
          <p className={cn('rounded-xl border p-2 text-sm', HIGHLIGHT_BORDER, HIGHLIGHT_TEXT)}>
            Last week was missed. Log {weeklyStreak.repairable.sessionsNeeded} sessions this week to restore your streak to {weeklyStreak.repairable.streak} weeks.
          </p>
        ) : null}
        <p className="text-xs text-muted">A week counts when you reach your session goal. Rest days never break it. A missed week is covered by a streak freeze when you next hit your goal; without one, a single missed week can be repaired by doing one extra session the week after.</p>
      </Card>

      <Card className="space-y-2">
        <h3 className="font-semibold text-text">Weekly wager</h3>
        {snapshot.wager ? (
          <p className="text-sm text-text" role="status">
            {snapshot.wager.status === 'won' ? `Won: ${snapshot.wager.payout} GP paid out.`
              : snapshot.wager.status === 'void' ? `Void: the goal was already met when you staked, so your ${snapshot.wager.stake} GP was refunded.`
                : `${snapshot.wager.stake} GP staked. Hit ${weeklyStreak.goal} sessions this week to get ${snapshot.wager.payout} GP back.`}
          </p>
        ) : weeklyStreak.thisWeekSessions >= weeklyStreak.goal ? (
          <p className="text-sm text-muted">This week's goal is already met. You can wager again next {weekDay}.</p>
        ) : tooLate ? (
          <p className="text-sm text-muted">Too late this week: a wager needs at least {minLeft} sessions still to go. You can wager again next {weekDay}.</p>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Stake">
              {stakeOptions.map(v => (
                <button key={v} type="button" aria-pressed={stake === v} onClick={() => setStake(v)} className={chip(stake === v)}>{v} GP</button>
              ))}
            </div>
            <Button size="sm" disabled={busy || snapshot.gp < stake} onClick={() => onWager(stake)}>
              Stake {stake} GP to get {stake * snapshot.rules.wager.payoutMultiplier} GP back
            </Button>
            {snapshot.gp < stake ? <p className="text-xs text-muted">You have {snapshot.gp.toLocaleString()} GP.</p> : null}
          </div>
        )}
        <p className="text-xs text-muted">Optional. Stake GP that you will hit this week's session goal; hit it and get {snapshot.rules.wager.payoutMultiplier}x back, miss it and the stake is gone. One wager per week, placed {minLeft > 1 ? `with at least ${minLeft} sessions to go` : 'before the goal is met'}, up to {snapshot.rules.wager.maxStake} GP.</p>
      </Card>
    </div>
  )
}
