# Vision board on Today: month focus and year collage

Date: 2026-12-26. Status: design approved, not built.

## Goal

Opening Brick should show what the month and the year are for, in pictures, alongside the three rings.

- **Month:** one focus (say "Learn guitar") with photos Jacob uploads himself, one shown at a time, changing every hour.
- **Year:** a collage of the goals he has marked "this year", each with a tracker ("4 of 12"). Clicking a tile opens that goal's full breakdown.

## Today page layout

Top to bottom in `app/page.tsx`:

1. Greeting, nav, birthday banner (unchanged)
2. Rings hero (unchanged)
3. **Month card** (new)
4. Body / Work / Life cards (unchanged)
5. This week strip (unchanged)
6. **Year collage** (new)

The month card sits under the rings because it changes through the day. The year collage is the same every day, so it closes the page.

## Month card

One wide card.

- **Photo:** one of the month's photos, picked by `pickForHour` when the page renders: one step per clock hour plus one step per day, so the same hour on consecutive days shows different photos. No client timer and no animation: it changes on the next load after the hour turns.
- **Over the photo:** the focus goal's text, and one of its lines picked with the same hour index (`% lines.length`). Lines are free text: journaling prompts one month, a chord or song to try the next.
- **Beside the photo (below it on a phone):** the month's other goals as a checklist, using `CheckItem` with a new act `{ kind: "monthly", id }` that calls the existing monthly-goal toggle action.
- **Header:** the month name, and a link to `/goals`.

Empty states:

| State | Card shows |
|---|---|
| Focus, no photos | Focus text and line on a plain tinted card |
| Photos, no focus | Photo with no text over it |
| No focus, no photos | Checklist only, with a "pick a focus" link to `/goals` |
| No monthly goals at all | One line: "Set this month's goals" linking to `/goals` |

## Year collage

A CSS grid of tiles, one per `life_goal` where `active = true`, ordered by `position`. Done goals stay on the board. Choosing what is on the board is the existing "this year" toggle in the Goals tab; there is no second flag.

Each tile:

- **Picture:** the existing cover precedence: `photo_path` (signed), then `cover_url`, then the category colour block.
- **Title.**
- **Tracker**, by goal type:

| Type | Tracker |
|---|---|
| `count` | `count_current` of `season_target` (falls back to `lifetime_target`), with a thin bar |
| `ladder` | steps done of steps total, with a thin bar |
| `countdown` | days to `target_date` |
| `experience`, `habit` | none |

- **Done:** a tick in place of the tracker when `status = 'done'`.
- **Link:** `/life?goal=<slug>`.

The tracker text comes from one pure function, `goalProgress(goal, today)` in `lib/life.ts`, returning `{ label, pct } | null`. It gets cases in `lib/life.check.mjs`.

### The breakdown

Nothing new is built for the breakdown. The goal dialog on `/life` already lists a count goal's entries with dates (each book and when), and each entry has an album and notes. The only change: `app/life/page.tsx` reads `searchParams.goal` and passes the matching goal's id to `LifeContent` as the initial `openId`, so the link opens that dialog directly.

## Setting up a month (`/goals`)

The current month's section on the Monthly goals page gains:

- **A star on each goal** to make it the focus. One focus per month; starring another moves it.
- **Lines:** a textarea under the focus goal, one line per row.
- **Photos:** a multi-file upload button, and a thumbnail grid with a remove button on each.

Photos come from Pinterest by saving the pins to the device and uploading them. Pinterest offers no way for the app to read a board, so there is no import.

Photos belong to the month, not to the focus goal, so changing the focus mid-month keeps them. Lines belong to the focus goal, so they go with it.

`/goals` is linked from the month card's header. It is not added to the nav.

## Data

Migration `029_vision_board.sql`:

```sql
alter table monthly_goal
  add column is_focus boolean not null default false,
  add column lines text[] not null default '{}';

create unique index monthly_goal_one_focus
  on monthly_goal (user_id, month) where is_focus;

create table month_photo (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade default auth.uid(),
  month text not null,            -- YYYY-MM
  path text not null,
  created_at timestamptz not null default now()
);
alter table month_photo enable row level security;
create policy month_photo_own on month_photo
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
```

- **Storage:** the existing private `goal-photos` bucket, at `<user_id>/month-<YYYY-MM>/<ts>-<filename>`. The bucket policy already requires the first segment to be the caller's uid.
- **Carry-over:** the action that carries unfinished goals into a new month must not copy `is_focus` or `lines`. A new month starts with no focus.

## Server actions (`app/actions.ts`)

All follow the existing `authed()` / `ok()` pattern and throw on failure.

- `setMonthFocus(goalId)`: clears `is_focus` on that month's other goals, then sets it on this one.
- `saveFocusLines(goalId, lines)`: trims, drops blanks.
- `addMonthPhotos(month, paths)`: inserts rows after the client uploads to storage, same order of operations as goal albums.
- `deleteMonthPhoto(id)`: removes the storage object first, then the row.

## Today page queries

Three additions to the `Promise.all` in `app/page.tsx`:

- `monthly_goal` for the current month (`todayStr().slice(0, 7)`).
- `month_photo` for the current month.
- The `life_goal` query stays as it is (it already loads active goals).

Signed URLs: one `createSignedUrls` call covering the single month photo chosen for this hour plus the `photo_path` of each active goal. Only the photo being shown is signed, not the whole month set.

## Not in this version

- Fading or sliding between photos while the page is open.
- Videos on the month board.
- Photos fetched automatically (Unsplash) for the month.
- Generated prompts. Lines are typed.
- A collage for the month. One photo at a time is the month's display.
- Photos on individual monthly goals.

## Checks

- `node lib/life.check.mjs` covers `goalProgress` for each goal type, a done goal, and a count goal with no target.
- By hand: upload three photos, confirm the card shows one and that a different one shows after changing the hour; star a second goal and confirm the first loses the star; delete the photo being shown; open a collage tile and land on that goal's entry list.
