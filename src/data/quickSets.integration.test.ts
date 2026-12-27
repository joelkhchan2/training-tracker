/// <reference types="node" />
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { addQuickSet, removeQuickSet } from './quickSets'

const url = process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321'
const anon = process.env.VITE_SUPABASE_ANON_KEY
const h = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('./supabase', () => ({ getSupabase: () => h.client }))

async function makeUser(email: string) {
  const client: SupabaseClient = createClient(url, anon!, { auth: { storageKey: `sb-test-${email}` } })
  await client.auth.signUp({ email, password: 'passw0rd!' })
  const { data } = await client.auth.signInWithPassword({ email, password: 'passw0rd!' })
  return { client, userId: data.user!.id }
}
const exercise = async (client: SupabaseClient, userId: string | null, name: string) => {
  const { data, error } = await client.from('exercises').insert({ user_id: userId, name, exercise_type: 'weighted' }).select('id').single()
  if (error) throw error
  return data.id as string
}

describe.skipIf(!anon)('quick sets and merging, against a real database', () => {
  it('keeps the day\'s sets in one session, never adds one twice, and removes the empty session', async () => {
    const { client, userId } = await makeUser(`quick_${Date.now()}@test.dev`)
    h.client = client
    const row = await exercise(client, userId, 'Quick Row')
    const at = new Date(2026, 6, 21, 9)
    const set = (id: string) => ({ id, exercise: { exerciseName: 'Quick Row', kind: 'strength' as const, exerciseId: row }, at, weight: 50, reps: 8, durationSeconds: null })
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()]
    await addQuickSet(set(a), userId)
    await addQuickSet(set(a), userId)
    await addQuickSet(set(b), userId)
    const { data: sessions } = await client.from('sessions').select('session_type, date, status, strength_sets(set_number)')
    expect(sessions).toHaveLength(1)
    expect(sessions![0]).toMatchObject({ session_type: 'Quick sets', date: '2026-07-21', status: 'completed' })
    expect(sessions![0].strength_sets.map(s => s.set_number).sort()).toEqual([1, 2])
    await removeQuickSet(a, userId, '2026-07-21')
    expect((await client.from('sessions').select('id')).data).toHaveLength(1)
    await removeQuickSet(b, userId, '2026-07-21')
    expect((await client.from('sessions').select('id')).data).toHaveLength(0)
  })

  it('merge_exercises moves the caller\'s own history only and keeps the best record', async () => {
    const other = await makeUser(`merge_b_${Date.now()}@test.dev`)
    const { client, userId } = await makeUser(`merge_a_${Date.now()}@test.dev`)
    h.client = client
    const from = await exercise(client, userId, 'Old Name')
    const into = await exercise(client, userId, 'New Name')
    await addQuickSet({ id: crypto.randomUUID(), exercise: { exerciseName: 'Old Name', kind: 'strength', exerciseId: from }, at: new Date(2026, 6, 21, 9), weight: 50, reps: 8, durationSeconds: null }, userId)
    const pr = (exercise_id: string, value: number) => ({ user_id: userId, exercise_id, pr_type: 'e1rm', value, date_achieved: '2026-07-21' })
    expect((await client.from('personal_records').insert([pr(from, 80), pr(into, 70)])).error).toBeNull()

    expect((await other.client.rpc('merge_exercises', { p_from: [from], p_into: into })).error).not.toBeNull()
    const { data: moved, error } = await client.rpc('merge_exercises', { p_from: [from], p_into: into })
    expect(error).toBeNull()
    expect(moved).toBe(1)
    expect((await client.from('strength_sets').select('exercise_id')).data).toEqual([{ exercise_id: into }])
    expect((await client.from('personal_records').select('exercise_id, value')).data).toEqual([{ exercise_id: into, value: 80 }])
    expect((await client.from('exercises').select('canonical_id').eq('id', from).single()).data).toEqual({ canonical_id: into })
  })
})
