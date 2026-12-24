-- 0020_game.sql — RPG game layer: append-only game event log + daily quest completions.
--
-- Almost everything in the game (XP, levels, achievements, chests earned, weekly streak, arena
-- energy) is DERIVED client-side from existing training history (src/domain/game/engine.ts), so it
-- is retroactive and recomputable. Only two things are stored:
--
--   game_events             append-only log of game actions' results (chest opened, item gained
--                           or changed, equip, purchase, sale, token use, shop roll, quest
--                           target change, arena claim). The client state is the pure fold of
--                           these rows (src/domain/game/events.ts). Rows are never updated or
--                           deleted: RLS grants select + insert only, so writes stay O(1) no
--                           matter how long the history gets and nothing can be silently
--                           rewritten. Ids are chosen by the client so retries and cross-device
--                           double-opens collide on the primary key instead of applying twice.
--   game_quest_completions  one row per (user, local date, quest) the user tapped done.
--
-- Single-table own-row writes, so plain RLS, no RPC. New tables inherit the anon/authenticated
-- DML grants from 0003_grants.sql's default privileges; the policies below are what restrict
-- game_events to select + insert.
--
-- NOT auto-applied to prod: apply manually (Supabase MCP apply_migration or the dashboard)
-- after the PR merges.

create table game_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 200),
  at timestamptz not null,
  delta jsonb not null check (jsonb_typeof(delta) = 'object' and delta ? 't'),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index game_events_user_at on game_events (user_id, at, id);
alter table game_events enable row level security;
create policy "own game_events - select" on game_events for select using (auth.uid() = user_id);
create policy "own game_events - insert" on game_events for insert with check (auth.uid() = user_id);
-- No update or delete policy: the log is append-only for clients.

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
