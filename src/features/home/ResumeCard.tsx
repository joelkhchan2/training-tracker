import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { useSessionStore } from '../workout/sessionStore'

/** The way back into a workout in progress. Shown whether or not a program is active. */
export function ResumeCard() {
  const nav = useNavigate()
  const status = useSessionStore(s => s.status)
  const exercises = useSessionStore(s => s.exercises)
  const dayName = useSessionStore(s => s.dayName)
  if (status !== 'active' || exercises.length === 0) return null
  const done = exercises.reduce((n, ex) => n + ex.sets.filter(s => s.done).length, 0)
  const total = exercises.reduce((n, ex) => n + ex.sets.length, 0)
  return (
    <Card className="space-y-3 border-accent">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-text">Workout in progress</h2>
        <p className="text-sm text-muted">{dayName || 'Workout'} · {done} of {total} sets done</p>
      </div>
      <Button fullWidth onClick={() => nav('/workout')}>Resume workout</Button>
    </Card>
  )
}
