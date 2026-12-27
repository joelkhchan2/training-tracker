-- Lets a user join two exercises that are the same thing under different names. Everything they
-- logged, their records, favorites, program slots and working weights move from `p_from` to `p_into`
-- in one transaction, and only theirs: other users' rows are never touched. Rows of their own
-- (custom exercises) become aliases of the target, so the old name keeps resolving to it.
create or replace function merge_exercises(p_from uuid[], p_into uuid)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_into uuid;
  v_name text;
  v_from uuid[];
  v_moved integer;
begin
  if v_user is null then raise exception 'Not signed in'; end if;

  -- An alias is never a target: follow it to the exercise it stands for.
  select coalesce(e.canonical_id, e.id) into v_into
    from exercises e where e.id = p_into and (e.user_id is null or e.user_id = v_user);
  select name into v_name from exercises where id = v_into and (user_id is null or user_id = v_user);
  if v_name is null then raise exception 'Exercise not found'; end if;

  select array_agg(id) into v_from from exercises
    where id = any(p_from) and id <> v_into and (user_id is null or user_id = v_user);
  if v_from is null then raise exception 'Nothing to merge'; end if;

  update strength_sets set exercise_id = v_into where user_id = v_user and exercise_id = any(v_from);
  get diagnostics v_moved = row_count;

  -- One record per type may remain: the best, and of equal ones the earliest.
  delete from personal_records p using (
    select id, row_number() over (partition by pr_type order by value desc, date_achieved, id) as place
      from personal_records where user_id = v_user and exercise_id = any(v_from || v_into)
  ) r where p.id = r.id and r.place > 1;
  update personal_records set exercise_id = v_into where user_id = v_user and exercise_id = any(v_from);

  -- One working weight per program: the latest.
  delete from exercise_progress p using (
    select id, row_number() over (partition by program_id order by updated_at desc, id) as place
      from exercise_progress where user_id = v_user and exercise_id = any(v_from || v_into)
  ) r where p.id = r.id and r.place > 1;
  update exercise_progress set exercise_id = v_into where user_id = v_user and exercise_id = any(v_from);

  insert into favorite_exercises (user_id, exercise_id, created_at)
    select v_user, v_into, min(created_at) from favorite_exercises
     where user_id = v_user and exercise_id = any(v_from) having count(*) > 0
    on conflict do nothing;
  delete from favorite_exercises where user_id = v_user and exercise_id = any(v_from);

  update program_exercises pe set exercise_id = v_into, exercise_name = v_name
    from program_days d join programs p on p.id = d.program_id
   where d.id = pe.program_day_id and p.user_id = v_user and pe.exercise_id = any(v_from);

  -- No chains: what pointed to a merged row points straight to the target.
  update exercises set canonical_id = v_into
   where user_id = v_user and id <> v_into and (id = any(v_from) or canonical_id = any(v_from));

  return v_moved;
end $$;

revoke all on function merge_exercises(uuid[], uuid) from public, anon;
grant execute on function merge_exercises(uuid[], uuid) to authenticated;
