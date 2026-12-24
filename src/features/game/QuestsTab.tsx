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
  busy: boolean
}

export function QuestsTab({ snapshot, questTargets, onToggle, onSaveTargets, busy }: QuestsTabProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(questTargets)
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
            <p className="text-xs text-muted">New targets apply from today; earlier days keep the targets they were judged by.</p>
            <p className="text-xs text-muted">
              Suggested: about half your best set ({best.pushups ? `push-ups 3 x ${Math.max(1, Math.round(best.pushups / 2))}` : 'log a set of push-ups'}; {best.pullups ? `pull-ups 3 x ${Math.max(1, Math.round(best.pullups / 2))}` : 'log a set of pull-ups'}).
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => { setDraft(questTargets); setEditing(false) }}>Cancel</Button>
              <Button size="sm" disabled={busy} onClick={() => { onSaveTargets(draft); setEditing(false) }}>Save targets</Button>
            </div>
          </div>
        ) : (
          <button type="button" className="text-sm text-accent underline" onClick={() => { setDraft(questTargets); setEditing(true) }}>Edit push-up and pull-up targets</button>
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
        <p className="text-xs text-muted">Each weekly quest gives +{xp.weeklyQuest} XP. Clear all three for a weekly chest (uncommon or better).</p>
      </Card>

      <Card className="space-y-2">
        <h3 className="font-semibold text-text">Weekly streak</h3>
        <p className="text-3xl font-bold text-text">{weeklyStreak.current} <span className="text-base font-normal text-muted">week{weeklyStreak.current === 1 ? '' : 's'}</span></p>
        <p className="text-sm text-muted">This week: {weeklyStreak.thisWeekSessions}/{weeklyStreak.goal} sessions · best {weeklyStreak.best} · {snapshot.streakFreezes} freeze{snapshot.streakFreezes === 1 ? '' : 's'}</p>
        <p className="text-xs text-muted">A week counts when you log {weeklyStreak.goal} sessions. Rest days never break it. A missed week uses a streak freeze automatically if you have one.</p>
      </Card>
    </div>
  )
}
