import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import type { DailyQuestKey, GameSnapshot, QuestTargetEntry } from '../../domain/game'

type Targets = Omit<QuestTargetEntry, 'from'>
import { ProgressBar } from './GameBits'

export interface QuestsTabProps {
  snapshot: GameSnapshot
  questTargets: Targets
  onToggle: (key: DailyQuestKey, done: boolean) => void
  onSaveTargets: (t: Targets) => void
  onWager: (stake: number) => void
  busy: boolean
}

export function QuestsTab({ snapshot, questTargets, onToggle, onSaveTargets, onWager, busy }: QuestsTabProps) {
  const [editing, setEditing] = useState(false)
  const withGoals = (t: Targets): Targets => ({ ...t, weeklySessions: t.weeklySessions ?? snapshot.goals.weeklySessions, steps: t.steps ?? snapshot.goals.steps })
  const [draft, setDraft] = useState(withGoals(questTargets))
  const [stake, setStake] = useState(25)
  const best = { pushups: snapshot.metrics['set.maxReps.pushups'] ?? 0, pullups: snapshot.metrics['set.maxReps.pullups'] ?? 0 }
  const allDone = snapshot.dailyQuests.every(q => q.done)
  const { weeklyStreak } = snapshot
  const xp = snapshot.rules.xp

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold text-text">Daily quests</h3>
          <span className="text-xs text-muted">Clear streak: {snapshot.dailyClearStreak} day{snapshot.dailyClearStreak === 1 ? '' : 's'}</span>
        </div>
        <ul className="space-y-2">
          {snapshot.dailyQuests.map(q => (
            <li key={q.key} className={cn('flex items-center justify-between gap-3 rounded-xl border p-3', q.done ? 'border-accent bg-bg' : 'border-border')}>
              <div className="min-w-0">
                <p className={cn('font-medium', q.done ? 'text-accent' : 'text-text')}>{q.done ? '✓ ' : ''}{q.label}</p>
                <p className="text-xs text-muted">{q.target}{q.source === 'auto' ? ' · detected from your log' : ''} · +{xp.quest} XP</p>
              </div>
              {q.source === 'auto' ? null : (
                <Button size="sm" variant={q.done ? 'secondary' : 'primary'} disabled={busy} onClick={() => onToggle(q.key, !q.done)}>
                  {q.done ? 'Undo' : 'Done'}
                </Button>
              )}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          {allDone ? 'All clear today. You rolled the d20 for a bonus.' : `Clear all three for +${xp.dailyClear} XP and a d20 roll: a natural 20 adds +${xp.critDay} XP.`}
          {' '}Sets you log in a home workout or gym session count automatically.
        </p>

        {editing ? (
          <div className="space-y-2 rounded-xl border border-border p-3">
            {(['pushups', 'pullups'] as const).map(k => (
              <div key={k} className="flex items-center gap-2 text-sm">
                <span className="w-20 text-text">{k === 'pushups' ? 'Push-ups' : 'Pull-ups'}</span>
                <input aria-label={`${k} sets`} type="number" min={1} className="w-16 rounded-lg border border-border bg-bg px-2 py-1 text-text" value={draft[k].sets}
                  onChange={e => setDraft({ ...draft, [k]: { ...draft[k], sets: Number(e.target.value) } })} />
                <span className="text-muted">sets of</span>
                <input aria-label={`${k} reps`} type="number" min={1} className="w-16 rounded-lg border border-border bg-bg px-2 py-1 text-text" value={draft[k].reps}
                  onChange={e => setDraft({ ...draft, [k]: { ...draft[k], reps: Number(e.target.value) } })} />
              </div>
            ))}
            <div className="flex items-center gap-2 text-sm">
              <span className="w-20 text-text">Weekly</span>
              <input aria-label="weekly session goal" type="number" min={1} max={7} className="w-16 rounded-lg border border-border bg-bg px-2 py-1 text-text" value={draft.weeklySessions}
                onChange={e => setDraft({ ...draft, weeklySessions: Number(e.target.value) })} />
              <span className="text-muted">sessions per week</span>
            </div>
            <div className="flex items-center gap-2 text-sm">
              <span className="w-20 text-text">Steps</span>
              <input aria-label="daily step goal" type="number" min={1000} step={500} className="w-24 rounded-lg border border-border bg-bg px-2 py-1 text-text" value={draft.steps}
                onChange={e => setDraft({ ...draft, steps: Number(e.target.value) })} />
              <span className="text-muted">per day</span>
            </div>
            <p className="text-xs text-muted">Goals you set yourself work better than fixed ones. New targets apply from today (the weekly goal from next Monday); earlier days keep the targets they were judged by.</p>
            <p className="text-xs text-muted">
              Suggested: about half your best set ({best.pushups ? `push-ups 3 x ${Math.max(1, Math.round(best.pushups / 2))}` : 'log a set of push-ups'}; {best.pullups ? `pull-ups 3 x ${Math.max(1, Math.round(best.pullups / 2))}` : 'log a set of pull-ups'}).
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => { setDraft(withGoals(questTargets)); setEditing(false) }}>Cancel</Button>
              <Button size="sm" disabled={busy} onClick={() => { onSaveTargets(draft); setEditing(false) }}>Save targets</Button>
            </div>
          </div>
        ) : (
          <button type="button" className="text-sm text-accent underline" onClick={() => { setDraft(withGoals(questTargets)); setEditing(true) }}>Edit your goals</button>
        )}
      </Card>

      <Card className="space-y-3">
        <h3 className="font-semibold text-text">Weekly quests</h3>
        <ul className="space-y-3">
          {snapshot.weeklyQuests.map(w => (
            <li key={w.key} className="space-y-1">
              <div className="flex items-baseline justify-between text-sm">
                <span className={w.done ? 'text-accent' : 'text-text'}>{w.done ? '✓ ' : ''}{w.label}</span>
                <span className="text-xs text-muted">{w.progress}/{w.target}</span>
              </div>
              <ProgressBar fraction={w.progress / w.target} />
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">Each weekly quest gives +{xp.weeklyQuest} XP. Two of them rotate every Monday, picked from what you actually train. Clear all of them for a weekly chest (uncommon or better).</p>
      </Card>

      <Card className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold text-text">Monthly challenge</h3>
          <span className="text-xs text-muted">{snapshot.monthly.month}</span>
        </div>
        <div className="flex items-baseline justify-between text-sm">
          <span className={snapshot.monthly.done ? 'text-accent' : 'text-text'}>{snapshot.monthly.done ? '✓ ' : ''}{snapshot.monthly.goal} sessions this month</span>
          <span className="text-xs text-muted">{Math.min(snapshot.monthly.sessions, snapshot.monthly.goal)}/{snapshot.monthly.goal}</span>
        </div>
        <ProgressBar fraction={snapshot.monthly.sessions / snapshot.monthly.goal} />
        <p className="text-xs text-muted">+{snapshot.rules.monthly.xp} XP and a rare-or-better chest. The first session of each month also gives a fresh-start bonus.</p>
      </Card>

      <Card className="space-y-2">
        <h3 className="font-semibold text-text">Weekly streak</h3>
        <p className="text-3xl font-bold text-text">{weeklyStreak.current} <span className="text-base font-normal text-muted">week{weeklyStreak.current === 1 ? '' : 's'}</span></p>
        <p className="text-sm text-muted">This week: {weeklyStreak.thisWeekSessions}/{weeklyStreak.goal} sessions · best {weeklyStreak.best} · {snapshot.streakFreezes} freeze{snapshot.streakFreezes === 1 ? '' : 's'}</p>
        {weeklyStreak.repairable ? (
          <p className="rounded-xl border border-orange-500/60 p-2 text-sm text-orange-500">
            Last week was missed. Log {weeklyStreak.repairable.sessionsNeeded} sessions this week to restore your streak to {weeklyStreak.repairable.streak} weeks.
          </p>
        ) : null}
        <p className="text-xs text-muted">A week counts when you log {weeklyStreak.goal} sessions. Rest days never break it. A missed week uses a streak freeze automatically if you have one; without one, a single missed week can be repaired by doing one extra session the week after.</p>
      </Card>

      <Card className="space-y-2">
        <h3 className="font-semibold text-text">Weekly wager</h3>
        {snapshot.wager ? (
          <p className="text-sm text-text">
            {snapshot.wager.status === 'won'
              ? `Won: ${snapshot.wager.payout} GP paid out.`
              : `${snapshot.wager.stake} GP staked. Hit ${weeklyStreak.goal} sessions this week to get ${snapshot.wager.payout} GP back.`}
          </p>
        ) : weeklyStreak.thisWeekSessions >= weeklyStreak.goal ? (
          <p className="text-sm text-muted">This week's goal is already met. You can wager again next Monday.</p>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {[10, 25, 50, 100, snapshot.rules.wager.maxStake].filter((v, i, a) => a.indexOf(v) === i).map(v => (
                <button key={v} type="button" onClick={() => setStake(v)} className={cn('rounded-full border px-3 py-1 text-sm', stake === v ? 'border-accent text-accent' : 'border-border text-muted')}>{v} GP</button>
              ))}
            </div>
            <Button size="sm" disabled={busy || snapshot.gp < stake} onClick={() => onWager(stake)}>
              Stake {stake} GP, win {stake * snapshot.rules.wager.payoutMultiplier}
            </Button>
          </div>
        )}
        <p className="text-xs text-muted">Optional. Stake GP that you will hit this week's session goal; hit it and get {snapshot.rules.wager.payoutMultiplier}x back, miss it and the stake is gone. One wager per week, placed before the goal is met, up to {snapshot.rules.wager.maxStake} GP.</p>
      </Card>
    </div>
  )
}
