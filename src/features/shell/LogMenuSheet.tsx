import { useLogMenuOptions } from './logMenu'
import type { LogMenuExclusion } from './logMenu'
import { NavIcon, type NavIconName } from './NavIcon'

export interface LogMenuSheetProps {
  open: boolean
  onClose: () => void
  /** Discipline(s) already reachable another way on the current screen — omitted from the
   *  list (e.g. the one already being logged here, or one with its own inline "+ Add
   *  exercise" affordance on this page already). */
  exclude?: LogMenuExclusion | LogMenuExclusion[]
}

/** Bottom sheet of "+ Log" options (Strength/Home workout/Quick set/Cardio/Climbing), gated by enabled disciplines.
 *  Shared between the tab bar's + button (AppLayout) and the in-session header button on the
 *  full-screen Workout/Climbing/Cardio pages, so starting a second discipline mid-session
 *  (e.g. logging a lift while a climbing session is in progress) works the same everywhere —
 *  each discipline's draft is a separate store, so switching screens never loses the other
 *  one's in-progress entries. */
export function LogMenuSheet({ open, onClose, exclude }: LogMenuSheetProps) {
  const options = useLogMenuOptions(exclude)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={onClose}>
      <div className="mx-auto w-full max-w-md space-y-2 rounded-t-2xl bg-surface p-4" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1rem)' }} onClick={(e) => e.stopPropagation()}>
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-border bg-bg px-4 text-left font-medium text-text"
            onClick={() => {
              onClose()
              opt.onSelect()
            }}
          >
            <NavIcon name={opt.id === 'home' ? 'homeWorkout' : opt.id === 'quick' ? 'quickSet' : (opt.discipline as NavIconName)} className="shrink-0 text-accent" />
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  )
}
