import { PLAN_NAMES, dayStatus, type GameSnapshot, type TrainingWeek } from '../../domain/game'

/** The line under the week: what today is, from the plan and the log. */
export function weekText(s: Pick<GameSnapshot, 'trainingWeek' | 'weeklyStreak'>, today: string): string {
  const d = dayStatus(s.trainingWeek, today)
  const day = (i: number) => PLAN_NAMES[i]
  const goalDone = s.weeklyStreak.thisWeekSessions >= s.weeklyStreak.goal
  const next = 'next' in d && d.next !== null ? ` Next planned: ${day(d.next)}.` : ''
  switch (d.kind) {
    case 'trained': return `${goalDone ? "Done for today, and this week's goal is met." : 'Done for today.'}${next}`
    case 'planned': return 'Planned for today.'
    case 'missed': {
      if (goalDone) return `This week's goal is met.${next}`
      const todayIndex = s.trainingWeek.days.findIndex(x => x.date === today)
      if (d.backup === todayIndex) return `${day(d.day)} did not happen, and today is your backup day.`
      return `${day(d.day)} did not happen. Today works just as well${d.backup !== null ? `, or use your backup day, ${day(d.backup)}` : ''}.`
    }
    case 'rest': return `${goalDone ? "This week's goal is met." : 'Rest day.'}${next}`
    case 'noPlan': return "Pick the days you'll train."
  }
}

/** How often recent weeks reached the goal, or null before there is a finished week. */
export function goalRate(recent: TrainingWeek['recent']): string | null {
  if (recent.length === 0) return null
  const met = recent.filter(w => w.sessions >= w.goal).length
  return recent.length === 1 ? (met ? 'Last week reached the goal.' : 'Last week was short of the goal.') : `${met} of the last ${recent.length} weeks reached the goal.`
}

/** How the picked days compare with the goal: one more than the goal leaves room for a miss. */
export function planFit(days: number, goal: number): string {
  if (days === 0) return 'No plan: any day counts.'
  if (days < goal) return `Your goal is ${goal} sessions, so ${goal - days} more day${goal - days === 1 ? '' : 's'} would cover it.`
  if (days === goal) return `${days} day${days === 1 ? '' : 's'} for a goal of ${goal}. A backup day covers a miss.`
  return `${days} days for a goal of ${goal}: ${days - goal} can slip.`
}
