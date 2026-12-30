import { bestLoadout, applyArenaRun, runArena } from './arena'
import { addDays } from './dates'
import { chosenWeekStart, weekCalendar, weekStartChangeDate } from './weeks'
import { rulesFor } from './rules'
import { enchantItem, openChest, rollAffix, sellValue, slotsForItem } from './loot'
import { seededRng } from './rng'
import { consumableOffers, gearStock, shopRerollGpCost } from './shop'
import type { GameSnapshot } from './engine'
import { UNIQUES } from './loot'
import { emptyGameState, questTargetsFor, rarityRank, type EquipSlot, type GameState, type GearItem, type QuestTarget, type QuestTargetEntry, type Rarity, type TrainingPlan, type WeekStartDay } from './types'
import { bonusQuestDef } from './bonus'
import { cleanPlan } from './events'

export class GameActionError extends Error {}

export type GameAction =
  | { type: 'openChest'; chestKey: string }
  /** Open up to `max` waiting chests in order (no animation), for big backlogs. */
  | { type: 'openMany'; max: number }
  | { type: 'equip'; itemId: string; slot?: EquipSlot }
  | { type: 'equipBest' }
  | { type: 'unequip'; slot: EquipSlot }
  | { type: 'sell'; itemId: string }
  /** Sell every unequipped item at or below a rarity (inventory upkeep). */
  | { type: 'sellMany'; maxRarity: Rarity }
  /** `itemId` is the offer the player saw: if the shop has changed since, nothing is bought. */
  | { type: 'buyGear'; index: number; itemId?: string; price?: number }
  | { type: 'buyConsumable'; kind: 'reroll_token' | 'enchant_scroll' | 'streak_freeze' | 'chest' }
  | { type: 'rerollShop'; payWith: 'token' | 'gp' }
  | { type: 'enchant'; itemId: string }
  | { type: 'reforge'; itemId: string }
  | { type: 'setQuestTargets'; pushups?: QuestTarget; pullups?: QuestTarget; weeklySessions?: number; steps?: number; plan?: TrainingPlan }
  /** The day the week starts on. Weeks already counted keep their days. */
  | { type: 'setWeekStart'; day: WeekStartDay }
  /** Marks today's bonus quest done, or not done. */
  | { type: 'setBonusQuest'; key: string; done: boolean }
  /** Stake GP on hitting this week's session goal (before it is hit). */
  | { type: 'placeWager'; stake: number }
  /** Fight up to `count` times (default: all energy). */
  | { type: 'arenaFight'; count?: number }
  /** Start over at level 1 from today. History keeps setting ability scores and PR baselines. */
  | { type: 'startNewGame' }

export interface ActionContext { userId: string; now: string; today: string; snapshot: GameSnapshot }

/** Shop state for today (a new day resets rerolls and purchases). */
export function shopForToday(state: GameState, today: string): NonNullable<GameState['shop']> {
  // A stored date after today means the local date moved back (travel west): keep that shop, or its
  // paid rerolls would be charged and then ignored.
  return state.shop && state.shop.date >= today ? state.shop : { date: today, rerolls: 0, bought: [] }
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
      return openOne(state, chest, ctx)
    }
    case 'openMany': {
      const chests = snapshot.unopenedChests.slice(0, clamp(Math.floor(action.max), 1, 100))
      if (chests.length === 0) throw new GameActionError('No chests to open.')
      return chests.reduce((s, c, i) => openOne(s, c, { ...ctx, now: new Date(Date.parse(now) + i).toISOString() }), state) // 1 ms apart: opening order must survive the log, or the bad-luck counter changes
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
    case 'equipBest': {
      const changes = bestLoadout(snapshot)
      if (changes.length === 0) return state
      return { ...state, equipLog: [...state.equipLog, ...changes.map(c => ({ slot: c.slot, itemId: c.itemId, at: now }))] }
    }
    case 'unequip': {
      if (!snapshot.equipped[action.slot]) return state
      return { ...state, equipLog: [...state.equipLog, { slot: action.slot, itemId: null, at: now }] }
    }
    case 'sell': {
      const item = findItem(action.itemId)
      if (equippedSlotOf(item.id)) throw new GameActionError('Unequip it before selling.')
      return {
        ...state,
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
      const offers = gearStock({ userId, date: shop.date, rerolls: shop.rerolls, ilvl: snapshot.level.level, discountPct: snapshot.bonuses.shop_discount, bought: shop.bought, now })
      const offer = offers.find(o => o.index === action.index)
      if (offer && ((action.itemId && offer.item.id !== action.itemId) || (action.price != null && offer.price > action.price))) throw new GameActionError('The shop has changed since you opened it. Have another look; nothing was charged.')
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
      const r = rulesFor(today)
      const offer = consumableOffers(snapshot.bonuses.shop_discount, snapshot.level.level).find(o => o.kind === action.kind)
      if (!offer) throw new GameActionError('Unknown item.')
      if (snapshot.gp < offer.price) throw new GameActionError('Not enough GP.')
      if (action.kind === 'streak_freeze' && snapshot.streakFreezes >= r.freezeCap) throw new GameActionError(`You can hold at most ${r.freezeCap} streak freezes.`)
      // Time + count: unique per device and per purchase, even within one millisecond.
      const ref = action.kind === 'chest' ? `shop:chest:${now}:${state.purchases.filter(p => p.kind === 'chest').length}` : undefined
      return { ...state, purchases: [...state.purchases, { at: now, kind: action.kind, cost: offer.price, ref }] }
    }
    case 'rerollShop': {
      const shop = shopForToday(state, today)
      const next = { ...state, shop: { date: shop.date, rerolls: shop.rerolls + 1, bought: [] } }
      if (action.payWith === 'token') {
        if (snapshot.rerollTokens < 1) throw new GameActionError('No reroll tokens.')
        return { ...next, tokenUses: [...state.tokenUses, { at: now, kind: 'reroll', ref: `shop:${shop.date}:${shop.rerolls}` }] }
      }
      const cost = shopRerollGpCost(shop.rerolls)
      if (snapshot.gp < cost) throw new GameActionError('Not enough GP.')
      return { ...next, purchases: [...state.purchases, { at: now, kind: 'shop_reroll', cost }] }
    }
    case 'enchant': {
      const item = findItem(action.itemId)
      if (snapshot.enchantScrolls < 1) throw new GameActionError('No enchant scrolls.')
      const enchanted = withVersion(enchantItem(userId, item), item, now)
      return {
        ...state,
        items: state.items.map(i => (i.id === item.id ? enchanted : i)),
        // ref includes the item's enchant count, so two devices enchanting the same version
        // collide (deduplicated in the fold) instead of charging two scrolls.
        tokenUses: [...state.tokenUses, { at: now, kind: 'enchant', ref: `${item.id}:${item.enchantCount}` }],
      }
    }
    case 'reforge': {
      const item = findItem(action.itemId)
      if (snapshot.rerollTokens < 1) throw new GameActionError('No reroll tokens.')
      // Also brings an old favourite up to the hero's level, so tokens stay useful late.
      const reforged = { ...withVersion(reforgeItem(userId, item), item, now), ilvl: Math.max(item.ilvl, snapshot.level.level) }
      return {
        ...state,
        items: state.items.map(i => (i.id === item.id ? reforged : i)),
        tokenUses: [...state.tokenUses, { at: now, kind: 'reroll', ref: `reforge:${item.id}:${item.reforgeCount ?? 0}` }],
      }
    }
    case 'setQuestTargets': {
      const valid = (n: unknown, lo: number, hi: number) => typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi
      const okTarget = (t?: QuestTarget) => !t || (valid(t.sets, 1, 20) && valid(t.reps, 1, 500))
      if (!okTarget(action.pushups) || !okTarget(action.pullups)) throw new GameActionError('Sets must be 1-20 and reps 1-500.')
      if (action.weeklySessions != null && !valid(action.weeklySessions, 1, 7)) throw new GameActionError('Weekly goal must be 1-7 sessions.')
      if (action.steps != null && !valid(action.steps, 1000, 50_000)) throw new GameActionError('Step goal must be 1,000-50,000.')
      // Changes never re-judge a day already under way: daily targets start tomorrow, the weekly
      // goal starts next week (so it cannot be lowered after a wager or raised to revoke a week).
      const tomorrow = addDays(today, 1)
      const weeks = weekCalendar(state.questTargetLog)
      const nextWeek = weeks.shift(weeks.start(today), 1)
      const current = questTargetsFor(state.questTargetLog, tomorrow)
      const daily: QuestTargetEntry = { from: tomorrow }
      if (action.pushups && JSON.stringify(action.pushups) !== JSON.stringify(current.pushups)) daily.pushups = action.pushups
      if (action.pullups && JSON.stringify(action.pullups) !== JSON.stringify(current.pullups)) daily.pullups = action.pullups
      if (action.steps != null && action.steps !== current.steps) daily.steps = action.steps
      if (action.plan) {
        const plan = cleanPlan(action.plan)
        if (!plan) throw new GameActionError('Pick the days you plan to train.')
        // Like the other goals a change starts tomorrow, except the very first plan: nothing today was
        // judged by another one.
        const first = !state.questTargetLog.some(e => e.plan)
        if (JSON.stringify(plan) !== JSON.stringify(current.plan ?? { days: [], backup: null })) {
          if (first) state = { ...state, questTargetLog: mergeEntry(state.questTargetLog, { from: today, plan }) }
          else daily.plan = plan
        }
      }
      const entries: QuestTargetEntry[] = []
      if (Object.keys(daily).length > 1) entries.push(daily)
      if (action.weeklySessions != null && action.weeklySessions !== questTargetsFor(state.questTargetLog, nextWeek).weeklySessions) entries.push({ from: nextWeek, weeklySessions: action.weeklySessions })
      if (entries.length === 0) return state
      let log = state.questTargetLog
      for (const e of entries) log = mergeEntry(log, e)
      return { ...state, questTargetLog: log }
    }
    case 'setWeekStart': {
      if (action.day !== 'monday' && action.day !== 'sunday') throw new GameActionError('Weeks start on Monday or Sunday.')
      const before = state.questTargetLog
      if (action.day === chosenWeekStart(before)) return state
      const nextWeekIn = (log: QuestTargetEntry[]) => { const w = weekCalendar(log); return w.shift(w.start(today), 1) }
      const goalNextWeek = questTargetsFor(before, nextWeekIn(before)).weeklySessions
      let log = mergeEntry(before, { from: weekStartChangeDate(before, today, action.day), weekStart: action.day })
      // A new goal waiting for next week still starts with it, even when that is now a day earlier.
      const next = nextWeekIn(log)
      if (goalNextWeek != null && questTargetsFor(log, next).weeklySessions !== goalNextWeek) log = mergeEntry(log, { from: next, weeklySessions: goalNextWeek })
      return { ...state, questTargetLog: log }
    }
    case 'setBonusQuest': {
      if (!rulesFor(today).bonusQuest || !bonusQuestDef(action.key)) throw new GameActionError('That quest is not available.')
      if ((state.bonus[today]?.done ?? false) === action.done) return state
      return { ...state, bonus: { ...state.bonus, [today]: { key: action.key, at: now, done: action.done } } }
    }
    case 'placeWager': {
      const week = weekCalendar(state.questTargetLog).start(today)
      const { maxStake: max, minSessionsLeft = 1 } = rulesFor(today).wager
      const left = snapshot.weeklyStreak.goal - snapshot.weeklyStreak.thisWeekSessions
      const stake = Math.round(action.stake)
      if (state.wagers.some(w => w.week === week)) throw new GameActionError('You already have a wager this week.')
      if (snapshot.weeklyStreak.thisWeekSessions >= snapshot.weeklyStreak.goal) throw new GameActionError("This week's goal is already met. Wager next week.")
      if (left < Math.min(minSessionsLeft, snapshot.weeklyStreak.goal)) throw new GameActionError(`Too late to wager: place it with at least ${minSessionsLeft} sessions still to go.`)
      if (!(stake >= 1 && stake <= max)) throw new GameActionError(`Stake between 1 and ${max} GP.`)
      if (snapshot.gp < stake) throw new GameActionError('Not enough GP.')
      return { ...state, wagers: [...state.wagers, { week, stake, at: now, date: today }] }
    }
    case 'startNewGame': {
      if (state.gameStart === today) throw new GameActionError('A new game already started today.')
      return { ...emptyGameState(), questTargetLog: state.questTargetLog, gameStart: today }
    }
    case 'arenaFight': {
      if (snapshot.arena.energy < 1) throw new GameActionError('No energy yet. It comes back with time, and faster after you train.')
      const count = action.count === undefined ? snapshot.arena.energy : clamp(Math.floor(action.count), 1, snapshot.arena.energy)
      const run = runArena({ userId, arena: state.arena, hero: snapshot.arena.hero, energy: count, at: now })
      return { ...state, arena: applyArenaRun(state.arena, { ...run, claim: { ...run.claim, date: today } }) }
    }
  }
}

function mergeEntry(log: QuestTargetEntry[], e: QuestTargetEntry): QuestTargetEntry[] {
  const prev = log.find(x => x.from === e.from)
  return [...log.filter(x => x.from !== e.from), { ...prev, ...e }]
}

function openOne(state: GameState, chest: GameSnapshot['unopenedChests'][number], ctx: ActionContext): GameState {
  if (chest.key in state.opened) return state
  const prior = Object.values(state.opened).sort((a, b) => (a.openedAt < b.openedAt ? -1 : 1)).map(o => o.rarity as Rarity)
  const ownedUniques = new Set(state.items.flatMap(i => (i.unique ? [i.unique.key] : [])))
  const { opened, item } = openChest({ userId: ctx.userId, chestKey: chest.key, floor: chest.floor, luck: ctx.snapshot.bonuses.luck, ilvl: chest.ilvl, now: ctx.now, priorRarities: prior, ownedUniques })
  return { ...state, opened: { ...state.opened, [chest.key]: opened }, items: [...state.items, item] }
}

/** Keeps the item's previous bonuses as a version valid until now, so gear bonuses on rewards
 *  earned before the change are replayed with the bonuses the item had then. */
function withVersion(next: GearItem, prev: GearItem, now: string): GearItem {
  return { ...next, versions: [...(prev.versions ?? []), { until: now, affixes: prev.affixes, enchant: prev.enchant }] }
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

