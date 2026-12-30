-- supabase/migrations/0023_cardio_seconds.sql
-- Cardio time to the second (a 5 km run in 27:52, not "28 min").
--
-- cardio_activities.duration_seconds is the exact time. NULL means only whole minutes are known
-- (rows from before this migration, or saved by an older cached client), so never read it as 0.
-- duration_minutes stays, rounded, for older clients and for the game, which counts whole minutes.
-- Additive and safe to run before the app that uses it is deployed.
alter table cardio_activities add column if not exists duration_seconds integer
  check (duration_seconds is null or duration_seconds > 0);

-- CREATE OR REPLACE cannot add an argument, so drop and recreate (as 0017 did). The 0017 body, plus
-- p_duration_seconds last and optional: a client that does not send it still works.
drop function if exists log_cardio(text, date, text, integer, numeric, text, jsonb, text);
create function log_cardio(
  p_client_id text,
  p_date date,
  p_activity text,
  p_duration_minutes integer,
  p_distance_km numeric,
  p_notes text,
  p_next_cursor jsonb default null,
  p_last_advance_key text default null,
  p_duration_seconds integer default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_session_id uuid;
  -- The exact time decides the minutes; a very short effort still counts as one.
  v_minutes integer := case when p_duration_seconds is null then p_duration_minutes
                            else greatest(1, round(p_duration_seconds / 60.0)::integer) end;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'log_cardio requires an authenticated user';
  end if;

  insert into sessions (user_id, client_id, discipline, date, duration_minutes, status)
  values (v_uid, p_client_id, 'cardio', coalesce(p_date, current_date), v_minutes, 'completed')
  on conflict (user_id, client_id) do update set
    discipline = excluded.discipline,
    date = excluded.date,
    duration_minutes = excluded.duration_minutes,
    status = excluded.status
  returning id into v_session_id;

  delete from cardio_activities where session_id = v_session_id and user_id = v_uid;

  insert into cardio_activities (user_id, session_id, activity, duration_minutes, duration_seconds, distance_km, notes)
  values (v_uid, v_session_id, p_activity, v_minutes, p_duration_seconds, p_distance_km, p_notes);

  -- Same gated cursor advance as 0017.
  if p_next_cursor is not null then
    update program_state
       set cursor = p_next_cursor, last_advance_key = p_last_advance_key, updated_at = now()
     where user_id = v_uid
       and (last_advance_key is distinct from p_last_advance_key);
  end if;

  return v_session_id;
end;
$$;

grant execute on function
  log_cardio(text, date, text, integer, numeric, text, jsonb, text, integer) to authenticated;
