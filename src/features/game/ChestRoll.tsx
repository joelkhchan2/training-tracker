import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import type { GearItem, OpenedChest } from '../../domain/game'
import { ItemCard } from './GameBits'
import { RARITY_TEXT, rarityLabel } from './gameUi'

/** Full-screen d20 roll animation, then the loot reveal. The outcome is already decided
 *  (seeded); the animation is only presentation. */
export function ChestRoll({ opened, item, onClose }: { opened: OpenedChest; item: GearItem | undefined; onClose: () => void }) {
  const [face, setFace] = useState(1)
  const [phase, setPhase] = useState<'rolling' | 'confirm' | 'reveal'>('rolling')

  useEffect(() => {
    const spin = setInterval(() => setFace(1 + Math.floor(Math.random() * 20)), 70)
    const stop1 = setTimeout(() => {
      clearInterval(spin)
      setFace(opened.natural)
      setPhase(opened.confirm != null ? 'confirm' : 'reveal')
    }, 1100)
    return () => { clearInterval(spin); clearTimeout(stop1) }
  }, [opened.natural, opened.confirm])

  useEffect(() => {
    if (phase !== 'confirm') return
    const t = setTimeout(() => setPhase('reveal'), 1200)
    return () => clearTimeout(t)
  }, [phase])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-label="Chest roll">
      <div className="w-full max-w-sm space-y-4 rounded-2xl bg-surface p-5 text-center">
        <div className={`mx-auto flex h-24 w-24 items-center justify-center rounded-2xl border-4 border-accent text-4xl font-black ${phase === 'rolling' ? 'animate-pulse text-text' : opened.natural === 20 ? 'text-orange-500' : opened.natural === 1 ? 'text-red-500' : 'text-text'}`}>
          {face}
        </div>
        <p className="text-sm text-muted">
          {phase === 'rolling' ? 'Rolling the d20…' : `Natural ${opened.natural}${opened.modified !== opened.natural ? ` (+luck = ${opened.modified})` : ''}`}
          {opened.natural === 20 && phase !== 'rolling' ? ' — critical! Confirming…' : ''}
          {opened.natural === 1 && phase !== 'rolling' ? ' — critical fail!' : ''}
        </p>
        {phase === 'reveal' && opened.confirm != null ? <p className="text-sm text-muted">Confirm roll: {opened.confirm}</p> : null}
        {phase === 'reveal' ? (
          <>
            <p className={`text-xl font-bold ${RARITY_TEXT[opened.rarity]}`}>{rarityLabel(opened.rarity)}!{opened.pity ? ' (bad-luck protection)' : ''}</p>
            {item ? <div className="text-left"><ItemCard item={item} /></div> : null}
            <p className="text-sm text-text">
              +{opened.gp} GP{opened.rerollTokens ? ' · +1 reroll token' : ''}{opened.enchantScrolls ? ' · +1 enchant scroll' : ''}
            </p>
            <Button fullWidth onClick={onClose}>Collect</Button>
          </>
        ) : null}
      </div>
    </div>
  )
}
