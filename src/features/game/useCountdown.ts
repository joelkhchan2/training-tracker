import { useEffect, useState } from 'react'

export function formatWait(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000))
  const h = Math.floor(min / 60)
  return h === 0 ? `${min} min` : min % 60 === 0 ? `${h} h` : `${h} h ${min % 60} min`
}

/** Time left until `iso`, in words, kept current. Null when there is nothing to wait for. */
export function useCountdown(iso: string | null): string | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!iso) return
    const tick = () => setNow(Date.now())
    const t = setInterval(tick, 20_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [iso])
  return iso ? formatWait(Date.parse(iso) - now) : null
}
