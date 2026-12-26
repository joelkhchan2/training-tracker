import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '../../components/ui/Button'
import { cn } from '../../lib/cn'
import { itemAffixes, type GearItem, type Rarity } from '../../domain/game'
import { RARITY_BORDER, RARITY_TEXT, SLOT_LABEL, TAP_GUARD_MS, formatAffix, rarityLabel } from './gameUi'
import { itemIcon } from './icons'
import { Sprite } from './Sprite'

export function ProgressBar({ fraction, className, barClassName, label }: { fraction: number; className?: string; barClassName?: string; label?: string }) {
  const pct = Math.max(0, Math.min(100, fraction * 100))
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-border', className)} role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full bg-accent transition-all', barClassName)} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function RarityName({ rarity, children, className }: { rarity: Rarity; children: ReactNode; className?: string }) {
  return <span className={cn('font-semibold', RARITY_TEXT[rarity], className)}>{children}</span>
}

export function ItemCard({ item, footer, compact }: { item: GearItem; footer?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn('rounded-2xl border-2 bg-surface p-3', RARITY_BORDER[item.rarity])}>
      <div className="flex gap-3">
        <ItemIcon item={item} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <RarityName rarity={item.rarity}>{item.name}</RarityName>
            <span className="shrink-0 text-xs text-muted">{SLOT_LABEL[item.slot]} · ilvl {item.ilvl}</span>
          </div>
          <p className={cn('text-xs', RARITY_TEXT[item.rarity])}>{rarityLabel(item.rarity)}</p>
        </div>
      </div>
      {!compact ? (
        <ul className="mt-1 space-y-0.5 text-sm text-text">
          {item.affixes.map((a, i) => <li key={i}>{formatAffix(a)}</li>)}
          {item.enchant ? <li className="text-[var(--game-enchant)]">Enchant: {formatAffix(item.enchant)}</li> : null}
        </ul>
      ) : (
        <p className="text-xs text-muted">{itemAffixes(item).map(formatAffix).join(' · ')}</p>
      )}
      {item.unique && !compact ? <p className="mt-1 text-xs italic text-muted">“{item.unique.flavor}”</p> : null}
      {footer ? <div className="mt-2 flex flex-wrap gap-2">{footer}</div> : null}
    </div>
  )
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-bg p-2 text-center">
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <p className="text-xl font-bold text-text">{value}</p>
      {sub ? <p className="text-xs text-muted">{sub}</p> : null}
    </div>
  )
}

/** A confirm step rendered BELOW the trigger (never in its place), armed only after a short delay,
 *  so a double tap on the first button cannot confirm. */
export function ConfirmRow({ label, onConfirm, onCancel, busy }: { label: string; onConfirm: () => void; onCancel: () => void; busy: boolean }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => { const t = setTimeout(() => setArmed(true), TAP_GUARD_MS); return () => clearTimeout(t) }, [])
  return (
    <div className="flex w-full flex-wrap items-center justify-end gap-2 rounded-xl border border-danger/50 p-2" role="group" aria-label="Confirm">
      <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
      <Button size="sm" variant="danger" disabled={busy || !armed} onClick={onConfirm}>{label}</Button>
    </div>
  )
}

/** An item's icon on a tile that glows in its rarity colour. */
export function ItemIcon({ item, size = 34 }: { item: GearItem; size?: number }) {
  return (
    <div className={cn('flex shrink-0 items-center justify-center rounded-xl border-2 bg-bg', RARITY_BORDER[item.rarity])}
      style={{ width: size + 14, height: size + 14, boxShadow: item.rarity === 'common' ? undefined : `0 0 10px -2px var(--rarity-${item.rarity})` }}>
      <Sprite id={itemIcon(item)} size={size} />
    </div>
  )
}

/** A small icon next to a number or label. */
export function IconStat({ icon, label, value }: { icon: string; label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-border bg-bg p-2 text-center">
      <Sprite id={icon} size={34} />
      <p className="text-lg font-bold text-text">{value}</p>
      <p className="text-[10px] uppercase tracking-wide text-muted">{label}</p>
    </div>
  )
}
