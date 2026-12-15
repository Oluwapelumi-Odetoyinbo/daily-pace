import { useEffect, useState } from 'react'
import { calendarToday } from '../expenses/expenseApi'

export function usePlanDate(active: boolean, timezone?: string) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active || !timezone) return
    const update = () => setNow(Date.now())
    update()
    document.addEventListener('visibilitychange', update)
    const timer = window.setInterval(update, 30_000)
    return () => {
      document.removeEventListener('visibilitychange', update)
      window.clearInterval(timer)
    }
  }, [active, timezone])
  return timezone ? calendarToday(timezone, now) : undefined
}
