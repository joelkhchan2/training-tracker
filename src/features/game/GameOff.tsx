import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { usePrefs } from '../settings/usePrefs'

/** Shown at /hero (an old link or bookmark) while the game is switched off. */
export function GameOff() {
  const setGameEnabled = usePrefs(s => s.setGameEnabled)
  return (
    <Card className="space-y-3">
      <p className="text-text">The game is switched off.</p>
      <p className="text-sm text-muted">Your training still counts, so your hero will be up to date when you turn it on.</p>
      <Button fullWidth onClick={() => setGameEnabled(true)}>Turn the game on</Button>
    </Card>
  )
}
