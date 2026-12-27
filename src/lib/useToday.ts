import { useEffect, useState } from 'react'
import { localDateString } from '../domain'

/** Today's local date, kept current while the app stays open: re-checked at midnight and whenever
 *  the app comes back to the foreground (timers do not run while a phone sleeps). */
export function useToday(): string {
  const [today, setToday] = useState(() => localDateString(new Date()))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const check = () => {
      const now = new Date()
      setToday(localDateString(now))
      clearTimeout(timer)
      timer = setTimeout(check, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 500)
    }
    check()
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [])
  return today
}
