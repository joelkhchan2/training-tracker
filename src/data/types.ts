// DB row types mirroring the Supabase schema (supabase/migrations/0001, 0002, 0004, 0016).
// jsonb columns are typed against the domain shapes they actually store.
import type { Cursor, DayDiscipline, Discipline, ProgramDiscipline, ProgressionRule, Scheme, Units } from '../domain'
import type { Prefs } from '../features/settings/prefs'

export interface ProfileRow {
  id: string
  display_name: string | null
  timezone: string
  units: Units
  enabled_disciplines: Discipline[]
  experience_level: 'beginner' | 'intermediate' | 'advanced' | null
  onboarding_complete: boolean
  created_at: string
  updated_at: string
  // Cross-device synced Prefs blob (0016_profiles_ui_prefs.sql). Null = "never synced from any
  // device yet" — the signal usePrefsSync's conflict rule keys on. Always re-validated through
  // coercePrefs before use; a stale/hand-edited row can't poison the client.
  ui_prefs: Prefs | null
}

export interface ProgramRow {
  id: string
  user_id: string | null
  name: string
  description: string | null
  discipline: ProgramDiscipline
  progression_rule: ProgressionRule | null
  is_public: boolean
  created_at: string
}

export interface ProgramDayRow {
  id: string
  program_id: string
  name: string
  discipline: DayDiscipline
  target: string | null
  order_index: number
}

export interface ProgramExerciseRow {
  id: string
  program_day_id: string
  exercise_id: string | null
  role_key: string | null
  order_index: number
  scheme: Scheme
  // Denormalized copy of the referenced exercise's name/kind, so a program
  // stays portable across users even though the exercises catalog is
  // global-or-own by RLS. Nullable: not backfilled for existing rows.
  exercise_name: string | null
  exercise_type: string | null
}

export interface ExerciseRow {
  id: string
  user_id: string | null
  name: string
  primary_muscles: string | null
  equipment: string | null
  movement_pattern: string | null
  exercise_type: 'weighted' | 'bodyweight' | 'timed' | null
  popularity: number | null
  is_active: boolean
  created_at: string
  // null = this row is canonical; set = this row is an alias pointing at its
  // canonical exercise. Nullable: not backfilled for existing rows.
  canonical_id: string | null
}

export interface TrainingMaxRow {
  id: string
  user_id: string
  key: string
  value: number
  prev_value: number | null
  updated_at: string
}

export interface ProgramStateRow {
  user_id: string
  active_program_id: string | null
  cursor: Cursor
  last_advance_key: string | null
  updated_at: string
}

export interface SessionRow {
  id: string
  user_id: string
  client_id: string
  discipline: Discipline
  session_type: string | null
  date: string
  start_time: string
  end_time: string | null
  duration_minutes: number | null
  body_weight: number | null
  program_variant: string | null
  program_week: number | null
  notes: string | null
  status: 'active' | 'completed'
  created_at: string
  updated_at: string
}

export interface StrengthSetRow {
  id: string
  user_id: string
  session_id: string
  exercise_id: string | null
  set_number: number
  weight: number | null
  reps: number | null
  rpe: number | null
  is_warmup: boolean
  order_index: number
  created_at: string
  duration_seconds: number | null
}

export interface CardioActivityRow {
  id: string
  user_id: string
  session_id: string
  activity: string
  duration_minutes: number | null
  /** The exact time; null = only whole minutes are known. */
  duration_seconds: number | null
  distance_km: number | null
  notes: string | null
  created_at: string
}

/** Per-(user, program, exercise) linear-progression state (0006_exercise_progress.sql). */
export interface ExerciseProgressRow {
  id: string
  user_id: string
  program_id: string | null
  exercise_id: string | null
  current_weight: number
  consecutive_fails: number
  updated_at: string
}

export interface PersonalRecordRow {
  id: string
  user_id: string
  exercise_id: string | null
  pr_type: string
  value: number
  reps: number | null
  weight: number | null
  date_achieved: string
  previous_value: number | null
  session_id: string | null
}
