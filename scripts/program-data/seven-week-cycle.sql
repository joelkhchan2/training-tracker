-- ONE-OFF DATA CHANGE, not a schema migration. Do not put in supabase/migrations/.
-- Run manually against the hosted project only after confirming (see CLAUDE.md "Applying a
-- migration to prod": nothing here runs in CI).
--
-- Converts the "Climbing + Gym (5-day)" program from a 4-week cycle (3 loading weeks + deload)
-- into a 7-week cycle: two 3-week waves, then the deload as week 7 (a deload every 7th week).
-- Needs the `bumpAfterWeeks` progression-rule support (isTmBumpDue) so training maxes still bump
-- after each wave (weeks 3 and 6) rather than only once per 7-week cycle.
--
--   new weeks = [old1, old2, old3, old1, old2, old3, old4]
--
-- Only `percentage` schemes with exactly 4 weeks are touched (idempotent: re-running finds none).
-- The cursor is moved from week 4 to week 7 ONLY if it is currently on week 4, so a user who is
-- on the old deload week stays on the deload (new week 4 would otherwise be a loading week).
-- Verified read-only against the prod rows on 2026-12-07: 4 percentage exercises convert to 7
-- weeks, new week 7 == old week 4, new weeks 4 and 6 == old weeks 1 and 3.

begin;

with prog as (
  select id from programs where name = 'Climbing + Gym (5-day)'
), t as (
  select pe.id, pe.scheme->'weeks' w
  from program_exercises pe
  join program_days d on d.id = pe.program_day_id
  where d.program_id in (select id from prog)
    and pe.scheme->>'type' = 'percentage'
    and jsonb_array_length(pe.scheme->'weeks') = 4
)
update program_exercises pe
set scheme = jsonb_set(
  pe.scheme, '{weeks}',
  jsonb_build_array(t.w->0, t.w->1, t.w->2, t.w->0, t.w->1, t.w->2, t.w->3)
)
from t
where pe.id = t.id;

update programs
set progression_rule = jsonb_set(progression_rule, '{bumpAfterWeeks}', '[3,6]'::jsonb)
where name = 'Climbing + Gym (5-day)'
  and progression_rule->>'type' = 'cycle_tm_bump';

update program_state
set cursor = jsonb_set(cursor, '{week}', '7'::jsonb),
    last_advance_key = null
where active_program_id in (select id from programs where name = 'Climbing + Gym (5-day)')
  and cursor->>'week' = '4';

-- Check before committing: expect 4 rows of length 7, the rule with bumpAfterWeeks [3,6], week 7.
select pe.exercise_name, jsonb_array_length(pe.scheme->'weeks') as weeks
from program_exercises pe join program_days d on d.id = pe.program_day_id
join programs p on p.id = d.program_id
where p.name = 'Climbing + Gym (5-day)' and pe.scheme->>'type' = 'percentage';
select progression_rule from programs where name = 'Climbing + Gym (5-day)';
select cursor from program_state ps join programs p on p.id = ps.active_program_id where p.name = 'Climbing + Gym (5-day)';

-- commit;   -- uncomment after checking the three result sets above, or `rollback;`
rollback;
