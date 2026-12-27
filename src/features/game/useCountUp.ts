import { useEffect, useState } from 'react'
import { reducedMotion } from './gameUi'

/** Counts from 0 to `target` for show; jumps straight there for reduced motion. */
export function useCountUp(target: number, ms = 900): number {
  const [n, setN] = useState(() => (reducedMotion() ? target : 0))
  useEffect(() => {
    if (reducedMotion()) return
    const start = Date.now()
    const t = setInterval(() => {
      const f = Math.min(1, (Date.now() - start) / ms)
      setN(Math.round(target * (1 - (1 - f) ** 3)))
      if (f >= 1) clearInterval(t)
    }, 40)
    return () => clearInterval(t)
  }, [target, ms])
  return n
}
