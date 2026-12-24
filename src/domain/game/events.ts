import { hashString } from './rng'
import {
  emptyGameState,
  type ArenaClaim, type EquipEvent, type GameState, type GearItem, type OpenedChest, type Purchase, type QuestTargetEntry, type Sale, type TokenUse, type Wager,
} from './types'

/** The game document is persisted as an append-only event log (game_events), never rewritten.
 *  An action produces a few small deltas; the state is the pure fold of all deltas. Writes stay
 *  O(1) however long the history gets, and the table's RLS allows insert but not update/delete. */
export type GameDelta =
  | { t: 'item'; item: GearItem }
  | { t: 'opened'; key: string; opened: OpenedChest }
  | { t: 'equip'; ev: EquipEvent }
  | { t: 'purchase'; p: Purchase }
  | { t: 'sale'; s: Sale }
  | { t: 'tokenUse'; u: TokenUse }
  | { t: 'shop'; shop: NonNullable<GameState['shop']> }
  | { t: 'targets'; entry: QuestTargetEntry }
  | { t: 'arena'; claim: ArenaClaim }
  | { t: 'wager'; wager: Wager }

export interface GameEvent { id: string; at: string; delta: GameDelta }

const KNOWN = new Set(['item', 'opened', 'equip', 'purchase', 'sale', 'tokenUse', 'shop', 'targets', 'arena', 'wager'])

/** Pure fold. Events are ordered by (at, id); malformed rows are skipped, never thrown on. */
export function foldEvents(events: readonly GameEvent[]): GameState {
  const s = emptyGameState()
  const items = new Map<string, GearItem>()
  const sorted = [...events].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const claims: ArenaClaim[] = []
  for (const e of sorted) {
    const d = e.delta as GameDelta | null
    if (!d || typeof d !== 'object' || !KNOWN.has((d as { t?: string }).t ?? '')) continue
    switch (d.t) {
      case 'item': items.set(d.item.id, d.item); break
      case 'opened': if (!(d.key in s.opened)) s.opened[d.key] = d.opened; break
      case 'equip': s.equipLog.push(d.ev); break
      case 'purchase': s.purchases.push(d.p); break
      case 'sale': s.sales.push(d.s); break
      case 'tokenUse': s.tokenUses.push(d.u); break
      case 'shop': s.shop = d.shop; break
      case 'targets': s.questTargetLog = [...s.questTargetLog.filter(x => x.from !== d.entry.from), d.entry]; break
      case 'arena': claims.push(d.claim); break
      case 'wager': if (!s.wagers.some(w => w.week === d.wager.week)) s.wagers.push(d.wager); break
    }
  }
  s.items = [...items.values()]
  for (const c of claims) {
    s.arena = { stage: c.stageAfter, progress: c.progressAfter, fights: s.arena.fights + c.fights, maxStage: Math.max(s.arena.maxStage, c.stageAfter), claims: [...s.arena.claims, c] }
  }
  return s
}

/** The deltas that turn `before` into `after` (the reducer only appends or replaces by id). */
export function diffState(before: GameState, after: GameState): GameDelta[] {
  const out: GameDelta[] = []
  const prev = new Map(before.items.map(i => [i.id, JSON.stringify(i)]))
  for (const it of after.items) if (prev.get(it.id) !== JSON.stringify(it)) out.push({ t: 'item', item: it })
  for (const [key, opened] of Object.entries(after.opened)) if (!(key in before.opened)) out.push({ t: 'opened', key, opened })
  for (const ev of after.equipLog.slice(before.equipLog.length)) out.push({ t: 'equip', ev })
  for (const p of after.purchases.slice(before.purchases.length)) out.push({ t: 'purchase', p })
  for (const s of after.sales.slice(before.sales.length)) out.push({ t: 'sale', s })
  for (const u of after.tokenUses.slice(before.tokenUses.length)) out.push({ t: 'tokenUse', u })
  if (after.shop && JSON.stringify(after.shop) !== JSON.stringify(before.shop)) out.push({ t: 'shop', shop: after.shop })
  const prevTargets = new Set(before.questTargetLog.map(e => JSON.stringify(e)))
  for (const entry of after.questTargetLog) if (!prevTargets.has(JSON.stringify(entry))) out.push({ t: 'targets', entry })
  for (const claim of after.arena.claims.slice(before.arena.claims.length)) out.push({ t: 'arena', claim })
  for (const wager of after.wagers.slice(before.wagers.length)) out.push({ t: 'wager', wager })
  return out
}

/** Event rows for one action. A chest open gets a deterministic id (`open:<chest>`), so a second
 *  device opening the same chest collides on the primary key and the whole insert is rejected;
 *  everything else is keyed by the action's batch id plus a zero-padded index, so a network retry
 *  of the same batch is rejected as a duplicate instead of applied twice. */
export function eventsForAction(deltas: GameDelta[], at: string, batchId: string): GameEvent[] {
  return deltas.map((delta, i) => ({
    id: delta.t === 'opened' ? `open:${delta.key}` : delta.t === 'wager' ? `wager:${delta.wager.week}` : `${batchId}:${String(i).padStart(3, '0')}`,
    at,
    delta,
  }))
}

/** Stable short id for a batch, from its content (used when no random source is wanted). */
export function batchIdFor(at: string, deltas: GameDelta[]): string {
  return `b${hashString(at + JSON.stringify(deltas)).toString(36)}`
}
