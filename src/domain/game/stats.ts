/** STR / DEX / CON ability scores (3-20 scale, 10 = untested/average), derived only from real
 *  training data. Gear never changes these. */

export interface AbilityScore { score: number; modifier: number; basis: string; tested: boolean }
export interface CharacterStats { str: AbilityScore; dex: AbilityScore; con: AbilityScore; className: string }

const TIER_SCORE = [7, 8, 10, 12, 15, 18] // index = tier (0 = below beginner)

function ability(score: number, basis: string, tested: boolean): AbilityScore {
  const s = Math.max(3, Math.min(20, Math.round(score)))
  return { score: s, modifier: Math.floor((s - 10) / 2), basis, tested }
}

export function computeStats(input: { metrics: Record<string, number>; recentCardioMinutes: number; recentStepDays: number; weeklyStreak: number }): CharacterStats {
  const m = input.metrics

  // STR: strength-standard tier per main lift, interpolated by bodyweight ratio where possible.
  const lifts = ['squat', 'bench', 'deadlift', 'ohp', 'wpullup']
  const tierScores = lifts.map(l => m[`tier.${l}`]).filter((t): t is number => !!t).map(t => TIER_SCORE[t] ?? 10)
  let str: AbilityScore
  if (tierScores.length > 0) {
    str = ability(tierScores.reduce((a, b) => a + b, 0) / tierScores.length, `average of ${tierScores.length} lift tier${tierScores.length === 1 ? '' : 's'}`, true)
  } else if (m['set.maxReps.pushups'] || m['set.maxReps.pullups']) {
    const pu = Math.min(4, (m['set.maxReps.pushups'] ?? 0) / 15)
    const pl = Math.min(4, (m['set.maxReps.pullups'] ?? 0) / 5)
    str = ability(8 + pu + pl, 'bodyweight reps (log a barbell lift with body weight for a full score)', true)
  } else str = ability(10, 'untested', false)

  // DEX: hardest boulder grade sent. V0 = 8, V5 = 13, V10 = 18, V12+ = 20.
  const g = m['climb.maxGradePlus1']
  const dex = g ? ability(8 + (g - 1), `hardest send V${g - 1}`, true) : ability(10, 'untested', false)

  // CON: endurance and durability: recent cardio, step days, weekly streak, longest hold.
  const cardio = Math.min(4, input.recentCardioMinutes / 150)
  const steps = Math.min(4, input.recentStepDays / 7)
  const streak = Math.min(3, input.weeklyStreak / 4)
  const hold = Math.min(2, Math.max(m['hold.max.plank'] ?? 0, m['hold.max.deadhang'] ?? 0) / 90)
  const conTested = cardio + steps + streak + hold > 0
  const con = conTested ? ability(8 + cardio + steps + streak + hold, 'last 30 days of cardio and steps, weekly streak, longest hold', true) : ability(10, 'untested', false)

  return { str, dex, con, className: className(str, dex, con) }
}

function className(str: AbilityScore, dex: AbilityScore, con: AbilityScore): string {
  const ranked = [
    { k: 'STR', s: str.score, t: str.tested },
    { k: 'DEX', s: dex.score, t: dex.tested },
    { k: 'CON', s: con.score, t: con.tested },
  ].filter(x => x.t).sort((a, b) => b.s - a.s)
  if (ranked.length === 0) return 'Commoner'
  const [a, b] = ranked
  const single: Record<string, string> = { STR: 'Fighter', DEX: 'Monk', CON: 'Ranger' }
  if (ranked.length >= 3 && ranked[0].s - ranked[2].s <= 1) return 'Adventurer'
  if (b && a.s - b.s <= 1) {
    const pair = [a.k, b.k].sort().join('+')
    return ({ 'DEX+STR': 'Fighter/Monk', 'CON+STR': 'Paladin', 'CON+DEX': 'Rogue' } as Record<string, string>)[pair] ?? single[a.k]
  }
  return single[a.k]
}
