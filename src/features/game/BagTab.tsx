import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { RARITIES, rarityRank, sellValue, slotsForItem, type ChestGrant, type EquipSlot, type GameAction, type GameSnapshot, type GearItem, type GearSlot, type Rarity } from '../../domain/game'

const PAGE = 20
import { ItemCard } from './GameBits'
import { SLOT_LABEL, rarityLabel, RARITY_TEXT, formatDate } from './gameUi'

export interface BagTabProps {
  snapshot: GameSnapshot
  busy: boolean
  run: (action: GameAction) => void
  onOpenChest: (chest: ChestGrant) => void
}

type SlotFilter = 'all' | GearSlot

export function BagTab({ snapshot, busy, run, onOpenChest }: BagTabProps) {
  const [slot, setSlot] = useState<SlotFilter>('all')
  const [confirmSell, setConfirmSell] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [confirmBulk, setConfirmBulk] = useState<Rarity | null>(null)
  const equippedIds = new Map<string, EquipSlot>(Object.entries(snapshot.equipped).map(([s, it]) => [it!.id, s as EquipSlot]))
  const items = snapshot.inventory
    .filter(i => slot === 'all' || i.slot === slot)
    .sort((a, b) => Number(equippedIds.has(b.id)) - Number(equippedIds.has(a.id)) || rarityRank(b.rarity) - rarityRank(a.rarity) || b.ilvl - a.ilvl)
  const chests = [...snapshot.unopenedChests].reverse()

  const equipButtons = (it: GearItem) => {
    const eqSlot = equippedIds.get(it.id)
    if (eqSlot) return <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: 'unequip', slot: eqSlot })}>Unequip</Button>
    const slots = slotsForItem(it)
    if (slots.length === 1) return <Button size="sm" disabled={busy} onClick={() => run({ type: 'equip', itemId: it.id })}>Equip</Button>
    return slots.map(s => (
      <Button key={s} size="sm" disabled={busy} onClick={() => run({ type: 'equip', itemId: it.id, slot: s })}>
        Equip {s === 'trinket1' ? 'L' : 'R'}{snapshot.equipped[s] ? ' (swap)' : ''}
      </Button>
    ))
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold text-text">Chests</h3>
          <span className="text-sm text-muted">{chests.length} waiting</span>
        </div>
        {chests.length === 0 ? <p className="text-sm text-muted">No chests. Earn them by levelling up, clearing weekly quests and unlocking rare achievements.</p> : (
          <ul className="space-y-2">
            {chests.slice(0, 15).map(c => (
              <li key={c.key} className="flex items-center justify-between gap-2 rounded-xl border border-border p-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-text">{c.label}</p>
                  <p className="text-xs text-muted">
                    {formatDate(c.earnedAt)} · ilvl {c.ilvl}{c.floor ? <> · <span className={RARITY_TEXT[c.floor]}>{rarityLabel(c.floor)}+</span></> : null}
                  </p>
                </div>
                <Button size="sm" disabled={busy} onClick={() => onOpenChest(c)}>Roll d20</Button>
              </li>
            ))}
          </ul>
        )}
        {chests.length > 15 ? <p className="text-xs text-muted">+{chests.length - 15} more</p> : null}
        <p className="text-xs text-muted">
          Odds: d20 + luck. 1-10 common, 11-15 uncommon, 16-18 rare, 19 epic; a natural 20 confirmed with 15+ is legendary.
          Pity now: epic guaranteed within {snapshot.pity.epicGuaranteedIn} chest{snapshot.pity.epicGuaranteedIn === 1 ? '' : 's'}, legendary within {snapshot.pity.legendaryGuaranteedIn}
          {snapshot.pity.softBonus > 0 ? `; soft pity is adding +${snapshot.pity.softBonus} to your next roll` : ''}.
          Every 6 chests cover all 6 slots, and you will not get a duplicate legendary until you have found them all.
        </p>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold text-text">Inventory</h3>
          <span className="text-sm text-muted">{snapshot.enchantScrolls} scroll{snapshot.enchantScrolls === 1 ? '' : 's'} · {snapshot.rerollTokens} reroll{snapshot.rerollTokens === 1 ? '' : 's'}</span>
        </div>
        <div className="flex flex-wrap gap-1">
          {(['all', 'head', 'chest', 'hands', 'legs', 'feet', 'trinket'] as SlotFilter[]).map(s => (
            <button key={s} type="button" onClick={() => setSlot(s)} className={cn('rounded-full border px-2.5 py-0.5 text-xs', slot === s ? 'border-accent text-accent' : 'border-border text-muted')}>
              {s === 'all' ? 'All' : SLOT_LABEL[s]}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {(['common', 'uncommon'] as Rarity[]).map(r => {
            const n = snapshot.inventory.filter(i => !equippedIds.has(i.id) && rarityRank(i.rarity) <= rarityRank(r)).length
            if (n === 0) return null
            return confirmBulk === r ? (
              <Button key={r} size="sm" variant="danger" disabled={busy} onClick={() => { setConfirmBulk(null); run({ type: 'sellMany', maxRarity: r }) }}>Confirm: sell {n}</Button>
            ) : (
              <Button key={r} size="sm" variant="secondary" disabled={busy} onClick={() => setConfirmBulk(r)}>Sell unequipped {r === 'common' ? 'commons' : 'uncommons and below'} ({n})</Button>
            )
          })}
        </div>
        {items.length === 0 ? <p className="text-sm text-muted">Nothing here yet.</p> : (
          <ul className="space-y-2">
            {items.slice(0, shown).map(it => (
              <li key={it.id}>
                <ItemCard item={it} footer={
                  <>
                    {equippedIds.has(it.id) ? <span className="self-center text-xs font-semibold text-accent">Equipped</span> : null}
                    {equipButtons(it)}
                    <Button size="sm" variant="secondary" disabled={busy || snapshot.enchantScrolls < 1} onClick={() => run({ type: 'enchant', itemId: it.id })}>
                      {it.enchant ? 'Re-enchant' : 'Enchant'}
                    </Button>
                    <Button size="sm" variant="secondary" disabled={busy || snapshot.rerollTokens < 1} onClick={() => run({ type: 'reforge', itemId: it.id })}>Reforge</Button>
                    {confirmSell === it.id ? (
                      <Button size="sm" variant="danger" disabled={busy} onClick={() => { setConfirmSell(null); run({ type: 'sell', itemId: it.id }) }}>Confirm sell +{sellValue(it)} GP</Button>
                    ) : (
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmSell(it.id)}>Sell</Button>
                    )}
                  </>
                } />
              </li>
            ))}
          </ul>
        )}
        {items.length > shown ? <Button size="sm" variant="ghost" fullWidth onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, items.length - shown)} more of {items.length - shown}</Button> : null}
        <p className="text-xs text-muted">Enchant adds (or replaces) one bonus using a scroll. Reforge rerolls an item's bonuses using a reroll token. Bonus caps: +25% XP per type, +50% GP, +3 luck, -30% shop prices.</p>
        <p className="text-xs text-muted">Rarities: {RARITIES.map(r => rarityLabel(r)).join(' < ')}</p>
      </Card>
    </div>
  )
}
