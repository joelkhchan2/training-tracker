import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { useGame } from '../../data/game'
import { useTraining } from '../../data/training'
import { heroLook, sessionReward, type SessionReward } from '../../domain/game'
import { cn } from '../../lib/cn'
import { useAuth } from '../../lib/useAuth'
import { usePrefs } from '../settings/usePrefs'
import { NewBests } from '../progress/NewBest'
import { Burst } from './Effects'
import { ProgressBar } from './GameBits'
import { markCelebratedLevel } from './heroSeen'
import { CURRENCY_ICON } from './icons'
import { playSfx } from './sfx'
import { Sprite } from './Sprite'
import { heroSprite } from './sprites'
import { useCountUp } from './useCountUp'
import type { SavedMark } from './useGameBefore'

const GIVE_UP_MS = 8000

/** What the session just saved earned: new bests first, then XP, level, chests, energy, stats and the week's goal. The
 *  save itself is already done, so leaving early loses nothing. */
export function SessionRewards({ saved, doneTo }: { saved: SavedMark; doneTo: string }) {
  const nav = useNavigate()
  const { user } = useAuth()
  const { snapshot, data, dataUpdatedAt, isFetching } = useGame(user?.id)
  const { training } = useTraining(user?.id)
  const gameOn = usePrefs(s => s.gameEnabled)
  const [gaveUp, setGaveUp] = useState(false)
  useEffect(() => { const t = setTimeout(() => setGaveUp(true), GIVE_UP_MS); return () => clearTimeout(t) }, [])

  const after = snapshot && !isFetching && dataUpdatedAt >= saved.savedAt ? snapshot : null
  const reward = useMemo(() => (saved.before && after ? sessionReward(saved.before, after) : null), [saved.before, after])
  const bests = after && saved.sessionId ? training?.records.get(saved.sessionId) ?? [] : []
  const waiting = !!saved.before && !after && !gaveUp
  const playable = gameOn && !!after && !data?.gameTablesMissing
  const chests = playable ? after.unopenedChests.length : 0
  const energy = playable ? after.arena.energy : 0

  return (
    <div className="space-y-4">
      {waiting ? <p className="py-6 text-center text-sm text-muted">{gameOn ? 'Adding up your rewards…' : 'Checking for new bests…'}</p> : null}
      <NewBests records={bests} />
      {reward && after ? (gameOn ? <RewardDetails reward={reward} gameStart={after.gameStart} /> : <WeekProgress week={reward.week} />) : null}
      <div className="space-y-2">
        {chests > 0 ? <Button fullWidth onClick={() => nav('/hero?tab=bag')}>Open {chests === 1 ? 'your chest' : `${chests} chests`}</Button> : null}
        {energy > 0 ? <Button fullWidth variant={chests > 0 ? 'secondary' : 'primary'} onClick={() => nav('/hero?tab=arena')}>Battle ({energy} energy)</Button> : null}
        <Button fullWidth variant={chests > 0 || energy > 0 ? 'ghost' : 'primary'} onClick={() => nav(doneTo)}>Done</Button>
      </div>
    </div>
  )
}

function RewardDetails({ reward: r, gameStart }: { reward: SessionReward; gameStart: string | null }) {
  const levelled = r.level.to > r.level.from
  // The bar fills from where it was; on a level-up it fills to the end, then shows the new level.
  const [stage, setStage] = useState<0 | 1 | 2>(0)
  useEffect(() => {
    const a = setTimeout(() => setStage(1), 250)
    const b = setTimeout(() => setStage(2), 1150)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [])
  useEffect(() => {
    // Celebrated here, so the Hero page does not repeat it.
    if (levelled) markCelebratedLevel(gameStart, r.level.to)
    playSfx(levelled ? 'levelup' : 'reward')
  }, [levelled, gameStart, r.level.to])
  const xp = useCountUp(r.xp)
  const newLevel = levelled && stage === 2
  const fraction = stage === 0 ? r.bar.from : levelled && stage === 1 ? 1 : r.bar.to
  const newLook = levelled && heroLook(r.level.to).id !== heroLook(r.level.from).id ? heroLook(r.level.to).name : null

  return (
    <div className="space-y-3">
      <div className={cn('relative space-y-2 rounded-2xl border bg-surface p-4', levelled ? 'border-accent' : 'border-border')}>
        <div className="flex items-center gap-3">
          <div className="relative shrink-0">
            <Sprite id={heroSprite(newLevel ? r.level.to : r.level.from)} size={64} className="game-bob" />
            {newLevel ? <Burst count={12} distance={60} /> : null}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className={cn('font-bold', newLevel ? 'game-pop text-accent' : 'text-text')}>{newLevel ? `Level up! ${r.level.to}` : `Level ${levelled ? r.level.from : r.level.to}`}</span>
              <span className="text-2xl font-black text-text">+{xp} XP</span>
            </div>
            <ProgressBar fraction={fraction} label="Level progress" barClassName="duration-700" />
          </div>
        </div>
        {newLook ? <p className="text-sm font-semibold text-accent">New look: {newLook}</p> : null}
        {r.power.atk > 0 || r.power.hp > 0 || r.stats.length > 0 ? (
          <p className="text-sm text-text">
            {[r.power.atk > 0 ? `ATK +${r.power.atk}` : null, r.power.hp > 0 ? `HP +${r.power.hp}` : null, ...r.stats.map((s) => `${s.key} ${s.from} → ${s.to}`)].filter(Boolean).join(' · ')}
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Tile icon={CURRENCY_ICON.chest} value={`+${r.chests.length}`} label={r.chests.length === 1 ? 'chest' : 'chests'} on={r.chests.length > 0} />
        <Tile icon="icons/a-arena" value={`+${Math.max(0, r.energy)}`} label="energy" on={r.energy > 0} />
        <Tile icon={CURRENCY_ICON.gp} value={`+${Math.max(0, r.gp)}`} label="GP" on={r.gp > 0} />
      </div>

      <WeekProgress week={r.week} />

      {r.feats.length > 0 || r.quests.length > 0 ? (
        <ul className="space-y-1 rounded-2xl border border-border bg-surface p-3 text-sm">
          {r.quests.map((q) => <Line key={q} icon="icons/q-daily">{q}</Line>)}
          {r.feats.slice(0, 5).map((f) => <Line key={f.key} icon="icons/fx-star">Feat: {f.name}</Line>)}
          {r.feats.length > 5 ? <li className="text-muted">and {r.feats.length - 5} more feat{r.feats.length === 6 ? '' : 's'}</li> : null}
        </ul>
      ) : null}
    </div>
  )
}

function WeekProgress({ week }: { week: SessionReward['week'] }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-3">
      <p className={cn('text-sm font-semibold', week.hitNow ? 'text-accent' : 'text-text')}>
        {week.hitNow ? 'Weekly goal reached!' : week.done >= week.goal ? 'Weekly goal done' : `${week.goal - week.done} more this week for your goal`}
      </p>
      <div className="flex gap-1.5" role="img" aria-label={`${Math.min(week.done, week.goal)} of ${week.goal} sessions this week`}>
        {Array.from({ length: week.goal }, (_, i) => (
          <span key={i} className={cn('h-3 w-3 rounded-full border border-muted', i < week.done ? 'bg-accent' : 'bg-bg', i === week.done - 1 && 'game-pop')} />
        ))}
      </div>
    </div>
  )
}

function Tile({ icon, value, label, on }: { icon: string; value: string; label: string; on: boolean }) {
  return (
    <div className={cn('flex flex-col items-center rounded-2xl border bg-surface p-2', on ? 'game-rise border-accent' : 'border-border opacity-50')}>
      <Sprite id={icon} size={34} />
      <p className="text-lg font-bold text-text">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  )
}

function Line({ icon, children }: { icon: string; children: ReactNode }) {
  return <li className="flex items-center gap-2 text-text"><Sprite id={icon} size={17} className="shrink-0" /><span className="min-w-0">{children}</span></li>
}
