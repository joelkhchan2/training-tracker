-- Undoes 0022_exercise_catalog_cleanup.sql from the copies it took. Anything logged since keeps its
-- exercise, except that lifts 0022 added are only hidden, not deleted, because they may be in use.
begin;
update exercises e set exercise_type = b.exercise_type, primary_muscles = b.primary_muscles, equipment = b.equipment,
       popularity = b.popularity, canonical_id = b.canonical_id
  from maintenance.exercises_0022 b where b.id = e.id;
update strength_sets s set exercise_id = b.exercise_id from maintenance.strength_sets_0022 b where b.id = s.id and s.exercise_id is distinct from b.exercise_id;
update program_exercises p set exercise_id = b.exercise_id, exercise_name = b.exercise_name from maintenance.program_exercises_0022 b where b.id = p.id;
update personal_records p set exercise_id = b.exercise_id from maintenance.personal_records_0022 b where b.id = p.id and p.exercise_id is distinct from b.exercise_id;
insert into personal_records select b.* from maintenance.personal_records_0022 b on conflict do nothing;
update exercise_progress p set exercise_id = b.exercise_id from maintenance.exercise_progress_0022 b where b.id = p.id and p.exercise_id is distinct from b.exercise_id;
insert into exercise_progress select b.* from maintenance.exercise_progress_0022 b on conflict do nothing;
insert into favorite_exercises select b.* from maintenance.favorite_exercises_0022 b on conflict do nothing;
update exercises e set is_active = false where e.user_id is null and not exists (select 1 from maintenance.exercises_0022 b where b.id = e.id)
  and not exists (select 1 from strength_sets s where s.exercise_id = e.id) and not exists (select 1 from program_exercises p where p.exercise_id = e.id);
commit;
