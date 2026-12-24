import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ARENA, isBossStage, monsterFor, zoneFor, type ArenaClaim, type GameSnapshot } from '../../domain/game'
import { ProgressBar, Stat } from './GameBits'
import { formatDate } from './gameUi'

export interface ArenaTabProps {
  snapshot: GameSnapshot
  lastClaim: ArenaClaim | undefined
  progress: number
  busy: boolean
  onFight: () => void
}

export function ArenaTab({ snapshot, lastClaim, progress, busy, onFight }: ArenaTabProps) {
  const a = snapshot.arena
  const zone = zoneFor(a.stage)
  const m = monsterFor(a.stage)
  const need = isBossStage(a.stage) ? 1 : ARENA.winsPerStage
  const e = snapshot.rules.energy
  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h3 className="text-lg font-bold text-text">{zone.name} · Stage {a.stage}</h3>
          <span className="text-xs text-muted">best stage {a.maxStage}</span>
        </div>
        <p className="text-sm text-text">{m.boss ? 'Boss: ' : ''}<span className={m.boss ? 'font-semibold text-[var(--rarity-legendary)]' : ''}>{m.name}</span> · HP {m.hp} · ATK {m.atk}</p>
        <ProgressBar fraction={progress / need} label="Stage progress" />
        <p className="text-xs text-muted">{progress}/{need} wins to clear this stage{m.boss ? ' (boss)' : ''}.</p>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold text-text">Energy</h3>
          <span className="text-sm text-text">{a.energy}/{a.energyCap}</span>
        </div>
        <ProgressBar fraction={a.energy / a.energyCap} barClassName="bg-[var(--game-enchant)]" label="Energy" />
        <Button fullWidth disabled={busy || a.energy < 1} onClick={onFight}>
          {a.energy < 1 ? 'No energy: go train' : `Fight with ${a.energy} energy`}
        </Button>
        <p className="text-xs text-muted">
          Each fight costs 1 energy, and one tap fights until the energy runs out. Energy comes only from training: +{e.perSession} per session, +{e.perQuest} per daily quest, banked up to {e.cap}. Time alone never refills it.
          The hero stops after {ARENA.retreatAfterLosses} losses in a row and keeps the rest of the energy for when you are stronger.
        </p>
      </Card>

      <Card className="space-y-2">
        <h3 className="font-semibold text-text">Your hero</h3>
        <div className="grid grid-cols-4 gap-2">
          <Stat label="ATK" value={a.hero.atk} />
          <Stat label="HP" value={a.hero.hp} />
          <Stat label="Crit" value={`${Math.round(a.hero.crit * 100)}%`} />
          <Stat label="Dodge" value={`${Math.round(a.hero.dodge * 100)}%`} />
        </div>
        <p className="text-xs text-muted">
          ATK from STR {snapshot.stats.str.score}, HP from CON {snapshot.stats.con.score}, crit and dodge from DEX {snapshot.stats.dex.score}, plus level {snapshot.level.level} and gear score {a.gearScore}.
          Real gains in strength (STR), climbing (DEX) and conditioning (CON) raise your hero the most; levels and gear help less as they grow.
        </p>
      </Card>

      {lastClaim ? (
        <Card className="space-y-1">
          <h3 className="font-semibold text-text">Last battle report</h3>
          <p className="text-sm text-text">{lastClaim.wins} won · {lastClaim.losses} lost · stage {lastClaim.stageBefore} to {lastClaim.stageAfter} · +{lastClaim.gp} GP</p>
          {lastClaim.bosses.length > 0 ? <p className="text-sm text-[var(--rarity-legendary)]">Bosses defeated: stage {lastClaim.bosses.join(', ')}. A boss chest is in your Bag.</p> : null}
          <p className="text-xs text-muted">{formatDate(lastClaim.at)} · {a.fights} fights in total · {a.bossesCleared.length} boss{a.bossesCleared.length === 1 ? "" : "es"} defeated</p>
        </Card>
      ) : null}
    </div>
  )
}
