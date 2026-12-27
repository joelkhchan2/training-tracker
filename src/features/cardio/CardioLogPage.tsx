import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/ui/AppShell'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { OfflineNote } from '../../components/ui/OfflineNote'
import { Select } from '../../components/ui/Select'
import { NumberField } from '../../components/ui/NumberField'
import { TextField } from '../../components/ui/TextField'
import { DateField } from '../../components/ui/DateField'
import { Textarea } from '../../components/ui/Textarea'
import { formatPace, isLoggableDate, localDateString } from '../../domain'
import { useAuth } from '../../lib/useAuth'
import { useProfile } from '../../data/profile'
import { useActiveWorkout } from '../../data/queries'
import { planDayAdvance, programDayOf } from '../../data/programDay'
import { useLogCardio } from '../../data/logCardio'
import { ProgramDayCheckbox } from '../shell/ProgramDayCheckbox'
import { SavedScreen } from '../game/SavedScreen'
import { useGameBefore, type SavedMark } from '../game/useGameBefore'
import { LogMenuSheet } from '../shell/LogMenuSheet'

const ACTIVITIES = ['Run', 'Bike', 'Row', 'Swim', 'Walk', 'Elliptical', 'Hike', 'Other']

export function CardioLogPage() {
  const nav = useNavigate()
  const location = useLocation()
  const programLinked = Boolean((location.state as { programLinked?: boolean } | null)?.programLinked)
  const { user } = useAuth()
  const { data: profile, isLoading: profileLoading } = useProfile(user?.id)
  // Only program-linked mode consults the active bundle (for the guard + advance plan).
  const { data: bundle } = useActiveWorkout(user?.id)
  const logCardio = useLogCardio()
  // Stable across retries so the log_cardio RPC's on-conflict idempotency engages on a
  // failed-then-retried save instead of minting a duplicate session. Regenerating per Save
  // press would defeat it. On success we navigate away (unmount), so no reset is needed.
  const [clientId] = useState(() => crypto.randomUUID())
  const [activityChoice, setActivityChoice] = useState('Run')
  const [customActivity, setCustomActivity] = useState('')
  const [duration, setDuration] = useState(30)
  const [distance, setDistance] = useState(0)
  const [notes, setNotes] = useState('')
  const [date, setDate] = useState(localDateString())
  const [error, setError] = useState<string | null>(null)
  const [countAsDay, setCountAsDay] = useState(true)
  const gameBefore = useGameBefore()
  const [saved, setSaved] = useState<(SavedMark & { doneTo: string }) | null>(null)
  const [logMenuOpen, setLogMenuOpen] = useState(false)

  // Route-level gate (spec): a user with cardio disabled who reaches /cardio/new directly (stale
  // link, typed URL, back button after disabling) is redirected home, in addition to the chooser
  // gate in AppLayout. Placed AFTER all hooks so hook order is stable. `profile` is undefined
  // while loading, so the form shows briefly then redirects once the disabled profile arrives.
  // A program-linked launch is authorized by the program itself, so skip the redirect.
  const cardioEnabled = (profile?.enabled_disciplines ?? []).includes('cardio')
  if (!programLinked && !profileLoading && profile && !cardioEnabled) return <Navigate to="/" replace />

  // In program-linked mode Save waits for the bundle to resolve (there must be a cursor to snapshot).
  const bundleResolving = programLinked && !bundle

  const day = programDayOf(bundle, 'cardio')
  const offerDay = !programLinked && !!day && date === localDateString()
  const counts = programLinked || (offerDay && countAsDay)

  if (saved) return <SavedScreen title="Cardio saved" saved={saved} doneTo={saved.doneTo} />

  const activity = activityChoice === 'Other' ? customActivity.trim() : activityChoice
  const distanceKm = distance > 0 ? distance : null
  const pace = formatPace(duration, distanceKm)
  const valid = activity.length > 0 && duration > 0 && duration <= 1440 && distance <= 500 && isLoggableDate(date)

  function handleSave() {
    if (!valid) {
      setError('Enter an activity, a duration greater than zero and a date that is not in the future.')
      return
    }
    setError(null)

    // One snapshot at Save-press, so the guard and the plan can never disagree.
    const advance = counts ? planDayAdvance(bundle, 'cardio') : undefined
    // Decided now: once saved, the program's current day is already the next one.
    const doneTo = counts ? '/' : '/history'

    logCardio.mutate(
      {
        clientId,
        date,
        activity,
        durationMinutes: duration,
        distanceKm,
        notes: notes.trim() || null,
        nextCursor: advance?.nextCursor,
        lastAdvanceKey: advance?.lastAdvanceKey,
        trainingMaxUpdates: advance?.trainingMaxUpdates,
      },
      {
        onSuccess: () => setSaved({ before: gameBefore, savedAt: Date.now(), doneTo }),
        onError: () => setError('Could not save. Please try again.'),
      },
    )
  }

  return (
    <AppShell
      title="Log cardio"
      onBack={() => nav('/')}
      right={
        <button
          type="button"
          aria-label="Log another session"
          onClick={() => setLogMenuOpen(true)}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-xl font-semibold text-text"
        >
          +
        </button>
      }
    >
      <div className="space-y-4">
        <Card className="space-y-4">
          <Select
            label="Activity"
            value={activityChoice}
            onChange={setActivityChoice}
            options={ACTIVITIES.map(a => ({ value: a, label: a }))}
          />
          {activityChoice === 'Other' ? (
            <TextField label="Activity name" value={customActivity} onChange={setCustomActivity} placeholder="e.g. Kayak" />
          ) : null}
          <NumberField label="Duration (min)" value={duration} onChange={setDuration} min={0} step={5} integer />
          <NumberField label="Distance (km, optional)" value={distance} onChange={setDistance} min={0} step={0.1} />
          <DateField value={date} onChange={setDate} />
          {offerDay ? <ProgramDayCheckbox dayName={day.name} checked={countAsDay} onChange={setCountAsDay} /> : null}
          <Textarea label="Notes (optional)" value={notes} onChange={setNotes} rows={3} />
          {valid && pace ? <p className="text-sm text-muted">Pace: {pace} /km</p> : null}
        </Card>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <OfflineNote show={logCardio.isPaused} />
        <Button fullWidth onClick={handleSave} disabled={logCardio.isPending || bundleResolving}>
          {logCardio.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
      <LogMenuSheet open={logMenuOpen} onClose={() => setLogMenuOpen(false)} exclude="cardio" />
    </AppShell>
  )
}
