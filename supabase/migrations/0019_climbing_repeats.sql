-- supabase/migrations/0019_climbing_repeats.sql
-- Separate repeats (problems already sent before) from new problems on climbing_sends, so
-- progress can be measured on new problems only (repeats inflate send rate).
--
-- `count` / `attempts` stay the per-grade TOTALS (new + repeat), so every existing reader
-- (History, session detail, the max_v_grade PR) is unchanged. `repeat_count` /
-- `repeat_attempts` are the repeat share; new = total - repeat. NULL = not recorded (every row
-- before this migration, or a save from an older cached client); it is not the same as 0.
--
-- NOT auto-applied to the hosted project: apply manually after the PR merges, after confirming.

alter table climbing_sends add column if not exists repeat_count integer;
alter table climbing_sends add column if not exists repeat_attempts integer;

alter table climbing_sends add constraint climbing_sends_repeat_both_or_neither
  check ((repeat_count is null) = (repeat_attempts is null));
alter table climbing_sends add constraint climbing_sends_repeat_within_totals
  check (
    repeat_count is null
    or (
      repeat_count >= 0
      and repeat_count <= count
      and repeat_attempts >= repeat_count
      and attempts - repeat_attempts >= count - repeat_count
    )
  );

-- log_climbing: 0017 body, with the repeat split read from each p_sends element
-- (`repeat_count`, `repeat_attempts`). Same signature, so CREATE OR REPLACE (no drop needed).
create or replace function log_climbing(
  p_client_id text,
  p_date date,
  p_notes text,
  p_sends jsonb,
  p_next_cursor jsonb default null,
  p_last_advance_key text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_session_id uuid;
  v_send jsonb;
  v_exercise_id uuid;
  v_session_high integer;
  v_prev numeric;
  v_new_max numeric;
  v_count integer;
  v_rep_count integer;
  v_rep_attempts integer;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'log_climbing requires an authenticated user';
  end if;

  if p_sends is null or jsonb_array_length(p_sends) = 0 then
    raise exception 'log_climbing requires at least one send';
  end if;

  insert into sessions (user_id, client_id, discipline, date, notes, status)
  values (v_uid, p_client_id, 'climbing', coalesce(p_date, current_date), p_notes, 'completed')
  on conflict (user_id, client_id) do update set
    discipline = excluded.discipline,
    date = excluded.date,
    notes = excluded.notes,
    status = excluded.status
  returning id into v_session_id;

  delete from climbing_sends where session_id = v_session_id and user_id = v_uid;

  for v_send in select * from jsonb_array_elements(p_sends)
  loop
    v_count := (v_send->>'count')::integer;
    -- Repeat split: only when the client sent it. Absent keys (an older cached client) keep the
    -- row's split NULL = unknown, exactly like every row logged before this migration.
    if v_send ? 'repeat_count' then
      v_rep_count := least(greatest(coalesce((v_send->>'repeat_count')::integer, 0), 0), v_count);
      v_rep_attempts := greatest(coalesce((v_send->>'repeat_attempts')::integer, 0), v_rep_count);
    else
      v_rep_count := null;
      v_rep_attempts := null;
    end if;
    insert into climbing_sends (user_id, session_id, grade_system, grade, count, attempts, repeat_count, repeat_attempts)
    values (
      v_uid, v_session_id, 'v_scale', v_send->>'grade',
      v_count,
      -- Totals stay new + repeat. Clamp so attempts >= count and new attempts >= new sends.
      greatest(
        v_count,
        coalesce((v_send->>'attempts')::integer, 0),
        v_count - coalesce(v_rep_count, 0) + coalesce(v_rep_attempts, 0)
      ),
      v_rep_count,
      v_rep_attempts
    );
  end loop;

  -- Highest numeric grade this session AMONG SENT GRADES (count > 0), regex-guarded so
  -- 'VX'/garbage yields null, not 22P02. Projecting-only (count = 0) rows never set a PR.
  select max(case when grade ~ '^V[0-9]+$' then (substring(grade from 2))::int end)
    into v_session_high
    from climbing_sends
   where session_id = v_session_id and user_id = v_uid and grade_system = 'v_scale' and count > 0;

  select id into v_exercise_id from exercises where name = 'Climbing' and user_id is null limit 1;

  select value into v_prev
    from personal_records
   where user_id = v_uid and exercise_id = v_exercise_id and pr_type = 'max_v_grade';

  if v_session_high is not null and v_exercise_id is not null then
    insert into personal_records
      (user_id, exercise_id, pr_type, value, previous_value, date_achieved, session_id)
    values
      (v_uid, v_exercise_id, 'max_v_grade', v_session_high, v_prev,
       coalesce(p_date, current_date), v_session_id)
    on conflict (user_id, exercise_id, pr_type) do update set
      value = excluded.value,
      previous_value = personal_records.value,
      date_achieved = excluded.date_achieved,
      session_id = excluded.session_id
    where personal_records.value < excluded.value;
  end if;

  select value into v_new_max
    from personal_records
   where user_id = v_uid and exercise_id = v_exercise_id
     and pr_type = 'max_v_grade' and session_id = v_session_id;

  -- Advance block goes HERE — after all PR writes, before the return. Identical to
  -- log_cardio's, including the last_advance_key no-op gate.
  if p_next_cursor is not null then
    update program_state
       set cursor = p_next_cursor, last_advance_key = p_last_advance_key, updated_at = now()
     where user_id = v_uid
       and (last_advance_key is distinct from p_last_advance_key);
  end if;

  return jsonb_build_object(
    'session_id', v_session_id,
    'new_max_grade', v_new_max,
    'previous_max_grade', v_prev
  );
end;
$$;

grant execute on function log_climbing(text, date, text, jsonb, jsonb, text) to authenticated;
