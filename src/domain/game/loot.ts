import { pick, randInt, rollD20, seededRng, type Rng } from './rng'
import { EQUIP_SLOTS, gearSlotOf, rarityRank, type Affix, type EquipEvent, type EquipSlot, type GearItem, type GearSlot, type OpenedChest, type Rarity, type Stat } from './types'

// ---------------------------------------------------------------- bonuses

/** Hard caps on summed gear bonuses, so XP gear cannot compound into runaway levelling. */
export const BONUS_CAPS: Record<Stat, number> = {
  xp_strength: 25, xp_climbing: 25, xp_cardio: 25, xp_quest: 25, xp_all: 25,
  gp: 50, luck: 3, shop_discount: 30,
}

export type Bonuses = Record<Stat, number>
export function zeroBonuses(): Bonuses {
  return { xp_strength: 0, xp_climbing: 0, xp_cardio: 0, xp_quest: 0, xp_all: 0, gp: 0, luck: 0, shop_discount: 0 }
}

export type XpCategory = 'strength' | 'climbing' | 'cardio' | 'quest' | 'other'

/** XP multiplier for a category: its own stat plus xp_all, capped at +25% combined. */
export function xpMultiplier(b: Bonuses, cat: XpCategory): number {
  const own = cat === 'other' ? 0 : b[`xp_${cat}` as Stat]
  return 1 + Math.min(BONUS_CAPS.xp_all, own + b.xp_all) / 100
}
export function gpMultiplier(b: Bonuses): number { return 1 + b.gp / 100 }

export function itemAffixes(item: GearItem): Affix[] {
  return item.enchant ? [...item.affixes, item.enchant] : item.affixes
}

export function sumBonuses(items: GearItem[]): Bonuses {
  const b = zeroBonuses()
  for (const it of items) for (const a of itemAffixes(it)) b[a.stat] += a.value
  for (const k of Object.keys(b) as Stat[]) b[k] = Math.max(0, Math.min(BONUS_CAPS[k], b[k]))
  return b
}

/** Equipped item ids per slot at time `at` (inclusive), replaying the equip log. */
export function equippedAt(log: EquipEvent[], at: string): Partial<Record<EquipSlot, string>> {
  const out: Partial<Record<EquipSlot, string>> = {}
  const sorted = [...log].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  for (const e of sorted) {
    if (e.at > at) break
    if (e.itemId) out[e.slot] = e.itemId
    else delete out[e.slot]
  }
  return out
}

/** The item as it was at time t: its bonus version then, or null if not yet acquired or already
 *  sold. Bonuses are therefore never rewritten by a later enchant, reforge or sale. */
export function itemAt(item: GearItem, at: string): GearItem | null {
  if (at < item.acquiredAt || (item.soldAt && at >= item.soldAt)) return null
  const v = (item.versions ?? []).find(x => at < x.until)
  return v ? { ...item, affixes: v.affixes, enchant: v.enchant } : item
}

/** Bonus lookup that replays the equip log once and answers "bonuses at time t" cheaply. Change
 *  points are equip events plus every item version boundary and sale. An item counts once even
 *  if two devices equipped it in both trinket slots. */
export function makeBonusTimeline(log: EquipEvent[], items: GearItem[]): (at: string) => Bonuses {
  const byId = new Map(items.map(i => [i.id, i]))
  const sorted = [...log].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  const changeTimes = new Set<string>(sorted.map(e => e.at))
  for (const it of items) {
    changeTimes.add(it.acquiredAt)
    if (it.soldAt) changeTimes.add(it.soldAt)
    for (const v of it.versions ?? []) changeTimes.add(v.until)
  }
  const times = [...changeTimes].sort()
  const points: { at: string; bonuses: Bonuses }[] = []
  const cur: Partial<Record<EquipSlot, string>> = {}
  let ei = 0
  for (const t of times) {
    while (ei < sorted.length && sorted[ei].at <= t) {
      const e = sorted[ei++]
      if (e.itemId) cur[e.slot] = e.itemId
      else delete cur[e.slot]
    }
    const ids = [...new Set(Object.values(cur))]
    const eq = ids.map(id => byId.get(id as string)).map(it => (it ? itemAt(it, t) : null)).filter((x): x is GearItem => !!x)
    points.push({ at: t, bonuses: sumBonuses(eq) })
  }
  return (at: string) => {
    let lo = 0, hi = points.length - 1, found = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (points[mid].at <= at) { found = mid; lo = mid + 1 } else hi = mid - 1
    }
    return found < 0 ? zeroBonuses() : points[found].bonuses
  }
}

// ---------------------------------------------------------------- item generation

const AFFIX_RANGES: Record<Rarity, { xp: [number, number]; gp: [number, number]; shop: [number, number]; count: number }> = {
  common: { xp: [1, 2], gp: [2, 4], shop: [2, 4], count: 1 },
  uncommon: { xp: [2, 4], gp: [4, 8], shop: [3, 6], count: 1 },
  rare: { xp: [3, 5], gp: [6, 10], shop: [5, 8], count: 2 },
  epic: { xp: [4, 7], gp: [8, 14], shop: [6, 10], count: 2 },
  legendary: { xp: [5, 8], gp: [10, 16], shop: [8, 12], count: 3 },
}

const ROLLABLE: readonly Stat[] = ['xp_strength', 'xp_climbing', 'xp_cardio', 'xp_quest', 'xp_all', 'gp', 'shop_discount']

export function rollAffix(rng: Rng, rarity: Rarity, exclude: Stat[] = []): Affix {
  const pool = ROLLABLE.filter(s => !exclude.includes(s))
  const stat = pick(rng, pool.length > 0 ? pool : ROLLABLE)
  const r = AFFIX_RANGES[rarity]
  const range = stat === 'gp' ? r.gp : stat === 'shop_discount' ? r.shop : r.xp
  let value = randInt(rng, range[0], range[1])
  if (stat === 'xp_all') value = Math.max(1, Math.round(value / 2))
  return { stat, value }
}

export const ITEM_BASES: Record<GearSlot, readonly string[]> = {
  head: ['Headband', 'Cap', 'Helm', 'Hood', 'Circlet', 'Beanie'],
  chest: ['Tank Top', 'Hauberk', 'Training Vest', 'Hoodie', 'Breastplate', 'Singlet'],
  hands: ['Chalk Gloves', 'Hand Wraps', 'Lifting Grips', 'Gauntlets', 'Finger Tape'],
  legs: ['Joggers', 'Greaves', 'Climbing Pants', 'Shorts', 'Knee Sleeves'],
  feet: ['Climbing Shoes', 'Trainers', 'Lifting Shoes', 'Sabatons', 'Trail Runners'],
  trinket: ['Chalk Bag', 'Amulet', 'Lifting Belt', 'Ring', 'Talisman', 'Stopwatch'],
}

const RARITY_ADJ: Record<Rarity, readonly string[]> = {
  common: ['Worn', 'Plain', 'Simple'],
  uncommon: ['Sturdy', 'Trusty', 'Tempered'],
  rare: ['Fine', 'Polished', 'Masterwork'],
  epic: ['Heroic', 'Runed', 'Gleaming'],
  legendary: ['Mythic'],
}

const STAT_SUFFIX: Record<Stat, string> = {
  xp_strength: 'of the Bear', xp_climbing: 'of the Gecko', xp_cardio: 'of the Hare', xp_quest: 'of the Pilgrim',
  xp_all: 'of the Sage', gp: 'of Greed', luck: 'of Fortune', shop_discount: 'of the Merchant',
}

export interface UniqueDef { key: string; name: string; slot: GearSlot; affixes: Affix[]; flavor: string }

/** Fixed legendary uniques. One of these drops whenever a legendary is rolled. */
export const UNIQUES: readonly UniqueDef[] = [
  { key: 'iron_crown', name: 'Crown of the Iron King', slot: 'head', affixes: [{ stat: 'xp_strength', value: 8 }, { stat: 'gp', value: 6 }], flavor: 'Heavy is the head that squats.' },
  { key: 'first_ascent', name: 'Shoes of the First Ascent', slot: 'feet', affixes: [{ stat: 'xp_climbing', value: 8 }, { stat: 'luck', value: 1 }], flavor: 'They remember every crimp.' },
  { key: 'long_road', name: 'Boots of the Long Road', slot: 'feet', affixes: [{ stat: 'xp_cardio', value: 8 }, { stat: 'xp_quest', value: 6 }], flavor: 'Ten thousand steps, then ten thousand more.' },
  { key: 'fortune_ring', name: 'Ring of Fortune', slot: 'trinket', affixes: [{ stat: 'luck', value: 2 }, { stat: 'gp', value: 8 }], flavor: 'Fate favours the consistent.' },
  { key: 'merchant_signet', name: "Merchant's Signet", slot: 'trinket', affixes: [{ stat: 'shop_discount', value: 15 }, { stat: 'gp', value: 10 }], flavor: 'Everything has a price. Yours is lower.' },
  { key: 'chalk_gauntlets', name: 'Gauntlets of Endless Chalk', slot: 'hands', affixes: [{ stat: 'xp_climbing', value: 6 }, { stat: 'xp_strength', value: 4 }], flavor: 'Never greasy. Never slipping.' },
  { key: 'discipline_mantle', name: 'Mantle of Discipline', slot: 'chest', affixes: [{ stat: 'xp_quest', value: 12 }, { stat: 'xp_all', value: 2 }], flavor: 'Show up. Every day.' },
  { key: 'squat_greaves', name: 'Greaves of the Squat Rack', slot: 'legs', affixes: [{ stat: 'xp_strength', value: 6 }, { stat: 'xp_all', value: 3 }], flavor: 'Below parallel, always.' },
]

export function generateItem(opts: { id: string; rng: Rng; rarity: Rarity; ilvl: number; source: string; at: string; slot?: GearSlot; ownedUniques?: ReadonlySet<string> }): GearItem {
  const { id, rng, rarity, ilvl, source, at } = opts
  if (rarity === 'legendary') {
    // Collection bag: no duplicate legendary until every unique has been found once.
    const fresh = UNIQUES.filter(u => !opts.ownedUniques?.has(u.key))
    const u = pick(rng, fresh.length > 0 ? fresh : UNIQUES)
    const extra = rollAffix(rng, 'legendary', u.affixes.map(a => a.stat))
    return { id, slot: u.slot, rarity, name: u.name, ilvl, affixes: [...u.affixes, extra], unique: { key: u.key, flavor: u.flavor }, enchantCount: 0, source, acquiredAt: at }
  }
  const slot = opts.slot ?? pick(rng, ['head', 'chest', 'hands', 'legs', 'feet', 'trinket'] as const)
  const affixes: Affix[] = []
  for (let i = 0; i < AFFIX_RANGES[rarity].count; i++) affixes.push(rollAffix(rng, rarity, affixes.map(a => a.stat)))
  if (rarity === 'epic') affixes.push({ stat: 'luck', value: 1 })
  const top = affixes.find(a => a.stat !== 'luck') ?? affixes[0]
  const name = `${pick(rng, RARITY_ADJ[rarity])} ${pick(rng, ITEM_BASES[slot])} ${STAT_SUFFIX[top.stat]}`
  return { id, slot, rarity, name, ilvl, affixes, enchantCount: 0, source, acquiredAt: at }
}

// ---------------------------------------------------------------- chests

export const EPIC_PITY = 15
export const LEGENDARY_PITY = 50
/** Soft pity: from this many chests without an epic, each further dry chest adds +1 to the roll
 *  (Genshin-style), so droughts end gradually instead of only at the hard cap. */
export const SOFT_PITY_START = 8

const ALL_SLOTS: readonly GearSlot[] = ['head', 'chest', 'hands', 'legs', 'feet', 'trinket']

/** Slot shuffle bag: every 6 chests cover all 6 slots once, in a seeded order per cycle, so you
 *  never get five helmets in a row. */
export function slotFromBag(userId: string, n: number): GearSlot {
  const cycle = Math.floor(n / ALL_SLOTS.length)
  const rng = seededRng(`${userId}:slotbag:${cycle}`)
  const order = ALL_SLOTS.map(s => ({ s, k: rng() })).sort((a, b) => a.k - b.k).map(x => x.s)
  return order[n % ALL_SLOTS.length]
}

export interface PityStatus { sinceEpic: number; sinceLegendary: number; epicGuaranteedIn: number; legendaryGuaranteedIn: number; softBonus: number }

export function pityStatus(priorRarities: Rarity[]): PityStatus {
  const sinceEpic = countSince(priorRarities, r => rarityRank(r) >= rarityRank('epic'))
  const sinceLegendary = countSince(priorRarities, r => r === 'legendary')
  return {
    sinceEpic,
    sinceLegendary,
    epicGuaranteedIn: Math.max(1, EPIC_PITY - sinceEpic),
    legendaryGuaranteedIn: Math.max(1, LEGENDARY_PITY - sinceLegendary),
    softBonus: Math.max(0, sinceEpic - SOFT_PITY_START + 1),
  }
}

const CHEST_GP: Record<Rarity, [number, number]> = {
  common: [5, 15], uncommon: [10, 25], rare: [20, 40], epic: [40, 80], legendary: [100, 200],
}

/** d20 band -> rarity. `modified` = min(20, natural + luck). A legendary needs a natural 20
 *  confirmed by a second d20 (+luck) of 15 or more, D&D-crit style. */
export function rarityFromRoll(natural: number, modified: number, confirm: number | null, luck: number): Rarity {
  if (natural === 20) return confirm != null && confirm + luck >= 15 ? 'legendary' : 'epic'
  if (modified >= 19) return 'epic'
  if (modified >= 16) return 'rare'
  if (modified >= 11) return 'uncommon'
  return 'common'
}

export interface ChestOpenResult { opened: OpenedChest; item: GearItem }

/** Opens a chest deterministically. `priorRarities` are the rarities of previously opened chests,
 *  oldest first, for bad-luck protection. */
export function openChest(opts: {
  userId: string; chestKey: string; floor: Rarity | null; luck: number; ilvl: number; now: string; priorRarities: Rarity[]; ownedUniques?: ReadonlySet<string>
}): ChestOpenResult {
  const { userId, chestKey, floor, luck, ilvl, now, priorRarities } = opts
  const rng = seededRng(`${userId}:chest:${chestKey}`)
  const natural = rollD20(rng)
  const confirm = natural === 20 ? rollD20(rng) : null
  const soft = pityStatus(priorRarities).softBonus
  const modified = Math.min(20, natural + luck + soft)
  let rarity = rarityFromRoll(natural, modified, confirm, luck)
  if (floor && rarityRank(floor) > rarityRank(rarity)) rarity = floor

  let pity = false
  const sinceEpic = countSince(priorRarities, r => rarityRank(r) >= rarityRank('epic'))
  const sinceLegendary = countSince(priorRarities, r => r === 'legendary')
  if (rarity !== 'legendary' && sinceLegendary >= LEGENDARY_PITY - 1) { rarity = 'legendary'; pity = true }
  else if (rarityRank(rarity) < rarityRank('epic') && sinceEpic >= EPIC_PITY - 1) { rarity = 'epic'; pity = true }

  const itemId = `item:${chestKey}`
  const item = generateItem({ id: itemId, rng, rarity, ilvl, source: chestKey, at: now, slot: slotFromBag(userId, priorRarities.length), ownedUniques: opts.ownedUniques })
  const [gmin, gmax] = CHEST_GP[rarity]
  const gp = randInt(rng, gmin, gmax)
  const rerollTokens = rng() < 0.1 ? 1 : 0
  const enchantScrolls = rng() < 0.12 ? 1 : 0
  return {
    opened: { openedAt: now, natural, confirm, modified, rarity, itemId, gp, rerollTokens, enchantScrolls, pity },
    item,
  }
}

function countSince(list: Rarity[], hit: (r: Rarity) => boolean): number {
  let n = 0
  for (let i = list.length - 1; i >= 0; i--) { if (hit(list[i])) break; n++ }
  return n
}

// ---------------------------------------------------------------- economy constants

export const SELL_VALUE: Record<Rarity, number> = { common: 10, uncommon: 20, rare: 45, epic: 110, legendary: 275 }
export function sellValue(item: GearItem): number { return SELL_VALUE[item.rarity] + Math.floor(item.ilvl / 10) }

export const BUY_PRICE: Record<Rarity, number> = { common: 40, uncommon: 90, rare: 190, epic: 475, legendary: 1250 }

export function enchantItem(userId: string, item: GearItem): GearItem {
  const rng = seededRng(`${userId}:enchant:${item.id}:${item.enchantCount}`)
  const exclude = item.affixes.map(a => a.stat)
  const enchant = rollAffix(rng, item.rarity, exclude)
  return { ...item, enchant, enchantCount: item.enchantCount + 1 }
}

export function currentEquipped(log: EquipEvent[], items: GearItem[], at: string): Partial<Record<EquipSlot, GearItem>> {
  const ids = equippedAt(log, at)
  const byId = new Map(items.map(i => [i.id, i]))
  const out: Partial<Record<EquipSlot, GearItem>> = {}
  const used = new Set<string>()
  for (const s of EQUIP_SLOTS) {
    const id = ids[s]
    const it = id ? byId.get(id) : undefined
    if (it && !it.soldAt && !used.has(it.id)) { out[s] = it; used.add(it.id) }
  }
  return out
}

export function slotsForItem(item: GearItem): EquipSlot[] {
  return EQUIP_SLOTS.filter(s => gearSlotOf(s) === item.slot)
}
