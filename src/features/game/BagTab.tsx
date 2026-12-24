import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { RARITIES, rarityRank, sellValue, slotsForItem, type ChestGrant, type EquipSlot, type GameAction, type GameSnapshot, type GearItem, type GearSlot, type Rarity } from '../../domain/game'
import { ItemCard } from './GameBits'
import { SLOT_LABEL, TAP_GUARD_MS, rarityLabel, RARITY_TEXT, formatDate } from './gameUi'

const PAGE = 20
const CHEST_PAGE = 10

export interface BagTabProps {
  snapshot: GameSnapshot
  busy: boolean
  run: (action: GameAction) => void
  onOpenChest: (chest: ChestGrant) => void
  onOpenMany: (max: number) => void
}

type SlotFilter = 'all' | GearSlot

/** A confirm step rendered BELOW the trigger (never in its place), armed only after a short delay,
 *  so a double tap on the first button cannot confirm. */
function ConfirmRow({ label, onConfirm, onCancel, busy }: { label: string; onConfirm: () => void; onCancel: () => void; busy: boolean }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => { const t = setTimeout(() => setArmed(true), TAP_GUARD_MS); return () => clearTimeout(t) }, [])
  return (
    <div className="flex w-full flex-wrap items-center justify-end gap-2 rounded-xl border border-danger/50 p-2" role="group" aria-label="Confirm">
      <Button size="sm" variant="secondary" onClick={onCancel}>Cancel</Button>
      <Button size="sm" variant="danger" disabled={busy || !armed} onClick={onConfirm}>{label}</Button>
    </div>
  )
}

export function BagTab({ snapshot, busy, run, onOpenChest, onOpenMany }: BagTabProps) {
  const [slot, setSlot] = useState<SlotFilter>('all')
  const [confirmSell, setConfirmSell] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [chestsShown, setChestsShown] = useState(CHEST_PAGE)
  const [confirmBulk, setConfirmBulk] = useState<Rarity | null>(null)
  const equippedIds = new Map<string, EquipSlot>(Object.entries(snapshot.equipped).map(([s, it]) => [it!.id, s as EquipSlot]))
  const items = snapshot.inventory
    .filter(i => slot === 'all' || i.slot === slot)
    .sort((a, b) => Number(equippedIds.has(b.id)) - Number(equippedIds.has(a.id)) || rarityRank(b.rarity) - rarityRank(a.rarity) || b.ilvl - a.ilvl)
  const chests = [...snapshot.unopenedChests].reverse()
  const bulkCount = (r: Rarity) => snapshot.inventory.filter(i => !equippedIds.has(i.id) && rarityRank(i.rarity) <= rarityRank(r)).length

  const equipButtons = (it: GearItem) => {
    const eqSlot = equippedIds.get(it.id)
    if (eqSlot) return <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: 'unequip', slot: eqSlot })}>Unequip</Button>
    const slots = slotsForItem(it)
    if (slots.length === 1) return <Button size="sm" disabled={busy} onClick={() => run({ type: 'equip', itemId: it.id })}>Equip</Button>
    return slots.map(s => (
      <Button key={s} size="sm" disabled={busy} onClick={() => run({ type: 'equip', itemId: it.id, slot: s })}>
        Equip {s === 'trinket1' ? 'left' : 'right'}{snapshot.equipped[s] ? ' (swap)' : ''}
      </Button>
    ))
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold text-text">Chests</h3>
          {chests.length > 1 ? (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onOpenMany(Math.min(chests.length, 50))}>
              Open {Math.min(chests.length, 50)} at once
            </Button>
          ) : <span className="text-sm text-muted">{chests.length} waiting</span>}
        </div>
        {chests.length === 0 ? <p className="text-sm text-muted">No chests. Earn them by levelling up, clearing weekly quests and unlocking rare achievements.</p> : (
          <ul className="space-y-2">
            {chests.slice(0, chestsShown).map(c => (
              <li key={c.key} className="flex items-center justify-between gap-2 rounded-xl border border-border p-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-text">{c.label}</p>
                  <p className="text-xs text-muted">
                    {formatDate(c.earnedAt)} · item level {c.ilvl}{c.floor ? <> · <span className={RARITY_TEXT[c.floor]}>{rarityLabel(c.floor)} or better</span></> : null}
                  </p>
                </div>
                <Button size="sm" className="shrink-0 whitespace-nowrap" disabled={busy} onClick={() => onOpenChest(c)}>Roll d20</Button>
              </li>
            ))}
          </ul>
        )}
        {chests.length > chestsShown ? (
          <Button size="sm" variant="ghost" fullWidth onClick={() => setChestsShown(chestsShown + CHEST_PAGE * 3)}>Show more chests ({chests.length - chestsShown} more)</Button>
        ) : null}
        <p className="text-xs text-muted">
          Odds: roll a d20 and add your luck. 1-10 common, 11-15 uncommon, 16-18 rare, 19 epic; a natural 20 confirmed by a second roll of 15+ is legendary.
          Bad-luck protection: an epic is guaranteed within {snapshot.pity.epicGuaranteedIn} chest{snapshot.pity.epicGuaranteedIn === 1 ? '' : 's'} and a legendary within {snapshot.pity.legendaryGuaranteedIn}
          {snapshot.pity.softBonus > 0 ? `; after a dry spell your next roll gets +${snapshot.pity.softBonus}` : ''}.
          Every 6 chests cover all 6 gear slots, and you will not get a duplicate legendary until you have found them all.
        </p>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold text-text">Inventory</h3>
          <span className="text-sm text-muted">{Math.max(0, snapshot.enchantScrolls)} scroll{snapshot.enchantScrolls === 1 ? '' : 's'} · {Math.max(0, snapshot.rerollTokens)} reroll token{snapshot.rerollTokens === 1 ? '' : 's'}</span>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by slot">
          {(['all', 'head', 'chest', 'hands', 'legs', 'feet', 'trinket'] as SlotFilter[]).map(s => (
            <button key={s} type="button" aria-pressed={slot === s} onClick={() => { setSlot(s); setShown(PAGE) }}
              className={cn('min-h-11 rounded-full border px-3 text-xs', slot === s ? 'border-accent font-semibold text-accent' : 'border-border text-muted')}>
              {s === 'all' ? 'All' : SLOT_LABEL[s]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {(['common', 'uncommon', 'rare'] as Rarity[]).map(r => {
            const n = bulkCount(r)
            if (n === 0 || (r !== 'common' && n === bulkCount(RARITIES[rarityRank(r) - 1]))) return null
            return <Button key={r} size="sm" variant="secondary" disabled={busy || confirmBulk != null} onClick={() => setConfirmBulk(r)}>
              Sell unequipped {r === 'common' ? 'commons' : `${r}s and below`} ({n})
            </Button>
          })}
          {confirmBulk ? (
            <ConfirmRow busy={busy} label={`Sell ${bulkCount(confirmBulk)} item${bulkCount(confirmBulk) === 1 ? '' : 's'}`}
              onCancel={() => setConfirmBulk(null)} onConfirm={() => { const r = confirmBulk; setConfirmBulk(null); run({ type: 'sellMany', maxRarity: r }) }} />
          ) : null}
        </div>
        {items.length === 0 ? <p className="text-sm text-muted">Nothing here yet.</p> : (
          <ul className="space-y-2">
            {items.slice(0, shown).map(it => {
              const equipped = equippedIds.has(it.id)
              return (
                <li key={it.id}>
                  <ItemCard item={it} footer={
                    <>
                      {equipped ? <span className="self-center text-xs font-semibold text-accent">Equipped</span> : null}
                      {equipButtons(it)}
                      <Button size="sm" variant="secondary" disabled={busy || snapshot.enchantScrolls < 1} onClick={() => run({ type: 'enchant', itemId: it.id })}>
                        {it.enchant ? 'Re-enchant' : 'Enchant'}
                      </Button>
                      <Button size="sm" variant="secondary" disabled={busy || snapshot.rerollTokens < 1} onClick={() => run({ type: 'reforge', itemId: it.id })}>Reforge</Button>
                      {equipped ? null : <Button size="sm" variant="ghost" disabled={busy || confirmSell === it.id} onClick={() => setConfirmSell(it.id)}>Sell</Button>}
                      {confirmSell === it.id ? (
                        <ConfirmRow busy={busy} label={`Sell for ${sellValue(it)} GP`}
                          onCancel={() => setConfirmSell(null)} onConfirm={() => { setConfirmSell(null); run({ type: 'sell', itemId: it.id }) }} />
                      ) : null}
                    </>
                  } />
                </li>
              )
            })}
          </ul>
        )}
        {items.length > shown ? <Button size="sm" variant="ghost" fullWidth onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, items.length - shown)} more of {items.length - shown}</Button> : null}
        <p className="text-xs text-muted">
          Item level grows with your hero level. Enchant adds (or replaces) one bonus using a scroll; Reforge rerolls an item's bonuses using a reroll token.
          Bonus caps: +25% XP per type, +50% GP, +3 luck, -30% shop prices. Unequip an item to sell it.
        </p>
        <p className="text-xs text-muted">Rarities: {RARITIES.map(r => rarityLabel(r)).join(' < ')}</p>
      </Card>
    </div>
  )
}
