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
export interface QuestTargetEntry { from: string; pushups: QuestTarget; pullups: QuestTarget }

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
}

export const DEFAULT_QUEST_TARGETS: Omit<QuestTargetEntry, 'from'> = {
  pushups: { sets: 3, reps: 15 },
  pullups: { sets: 3, reps: 5 },
}

export function emptyGameState(): GameState {
  return { v: 1, items: [], equipLog: [], opened: {}, purchases: [], sales: [], tokenUses: [], shop: null, questTargetLog: [], arena: emptyArena() }
}

/** Targets in force on a local date: the latest entry with from <= date, else the defaults. */
export function questTargetsFor(log: QuestTargetEntry[], date: string): Omit<QuestTargetEntry, 'from'> {
  let best: QuestTargetEntry | null = null
  for (const e of log) if (e.from <= date && (!best || e.from >= best.from)) best = e
  return best ? { pushups: best.pushups, pullups: best.pullups } : DEFAULT_QUEST_TARGETS
}

/** Defensive coercion of a stored jsonb document; never throws. */
export function coerceGameState(raw: unknown): GameState {
  const base = emptyGameState()
  if (!raw || typeof raw !== 'object') return base
  const r = raw as Partial<GameState>
  const arr = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : [])
  const target = (t: unknown, d: QuestTarget): QuestTarget => {
    const o = (t ?? {}) as Partial<QuestTarget>
    const sets = Number.isFinite(o.sets) && (o.sets as number) > 0 ? Math.round(o.sets as number) : d.sets
    const reps = Number.isFinite(o.reps) && (o.reps as number) > 0 ? Math.round(o.reps as number) : d.reps
    return { sets, reps }
  }
  const entry = (e: unknown, from: string): QuestTargetEntry => {
    const o = (e ?? {}) as Partial<QuestTargetEntry>
    return { from: typeof o.from === 'string' ? o.from : from, pushups: target(o.pushups, DEFAULT_QUEST_TARGETS.pushups), pullups: target(o.pullups, DEFAULT_QUEST_TARGETS.pullups) }
  }
  // Older documents stored a single `questTargets`; treat it as in force since the beginning.
  const legacy = (r as { questTargets?: unknown }).questTargets
  const questTargetLog = Array.isArray(r.questTargetLog)
    ? r.questTargetLog.map(e => entry(e, '0000-01-01'))
    : legacy ? [entry(legacy, '0000-01-01')] : []
  const a = (r.arena ?? {}) as Partial<ArenaState>
  const arena: ArenaState = {
    stage: Number.isFinite(a.stage) && (a.stage as number) >= 1 ? Math.floor(a.stage as number) : 1,
    progress: Number.isFinite(a.progress) && (a.progress as number) >= 0 ? Math.floor(a.progress as number) : 0,
    fights: Number.isFinite(a.fights) && (a.fights as number) >= 0 ? Math.floor(a.fights as number) : 0,
    maxStage: Number.isFinite(a.maxStage) && (a.maxStage as number) >= 1 ? Math.floor(a.maxStage as number) : 1,
    claims: arr<ArenaClaim>(a.claims),
  }
  return {
    v: 1,
    items: arr<GearItem>(r.items),
    equipLog: arr<EquipEvent>(r.equipLog),
    opened: r.opened && typeof r.opened === 'object' ? r.opened : {},
    purchases: arr<Purchase>(r.purchases),
    sales: arr<Sale>(r.sales),
    tokenUses: arr<TokenUse>(r.tokenUses),
    shop: r.shop && typeof r.shop === 'object' ? { date: String(r.shop.date), rerolls: Number(r.shop.rerolls) || 0, bought: arr<number>(r.shop.bought) } : null,
    questTargetLog,
    arena,
  }
}

// ---- Engine input (normalized by the data layer from Supabase rows) ----

export interface GameSession {
  id: string
  discipline: string
  date: string
  /** When the session was saved (ISO). Orders events and decides which gear was equipped. */
  at: string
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

export interface GameCardio { sessionId: string; activity: string; durationMinutes: number | null; distanceKm: number | null }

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
