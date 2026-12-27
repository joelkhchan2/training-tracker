import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { consumableOffers, gearStock, shopForToday, shopRerollGpCost, type GameAction, type GameSnapshot, type GameState } from '../../domain/game'
import { ItemCard } from './GameBits'
import { PURCHASE_ICON } from './icons'
import { Sprite } from './Sprite'

export interface ShopTabProps {
  snapshot: GameSnapshot
  state: GameState
  userId: string
  today: string
  now: string
  busy: boolean
  run: (action: GameAction) => void
}

export function ShopTab({ snapshot, state, userId, today, now, busy, run }: ShopTabProps) {
  const shop = shopForToday(state, today)
  const discount = snapshot.bonuses.shop_discount
  const offers = gearStock({ userId, date: shop.date, rerolls: shop.rerolls, ilvl: snapshot.level.level, discountPct: discount, bought: shop.bought, now })
  const consumables = consumableOffers(discount, snapshot.level.level)
  const rerollCost = shopRerollGpCost(shop.rerolls)

  return (
    <div className="space-y-4">
      <Card className="flex items-baseline justify-between">
        <span className="text-sm text-muted">Your purse (GP = gold pieces)</span>
        <span className="text-xl font-bold text-text">{snapshot.gp.toLocaleString()} GP</span>
      </Card>

      <Card className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold text-text">Today's gear</h3>
          {discount > 0 ? <span className="text-xs text-[var(--rarity-uncommon)]">-{discount}% from gear</span> : null}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" variant="secondary" disabled={busy || snapshot.rerollTokens < 1} onClick={() => run({ type: 'rerollShop', payWith: 'token' })}>
            Reroll: 1 token ({Math.max(0, snapshot.rerollTokens)})
          </Button>
          <Button size="sm" variant="secondary" disabled={busy || snapshot.gp < rerollCost} onClick={() => run({ type: 'rerollShop', payWith: 'gp' })}>
            Reroll: {rerollCost} GP
          </Button>
        </div>
        <p className="text-xs text-muted">New stock every day. Each GP reroll today costs double the last (max 320). Item level grows with your hero level.</p>
        <ul className="space-y-2">
          {offers.map(o => (
            <li key={o.item.id} className={o.sold ? 'opacity-50' : ''}>
              <ItemCard item={o.item} footer={
                o.sold ? <span className="text-sm text-muted">Sold out</span> : (
                  <Button size="sm" disabled={busy || snapshot.gp < o.price} onClick={() => run({ type: 'buyGear', index: o.index, itemId: o.item.id, price: o.price })}>Buy for {o.price} GP</Button>
                )
              } />
            </li>
          ))}
        </ul>
      </Card>

      <Card className="space-y-2">
        <h3 className="font-semibold text-text">Supplies</h3>
        <ul className="space-y-2">
          {consumables.map(c => (
            <li key={c.kind} className="flex items-center gap-3 rounded-xl border border-border p-2">
              <Sprite id={PURCHASE_ICON[c.kind]} size={34} className="shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-text">{c.label}</p>
                <p className="text-xs text-muted">{c.desc}</p>
                {c.kind === 'streak_freeze' && snapshot.streakFreezes >= snapshot.rules.freezeCap ? <p className="text-xs text-muted">You hold the maximum of {snapshot.rules.freezeCap}.</p> : null}
              </div>
              <Button size="sm" className="shrink-0 whitespace-nowrap" aria-label={`Buy ${c.label} for ${c.price} GP`}
                disabled={busy || snapshot.gp < c.price || (c.kind === 'streak_freeze' && snapshot.streakFreezes >= snapshot.rules.freezeCap)}
                onClick={() => run({ type: 'buyConsumable', kind: c.kind })}>{c.price} GP</Button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
