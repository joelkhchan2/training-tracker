import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { useAuth } from '../../lib/useAuth'
import { useGame, useToggleQuest } from '../../data/game'
import { ProgressBar } from './GameBits'
import { Sprite } from './Sprite'
import { nextUp } from './nextUp'
import { playSfx } from './sfx'
import { useToday } from '../../lib/useToday'
import { powerUpSince, readHeroSeen } from './heroSeen'
import { heroSprite } from './sprites'
import { HIGHLIGHT_BORDER, HIGHLIGHT_TEXT, errorMessage } from './gameUi'

/** Compact hero summary on Home: level, XP bar, today's daily quests, chests waiting. */
export function HeroHomeCard() {
  const { user } = useAuth()
  const nav = useNavigate()
  const { data, snapshot } = useGame(user?.id)
  const toggle = useToggleQuest(user?.id)
  const today = useToday()
  const [error, setError] = useState<string | null>(null)
  if (!snapshot) return null
  const { level, weeklyStreak: week } = snapshot
  const chests = snapshot.unopenedChests.length
  const up = nextUp(snapshot)
  const missing = !!data?.gameTablesMissing
  const powerUp = powerUpSince(readHeroSeen(), snapshot)
  return (
    <Card className="space-y-3">
      <button type="button" className="w-full space-y-1 text-left" onClick={() => nav('/hero')}
        aria-label={`Hero: level ${level.level} ${snapshot.stats.className}, ${snapshot.gp} GP, ${week.thisWeekSessions} of ${week.goal} sessions this week, ${week.current}-week streak. Open Hero.`}>
        <div className="flex items-center gap-3">
          <Sprite id={heroSprite(level.level)} size={48} className="game-bob" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold text-text">Level {level.level} {snapshot.stats.className}</span>
              <span className="shrink-0 text-xs text-muted">{snapshot.gp.toLocaleString()} GP</span>
            </div>
            <ProgressBar fraction={level.fraction} label={`Level ${level.level} progress`} />
            <div className="flex items-center gap-2 text-xs text-muted">
              <span>This week</span>
              <span className="flex gap-1" aria-hidden="true">
                {Array.from({ length: week.goal }, (_, i) => <span key={i} className={cn('h-2.5 w-2.5 rounded-full border border-muted', i < week.thisWeekSessions ? 'bg-accent' : 'bg-bg')} />)}
              </span>
              <span>{week.thisWeekSessions}/{week.goal}</span>
              {week.current > 0 ? <span className="ml-auto">{week.current}-week streak</span> : null}
            </div>
          </div>
        </div>
      </button>
      <div className="flex gap-2">
        {snapshot.dailyQuests.map(q => (
          <button key={q.key} type="button" disabled={toggle.isPending || q.source === 'auto' || missing}
            onClick={() => { setError(null); if (!q.done) playSfx('quest'); toggle.mutate({ key: q.key, done: !q.done, date: today }, { onError: e => setError(errorMessage(e)) }) }}
            aria-pressed={q.done}
            title={q.source === 'auto' ? 'Detected from your log' : undefined}
            className={cn('min-h-11 flex-1 rounded-xl border px-1 text-xs', q.done ? 'border-accent bg-bg font-semibold text-accent' : 'border-border text-text')}>
            {q.done ? 'Done: ' : ''}{q.label}{q.source === 'auto' ? ' (auto)' : ''}
          </button>
        ))}
      </div>
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
      {missing ? <p className="text-xs text-muted">Quests and chests start working once the game's database update is applied.</p> : null}
      {up ? <p className={cn('text-sm', up.urgent ? HIGHLIGHT_TEXT : 'text-text')}><span className="font-semibold">Next up:</span> {up.text}</p> : null}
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
