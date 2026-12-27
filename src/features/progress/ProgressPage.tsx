import { useSearchParams } from 'react-router-dom'
import { AppShell } from '../../components/ui/AppShell'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { useTraining } from '../../data/training'
import { cn } from '../../lib/cn'
import { useAuth } from '../../lib/useAuth'
import { ClimbingTab } from './ClimbingTab'
import { Insights } from './Insights'
import { RecordsTab } from './RecordsTab'
import { StrengthTab } from './StrengthTab'

const TABS = { strength: 'Strength', climbing: 'Climbing', records: 'Records' } as const
type Tab = keyof typeof TABS
const LAST_TAB = 'tt-progress-tab'

function savedTab(): string | null {
  try { return localStorage.getItem(LAST_TAB) } catch { return null }
}

/** Lifting and climbing progress. Opens on the tab used last on this device. */
export function ProgressPage() {
  const { user } = useAuth()
  const { training, isLoading, isError, refetch } = useTraining(user?.id)
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab') ?? savedTab() ?? ''
  const tab: Tab = asked in TABS ? (asked as Tab) : 'strength'
  const show = (t: Tab) => {
    try { localStorage.setItem(LAST_TAB, t) } catch { /* private mode: the URL still holds it */ }
    setParams({ tab: t }, { replace: true })
  }
  return (
    <AppShell title="Progress">
      <div className="space-y-6">
        <div role="tablist" aria-label="Progress" className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface p-1">
          {(Object.keys(TABS) as Tab[]).map(t => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => show(t)}
              className={cn('min-h-11 rounded-lg text-sm font-semibold', tab === t ? 'bg-accent text-accent-fg' : 'text-muted')}>{TABS[t]}</button>
          ))}
        </div>
        {training ? (
          <>
          {tab === 'records' ? null : <Insights training={training} />}
          {tab === 'strength' ? <StrengthTab training={training} /> : tab === 'climbing' ? <ClimbingTab training={training} /> : <RecordsTab training={training} />}
          </>
        ) : isError ? (
          <Card className="space-y-3">
            <p role="alert" className="text-text">Could not load your progress. Check your signal.</p>
            <Button fullWidth onClick={() => void refetch()}>Try again</Button>
          </Card>
        ) : isLoading ? <p className="text-muted">Loading…</p> : null}
      </div>
    </AppShell>
  )
}
