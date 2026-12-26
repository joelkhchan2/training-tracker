import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { useAuth } from '../../lib/useAuth'
import { useGame, useToggleQuest } from '../../data/game'
import { ProgressBar } from './GameBits'
import { Sprite } from './Sprite'
import { powerUpSince, readHeroSeen } from './heroSeen'
import { heroSprite } from './sprites'
import { HIGHLIGHT_BORDER, HIGHLIGHT_TEXT, errorMessage } from './gameUi'

/** Compact hero summary on Home: level, XP bar, today's daily quests, chests waiting. */
export function HeroHomeCard() {
  const { user } = useAuth()
  const nav = useNavigate()
  const { data, snapshot } = useGame(user?.id)
  const toggle = useToggleQuest(user?.id)
  const [error, setError] = useState<string | null>(null)
  if (!snapshot) return null
  const { level } = snapshot
  const chests = snapshot.unopenedChests.length
  const missing = !!data?.gameTablesMissing
  const powerUp = powerUpSince(readHeroSeen(), snapshot)
  return (
    <Card className="space-y-3">
      <button type="button" className="w-full space-y-1 text-left" onClick={() => nav('/hero')}
        aria-label={`Hero: level ${level.level} ${snapshot.stats.className}, ${snapshot.gp} GP, ${snapshot.weeklyStreak.current}-week streak. Open Hero.`}>
        <div className="flex items-center gap-3">
          <Sprite id={heroSprite(level.level)} size={40} className="game-bob" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold text-text">Level {level.level} {snapshot.stats.className}</span>
              <span className="text-xs text-muted">{snapshot.gp.toLocaleString()} GP · {snapshot.weeklyStreak.current}-week streak</span>
            </div>
            <ProgressBar fraction={level.fraction} label={`Level ${level.level} progress`} />
          </div>
        </div>
      </button>
      <div className="flex gap-2">
        {snapshot.dailyQuests.map(q => (
          <button key={q.key} type="button" disabled={toggle.isPending || q.source === 'auto' || missing}
            onClick={() => { setError(null); toggle.mutate({ key: q.key, done: !q.done }, { onError: e => setError(errorMessage(e)) }) }}
            aria-pressed={q.done}
            title={q.source === 'auto' ? 'Detected from your log' : undefined}
            className={cn('min-h-11 flex-1 rounded-xl border px-1 text-xs', q.done ? 'border-accent bg-bg font-semibold text-accent' : 'border-border text-text')}>
            {q.done ? 'Done: ' : ''}{q.label}{q.source === 'auto' ? ' (auto)' : ''}
          </button>
        ))}
      </div>
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
      {missing ? <p className="text-xs text-muted">Quests and chests start working once the game's database update is applied.</p> : null}
      {snapshot.weeklyStreak.repairable ? (
        <p className={cn('text-xs', HIGHLIGHT_TEXT)}>Repair your {snapshot.weeklyStreak.repairable.streak}-week streak: {snapshot.weeklyStreak.repairable.sessionsNeeded} sessions this week.</p>
      ) : snapshot.nextGoals[0] ? (
        <p className="text-xs text-muted">Almost there: {snapshot.nextGoals[0].def.name} ({Math.round((snapshot.nextGoals[0].value / snapshot.nextGoals[0].def.threshold) * 100)}%)</p>
      ) : null}
      {snapshot.arena.energy > 0 && !missing ? (
        <button type="button" className="min-h-11 w-full rounded-xl border border-accent text-sm font-semibold text-accent" onClick={() => nav('/hero?tab=arena')}>
          {powerUp?.energy ? `Your training earned +${powerUp.energy} energy: ` : ''}{snapshot.arena.energy} energy ready, battle in the arena
        </button>
      ) : null}
      {chests > 0 && !missing ? (
        <button type="button" className={cn('min-h-11 w-full rounded-xl border text-sm font-semibold', HIGHLIGHT_BORDER, HIGHLIGHT_TEXT)} onClick={() => nav('/hero?tab=bag')}>
          {chests} chest{chests === 1 ? '' : 's'} to open
        </button>
      ) : null}
    </Card>
  )
}
