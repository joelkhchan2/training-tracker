import { useMemo } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { ARENA, heroLook, isBossStage, monsterFor, nextBossStage, zoneFor, type ArenaClaim, type GameSnapshot } from '../../domain/game'
import { ArenaScene } from './BattleView'
import { ItemIcon, ProgressBar, Stat } from './GameBits'
import { Sprite } from './Sprite'
import { formatWait, useCountdown } from './useCountdown'
import { arenaOdds } from './arenaOdds'
import type { PowerUp } from './heroSeen'
import { heroSprite, monsterSprite } from './sprites'
import { formatDate } from './gameUi'
import { nextWeekDay } from '../week/weekText'

export interface ArenaTabProps {
  snapshot: GameSnapshot
  lastClaim: ArenaClaim | undefined
  progress: number
  busy: boolean
  powerUp: PowerUp | null
  onDismissPowerUp: () => void
  /** Fight once, or (count undefined) with all energy. */
  onFight: (count?: number) => void
}

const pct = (x: number) => `${Math.round(x * 100)}%`

export function ArenaTab({ snapshot, lastClaim, progress, busy, powerUp, onDismissPowerUp, onFight }: ArenaTabProps) {
  const a = snapshot.arena
  const zone = zoneFor(a.stage)
  const m = monsterFor(a.stage)
  const need = isBossStage(a.stage) ? 1 : ARENA.winsPerStage
  const e = snapshot.rules.energy
  const level = snapshot.level.level
  const look = heroLook(level)
  const heroId = heroSprite(level)
  const odds = useMemo(() => arenaOdds(snapshot), [snapshot])
  const boss = odds.boss
  const wait = useCountdown(a.nextEnergyAt)
  const refill = a.refill
  const bossSprite = monsterSprite(boss.name)

  return (
    <div className="space-y-4">
      {powerUp ? <PowerUpCard powerUp={powerUp} energy={a.energy} busy={busy} onFight={() => { onDismissPowerUp(); onFight() }} onDismiss={onDismissPowerUp} /> : null}

      <Card className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="text-lg font-bold text-text">{zone.name} · Stage {a.stage}</h3>
          <span className="text-xs text-muted">best {a.maxStage}</span>
        </div>
        <ArenaScene stage={a.stage} heroId={heroId} monster={m.name} heroClass="game-bob" monsterClass="game-bob" />
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-sm text-text">
            {m.boss ? 'Boss: ' : ''}<span className={m.boss ? 'font-semibold text-[var(--rarity-legendary)]' : 'font-semibold'}>{m.name}</span>
            <span className="text-muted"> · HP {m.hp} · ATK {m.atk}</span>
          </p>
          <span className={cn('shrink-0 text-sm font-semibold', odds.now >= 0.7 ? 'text-[var(--rarity-uncommon)]' : odds.now >= 0.35 ? 'text-[var(--rarity-legendary)]' : 'text-danger')}>{pct(odds.now)} to win</span>
        </div>
        <ProgressBar fraction={progress / need} label="Stage progress" />
        <p className="text-xs text-muted">{progress}/{need} wins to clear this stage{m.boss ? ' (boss)' : ''}.</p>

        <div className="flex items-baseline justify-between pt-1">
          <h4 className="font-semibold text-text">Energy</h4>
          <span className="text-sm text-text">{a.energy}/{a.energyCap}</span>
        </div>
        <ProgressBar fraction={a.energy / a.energyCap} barClassName="bg-[var(--game-enchant)]" label="Energy" />
        {a.energy < 1 ? (
          <Button fullWidth disabled>{wait ? `Next energy in ${wait}` : 'No energy: go train'}</Button>
        ) : (
          <div className="flex gap-2">
            <Button className="flex-1" variant="secondary" disabled={busy} onClick={() => onFight(1)}>Fight once</Button>
            <Button className="flex-1" disabled={busy} onClick={() => onFight()}><span className="truncate">Auto-battle ({a.energy})</span></Button>
          </div>
        )}
        <p className="text-xs text-muted">
          1 energy per fight. Training gives the most: +{e.perSession} per session, +{e.perQuest} per daily quest, banked up to {e.cap}.
          {refill ? ` It also comes back with time, one every ${refill.everyHours} hours up to ${refill.upTo}${refill.fasterTimes > 1 ? `, or every ${formatWait(refill.everyHours / refill.fasterTimes * 3_600_000).replace(' h', ' hours')} for ${refill.fasterForHours / 24} days after a session` : ''}.` : ''}
          {' '}Losing to a boss, or twice in a row to anyone else, pushes you back one stage; a few wins there earn a rematch.
        </p>
        {wait && a.energy >= 1 ? <p className="text-sm text-text">Next energy in {wait}{a.fastUntil ? ' (faster since you trained)' : ''}.</p> : null}
        {a.energyDebt > 0 ? <p className="text-xs text-muted">You owe {a.energyDebt} energy: a quest or session that earned it was taken back after it was spent. New training pays it off first.</p> : null}
      </Card>

      {a.bounty ? (
        <Card className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-semibold text-text">Weekly bounty</h3>
            <span className="text-xs text-muted">{Math.min(a.bounty.wins, a.bounty.target)}/{a.bounty.target}</span>
          </div>
          <ProgressBar fraction={a.bounty.wins / a.bounty.target} label="Weekly bounty" />
          <p className="text-sm text-text">{a.bounty.wins >= a.bounty.target ? `Done: paid out. A new one starts on ${nextWeekDay(snapshot)}.` : `Win ${a.bounty.target} fights this week for ${a.bounty.gp} GP and ${a.bounty.rerollTokens} reroll token${a.bounty.rerollTokens === 1 ? '' : 's'}.`}</p>
        </Card>
      ) : null}

      <ZoneMap stage={a.stage} maxStage={a.maxStage} progress={progress} heroId={heroId} />

      <Card className="space-y-3">
        <div className="flex items-center gap-3">
          <Sprite id={bossSprite.id} hue={bossSprite.hue} size={48} flip />
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-text">Next boss: {boss.name}</h3>
            <p className="text-xs text-muted">Stage {boss.stage} · HP {boss.hp} · ATK {boss.atk}</p>
          </div>
          <span className="text-lg font-bold text-text">{pct(odds.vsBoss)}</span>
        </div>
        <ProgressBar fraction={odds.vsBoss} label={`Win chance against ${boss.name}`} />
        {odds.vsBoss >= 0.99 ? (
          <p className="text-sm text-text">Your hero would beat this boss now. {a.stage === boss.stage ? 'Go and fight it.' : `Keep winning to reach stage ${boss.stage}.`}</p>
        ) : (
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">What would help most</p>
            <ul className="space-y-1">
              {odds.ups.map(u => (
                <li key={u.key} className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="text-text">{u.label}</span>
                  <span className={cn('shrink-0 font-semibold', u.gain > 0.005 ? 'text-[var(--rarity-uncommon)]' : 'text-muted')}>
                    {pct(u.chance)}{u.gain > 0.005 ? ` (+${Math.round(u.gain * 100)})` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-xs text-muted">Chances come from 200 simulated fights with your hero as it is now.</p>
      </Card>

      <Card className="space-y-2">
        <div className="flex items-center gap-3">
          <Sprite id={heroId} size={64} className="game-bob" />
          <div className="min-w-0">
            <h3 className="font-semibold text-text">Your hero: {look.name}</h3>
            <p className="text-xs text-muted">{look.next ? `New look at level ${look.next.from}: ${look.next.name}` : 'Final look reached'}</p>
          </div>
        </div>
        {Object.values(snapshot.equipped).length > 0 ? (
          <div className="flex flex-wrap gap-1.5" role="img" aria-label={`Wearing ${Object.values(snapshot.equipped).map(i => i.name).join(', ')}`}>
            {Object.values(snapshot.equipped).map(i => <ItemIcon key={i.id} item={i} size={17} />)}
          </div>
        ) : null}
        <div className="grid grid-cols-4 gap-2">
          <Stat label="ATK" value={a.hero.atk} />
          <Stat label="HP" value={a.hero.hp} />
          <Stat label="Crit" value={pct(a.hero.crit)} />
          <Stat label="Dodge" value={pct(a.hero.dodge)} />
        </div>
        <p className="text-xs text-muted">
          Every session you log makes the hero stronger: {a.training.sessions} so far this game. STR {snapshot.stats.str.exact} drives ATK, CON {snapshot.stats.con.exact} HP, DEX {snapshot.stats.dex.exact} crit and dodge; level {level} and gear score {a.gearScore} add to them.
        </p>
      </Card>

      {lastClaim ? (
        <Card className="space-y-1">
          <h3 className="font-semibold text-text">Last battle</h3>
          <p className="text-sm text-text">{lastClaim.wins} won · {lastClaim.losses} lost · stage {lastClaim.stageBefore} to {lastClaim.stageAfter} · +{lastClaim.gp} GP</p>
          <p className="text-xs text-muted">{formatDate(lastClaim.at)} · {a.fights} fights in total · {a.bossesCleared.length} boss{a.bossesCleared.length === 1 ? '' : 'es'} defeated</p>
        </Card>
      ) : null}
    </div>
  )
}

/** The current zone as a path of 10 stages: cleared, current (with the hero) and the boss ahead. */
function ZoneMap({ stage, maxStage, progress, heroId }: { stage: number; maxStage: number; progress: number; heroId: string }) {
  const bossStage = nextBossStage(stage)
  const first = bossStage - ARENA.bossEvery + 1
  const zone = zoneFor(first)
  const stages = Array.from({ length: ARENA.bossEvery }, (_, i) => first + i)
  const nextZone = zoneFor(bossStage + 1)
  const boss = monsterSprite(monsterFor(bossStage).name)
  return (
    <Card className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h3 className="font-semibold text-text">Map: {zone.name}</h3>
        <span className="text-xs text-muted">Stages {first}–{bossStage}</span>
      </div>
      <div className="relative pt-9" role="img" aria-label={`Zone map: on stage ${stage} of ${first} to ${bossStage}; boss at stage ${bossStage}`}>
        <div className="absolute inset-x-3 top-[3.05rem] h-1 rounded bg-border" />
        <div className="relative flex items-center justify-between">
          {stages.map(s => {
            const isBoss = s === bossStage
            const cleared = s < Math.max(stage, maxStage)
            const here = s === stage
            return (
              <div key={s} className="relative flex flex-col items-center">
                {here ? <div className="absolute -top-9 left-1/2 -translate-x-1/2"><Sprite id={heroId} size={32} className="game-bob" /></div> : null}
                {isBoss ? (
                  <div className={cn('flex h-9 w-9 items-center justify-center rounded-full border-2 bg-bg', cleared ? 'border-accent' : 'border-[var(--rarity-legendary)]')}>
                    <Sprite id={boss.id} hue={boss.hue} size={28} flip className={cleared ? 'opacity-50' : undefined} />
                  </div>
                ) : (
                  <div className={cn('h-4 w-4 rounded-full border-2', cleared ? 'border-accent bg-accent' : here ? 'border-accent bg-bg' : 'border-border bg-bg')} />
                )}
                <span className={cn('mt-1 text-[10px]', here ? 'font-bold text-text' : 'text-muted')}>{s}</span>
              </div>
            )
          })}
        </div>
      </div>
      <p className="text-xs text-muted">
        Stage {stage}: {progress}/{isBossStage(stage) ? 1 : ARENA.winsPerStage} wins. Beat {monsterFor(bossStage).name} to reach {nextZone.name}.
      </p>
    </Card>
  )
}

function PowerUpCard({ powerUp, energy, busy, onFight, onDismiss }: { powerUp: PowerUp; energy: number; busy: boolean; onFight: () => void; onDismiss: () => void }) {
  return (
    <Card className="game-pop space-y-2 border-2 border-accent">
      <h3 className="font-bold text-text">Your training powered up your hero</h3>
      <ul className="space-y-0.5 text-sm text-text">
        {powerUp.energy > 0 ? <li>+{powerUp.energy} energy</li> : null}
        {powerUp.stats.map(s => <li key={s.key}>{s.key} {s.from} → {s.to}</li>)}
        {powerUp.level ? <li>Level {powerUp.level.from} → {powerUp.level.to}</li> : null}
        {powerUp.newLook ? <li className="font-semibold text-accent">New look: {powerUp.newLook}</li> : null}
      </ul>
      <div className="flex gap-2">
        {energy > 0 ? <Button className="flex-1" disabled={busy} onClick={onFight}>Battle now</Button> : null}
        <Button className="flex-1" variant="secondary" onClick={onDismiss}>Got it</Button>
      </div>
    </Card>
  )
}
