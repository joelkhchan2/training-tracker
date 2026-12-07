-- ONE-OFF DATA CHANGE, not a schema migration. Do not put in supabase/migrations/.
-- Run manually against the hosted project only after confirming. Rolls back by default.
--
-- "Simplified Option A" for the "Climbing + Gym (5-day)" program (agreed 2026-12-08):
--
--   Gym A: Squat 5/3/1+FSL | Bench 5/3/1 | Bench back-off 3x8-12 @ 1-3 RIR (new)
--          | Pull-ups 4x5 | Chest-Supported Row 3x10 | Cable Crunch 3x12 (moved from B)
--          | Dumbbell Wrist Curl (kept: the one elbow-prehab move)
--   Gym B: Tempo Squat | OHP 5/3/1 | Parallel Bar Dips 3x8-12 (new) | Seated Cable Rows 3x10 (new)
--          | Hanging Leg Raises 3x8-12 (new) | Front Lever Progression
--
-- Removed: External Rotation and Dumbbell Wrist Extension (Gym A); Back Extension and
-- Scapular Pull-ups (Gym B). External rotation and scap pull-ups move to the warm-up.
-- Percentage (5/3/1) rows are untouched, so the 7-week cycle and TM bumps are unaffected.
-- Fixed schemes are not week-aware: in the deload week (7), skip or halve the accessories.
-- Re-running is safe: inserts are guarded by NOT EXISTS, deletes/updates are by name.

begin;

-- 1. Drop the removed accessories.
delete from program_exercises pe
using program_days d, programs p
where pe.program_day_id = d.id and d.program_id = p.id
  and p.name = 'Climbing + Gym (5-day)'
  and (
    (d.name = 'Gym A' and pe.exercise_name in ('External Rotation', 'Dumbbell Wrist Extension'))
    or (d.name = 'Gym B' and pe.exercise_name in ('Back Extension', 'Scapular Pull-ups'))
  );

-- 2. Move Cable Crunch from Gym B to Gym A as 3x12.
update program_exercises pe
set program_day_id = (
      select d.id from program_days d join programs p on p.id = d.program_id
      where p.name = 'Climbing + Gym (5-day)' and d.name = 'Gym A'),
    order_index = 5,
    scheme = '{"type": "fixed", "sets": [{"reps": 12}, {"reps": 12}, {"reps": 12}], "note": "10-12 reps, 1-3 RIR. Add load when all sets hit 12."}'::jsonb
from program_days d, programs p
where pe.program_day_id = d.id and d.program_id = p.id
  and p.name = 'Climbing + Gym (5-day)' and d.name = 'Gym B'
  and pe.exercise_name = 'Cable Crunch';

-- 3. Reorder the kept Gym A rows around the new back-off slot (2) and Cable Crunch (5).
update program_exercises pe
set order_index = case pe.exercise_name
    when 'Pull-ups' then 3
    when 'Chest-Supported Row' then 4
    when 'Dumbbell Wrist Curl' then 6
    else pe.order_index end
from program_days d, programs p
where pe.program_day_id = d.id and d.program_id = p.id
  and p.name = 'Climbing + Gym (5-day)' and d.name = 'Gym A'
  and pe.exercise_name in ('Pull-ups', 'Chest-Supported Row', 'Dumbbell Wrist Curl');

-- 4. Gym B: Front Lever moves to the end.
update program_exercises pe
set order_index = 5
from program_days d, programs p
where pe.program_day_id = d.id and d.program_id = p.id
  and p.name = 'Climbing + Gym (5-day)' and d.name = 'Gym B'
  and pe.exercise_name = 'Front Lever Progression';

-- 5. New rows. Exercise ids come from the global canonical catalog rows of the same name.
insert into program_exercises (program_day_id, exercise_id, role_key, order_index, scheme, exercise_name, exercise_type)
select d.id, e.id, null, v.order_index, v.scheme::jsonb, v.exercise_name, v.exercise_type
from (values
  ('Gym A', 2, 'Bench Press', 'weighted',
   '{"type": "fixed", "sets": [{"reps": 10}, {"reps": 10}, {"reps": 10}], "note": "Back-off: 8-12 reps, stop 1-3 reps short of failure. Add load when all sets hit 12."}'),
  ('Gym B', 2, 'Parallel Bar Dips', 'bodyweight',
   '{"type": "fixed", "sets": [{"reps": 10}, {"reps": 10}, {"reps": 10}], "note": "8-12 reps, 1-3 RIR. Add weight when all sets hit 12."}'),
  ('Gym B', 3, 'Seated Cable Rows', 'weighted',
   '{"type": "fixed", "sets": [{"reps": 10}, {"reps": 10}, {"reps": 10}], "note": "8-12 reps, 1-3 RIR."}'),
  ('Gym B', 4, 'Hanging Leg Raises', 'bodyweight',
   '{"type": "fixed", "sets": [{"reps": 10}, {"reps": 10}, {"reps": 10}], "note": "8-12 reps, controlled. Progress to toes-to-bar."}')
) as v(day_name, order_index, exercise_name, exercise_type, scheme)
join programs p on p.name = 'Climbing + Gym (5-day)'
join program_days d on d.program_id = p.id and d.name = v.day_name
join lateral (
  select id from exercises
  where name = v.exercise_name and user_id is null and canonical_id is null
  limit 1
) e on true
where not exists (
  select 1 from program_exercises x
  where x.program_day_id = d.id and x.exercise_name = v.exercise_name and x.scheme->>'type' = 'fixed'
);

-- Check before committing: expect Gym A 7 rows (orders 0-6) and Gym B 6 rows (orders 0-5),
-- each new row with a non-null exercise_id.
select d.name as day_name, pe.order_index, pe.exercise_name, pe.scheme->>'type' as scheme_type,
       pe.exercise_id is not null as has_exercise_id
from program_exercises pe
join program_days d on d.id = pe.program_day_id
join programs p on p.id = d.program_id
where p.name = 'Climbing + Gym (5-day)'
order by d.order_index, pe.order_index;

-- commit;   -- uncomment after checking the result above, or `rollback;`
rollback;
