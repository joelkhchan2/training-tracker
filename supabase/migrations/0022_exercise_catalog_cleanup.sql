-- Clean-up of the shared exercise catalog (December 2026 review). Three things:
--   1. adds the well-known lifts it lacked and fills in muscle, equipment, set type and popularity for
--      the standard ones: 13 of the most used (Squat, Pull-ups, Overhead Press...) had none, so nothing could
--      rank or filter them, and 23 had the wrong set type;
--   2. merges entries that are the same exercise under two names. Where one of the names is in someone's
--      log, that name is the one kept; history of a merged name moves with it;
--   3. lowers the popularity of everything else, so that it no longer sits on top of the standard lifts.
-- No row is deleted. The rows it changes are copied to schema `maintenance` first (not reachable through
-- the API); `scripts/catalog/rollback-0022.sql` puts them back. Runs on an empty database too, where
-- step 1 gives a usable starting catalog. Safe to run again.

create schema if not exists maintenance;
revoke all on schema maintenance from public, anon, authenticated;
create table if not exists maintenance.exercises_0022 as select * from exercises;
create table if not exists maintenance.strength_sets_0022 as select id, exercise_id from strength_sets;
create table if not exists maintenance.personal_records_0022 as select * from personal_records;
create table if not exists maintenance.exercise_progress_0022 as select * from exercise_progress;
create table if not exists maintenance.favorite_exercises_0022 as select * from favorite_exercises;
create table if not exists maintenance.program_exercises_0022 as select id, exercise_id, exercise_name from program_exercises;

drop table if exists std, same_as, moves;
create temp table std (name text primary key, kind text, muscles text, equipment text, popularity int);
insert into std values
  -- squat, hinge, legs
  ('Squat','weighted','quadriceps, glutes, hamstrings','barbell',100),
  ('Barbell Front Squat','weighted','quadriceps, glutes, core','barbell',94),
  ('Goblet Squat','weighted','quadriceps, glutes','dumbbell',92),
  ('Hack Squat','weighted','quadriceps, glutes','machine',90),
  ('Box Squat','weighted','quadriceps, glutes','barbell',72),
  ('Zercher Squat','weighted','quadriceps, glutes, core','barbell',66),
  ('Bodyweight Squat','bodyweight','quadriceps, glutes','body only',84),
  ('Pistol Squat','bodyweight','quadriceps, glutes','body only',74),
  ('Leg Press','weighted','quadriceps, glutes, hamstrings','machine',97),
  ('Bulgarian Split Squat','weighted','quadriceps, glutes','dumbbell',95),
  ('Walking Lunge','weighted','quadriceps, glutes','dumbbell',90),
  ('Dumbbell Lunge','weighted','quadriceps, glutes','dumbbell',86),
  ('Barbell Lunge','weighted','quadriceps, glutes','barbell',78),
  ('Forward Lunge','bodyweight','quadriceps, glutes','body only',74),
  ('Reverse Lunge','bodyweight','quadriceps, glutes, hamstrings','body only',78),
  ('Dumbbell Step Up','weighted','quadriceps, glutes','dumbbell',80),
  ('Leg Extension','weighted','quadriceps','machine',95),
  ('Leg Curl','weighted','hamstrings','machine',93),
  ('Lying Leg Curl','weighted','hamstrings','machine',90),
  ('Nordic Hamstring Curl','bodyweight','hamstrings','body only',78),
  ('Barbell Deadlift','weighted','hamstrings, glutes, lower back','barbell',100),
  ('Romanian Deadlift','weighted','hamstrings, glutes, lower back','barbell',97),
  ('Dumbbell Romanian Deadlift','weighted','hamstrings, glutes, lower back','dumbbell',92),
  ('Single-leg Romanian Deadlift','weighted','hamstrings, glutes','dumbbell',84),
  ('Sumo Deadlift','weighted','glutes, hamstrings, quadriceps','barbell',88),
  ('Trap Bar Deadlift','weighted','quadriceps, glutes, hamstrings','barbell',88),
  ('Stiff-leg Deadlift','weighted','hamstrings, glutes, lower back','barbell',80),
  ('Rack Pull','weighted','lower back, glutes, traps','barbell',72),
  ('Good Morning','weighted','hamstrings, glutes, lower back','barbell',82),
  ('Kettlebell Swing','weighted','glutes, hamstrings','kettlebell',86),
  ('Hip Thrust','weighted','glutes, hamstrings','barbell',95),
  ('Glute Bridge','bodyweight','glutes, hamstrings','body only',84),
  ('Back Extension','bodyweight','lower back, glutes, hamstrings','body only',88),
  ('Glute Ham Raise','bodyweight','hamstrings, glutes','machine',78),
  ('Reverse Hyperextension','weighted','glutes, hamstrings, lower back','machine',68),
  ('Hip Abduction Machine','weighted','glutes, hip abductors','machine',86),
  ('Hip Adduction Machine','weighted','hip adductors','machine',86),
  ('Standing Calf Raise','weighted','calves','machine',90),
  ('Seated Calf Raise','weighted','calves','machine',88),
  ('Calf Raise','weighted','calves','body only',86),
  ('Leg Press Calf Raise','weighted','calves','machine',76),
  -- chest
  ('Bench Press','weighted','chest, triceps, shoulders','barbell',100),
  ('Incline Bench Press','weighted','chest, shoulders, triceps','barbell',95),
  ('Decline Bench Press','weighted','chest, triceps','barbell',80),
  ('Dumbbell Bench Press','weighted','chest, triceps, shoulders','dumbbell',97),
  ('Incline Dumbbell Press','weighted','chest, shoulders, triceps','dumbbell',95),
  ('Machine Chest Press','weighted','chest, triceps, shoulders','machine',90),
  ('Smith Machine Bench Press','weighted','chest, triceps, shoulders','machine',80),
  ('Floor Press','weighted','chest, triceps','barbell',70),
  ('Dumbbell Fly','weighted','chest','dumbbell',88),
  ('Incline Dumbbell Fly','weighted','chest','dumbbell',82),
  ('Cable Crossover','weighted','chest','cable',90),
  ('Incline Cable Fly','weighted','chest','cable',78),
  ('Machine Chest Fly','weighted','chest','machine',90),
  ('Push-ups','bodyweight','chest, triceps, shoulders','body only',98),
  ('Incline Push-up','bodyweight','chest, triceps, shoulders','body only',74),
  ('Diamond Push-up','bodyweight','triceps, chest','body only',74),
  ('Parallel Bar Dips','bodyweight','chest, triceps, shoulders','body only',94),
  ('Ring Dips','bodyweight','chest, triceps, shoulders','body only',72),
  ('Bench Dips','bodyweight','triceps, chest','body only',76),
  ('Machine Dips','weighted','triceps, chest','machine',72),
  -- back
  ('Pull-ups','bodyweight','lats, biceps, back','body only',99),
  ('Chin-ups','bodyweight','lats, biceps','body only',96),
  ('Neutral-grip Pull-up','bodyweight','lats, biceps','body only',84),
  ('Wide-grip Pull-up','bodyweight','lats, back','body only',80),
  ('Assisted Pull-up','weighted','lats, biceps','machine',80),
  ('Scapular Pull-ups','bodyweight','lats, traps','body only',70),
  ('Muscle-up','bodyweight','lats, chest, triceps','body only',74),
  ('Lat Pull-down','weighted','lats, biceps','cable',97),
  ('Close-grip Lat Pull-down','weighted','lats, biceps','cable',82),
  ('Straight-arm Pull-down','weighted','lats','cable',82),
  ('Machine Pulldown','weighted','lats, biceps','machine',80),
  ('Barbell Row','weighted','back, lats, biceps','barbell',97),
  ('Pendlay Row','weighted','back, lats','barbell',86),
  ('Dumbbell Row','weighted','lats, back, biceps','dumbbell',96),
  ('T-Bar Row','weighted','back, lats, biceps','barbell',88),
  ('Seated Cable Rows','weighted','back, lats, biceps','cable',95),
  ('Chest-Supported Row','weighted','back, lats, rear delts','machine',88),
  ('Machine Seated Row','weighted','back, lats','machine',84),
  ('Inverted Row','bodyweight','back, lats, biceps','body only',82),
  ('Barbell Shrug','weighted','traps','barbell',84),
  ('Dumbbell Shrug','weighted','traps','dumbbell',84),
  -- shoulders
  ('Overhead Press','weighted','shoulders, triceps, core','barbell',99),
  ('Dumbbell Shoulder Press','weighted','shoulders, triceps','dumbbell',96),
  ('Machine Shoulder Press','weighted','shoulders, triceps','machine',88),
  ('Arnold Press','weighted','shoulders, triceps','dumbbell',84),
  ('Push Press','weighted','shoulders, triceps, quadriceps','barbell',80),
  ('Landmine Press','weighted','shoulders, chest, triceps','barbell',74),
  ('Handstand Push-up','bodyweight','shoulders, triceps','body only',74),
  ('Pike Push-up','bodyweight','shoulders, triceps','body only',74),
  ('Lateral Raise','weighted','shoulders','dumbbell',96),
  ('Cable Lateral Raise','weighted','shoulders','cable',86),
  ('Machine Lateral Raise','weighted','shoulders','machine',80),
  ('Dumbbell Front Raise','weighted','shoulders','dumbbell',80),
  ('Upright Row','weighted','shoulders, traps','barbell',78),
  ('Face Pulls','weighted','rear delts, traps','cable',94),
  ('Dumbbell Rear Delt Fly','weighted','rear delts','dumbbell',86),
  ('Machine Rear Delt Fly','weighted','rear delts','machine',86),
  ('External Rotation','weighted','rotator cuff, shoulders','cable',80),
  ('Internal Rotation','weighted','rotator cuff, shoulders','cable',70),
  -- arms
  ('Barbell Curl','weighted','biceps','barbell',94),
  ('Dumbbell Curl','weighted','biceps','dumbbell',96),
  ('Bicep Curl','weighted','biceps','dumbbell',84),
  ('Ez-bar Curl','weighted','biceps','ez curl bar',90),
  ('Dumbbell Hammer Curl','weighted','biceps, forearms','dumbbell',94),
  ('Dumbbell Incline Curl','weighted','biceps','dumbbell',86),
  ('Preacher Curl','weighted','biceps','barbell',88),
  ('Concentration Curl','weighted','biceps','dumbbell',80),
  ('Cable Curl','weighted','biceps','cable',88),
  ('Machine Bicep Curl','weighted','biceps','machine',80),
  ('Triceps Pushdown','weighted','triceps','cable',95),
  ('Cable Rope Pushdown','weighted','triceps','cable',90),
  ('Cable Overhead Triceps Extension','weighted','triceps','cable',90),
  ('Dumbbell Overhead Tricep Extension','weighted','triceps','dumbbell',86),
  ('Ez Bar Skull Crusher','weighted','triceps','ez curl bar',90),
  ('Barbell Skull Crusher','weighted','triceps','barbell',84),
  ('Close-grip Bench Press','weighted','triceps, chest','barbell',90),
  ('Triceps Kickback','weighted','triceps','dumbbell',76),
  -- forearms and grip
  ('Barbell Wrist Curl','weighted','forearms','barbell',76),
  ('Dumbbell Wrist Curl','weighted','forearms','dumbbell',76),
  ('Barbell Wrist Extension','weighted','forearms','barbell',70),
  ('Dumbbell Wrist Extension','weighted','forearms','dumbbell',70),
  ('Barbell Reverse Curl','weighted','forearms, biceps','barbell',76),
  ('Farmer''s Carry','timed','forearms, traps, core','dumbbell',86),
  ('Dead Hang','timed','forearms, lats','body only',86),
  ('Hangboard Hang','timed','forearms','body only',74),
  -- core
  ('Plank','timed','abs, obliques','body only',95),
  ('Side Plank','timed','obliques, abs','body only',86),
  ('Copenhagen Plank','timed','hip adductors, obliques','body only',74),
  ('Hollow Body Hold','timed','abs','body only',82),
  ('L-sit','timed','abs, hip flexors','body only',76),
  ('Hanging Leg Raises','bodyweight','abs, hip flexors','body only',93),
  ('Hanging Knee Raises','bodyweight','abs, hip flexors','body only',88),
  ('Toe to Bars','bodyweight','abs, hip flexors, lats','body only',84),
  ('Laying Leg Raises','bodyweight','abs, hip flexors','body only',82),
  ('Crunches','bodyweight','abs','body only',90),
  ('Situp','bodyweight','abs, hip flexors','body only',88),
  ('Decline Sit-up','bodyweight','abs, hip flexors','body only',76),
  ('Reverse Crunch','bodyweight','abs','body only',78),
  ('Bicycle Crunch','bodyweight','abs, obliques','body only',82),
  ('V-up','bodyweight','abs, hip flexors','body only',74),
  ('Cable Crunch','weighted','abs','cable',92),
  ('Ab Crunch Machine','weighted','abs','machine',82),
  ('Ab Wheel Roll-out','bodyweight','abs, lats','body only',90),
  ('Russian Twist','bodyweight','obliques, abs','body only',86),
  ('Pallof Press','weighted','obliques, abs','cable',80),
  ('Dead Bug','bodyweight','abs','body only',80),
  ('Mountain Climber','bodyweight','abs, hip flexors','body only',80),
  -- power and whole body
  ('Power Clean','weighted','hamstrings, glutes, traps','barbell',82),
  ('Clean and Jerk','weighted','hamstrings, shoulders, quadriceps','barbell',76),
  ('Snatch','weighted','hamstrings, shoulders, traps','barbell',74),
  ('Thruster','weighted','quadriceps, shoulders','barbell',76),
  ('Burpee','bodyweight','quadriceps, chest','body only',80),
  ('Box Jump','bodyweight','quadriceps, glutes, calves','body only',78);

create temp table same_as (alias text primary key, name text);
insert into same_as (name, alias) select v.name, trim(a) from (values
  ('Squat','Barbell Squat'),
  ('Barbell Deadlift','Deadlift'),
  ('Romanian Deadlift','Barbell Romanian Deadlift'),
  ('Hip Thrust','Barbell Hip Thrust'),
  ('Leg Press','Machine Leg Press; Seated Leg Press'),
  ('Single-leg Leg Press','Single-leg Press'),
  ('Leg Extension','Machine Leg Extension'),
  ('Leg Curl','Machine Hamstring Curl'),
  ('Machine Seated Leg Curl','Seated Leg Curl; Machine Seated Hamstring Curl'),
  ('Standing Leg Curl','Machine Standing Hamstring Curl'),
  ('Standing Calf Raise','Standing Calf Raise Machine'),
  ('Seated Calf Raise','Machine Seated Calf Raise'),
  ('Barbell Calf Raises','Standing Barbell Calf Raise'),
  ('Dumbbell Calf Raise','Standing Dumbbell Calf Raise'),
  ('Cable Calve Raise','Cable Bar Calve Raise'),
  ('Cable Hip Abduction','Cable Standing Hip Abduction'),
  ('Cable Hip Adduction','Cable Standing Hip Adduction'),
  ('Back Extension','Lower Back Extensions 2; Lower Back Extensions 3; Lower Back Extensions 4'),
  ('Machine Back Extension','Seated Back Extension'),
  ('Natural Glute Ham Raise','Floor Glute-ham Raise'),
  ('Reverse Hyperextension','Machine Reverse Hyperextension'),
  ('Bench Press','Barbell Bench Press'),
  ('Machine Chest Press','Machine Flat Chest Press; Machine Bench Press; Chest Press Machine (selectorized)'),
  ('Leverage Incline Chest Press','Lever Incline Chest Press'),
  ('Smith Machine Bench Press','Smith Machine Chest Press'),
  ('Smith Machine Decline Press','Decline Smith Press'),
  ('Dumbbell Fly','Dumbbell Chest Fly'),
  ('Incline Dumbbell Fly','Dumbbell Incline Chest Fly'),
  ('Machine Chest Fly','Machine Fly; Machine Pec Fly'),
  ('Cable Crossover','Cable Pec Fly; Shoulder-height Cable Fly; Double Cable Chest Fly'),
  ('Low Cable Crossover','Low-cable Cross-over'),
  ('Incline Cable Fly','Incline Cable Flye; Cable Incline Chest Fly'),
  ('Lying Cable Chest Fly','Cable Bench Chest Fly'),
  ('Push-ups','Push Up'),
  ('Chin-ups','Chin-up'),
  ('Overhead Press','Military Press'),
  ('Dumbbell Shoulder Press','Dumbbell Overhead Press'),
  ('Smith Machine Overhead Press','Smith Machine Shoulder Press'),
  ('Smith Machine Shrug','Smith Machine Standing Shrugs'),
  ('Dumbbell Shrug','Standing Dumbbell Shrug'),
  ('Lateral Raise','Dumbbell Lateral Raise; Side Lateral Raise'),
  ('Seated Lateral Raise','Seated Dumbbell Lateral Raise; Seated Side Lateral Raise; Seated Dumbbell Side Raise'),
  ('Dumbbell Front Raise','Front Two-dumbbell Raise; Alternating Dumbbell Front Raise'),
  ('Front Cable Raise','Cable Rope Front Raise; Cable Bar Front Raise'),
  ('Machine Rear Delt Fly','Machine Reverse Fly; Pec-deck Reverse Fly'),
  ('Face Pulls','Cable Face Pull; Cable Rope Face Pull; Cable Bar Face Pull; Standing Face Pull; Seated Face Pull; Cable Seated Face Pull'),
  ('Band Face Pull','Resistance Band Face Pull; Band High Face Pull'),
  ('Band Lateral Raise','Lateral Raise - With Bands; Resistance Band Lateral Raise; Band Low Lateral Raise; Band Mid Lateral Raise'),
  ('Band Chest Fly','Resistance Band Chest Fly; Band Bench Fly'),
  ('Band Rear Delt Fly','Resistance Band Reverse Fly'),
  ('Band Curl','Resistance Band Bicep Curl; Standing Band Biceps Curl'),
  ('Band Calf Raise','Calf Raises - With Bands'),
  ('Band Crunch','Banded Crunch'),
  ('Dumbbell Curl','Dumbbell Bicep Curl; Alternating Biceps Curl; Dumbbell Alternate Bicep Curl; Standing Alternating Biceps Curl; Standing Biceps Curl'),
  ('Seated Dumbbell Curl','Seated Biceps Curl; Seated Dumbbell Biceps Curl; Seated Alternating Biceps Curl'),
  ('Barbell Curl','Barbell Bicep Curl; Standing Barbell Curl'),
  ('Ez-bar Curl','Standing Ez-bar Curl'),
  ('Dumbbell Hammer Curl','Hammer Curl; Alternate Hammer Curl; Standing Alternating Hammer Curl'),
  ('Seated Hammer Curl','Seated Biceps Hammer Curl'),
  ('Incline Hammer Curl','Dumbbell Incline Hammer Curl'),
  ('Dumbbell Incline Curl','Incline Dumbbell Biceps Curl; Alternate Incline Dumbbell Curl; Flexor Incline Dumbbell Curls'),
  ('Concentration Curl','Dumbbell Concentration Curl; Seated Dumbbell Concentration Curl'),
  ('Barbell Drag Curl','Drag Curl'),
  ('Barbell Reverse Curl','Reverse-grip Barbell Curl'),
  ('Dumbbell Reverse Curl','Reverse-grip Dumbbell Curl; Standing Dumbbell Reverse Curl'),
  ('Cable Curl','Cable Bar Curl; Cable Straight-bar Curl; Standing Biceps Cable Curl'),
  ('Lying Cable Curl','Lying Cable Biceps Curl; Cable Supine Bicep Curl'),
  ('Barbell Wrist Curl','Barbell Seated Wrist Curl'),
  ('Finger Curls','Seated Finger Curl'),
  ('Cable Overhead Triceps Extension','Rope Overhead Triceps Extension'),
  ('Dumbbell Overhead Tricep Extension','Standing Dumbbell Triceps Extension'),
  ('Barbell Skull Crusher','Barbell Laying Triceps Extensions'),
  ('Plank','Forearm Plank; Bodyweight Forearm Plank; Elbow Plank'),
  ('Side Plank','Bodyweight Side Plank; Elbow Side Plank'),
  ('Copenhagen Plank','Bodyweight Copenhagen Plank'),
  ('Long Lever Plank','Long Lever Forearm Plank'),
  ('Plank Up-down','Bodyweight Plank Up Down'),
  ('Plank Walk-out','Bodyweight Standing Walkout Plank'),
  ('Situp','Bodyweight Sit Up'),
  ('Crunches','Crunch'),
  ('Reverse Crunch','Bodyweight Reverse Crunch; Bent-knee Reverse Crunch'),
  ('Bicycle Crunch','Bodyweight Bicycle Crunch; Air Bike'),
  ('Russian Twist','Bodyweight Russian Twist'),
  ('Oblique Crunch','Oblique Crunches; Bodyweight Oblique Crunch'),
  ('Cocoon Crunch','Bodyweight Cocoon Crunch'),
  ('Cross-body Crunch','Cross Crunch'),
  ('Cable Crunch','Rope Crunch; Cable Kneeling Crunch; Cable Rope Kneeling Crunch; Kneeling Cable Crunches; Cable Rope Crunch; Cable Bar Kneeling Crunch'),
  ('Cable Standing Crunch','Cable Rope Standing Crunch; Cable Bar Standing Crunch'),
  ('Ab Crunch Machine','Machine Crunch'),
  ('Hanging Leg Raises','Bar Hanging Leg Raise'),
  ('Hanging Knee Raises','Bar Hanging Knee Raise'),
  ('Laying Leg Raises','Bodyweight Supine Leg Raise'),
  ('Laying Alternating Leg Raise','Alternating Lying Leg Raise'),
  ('Shuttle Run','Shuttle Run Training')
) v(name, list), unnest(string_to_array(v.list, ';')) a;

-- 1. standard lifts
insert into exercises (user_id, name, exercise_type, primary_muscles, equipment, popularity, is_active)
  select null, s.name, s.kind, s.muscles, s.equipment, s.popularity, true from std s
   where not exists (select 1 from exercises e where e.user_id is null and lower(e.name) = lower(s.name));
update exercises e set exercise_type = s.kind, primary_muscles = s.muscles, equipment = s.equipment, popularity = s.popularity
  from std s where e.user_id is null and e.canonical_id is null and e.name = s.name;

-- 3. everything else ranks below them
update exercises e set popularity = least(coalesce(e.popularity, 40), 40)
  where e.user_id is null and not exists (select 1 from std s where s.name = e.name);

-- 2. merges: catalog names, plus custom exercises named exactly like a shared one
create temp table moves as
  select a.id as from_id, c.id as into_id, c.name as into_name
    from same_as m
    join exercises a on a.user_id is null and a.canonical_id is null and a.name = m.alias
    join exercises c on c.user_id is null and c.canonical_id is null and c.name = m.name
  union
  select o.id, c.id, c.name from exercises o
    join exercises c on c.user_id is null and c.canonical_id is null and lower(c.name) = lower(o.name)
   where o.user_id is not null and o.canonical_id is null;

update exercises e set canonical_id = m.into_id from moves m where e.id = m.from_id or e.canonical_id = m.from_id;

update strength_sets s set exercise_id = m.into_id from moves m where s.exercise_id = m.from_id;
update program_exercises p set exercise_id = m.into_id, exercise_name = m.into_name from moves m where p.exercise_id = m.from_id;

delete from personal_records p using (
  select r.id, row_number() over (partition by r.user_id, coalesce(m.into_id, r.exercise_id), r.pr_type order by r.value desc, r.date_achieved, r.id) as place
    from personal_records r left join moves m on m.from_id = r.exercise_id
) x where x.id = p.id and x.place > 1;
update personal_records p set exercise_id = m.into_id from moves m where p.exercise_id = m.from_id;

delete from exercise_progress p using (
  select r.id, row_number() over (partition by r.user_id, r.program_id, coalesce(m.into_id, r.exercise_id) order by r.updated_at desc, r.id) as place
    from exercise_progress r left join moves m on m.from_id = r.exercise_id
) x where x.id = p.id and x.place > 1;
update exercise_progress p set exercise_id = m.into_id from moves m where p.exercise_id = m.from_id;

insert into favorite_exercises (user_id, exercise_id, created_at)
  select f.user_id, m.into_id, min(f.created_at) from favorite_exercises f join moves m on m.from_id = f.exercise_id group by 1, 2
  on conflict do nothing;
delete from favorite_exercises f using moves m where f.exercise_id = m.from_id;

-- Everything or nothing: any of these undoes the whole migration.
do $$ begin
  if exists (select 1 from exercises a join exercises c on c.id = a.canonical_id where c.canonical_id is not null) then
    raise exception 'an alias points to another alias'; end if;
  if exists (select 1 from strength_sets s join exercises e on e.id = s.exercise_id where e.canonical_id is not null) then
    raise exception 'a logged set still points to a merged name'; end if;
end $$;
drop table std, same_as, moves;
