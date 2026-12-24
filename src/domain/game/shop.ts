import { BUY_PRICE, generateItem } from './loot'
import { randInt, seededRng } from './rng'
import type { GearItem, PurchaseKind, Rarity } from './types'

export const SHOP_SLOTS = 4

export interface GearOffer { index: number; item: GearItem; price: number; sold: boolean }
export interface ConsumableOffer { kind: Exclude<PurchaseKind, 'gear' | 'shop_reroll'>; label: string; desc: string; price: number }


const CONSUMABLE_BASE: Record<ConsumableOffer['kind'], { label: string; desc: string; price: number }> = {
  reroll_token: { label: 'Reroll Token', desc: 'Reroll the shop, or reforge an item\'s bonuses.', price: 40 },
  enchant_scroll: { label: 'Enchant Scroll', desc: 'Add or replace an enchantment on an item.', price: 75 },
  streak_freeze: { label: 'Streak Freeze', desc: 'Automatically covers one missed week of your weekly streak.', price: 120 },
  chest: { label: 'Mystery Chest', desc: 'A chest with a normal d20 roll.', price: 150 },
}

export function discounted(price: number, discountPct: number): number {
  return Math.max(1, Math.round(price * (1 - Math.min(30, discountPct) / 100)))
}

/** Supplies. The mystery chest's price grows with level because its item (and sell value) does,
 *  so buy-open-sell can never be a GP pump. */
export function consumableOffers(discountPct: number, level = 1): ConsumableOffer[] {
  return (Object.keys(CONSUMABLE_BASE) as ConsumableOffer['kind'][]).map(kind => {
    const base = CONSUMABLE_BASE[kind].price + (kind === 'chest' ? 2 * level : 0)
    return { kind, ...CONSUMABLE_BASE[kind], price: discounted(base, discountPct) }
  })
}

function shopRarity(roll: number): Rarity {
  if (roll <= 50) return 'common'
  if (roll <= 80) return 'uncommon'
  if (roll <= 94) return 'rare'
  if (roll <= 99) return 'epic'
  return 'legendary'
}

/** Today's gear stock. Deterministic per (user, date, reroll count). */
export function gearStock(opts: { userId: string; date: string; rerolls: number; ilvl: number; discountPct: number; bought: number[]; now: string }): GearOffer[] {
  const { userId, date, rerolls, ilvl, discountPct, bought, now } = opts
  const offers: GearOffer[] = []
  for (let i = 0; i < SHOP_SLOTS; i++) {
    const rng = seededRng(`${userId}:shop:${date}:${rerolls}:${i}`)
    const rarity = shopRarity(randInt(rng, 1, 100))
    const item = generateItem({ id: `shop:${date}:${rerolls}:${i}`, rng, rarity, ilvl, source: `shop:${date}`, at: now })
    offers.push({ index: i, item, price: discounted(BUY_PRICE[rarity] + 2 * ilvl, discountPct), sold: bought.includes(i) })
  }
  return offers
}

/** GP cost of the n-th shop reroll today (doubling, capped). */
export function shopRerollGpCost(rerollsToday: number): number {
  return Math.min(320, 20 * Math.pow(2, rerollsToday))
}
