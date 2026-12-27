import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import type { FinishPlan } from './finishPlan'

/** Asked only when finishing is ambiguous: some sets are ticked and some are not, or the workout
 *  was left open since an earlier day (so its date needs confirming). */
export function FinishSheet({ plan, today, onSave, onClose }: {
  plan: FinishPlan
  today: string
  onSave: (choice: { date: string; onlyDone: boolean }) => void
  onClose: () => void
}) {
  const [date, setDate] = useState(plan.date)
  const partial = plan.done > 0 && plan.done < plan.filled
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today
  return (
    <div role="dialog" aria-modal="true" aria-label="Finish workout" className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center">
      <div className="w-full max-w-md space-y-4 rounded-t-2xl border border-border bg-surface p-6 sm:rounded-2xl" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1.5rem)' }}>
        <h2 className="text-xl font-semibold text-text">Finish workout</h2>
        {plan.stale ? (
          <div className="space-y-2">
            <p className="text-sm text-muted">This workout was left open. Which day did you train?</p>
            <label className="block space-y-1 text-sm text-muted">
              <span>Workout date</span>
              <input type="date" value={date} max={today} onChange={e => setDate(e.target.value)}
                className="h-12 w-full rounded-xl border border-border bg-bg px-4 text-base text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
            </label>
          </div>
        ) : null}
        {partial ? <p className="text-sm text-muted">You ticked {plan.done} of {plan.filled} sets. Save which ones?</p> : null}
        <div className="space-y-2">
          {partial ? (
            <>
              <Button fullWidth disabled={!valid} onClick={() => onSave({ date, onlyDone: true })}>Save {plan.done} ticked set{plan.done === 1 ? '' : 's'}</Button>
              <Button fullWidth variant="secondary" disabled={!valid} onClick={() => onSave({ date, onlyDone: false })}>I did all {plan.filled}, save them</Button>
            </>
          ) : <Button fullWidth disabled={!valid} onClick={() => onSave({ date, onlyDone: false })}>Save workout</Button>}
          <Button fullWidth variant="ghost" onClick={onClose}>Keep training</Button>
        </div>
      </div>
    </div>
  )
}
