/** Remembers on this device that a user finished setup. A profile read that fails (no signal) must
 *  never be mistaken for "not set up yet": that used to send people back to onboarding, where
 *  Finish overwrote their disciplines. */
const key = (userId: string) => `tt-onboarded:${userId}`

export function isOnboardedLocally(userId: string): boolean {
  try { return localStorage.getItem(key(userId)) === '1' } catch { return false }
}

export function markOnboarded(userId: string): void {
  try { localStorage.setItem(key(userId), '1') } catch { /* private mode: the server is still asked */ }
}
