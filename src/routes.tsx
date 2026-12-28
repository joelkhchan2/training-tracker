import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from './lib/useAuth'
import { isOnboardedLocally, markOnboarded } from './lib/onboardedFlag'
import { getSupabase } from './data/supabase'
import { Button } from './components/ui/Button'
import { LoginPage } from './features/auth/LoginPage'
import { AuthCallback } from './features/auth/AuthCallback'
import { HomePage } from './features/home/HomePage'
import { OnboardingPage } from './features/onboarding/OnboardingPage'
import { WorkoutPage } from './features/workout/WorkoutPage'
import { ProgramsPage } from './features/programs/ProgramsPage'
import { BuilderPage } from './features/programs/BuilderPage'
import { AppLayout } from './features/shell/AppLayout'
import { HistoryPage } from './features/history/HistoryPage'
import { ProgressPage } from './features/progress/ProgressPage'
import { ExercisePage } from './features/progress/ExercisePage'
import { OneRepMaxCalculatorPage } from './features/progress/OneRepMaxCalculatorPage'
import { SessionDetailPage } from './features/history/SessionDetailPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { CardioLogPage } from './features/cardio/CardioLogPage'
import { ClimbingLogPage } from './features/climbing/ClimbingLogPage'
import { HomeWorkoutPage } from './features/homeWorkout/HomeWorkoutPage'
import { QuickSetPage } from './features/quickSet/QuickSetPage'
import { HeroPage } from './features/game/HeroPage'
import { WeekPage } from './features/week/WeekPage'

function Protected({ children }: { children: ReactNode }) {
  const { session, loading, user } = useAuth()
  const location = useLocation()
  const userId = user?.id
  // null = still asking; 'error' = could not ask (no signal), which is never read as "not set up".
  const [fetched, setFetched] = useState<boolean | 'error' | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!userId || isOnboardedLocally(userId)) return
    let active = true
    const s = getSupabase()
    ;(async () => {
      const created = await s.from('profiles').upsert({ id: userId }, { onConflict: 'id', ignoreDuplicates: true })
      const { data, error } = await s.from('profiles').select('onboarding_complete').eq('id', userId).single()
      if (error ?? created?.error) throw error ?? created.error
      if (data?.onboarding_complete) markOnboarded(userId)
      if (active) setFetched(Boolean(data?.onboarding_complete))
    })().catch(() => { if (active) setFetched('error') })
    return () => {
      active = false
    }
  }, [userId, attempt])

  if (loading) return <p className="p-6">Loading…</p>
  if (!session) return <Navigate to="/login" replace />
  // Read on every render, so finishing onboarding takes effect without a reload.
  const onboarded = userId && isOnboardedLocally(userId) ? true : fetched
  if (onboarded === null) return <p className="p-6">Loading…</p>
  if (onboarded === 'error') {
    return (
      <main className="mx-auto max-w-md space-y-4 p-6 text-text">
        <h1 className="text-lg font-semibold">Can&apos;t reach the server</h1>
        <p className="text-sm text-muted">Check your signal and try again. Nothing on this phone is lost.</p>
        <Button fullWidth onClick={() => { setFetched(null); setAttempt(n => n + 1) }}>Try again</Button>
      </main>
    )
  }
  if (!onboarded && location.pathname !== '/onboarding') return <Navigate to="/onboarding" replace />
  return <>{children}</>
}

export function AppRoutes() {
  return (
    <Routes>
      {/* Unauthenticated */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/auth/callback" element={<AuthCallback />} />

      {/* Authenticated, full-screen (NO tab bar) */}
      <Route path="/onboarding" element={<Protected><OnboardingPage /></Protected>} />
      <Route path="/workout" element={<Protected><WorkoutPage /></Protected>} />
      <Route path="/programs/new" element={<Protected><BuilderPage /></Protected>} />
      <Route path="/programs/:id/edit" element={<Protected><BuilderPage /></Protected>} />
      <Route path="/cardio/new" element={<Protected><CardioLogPage /></Protected>} />
      <Route path="/climbing/new" element={<Protected><ClimbingLogPage /></Protected>} />
      <Route path="/quick-set" element={<Protected><QuickSetPage /></Protected>} />
      <Route path="/home-workout" element={<Protected><HomeWorkoutPage /></Protected>} />
      <Route path="/history/:sessionId" element={<Protected><SessionDetailPage /></Protected>} />
      <Route path="/week" element={<Protected><WeekPage /></Protected>} />
      <Route path="/progress/exercise/:key" element={<Protected><ExercisePage /></Protected>} />
      <Route path="/progress/calculator" element={<Protected><OneRepMaxCalculatorPage /></Protected>} />

      {/* Authenticated, in-shell (tab bar) — one Protected gate wrapping the layout */}
      <Route element={<Protected><AppLayout /></Protected>}>
        <Route path="/" element={<HomePage />} />
        <Route path="/hero" element={<HeroPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/progress" element={<ProgressPage />} />
        <Route path="/programs" element={<ProgramsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
