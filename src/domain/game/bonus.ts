import { daysBetween } from './dates'
import { seededRng } from './rng'

/** One small extra quest a day: recovery and getting ready, things worth doing on a rest day too, and
 *  never more training. It is an extra, so it is not part of the daily clear and missing it costs
 *  nothing. What was done is stored with its key, so the pool can change without touching the past;
 *  never remove a key. */
export const BONUS_QUESTS = [
  { key: 'b_mobility', label: '10 minutes of mobility', hint: 'Hips, shoulders and upper back' },
  { key: 'b_walk', label: 'A 20-minute walk outside', hint: 'Easy pace' },
  { key: 'b_sleep', label: '7 hours of sleep or more', hint: 'Last night counts' },
  { key: 'b_forearm', label: '5 minutes of wrist and finger care', hint: 'Finger extensions and easy stretches' },
  { key: 'b_protein', label: 'Protein with every meal', hint: 'Tap it at the end of the day' },
  { key: 'b_pack', label: 'Pack your bag for the next session', hint: 'One step less on the day itself' },
  { key: 'b_stretch', label: '5 minutes of stretching before bed', hint: 'Hold each stretch for about 30 seconds' },
  { key: 'b_water', label: 'Water with every meal', hint: 'Tap it at the end of the day' },
  { key: 'b_breath', label: '5 minutes of slow breathing', hint: 'About six breaths a minute' },
  { key: 'b_aim', label: 'Pick one thing to beat next session', hint: 'Open Progress and choose a lift or a grade' },
] as const

export type BonusQuestKey = (typeof BONUS_QUESTS)[number]['key']
export const bonusQuestDef = (key: string) => BONUS_QUESTS.find(b => b.key === key) ?? null

/** The bonus quest offered on a date: the whole pool once per round, in a new order each round. */
export function bonusQuestFor(userId: string, date: string): (typeof BONUS_QUESTS)[number] {
  const n = BONUS_QUESTS.length
  const day = daysBetween('1970-01-01', date)
  const round = Math.floor(day / n)
  const order = (r: number) => BONUS_QUESTS.map(b => ({ b, k: seededRng(`${userId}:bonus:${r}:${b.key}`)() })).sort((x, y) => x.k - y.k).map(x => x.b)
  const o = order(round)
  // Not the same one two days running across rounds.
  if (o[0].key === order(round - 1)[n - 1].key) [o[0], o[1]] = [o[1], o[0]]
  return o[day - round * n]
}
