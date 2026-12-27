import type { SessionExercise } from './sessionStore'
import { localDateString, shapeSetForSave } from '../../domain'

/** Past this long, "now" is not a believable finish time: the workout was left open. */
export const STALE_AFTER_MS = 4 * 3_600_000

export interface FinishPlan {
  /** Sets with something to save, and how many of those are ticked. */
  filled: number
  done: number
  /** The day the workout was started: the date it belongs to, however late it is finished. */
  date: string
  /** Started on an earlier day or left open for hours. */
  stale: boolean
  /** Ask before saving: some sets are ticked and others are not, or the session is stale. */
  ask: boolean
  /** Null when the session was left open and no believable end time is known. */
  endTime: string | null
  durationMinutes: number | null
}

/** Decides what finishing this session should save. Pure, so the date and duration rules are
 *  testable: a session finished days later keeps its own day and never gets a 40-hour duration. */
export function planFinish(exercises: SessionExercise[], startedAt: string | null, lastActivityAt: string | null, now: Date): FinishPlan {
  let filled = 0
  let done = 0
  for (const ex of exercises) for (const s of ex.sets) {
    if (shapeSetForSave(ex.inputType, s) == null) continue
    filled++
    if (s.done) done++
  }
  const start = startedAt ? new Date(startedAt) : null
  const date = localDateString(start ?? now)
  const stale = !!start && (now.getTime() - start.getTime() > STALE_AFTER_MS || date !== localDateString(now))
  const openTooLong = !!start && now.getTime() - start.getTime() > STALE_AFTER_MS
  let end: Date | null = now
  if (openTooLong) {
    const last = lastActivityAt ? new Date(lastActivityAt) : null
    end = last && last > start && last.getTime() - start.getTime() <= STALE_AFTER_MS ? last : null
  }
  return {
    filled, done, date, stale,
    ask: stale || (done > 0 && done < filled),
    endTime: start && end ? end.toISOString() : null,
    durationMinutes: start && end ? Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000)) : null,
  }
}
