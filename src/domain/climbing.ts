/** V-scale grade helpers. `parseVGrade` turns a stored grade string ('V0'..'V8', and any
 *  'V<int>') into its numeric grade; returns null for anything that is not 'V' followed by a
 *  non-negative integer. `formatVGrade` is the inverse for display/storage. Pure — no I/O, no
 *  React. Kept separate from prDetection.ts (which owns the client-side PR-rule reference). */
export function parseVGrade(grade: string): number | null {
  const m = /^V(\d+)$/.exec(grade)
  return m ? Number(m[1]) : null
}

export function formatVGrade(n: number): string {
  return `V${n}`
}

/** Per-grade logging state from the UI. `attempts`/`sends` are NEW problems (not sent before);
 *  `repeatAttempts`/`repeatSends` are problems already sent on an earlier day. Repeats are real
 *  training load but inflate send rate, so they are kept apart from the progress signal. */
export interface ClimbingEntryInput {
  grade: string
  attempts: number
  sends: number
  repeatAttempts?: number
  repeatSends?: number
}

/** A row ready for the log_climbing payload. `count`/`attempts` are the TOTALS (new + repeat);
 *  `repeatCount`/`repeatAttempts` are the repeat share, so new = total - repeat. Invariants:
 *  `attempts >= count`, `repeatAttempts >= repeatCount`, and new attempts >= new sends. */
export interface NormalizedClimbingEntry {
  grade: string
  count: number
  attempts: number
  repeatCount: number
  repeatAttempts: number
}

/** Pure: turn per-grade new/repeat {attempts, sends} into log_climbing rows. Include a grade only
 *  when it has any activity, and clamp each attempts figure up to its sends (a send is at least
 *  one attempt) so the DB invariants always hold. */
export function normalizeClimbingEntries(entries: ClimbingEntryInput[]): NormalizedClimbingEntry[] {
  return entries
    .map((e) => {
      const repeatSends = e.repeatSends ?? 0
      const repeatAttempts = Math.max(e.repeatAttempts ?? 0, repeatSends)
      const newAttempts = Math.max(e.attempts, e.sends)
      return {
        grade: e.grade,
        count: e.sends + repeatSends,
        attempts: newAttempts + repeatAttempts,
        repeatCount: repeatSends,
        repeatAttempts,
      }
    })
    .filter((e) => e.attempts > 0)
}

/** New-problem share of a stored row: total minus repeat. Null when the row predates the
 *  new/repeat split (repeat fields NULL), because then the share is unknown, not zero. */
export function newProblemShare(row: {
  count: number
  attempts: number
  repeatCount: number | null
  repeatAttempts: number | null
}): { sends: number; attempts: number } | null {
  if (row.repeatCount == null || row.repeatAttempts == null) return null
  return { sends: row.count - row.repeatCount, attempts: row.attempts - row.repeatAttempts }
}
