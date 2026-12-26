import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '../../components/ui/Button'
import type { GearItem, OpenedChest, Rarity } from '../../domain/game'
import { cn } from '../../lib/cn'
import { rarityRank } from '../../domain/game'
import { Burst, Rays } from './Effects'
import { ItemCard } from './GameBits'
import { CURRENCY_ICON, itemIcon } from './icons'
import { Sprite } from './Sprite'
import { chestSprite } from './sprites'
import { RARITY_TEXT, rarityLabel } from './gameUi'

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Accessible modal shell: focus moves in, Escape / backdrop close only when `closable`, the panel
 *  scrolls instead of clipping on small screens or large text. */
export function GameDialog({ label, closable, onClose, children }: { label: string; closable: boolean; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closable) onClose()
      if (e.key === 'Tab' && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>('button, [href], [tabindex]:not([tabindex="-1"])')
        if (f.length === 0) { e.preventDefault(); return }
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; prev?.focus?.() }
  }, [closable, onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => { if (closable) onClose() }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} onClick={e => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-sm space-y-4 overflow-y-auto rounded-2xl bg-surface p-5 text-center outline-none">
        {children}
      </div>
    </div>
  )
}

/** d20 roll animation, then the loot reveal. The outcome is already decided (seeded); the
 *  animation is only presentation, and it is skipped for prefers-reduced-motion. */
export function ChestRoll({ opened, item, floor, onClose }: { opened: OpenedChest; item: GearItem | undefined; floor?: Rarity | null; onClose: () => void }) {
  const instant = reducedMotion()
  const [face, setFace] = useState(instant ? opened.natural : 1)
  const [phase, setPhase] = useState<'rolling' | 'confirm' | 'reveal'>(instant ? 'reveal' : 'rolling')
  const collect = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (instant) return
    const spin = setInterval(() => setFace(1 + Math.floor(Math.random() * 20)), 70)
    const stop1 = setTimeout(() => {
      clearInterval(spin)
      setFace(opened.natural)
      setPhase(opened.confirm != null ? 'confirm' : 'reveal')
    }, 1100)
    return () => { clearInterval(spin); clearTimeout(stop1) }
  }, [instant, opened.natural, opened.confirm])

  useEffect(() => {
    if (phase !== 'confirm') return
    const t = setTimeout(() => setPhase('reveal'), 1200)
    return () => clearTimeout(t)
  }, [phase])

  useEffect(() => { if (phase === 'reveal') collect.current?.querySelector('button')?.focus() }, [phase])

  const floorRaised = opened.natural === 1 && opened.rarity !== 'common'
  return (
    <GameDialog label="Chest roll" closable={phase === 'reveal'} onClose={onClose}>
      <div className="relative flex justify-center">
        {phase === 'reveal' && opened.rarity !== 'common' ? <Rays color={`var(--rarity-${opened.rarity})`} size={opened.rarity === 'legendary' ? 280 : 200} /> : null}
        <Sprite id={phase === 'reveal' ? 'icons/c-chest-open' : chestSprite(floor ?? null)} size={phase === 'reveal' ? 68 : 64} className={cn('relative', phase === 'reveal' ? 'game-pop' : 'game-wobble')} />
        {phase === 'reveal' && rarityRank(opened.rarity) >= 2 ? <Burst count={rarityRank(opened.rarity) >= 4 ? 16 : 10} distance={rarityRank(opened.rarity) >= 4 ? 90 : 64} /> : null}
      </div>
      <div aria-hidden="true" className={`mx-auto flex h-24 w-24 items-center justify-center rounded-2xl border-4 border-accent text-4xl font-black ${phase === 'rolling' ? 'animate-pulse text-text' : opened.natural === 20 ? 'text-[var(--rarity-legendary)]' : opened.natural === 1 ? 'text-red-500' : 'text-text'}`}>
        {face}
      </div>
      <div aria-live="polite" className="space-y-2">
        <p className="text-sm text-muted">
          {phase === 'rolling' ? 'Rolling the d20…' : `You rolled a natural ${opened.natural}${opened.modified !== opened.natural ? ` (+luck and pity = ${opened.modified})` : ''}`}
          {opened.natural === 20 && phase === 'confirm' ? '. Critical! Rolling again to confirm (15+ needed)…' : ''}
          {opened.natural === 1 && phase !== 'rolling' ? '. Critical fail!' : ''}
        </p>
        {phase === 'reveal' && opened.confirm != null ? (
          <p className="text-sm text-muted">Confirm roll: {opened.confirm}{opened.rarity === 'legendary' ? ', confirmed!' : ', not confirmed (15+ needed), so it is epic.'}</p>
        ) : null}
        {phase === 'reveal' ? (
          <>
            <p className={`text-xl font-bold ${RARITY_TEXT[opened.rarity]}`}>{rarityLabel(opened.rarity)}!</p>
            {opened.pity ? <p className="text-xs text-muted">Bad-luck protection guaranteed this one.</p> : null}
            {floorRaised || (floor && !opened.pity) ? <p className="text-xs text-muted">{floor ? `This chest is ${rarityLabel(floor)} or better, whatever the roll.` : ''}</p> : null}
            {item ? <div className="game-rise text-left"><ItemCard item={item} /></div> : null}
            <p className="flex items-center justify-center gap-1 text-sm text-text">
              <Sprite id={CURRENCY_ICON.gp} size={17} />+{opened.gp} GP{opened.rerollTokens ? ' · +1 reroll token' : ''}{opened.enchantScrolls ? ' · +1 enchant scroll' : ''}
            </p>
          </>
        ) : null}
      </div>
      {phase === 'reveal' ? <div ref={collect}><Button fullWidth onClick={onClose}>Collect</Button></div> : null}
    </GameDialog>
  )
}

/** Summary after opening many chests at once (no animation). */
export function ChestSummary({ results, onClose }: { results: { opened: OpenedChest; item: GearItem | undefined }[]; onClose: () => void }) {
  const gp = results.reduce((s, r) => s + r.opened.gp, 0)
  return (
    <GameDialog label="Chests opened" closable onClose={onClose}>
      <h2 className="text-lg font-bold text-text">{results.length} chest{results.length === 1 ? '' : 's'} opened</h2>
      <p className="text-sm text-muted">+{gp} GP</p>
      <ul className="space-y-1 text-left text-sm">
        {results.map(r => (
          <li key={r.opened.itemId} className="flex items-center justify-between gap-2">
            {r.item ? <Sprite id={itemIcon(r.item)} size={34} className="shrink-0" /> : null}
            <span className={`min-w-0 flex-1 truncate text-left ${RARITY_TEXT[r.opened.rarity]}`}>{r.item?.name ?? 'Item'}</span>
            <span className="shrink-0 text-xs text-muted">d20 {r.opened.natural}</span>
          </li>
        ))}
      </ul>
      <Button fullWidth onClick={onClose}>Done</Button>
    </GameDialog>
  )
}
