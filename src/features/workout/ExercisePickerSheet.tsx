import type { ReactNode } from 'react'
import { ExercisePicker, type ExercisePickerProps } from '../programs/ExercisePicker'

export interface ExercisePickerSheetProps extends Omit<ExercisePickerProps, 'pinned'> {
  onClose: () => void
  /** Shown above the list. */
  children?: ReactNode
}

/** Bottom sheet around the shared ExercisePicker. The caller decides what a pick does and closes it. */
export function ExercisePickerSheet({ onClose, children, ...picker }: ExercisePickerSheetProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Choose an exercise"
        className="mx-auto h-[88dvh] w-full max-w-md space-y-4 overflow-y-auto overscroll-contain rounded-t-2xl bg-surface p-4"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1rem)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
        <ExercisePicker {...picker} pinned />
        <button type="button" onClick={onClose} className="w-full rounded-xl border border-border bg-bg py-3 text-text">
          Cancel
        </button>
      </div>
    </div>
  )
}
