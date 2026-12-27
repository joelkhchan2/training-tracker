/** Shown while a save is waiting for signal: react-query sends it as soon as the phone reconnects. */
export function OfflineNote({ show }: { show: boolean }) {
  if (!show) return null
  return <p role="status" className="mb-2 text-sm text-muted">You are offline. This saves as soon as you reconnect; leave this page open.</p>
}
