/** STR / DEX / CON ability scores (3-20 scale, 10 = untested/average), derived only from real
 *  training data. Gear never changes these. */

export interface AbilityScore { score: number; modifier: number; basis: string; tested: boolean }
export interface CharacterStats { str: AbilityScore; dex: AbilityScore; con: AbilityScore; className: string }

// Tested scores never start below the untested 10: logging your first lift, climb or walk can
// only keep or raise a stat, never make the hero weaker.
const TIER_SCORE = [10, 10, 11, 13, 16, 19] // index = tier (0 = below beginner)

function ability(score: number, basis: string, tested: boolean): AbilityScore {
  const s = Math.max(tested ? 10 : 3, Math.min(20, Math.round(score)))
  return { score: s, modifier: Math.floor((s - 10) / 2), basis, tested }
}

export function computeStats(input: { metrics: Record<string, number>; recentCardioMinutes: number; recentStepDays: number; weeklyStreak: number }): CharacterStats {
  const m = input.metrics

  // STR: the better of (a) the average barbell / weighted-pull-up tier and (b) bodyweight strength,
  // so logging body weight or one slow weighted set can never lower a calisthenics athlete's STR.
  const lifts = ['squat', 'bench', 'deadlift', 'ohp', 'wpullup']
  const tierScores = lifts.map(l => m[`tier.${l}`]).filter((t): t is number => !!t).map(t => TIER_SCORE[t] ?? 10)
  const liftScore = tierScores.length > 0 ? tierScores.reduce((a, b) => a + b, 0) / tierScores.length : 0
  const pulls = Math.max(m['set.maxReps.pullups'] ?? 0, m['set.maxReps.chinups'] ?? 0)
  const hasBw = (m['set.maxReps.pushups'] ?? 0) + pulls + (m['set.maxReps.dips'] ?? 0) > 0
  const bwScore = hasBw ? 10 + Math.min(3, (m['set.maxReps.pushups'] ?? 0) / 30) + Math.min(4, pulls / 6) + Math.min(2, (m['set.maxReps.dips'] ?? 0) / 20) : 0
  let str: AbilityScore
  if (liftScore === 0 && !hasBw) str = ability(10, 'untested', false)
  else if (liftScore >= bwScore) str = ability(liftScore, `average of ${tierScores.length} lift tier${tierScores.length === 1 ? '' : 's'}`, true)
  else str = ability(bwScore, 'best push-up, pull-up/chin-up and dip sets', true)

  // DEX: hardest boulder grade sent. V0 = 10, V5 = 13, V10 = 16, V15 = 19.
  const g = m['climb.maxGradePlus1']
  const dex = g ? ability(10 + 0.6 * (g - 1), `hardest send V${g - 1}`, true) : ability(10, 'untested', false)

  // CON: endurance and durability: recent cardio, step days, weekly streak, longest hold.
  const cardio = Math.min(3, input.recentCardioMinutes / 200)
  const steps = Math.min(3, input.recentStepDays / 8)
  const streak = Math.min(2, input.weeklyStreak / 6)
  const longestHold = Math.max(m['hold.max.plank'] ?? 0, m['hold.max.deadhang'] ?? 0, (m['hold.max.lsit'] ?? 0) * 4, (m['hold.max.handstand'] ?? 0) * 2, (m['hold.max.frontlever'] ?? 0) * 6)
  const hold = Math.min(2, longestHold / 120)
  const conTested = cardio + steps + streak + hold > 0
  const con = conTested ? ability(10 + cardio + steps + streak + hold, 'last 30 days of cardio and steps, weekly streak, longest hold', true) : ability(10, 'untested', false)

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
