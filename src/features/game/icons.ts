import type { AchievementCategory, GearItem, GearSlot, PurchaseKind } from '../../domain/game'

/** Icon ids (public/game/icons, see public/game/LICENSE.md) for items, currencies, quests and
 *  achievement categories. Each is `icons/<name>`, usable with Sprite. */

const UNIQUE: Record<string, string> = {
  iron_crown: 'g-crown', first_ascent: 'g-climbing-shoes', long_road: 'g-boots', fortune_ring: 'g-ring',
  merchant_signet: 'g-signet', chalk_gauntlets: 'g-gauntlets', discipline_mantle: 'g-mantle', squat_greaves: 'g-greaves',
}

/** Base item names (loot.ts BASES) to icons. Matched as a whole phrase inside the item name. */
const BASE: [string, string][] = [
  ['Headband', 'g-headband'], ['Beanie', 'g-beanie'], ['Circlet', 'g-circlet'], ['Helm', 'g-helm'], ['Hood', 'g-hood'], ['Cap', 'g-cap'],
  ['Tank Top', 'g-tank-top'], ['Hauberk', 'g-hauberk'], ['Training Vest', 'g-training-vest'], ['Hoodie', 'g-hoodie'], ['Breastplate', 'g-breastplate'], ['Singlet', 'g-singlet'],
  ['Chalk Gloves', 'g-chalk-gloves'], ['Hand Wraps', 'g-hand-wraps'], ['Lifting Grips', 'g-lifting-grips'], ['Gauntlets', 'g-gauntlets'], ['Finger Tape', 'g-finger-tape'],
  ['Joggers', 'g-joggers'], ['Greaves', 'g-greaves'], ['Climbing Pants', 'g-climbing-pants'], ['Shorts', 'g-shorts'], ['Knee Sleeves', 'g-knee-sleeves'],
  ['Climbing Shoes', 'g-climbing-shoes'], ['Trainers', 'g-trainers'], ['Lifting Shoes', 'g-lifting-shoes'], ['Sabatons', 'g-sabatons'], ['Trail Runners', 'g-trail-runners'],
  ['Chalk Bag', 'g-chalk-bag'], ['Amulet', 'g-amulet'], ['Lifting Belt', 'g-belt'], ['Ring', 'g-ring'], ['Talisman', 'g-talisman'], ['Stopwatch', 'g-stopwatch'],
]

export const SLOT_ICON: Record<GearSlot, string> = {
  head: 'icons/g-helm', chest: 'icons/g-breastplate', hands: 'icons/g-gauntlets', legs: 'icons/g-greaves', feet: 'icons/g-trainers', trinket: 'icons/g-amulet',
}

export function itemIcon(item: Pick<GearItem, 'slot' | 'name' | 'unique'>): string {
  const u = item.unique ? UNIQUE[item.unique.key] : undefined
  if (u) return `icons/${u}`
  // Longest base first, so "Climbing Shoes" wins over a shorter match.
  for (const [base, id] of [...BASE].sort((a, b) => b[0].length - a[0].length)) {
    if (new RegExp(`\\b${base}\\b`).test(item.name)) return `icons/${id}`
  }
  return SLOT_ICON[item.slot]
}

export const CURRENCY_ICON = { gp: 'icons/c-gold', reroll: 'icons/c-reroll', scroll: 'icons/c-scroll', freeze: 'icons/c-freeze', chest: 'icons/c-chest' } as const

export const PURCHASE_ICON: Record<Exclude<PurchaseKind, 'gear' | 'shop_reroll'>, string> = {
  reroll_token: CURRENCY_ICON.reroll, enchant_scroll: CURRENCY_ICON.scroll, streak_freeze: CURRENCY_ICON.freeze, chest: CURRENCY_ICON.chest,
}

const QUEST: Record<string, string> = {
  pushups: 'q-pushups', pullups: 'q-pullups', steps10k: 'q-steps',
  w_sessions: 'q-sessions', w_daily: 'q-daily', w_variety: 'q-variety', w_rest: 'q-rest', w_clears: 'q-clears', w_steps: 'q-steps',
  w_pr: 'q-pr', w_cardio: 'q-cardio', w_climb: 'q-climb', w_beat: 'q-beat',
  w_plan: 'g-stopwatch', w_core: 'a-bodyweight', w_balance: 'a-strength', w_newsends: 'a-climbing', w_grades: 'q-climb',
  b_mobility: 'a-holds', b_walk: 'q-steps', b_sleep: 'q-rest', b_forearm: 'g-finger-tape', b_protein: 'fx-heart', b_pack: 'g-chalk-bag',
  b_stretch: 'a-holds', b_water: 'fx-heart', b_breath: 'fx-sun', b_aim: 'q-beat',
}
export const questIcon = (key: string) => `icons/${QUEST[key] ?? 'q-daily'}`

export const CATEGORY_ICON: Record<AchievementCategory, string> = {
  Consistency: 'icons/a-consistency', Strength: 'icons/a-strength', Bodyweight: 'icons/a-bodyweight', Holds: 'icons/a-holds',
  Climbing: 'icons/a-climbing', Cardio: 'icons/a-cardio', Running: 'icons/a-running', Swimming: 'icons/a-swimming',
  Rowing: 'icons/a-rowing', Cycling: 'icons/a-cycling', 'Walking & Hiking': 'icons/a-walking', Steps: 'icons/a-steps',
  Quests: 'icons/a-quests', Character: 'icons/a-character', Loot: 'icons/a-loot', Arena: 'icons/a-arena', Secret: 'icons/a-secret',
}
