import { Button } from '../../components/ui/Button'
import { heroLook } from '../../domain/game'
import { GameDialog } from './ChestRoll'
import { Burst, Rays } from './Effects'
import { Sprite } from './Sprite'
import { heroSprite } from './sprites'

/** Level-up celebration: rays, sparkles, the hero (in a new outfit at milestones). */
export function LevelUp({ from, to, chests, onClose }: { from: number; to: number; chests: number; onClose: () => void }) {
  const look = heroLook(to)
  const newLook = heroLook(from).id !== look.id
  return (
    <GameDialog label={`Level up to ${to}`} closable onClose={onClose}>
      <div className="relative flex h-40 items-center justify-center">
        <Rays color="var(--accent)" size={260} />
        <div className="game-pop relative"><Sprite id={heroSprite(to)} size={96} className="game-bob" /></div>
        <Burst count={14} distance={100} />
      </div>
      <p className="game-rise text-xs font-bold uppercase tracking-[0.3em] text-accent">Level up</p>
      <p className="game-rise text-4xl font-black text-text">Level {to}</p>
      {to - from > 1 ? <p className="text-sm text-muted">Up {to - from} levels since you last looked.</p> : null}
      {newLook ? <p className="game-rise text-sm font-semibold text-accent">New look: {look.name}!</p> : look.next ? <p className="text-xs text-muted">Next new look at level {look.next.from}: {look.next.name}</p> : null}
      {chests > 0 ? <p className="text-sm text-text">{chests} chest{chests === 1 ? '' : 's'} waiting in your Bag.</p> : null}
      <Button fullWidth onClick={onClose}>Continue</Button>
    </GameDialog>
  )
}
