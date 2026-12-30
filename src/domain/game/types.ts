// Game layer types. Pure data: no React, no Supabase (src/domain is lint-isolated).

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'
export const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary']
export function rarityRank(r: Rarity): number { return RARITIES.indexOf(r) }
export function maxRarity(a: Rarity, b: Rarity | null | undefined): Rarity {
  if (!b) return a
  return rarityRank(a) >= rarityRank(b) ? a : b
}

export type GearSlot = 'head' | 'chest' | 'hands' | 'legs' | 'feet' | 'trinket'
export type EquipSlot = 'head' | 'chest' | 'hands' | 'legs' | 'feet' | 'trinket1' | 'trinket2'
export const EQUIP_SLOTS: readonly EquipSlot[] = ['head', 'chest', 'hands', 'legs', 'feet', 'trinket1', 'trinket2']
export function gearSlotOf(slot: EquipSlot): GearSlot {
  return slot === 'trinket1' || slot === 'trinket2' ? 'trinket' : slot
}

/** What a gear bonus boosts. Bonuses only ever touch game currencies, never real training data. */
export type Stat = 'xp_strength' | 'xp_climbing' | 'xp_cardio' | 'xp_quest' | 'xp_all' | 'gp' | 'luck' | 'shop_discount'

export interface Affix { stat: Stat; value: number }

export interface GearItem {
  id: string
  slot: GearSlot
  rarity: Rarity
  name: string
  ilvl: number
  affixes: Affix[]
  /** Legendary uniques carry a fixed name + flavour line. */
  unique?: { key: string; flavor: string }
  enchant?: Affix
  enchantCount: number
  reforgeCount?: number
  /** Earlier bonus versions (before an enchant or reforge), each valid until `until`. Bonuses are
   *  replayed per version, so changing an item never rewrites XP earned in the past. */
  versions?: { until: string; affixes: Affix[]; enchant?: Affix }[]
  /** Where it came from: a chest key or a shop slot key. */
  source: string
  acquiredAt: string
  soldAt?: string
}

export interface EquipEvent { slot: EquipSlot; itemId: string | null; at: string }

export interface OpenedChest {
  openedAt: string
  natural: number
  confirm: number | null
  modified: number
  rarity: Rarity
  itemId: string
  gp: number
  rerollTokens: number
  enchantScrolls: number
  pity: boolean
}

export type PurchaseKind = 'gear' | 'reroll_token' | 'enchant_scroll' | 'streak_freeze' | 'chest' | 'shop_reroll'
export interface Purchase { at: string; kind: PurchaseKind; cost: number; ref?: string }
export interface Sale { at: string; itemId: string; gp: number }
export interface TokenUse { at: string; kind: 'reroll' | 'enchant'; ref: string }

export interface QuestTarget { sets: number; reps: number }

/** Quest targets take effect from a local date onward, so changing them never rewrites the
 *  auto-detection of earlier days. */
/** One dated goal change. Each field is optional: a field applies from `from` until a later entry
 *  sets that same field (fields resolve independently). */
export interface QuestTargetEntry {
  from: string
  pushups?: QuestTarget
  pullups?: QuestTarget
  /** Self-set weekly session goal (defaults to the ruleset's). */
  weeklySessions?: number
  /** Self-set daily step goal (defaults to the ruleset's). */
  steps?: number
  /** Weekdays you plan to train, chosen in the app. */
  plan?: TrainingPlan
  /** The day weeks start on from this date, which is such a day (weeks.ts). */
  weekStart?: WeekStartDay
}

export type WeekStartDay = 'monday' | 'sunday'

/** Weekdays (0 = Monday) you plan to train, and the day you fall back on after missing one. */
export interface TrainingPlan { days: number[]; backup: number | null }

/** GP staked on hitting a week's session goal; paid out (x multiplier) when the goal is hit. */
export interface Wager { week: string; stake: number; at: string; /** Local date placed. */ date: string }

export interface ArenaClaim {
  at: string
  /** Fights resolved in this claim, and the global fight index the claim started at. */
  fights: number
  fromFight: number
  wins: number
  losses: number
  gp: number
  stageBefore: number
  stageAfter: number
  /** Wins banked toward clearing the current stage after this claim. */
  progressAfter: number
  /** Boss stages cleared for the first time in this claim. */
  bosses: number[]
  /** Local date of the claim (absent on claims from before December 2026). */
  date?: string
  /** Hero stats used, so the claim can be replayed and audited. */
  hero?: { hp: number; atk: number; crit: number; dodge: number }
}
export interface ArenaState { stage: number; progress: number; fights: number; maxStage: number; claims: ArenaClaim[] }
export function emptyArena(): ArenaState { return { stage: 1, progress: 0, fights: 0, maxStage: 1, claims: [] } }

/** The persisted per-user game document (game_state.state). Everything else is derived. */
export interface GameState {
  v: 1
  items: GearItem[]
  equipLog: EquipEvent[]
  opened: Record<string, OpenedChest>
  purchases: Purchase[]
  sales: Sale[]
  tokenUses: TokenUse[]
  shop: { date: string; rerolls: number; bought: number[] } | null
  questTargetLog: QuestTargetEntry[]
  arena: ArenaState
  wagers: Wager[]
  /** Daily bonus quest by local date. `done` is false after an undo. */
  bonus: Record<string, { key: string; at: string; done: boolean }>
  /** Local date the current game started ("New game"), or null for a game that counts all
   *  history. Everything before it earns nothing; inventory, chests and the arena reset. */
  gameStart: string | null
}

export interface ResolvedTargets { pushups: QuestTarget; pullups: QuestTarget; weeklySessions?: number; steps?: number; plan?: TrainingPlan }

export const DEFAULT_QUEST_TARGETS: ResolvedTargets = {
  pushups: { sets: 3, reps: 15 },
  pullups: { sets: 3, reps: 5 },
}

export function emptyGameState(): GameState {
  return { v: 1, items: [], equipLog: [], opened: {}, purchases: [], sales: [], tokenUses: [], shop: null, questTargetLog: [], arena: emptyArena(), wagers: [], bonus: {}, gameStart: null }
}

/** Targets in force on a local date: the latest entry with from <= date, else the defaults. */
export function questTargetsFor(log: QuestTargetEntry[], date: string): ResolvedTargets {
  const sorted = log.filter(e => e.from <= date).sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  const out: ResolvedTargets = { ...DEFAULT_QUEST_TARGETS }
  for (const e of sorted) {
    if (e.pushups) out.pushups = e.pushups
    if (e.pullups) out.pullups = e.pullups
    if (e.weeklySessions != null) out.weeklySessions = e.weeklySessions
    if (e.steps != null) out.steps = e.steps
    if (e.plan) out.plan = e.plan
  }
  return out
}

// ---- Engine input (normalized by the data layer from Supabase rows) ----

export interface GameSession {
  id: string
  discipline: string
  date: string
  /** When the session was saved (ISO). Orders events and decides which gear was equipped. */
  at: string
  /** When the row was created on the server, if known (a late log is saved after `at`). */
  savedAt?: string
  sessionType: string | null
  bodyWeight: number | null
  durationMinutes: number | null
}

export interface GameSet {
  sessionId: string
  exerciseName: string
  weight: number | null
  reps: number | null
  durationSeconds: number | null
  isWarmup: boolean
}

export interface GameClimb {
  sessionId: string
  grade: string
  count: number
  attempts: number
  repeatCount: number | null
  repeatAttempts: number | null
}

/** The game counts whole minutes; `durationSeconds` is the exact time, for records and pace only. */
export interface GameCardio { sessionId: string; activity: string; durationMinutes: number | null; durationSeconds?: number | null; distanceKm: number | null }

/** Imported/seeded PRs with no logged sets behind them (e.g. 2024 lifts). */
export interface GameSeededPr { exerciseName: string; kind: 'e1rm' | 'max_v_grade'; value: number; weight: number | null; reps: number | null; date: string }

export interface GameCheckin { date: string; steps: number | null; bodyWeight: number | null }

export type DailyQuestKey = 'pushups' | 'pullups' | 'steps10k'
export const DAILY_QUEST_KEYS: readonly DailyQuestKey[] = ['pushups', 'pullups', 'steps10k']

export interface GameQuestCompletion { date: string; questKey: string; at: string }

export interface GameInput {
  userId: string
  sessions: GameSession[]
  sets: GameSet[]
  climbs: GameClimb[]
  cardio: GameCardio[]
  seededPrs: GameSeededPr[]
  checkins: GameCheckin[]
  questCompletions: GameQuestCompletion[]
  state: GameState
  /** Local calendar date (YYYY-MM-DD). */
  today: string
  /** ISO timestamp. */
  now: string
}
