import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '../../components/ui/Button'
import type { GearItem, HeroCombat, OpenedChest, Rarity } from '../../domain/game'
import { cn } from '../../lib/cn'
import { rarityRank } from '../../domain/game'
import { Burst, Rays } from './Effects'
import { ItemCard } from './GameBits'
import { CURRENCY_ICON, itemIcon } from './icons'
import { Sprite } from './Sprite'
import { chestSprite } from './sprites'
import { RARITY_TEXT, rarityLabel, reducedMotion } from './gameUi'
import { playSfx } from './sfx'

/** Accessible modal shell: focus moves in, Escape / backdrop close only when `closable`, the panel
 *  scrolls instead of clipping on small screens or large text. */
export function GameDialog({ label, closable, backdropCloses = true, onClose, children }: { label: string; closable: boolean; backdropCloses?: boolean; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  // Kept in a ref: callers pass a new function on every render, and re-running the effect would
  // steal the focus each time (every blow of a battle).
  const close = useRef({ closable, onClose })
  useEffect(() => { close.current = { closable, onClose } })
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && close.current.closable) close.current.onClose()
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
  }, [])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => { if (closable && backdropCloses) onClose() }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} onClick={e => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-sm space-y-4 overflow-y-auto rounded-2xl bg-surface p-5 text-center outline-none">
        {children}
      </div>
    </div>
  )
}

/** d20 roll animation, then the loot reveal. The outcome is already decided (seeded); the
 *  animation is only presentation, and it is skipped for prefers-reduced-motion. */
export function ChestRoll({ opened, item, floor, preview, onEquip, onClose }: {
  opened: OpenedChest; item: GearItem | undefined; floor?: Rarity | null
  /** What wearing the item would change, or null when it is not an upgrade. */
  preview?: { atk: number; hp: number; from: HeroCombat; to: HeroCombat } | null
  onEquip?: () => void; onClose: () => void
}) {
  const instant = reducedMotion()
  const [face, setFace] = useState(instant ? opened.natural : 1)
  const [phase, setPhase] = useState<'rolling' | 'landed' | 'confirm' | 'reveal'>(instant ? 'reveal' : 'rolling')
  const actions = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (instant) return
    const spin = setInterval(() => { setFace(1 + Math.floor(Math.random() * 20)); playSfx('roll') }, 80)
    const stop = setTimeout(() => {
      clearInterval(spin)
      setFace(opened.natural)
      setPhase('landed')
    }, 1200)
    return () => { clearInterval(spin); clearTimeout(stop) }
  }, [instant, opened.natural])

  useEffect(() => {
    if (phase !== 'landed' && phase !== 'confirm') return
    const next = phase === 'landed' && opened.confirm != null ? 'confirm' : 'reveal'
    const t = setTimeout(() => setPhase(next), phase === 'landed' ? 700 : 1200)
    return () => clearTimeout(t)
  }, [phase, opened.confirm])

  useEffect(() => {
    if (phase !== 'reveal') return
    playSfx(rarityRank(opened.rarity) >= 3 ? 'levelup' : 'reveal')
    actions.current?.querySelector('button')?.focus()
  }, [phase, opened.rarity])

  const open = phase === 'reveal'
  const colour = `var(--rarity-${opened.rarity})`
  const floorRaised = opened.natural === 1 && opened.rarity !== 'common'
  return (
    <GameDialog label="Chest roll" closable={open} backdropCloses={false} onClose={onClose}>
      {/* Fixed height, so nothing jumps between the roll and the reveal. */}
      <div className="relative flex h-32 items-center justify-center">
        {open ? <Rays color={colour} size={opened.rarity === 'legendary' ? 280 : 200} /> : null}
        {open && item ? (
          <div className="game-pop relative rounded-2xl border-4 bg-bg p-2" style={{ borderColor: colour, boxShadow: `0 0 24px -4px ${colour}` }}>
            <Sprite id={itemIcon(item)} size={85} />
          </div>
        ) : (
          <Sprite id={open ? 'icons/c-chest-open' : chestSprite(floor ?? null)} size={96}
            className={cn('relative', phase === 'rolling' ? 'game-wobble' : phase === 'reveal' ? 'game-pop' : 'game-shake')} />
        )}
        {open && rarityRank(opened.rarity) >= 1 ? <Burst count={rarityRank(opened.rarity) >= 4 ? 18 : 10} distance={rarityRank(opened.rarity) >= 3 ? 95 : 70} /> : null}
      </div>
      <div className="flex items-center justify-center gap-3">
        <div aria-hidden="true" className={cn('flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border-4 border-accent text-2xl font-black', phase === 'landed' && 'game-pop',
          phase !== 'rolling' && opened.natural === 20 ? 'text-[var(--rarity-legendary)]' : phase !== 'rolling' && opened.natural === 1 ? 'text-danger' : 'text-text')}>
          {face}
        </div>
        <p aria-live="polite" className="min-h-10 min-w-0 text-left text-sm text-muted">
          {phase === 'rolling' ? 'Rolling the d20…' : `You rolled ${opened.natural === 20 ? 'a natural 20!' : opened.natural}${opened.modified !== opened.natural ? ` (${opened.modified} with luck)` : ''}`}
          {phase === 'confirm' ? ' Rolling again: 15 or more makes it legendary…' : ''}
          {open && opened.confirm != null ? ` Second roll ${opened.confirm}: ${opened.rarity === 'legendary' ? 'legendary!' : 'epic.'}` : ''}
          {open && opened.pity ? ' Bad-luck protection guaranteed this one.' : ''}
          {open && floor && !opened.pity && (floorRaised || opened.rarity === floor) ? ` This chest is always ${rarityLabel(floor)} or better.` : ''}
        </p>
      </div>
      {open ? (
        <div className="space-y-3">
          <p className={`text-xl font-black ${RARITY_TEXT[opened.rarity]}`}>{rarityLabel(opened.rarity)}!</p>
          {item ? <div className="game-rise text-left"><ItemCard item={item} /></div> : null}
          {preview ? (
            <p className="text-sm font-semibold text-text">
              ATK {preview.from.atk} → {preview.to.atk} · HP {preview.from.hp} → {preview.to.hp}
            </p>
          ) : null}
          <p className="flex items-center justify-center gap-1 text-sm text-text">
            <Sprite id={CURRENCY_ICON.gp} size={17} />+{opened.gp} GP{opened.rerollTokens ? ' · +1 reroll token' : ''}{opened.enchantScrolls ? ' · +1 enchant scroll' : ''}
          </p>
          <div ref={actions} className="space-y-2">
            {preview && onEquip ? <Button fullWidth onClick={onEquip}>Equip now</Button> : null}
            <Button fullWidth variant={preview && onEquip ? 'secondary' : 'primary'} onClick={onClose}>{preview && onEquip ? 'Keep in bag' : 'Collect'}</Button>
          </div>
        </div>
      ) : null}
    </GameDialog>
  )
}

/** Summary after opening many chests at once (no animation). */
export function ChestSummary({ results, upgrades, onEquipBest, onClose }: { results: { opened: OpenedChest; item: GearItem | undefined }[]; upgrades: number; onEquipBest: () => void; onClose: () => void }) {
  const gp = results.reduce((s, r) => s + r.opened.gp, 0)
  const best = [...results].sort((a, b) => rarityRank(b.opened.rarity) - rarityRank(a.opened.rarity))
  return (
    <GameDialog label="Chests opened" closable onClose={onClose}>
      <h2 className="text-lg font-bold text-text">{results.length} chest{results.length === 1 ? '' : 's'} opened</h2>
      <p className="text-sm text-muted">+{gp} GP</p>
      <ul className="max-h-[45dvh] space-y-1 overflow-y-auto text-left text-sm">
        {best.map(r => (
          <li key={r.opened.itemId} className="flex items-center justify-between gap-2">
            {r.item ? <Sprite id={itemIcon(r.item)} size={34} className="shrink-0" /> : null}
            <span className={`min-w-0 flex-1 truncate text-left ${RARITY_TEXT[r.opened.rarity]}`}>{r.item?.name ?? 'Item'}</span>
            <span className="shrink-0 text-xs text-muted">d20 {r.opened.natural}</span>
          </li>
        ))}
      </ul>
      {upgrades > 0 ? <Button fullWidth onClick={onEquipBest}>Equip best ({upgrades} upgrade{upgrades === 1 ? '' : 's'})</Button> : null}
      <Button fullWidth variant={upgrades > 0 ? 'secondary' : 'primary'} onClick={onClose}>Done</Button>
    </GameDialog>
  )
}
