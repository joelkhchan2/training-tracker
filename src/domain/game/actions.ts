import { applyArenaRun, runArena } from './arena'
import { weekStart } from './dates'
import { rulesFor } from './rules'
import { enchantItem, openChest, rollAffix, sellValue, slotsForItem } from './loot'
import { seededRng } from './rng'
import { consumableOffers, gearStock, shopRerollGpCost } from './shop'
import type { GameSnapshot } from './engine'
import { UNIQUES } from './loot'
import { rarityRank, type EquipSlot, type GameState, type GearItem, type QuestTarget, type Rarity } from './types'

export class GameActionError extends Error {}

export type GameAction =
  | { type: 'openChest'; chestKey: string }
  | { type: 'equip'; itemId: string; slot?: EquipSlot }
  | { type: 'unequip'; slot: EquipSlot }
  | { type: 'sell'; itemId: string }
  /** Sell every unequipped item at or below a rarity (inventory upkeep). */
  | { type: 'sellMany'; maxRarity: Rarity }
  | { type: 'buyGear'; index: number }
  | { type: 'buyConsumable'; kind: 'reroll_token' | 'enchant_scroll' | 'streak_freeze' | 'chest' }
  | { type: 'rerollShop'; payWith: 'token' | 'gp' }
  | { type: 'enchant'; itemId: string }
  | { type: 'reforge'; itemId: string }
  | { type: 'setQuestTargets'; pushups: QuestTarget; pullups: QuestTarget; weeklySessions?: number; steps?: number }
  /** Stake GP on hitting this week's session goal (before it is hit). */
  | { type: 'placeWager'; stake: number }
  | { type: 'arenaFight' }

export interface ActionContext { userId: string; now: string; today: string; snapshot: GameSnapshot }

/** Shop state for today (a new day resets rerolls and purchases). */
export function shopForToday(state: GameState, today: string): NonNullable<GameState['shop']> {
  return state.shop && state.shop.date === today ? state.shop : { date: today, rerolls: 0, bought: [] }
}

/** Pure reducer: returns the next persisted state, or throws GameActionError. */
export function applyGameAction(state: GameState, action: GameAction, ctx: ActionContext): GameState {
  const { userId, now, today, snapshot } = ctx
  const findItem = (id: string): GearItem => {
    const it = state.items.find(i => i.id === id && !i.soldAt)
    if (!it) throw new GameActionError('Item not found.')
    return it
  }
  const equippedSlotOf = (id: string): EquipSlot | null =>
    (Object.entries(snapshot.equipped).find(([, it]) => it?.id === id)?.[0] as EquipSlot | undefined) ?? null

  switch (action.type) {
    case 'openChest': {
      const chest = snapshot.unopenedChests.find(c => c.key === action.chestKey)
      if (!chest) throw new GameActionError('That chest is not available.')
      const prior = Object.values(state.opened).sort((a, b) => (a.openedAt < b.openedAt ? -1 : 1)).map(o => o.rarity as Rarity)
      const ownedUniques = new Set(state.items.flatMap(i => (i.unique ? [i.unique.key] : [])))
      const { opened, item } = openChest({ userId, chestKey: chest.key, floor: chest.floor, luck: snapshot.bonuses.luck, ilvl: chest.ilvl, now, priorRarities: prior, ownedUniques })
      return { ...state, opened: { ...state.opened, [chest.key]: opened }, items: [...state.items, item] }
    }
    case 'equip': {
      const item = findItem(action.itemId)
      const valid = slotsForItem(item)
      let slot = action.slot
      if (slot && !valid.includes(slot)) throw new GameActionError('That item does not fit that slot.')
      if (!slot) slot = valid.find(s => !snapshot.equipped[s]) ?? valid[0]
      const log = [...state.equipLog]
      const already = equippedSlotOf(item.id)
      if (already === slot) return state
      if (already) log.push({ slot: already, itemId: null, at: now })
      log.push({ slot, itemId: item.id, at: now })
      return { ...state, equipLog: log }
    }
    case 'unequip': {
      if (!snapshot.equipped[action.slot]) return state
      return { ...state, equipLog: [...state.equipLog, { slot: action.slot, itemId: null, at: now }] }
    }
    case 'sell': {
      const item = findItem(action.itemId)
      const slot = equippedSlotOf(item.id)
      const log = slot ? [...state.equipLog, { slot, itemId: null, at: now }] : state.equipLog
      return {
        ...state,
        equipLog: log,
        items: state.items.map(i => (i.id === item.id ? { ...i, soldAt: now } : i)),
        sales: [...state.sales, { at: now, itemId: item.id, gp: sellValue(item) }],
      }
    }
    case 'sellMany': {
      const equippedIds = new Set(Object.values(snapshot.equipped).map(i => i?.id))
      const targets = state.items.filter(i => !i.soldAt && !equippedIds.has(i.id) && rarityRank(i.rarity) <= rarityRank(action.maxRarity))
      if (targets.length === 0) throw new GameActionError('Nothing to sell.')
      const ids = new Set(targets.map(t => t.id))
      return {
        ...state,
        items: state.items.map(i => (ids.has(i.id) ? { ...i, soldAt: now } : i)),
        sales: [...state.sales, ...targets.map(t => ({ at: now, itemId: t.id, gp: sellValue(t) }))],
      }
    }
    case 'buyGear': {
      const shop = shopForToday(state, today)
      const offers = gearStock({ userId, date: today, rerolls: shop.rerolls, ilvl: snapshot.level.level, discountPct: snapshot.bonuses.shop_discount, bought: shop.bought, now })
      const offer = offers.find(o => o.index === action.index)
      if (!offer || offer.sold) throw new GameActionError('That item is no longer for sale.')
      if (snapshot.gp < offer.price) throw new GameActionError('Not enough GP.')
      return {
        ...state,
        items: [...state.items, offer.item],
        purchases: [...state.purchases, { at: now, kind: 'gear', cost: offer.price, ref: offer.item.id }],
        shop: { ...shop, bought: [...shop.bought, offer.index] },
      }
    }
    case 'buyConsumable': {
      const offer = consumableOffers(snapshot.bonuses.shop_discount).find(o => o.kind === action.kind)
      if (!offer) throw new GameActionError('Unknown item.')
      if (snapshot.gp < offer.price) throw new GameActionError('Not enough GP.')
      // Count-based key: unique even for two purchases in the same millisecond.
      const ref = action.kind === 'chest' ? `shop:chest:${state.purchases.filter(p => p.kind === 'chest').length}` : undefined
      return { ...state, purchases: [...state.purchases, { at: now, kind: action.kind, cost: offer.price, ref }] }
    }
    case 'rerollShop': {
      const shop = shopForToday(state, today)
      const next = { ...state, shop: { date: today, rerolls: shop.rerolls + 1, bought: [] } }
      if (action.payWith === 'token') {
        if (snapshot.rerollTokens < 1) throw new GameActionError('No reroll tokens.')
        return { ...next, tokenUses: [...state.tokenUses, { at: now, kind: 'reroll', ref: `shop:${today}:${shop.rerolls}` }] }
      }
      const cost = shopRerollGpCost(shop.rerolls)
      if (snapshot.gp < cost) throw new GameActionError('Not enough GP.')
      return { ...next, purchases: [...state.purchases, { at: now, kind: 'shop_reroll', cost }] }
    }
    case 'enchant': {
      const item = findItem(action.itemId)
      if (snapshot.enchantScrolls < 1) throw new GameActionError('No enchant scrolls.')
      const enchanted = enchantItem(userId, item)
      return {
        ...state,
        items: state.items.map(i => (i.id === item.id ? enchanted : i)),
        tokenUses: [...state.tokenUses, { at: now, kind: 'enchant', ref: item.id }],
      }
    }
    case 'reforge': {
      const item = findItem(action.itemId)
      if (snapshot.rerollTokens < 1) throw new GameActionError('No reroll tokens.')
      const reforged = reforgeItem(userId, item)
      return {
        ...state,
        items: state.items.map(i => (i.id === item.id ? reforged : i)),
        tokenUses: [...state.tokenUses, { at: now, kind: 'reroll', ref: `reforge:${item.id}` }],
      }
    }
    case 'setQuestTargets': {
      const clean = (t: QuestTarget): QuestTarget => ({ sets: clamp(Math.round(t.sets), 1, 20), reps: clamp(Math.round(t.reps), 1, 500) })
      // Targets apply from today onward; earlier days keep the targets they were judged by.
      const entry = {
        from: today, pushups: clean(action.pushups), pullups: clean(action.pullups),
        ...(action.weeklySessions != null ? { weeklySessions: clamp(Math.round(action.weeklySessions), 1, 7) } : {}),
        ...(action.steps != null ? { steps: clamp(Math.round(action.steps / 500) * 500, 1000, 50_000) } : {}),
      }
      return { ...state, questTargetLog: [...state.questTargetLog.filter(e => e.from !== today), entry] }
    }
    case 'placeWager': {
      const week = weekStart(today)
      const max = rulesFor(today).wager.maxStake
      const stake = Math.round(action.stake)
      if (state.wagers.some(w => w.week === week)) throw new GameActionError('You already have a wager this week.')
      if (snapshot.weeklyStreak.thisWeekSessions >= snapshot.weeklyStreak.goal) throw new GameActionError("This week's goal is already met. Wager next week.")
      if (!(stake >= 1 && stake <= max)) throw new GameActionError(`Stake between 1 and ${max} GP.`)
      if (snapshot.gp < stake) throw new GameActionError('Not enough GP.')
      return { ...state, wagers: [...state.wagers, { week, stake, at: now }] }
    }
    case 'arenaFight': {
      if (snapshot.arena.energy < 1) throw new GameActionError('No energy. Train or finish a daily quest to earn more.')
      const run = runArena({ userId, arena: state.arena, hero: snapshot.arena.hero, energy: snapshot.arena.energy, at: now })
      return { ...state, arena: applyArenaRun(state.arena, run) }
    }
  }
}

/** Rerolls an item's random bonuses, keeping slot and rarity. A legendary keeps its fixed unique
 *  bonuses and rerolls only its random one. */
export function reforgeItem(userId: string, item: GearItem): GearItem {
  const n = item.reforgeCount ?? 0
  const rng = seededRng(`${userId}:reforge:${item.id}:${n}`)
  if (item.unique) {
    const u = UNIQUES.find(x => x.key === item.unique?.key)
    const fixed = u ? u.affixes : item.affixes.slice(0, -1)
    return { ...item, affixes: [...fixed, rollAffix(rng, 'legendary', fixed.map(a => a.stat))], reforgeCount: n + 1 }
  }
  const count = item.affixes.filter(a => a.stat !== 'luck').length
  const affixes = [] as GearItem['affixes']
  for (let i = 0; i < count; i++) affixes.push(rollAffix(rng, item.rarity, affixes.map(a => a.stat)))
  if (item.rarity === 'epic') affixes.push({ stat: 'luck', value: 1 })
  return { ...item, affixes, reforgeCount: n + 1 }
}

function clamp(n: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo)) }

