import { isBossStage, monsterFor, type GameSnapshot } from '../../domain/game'

/** The one thing worth aiming for next, for the Home card: nearest and most time-bound first. */
export function nextUp(s: GameSnapshot): { text: string; urgent: boolean } | null {
  const w = s.weeklyStreak
  const n = (k: number) => `${k} more session${k === 1 ? '' : 's'}`
  if (w.repairable) return { text: `${n(Math.max(1, w.repairable.sessionsNeeded - w.thisWeekSessions))} this week to restore your ${w.repairable.streak}-week streak.`, urgent: true }
  const left = w.goal - w.thisWeekSessions
  if (left > 0 && left <= 2) {
    const wager = s.wager?.status === 'open' ? ` and wins your wager (${s.wager.payout} GP)` : ''
    return { text: `${n(left)} hit${left === 1 ? 's' : ''} this week's goal${wager}.`, urgent: false }
  }
  if (s.arena.energy > 0 && isBossStage(s.arena.stage)) return { text: `${monsterFor(s.arena.stage).name} is waiting: beat the boss for a chest.`, urgent: false }
  const goal = s.nextGoals[0]
  if (goal) return { text: `${goal.def.name}, ${Math.floor((goal.value / goal.def.threshold) * 100)}% there. ${goal.def.desc}`, urgent: false }
  return left > 0 ? { text: `${n(left)} to hit this week's goal.`, urgent: false } : null
}
