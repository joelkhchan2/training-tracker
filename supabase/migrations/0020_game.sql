-- 0020_game.sql — RPG game layer: persisted game document + daily quest completions.
--
-- Almost everything in the game (XP, levels, achievements, chests earned, weekly streak) is
-- DERIVED client-side from existing training history (src/domain/game/engine.ts), so it is
-- retroactive and recomputable. Only two things need storage:
--
--   game_state              one jsonb document per user: inventory, equip log, opened chests,
--                           shop purchases/sales, token uses, quest targets. Written as a whole
--                           with optimistic concurrency on `version` (update ... where version = n)
--                           so two devices cannot silently overwrite each other.
--   game_quest_completions  one row per (user, local date, quest) the user tapped done.
--
-- Both are single-table own-row writes, so plain RLS + direct upsert/update, no RPC.
-- New tables inherit the anon/authenticated DML grants from 0003_grants.sql's default privileges.
--
-- NOT auto-applied to prod: apply manually (Supabase MCP apply_migration or the dashboard)
-- after the PR merges.

create table game_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  version integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table game_state enable row level security;
create policy "own game_state - all" on game_state for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create trigger game_state_updated before update on game_state
  for each row execute function set_updated_at();

create table game_quest_completions (
  user_id uuid not null references auth.users(id) on delete cascade,
  quest_date date not null,
  quest_key text not null check (quest_key in ('pushups', 'pullups', 'steps10k')),
  completed_at timestamptz not null default now(),
  primary key (user_id, quest_date, quest_key)
);
alter table game_quest_completions enable row level security;
create policy "own game_quest_completions - all" on game_quest_completions for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
