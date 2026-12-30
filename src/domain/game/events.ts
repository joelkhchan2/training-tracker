import { hashString } from './rng'
import {
  emptyGameState,
  type ArenaClaim, type EquipEvent, type GameState, type GearItem, type OpenedChest, type Purchase, type QuestTargetEntry, type Sale, type TokenUse, type TrainingPlan, type Wager,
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
  | { t: 'bonus'; date: string; key: string; at: string; done: boolean }
  /** Starts a new game from a local date: earlier game state is left behind (settings stay). */
  | { t: 'newGame'; start: string }

export interface GameEvent { id: string; at: string; delta: GameDelta }

// ---------------------------------------------------------------- validation
// The log is append-only and cannot be cleaned up by the client, so a single malformed row must
// never break the game: every delta is shape-checked and sanitized here, and rows that fail are
// skipped. Numbers are forced finite and non-negative where negatives make no sense.

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length < 500
const num = (x: unknown, lo = 0, hi = 1e7): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : null)
const RARITY_SET = new Set(['common', 'uncommon', 'rare', 'epic', 'legendary'])
const GEAR_SLOTS = new Set(['head', 'chest', 'hands', 'legs', 'feet', 'trinket'])
const EQUIP_SLOT_SET = new Set(['head', 'chest', 'hands', 'legs', 'feet', 'trinket1', 'trinket2'])
const STATS = new Set(['xp_strength', 'xp_climbing', 'xp_cardio', 'xp_quest', 'xp_all', 'gp', 'luck', 'shop_discount'])
const PURCHASE_KINDS = new Set(['gear', 'reroll_token', 'enchant_scroll', 'streak_freeze', 'chest', 'shop_reroll'])

const isDate = (x: unknown): x is string => isStr(x) && /^\d{4}-\d{2}-\d{2}$/.test(x)

/** Weekdays 0-6, each once, in order; a backup day that is also a training day is no backup. */
export function cleanPlan(x: unknown): TrainingPlan | null {
  if (!isObj(x) || !Array.isArray(x.days)) return null
  const day = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 6
  const days = [...new Set(x.days.filter(day) as number[])].sort((a, b) => a - b)
  return { days, backup: day(x.backup) && !days.includes(x.backup as number) ? x.backup as number : null }
}

function affix(x: unknown): GearItem['affixes'][number] | null {
  if (!isObj(x) || !STATS.has(x.stat as string)) return null
  const value = num(x.value, 0, 1000)
  return value == null ? null : { stat: x.stat as GearItem['affixes'][number]['stat'], value }
}

function cleanItem(x: unknown): GearItem | null {
  if (!isObj(x) || !isStr(x.id) || !GEAR_SLOTS.has(x.slot as string) || !RARITY_SET.has(x.rarity as string) || !Array.isArray(x.affixes)) return null
  const affixes = x.affixes.map(affix)
  if (affixes.some(a => a == null)) return null
  const enchant = x.enchant == null ? undefined : affix(x.enchant) ?? undefined
  const versions = Array.isArray(x.versions)
    ? x.versions.flatMap(v => {
      if (!isObj(v) || !isStr(v.until) || !Array.isArray(v.affixes)) return []
      const va = v.affixes.map(affix)
      if (va.some(a => a == null)) return []
      return [{ until: v.until, affixes: va as GearItem['affixes'], enchant: v.enchant == null ? undefined : affix(v.enchant) ?? undefined }]
    })
    : undefined
  return {
    id: x.id,
    slot: x.slot as GearItem['slot'],
    rarity: x.rarity as GearItem['rarity'],
    name: isStr(x.name) ? x.name : 'Unknown item',
    ilvl: num(x.ilvl, 0, 10_000) ?? 1,
    affixes: affixes as GearItem['affixes'],
    unique: isObj(x.unique) && isStr(x.unique.key) ? { key: x.unique.key, flavor: typeof x.unique.flavor === 'string' ? x.unique.flavor : '' } : undefined,
    enchant,
    enchantCount: num(x.enchantCount, 0, 1e6) ?? 0,
    reforgeCount: num(x.reforgeCount, 0, 1e6) ?? undefined,
    versions,
    source: isStr(x.source) ? x.source : 'unknown',
    acquiredAt: isStr(x.acquiredAt) ? x.acquiredAt : '0000-01-01T00:00:00.000Z',
    soldAt: isStr(x.soldAt) ? x.soldAt : undefined,
  }
}

/** Returns a sanitized delta, or null when the row is unusable. */
export function cleanDelta(d: unknown): GameDelta | null {
  if (!isObj(d)) return null
  switch (d.t) {
    case 'item': { const item = cleanItem(d.item); return item ? { t: 'item', item } : null }
    case 'opened': {
      const o = d.opened
      if (!isStr(d.key) || !isObj(o) || !isStr(o.itemId) || !isStr(o.openedAt) || !RARITY_SET.has(o.rarity as string)) return null
      return { t: 'opened', key: d.key, opened: {
        openedAt: o.openedAt, itemId: o.itemId, rarity: o.rarity as OpenedChest['rarity'],
        natural: num(o.natural, 1, 20) ?? 1, confirm: num(o.confirm, 1, 20), modified: num(o.modified, 1, 20) ?? 1,
        gp: num(o.gp, 0, 1000) ?? 0, rerollTokens: num(o.rerollTokens, 0, 1) ?? 0, enchantScrolls: num(o.enchantScrolls, 0, 1) ?? 0, pity: o.pity === true,
      } }
    }
    case 'equip': {
      const e = d.ev
      if (!isObj(e) || !EQUIP_SLOT_SET.has(e.slot as string) || !isStr(e.at) || !(e.itemId === null || isStr(e.itemId))) return null
      return { t: 'equip', ev: { slot: e.slot as EquipEvent['slot'], itemId: e.itemId as string | null, at: e.at } }
    }
    case 'purchase': {
      const p = d.p
      const cost = isObj(p) ? num(p.cost, 0, 1e6) : null
      if (!isObj(p) || !isStr(p.at) || !PURCHASE_KINDS.has(p.kind as string) || cost == null) return null
      return { t: 'purchase', p: { at: p.at, kind: p.kind as Purchase['kind'], cost, ref: isStr(p.ref) ? p.ref : undefined } }
    }
    case 'sale': {
      const x = d.s
      const gp = isObj(x) ? num(x.gp, 0, 10_000) : null
      if (!isObj(x) || !isStr(x.at) || !isStr(x.itemId) || gp == null) return null
      return { t: 'sale', s: { at: x.at, itemId: x.itemId, gp } }
    }
    case 'tokenUse': {
      const u = d.u
      if (!isObj(u) || !isStr(u.at) || !isStr(u.ref) || (u.kind !== 'reroll' && u.kind !== 'enchant')) return null
      return { t: 'tokenUse', u: { at: u.at, kind: u.kind, ref: u.ref } }
    }
    case 'shop': {
      const x = d.shop
      if (!isObj(x) || !isStr(x.date) || num(x.rerolls, 0, 1e5) == null || !Array.isArray(x.bought)) return null
      return { t: 'shop', shop: { date: x.date, rerolls: x.rerolls as number, bought: x.bought.filter(b => num(b, 0, 100) != null) as number[] } }
    }
    case 'targets': {
      const e = d.entry
      if (!isObj(e) || !isStr(e.from)) return null
      const tgt = (t: unknown) => (isObj(t) && num(t.sets, 1, 20) != null && num(t.reps, 1, 500) != null ? { sets: t.sets as number, reps: t.reps as number } : undefined)
      const entry: QuestTargetEntry = { from: e.from }
      const pu = tgt(e.pushups); if (pu) entry.pushups = pu
      const pl = tgt(e.pullups); if (pl) entry.pullups = pl
      const ws = num(e.weeklySessions, 1, 7); if (ws != null) entry.weeklySessions = ws
      const st = num(e.steps, 1000, 50_000); if (st != null) entry.steps = st
      const plan = cleanPlan(e.plan); if (plan) entry.plan = plan
      if (isDate(e.from) && (e.weekStart === 'monday' || e.weekStart === 'sunday')) entry.weekStart = e.weekStart
      return { t: 'targets', entry }
    }
    case 'arena': {
      const c = d.claim
      if (!isObj(c) || !isStr(c.at)) return null
      const n = (k: string, hi = 1e7) => num(c[k], 0, hi)
      const fights = n('fights', 10_000), fromFight = n('fromFight'), wins = n('wins', 10_000), losses = n('losses', 10_000), gp = n('gp', 1e6)
      const stageBefore = num(c.stageBefore, 1), stageAfter = num(c.stageAfter, 1), progressAfter = n('progressAfter', 100)
      if ([fights, fromFight, wins, losses, gp, stageBefore, stageAfter, progressAfter].some(v => v == null)) return null
      const bosses = Array.isArray(c.bosses) ? c.bosses.filter(b => num(b, 1) != null) as number[] : []
      return { t: 'arena', claim: { at: c.at, fights: fights!, fromFight: fromFight!, wins: wins!, losses: losses!, gp: gp!, stageBefore: stageBefore!, stageAfter: stageAfter!, progressAfter: progressAfter!, bosses, date: isDate(c.date) ? c.date : undefined, hero: isObj(c.hero) ? c.hero as ArenaClaim['hero'] : undefined } }
    }
    case 'bonus': return isDate(d.date) && isStr(d.key) && isStr(d.at) ? { t: 'bonus', date: d.date, key: d.key, at: d.at, done: d.done === true } : null
    case 'newGame': return isDate(d.start) ? { t: 'newGame', start: d.start } : null
    case 'wager': {
      const w = d.wager
      const stake = isObj(w) ? num(w.stake, 1, 1e5) : null
      if (!isObj(w) || !isStr(w.week) || !isStr(w.at) || stake == null) return null
      return { t: 'wager', wager: { week: w.week, stake, at: w.at, date: isStr(w.date) ? w.date : (w.at as string).slice(0, 10) } }
    }
    default: return null
  }
}

/** Pure fold. Events are ordered by (at, id); malformed rows are skipped, never thrown on.
 *  Concurrency rules (two devices writing from the same base):
 *   - opened chests and wagers: first wins (their ids also collide in the database);
 *   - arena claims form a chain: a claim is kept only if it starts where the previous one ended
 *     (fromFight), so the same energy cannot be spent twice;
 *   - shop purchases of the same day/roll are merged (bought slots union);
 *   - the daily bonus quest: last wins, so it can be undone;
 *   - item upserts: last wins (a sold item stays sold). */
export function foldEvents(events: readonly GameEvent[]): GameState {
  const s = emptyGameState()
  const items = new Map<string, GearItem>()
  const sorted = [...events].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  // A "New game" leaves everything before it behind, except settings (goal targets).
  let startIdx = -1
  sorted.forEach((e, i) => { const d = cleanDelta((e as { delta?: unknown }).delta); if (d?.t === 'newGame') { startIdx = i; s.gameStart = d.start } })
  for (const [i, e] of sorted.entries()) {
    const d = cleanDelta((e as { delta?: unknown }).delta)
    if (!d || d.t === 'newGame') continue
    if (i < startIdx && d.t !== 'targets') continue
    switch (d.t) {
      case 'item': {
        const prev = items.get(d.item.id)
        items.set(d.item.id, prev?.soldAt && !d.item.soldAt ? { ...d.item, soldAt: prev.soldAt } : d.item)
        break
      }
      case 'opened': if (!(d.key in s.opened)) s.opened[d.key] = d.opened; break
      case 'equip': s.equipLog.push(d.ev); break
      case 'purchase': s.purchases.push(d.p); break
      case 'sale': if (!s.sales.some(x => x.itemId === d.s.itemId)) s.sales.push(d.s); break
      case 'tokenUse': if (!s.tokenUses.some(x => x.ref === d.u.ref && x.kind === d.u.kind)) s.tokenUses.push(d.u); break
      case 'shop': {
        const cur = s.shop
        s.shop = cur && cur.date === d.shop.date && cur.rerolls === d.shop.rerolls
          ? { ...d.shop, bought: [...new Set([...cur.bought, ...d.shop.bought])].sort((a, b) => a - b) }
          : cur && (cur.date > d.shop.date || (cur.date === d.shop.date && cur.rerolls > d.shop.rerolls)) ? cur : d.shop
        break
      }
      case 'targets': {
        const prev = s.questTargetLog.find(x => x.from === d.entry.from)
        s.questTargetLog = [...s.questTargetLog.filter(x => x.from !== d.entry.from), { ...prev, ...d.entry }]
        break
      }
      case 'arena':
        if (d.claim.fromFight === s.arena.fights) {
          s.arena = { stage: d.claim.stageAfter, progress: d.claim.progressAfter, fights: s.arena.fights + d.claim.fights, maxStage: Math.max(s.arena.maxStage, d.claim.stageAfter), claims: [...s.arena.claims, d.claim] }
        }
        break
      case 'bonus': s.bonus[d.date] = { key: d.key, at: d.at, done: d.done }; break
      case 'wager': if (!s.wagers.some(w => w.week === d.wager.week)) s.wagers.push(d.wager); break
    }
  }
  s.items = [...items.values()]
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
  for (const [date, b] of Object.entries(after.bonus)) if (JSON.stringify(b) !== JSON.stringify(before.bonus[date])) out.push({ t: 'bonus', date, ...b })
  if (after.gameStart && after.gameStart !== before.gameStart) out.push({ t: 'newGame', start: after.gameStart })
  return out
}

/** Event rows for one action. A chest open gets a deterministic id (`open:<chest>`), so a second
 *  device opening the same chest (or buying the same shop item) collides on the primary key and the whole insert is rejected;
 *  everything else is keyed by the action's batch id plus a zero-padded index, so a network retry
 *  of the same batch is rejected as a duplicate instead of applied twice. */
export function eventsForAction(deltas: GameDelta[], at: string, batchId: string, gameStart: string | null = null): GameEvent[] {
  // Namespaced per game (chest keys already are), so a new game started the same day can wager or
  // buy again without colliding with the old game's rows.
  const g = gameStart ? `${gameStart}/` : ''
  return deltas.map((delta, i) => ({
    id: delta.t === 'opened' ? `open:${delta.key}` : delta.t === 'wager' ? `wager:${g}${delta.wager.week}:${delta.wager.date}`
      : delta.t === 'purchase' && delta.p.kind === 'gear' && delta.p.ref ? `buy:${g}${delta.p.ref}` : `${batchId}:${String(i).padStart(3, '0')}`,
    at,
    delta,
  }))
}

/** Stable short id for a batch, from its content (used when no random source is wanted). */
export function batchIdFor(at: string, deltas: GameDelta[]): string {
  return `b${hashString(at + JSON.stringify(deltas)).toString(36)}`
}
