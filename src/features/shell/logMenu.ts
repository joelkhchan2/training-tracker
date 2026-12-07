import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../lib/useAuth'
import { useProfile } from '../../data/profile'
import { useSessionStore } from '../workout/sessionStore'
import { HOME_WORKOUT, HOME_WORKOUT_SESSION_TYPE } from '../../domain'
import type { Discipline } from '../../domain'

/** Shared "start/resume a session" actions behind the "+ Log" entry points (the Home-screen
 *  FAB in AppLayout, and the in-session "+ Log" buttons on the full-screen Workout/Climbing/
 *  Cardio pages) — one place for the enabled-disciplines gating and the ad-hoc-vs-resume
 *  strength logic, so every entry point behaves identically. */
export function useLogMenuActions() {
  const nav = useNavigate()
  const { user } = useAuth()
  const { data: profile } = useProfile(user?.id)

  const cardioEnabled = (profile?.enabled_disciplines ?? []).includes('cardio')
  const climbingEnabled = (profile?.enabled_disciplines ?? []).includes('climbing')

  /** Starts a blank, off-program strength session and jumps straight into it. If a workout is
   *  already in progress (started here or from today's prescription) we don't wipe it — just
   *  go there, so entered-but-unsaved data is never silently discarded. */
  function startStrength() {
    const store = useSessionStore.getState()
    if (store.status === 'active' && store.exercises.length > 0) {
      // Already on /workout (in-session "+ Log" button) this is a no-op nav, which is fine —
      // from Home it routes there so Home owns the resume/start-new choice without wiping.
      nav('/')
      return
    }
    store.startAdHoc({ clientId: crypto.randomUUID(), startedAt: new Date().toISOString() })
    nav('/workout')
  }

  /** Starts the home (bands + pull-up bar) session from its template: an off-program strength
   *  session saved as 'Home workout'. Same never-wipe rule as `startStrength` — it shares the one
   *  strength session store, so an in-progress workout is resumed, not replaced. */
  function startHome() {
    const store = useSessionStore.getState()
    if (store.status === 'active' && store.exercises.length > 0) {
      nav('/')
      return
    }
    store.startTemplate({
      clientId: crypto.randomUUID(),
      startedAt: new Date().toISOString(),
      sessionType: HOME_WORKOUT_SESSION_TYPE,
      exercises: HOME_WORKOUT,
    })
    nav('/workout')
  }

  return {
    cardioEnabled,
    climbingEnabled,
    startStrength,
    startHome,
    goCardio: () => nav('/cardio/new'),
    goClimbing: () => nav('/climbing/new'),
  }
}

export interface LogMenuOption {
  /** Unique per option (the React key) — two options can share a discipline (Strength and Home
   *  workout are both strength sessions). */
  id: string
  discipline: Discipline
  label: string
  onSelect: () => void
}

/** Builds the list of "+ Log" options available right now, minus `exclude` (the discipline(s)
 *  already reachable another way on the current screen — e.g. the one already being logged
 *  here, or one with its own inline "+ Add exercise" affordance on this page already). */
export function useLogMenuOptions(exclude?: Discipline | Discipline[]): LogMenuOption[] {
  const { cardioEnabled, climbingEnabled, startStrength, startHome, goCardio, goClimbing } = useLogMenuActions()
  const excluded = new Set(exclude == null ? [] : Array.isArray(exclude) ? exclude : [exclude])
  const options: LogMenuOption[] = []
  // Home workout shares the strength session store, so it is excluded together with strength.
  if (!excluded.has('strength')) {
    options.push({ id: 'strength', discipline: 'strength', label: 'Strength workout', onSelect: startStrength })
    options.push({ id: 'home', discipline: 'strength', label: 'Home workout', onSelect: startHome })
  }
  if (!excluded.has('cardio') && cardioEnabled) options.push({ id: 'cardio', discipline: 'cardio', label: 'Cardio', onSelect: goCardio })
  if (!excluded.has('climbing') && climbingEnabled) options.push({ id: 'climbing', discipline: 'climbing', label: 'Climbing', onSelect: goClimbing })
  return options
}
