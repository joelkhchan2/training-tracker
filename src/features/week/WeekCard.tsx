import { Card } from '../../components/ui/Card'
import { useGame } from '../../data/game'
import { useAuth } from '../../lib/useAuth'
import { WeekStrip } from './WeekStrip'

/** The week on Home for people who switched the game off (with it on, the hero card shows it). */
export function WeekCard() {
  const { user } = useAuth()
  const { snapshot } = useGame(user?.id)
  return snapshot ? <Card><WeekStrip snapshot={snapshot} /></Card> : null
}
