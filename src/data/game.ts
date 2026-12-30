import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  applyGameAction, computeGame, diffState, eventsForAction, foldEvents,
  type DailyQuestKey, type GameAction, type GameEvent, type GameInput, type GameSnapshot, type GameState,
} from '../domain/game'
import { localDateString } from '../domain'
import { useToday } from '../lib/useToday'
import { getSupabase } from './supabase'
import { fetchAll } from './fetchAll'

export { fetchAll }

/** Everything the game engine needs except the clock. */
export type GameData = Omit<GameInput, 'today' | 'now'> & {
  /** Raw event log the state was folded from (appended to locally after a write). */
  events: GameEvent[]
  /** Server created_at of the newest event read, for incremental refresh. */
  eventsCursor: string | null
  /** True when migration 0020 (game tables) is not applied yet: the game still computes from
   *  history, but nothing can be saved. */
  gameTablesMissing: boolean
}

/** PostgREST / Postgres codes for a table that does not exist. */
export function isMissingTable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === '42P01' || code === 'PGRST205'
}

export function todayLocal(d = new Date()): string {
  return localDateString(d)
}

/** Event time for a session: its real start time when that is plausibly the logged local date in
 *  some time zone (within 36 h of that date's UTC midnight: covers UTC-12 to UTC+14), else noon of
 *  the logged date (imported rows carry the import time, which would scramble the order). */
export function sessionEventTime(date: string, startTime: string | null): string {
  if (!startTime) return `${date}T12:00:00.000Z`
  const t = Date.parse(startTime)
  const mid = Date.parse(`${date}T00:00:00.000Z`)
  return Number.isFinite(t) && t >= mid - 14 * 3_600_000 && t <= mid + 36 * 3_600_000 ? new Date(t).toISOString() : `${date}T12:00:00.000Z`
}

const exact = { count: 'exact' as const }

export async function fetchGameData(userId: string): Promise<GameData> {
  const sb = getSupabase()
  const missingOk = <T>(p: Promise<T[]>) => p.catch((e: unknown) => { if (isMissingTable(e)) return null; throw e })
  const [sessions, sets, climbs, cardio, prs, checkins, quests, events] = await Promise.all([
    fetchAll<{ id: string; discipline: string; date: string; start_time: string | null; created_at: string | null; session_type: string | null; body_weight: number | null; duration_minutes: number | null }>(
      (f, t) => sb.from('sessions').select('id, discipline, date, start_time, created_at, session_type, body_weight, duration_minutes', exact).eq('user_id', userId).order('date').order('id').range(f, t)),
    fetchAll<{ session_id: string; weight: number | null; reps: number | null; duration_seconds: number | null; is_warmup: boolean; exercises: { name: string } | null }>(
      (f, t) => sb.from('strength_sets').select('session_id, weight, reps, duration_seconds, is_warmup, exercises(name)', exact).eq('user_id', userId).order('id').range(f, t)),
    fetchAll<{ session_id: string; grade: string; count: number; attempts: number | null; repeat_count: number | null; repeat_attempts: number | null }>(
      (f, t) => sb.from('climbing_sends').select('session_id, grade, count, attempts, repeat_count, repeat_attempts', exact).eq('user_id', userId).order('id').range(f, t)),
    fetchAll<{ session_id: string; activity: string; duration_minutes: number | null; duration_seconds: number | null; distance_km: number | null }>(
      (f, t) => sb.from('cardio_activities').select('session_id, activity, duration_minutes, duration_seconds, distance_km', exact).eq('user_id', userId).order('id').range(f, t)),
    fetchAll<{ pr_type: string; value: number; previous_value: number | null; session_id: string | null; weight: number | null; reps: number | null; date_achieved: string; exercises: { name: string } | null }>(
      (f, t) => sb.from('personal_records').select('pr_type, value, previous_value, session_id, weight, reps, date_achieved, exercises(name)', exact).eq('user_id', userId).in('pr_type', ['e1rm', 'max_v_grade']).order('id').range(f, t)),
    fetchAll<{ date: string; steps: number | null; body_weight: number | null }>(
      (f, t) => sb.from('daily_checkins').select('date, steps, body_weight', exact).eq('user_id', userId).order('date').range(f, t)),
    missingOk(fetchAll<{ quest_date: string; quest_key: string; completed_at: string }>(
      (f, t) => sb.from('game_quest_completions').select('quest_date, quest_key, completed_at', exact).eq('user_id', userId).order('quest_date').order('quest_key').range(f, t))),
    missingOk(fetchEvents(userId, null)),
  ])
  const gameEvents: GameEvent[] = (events ?? []).map(e => ({ id: e.id, at: e.at, delta: e.delta }))

  return {
    userId,
    sessions: sessions.map(s => ({
      id: s.id, discipline: s.discipline, date: s.date, at: sessionEventTime(s.date, s.start_time), savedAt: s.created_at ? new Date(s.created_at).toISOString() : undefined,
      sessionType: s.session_type, bodyWeight: s.body_weight == null ? null : Number(s.body_weight), durationMinutes: s.duration_minutes,
    })),
    sets: sets.map(x => ({
      sessionId: x.session_id, exerciseName: x.exercises?.name ?? 'Exercise',
      weight: x.weight == null ? null : Number(x.weight), reps: x.reps, durationSeconds: x.duration_seconds, isWarmup: x.is_warmup,
    })),
    climbs: climbs.map(c => ({ sessionId: c.session_id, grade: c.grade, count: c.count, attempts: c.attempts ?? c.count, repeatCount: c.repeat_count, repeatAttempts: c.repeat_attempts })),
    cardio: cardio.map(c => ({ sessionId: c.session_id, activity: c.activity, durationMinutes: c.duration_minutes, durationSeconds: c.duration_seconds, distanceKm: c.distance_km == null ? null : Number(c.distance_km) })),
    // The climbing record row is written by the save itself, so seeding its value would make every
    // new grade a tie with itself and never a PR. While its session exists, history already shows
    // that send: seed only what the record was before.
    seededPrs: prs.flatMap(p => (p.pr_type === 'max_v_grade' && p.session_id ? (p.previous_value == null ? [] : [{ ...p, value: p.previous_value }]) : [p])).map(p => ({
      exerciseName: p.exercises?.name ?? 'Exercise', kind: p.pr_type === 'max_v_grade' ? 'max_v_grade' as const : 'e1rm' as const,
      value: Number(p.value), weight: p.weight == null ? null : Number(p.weight), reps: p.reps, date: p.date_achieved.slice(0, 10),
    })),
    checkins: checkins.map(c => ({ date: c.date, steps: c.steps, bodyWeight: c.body_weight == null ? null : Number(c.body_weight) })),
    questCompletions: (quests ?? []).map(q => ({ date: q.quest_date, questKey: q.quest_key, at: q.completed_at })),
    events: gameEvents,
    eventsCursor: maxCreated(events ?? [], null),
    state: foldEvents(gameEvents),
    gameTablesMissing: quests === null || events === null,
  }
}

type EventRow = { id: string; at: string; delta: GameEvent['delta']; created_at: string }

/** Event rows, all of them or only those the server created after `since`. */
function fetchEvents(userId: string, since: string | null): Promise<EventRow[]> {
  const sb = getSupabase()
  return fetchAll<EventRow>((f, t) => {
    let q = sb.from('game_events').select('id, at, delta, created_at', exact).eq('user_id', userId)
    if (since) q = q.gt('created_at', since)
    return q.order('created_at').order('id').range(f, t)
  })
}

function maxCreated(rows: { created_at: string }[], prev: string | null): string | null {
  return rows.reduce<string | null>((m, r) => (m == null || r.created_at > m ? r.created_at : m), prev)
}

export function useGameData(userId: string | undefined) {
  // History changes invalidate ['game'] explicitly (workout/climb/cardio saves, deletes), so a
  // short stale window just avoids eight reads on every window focus.
  return useQuery({ queryKey: ['game', userId], enabled: !!userId, staleTime: 60_000, queryFn: () => fetchGameData(userId as string) })
}

/** `now`, but never before the last logged event: with a device clock that was set back, later
 *  actions would otherwise sort before earlier ones and be ignored by the fold. */
export function eventTime(events: readonly GameEvent[], now = new Date()): string {
  const last = events.reduce((m, e) => (e.at > m ? e.at : m), '')
  const iso = now.toISOString()
  return iso > last || Number.isNaN(Date.parse(last)) ? iso : new Date(Date.parse(last) + 1).toISOString()
}

export function snapshotFor(data: GameData, now = new Date(), today = todayLocal(now)): GameSnapshot {
  return computeGame({ ...data, today, now: eventTime(data.events, now) })
}

/** The derived game snapshot for the signed-in user (recomputed when the data changes). */
export function useGame(userId: string | undefined) {
  const q = useGameData(userId)
  // `today` is a dependency: an app left open overnight must roll over to the new day's quests
  // even when no data changed.
  const today = useToday()
  // Energy comes back with time, so the snapshot is also worked out again when the next one is due (on
  // a phone that slept through it: when the app is opened again).
  const [refills, setRefills] = useState(0)
  const snapshot = useMemo(() => (q.data && refills >= 0 ? snapshotFor(q.data, new Date(), today) : null), [q.data, today, refills])
  const due = snapshot?.arena.nextEnergyAt ?? null
  useEffect(() => {
    if (!due) return
    const left = Date.parse(due) - Date.now()
    const check = () => { if (Date.now() >= Date.parse(due)) setRefills(n => n + 1) }
    const t = setTimeout(check, Math.max(1000, left + 500))
    document.addEventListener('visibilitychange', check)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', check) }
  }, [due])
  return { ...q, snapshot }
}

function assertOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('You are offline. Try again when you have signal.')
}

const NOT_SET_UP = 'The game is not set up on the server yet (migration 0020).'

/** Applies a game action: re-reads the event log (so another device's writes are seen), runs the
 *  pure reducer, and inserts the resulting deltas as ONE multi-row insert, which is atomic. A
 *  primary-key collision (a retry, or a chest already opened elsewhere) rejects the whole batch;
 *  the cache is refreshed and the user is told. Throws GameActionError for an invalid action. */
export function useGameAction(userId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation<{ before: GameState; after: GameState }, Error, GameAction>({
    // Fail at once when offline: a game action depends on the moment (shop, energy), so queuing it
    // to run hours later would do something else than what was tapped.
    networkMode: 'always',
    mutationFn: async (action) => {
      if (!userId) throw new Error('Not signed in')
      assertOnline()
      const cached = queryClient.getQueryData<GameData>(['game', userId]) ?? await fetchGameData(userId)
      if (cached.gameTablesMissing) throw new Error(NOT_SET_UP)
      const sb = getSupabase()
      // Only rows written since our last read (by another device), not the whole log. The cursor
      // is backed off 5 minutes so a row that committed late with an earlier created_at is still
      // seen; ids are unique, so merging is a set union.
      const since = cached.eventsCursor ? new Date(Date.parse(cached.eventsCursor) - 5 * 60_000).toISOString() : null
      const newer = await fetchEvents(userId, since)
      const known = new Set(cached.events.map(e => e.id))
      const latest = [...cached.events, ...newer.filter(r => !known.has(r.id)).map(r => ({ id: r.id, at: r.at, delta: r.delta }))]
      const fresh: GameData = { ...cached, events: latest, eventsCursor: maxCreated(newer, cached.eventsCursor), state: foldEvents(latest) }
      // Cache what was just read before running the action: if it is rejected because another device
      // got there first, the screen must stop offering it.
      queryClient.setQueryData<GameData>(['game', userId], fresh)
      const now = new Date()
      const at = eventTime(latest, now)
      const snapshot = snapshotFor(fresh, now)
      const after = applyGameAction(fresh.state, action, { userId, now: at, today: todayLocal(now), snapshot })
      const deltas = diffState(fresh.state, after)
      if (deltas.length === 0) return { before: fresh.state, after }
      const rows = eventsForAction(deltas, at, crypto.randomUUID(), after.gameStart)
      const { error } = await sb.from('game_events').insert(rows.map(r => ({ user_id: userId, ...r })))
      // Our own rows are already merged below; the cursor is left as is, so the next incremental
      // read re-reads them by created_at and drops them as known ids.
      if (error) {
        if ((error as { code?: string }).code === '23505') {
          await queryClient.invalidateQueries({ queryKey: ['game', userId] })
          throw new Error('That was already done (maybe on another device). Refreshed.')
        }
        throw error
      }
      const events = [...latest, ...rows]
      const state = foldEvents(events)
      queryClient.setQueryData<GameData>(['game', userId], { ...fresh, events, state })
      return { before: fresh.state, after: state }
    },
  })
}

/** Marks a daily quest done or not done for `date`: the day shown on the card that was tapped. */
export function useToggleQuest(userId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, { key: DailyQuestKey; done: boolean; date: string }>({
    networkMode: 'always',
    mutationFn: async ({ key, done, date }) => {
      if (!userId) throw new Error('Not signed in')
      assertOnline()
      if (queryClient.getQueryData<GameData>(['game', userId])?.gameTablesMissing) throw new Error(NOT_SET_UP)
      const sb = getSupabase()
      const { error } = done
        ? await sb.from('game_quest_completions').upsert({ user_id: userId, quest_date: date, quest_key: key }, { onConflict: 'user_id,quest_date,quest_key', ignoreDuplicates: true })
        : await sb.from('game_quest_completions').delete().eq('user_id', userId).eq('quest_date', date).eq('quest_key', key)
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['game', userId] }),
  })
}
