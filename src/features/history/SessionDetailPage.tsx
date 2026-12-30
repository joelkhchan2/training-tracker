import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { AppShell } from '../../components/ui/AppShell'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { DateField } from '../../components/ui/DateField'
import { NumberField } from '../../components/ui/NumberField'
import { useUpdateCardio } from '../../data/logCardio'
import { useDeleteSession, useUpdateSession } from '../../data/sessionHistory'
import { useSessionDetail, formatSet } from '../../data/sessionDetail'
import type { CardioSessionDetail, ClimbingSendRow, SessionDetail, SessionHeader } from '../../data/sessionDetail'
import { useTraining, type Training } from '../../data/training'
import { useAuth } from '../../lib/useAuth'
import { BestBadge, BestLine } from '../progress/NewBest'
import { exercisePath } from '../progress/progressFormat'
import { usePrefs } from '../settings/usePrefs'
import { CardioFields } from '../cardio/CardioFields'
import { activityName, cardioFormFor, isCardioFormValid } from '../cardio/cardioForm'
import { cardioSeconds, exerciseKey, formatCardioTime, formatDay, formatWeight, isLoggableDate, newProblemShare } from '../../domain'

function HeaderCard({ header }: { header: SessionHeader }) {
  const unit = usePrefs(s => s.weightUnit)
  const meta = [
    header.sessionType,
    header.programVariant ? `${header.programVariant}${header.programWeek ? ` · wk ${header.programWeek}` : ''}` : null,
    // A cardio session shows its exact time with the activity below.
    header.durationMinutes != null && header.discipline !== 'cardio' ? `${header.durationMinutes} min` : null,
    header.bodyWeight != null ? `BW ${formatWeight(header.bodyWeight, unit)}` : null,
  ].filter(Boolean).join(' · ')
  return (
    <Card>
      <p className="font-medium text-text">{formatDay(header.date)}</p>
      {meta ? <p className="text-sm text-muted">{meta}</p> : null}
      {header.notes ? <p className="mt-2 text-sm text-muted">{header.notes}</p> : null}
    </Card>
  )
}

/** Fixes the two things that go wrong most: a workout filed under the wrong day, and one left running. */
function EditCard({ detail, busy, onSave, onCancel }: {
  detail: SessionDetail; busy: boolean
  onSave: (patch: { date: string; durationMinutes?: number | null }) => void; onCancel: () => void
}) {
  const [date, setDate] = useState(detail.header.date)
  const [minutes, setMinutes] = useState(detail.header.durationMinutes ?? 0)
  const timed = detail.kind === 'strength'
  return (
    <Card className="space-y-4">
      <DateField value={date} onChange={setDate} />
      {timed ? <NumberField label="Length (min, 0 = not recorded)" value={minutes} onChange={setMinutes} min={0} max={600} step={5} integer /> : null}
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onCancel}>Cancel</Button>
        <Button className="flex-1" disabled={busy || !isLoggableDate(date)} onClick={() => onSave({ date, ...(timed ? { durationMinutes: minutes > 0 ? minutes : null } : {}) })}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </Card>
  )
}

/** Corrects what was logged for a cardio session: activity, time, distance and date. */
function EditCardioCard({ detail, busy, onSave, onCancel }: {
  detail: CardioSessionDetail; busy: boolean; onCancel: () => void
  onSave: (next: { date: string; activity: string; durationMinutes: number | null; durationSeconds: number | null; distanceKm: number | null; notes: string | null }) => void
}) {
  const [date, setDate] = useState(detail.header.date)
  const [initial] = useState(() => cardioFormFor(detail.activity, cardioSeconds(detail), detail.distanceKm))
  const [form, setForm] = useState(initial)
  // An untouched time is saved back as it was, so "28 min" does not turn into an exact 28:00.
  const time = form.seconds === initial.seconds
    ? { durationMinutes: detail.durationMinutes, durationSeconds: detail.durationSeconds }
    : { durationMinutes: null, durationSeconds: form.seconds > 0 ? form.seconds : null }
  return (
    <Card className="space-y-4">
      <CardioFields value={form} onChange={setForm} />
      <DateField value={date} onChange={setDate} />
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onCancel}>Cancel</Button>
        <Button className="flex-1" disabled={busy || !isCardioFormValid(form) || !isLoggableDate(date)}
          onClick={() => onSave({ date, activity: activityName(form), ...time, distanceKm: form.distance > 0 ? form.distance : null, notes: detail.header.notes })}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </Card>
  )
}

function Body({ detail, sessionId, training }: { detail: SessionDetail; sessionId: string | undefined; training: Training | null }) {
  const nav = useNavigate()
  const unit = usePrefs(s => s.weightUnit)
  if (detail.kind === 'strength') {
    if (detail.exercises.length === 0) return <Card><p className="text-muted">Nothing recorded for this session.</p></Card>
    const records = (sessionId && training?.records.get(sessionId)) || []
    return (
      <div className="space-y-3">
        {detail.exercises.map((ex, i) => {
          const key = exerciseKey(ex.exerciseName)
          const record = records.find(r => r.key === key)
          const known = training?.exercises.some(e => e.key === key)
          return (
          <Card key={`${ex.exerciseName}-${i}`} className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 text-lg font-semibold text-text">{ex.exerciseName}</p>
              {known ? <Button size="sm" variant="secondary" aria-label={`Progress for ${ex.exerciseName}`} onClick={() => nav(exercisePath(key))}>Progress</Button> : null}
            </div>
            {record ? <p className="flex items-start gap-2 text-sm text-text"><BestBadge>New best</BestBadge><BestLine record={record} named={false} /></p> : null}
            <div className="space-y-2">
              {ex.sets.map((s, j) => (
                <div key={j} className="flex items-center gap-3 text-sm">
                  <span className="w-12 shrink-0 text-muted">Set {j + 1}</span>
                  <span className="text-text">{formatSet(s, unit)}</span>
                  {s.isWarmup ? <span className="rounded bg-surface-hover px-1.5 py-0.5 text-xs text-muted">Warm-up</span> : null}
                </div>
              ))}
            </div>
          </Card>
          )
        })}
      </div>
    )
  }
  if (detail.kind === 'cardio') {
    const line = [
      detail.distanceKm != null ? `${Number(detail.distanceKm.toFixed(2))} km` : null,
      formatCardioTime(detail),
      detail.pace ? `${detail.pace} /km` : null,
    ].filter(Boolean).join(' · ')
    return (
      <Card>
        <p className="font-medium text-text">{detail.activity}</p>
        {line ? <p className="text-sm text-muted">{line}</p> : null}
      </Card>
    )
  }
  // climbing
  if (detail.sends.length === 0) return <Card><p className="text-muted">Nothing recorded for this session.</p></Card>
  const grade = sessionId ? training?.gradeRecords.get(sessionId) : undefined
  return (
    <Card className="space-y-1">
      {grade != null ? <BestBadge className="mb-1">{`First V${grade}`}</BestBadge> : null}
      {detail.sends.map((s, i) => (
        <p key={i} className="text-sm text-muted">{climbingLine(s)}</p>
      ))}
      <p className="mt-1 text-sm text-text">
        {detail.totalSends} send{detail.totalSends === 1 ? '' : 's'} · {detail.totalAttempts} attempt{detail.totalAttempts === 1 ? '' : 's'}
      </p>
    </Card>
  )
}

/** One grade's line. When the row records repeats, split it into new problems vs repeats (the
 *  new-problem numbers are the progress signal); otherwise the plain totals. */
function climbingLine(s: ClimbingSendRow): string {
  const fresh = newProblemShare({ count: s.count, attempts: s.attempts, repeatCount: s.repeatCount ?? null, repeatAttempts: s.repeatAttempts ?? null })
  if (fresh && (s.repeatAttempts ?? 0) > 0) {
    return `${s.grade} · new ${fresh.sends} sent / ${fresh.attempts} tried · repeats ${s.repeatCount} sent / ${s.repeatAttempts} tried`
  }
  return `${s.grade} · ${s.count} sent / ${s.attempts} tried`
}

export function SessionDetailPage() {
  const { sessionId } = useParams()
  const nav = useNavigate()
  // Opened from an exercise's own page: Back returns there instead of to the list.
  const fromExercise = (useLocation().state as { fromExercise?: boolean } | null)?.fromExercise === true
  const { user } = useAuth()
  const { training } = useTraining(user?.id)
  const { data: detail, isLoading, isError, refetch } = useSessionDetail(sessionId)
  const deleteSession = useDeleteSession()
  const updateSession = useUpdateSession()
  const updateCardio = useUpdateCardio()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const afterEdit = {
    onSuccess: () => setEditing(false),
    onError: () => setError('Could not save the change. Please try again.'),
  }

  function handleDelete() {
    if (!sessionId || !window.confirm(
      detail?.kind === 'strength'
        ? 'Delete this session and all its sets? Your program stays on its current day.'
        : 'Delete this session?',
    )) return
    setError(null)
    deleteSession.mutate(sessionId, {
      onSuccess: () => nav('/history'),
      onError: () => setError('Could not delete. Please try again.'),
    })
  }

  return (
    <AppShell title="Session" onBack={() => (fromExercise ? nav(-1) : nav('/history'))}>
      {isLoading ? (
        <p className="text-muted">Loading…</p>
      ) : isError && !detail ? (
        <Card className="space-y-3">
          <p role="alert" className="text-text">Could not load this session. Check your signal.</p>
          <Button fullWidth onClick={() => void refetch()}>Try again</Button>
        </Card>
      ) : !detail ? (
        <Card><p className="text-muted">Session not found.</p></Card>
      ) : (
        <div className="space-y-4">
          {editing && detail.kind === 'cardio' ? (
            <EditCardioCard detail={detail} busy={updateCardio.isPending} onCancel={() => setEditing(false)}
              onSave={(next) => { if (sessionId) { setError(null); updateCardio.mutate({ sessionId, ...next }, afterEdit) } }} />
          ) : editing ? (
            <EditCard detail={detail} busy={updateSession.isPending} onCancel={() => setEditing(false)}
              onSave={(patch) => {
                if (!sessionId) return
                setError(null)
                updateSession.mutate({ sessionId, ...patch }, afterEdit)
              }} />
          ) : (
            <div className="space-y-2">
              <HeaderCard header={detail.header} />
              <Button size="sm" variant="secondary" fullWidth onClick={() => setEditing(true)}>
                {detail.kind === 'strength' ? 'Edit date or length' : detail.kind === 'cardio' ? 'Edit activity, time or distance' : 'Edit date'}
              </Button>
            </div>
          )}
          {editing && detail.kind === 'cardio' ? null : <Body detail={detail} sessionId={sessionId} training={training} />}
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
          <Button variant="ghost" fullWidth className="text-danger" onClick={handleDelete} disabled={deleteSession.isPending}>
            {deleteSession.isPending ? 'Deleting…' : 'Delete session'}
          </Button>
        </div>
      )}
    </AppShell>
  )
}
