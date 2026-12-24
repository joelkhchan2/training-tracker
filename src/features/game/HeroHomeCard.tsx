import { useNavigate } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { useAuth } from '../../lib/useAuth'
import { useGame, useToggleQuest } from '../../data/game'
import { ProgressBar } from './GameBits'

/** Compact hero summary on Home: level, XP bar, today's daily quests, chests waiting. */
export function HeroHomeCard() {
  const { user } = useAuth()
  const nav = useNavigate()
  const { snapshot } = useGame(user?.id)
  const toggle = useToggleQuest(user?.id)
  if (!snapshot) return null
  const { level } = snapshot
  const chests = snapshot.unopenedChests.length
  return (
    <Card className="space-y-3">
      <button type="button" className="w-full space-y-1 text-left" onClick={() => nav('/hero')} aria-label="Open hero">
        <div className="flex items-baseline justify-between">
          <span className="font-semibold text-text">Level {level.level} {snapshot.stats.className}</span>
          <span className="text-xs text-muted">{snapshot.gp.toLocaleString()} GP · streak {snapshot.weeklyStreak.current}w</span>
        </div>
        <ProgressBar fraction={level.fraction} />
      </button>
      <div className="flex gap-2">
        {snapshot.dailyQuests.map(q => (
          <button key={q.key} type="button" disabled={toggle.isPending || q.source === 'auto'}
            onClick={() => toggle.mutate({ key: q.key, done: !q.done })}
            aria-pressed={q.done}
            className={cn('flex-1 rounded-xl border px-2 py-2 text-xs', q.done ? 'border-accent bg-bg font-semibold text-accent' : 'border-border text-text')}>
            {q.done ? '✓ ' : ''}{q.label}
          </button>
        ))}
      </div>
      {snapshot.weeklyStreak.repairable ? (
        <p className="text-xs text-orange-500">Repair your {snapshot.weeklyStreak.repairable.streak}-week streak: {snapshot.weeklyStreak.repairable.sessionsNeeded} sessions this week.</p>
      ) : snapshot.nextGoals[0] ? (
        <p className="text-xs text-muted">Almost there: {snapshot.nextGoals[0].def.name} ({Math.round((snapshot.nextGoals[0].value / snapshot.nextGoals[0].def.threshold) * 100)}%)</p>
      ) : null}
      {chests > 0 ? (
        <button type="button" className="w-full rounded-xl border border-orange-500/70 py-2 text-sm font-semibold text-orange-500" onClick={() => nav('/hero?tab=bag')}>
          {chests} chest{chests === 1 ? '' : 's'} to open
        </button>
      ) : null}
    </Card>
  )
}
