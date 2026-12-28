import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { markOnboarded } from '../../lib/onboardedFlag'
import { getSupabase } from '../../data/supabase'
import { useAuth } from '../../lib/useAuth'
import { usePrefs } from '../settings/usePrefs'
import { unitsToWeightUnit } from '../settings/prefs'

// Calisthenics has no screens of its own yet (home workouts are logged as strength).
const DISCIPLINES = [
  { id: 'strength', label: 'Strength', hint: 'Programs, sets and training maxes' },
  { id: 'climbing', label: 'Climbing', hint: 'Sends and attempts by grade' },
  { id: 'cardio', label: 'Cardio', hint: 'Time, distance and pace' },
] as const

export function OnboardingPage() {
  const { user } = useAuth()
  const nav = useNavigate()
  const [units, setUnits] = useState<'lbs'|'kg'>('lbs')
  const queryClient = useQueryClient()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [enabled, setEnabled] = useState<string[]>(['strength'])
  const [game, setGame] = useState(true)

  async function finish() {
    if (!user) return
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    // Reconcile the chosen unit into weightUnit (via the single lbs->lb mapping site) and update
    // the local store immediately — a brand-new kg user must be correct on this load, not just
    // after the next login's hydrate seed. This write also lands *before* onboarding_complete
    // flips true, so usePrefsSync (gated on onboarding_complete) can't race it — see Task 3/4.
    usePrefs.getState().setWeightUnit(unitsToWeightUnit(units))
    usePrefs.getState().setGameEnabled(game)
    const {
      setTheme, setFontFamily, setFontScale, setWeightUnit,
      setWeekStartDay, setRestTimerDefaultSeconds, setRestTimerHaptics, setShowRpe, setGameEnabled, setGameSounds, setAutoFillSets, setAutoFillForExercise, setExerciseNote, setHomeWorkout,
      ...ui_prefs
    } = usePrefs.getState()
    setSaving(true)
    setError(null)
    const { error: saveError } = await getSupabase().from('profiles').update({
      units, timezone: tz, enabled_disciplines: enabled, onboarding_complete: true, ui_prefs,
    }).eq('id', user.id)
    setSaving(false)
    if (saveError) {
      setError('Could not save. Check your signal and try again.')
      return
    }
    markOnboarded(user.id)
    queryClient.invalidateQueries({ queryKey: ['profile', user.id] })
    nav('/', { replace: true })
  }

  return (
    <main className="mx-auto min-h-dvh max-w-md space-y-6 bg-bg p-6 text-text" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 2rem)' }}>
      <div className="space-y-3 text-center">
        <img src={`${import.meta.env.BASE_URL}game/sprites/hero-villager.png`} alt="" width={96} height={96} className="mx-auto" style={{ imageRendering: 'pixelated' }} />
        <h1 className="text-2xl font-bold">Set up your tracker</h1>
        <p className="text-sm text-muted">Log your training and see what it adds up to.</p>
      </div>
      <Select label="Units" value={units} onChange={v => setUnits(v as 'lbs' | 'kg')} options={[{ value: 'lbs', label: 'Pounds (lb)' }, { value: 'kg', label: 'Kilograms (kg)' }]} />
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium text-muted">What do you train?</legend>
        {DISCIPLINES.map(d => (
          <label key={d.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-4">
            <input type="checkbox" className="h-5 w-5 accent-accent" checked={enabled.includes(d.id)}
              onChange={e => setEnabled(s => e.target.checked ? [...s, d.id] : s.filter(x => x !== d.id))} />
            <span>
              <span className="block font-medium">{d.label}</span>
              <span className="block text-sm text-muted">{d.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="flex items-center gap-3 rounded-xl border border-border bg-surface p-4">
        <input type="checkbox" className="h-5 w-5 accent-accent" checked={game} onChange={e => setGame(e.target.checked)} />
        <span>
          <span className="block font-medium">Play the game</span>
          <span className="block text-sm text-muted">Training levels up a hero, with quests, gear and an arena. You can switch it on or off later in Settings.</span>
        </span>
      </label>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <Button fullWidth onClick={finish} disabled={enabled.length === 0 || saving}>{saving ? 'Saving…' : 'Finish'}</Button>
    </main>
  )
}
