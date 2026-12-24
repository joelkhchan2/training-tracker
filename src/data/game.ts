import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  applyGameAction, coerceGameState, computeGame, emptyGameState,
  type DailyQuestKey, type GameAction, type GameInput, type GameSnapshot, type GameState,
} from '../domain/game'
import { getSupabase } from './supabase'

/** Everything the game engine needs except the clock. */
export type GameData = Omit<GameInput, 'today' | 'now'> & {
  version: number | null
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
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const PAGE = 1000

/** PostgREST caps a response at max-rows (1000 by default on Supabase), so read in pages. */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1)
    if (error) throw error
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
}

/** Event time for a session: its start time when that falls on the logged date, else noon of
 *  the logged date (imported rows carry the import time, which would scramble the order). */
export function sessionEventTime(date: string, startTime: string | null): string {
  return startTime && startTime.slice(0, 10) === date ? startTime : `${date}T12:00:00.000Z`
}

export async function fetchGameData(userId: string): Promise<GameData> {
  const sb = getSupabase()
  const [sessions, sets, climbs, cardio, prs, checkins, quests, stateRes] = await Promise.all([
    fetchAll<{ id: string; discipline: string; date: string; start_time: string | null; session_type: string | null; body_weight: number | null; duration_minutes: number | null }>(
      (f, t) => sb.from('sessions').select('id, discipline, date, start_time, session_type, body_weight, duration_minutes').eq('user_id', userId).order('date').order('id').range(f, t)),
    fetchAll<{ session_id: string; weight: number | null; reps: number | null; duration_seconds: number | null; is_warmup: boolean; exercises: { name: string } | null }>(
      (f, t) => sb.from('strength_sets').select('session_id, weight, reps, duration_seconds, is_warmup, exercises(name)').eq('user_id', userId).order('id').range(f, t)),
    fetchAll<{ session_id: string; grade: string; count: number; attempts: number | null; repeat_count: number | null; repeat_attempts: number | null }>(
      (f, t) => sb.from('climbing_sends').select('session_id, grade, count, attempts, repeat_count, repeat_attempts').eq('user_id', userId).order('id').range(f, t)),
    fetchAll<{ session_id: string; activity: string; duration_minutes: number | null; distance_km: number | null }>(
      (f, t) => sb.from('cardio_activities').select('session_id, activity, duration_minutes, distance_km').eq('user_id', userId).order('id').range(f, t)),
    fetchAll<{ pr_type: string; value: number; weight: number | null; reps: number | null; date_achieved: string; exercises: { name: string } | null }>(
      (f, t) => sb.from('personal_records').select('pr_type, value, weight, reps, date_achieved, exercises(name)').eq('user_id', userId).in('pr_type', ['e1rm', 'max_v_grade']).order('id').range(f, t)),
    fetchAll<{ date: string; steps: number | null; body_weight: number | null }>(
      (f, t) => sb.from('daily_checkins').select('date, steps, body_weight').eq('user_id', userId).order('date').range(f, t)),
    fetchAll<{ quest_date: string; quest_key: string; completed_at: string }>(
      (f, t) => sb.from('game_quest_completions').select('quest_date, quest_key, completed_at').eq('user_id', userId).order('quest_date').order('quest_key').range(f, t))
      .catch((e: unknown) => { if (isMissingTable(e)) return null; throw e }),
    sb.from('game_state').select('state, version').eq('user_id', userId).maybeSingle(),
  ])
  let gameTablesMissing = quests === null
  if (stateRes.error) {
    if (isMissingTable(stateRes.error)) gameTablesMissing = true
    else throw stateRes.error
  }
  const row = (stateRes.error ? null : stateRes.data) as { state: unknown; version: number } | null

  return {
    userId,
    sessions: sessions.map(s => ({
      id: s.id, discipline: s.discipline, date: s.date, at: sessionEventTime(s.date, s.start_time),
      sessionType: s.session_type, bodyWeight: s.body_weight == null ? null : Number(s.body_weight), durationMinutes: s.duration_minutes,
    })),
    sets: sets.map(x => ({
      sessionId: x.session_id, exerciseName: x.exercises?.name ?? 'Exercise',
      weight: x.weight == null ? null : Number(x.weight), reps: x.reps, durationSeconds: x.duration_seconds, isWarmup: x.is_warmup,
    })),
    climbs: climbs.map(c => ({ sessionId: c.session_id, grade: c.grade, count: c.count, attempts: c.attempts ?? c.count, repeatCount: c.repeat_count, repeatAttempts: c.repeat_attempts })),
    cardio: cardio.map(c => ({ sessionId: c.session_id, activity: c.activity, durationMinutes: c.duration_minutes, distanceKm: c.distance_km == null ? null : Number(c.distance_km) })),
    seededPrs: prs.map(p => ({
      exerciseName: p.exercises?.name ?? 'Exercise', kind: p.pr_type === 'max_v_grade' ? 'max_v_grade' as const : 'e1rm' as const,
      value: Number(p.value), weight: p.weight == null ? null : Number(p.weight), reps: p.reps, date: p.date_achieved.slice(0, 10),
    })),
    checkins: checkins.map(c => ({ date: c.date, steps: c.steps, bodyWeight: c.body_weight == null ? null : Number(c.body_weight) })),
    questCompletions: (quests ?? []).map(q => ({ date: q.quest_date, questKey: q.quest_key, at: q.completed_at })),
    state: row ? coerceGameState(row.state) : emptyGameState(),
    version: row ? row.version : null,
    gameTablesMissing,
  }
}

export function useGameData(userId: string | undefined) {
  // History changes invalidate ['game'] explicitly (workout/climb/cardio saves, deletes), so a
  // short stale window just avoids eight reads on every window focus.
  return useQuery({ queryKey: ['game', userId], enabled: !!userId, staleTime: 60_000, queryFn: () => fetchGameData(userId as string) })
}

export function snapshotFor(data: GameData, now = new Date()): GameSnapshot {
  return computeGame({ ...data, today: todayLocal(now), now: now.toISOString() })
}

/** The derived game snapshot for the signed-in user (recomputed when the data changes). */
export function useGame(userId: string | undefined) {
  const q = useGameData(userId)
  const snapshot = useMemo(() => (q.data ? snapshotFor(q.data) : null), [q.data])
  return { ...q, snapshot }
}

export class GameConflictError extends Error {}

/** Writes the game document with optimistic concurrency. Returns the new version. */
async function writeState(userId: string, state: GameState, version: number | null): Promise<number> {
  const sb = getSupabase()
  if (version == null) {
    const { error } = await sb.from('game_state').insert({ user_id: userId, state, version: 1 })
    if (error) {
      if ((error as { code?: string }).code === '23505') throw new GameConflictError('conflict')
      throw error
    }
    return 1
  }
  const { data, error } = await sb.from('game_state').update({ state, version: version + 1 })
    .eq('user_id', userId).eq('version', version).select('version')
  if (error) throw error
  if (!data || data.length === 0) throw new GameConflictError('conflict')
  return version + 1
}

/** Applies a game action against the freshest stored document, retrying on a version conflict
 *  (another device wrote in between). Throws GameActionError for an invalid action. */
export function useGameAction(userId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation<{ before: GameState; after: GameState }, Error, GameAction>({
    mutationFn: async (action) => {
      if (!userId) throw new Error('Not signed in')
      for (let attempt = 0; attempt < 3; attempt++) {
        const cached = queryClient.getQueryData<GameData>(['game', userId]) ?? await fetchGameData(userId)
        if (cached.gameTablesMissing) throw new Error('The game is not set up on the server yet (migration 0020).')
        const { data: row, error } = await getSupabase().from('game_state').select('state, version').eq('user_id', userId).maybeSingle()
        if (error) throw error
        const fresh: GameData = { ...cached, gameTablesMissing: false, state: row ? coerceGameState(row.state) : emptyGameState(), version: row ? (row as { version: number }).version : null }
        const now = new Date()
        const snapshot = snapshotFor(fresh, now)
        const after = applyGameAction(fresh.state, action, { userId, now: now.toISOString(), today: todayLocal(now), snapshot })
        try {
          const version = await writeState(userId, after, fresh.version)
          queryClient.setQueryData<GameData>(['game', userId], { ...fresh, state: after, version })
          return { before: fresh.state, after }
        } catch (e) {
          if (e instanceof GameConflictError && attempt < 2) continue
          throw e
        }
      }
      throw new Error('Could not save: please try again.')
    },
  })
}

/** Marks a daily quest done or not done for today (local date). */
export function useToggleQuest(userId: string | undefined) {
  const queryClient = useQueryClient()
  return useMutation<void, Error, { key: DailyQuestKey; done: boolean }>({
    mutationFn: async ({ key, done }) => {
      if (!userId) throw new Error('Not signed in')
      if (queryClient.getQueryData<GameData>(['game', userId])?.gameTablesMissing) throw new Error('The game is not set up on the server yet (migration 0020).')
      const sb = getSupabase()
      const date = todayLocal()
      const { error } = done
        ? await sb.from('game_quest_completions').upsert({ user_id: userId, quest_date: date, quest_key: key }, { onConflict: 'user_id,quest_date,quest_key', ignoreDuplicates: true })
        : await sb.from('game_quest_completions').delete().eq('user_id', userId).eq('quest_date', date).eq('quest_key', key)
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['game', userId] }),
  })
}
