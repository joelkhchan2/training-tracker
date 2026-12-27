import { useId, useState } from 'react'
import { cn } from '../../lib/cn'

export interface NumberFieldProps {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  className?: string
  id?: string
  hideSteppers?: boolean
  /** Optional override for the input's text-size/weight classes (replaces the
   *  default `text-3xl font-bold` when provided). Lets one caller (the workout
   *  SetRow) request a smaller size without shrinking the number on the other
   *  five screens that share this component. */
  inputClassName?: string
  /** Visually hides the label (still present for screen readers/getByLabelText) — for a
   *  caller that shows the label's meaning some other way (e.g. a grade bubble's own
   *  heading) and doesn't want it repeated. Defaults to the normal visible label. */
  labelClassName?: string
  /** Shrinks the steppers/input for a dense grid of fields (e.g. climbing's per-grade
   *  attempts/sends bubbles) without affecting the default size used everywhere else. */
  compact?: boolean
  /** Whole numbers only (reps, attempts): a typed decimal part is dropped. */
  integer?: boolean
}

// A *complete* number: digits, an optional leading '-', an optional '.digits'
// tail. Partial in-progress states ('', '-', '.', '102.') deliberately do NOT
// match, so they update the buffer without committing.
const COMPLETE_NUMBER = /^-?\d+(\.\d+)?$/

function clamp(value: number, min: number, max?: number): number {
  let next = Math.max(min, value)
  if (typeof max === 'number') next = Math.min(max, next)
  return next
}

// Rounds away floating-point noise from repeated +/- taps (e.g. 0.1 + 0.2)
// without imposing a fixed decimal precision on the caller's step size.
function roundToStep(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** Large numeric input for weight/reps entry mid-workout: big legible text,
 *  a mobile decimal keyboard, and +/- steppers sized for sweaty-hands
 *  tapping. Controlled — the caller owns `value` and receives numbers back.
 *
 *  The input renders an internal string `buffer`, not `value` directly, so
 *  the field can go transiently empty/partial ('', '-', '.', '102.') while
 *  typing. It commits (via the clamp/round path) only when the buffer is a
 *  *complete* number; a partial buffer never emits `NaN` and never gets
 *  silently reverted mid-edit. `focused` gates syncing the buffer from an
 *  external `value` change (prefill, stepper, reset) so that sync never
 *  clobbers an in-progress edit like "102." back to "102". */
export function NumberField({
  label,
  value,
  onChange,
  min = 0,
  max,
  step = 1,
  disabled = false,
  className,
  id,
  hideSteppers = false,
  inputClassName,
  labelClassName,
  compact = false,
  integer = false,
}: NumberFieldProps) {
  const autoId = useId()
  const inputId = id ?? autoId

  const [buffer, setBuffer] = useState(() => String(value))
  const [focused, setFocused] = useState(false)

  // While focused (or mid-edit — see handleTextChange), the buffer is the
  // source of truth, so a transient '', '-', '.', '102.' can be shown
  // without being clobbered by an external `value` change. Once unfocused,
  // the prop is shown directly — no effect needed to resync, since
  // `display` just re-derives from `value` on every render.
  const display = focused ? buffer : String(value)

  const commit = (next: number) => onChange(clamp(roundToStep(next), min, max))

  const handleFocus = () => {
    setBuffer(String(value))
    setFocused(true)
  }

  const handleTextChange = (typed: string) => {
    const raw = integer ? typed.replace(/[.,].*$/, '') : typed
    setBuffer(raw)
    // A change event can't fire without the input having focus — treat it as
    // such even if a `focus` event wasn't separately observed (e.g. a
    // programmatic/test-fired `change`), so the buffer (not a stale `value`
    // prop) stays the display source of truth for the rest of the edit.
    setFocused(true)
    if (!COMPLETE_NUMBER.test(raw)) return // partial — buffer-only, no commit
    commit(Number(raw))
  }

  const handleBlur = () => {
    if (!COMPLETE_NUMBER.test(buffer)) {
      // Empty or partial ('-', '.', '102.') left on blur — never leave state
      // NaN; commit the clamped min. Clearing `focused` below means
      // `display` immediately falls back to `String(value)`, so a
      // controlled caller that echoes `onChange` back into `value` shows
      // the committed min right away.
      setBuffer(String(clamp(roundToStep(min), min, max)))
      commit(min)
    }
    setFocused(false)
  }

  const stepperClasses = cn(
    'flex shrink-0 items-center justify-center rounded-xl border border-border bg-surface',
    'font-semibold text-text transition-colors hover:bg-surface-hover',
    'disabled:opacity-40 disabled:pointer-events-none',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
    compact ? 'h-10 w-10 text-lg' : 'h-12 w-12 text-2xl',
  )

  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <label htmlFor={inputId} className={labelClassName ?? 'text-sm font-medium text-muted'}>
        {label}
      </label>
      <div className={cn('flex min-w-0 items-stretch', compact ? 'gap-1.5' : 'gap-2')}>
        {hideSteppers ? null : (
          <button
            type="button"
            aria-label={`Decrease ${label}`}
            onClick={() => commit(value - step)}
            disabled={disabled}
            className={stepperClasses}
          >
            &minus;
          </button>
        )}
        <input
          id={inputId}
          type="text"
          inputMode={integer ? 'numeric' : 'decimal'}
          value={display}
          placeholder="0"
          disabled={disabled}
          onFocus={(event) => { handleFocus(); event.currentTarget.select() }}
          onBlur={handleBlur}
          onChange={(event) => handleTextChange(event.target.value)}
          className={cn(
            'min-w-0 flex-1 rounded-xl border border-border bg-surface text-center',
            inputClassName ?? (compact ? 'text-lg font-bold' : 'text-3xl font-bold'),
            'tabular-nums text-text',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
            'disabled:opacity-40',
          )}
        />
        {hideSteppers ? null : (
          <button
            type="button"
            aria-label={`Increase ${label}`}
            onClick={() => commit(value + step)}
            disabled={disabled}
            className={stepperClasses}
          >
            +
          </button>
        )}
      </div>
    </div>
  )
}
