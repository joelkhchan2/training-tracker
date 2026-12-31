# CLAUDE.md — working guide for training-tracker

Orientation for AI agents (and humans) working in this repo. Read this before making changes. It covers what the app is, how the code is laid out, the backend model, how to build/test/ship, and the conventions and gotchas that are not obvious from the code.

## What this is

A general multi-discipline training tracker (strength, climbing, cardio) for logging workouts, running strength programs, and tracking PRs. It is a client-only React PWA backed by Supabase, installable and deployed to GitHub Pages.

- **Live app:** https://joelkhchan2.github.io/training-tracker/
- **GitHub:** `joelkhchan2/training-tracker`
- **Disciplines with a shipped UI:** strength, climbing, cardio. `calisthenics` and `daily_checkins` exist as DB tables and in the `Discipline` type (`src/domain/types.ts`) but have **no feature folder or route yet**, so they are not user-reachable. Do not assume a working calisthenics flow exists.

### Two-repo split (important)

Design specs and implementation plans are authored in a **separate** planning repo ("Fitness App", `docs/superpowers/{specs,plans}/` there). The code lives here. Both share one hosted Supabase project.

The split is not absolute: this repo also carries a `docs/superpowers/` directory with a few early scaffold docs plus the `gabrielle-workout-preset` spec that was added here directly. If you author a spec/plan for a training-tracker-only change, prefer the planning repo for consistency, but check both places when looking for prior design context.

## Tech stack

- **Vite 8** + **React 19** + **TypeScript 6** (strict), ESM (`"type": "module"`).
- **Tailwind CSS 4**, CSS-first config: `@import "tailwindcss"` and a `@theme { ... }` block in `src/index.css` map raw CSS custom properties to Tailwind tokens. There is **no `tailwind.config.js`**.
- **Zustand 5** for local UI state (prefs, rest timer, in-progress session).
- **@tanstack/react-query 5** for all server state (Supabase reads/mutations).
- **react-router-dom 7**.
- **@supabase/supabase-js 2** (Postgres + Auth + RLS).
- **@dnd-kit** for drag-reorder (workout set list, program builder).
- **@fontsource-variable/inter** (self-hosted Inter, bundled by Vite).
- **clsx** + **tailwind-merge** via `src/lib/cn.ts`.
- **vitest 4** + **@testing-library/react** + **jsdom** for tests.
- **eslint 10** (flat config) + **typescript-eslint** + react-hooks + react-refresh plugins.
- **vite-plugin-pwa 1** for the service worker/manifest.
- Node pinned to `v22.21.1` (`.nvmrc`); Node ≥ 20 works.

## Architecture and layering

`src/` is layered. Dependencies flow one way: `features` and `components` build on `data` and `domain`; `data` builds on `domain`; `domain` depends on nothing framework-specific.

- **`src/domain/`** — pure TypeScript. No React, no Supabase. This isolation is **lint-enforced**: `eslint.config.js` has a `no-restricted-imports` rule scoped to `src/domain/**` that blocks `react`, `react-*`, and `@supabase/*`. Holds the program engine (`programEngine.ts`, `types.ts`), e1RM (`oneRepMax.ts`), per-exercise progress and records (`exerciseProgress.ts`), weight conversion (`weight.ts`), timed-set/duration helpers (`duration.ts`), climbing grades (`climbing.ts`), cardio pace (`cardio.ts`), linear progression (`linearProgression.ts`), program draft helpers (`programDraft.ts`), and `presets/` (bundled programs). `domain/index.ts` is the public barrel.
- **`src/data/`** — the Supabase boundary. The client (`supabase.ts`), react-query hooks and mutations (`queries.ts`, `mutations.ts`, `logCardio.ts`, `logClimbing.ts`, `training.ts`, `cardioRecords.ts`, `sessionHistory.ts`, `sessionDetail.ts`, `activateProgram.ts`, `saveProgram.ts`, and more), the exercise catalog/canonicalization helpers, `profile.ts`, and `types.ts` (DB row shapes). `normalizeScheme` (in `queries.ts`) is the single DB→domain coercion boundary for program schemes.
- **`src/features/`** — one folder per screen/flow: `auth`, `home`, `onboarding`, `workout` (largest: session logging, rest timer, exercise picker/history, drag-reorder, summary), `programs` (builder, activate, preview), `history`, `progress` (Strength / Climbing / Records tabs, a page per exercise at `/progress/exercise/:key`, 1RM calculator), `cardio`, `climbing`, `week` (training days and the weekly goal), `settings` (prefs UI), `shell` (layout + bottom nav with the + Log button docked in the middle, `NavIcon` line icons).
- **`src/components/ui/`** — shared primitives: `Button`, `Card`, `TextField`, `NumberField`, `WeightField`, `DurationField`, `Select`, `CompactSelect`, `Textarea`, `AppShell`. `src/components/` root holds the PWA `UpdatePrompt`/`UpdateToast`.
- **`src/lib/`** — cross-cutting glue: `AuthProvider.tsx` + `authContext.ts` + `useAuth.ts` (Supabase session, Google OAuth), `queryClient.tsx` (react-query provider), `cn.ts`.
- **Root:** `App.tsx` (provider stack + router), `routes.tsx` (route table + the `Protected` auth gate), `main.tsx` (entry; calls `initPrefs()` before render), `index.css` (theme tokens), `test-setup.ts`.

## Key domain concepts

- **Program engine** (`domain/programEngine.ts`, `types.ts`): `Scheme` is a discriminated union of `percentage`, `fixed`, `linear` (AMRAP-driven), and `timed` (duration-only). `getPrescription(program, cursor, maxes, workingWeights?)` produces `PrescribedSet[]`; `advanceCursor` moves the day/week/cycle cursor; progression is applied via `applyProgression` / `applyLinearProgression`.
- **`normalizeScheme`** (`data/queries.ts`): the one place a raw jsonb `scheme` becomes a valid `Scheme`. It defensively downgrades any malformed/unknown shape to an empty `fixed` scheme with a `console.warn` rather than throwing. This is what keeps a bad DB row from white-screening the workout page. There is a DB `CHECK` constraint on the scheme type as well (migrations 0011/0015).
- **Training-max bump points** (`isTmBumpDue` in `programEngine.ts`, `planTrainingMaxBump` in `data/mutations.ts`): a `cycle_tm_bump` rule bumps at cycle end by default, or after the last day of each week listed in `bumpAfterWeeks` (e.g. `[3, 6]` on a 7-week cycle of two 3-week waves plus a deload). The bump fires from **every** path that completes a day, not just strength saves: `log_workout` takes it in-transaction (`p_training_maxes`), while climbing/cardio saves and "Skip day" write it directly after the cursor/session write via `writeTrainingMaxBumps` (non-atomic; failure is logged, never thrown, because a retry would re-skip a day). Values are absolute so replays are idempotent. Program week count is the longest percentage `weeks` array, so a longer cycle is a data change (see `scripts/program-data/seven-week-cycle.sql`).
- **Training maxes:** `training_maxes` table, generic `key`→`value` (e.g. `squat`, `benchPress`).
- **e1RM** (`domain/oneRepMax.ts`): Epley, `weight * (1 + reps/30)`; `round1` rounds to 0.1; `percentageTable` builds a load table.
- **Climbing new vs repeat** (`domain/climbing.ts`, migration 0019): each `climbing_sends` row keeps `count`/`attempts` as the per-grade TOTALS, plus `repeat_count`/`repeat_attempts` for problems already sent on an earlier day; new = total - repeat (`newProblemShare`). NULL repeat fields mean "not recorded" (rows before 0019, or an older cached client that omits the keys), not zero, so never treat them as all-new. Measure climbing progress (send rate, flash rate) on new problems only; repeats inflate it. Totals stay the source for History, volume and the `max_v_grade` PR.
- **One definition of a record** (`domain/exerciseProgress.ts`, `data/training.ts`). `useTraining` derives everything Progress, the History badges, session detail and the after-save screen show from the same query the game uses (`['game', userId]`), so they cannot disagree. Each exercise (spelling variants share `exerciseKey`) is judged by one `measure`: `load` (estimated 1RM), `added` (a bodyweight move done with weight, put on one scale through body weight), `reps` or `hold`. Sets above 12 reps count as 12 in estimates, and `sessions` lists every session even when a set has no comparable value. A record means beating an earlier session (the first time is a baseline); imported `personal_records` rows from before the log are the bar to beat from day one. `trend` is the best of the 8 weeks up to each session: draw that, not single sessions, because light days and deloads make those jump. The `log_climbing` RPC still writes the `max_v_grade` row server-side. `muscleGroupFor` (`volume.ts`) decides the muscle group by name first; its output for real names is pinned in a test and achievements count it too.
- **Status is computed, never written** (user requirement). Any text about how someone is doing (progress, status, what to do next, highlights) must be derived from the log at render time, so it stays right with no code change. `trainingInsights` (`domain/insights.ts`) returns facts, `features/progress/insightText.ts` words them (Progress "Where you stand", `ClimbingBrief` on Home). `nextTarget` (`domain/progression.ts`) is the "Next:" line on workout cards for exercises with no weight set by the program: double progression within the rep range (read from the program note, else the planned reps), the lifter's own smallest jump, a 10% drop after 6 sessions without a gain, compared with the same program day. `followedLifts` picks which lifts Progress shows. `data/futureProof.test.ts` runs an invented athlete in 2033 through all of it and fails if a hand-written date appears in a screen or rule: extend it, do not work around it.
- **Weight units** (`domain/weight.ts`): **lb is canonical** in storage and the DB. `toDisplayWeight`/`fromDisplayWeight` (factor `LB_PER_KG = 0.45359237`) convert only at the render/input boundary; the shared `WeightField` and `formatWeight` are the wrappers. Never persist a converted (kg) value. Non-finite input coerces to 0.
- **Prefs** (`features/settings/prefs.ts` + `usePrefs.ts`): a Zustand store persisted to `localStorage['tt-prefs']` (theme, font family/scale, weightUnit, rest-timer default/haptics, showRpe, homeWorkout). `persistApply` spreads the whole current state before applying a patch (a deliberate fix so a newly-added `Prefs` field is never silently dropped by a hand-enumerated setter). The store itself is framework/auth-agnostic; all Supabase I/O lives in `usePrefsSync.ts`. `gameSounds` (off by default) gates the synthesized effects in `features/game/sfx.ts`. When adding a `Prefs` setter, also add it to the destructuring lists in `usePrefsSync.ts` and `OnboardingPage.tsx`. Prefs now sync cross-device via `usePrefsSync` (mounted once, for the app's lifetime, in `App.tsx`'s `PrefsSyncMount`): gated on `onboarding_complete` and keyed on `userId` (a same-id session swap like `TOKEN_REFRESHED` is a no-op). Hydrate is server-wins when `profiles.ui_prefs` is non-null; otherwise it seeds the server from local prefs, reconciling `profiles.units` into `weightUnit` via `unitsToWeightUnit`. Local changes write through to the server debounced (500ms), with one retry (~1s) on failure before logging and giving up. Sign-out or switching to a different user resets the store to `DEFAULT_PREFS` and repaints the DOM (`initPrefs()`) without writing to the server. See the accepted conflict-model gaps under Known issues below.
- **Themes and fonts** (`index.css` + `index.html`): themes are `[data-theme="id"]` blocks of CSS custom properties in `index.css`, mirrored in the `THEMES` array in `prefs.ts` and in the `THEME_BG` map in the `index.html` boot script. A theme lives in all three; keep them in sync (there is a test asserting every `THEMES` id has a matching `[data-theme]` block). The `index.html` inline boot script reads `localStorage['tt-prefs']` and sets `data-theme`/`--font-scale`/`--font-sans`/`meta[theme-color]` before React mounts, to avoid a flash of the wrong theme. Fonts follow the same three-point pattern (`FONTS` array, boot `FONT` map, plus an `@font-face` — Inter via the `@fontsource-variable/inter` import in `main.tsx`).
- **Logging a session** (review of December 2026):
  - *Dates*: `domain/localDate.ts` (`localDateString`, `isLoggableDate`, `formatDay`) is the only place a calendar day is derived; never use `toISOString().slice(0, 10)`. Future dates are refused. A strength session belongs to the day it was STARTED, and one left open for more than 4 hours gets no invented duration (`features/workout/finishPlan.ts`, also used by the exercises added on the climbing screen).
  - *Program days*: `data/programDay.ts` decides whether a climbing or cardio session logged from the + button completes the program's current day (offered as a ticked checkbox when the disciplines match) and what the advance writes. A workout that is finished after the program moved on is saved with `advance: false`.
  - *Climbing entry* (`features/climbing/GradeLogger.tsx`): one card per grade, New and Repeat side by side, each with attempts and sends steppers. Every grade from V0 up always shows. A tap-per-try screen that hid easy grades was tried in December 2026 and removed at the user's request: do not bring back either.
  - *Cardio entry* (`features/cardio/CardioFields.tsx`, shared by logging and correcting): activity buttons (`ACTIVITIES` in `cardioForm.ts`), minutes and seconds, distance. `cardio_activities.duration_seconds` is the exact time; NULL means only whole minutes are known (rows before 0023), shown as "28 min", never as 28:00. Distances are stored in km and shown per sport by `formatDistance` / `formatPace` / `cardioUnits` (swim: m and /100 m, row: m and /500 m, bike: km/h, the rest /km); achievements stay in km. Use `cardioSeconds` / `formatCardioTime` (`domain/cardio.ts`); the game keeps counting the rounded `duration_minutes`. A correction is the same `log_cardio` save under the session's own client id (`useUpdateCardio`).
  - *After the save*: every logging screen ends on what the session earned (`features/game/SessionRewards.tsx`, inside `SavedScreen` or the workout `SummarySheet`). It compares the snapshot taken before the save (`useGameBefore`) with the refetched one through the pure `sessionReward`, and never blocks leaving. Decide the "Done" destination at save time: afterwards the program's current day is already the next one.
  - *Corrections*: `SessionDetailPage` edits the date (and length of a strength session) and deletes any session. Deleting does not rewind the program or training maxes; it does rebuild the hardest-grade record.
  - Every mutation that changes training data calls `invalidateTraining` so History, PRs, progress and the game refresh together.
- **Startup gate** (`routes.tsx` `Protected`, `lib/onboardedFlag.ts`): a failed profile read is an error with a retry, never "not onboarded". A device that has seen a completed profile remembers it (`tt-onboarded:<userId>`), so the app opens with no signal.
- **Home workout** (`domain/presets/homeWorkout.ts`, `features/homeWorkout/`): "+ Log → Home workout" opens `/home-workout`, a screen with its OWN persisted draft (`useHomeWorkoutDraft`, `localStorage['tt-home-workout-draft']`), deliberately separate from the strength session store so it never appears on the gym/climbing screens. No start/end time and no weights: sets can be entered across the day and are remembered on the device; Finish saves one `log_workout` session (`session_type = 'Home workout'`, adhoc, no start/end/duration) as ordinary `strength_sets` (History, volume, PRs), never advancing the program cursor. `migrateLegacyHomeSession` (run at startup in `main.tsx`) moves a home session left in the shared store by the earlier design into the draft. The list is the user's own: `Prefs.homeWorkout` (synced), edited with "Edit list" (`EditHomeWorkout`); `HOME_WORKOUT` is only the starter copy, so never change it to suit one person. `matchHomeDraft` brings a draft in progress in line with an edited list and never drops a logged set. Items marked `timed` are counted in seconds and saved as `duration_seconds`. Not the schema-only `calisthenics_sets` table.
- **Exercise catalog, search and merging** (`domain/exerciseCatalog.ts`, `domain/exerciseSearch.ts`, `data/exerciseCatalog.ts`):
  - One list: `useExerciseCatalog` loads every shared and own row once (paged, with an offline copy in `localStorage['tt-exercise-catalog']`), `buildCatalog` folds aliases and spelling variants into one item, and search, filters, favorites and stand-ins all run in memory on that list. Do not query `exercises` per keystroke or add a second list.
  - Ranking comes from the training log (`exerciseUsage`: sessions, halved every 90 days), then `popularity`. Never hand-code someone's favourite lifts. The muscle, equipment and set type shown are worked out from the name first (`equipmentFor`, `typeFor`, the movement table) because the stored columns are often empty or wrong.
  - `ExercisePicker` is the only picker (workout add and substitute, program builder, home list, climbing add, quick set, merge). `exerciseCatalog.fixture.json` is the shared catalog as migration 0022 leaves it; `exerciseCatalog.test.ts` pins what common queries find first. Add the query there when a search is reported as bad.
  - Duplicates: shared ones are merged by migration (alias `canonical_id` pointing straight at the kept row, history moved). A user merges their own on the exercise page (`MergeExercise`, RPC `merge_exercises`, own rows only). Merge names only when the loads are comparable, and keep the name that is in the log.
- **Quick set** (`features/quickSet/`, `data/quickSets.ts`, `/quick-set`): "+ Log → Quick set" saves one set at a time straight to the server. A day's sets share one session (`session_type = 'Quick sets'`, found by type and date); each set is an insert with a client-made id, so a retry adds nothing twice. In the game, fewer than `QUICK_SESSION_MIN_SETS` (5) of them earn XP per set and count for quests, records and volume, but not as a session (no bonus, energy or weekly goal, and a rest day stays one); they always rank behind a real session for the same-day factor.
- **RPG game layer** (`domain/game/`, `data/game.ts`, `features/game/`, route `/hero`): XP, levels, achievements, daily/weekly quests, weekly streak, STR/DEX/CON scores, chests, gear, shop and an idle arena. Engine contract (enforced by `domain/game/invariants.test.ts`):
  - **Derived, not stored.** `computeGame` (`engine.ts`) replays the whole history in time order on every load; XP, levels, unlocks and chests earned are never persisted. It is pure, order-independent (events sort by time, ties by stable content ids) and rewards never depend on `now` (which only picks "current" things: today's quests, this week, equipped gear, energy on hand).
  - **Tuning is append-only.** Every reward number lives in `rules.ts` `RULESETS`; the engine uses the ruleset in force on each event's date. Never edit an existing ruleset (V1 is pinned by an inline snapshot); append one with a later `effectiveFrom`. V1.1 (from 2026-12-29) adds the energy refill, plan rewards and the bonus quest. V2 (from 2027-01-04) builds on it and retunes energy (6 a session, 1 a quest, bank of 30), caps the wager at 50 GP with at least 2 sessions still to go, drops the "beat your average" weekly quest (it pushed training past the plan) and turns on `weekly.adaptive` (targets scale with the weekly goal; each quest has its own seed; a session saved after its own week ended does not change later draws), draws three rotating quests from a larger pool (`weekly.pool`), gives the weekly chest with one quest left over (`weekly.clearSlack`) and adds the arena bounty. The level curve (`levels.ts`, linear to 20, x1.1 to 30, then flat and uncapped) is pinned and not versioned. Quest targets are a dated log (`questTargetLog`) for the same reason.
  - **Weeks** (`weeks.ts`): the user picks the day the week starts on (Settings, Monday or Sunday). It is a dated `weekStart` entry in `questTargetLog`, not a pref, because chests, wagers and streaks are keyed by week: a change counts from the next such day, so earned weeks keep their days (one week is 6 or 8 days long). Use `weekCalendar(log)` (`start`, `shift`, `end`, `between`) for anything counted per week, never `weekStart` + 7, and `trainingWeek.days` (the chosen order, at once) for display. Weekday numbers are 0 = Monday everywhere. A ruleset is picked by the week's Monday (`rulesDate`). Never write "Monday" in text: use `nextWeekDay`.
  - **One ledger.** All currencies (GP, reroll tokens, enchant scrolls, streak freezes) are entries in one time-ordered ledger; balances and "available at time t" both fold it.
  - **Catalog safety.** Achievement keys back chest ids and unlock history: never remove or rename one (`achievementKeys.fixture.json` guards this). A NEW achievement must set `since: '<release date>'` (a test enforces it for any key not in the fixture): if its criteria were met earlier it unlocks on that date, so adding content never rewrites past rewards. Exercise classification (`classify.ts`) re-scores all history when it changes; its output for real exercise names is pinned in a test, so change it deliberately. Ladders never end: past the last authored step, `grown` steps are generated (1/2.5/5 scale for totals, fixed amounts in `LINEAR`), and the engine lists one only once the step before it is done. A test fails if any achievement metric is not produced by the engine. Flashes (`climb.flashes`) are a lower bound: 2 x new sends - new tries at a grade, the ones the logged totals prove. `snapshot.lifetime` holds the all-history value of each metric, shown as "all-time" after a new game. Meta achievements (levels, loot, shop, arena) grant GP/tokens/chests but never XP, so levels cannot feed back into themselves.
  - **Seeded randomness only.** `rng.ts`, keyed on stable ids (chest key, shop date + reroll count, item id + enchant/reforge count, arena fight index); `Math.random` is allowed only for the chest-roll animation.
  - **Behaviour design** (each grounded in published evidence, see PR #44): self-set weekly session and step goals (dated, like quest targets; the weekly goal applies from the next week); weekly quests are the session goal plus rotating quests drawn per week by a seeded shuffle from a pool filtered to disciplines with 2+ sessions in the prior 8 weeks (`weekly.ts`; append new pool entries at the end); a single missed week can be repaired with goal + 1 sessions the next week; comeback bonus after a 7+ day gap and a fresh-start bonus on the first session of a month; a monthly challenge (weekly goal x 4); an optional weekly GP wager (stake before the goal is met, paid 2x on hitting it; one per week, id `wager:<week>`); repeat same-discipline sessions on one day earn 50%/25%; rest days are counted from session dates at day end. Loot: soft pity from 8 dry chests, hard pity 15/50, a 6-slot shuffle bag, no duplicate legendary until all are collected, and the odds and pity counters are shown in the Bag.
  - **Trust boundary**: `computeGame` first runs `sanitizeInput` (`sanitize.ts`): malformed or future dates, years before 1990, implausible values (`rules.plausible`) and duplicate ids are dropped, names are normalized; `foldEvents` validates every delta (`cleanDelta`) and skips bad rows, because the log can never be cleaned up. Empty sessions (no working sets / attempts / cardio) count for nothing; at most 2 sessions a day count toward weekly/monthly goals; same-day repeats of one discipline earn 100/50/25/0%; PRs (strength, new hardest grade, longest distance) are capped per calendar day. Arena energy has no floor (a taken-back quest leaves a debt) and claims must chain by `fromFight`. Gear bonuses replay item versions (`versions` on enchant/reforge) and stop at `soldAt`. The weekly streak is walked in calendar-week order after the replay. `GameErrorBoundary` wraps the Hero page and the Home card.
  - **Switch**: `Prefs.gameEnabled` (synced, default on) hides every game surface: the Hero tab, the hero card (Home shows `WeekCard` instead), quest lines, sprites and rewards on saved screens; `/hero` shows a way back on. The engine still runs, because Progress, records and the training week use it, so nothing is lost while it is off. Any new game surface must check it.
  - **Training days** (`trainingWeek.ts`, `features/week/`, route `/week`): the weekdays someone plans to train plus a backup day, a dated entry in the same `questTargetLog` as the other goals (`setQuestTargets`; the first plan starts today, a change tomorrow). Works with the game off. With it on, a planned day and coming back within 3 days of a missed one pay the same small bonus, so missing on purpose never pays more. All wording comes from `weekText.ts`.
  - **Bonus quest** (`bonus.ts`): one recovery or preparation quest a day, stored in `game_events` as a `bonus` delta (last wins, so it can be undone), because `game_quest_completions` has a CHECK on its keys. Never part of the daily clear. Never remove a key.
  - **Deliberately absent**: login streaks, rewards for opening the app, expiring energy, anything that pays for training beyond the plan. Rewards are tied to training so the habit that forms is training, not app opening.
  - **New game** (`startNewGame` action, `newGame` delta, `state.gameStart`): starts over at level 1 from a local date. `foldEvents` ignores every event before the latest `newGame` except goal `targets`; the engine replays all history but only events on/after `gameStart` earn or count (`inGame`), while a separate `life` metrics map (all history) still drives ability scores, PR baselines, climbing grade factors and distance PRs. Chest keys are prefixed `<gameStart>/` so a new game's `open:<key>` ids never collide with the previous game's rows.
  - **Gear** only boosts game currencies, is capped (`BONUS_CAPS`), and applies only to rewards earned while equipped (replayed from the equip log). Ability scores come only from real training data.
  - **Arena** (`arena.ts`): seeded auto-battler. Hero ATK/HP/crit/dodge come from STR/CON/DEX (`exact`, one decimal), level, gear score and the number of sessions logged this game, so every session makes the hero stronger even when a lift does not move. Losing to a boss, or twice in a row to anyone else, moves the hero back a stage; a few wins there earn a rematch, so a fight is never hopeless for long. The constants in `ARENA` were tuned with a year-long simulation to a 55-60% late-game win rate and bosses roughly at weeks 1, 3, 9 and 25; they are not versioned (claims store their results), but re-simulate before changing them. `equipPreview` / `bestLoadout` give the power change of an item and back the "Equip now" and "Equip best" buttons. Energy comes mostly from training (sessions, daily quests; banks to a cap) and partly from time: `energy.refill` gives one every 12 h, twice as fast for 72 h after a session, only up to 8, and nothing is ever lost or expires. `energyBalance` folds it with earns and claims in time order and returns `nextAt`; `earnedTotal` counts training only (so "your training earned" stays true), and `useGame` recomputes when `nextAt` passes. Fights won in a week count towards a bounty (`arenaBounty`, game currency only) by the claim's local `date`. Fights are resolved by the `arenaFight` action and the claim (with the hero stats used) is stored, so later stat changes never rewrite past fights.
  - **Arena presentation** (`features/game/BattleView.tsx`, `ArenaTab.tsx`, `sprites.ts`): fights are resolved and stored first; playback re-runs `runArena` from the pre-claim state with the stored `claim.hero` (identical log, including the per-blow `turns` record from `simulateFight`), so animation never affects outcomes. Each blow is two ticks (wind-up, then impact); the flash, number, sound and HP drop all belong to the impact. The arena behind a battle shows the pre-battle state, and the chosen speed is kept in `localStorage['tt-battle-speed']`. Win odds (`winChance`, `upgradeOdds`) use fixed seeds, so they are stable and comparable. `heroLook` picks the hero sprite by level. All art is CC0 and credited in `public/game/LICENSE.md`: `sprites/` (Kenney Tiny Dungeon, Clint Bellanger Tiny Creatures; the Tiny Creatures black backgrounds were cleared with `scripts/game-art/clear_backgrounds.py`), `icons/` (7Soul's 496 RPG icons, plus a few leg/belt/chalk-bag icons drawn by `scripts/game-art/draw_icons.py`) and `scenes/` (FabinhoSC parallax mountains and clouds, recoloured per zone by CSS filters in `zoneScene`). `icons.ts` maps item base names (`ITEM_BASES` in `loot.ts`), uniques, quests, achievement categories and currencies to icons; `sprites.test.ts` and `icons.test.ts` fail if any of them lacks a file, so a new item base, quest or category needs an icon. Effects (`Effects.tsx`: sparkle burst, rays; `LevelUp.tsx`; quest-complete pop) are presentation only and respect reduced motion; the level-up shows once per level per device (`localStorage['tt-hero-levelup']`). "Your training powered up your hero" compares against `localStorage['tt-hero-seen']` (presentation only).
  - **Persistence** (migration 0020): `game_quest_completions` (daily quest taps) and `game_events`, an append-only log (RLS: select + insert, no update/delete). `applyGameAction` is a pure reducer; `diffState` turns its result into small deltas and `foldEvents` rebuilds the state from the log (a round-trip test covers every action). `useGameAction` reads only events created since its last read, then inserts the action's deltas as one atomic multi-row insert. Chest opens use the id `open:<chestKey>`, so a second device or a retry collides on the primary key instead of double-opening. If the tables are missing (migration not applied) the game still computes from history and shows a notice; saving is disabled.
  - **Scale**: the engine is linear in history (10 years of heavy use replays in ~165 ms; `engine.perf.test.ts` budgets it). Reads page past PostgREST's 1000-row cap with an exact count, then fetch the remaining pages in parallel (`fetchAll`). Arena zones past the last authored one are generated, so content never runs out.
- **Presets** (`domain/presets/`): bundled `Program` definitions (5/3/1, StrongLifts, PPL, Starting Strength, Greyskull, and others). Bundled presets, not DB rows, are the intended extension point for app-authored programs; adding one needs no migration.

## Backend (Supabase)

- **Auth:** Google OAuth via Supabase. `AuthProvider` owns the session; `routes.tsx`'s `Protected` gates authenticated routes, upserts a `profiles` row on first login, and forces `/onboarding` until `onboarding_complete`.
- **Env vars** (`data/supabase.ts`, read from `import.meta.env`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. The client throws if either is missing. The anon key is public and safe to ship; RLS is what enforces access.
- **RLS model:** every table has Row Level Security. The default is own-row: `auth.uid() = user_id` (or `= id` on `profiles`). The catalog-style tables (`exercises`, `programs`, `program_days`, `program_exercises`, `templates`) use a "global/public-or-own" read policy plus own-row write, because they hold both app-global rows (`user_id is null` / `is_public`) and user rows. Table-level `GRANT`s for `anon`/`authenticated` live in `0003_grants.sql` (Postgres checks the grant before RLS).
- **Write patterns, two of them:**
  - **SECURITY DEFINER RPCs** for atomic multi-table writes: `log_workout`, `log_cardio`, `log_climbing`. They are idempotent on a client-generated `p_client_id` (upsert the session, delete-and-reinsert child rows), capture `auth.uid()` server-side, and fold in related updates (e.g. `log_workout` advances `program_state` and applies progression in the same transaction). Called from `data/mutations.ts`, `data/logCardio.ts`, `data/logClimbing.ts`.
  - **Direct `.update()`/`.upsert()`** for simple single-table own-row writes (e.g. `profile.ts`, favorites toggle, `program_state` upserts). No RPC needed when RLS alone is sufficient and there is no cross-table atomicity.
  - Rule of thumb: multi-table or business-logic-heavy → RPC; single own-row field write → direct.

### Migrations

SQL migrations live in `supabase/migrations/`, named `NNNN_slug.sql`, applied in order. Current set:

| File | Purpose |
|---|---|
| `0001_core_schema.sql` | Core tables (profiles, sessions, strength/climbing/cardio/calisthenics logging, daily check-ins) + own-row RLS |
| `0002_reference_and_programs.sql` | Exercises catalog, personal_records, goals, templates, programs/days/exercises, training_maxes, program_state |
| `0003_grants.sql` | Table-level DML grants for anon/authenticated |
| `0004_log_workout_rpc.sql` | `log_workout` RPC (atomic idempotent session+sets) |
| `0005_log_workout_advance.sql` | Folds program_state cursor advance into log_workout |
| `0006_exercise_progress.sql` | `exercise_progress` (working weight + fail streak) + log_workout `p_progress` |
| `0007_program_exercise_names.sql` | Denormalizes exercise name/type onto program_exercises (portability) |
| `0008_exercise_canonical.sql` | `exercises.canonical_id` self-FK (alias/merge) |
| `0009_log_cardio.sql` | `log_cardio` RPC |
| `0010_log_climbing.sql` | `log_climbing` RPC (+ authoritative max-V-grade PR) |
| `0011_scheme_type_check.sql` | CHECK on scheme type (percentage/fixed/linear) |
| `0012_climbing_attempts.sql` | `attempts` on climbing_sends + checks; replaces log_climbing |
| `0013_favorite_exercises.sql` | `favorite_exercises` table, own-row RLS |
| `0014_strength_sets_duration.sql` | `duration_seconds` on strength_sets; replaces log_workout |
| `0015_scheme_type_check_timed.sql` | Widens the scheme-type CHECK to allow `timed` |
| `0016_profiles_ui_prefs.sql` | `profiles.ui_prefs` jsonb for cross-device prefs sync |
| `0017_mixed_discipline_days.sql` | Per-day discipline/target on program_days; cursor advance in log_cardio/log_climbing |
| `0018_log_workout_training_maxes.sql` | `log_workout` writes training-max bumps in-transaction (`p_training_maxes`) |
| `0019_climbing_repeats.sql` | `repeat_count`/`repeat_attempts` on climbing_sends (new vs repeat split); replaces log_climbing |
| `0020_game.sql` | RPG game layer: append-only `game_events` log (select + insert only) + `game_quest_completions` |
| `0021_merge_exercises.sql` | `merge_exercises` RPC: folds the caller's history of one exercise into another |
| `0022_exercise_catalog_cleanup.sql` | Adds and fills in ~150 standard lifts, merges ~150 duplicate names, lowers the rest. Copies in schema `maintenance`; undo with `scripts/catalog/rollback-0022.sql` |
| `0023_cardio_seconds.sql` | `duration_seconds` on cardio_activities (exact time); replaces log_cardio. Must be applied before the app that reads it is deployed |

**Migrations are NOT auto-applied to the hosted (prod) Supabase.** There is no CI migration step against prod. After a PR merges, a migration must be applied manually via the Supabase MCP (`apply_migration`) or the dashboard. This is called out in the migration files themselves. Confirm before applying anything to prod. CI's `rls` job only applies migrations to a throwaway local Supabase, never the hosted project.

Do not confuse `supabase/migrations/` (the app's schema) with `scripts/migration/` (a one-off Excel→Supabase data importer, its own README, unrelated).

## Testing

- **vitest**, jsdom env, globals on, `src/test-setup.ts` setup. Tests are colocated as `*.test.ts` / `*.test.tsx`.
- **Integration tests** are `*.integration.test.ts` (in `src/data/`: logWorkout, logCardio, logClimbing, personalRecords (the `max_v_grade` row), quickSets (and merging), rls, schemeTypeCheck, sessionDetail). They need a live Supabase and **self-skip** via `describe.skipIf` when `VITE_SUPABASE_ANON_KEY` is unset, so the default `npm run test` is green with no Supabase config.
- **Current baseline** (non-integration): ~1330 passing, ~21 skipped. There are a couple of benign React `act(...)` warnings from `WeightField`/`SessionMetaCard`; test output is otherwise clean.
- **Run focused:** `npx vitest run <path>` (or `npx vitest <path>` for watch). Run the full suite before committing.
- **Run the RLS integration test locally:** `set -a && source <(supabase status -o env) && set +a` then `VITE_SUPABASE_URL="$API_URL" VITE_SUPABASE_ANON_KEY="$ANON_KEY" npx vitest run src/data/rls.integration.test.ts`.
- **Flakiness:** under a heavily loaded parallel full-suite run, a few component tests (e.g. BuilderPage, WorkoutPage swap-prefill) can time out; they pass in isolation. Re-run the specific file before treating such a failure as real.

## CI/CD

`.github/workflows/`:

- **`test.yml`** (push to `main` + all PRs): job `test` runs `npm ci` → `npm run lint` → `npx vitest run --exclude '**/*.integration.test.ts'`. Job `rls` boots a local Supabase (`supabase/setup-cli` + `supabase start`), asserts every `public` table has RLS enabled, then runs the integration tests against the local stack.
- **`deploy-pages.yml`** (push to `main`): builds with the Supabase secrets and deploys `dist` to GitHub Pages.
- **`keepalive.yml`** (daily cron): pings the Supabase REST API so the free-tier project does not auto-pause after a week idle.

Deploy target is GitHub Pages under base path `/training-tracker/` (`vite.config.ts` sets `base` in production). The PWA uses `vite-plugin-pwa` with **`registerType: 'prompt'`** (not `autoUpdate`): a new deploy is cached but applied only when the user taps the `UpdateToast` reload prompt, which avoids the stale-bundle-until-reinstall problem the earlier `autoUpdate` config caused.

## Working with the repo

Local setup:

```bash
npm install
supabase start          # local Postgres/Auth; applies supabase/migrations/
# create .env.local with VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (from `supabase status -o env`)
npm run dev             # http://localhost:5173
npm run lint && npm run test   # before committing
```

### Branching and worktrees

Always create feature branches in a **git worktree off `origin/main`**, never `git checkout -b` inside the shared main checkout (doing so in the shared checkout has caused stray-commit incidents). Symlink `node_modules` from the main checkout into the new worktree so you do not reinstall:

```bash
git -C <main-checkout> fetch origin main
git -C <main-checkout> worktree add -b feat/<name> <path>/<name> origin/main
ln -s <main-checkout>/node_modules <path>/<name>/node_modules
```

Remove the worktree and branch after the PR merges (`git worktree remove … && git worktree prune && git branch -D …`).

### Pushing / GitHub

The remote is owned by the `joelkhchan2` account. Before pushing, switch the `gh` CLI and re-run its git credential helper, or HTTPS pushes 403 as the wrong account:

```bash
gh auth switch --user joelkhchan2 && gh auth setup-git
```

Use the `gh` CLI for all GitHub operations (PRs, checks, merges). Conventional-commit messages; commit bodies and PR descriptions end with the project's Co-Authored-By / generation trailers.

### Applying a migration to prod

After a migration PR merges, apply it to the hosted Supabase manually (Supabase MCP `apply_migration` or the dashboard). Confirm before running. CI does not do this for you.

## House conventions

- **Domain purity is lint-enforced** (`src/domain/**` cannot import react/supabase). Keep pure logic there and framework code out.
- **No `eslint-disable`.** Refactor instead (e.g. move a non-component export into its own module to satisfy `react-refresh/only-export-components`). There is exactly one accepted exception in the tree today: `src/lib/queryClient.tsx` disables `react-refresh/only-export-components` to co-locate `queryClient` with its provider. Do not add new disables; if you find yourself wanting one, that is the signal to restructure.
- **`react-refresh/only-export-components`:** component files export only components (and their prop types). Non-component helpers get their own module.
- **Tailwind v4 CSS-first:** theme tokens live in `index.css`, not a config file. Use the shared `cn()` for class merging.
- **Weight values at the boundary:** store lb, convert with `weight.ts` only for display/input.
- **Conventional commits** (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`).
- A no-underscore-prefixed-unused-vars habit is followed in practice, but note it is **not** enforced by a lint rule (the `no-unused-vars` config only sets `ignoreRestSiblings`). Editor/format/lint hooks run on save; do not duplicate that work by hand, and fix any hook-reported errors immediately.

## Known issues / things to verify

- **`rls` CI job glob:** `test.yml`'s integration step invokes vitest with a glob that looks like `integration.test.ts` rather than `**/*.integration.test.ts`. Given the actual filenames (`*.integration.test.ts`), verify this pattern actually matches and runs the integration tests before relying on that job as a real gate.
- **`profiles.units` is seed-only:** written once at onboarding (stored as `'lbs'`/`'kg'`, vs. `Prefs.weightUnit`'s `'lb'`/`'kg'`), then superseded by `ui_prefs.weightUnit` once `usePrefsSync`'s seed-up reconciles it via `unitsToWeightUnit`. Not read anywhere after that first seed.
- **Prefs sync conflict model (accepted, not a bug):** for this single-user personal tracker, two open tabs on the same device are last-writer-wins with no cross-tab propagation — a change in one tab isn't reflected in the other until it reloads and re-hydrates. Similarly, an offline write-through that still fails after its one retry can be silently overwritten by the next load's server-wins hydrate. Both are accepted trade-offs, not defects to fix.
- **Catalog clean-up copies:** migration 0022 leaves its copies in schema `maintenance` (`*_0022`). Drop them once the clean-up is confirmed good.
- **Schema-only, no UI:** `calisthenics_sets` and `daily_checkins` tables (and the `calisthenics` discipline in the type) have no feature or route yet.
- **Canonicalization Phase B backup tables — drop after 2026-08-30:** the 2026-07-30 Phase B sweep left prod backup tables `canon_bak_exercises_20260730`, `canon_bak_strength_sets_20260730`, `canon_bak_program_exercises_20260730`, `canon_bak_personal_records_20260730`, `canon_bak_exercise_progress_20260730` in place for rollback (rollback = truncate the target table + `insert into <target> select * from <canon_bak_...>`). Drop them once the sweep is confirmed good, target ~30 days out (2026-08-30).

## Map of key files

- Entry / shell: `src/main.tsx`, `src/App.tsx`, `src/routes.tsx`, `index.html`, `src/index.css`
- Auth: `src/lib/AuthProvider.tsx`, `src/lib/useAuth.ts`, `src/features/auth/`
- Server state: `src/data/supabase.ts`, `src/data/queries.ts`, `src/data/mutations.ts`
- Program engine: `src/domain/programEngine.ts`, `src/domain/types.ts`, `src/data/queries.ts` (`normalizeScheme`)
- Units / e1RM / progress and records: `src/domain/weight.ts`, `src/domain/oneRepMax.ts`, `src/domain/exerciseProgress.ts`, `src/data/training.ts`, `src/features/progress/`, `src/components/ui/TrendChart.tsx`
- Prefs / theming: `src/features/settings/prefs.ts`, `src/features/settings/usePrefs.ts`, `src/index.css`, `index.html`
- Shared inputs: `src/components/ui/` (`NumberField`, `WeightField`, `DurationField`, `Select`, `CompactSelect`)
- Game: `src/domain/game/` (engine, achievements, loot, shop, actions), `src/data/game.ts`, `src/features/game/`
- Backend: `supabase/migrations/`, `supabase/config.toml`
- CI: `.github/workflows/{test,deploy-pages,keepalive}.yml`
