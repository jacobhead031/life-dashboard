@AGENTS.md

# Notes / Second Brain — Schema Reference

## Tables

### `projects`
```sql
id uuid, user_id uuid, title text, area area, status project_status,
next_action text, why text, repo_url text, live_url text,
created_at timestamptz, updated_at timestamptz, touched_at timestamptz
```
- `area` enum: `career | personal`
- `status` enum: `active | seed | done`

### `notes`
```sql
id uuid, user_id uuid, project_id uuid (nullable), body text,
source text, done boolean (default false),
position double precision (default 0, lower = higher in the to-do list), created_at timestamptz
```
- `source` values: `manual | quick-capture | claude-code`
- `done` — notes on a project page render as a to-do list; checked = done

### `project_files`
```sql
id uuid, user_id uuid, project_id uuid, name text, path text,
size bigint, created_at timestamptz
```
- `path` is the object name in the **private** `project-files` storage bucket: `<user_id>/<project_id>/<ts>-<filename>`. Storage policy requires the first segment to be the caller's uid; the UI links via signed URLs, never `/object/public/`.
- Deleting a project cascades to `project_files` rows; `deleteProject` removes the storage objects first. Its notes fall back to the inbox (`on delete set null`).


### `learning_track`
```sql
id uuid, user_id uuid, name text, steps jsonb (default '[]'), total_steps int, completed_steps int,
current_label text, accent text ('amber' | 'sky'), url text, notes text, updated_at timestamptz
```
- `steps` is `[{ id, title, done, doneDate?, due?, url? }]` in display order and is the source of truth. A step's `url` (http(s)) makes its name a link on Today, the Work overview and `/learning` ("Watch"); it is set from the terminal, there is no field for it in the UI. `total_steps`, `completed_steps` and `current_label` (title of the first unchecked step) are derived and rewritten with it by `saveTrackSteps` — never write them on their own.
- `url` must be http(s); it renders as the course link on `/learning` and on the home card.

### `school_class`
```sql
id uuid, user_id uuid, name text, days int[] (ISO weekday 1=Mon..7=Sun),
start_time time (nullable), color text (#RRGGBB, Google Calendar palette), created_at timestamptz
```
- `color` tints every chip of that class (`--chip` on `.cal-chip`) on `/school` and the home week card.

### `user_settings`
```sql
user_id uuid (pk), home_order text[] (default '{}')
```
- `home_order` was the old home card order; nothing reads it since the Brick redesign.

### `school_item`
```sql
id uuid, user_id uuid, class_id uuid (fk school_class, cascade), title text,
kind text ('assignment' | 'exam'), due_on date, done boolean (default false),
position double precision (default 0, lower = higher in the weekly to-do), created_at timestamptz
```
- `/school` weekly to-do lists items due in [today, today+7] plus unchecked overdue, ordered by `position`. Its checkbox and the calendar chip write the same `done` flag. Terminal inserts default to `position = 0` (top of the list).
- Home page banner + week card read `school_item` where `due_on` in [Monday of this week, today+7].
- The 7:30 health-coach email (`~/health-coach/school_brief.py`) reads both tables via PostgREST with the service key.

### `life_goal` (+ `life_counter_entry`, `life_move_log`, `journal_log`)
```sql
life_goal: id uuid, user_id uuid, slug text (unique per user), title text, emoji text,
  category text (Adventure|Body|Build|Skills|People|Mind),
  type text (experience|ladder|count|countdown|habit), active boolean, status text (someday|active|done),
  why text, first_move text, next_move text, target_date date, steps jsonb ([{label, done, doneDate?}]),
  unit text ($|lb, null = a list goal), count_current int, season_target int, lifetime_target int, requires text[] (slugs),
  image_query text, cover_url text, cover_credit text, photo_path text, completed_on date,
  notes text, position double precision, created_at timestamptz
life_counter_entry: id, user_id, counter text (countries|continents|wonders|concerts) or goal_id, name text, happened_on date, month text (YYYY-MM, goal items), done boolean (goal items), notes text (recipe / review, edited in the entry's album)
life_move_log: id, user_id, goal_id uuid (fk life_goal, cascade), move text, done_on date
journal_log: user_id, date (pk on both);  user_settings.journal_start date
```
- The life list lives at **`/life`** (tab label "Goals"). `/goals` is still Monthly goals.
- `active` puts a goal on Today's year collage, done or not; `status` is independent. "Today's move" still skips done goals.
- **Goals page (Dec 28, 2026 redesign):** month card (a `month_photo` plus every goal item planned for this month), "This year" tiles (`active` goals), the counters, then categories that open into small name tabs. Tidy mode puts "on Today" and delete on every tab. The opened goal shows only: title (click to edit), change cover, On Today, mark done, vision board, the list, delete. `why`, `first_move`, `next_move`, `steps`, `requires`, `emoji`, `target_date`, `cover_url` and `image_query` are no longer read or written by the UI.
- **A goal's list** (songs, dishes, milestones) is its `life_counter_entry` rows (`goal_id` set): optional `month`, a `done` tick (stamps `happened_on`), and an album that holds the proof (a video of the song, a photo of the dish). `count_current` (done items) and `season_target` (all items) are derived and rewritten by `syncGoalCount` on every list change; never write them on their own. New goals are `type = count`.
- **Amount goals** (`life_goal.unit` = `$` or `lb`, migration 031): a fill bar instead of a list. `count_current` is the number now, `lifetime_target` the number to reach (null = no bar yet); both are typed in the opened goal (`setGoalAmount`). `unit` itself is set in the database.
- **Vision board** = the goal's own album (`life_media.goal_id`). Tiles on `/life` and on Today show a different board photo each day (`pickForDay`), falling back to the cover.
- "Today's move" is one open item planned for this month from an active, unfinished goal, rotated by date (`pickForDay` in `app/page.tsx`). Done writes a `life_move_log` row and does not tick the item.
- **Countries** count distinct countries, not rows: `countryKey` in `lib/countries.ts` folds repeat trips and spellings ("USA" = "United States"). Its counter opens the map (`app/life/CountriesMap.tsx`, d3-geo on canvas, lazy-loaded); an entry lights up when its name matches a map country.
- Other counter totals are row counts; targets and the season window are constants in `lib/life.ts`. `count_current` is one number shown against both targets, so rolling the season over does not reset it.
- Every goal has an album too (`life_media.goal_id`; exactly one of `entry_id` / `goal_id` is set). `photo_path` is the cover and must be the path of an image in that goal's album: the first photo uploaded sets it, "make cover" changes it, and deleting the cover image hands it to the next one. A card with its own photo is shown unblurred even before it's done.
- Cover precedence: `photo_path` (private `goal-photos` bucket, `<user_id>/<goal_id>/<ts>-<filename>`, signed per render) > `cover_url` > the category gradient in CSS. The Unsplash cover fetch and the JSON seed were removed with the redesign.
- **Albums:** a `life_counter_entry` belongs to a counter (`counter` set) or to a count goal (`goal_id` set, e.g. a song), never both. `life_media` (`entry_id`, `path`, `kind` image|video) holds its photos and videos in the `goal-photos` bucket at `<user_id>/<entry_id>/<ts>-<filename>`. `deleteCounterEntry` and `deleteLifeGoal` remove the albums' storage objects first (storage doesn't cascade).

### `date_idea` (+ `date_score`, `date_media`) — Dates (`/dates`)
```sql
date_idea: id, user_id (who added it), kind (activity|restaurant), title, note, url, category text (activities: tag; restaurants: cuisine), cost (free|$|$$|$$$),
  duration (1h|evening|half day|full day), event_on date, event_until date (null = anytime),
  source (manual|seed|weekly), want_more bool, position float, done_on date, review text, created_at
date_score: idea_id, user_id, score 1-10 (pk on both — one per person)
date_media: id, idea_id, user_id, path, kind (image|video)  -- private `date-photos` bucket, <idea_id>/<ts>-<filename>
user_settings (+): partner_id uuid
```
- **Shared with one other person.** RLS uses `shared_with_me(user_id)` (security definer): a row is visible to its owner and to whoever that owner names in `user_settings.partner_id`. Set it both ways so each sees the other's rows. The storage policy keys on the idea id in the path, not the uploader's uid.
- Done = `done_on` set (defaults to today, editable in the detail); the row then shows in the scrapbook with its album, a shared `review` and one `date_score` per person. Restaurants (`kind = restaurant`) live on their own view whether eaten at or not; the "been" ones rank by average score.
- "Coming up" = rows with `event_on`, sorted by date; "anytime" = the rest, drag-ordered by `position`.
- Seed: `lib/date-ideas.json` via `seedDateIdeas` (only when the pair has no rows). `~/health-coach/date_events.py` runs every Sunday 7 pm (`jobs.py dates`): deletes `seed`/`weekly` rows whose `event_until` has passed and nobody did, then `claude -p` with web search adds the next 30 days of free/cheap Toronto events as `source = weekly`.

### `coffee_shop` (+ `coffee_media`) — Coffee (`/coffee`)
```sql
coffee_shop: id, user_id, name, neighbourhood, address, maps_url, hours jsonb, visited_on date (null = want to go),
  rating int 1-10 (overall), coffee_score int 1-10 (the coffee itself), study_score int 1-10 (null = not a study spot), wifi bool, outlets bool, noise (quiet|medium|loud),
  seating (few|some|lots), go_to_order, price (free|$|$$|$$$), review, why (the agent's reason),
  source (manual|agent), position float, created_at
coffee_media: id, shop_id (fk, cascade), user_id, path, kind (image|video)
```
- **Mine only** (plain `user_id = auth.uid()` RLS). The coffee sub-tab on `/dates` is a separate, shared list; nothing syncs between them.
- `hours` is `{"1": ["07:00","18:00"], …}`, ISO weekday 1=Mon..7=Sun, one open/close pair per day, a missing day = closed. `openState` / `cleanHours` / `mapsUrl` live in `lib/coffee.ts` (check: `node lib/coffee.check.mjs`); "open now" is always Toronto time.
- Three views: visited (ranked by `rating`), study spots (any shop with a `study_score`, ranked by it), want to go (`position`, new ones on top).
- Photos reuse the private `goal-photos` bucket at `<user_id>/<shop_id>/<ts>-<filename>`; `deleteCoffeeShop` removes the objects first.
- **Every second Sunday 8 pm:** `~/health-coach/coffee_recs.py` (second step of `jobs.py dates`, even ISO weeks only) adds 5 shops near home (25 Selby St) with hours as `source = agent`. They are never auto-deleted.

### `career_*` — Career (`/career`)
```sql
career_todo: id, user_id, week date (Monday), text, done, position
career_app: id, user_id, role, company, location, term, status (to_apply|applied|interview|offer|watch|closed),
  url, notes, applied_on, heard_on, source (manual|agent), created_at, updated_at
career_contact: id, user_id, name, role, company, why, channel (email|linkedin), stage (found|pending|accepted|messaged|call),
  email, linkedin_url, draft (the note to send), sent_on, followup_sent, next_followup, last_touch, do_not_contact, source,
  position float (lower = reach first; written by the agent's rank_contacts, the tab sorts by it)
career_win: id, user_id, happened_on, text, metric   -- brag book
user_settings (+): sales_exp_since date  -- months of sales-facing experience count from here
```
- Plan and gates are constants in `lib/career.ts` (`GATES`, `WEEKLY_MESSAGE_TARGET`); scorecard is derived from `career_contact` (`sent_on` sets the streak and the weekly count). Outreach is connect-first: `found` (agent drafted the note) → `pending` (connection request sent) → `accepted` → `messaged` (full note sent in the DMs; stamps `sent_on` and a follow-up 7 days out) → `call`. Labels live in `STAGE_LABEL`.
- Seed: `lib/career-seed.json` via `seedCareer` (only when no `career_app` rows exist). Home card `career` shows this week's `career_todo`.
- **Sunday 10 am agent:** `~/health-coach/career_agent.py` (`jobs.py career`): job scan → `career_app` (`source = agent`, flips `watch` rows), ~5 contacts/week with a drafted note → `career_contact` (`stage = found`, LinkedIn-only; it never touches a mailbox), follow-up notes, 3–5 `career_todo` for the coming week, then the "Career week of YYYY-MM-DD" brief to Jacob. A reply to that brief is logged to `career_win` by `coach_email.py`'s poller. `do_not_contact` is absolute.

### `tri_*` — triathlon coach (`/coach`)
```sql
tri_profile: user_id (pk), race_date, goal_s/floor_s/stretch_s int (seconds), ftp_watts, css_s_100m,
  thr_run_s_km, lthr, max_hr, weight_kg, hockey_days int[] (ISO 1=Mon..7=Sun), pool_slots jsonb, kcal_target int, updated_at
tri_phase: id, user_id, name, start_on, end_on, focus, hours_min, hours_max
tri_session: id, user_id, date, slot (am|pm), sport (swim|bike|run|brick|strength|hockey|mobility|test|race|rest),
  title, purpose, duration_min, structure text (Intervals.icu workout text), is_key, location,
  status (planned|adjusted|done|partial|skipped|moved), adjusted_reason, intervals_event_id,
  created_by (season|weekly|daily|user), created_at, updated_at
tri_activity: id, user_id, intervals_activity_id (unique per user), session_id (fk, set null), date, sport,
  duration_s, distance_m, avg_hr, avg_watts, np_watts, pace_s_km, load, raw jsonb
tri_checkin: id, user_id, session_id, date, kind (post_session|post_hockey|weekly|adhoc), channel (email|tab|voice),
  rpe 1-10, legs, sleep, mood, pain bool, pain_where, notes, raw_text
tri_gear: id, user_id, rank, item, area, buy_by date, status (have|shopping|need|ordered), why
tri_message: id, user_id, role (athlete|coach), channel, content, session_id
health_day (+): target_carbs_g, target_protein_g, ctl, atl, vo2max, steps (Intervals.icu wellness)
tri_checkin (+): crowd int 1-5 (pool crowd on swim days)
```
- Design: `docs/superpowers/specs/2026-10-15-tri-coach-design.md`. The Python agents in `~/health-coach` (`tri_*.py`) write with the service key and an explicit `user_id`; the tab reads/writes via RLS.
- Weekly Builder drafts 4 weeks ahead (`AHEAD_WEEKS`); only next week is pushed to the watch and emailed, the rest are rebuilt every Sunday.
- **Intervals.icu is the training hub.** Planned sessions are pushed as events with `external_id = tri_session.id` (bulk upsert, idempotent); completed activities come back from Intervals (Garmin/Zwift truth), never from WHOOP. `health_day` doubles as whoop_daily + nutrition_daily: `push_health.py` must never send calorie columns or `null`s, because calories are typed in the tab.
- Tests and races are `tri_session` rows (`sport = test|race`); pool slots live on the profile. Seed: `~/health-coach/tri_season.py seed`.
- The old `/health` tab and home card were removed Nov 5, 2026 (Coach covers it); `health_day` is still written nightly by `push_health.py` and read by `/coach` and `/stats`. Chart helpers (`Sparkline`, `Bars`, `recoveryColor`) live in `components/Charts.tsx`.
- **`/stats` tab** (`app/stats/`): headline numbers, 12-week time/load/mileage from `tri_activity`, bests, VO2 max/RHR/HRV/weight trends from `health_day`. Backfill history with `~/health-coach/tri_checkin.py backfill 365` once Garmin data is in Intervals.
- **`/coach` tab** (`app/coach/`): three lanes. Train = today's sessions as a name you click to open (`sessionName` in `lib/lifts.ts` turns "Strength B — upper 2: …" into "Upper B"; lifts show a set table with last time and today's suggestion) plus the week strip. Fuel = calorie ring against `tri_profile.kcal_target` (set under Log food), protein and carbs rings against the day's `health_day` targets, fat has no target. Recover = latest recovery reading (WHOOP can lag), fitness/fatigue, check-in with push-to-talk (Web Speech API, no key). Season and gear fold away below. Skipped deletes the Intervals event and Move re-dates it (`lib/intervals.ts`, needs `INTERVALS_API_KEY` + `INTERVALS_ATHLETE_ID` in Vercel; without them the tab is DB-only and says so). A move sets `adjusted_reason = "moved from …"`, which the Sunday rebuild respects. PWA: `app/manifest.ts` starts on `/coach`; `proxy.ts` lets `manifest.webmanifest` through.

### `monthly_goal` (+ `month_photo`) — vision board on Today
```sql
monthly_goal: id, user_id, text, month text (YYYY-MM), done, origin_month, is_focus boolean, lines text[], created_at, updated_at
month_photo: id, user_id, month text (YYYY-MM), path text, created_at
```
- **Month card** (under the rings): the one `is_focus` goal of the month over one `month_photo`, with one of its `lines`. Photo and line are picked by clock hour, shifted by one each day (`pickForHour` in `lib/life.ts`), at render: they change on the next load after the hour, and the same hour tomorrow shows a different one. The month's other goals are a checklist (`CheckItem` act `monthly`).
- One focus per user and month (partial unique index); `setMonthFocus` clears the month before setting. Photos belong to the month, lines to the focus goal. `carryOverGoals` copies neither `is_focus` nor `lines`.
- Photos are uploaded on `/goals` (linked from the month card, not in the nav) to the private `goal-photos` bucket at `<user_id>/month-<YYYY-MM>/<ts>-<filename>`. Today signs only the photo it shows.
- **Year collage** (bottom of Today): one tile per `life_goal` with `active = true`, done ones included, with the usual cover precedence and a tracker from `goalProgress` in `lib/life.ts` (done goals read "Done ✓"). A tile links to `/life?goal=<slug>`, which opens that goal's dialog.

### Brick: Today, rings, areas (redesign, Dec 2026)
- The app is called **Brick**. Four areas plus Career in the nav (`components/TabNav.tsx`): Today, Body (`/coach`), Work (`/area/work` + School, Projects), Career (`/career`, its own top tab on trial since Dec 20, 2026; shares Work's colour via `.area-career`), Life (`/area/life` + Goals, Dates, Coffee, Budget). Each area has a colour token (`--body`, `--work`, `--life`); `.g-body|work|life` sets `--tint`.
- **Light / dark:** `<html data-theme>` from the `theme` cookie (read in `app/layout.tsx`, written by `components/ThemeToggle.tsx`). All colours are tokens in `globals.css`; `[data-theme="light"]` overrides them. Dark draws full rings over a dusk scene, light draws arcs over a sunrise (`components/Rings.tsx`, `.only-dark` / `.only-light`).
- **Rings** (`lib/rings.ts`, check: `node lib/rings.check.mjs`), per day: Body = every non-rest `tri_session` that day is done/partial (no sessions = closed); Work = everything due by that day is finished that day (`workOn`: `school_item.due_on`/`done_on`, learning steps' `due`/`doneDate`; nothing due = closed; a `career_todo` has no due date and only counts the day it is ticked); Life = `journal_log` row + `life_move_log` row. All three closed = "a brick laid".
- `school_item.done_on` / `career_todo.done_on` (migration 027) are stamped by `toggleSchoolItem` / `toggleCareerTodo`. Learning steps carry optional `doneDate` and `due` inside the `steps` jsonb; `stepColumns` keeps both.
- **Today only lists what is owed today or was finished today** (`todayWorkRows`): finishing a step never pulls the next one forward, so a finished day is all ticks. Break big things into dated pieces (one `school_item` per piece).
- Today and the Work overview tick things through `components/CheckItem.tsx`, which calls the same server actions as the full pages, then `router.refresh()`.
- `/area/life` is the one calendar: undone `school_item.due_on`, learning step `due`, `career_contact.next_followup`, key/test/race `tri_session`, birthdays. Date ideas are deliberately not on it (they are ideas, not plans).
- The old home cards, `HomeGrid` and `SchoolBanner` were deleted Dec 17, 2026 (`user_settings.home_order` is an unused column now).
- **One format everywhere:** `.life` (goals, dates, coffee) reads the app tokens instead of its old brown theme; goal photo cards alone keep fixed light-on-dark colours. Labels are sentence case (no uppercase, no wide tracking). `--accent` is the open area's colour (`.wrap:has(.tab-link.area-*.active)`) and fills primary buttons and progress bars. No gradients on chrome, no emoji as icons. Habits, targets, weekly goals and ideas pages still exist by URL but nothing links to them; monthly goals (`/goals`) is linked from the month card on Today.

## Key rules

- **`project_id IS NULL` on a note = inbox.** Unfiled is a state, not a place.
- **`touched_at` ≠ `updated_at`.** `touched_at` moves ONLY when: a note is attached to the project. Editing title/why/links must NOT move `touched_at`. This prevents stale projects masquerading as active.
- **`next_action` is retired from the UI.** The column still exists but nothing reads or writes it anymore. "What's next" everywhere (project page, home card, projects list) is the **lowest-`position` unchecked to-do** (`notes` where `done = false`, `order by position asc`).
- **Active projects order by `touched_at ASC`** on the home card — surface the stalest live project so nothing gets forgotten.
- **Dates:** every "today" goes through `todayStr()` in `lib/utils.ts` (America/Toronto). Never `new Date().toISOString()` — the server is UTC, so that is tomorrow from 8pm.
- **Server actions throw on failure** (`ok()` / `authed()` in `app/actions.ts`); call them inside `startTransition(async …)` so errors reach `app/error.tsx`.
- **Migrations:** `supabase/migrations/` replays from scratch (`000` is the baseline for tables first created by hand). Apply new ones per the memory note, not via the Supabase MCP.

## Status meanings

| Status | Meaning |
|--------|---------|
| `active` | Working on it now |
| `seed` | An idea, unbuilt |
| `done` | Finished |

## Terminal inserts

When adding notes from the terminal, use `source = 'claude-code'` (`projects` has no `source` column).

Example — add a seed:
```sql
insert into projects (user_id, title, area, status)
select id, 'your idea here', 'career', 'seed'
from auth.users where email = 'jacobhead031@gmail.com';
```

Example — add a quick note to inbox:
```sql
insert into notes (user_id, body, source)
select id, 'your thought here', 'claude-code'
from auth.users where email = 'jacobhead031@gmail.com';
```

Query stalest active project:
```sql
select title, touched_at
from projects
where status = 'active'
order by touched_at asc
limit 1;
```
