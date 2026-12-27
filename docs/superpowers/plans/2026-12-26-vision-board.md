# Vision Board on Today Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Today shows a month card (one focus, an uploaded photo that changes hourly, a rotating line, the month's other goals as a checklist) under the rings, and a year collage of "this year" goals with trackers at the bottom, each tile opening that goal's breakdown on `/life`.

**Architecture:** No new pages. `monthly_goal` gains a focus flag and lines; a new `month_photo` table lists files in the existing private `goal-photos` bucket. Two pure helpers in `lib/life.ts` (`pickForHour`, `goalProgress`) carry the logic and are covered by `lib/life.check.mjs`. `app/page.tsx` renders both cards on the server; `/goals` gets the setup UI; `/life` learns to open a goal from `?goal=<slug>`.

**Tech Stack:** Next.js 16.2 (App Router, server components, server actions), React 19, Supabase (Postgres + Storage, RLS), plain CSS in `app/globals.css`.

**Spec:** `docs/superpowers/specs/2026-12-26-vision-board-design.md`

## Global Constraints

- `AGENTS.md`: this Next.js has breaking changes. Read the relevant guide in `node_modules/next/dist/docs/` before writing page or action code. `searchParams` is a `Promise` (see `app/area/life/page.tsx:22`).
- Every "today" goes through `todayStr()` from `lib/utils.ts`. Never `new Date().toISOString()`.
- Server actions use `authed()` / `ok()` in `app/actions.ts` and throw on failure. Client code calls them inside `startTransition(async …)`.
- Colours are tokens from `app/globals.css` (`--card`, `--line`, `--text`, `--muted`, `--life`). Photo tiles alone use fixed light-on-dark colours. Labels are sentence case. No gradients on chrome, no emoji as icons.
- Photos go in the private `goal-photos` bucket. The first path segment must be the user's uid. Never link `/object/public/`; sign URLs on the server.
- Do not apply migrations through the Supabase MCP (it points at a different project). Use the Management API call in Task 1.
- Commit after each task on `main`, staging only the files that task names. `app/coach/CoachContent.tsx` has an unrelated uncommitted edit: never stage it. **Do not `git push`** until Jacob says so; pushing deploys to production.
- Two deliberate differences from the spec: photos are recorded one file per action call (`recordMonthPhoto`, matching `recordLifeMedia`) instead of one batch call, and `carryOverGoals` needs no change because it already builds its insert rows field by field, so `is_focus` and `lines` are never copied.

## File Structure

| File | Change | Responsibility |
|---|---|---|
| `supabase/migrations/029_vision_board.sql` | create | focus flag, lines, `month_photo` table + RLS |
| `lib/types.ts` | modify | `MonthlyGoal` gains two fields; new `MonthPhoto` |
| `lib/life.ts` | modify | `pickForHour`, `goalProgress` |
| `lib/life.check.mjs` | modify | checks for both helpers |
| `app/actions.ts` | modify | `setMonthFocus`, `saveFocusLines`, `recordMonthPhoto`, `deleteMonthPhoto` |
| `app/goals/MonthBoard.tsx` | create | lines textarea + photo upload/grid for the current month |
| `app/goals/GoalsContent.tsx` | modify | star button on each current-month goal; mounts `MonthBoard` |
| `app/goals/page.tsx` | modify | loads and signs the month's photos |
| `components/CheckItem.tsx` | modify | new act `{ kind: "monthly"; id }` |
| `app/page.tsx` | modify | month card and year collage |
| `app/life/page.tsx`, `app/life/LifeContent.tsx` | modify | `?goal=<slug>` opens that goal's dialog |
| `app/globals.css` | modify | `.month-*` and `.year-*` rules |
| `CLAUDE.md` | modify | schema reference for the new pieces |

---

### Task 1: Migration and types

**Files:**
- Create: `supabase/migrations/029_vision_board.sql`
- Modify: `lib/types.ts:1-10`

**Interfaces:**
- Produces: columns `monthly_goal.is_focus boolean`, `monthly_goal.lines text[]`; table `month_photo (id, user_id, month, path, created_at)`; types `MonthlyGoal` (with `is_focus`, `lines`) and `MonthPhoto`.

- [ ] **Step 1: Write the migration**

`supabase/migrations/029_vision_board.sql`:

```sql
-- Vision board on Today: one focus per month with rotating lines, and the photos
-- Jacob uploads for that month. Photos belong to the month, lines to the focus goal.
alter table public.monthly_goal
  add column if not exists is_focus boolean not null default false,
  add column if not exists lines text[] not null default '{}';

create unique index if not exists monthly_goal_one_focus
  on public.monthly_goal (user_id, month) where is_focus;

create table if not exists public.month_photo (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  month      text not null check (month ~ '^\d{4}-\d{2}$'),
  path       text not null, -- goal-photos bucket: <user_id>/month-<YYYY-MM>/<ts>-<filename>
  created_at timestamptz not null default now()
);
create index if not exists month_photo_month_idx on public.month_photo (user_id, month, created_at);

alter table public.month_photo enable row level security;

drop policy if exists month_photo_own on public.month_photo;
create policy month_photo_own on public.month_photo
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
```

- [ ] **Step 2: Apply it through the Management API**

The SQL is add-only, which Jacob has pre-approved for this dashboard.

```bash
TOKEN=$(grep '^SUPABASE_ACCESS_TOKEN=' ~/health-coach/.env | cut -d= -f2- | tr -d "\"'")
python3 -c 'import json,sys; print(json.dumps({"query": open(sys.argv[1]).read()}))' supabase/migrations/029_vision_board.sql \
  | curl -s -X POST "https://api.supabase.com/v1/projects/zlyohmkbrutnwnvrxnhe/database/query" \
      -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -H "User-Agent: brick-migrate" -d @-
```

Expected: `[]`. A `401` means the token expired: stop and ask Jacob for a new one from supabase.com/dashboard/account/tokens (or hand him the SQL for the SQL editor).

- [ ] **Step 3: Confirm the table and columns exist**

```bash
python3 - <<'EOF' | curl -s -X POST "https://api.supabase.com/v1/projects/zlyohmkbrutnwnvrxnhe/database/query" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -H "User-Agent: brick-migrate" -d @-
import json
print(json.dumps({"query": """
  select column_name from information_schema.columns
  where table_schema = 'public'
    and ((table_name = 'monthly_goal' and column_name in ('is_focus', 'lines')) or table_name = 'month_photo')
  order by 1"""}))
EOF
```

Expected: seven rows: `created_at`, `id`, `is_focus`, `lines`, `month`, `path`, `user_id`.

- [ ] **Step 4: Update the types**

In `lib/types.ts`, replace the `MonthlyGoal` type (lines 1-10) with:

```ts
export type MonthlyGoal = {
  id: string;
  user_id: string;
  text: string;
  month: string; // YYYY-MM
  done: boolean;
  origin_month: string; // YYYY-MM — same as month unless carried over
  is_focus: boolean; // the month's one focus; shown over the photo on Today
  lines: string[]; // short lines that rotate with the photo (prompts, things to try)
  created_at: string;
  updated_at: string;
};

export type MonthPhoto = {
  id: string;
  user_id: string;
  month: string; // YYYY-MM
  path: string; // goal-photos bucket: <user_id>/month-<YYYY-MM>/<ts>-<filename>
  created_at: string;
};
```

- [ ] **Step 5: Type-check and commit**

Run: `npx tsc --noEmit`
Expected: no output.

```bash
git add supabase/migrations/029_vision_board.sql lib/types.ts
git commit -m "Vision board: month focus, lines and month_photo table"
```

---

### Task 2: `pickForHour` and `goalProgress`

**Files:**
- Modify: `lib/life.ts` (append)
- Test: `lib/life.check.mjs`

**Interfaces:**
- Produces:
  - `pickForHour<T>(list: readonly T[], now?: number): T | null` — `now` is epoch milliseconds, default `Date.now()`.
  - `goalProgress(g, today: string): { label: string; pct: number | null } | null` where `g` is `Pick<LifeGoal, "type" | "status" | "steps" | "count_current" | "season_target" | "lifetime_target" | "target_date">`.

- [ ] **Step 1: Write the failing checks**

In `lib/life.check.mjs`, change the import on line 4 to:

```js
import { goalProgress, moveGoalForDay, nextStep, pickForDay, pickForHour, tickNextStep } from "./life.ts";
```

and insert before the final `console.log("life.ts ok");`:

```js
// The month photo: one per clock hour, in order, wrapping.
const HOUR = 3_600_000;
assert.equal(pickForHour([], 5 * HOUR), null);
assert.equal(pickForHour(list, 0), "a");
assert.equal(pickForHour(list, HOUR - 1), "a");
assert.equal(pickForHour(list, HOUR), "b");
assert.equal(pickForHour(list, 3 * HOUR), "a");
assert.ok(list.includes(pickForHour(list))); // defaults to now

// Trackers on the year collage.
const g = (over) => ({ type: "experience", status: "active", steps: [], count_current: 0, season_target: null, lifetime_target: null, target_date: null, ...over });
assert.deepEqual(goalProgress(g({ type: "count", count_current: 4, season_target: 12 }), "2027-01-10"), { label: "4 of 12", pct: 33 });
assert.deepEqual(goalProgress(g({ type: "count", count_current: 4, lifetime_target: 8 }), "2027-01-10"), { label: "4 of 8", pct: 50 });
assert.deepEqual(goalProgress(g({ type: "count", count_current: 20, season_target: 12 }), "2027-01-10"), { label: "20 of 12", pct: 100 });
assert.deepEqual(goalProgress(g({ type: "count", count_current: 4 }), "2027-01-10"), { label: "4 so far", pct: null });
assert.deepEqual(goalProgress(g({ type: "ladder", steps }), "2027-01-10"), { label: "1 of 3 steps", pct: 33 });
assert.equal(goalProgress(g({ type: "ladder" }), "2027-01-10"), null);
assert.deepEqual(goalProgress(g({ type: "countdown", target_date: "2027-01-13" }), "2027-01-10"), { label: "3 days to go", pct: null });
assert.deepEqual(goalProgress(g({ type: "countdown", target_date: "2027-01-11" }), "2027-01-10"), { label: "1 day to go", pct: null });
assert.deepEqual(goalProgress(g({ type: "countdown", target_date: "2027-01-10" }), "2027-01-10"), { label: "Today", pct: null });
assert.equal(goalProgress(g({ type: "countdown", target_date: "2027-01-09" }), "2027-01-10"), null);
assert.equal(goalProgress(g({ type: "habit" }), "2027-01-10"), null);
assert.equal(goalProgress(g({}), "2027-01-10"), null);
assert.deepEqual(goalProgress(g({ type: "count", count_current: 4, season_target: 12, status: "done" }), "2027-01-10"), { label: "Done", pct: null });
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `node lib/life.check.mjs`
Expected: FAIL with `SyntaxError: The requested module './life.ts' does not provide an export named 'goalProgress'`.

- [ ] **Step 3: Implement**

Append to `lib/life.ts`:

```ts
/** One item per clock hour, in list order, wrapping. The month photo on Today. */
export function pickForHour<T>(list: readonly T[], now: number = Date.now()): T | null {
  if (!list.length) return null;
  return list[Math.floor(now / 3_600_000) % list.length];
}

type Tracked = Pick<LifeGoal, "type" | "status" | "steps" | "count_current" | "season_target" | "lifetime_target" | "target_date">;

/** The tracker on a year-collage tile. pct draws the bar; null = text only; no tracker = null. */
export function goalProgress(g: Tracked, today: string): { label: string; pct: number | null } | null {
  if (g.status === "done") return { label: "Done", pct: null };
  if (g.type === "count") {
    const target = g.season_target ?? g.lifetime_target;
    if (!target) return { label: `${g.count_current} so far`, pct: null };
    return { label: `${g.count_current} of ${target}`, pct: Math.min(100, Math.round((g.count_current / target) * 100)) };
  }
  if (g.type === "ladder" && g.steps.length) {
    const done = g.steps.filter((s) => s.done).length;
    return { label: `${done} of ${g.steps.length} steps`, pct: Math.round((done / g.steps.length) * 100) };
  }
  if (g.type === "countdown" && g.target_date) {
    const days = Math.round((Date.parse(g.target_date) - Date.parse(today)) / 86_400_000);
    if (days < 0) return null;
    return { label: days === 0 ? "Today" : `${days} ${days === 1 ? "day" : "days"} to go`, pct: null };
  }
  return null;
}
```

- [ ] **Step 4: Run it to make sure it passes**

Run: `node lib/life.check.mjs`
Expected: `life.ts ok`

- [ ] **Step 5: Commit**

```bash
git add lib/life.ts lib/life.check.mjs
git commit -m "Vision board: hourly pick and goal tracker helpers"
```

---

### Task 3: Server actions

**Files:**
- Modify: `app/actions.ts` (insert after `deleteGoal`, before the `// ── Sunrise & sunset` banner near line 143)

**Interfaces:**
- Consumes: `authed()`, `ok()`, `fmt()`, `MONTH`, `revalidatePath` — all already in `app/actions.ts`.
- Produces:
  - `setMonthFocus(goalId: string, on: boolean): Promise<void>`
  - `saveFocusLines(goalId: string, lines: string[]): Promise<void>`
  - `recordMonthPhoto(month: string, path: string): Promise<void>`
  - `deleteMonthPhoto(id: string): Promise<void>`

- [ ] **Step 1: Add the actions**

```ts
// ── Month focus and photos (the month card on Today) ──────────

// One focus per month (unique index): clear the month first, then set this one.
export async function setMonthFocus(goalId: string, on: boolean) {
  const { supabase } = await authed();
  const goal = await ok(supabase.from("monthly_goal").select("month").eq("id", goalId).maybeSingle());
  if (!goal) throw new Error("Goal not found");
  await ok(supabase.from("monthly_goal").update({ is_focus: false }).eq("month", goal.month).eq("is_focus", true));
  if (on) await ok(supabase.from("monthly_goal").update({ is_focus: true }).eq("id", goalId));
  revalidatePath("/goals");
  revalidatePath("/");
}

export async function saveFocusLines(goalId: string, lines: string[]) {
  const { supabase } = await authed();
  if (!Array.isArray(lines)) throw new Error("Lines are not valid");
  const clean = lines.map((l) => (typeof l === "string" ? l.trim() : "")).filter(Boolean);
  if (clean.length > 40 || clean.some((l) => l.length > 200)) throw new Error("Up to 40 lines of 200 characters each");
  await ok(supabase.from("monthly_goal").update({ lines: clean }).eq("id", goalId));
  revalidatePath("/goals");
  revalidatePath("/");
}

// The browser uploads to the goal-photos bucket, then records each file here.
export async function recordMonthPhoto(month: string, path: string) {
  const { supabase, user } = await authed();
  fmt(month, MONTH, "Month");
  // The stored path is later handed to storage.remove — keep it inside this month's folder.
  if (typeof path !== "string" || !path.startsWith(`${user.id}/month-${month}/`) || path.split("/").includes("..") || path.length > 1000) {
    throw new Error("Invalid file path");
  }
  await ok(supabase.from("month_photo").insert({ user_id: user.id, month, path }));
  revalidatePath("/goals");
  revalidatePath("/");
}

export async function deleteMonthPhoto(id: string) {
  const { supabase } = await authed();
  const photo = await ok(supabase.from("month_photo").select("path").eq("id", id).maybeSingle());
  if (photo) {
    // Object first: a failure here leaves the row, so the file stays visible and retryable.
    await ok(supabase.storage.from("goal-photos").remove([photo.path]));
    await ok(supabase.from("month_photo").delete().eq("id", id));
  }
  revalidatePath("/goals");
  revalidatePath("/");
}
```

- [ ] **Step 2: Type-check and lint**

Run: `npx tsc --noEmit && npx eslint app/actions.ts`
Expected: no output.

- [ ] **Step 3: Commit**

```bash
git add app/actions.ts
git commit -m "Vision board: actions for the month focus, lines and photos"
```

---

### Task 4: Setting up the month on `/goals`

**Files:**
- Create: `app/goals/MonthBoard.tsx`
- Modify: `app/goals/GoalsContent.tsx`, `app/goals/page.tsx`
- Modify: `app/globals.css` (append)

**Interfaces:**
- Consumes: `setMonthFocus`, `saveFocusLines`, `recordMonthPhoto`, `deleteMonthPhoto` (Task 3); `MonthlyGoal`, `MonthPhoto` (Task 1).
- Produces: `MonthBoard({ month, focus, photos })` where `photos: (MonthPhoto & { url?: string })[]`; `GoalsContent` gains a `photos` prop of the same type.

- [ ] **Step 1: Create `app/goals/MonthBoard.tsx`**

```tsx
"use client";

import { useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { deleteMonthPhoto, recordMonthPhoto, saveFocusLines } from "@/app/actions";
import type { MonthlyGoal, MonthPhoto } from "@/lib/types";

type Photo = MonthPhoto & { url?: string };

// The month's lines (they belong to the focus goal) and its photos (they belong to the month).
export function MonthBoard({ month, focus, photos }: { month: string; focus: MonthlyGoal | null; photos: Photo[] }) {
  const [pending, startTransition] = useTransition();
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);

  async function upload(files: File[]) {
    if (!files.length || progress) return;
    setErrors([]);
    const failed: string[] = [];
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    for (const [i, file] of files.entries()) {
      setProgress(`uploading ${i + 1} of ${files.length}…`);
      try {
        if (!user) throw new Error("not signed in");
        if (!file.type.startsWith("image/")) throw new Error("not a photo");
        // Storage keys reject spaces and accents; phone filenames are full of them.
        const path = `${user.id}/month-${month}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
        const { error } = await supabase.storage.from("goal-photos").upload(path, file, { contentType: file.type });
        if (error) throw error;
        try {
          await recordMonthPhoto(month, path);
        } catch (err) {
          // No row means nothing would ever list or delete the object.
          await supabase.storage.from("goal-photos").remove([path]);
          throw err;
        }
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : "upload failed"}`);
      }
    }
    setErrors(failed);
    setProgress(null);
  }

  return (
    <div className="month-board">
      {focus ? (
        <label className="month-lines">
          <span className="card-label">Lines for “{focus.text}”, one per row</span>
          <textarea
            key={focus.id}
            defaultValue={focus.lines.join("\n")}
            rows={4}
            placeholder={"A prompt, a thing to try, a reminder…"}
            onBlur={(e) => {
              const lines = e.target.value.split("\n");
              if (lines.join("\n").trim() !== focus.lines.join("\n")) startTransition(async () => { await saveFocusLines(focus.id, lines); });
            }}
          />
        </label>
      ) : (
        <p className="month-hint">Star a goal above to make it this month’s focus.</p>
      )}

      <div className="card-label" style={{ marginTop: 16 }}>Photos · {photos.length}</div>
      <div className="month-thumbs">
        {photos.map((p) => (
          <div key={p.id} className="month-thumb">
            {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage URL; next/image would need remotePatterns and re-optimise private files */}
            {p.url && <img src={p.url} alt="" />}
            <button type="button" className="d-btn danger" disabled={pending} aria-label="Remove photo" onClick={() => startTransition(async () => { await deleteMonthPhoto(p.id); })}>
              Remove
            </button>
          </div>
        ))}
      </div>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      <button type="button" className="d-btn" disabled={!!progress} onClick={() => fileInput.current?.click()}>
        {progress ?? "Add photos"}
      </button>
      {errors.map((e) => <p key={e} className="month-hint" role="alert">{e}</p>)}
    </div>
  );
}
```

- [ ] **Step 2: Add the star to `GoalRow` and mount the board in `app/goals/GoalsContent.tsx`**

Change the import on line 4 and add one below line 5:

```tsx
import { addGoal, deleteGoal, toggleGoal, carryOverGoals, setMonthFocus } from "@/app/actions";
import type { MonthlyGoal, MonthPhoto } from "@/lib/types";
import { MonthBoard } from "./MonthBoard";
```

In `GoalRow`, add `onFocus` to the props and their type:

```tsx
function GoalRow({
  goal,
  currentMonth,
  onToggle,
  onDelete,
  onFocus,
}: {
  goal: MonthlyGoal;
  currentMonth: string;
  onToggle: (id: string, done: boolean) => void;
  onDelete: (id: string) => void;
  onFocus: (id: string, on: boolean) => void;
}) {
```

Replace the `{isCurrentMonth && ( <button className="d-btn danger" …>✕</button> )}` block with:

```tsx
      {isCurrentMonth && (
        <span style={{ marginLeft: "auto", display: "inline-flex", gap: 6 }}>
          <button
            className={`d-btn month-star${goal.is_focus ? " on" : ""}`}
            style={{ padding: "2px 8px" }}
            onClick={(e) => {
              e.stopPropagation();
              onFocus(goal.id, !goal.is_focus);
            }}
            aria-pressed={goal.is_focus}
            aria-label={goal.is_focus ? "Remove as this month's focus" : "Make this month's focus"}
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path d="M8 1.6l1.9 4 4.4.6-3.2 3 .8 4.4L8 11.5l-3.9 2.1.8-4.4-3.2-3 4.4-.6z" fill={goal.is_focus ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            className="d-btn danger"
            style={{ padding: "2px 8px" }}
            onClick={(e) => {
              e.stopPropagation();
              onDelete(goal.id);
            }}
            aria-label="Delete goal"
          >
            ✕
          </button>
        </span>
      )}
```

Change the `GoalsContent` signature to take photos:

```tsx
export function GoalsContent({
  goals,
  currentMonth,
  photos,
}: {
  goals: MonthlyGoal[];
  currentMonth: string;
  photos: (MonthPhoto & { url?: string })[];
}) {
```

Add after `handleDelete`:

```tsx
  function handleFocus(id: string, on: boolean) {
    startTransition(async () => { await setMonthFocus(id, on); });
  }
```

Pass `onFocus={handleFocus}` to **both** `<GoalRow … />` usages (current month and past months).

Directly after the closing `</div>` of the `quick-add-row` (still inside the current-month card), add:

```tsx
        <MonthBoard month={currentMonth} focus={currentGoals.find((g) => g.is_focus) ?? null} photos={photos} />
```

- [ ] **Step 3: Load and sign the photos in `app/goals/page.tsx`**

Replace the body between `if (!user) redirect("/login");` and `return (` with:

```tsx
  const currentMonth = todayStr().slice(0, 7);

  const [{ data: goals }, { data: photos }] = await Promise.all([
    supabase.from("monthly_goal").select("*").order("month", { ascending: false }).order("created_at", { ascending: true }),
    supabase.from("month_photo").select("*").eq("month", currentMonth).order("created_at"),
  ]);

  // Private bucket: signed per render, good for a day (tabs get left open).
  const paths = (photos ?? []).map((p) => p.path);
  const { data: signed } = paths.length
    ? await supabase.storage.from("goal-photos").createSignedUrls(paths, 86400)
    : { data: null };
```

and the `GoalsContent` line with:

```tsx
      <GoalsContent
        goals={goals ?? []}
        currentMonth={currentMonth}
        photos={(photos ?? []).map((p) => ({ ...p, url: signed?.find((s) => s.path === p.path)?.signedUrl || undefined }))}
      />
```

- [ ] **Step 4: Styles**

Append to `app/globals.css`:

```css
/* ─── Vision board: month setup on /goals ────────────────────── */
.month-board { border-top: 1px solid var(--line); margin-top: 16px; padding-top: 16px; }
.month-lines { display: flex; flex-direction: column; gap: 8px; }
.month-lines textarea { width: 100%; background: var(--card-hi); border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; font: inherit; font-size: 14px; color: var(--text); resize: vertical; }
.month-hint { font-size: 14px; color: var(--muted); margin: 8px 0; }
.month-thumbs { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 10px; margin: 10px 0 12px; }
.month-thumb { display: flex; flex-direction: column; gap: 6px; }
.month-thumb img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 10px; display: block; }
.month-star.on { color: var(--life); }
```

- [ ] **Step 5: Check by hand**

Run: `npx tsc --noEmit && npx eslint app/goals` (expected: no output), then `npm run dev` and open `http://localhost:3000/goals`.

- Add two goals. Star one: its star fills. Star the other: the first star empties.
- Type two lines in the textarea, click away, reload: both lines are still there.
- Click "Add photos", pick three images: three thumbnails appear, the count reads "Photos · 3".
- Remove one: two thumbnails remain after the refresh.
- Unstar the focus: the textarea is replaced by "Star a goal above…", the photos stay.

- [ ] **Step 6: Commit**

```bash
git add app/goals/MonthBoard.tsx app/goals/GoalsContent.tsx app/goals/page.tsx app/globals.css
git commit -m "Monthly goals: star a focus, write its lines, upload the month's photos"
```

---

### Task 5: Month card on Today

**Files:**
- Modify: `components/CheckItem.tsx`, `app/page.tsx`, `app/globals.css` (append)

**Interfaces:**
- Consumes: `pickForHour` (Task 2), `toggleGoal(id, done)` (existing in `app/actions.ts:77`), `MonthlyGoal`, `MonthPhoto`.
- Produces: `CheckAct` gains `{ kind: "monthly"; id: string }`; in `app/page.tsx` a `urlFor(path: string): string | undefined` helper that Task 6 reuses.

- [ ] **Step 1: Teach `CheckItem` the monthly act**

In `components/CheckItem.tsx`, add `toggleGoal` to the actions import, add `| { kind: "monthly"; id: string }` as the last member of `CheckAct`, and add this case to `run`:

```ts
    case "monthly": return toggleGoal(act.id, done);
```

- [ ] **Step 2: Load the month in `app/page.tsx`**

Update the imports:

```tsx
import { moveGoalForDay, pickForHour } from "@/lib/life";
import type { CareerTodo, LearningTrack, LifeGoal, MonthlyGoal, MonthPhoto, TriSession } from "@/lib/types";
```

After `const weekEnd = addDays(weekStr, 6);` add:

```tsx
  const month = today.slice(0, 7);
```

Extend the destructuring of the `Promise.all` result with `{ data: mgoals }, { data: mphotos },` as the last two entries, and add these two queries as the last two items of the array:

```tsx
    supabase.from("monthly_goal").select("*").eq("month", month).order("created_at"),
    supabase.from("month_photo").select("*").eq("month", month).order("created_at"),
```

After the `toRace` line add:

```tsx
  // The month card: one focus, one of its photos and one of its lines, changing on the hour.
  const monthGoals = (mgoals ?? []) as MonthlyGoal[];
  const focus = monthGoals.find((g) => g.is_focus) ?? null;
  const otherGoals = monthGoals.filter((g) => !g.is_focus);
  const monthPhoto = pickForHour((mphotos ?? []) as MonthPhoto[]);
  const monthLine = focus ? pickForHour(focus.lines) : null;
  const monthName = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });

  // Private bucket: only what this render shows is signed, good for a day (tabs get left open).
  const yearGoals = (goals ?? []) as LifeGoal[];
  const paths = [...(monthPhoto ? [monthPhoto.path] : []), ...yearGoals.flatMap((g) => (g.photo_path ? [g.photo_path] : []))];
  const { data: signed } = paths.length
    ? await supabase.storage.from("goal-photos").createSignedUrls(paths, 86400)
    : { data: null };
  const urlFor = (path: string) => signed?.find((s) => s.path === path)?.signedUrl || undefined;
  const monthPhotoUrl = monthPhoto ? urlFor(monthPhoto.path) : undefined;
```

- [ ] **Step 3: Render the card**

In the JSX, between the closing `</section>` of `today-hero` and `<div className="area-grid">`, add:

```tsx
      <section className="month-card area-life">
        <header className="area-head">
          <span className="area-name">This month · {monthName}</span>
          <Link href="/goals" className="area-count">{monthGoals.length ? "Edit month" : "Set this month's goals"}</Link>
        </header>
        {monthGoals.length > 0 || monthPhotoUrl ? (
          <div className="month-body">
            {(focus || monthPhotoUrl) && (
              <div className={`month-photo${monthPhotoUrl ? "" : " bare"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage URL; next/image would need remotePatterns and re-optimise private files */}
                {monthPhotoUrl && <img src={monthPhotoUrl} alt="" />}
                {focus && (
                  <div className="month-cap">
                    <div className="month-kicker">Focus</div>
                    <div className="month-focus">{focus.text}</div>
                    {monthLine && <div className="month-line">{monthLine}</div>}
                  </div>
                )}
              </div>
            )}
            <div className="month-list">
              {!focus && monthGoals.length > 0 && <p className="area-empty"><Link href="/goals">Pick a focus</Link> to put it over the photo.</p>}
              {otherGoals.map((g) => <CheckItem key={g.id} area="life" title={g.text} done={g.done} act={{ kind: "monthly", id: g.id }} />)}
            </div>
          </div>
        ) : null}
      </section>
```

- [ ] **Step 4: Styles**

Append to `app/globals.css`:

```css
/* ─── Vision board: month card and year collage on Today ─────── */
.month-card, .year-card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 20px 24px; min-width: 0; }
.month-card { margin-bottom: 24px; }
.year-card { margin-top: 24px; }
.month-card a.area-count, .year-card a.area-count { text-decoration: underline; text-underline-offset: 3px; }
.month-body { display: flex; flex-wrap: wrap; gap: 24px; }
/* Text over a photo keeps fixed light-on-dark colours in both themes. */
.month-photo { position: relative; flex: 999 1 420px; min-width: 0; min-height: 300px; border-radius: 14px; overflow: hidden; display: flex; align-items: flex-end; background: #1B2740; }
.month-photo.bare { min-height: 0; }
.month-photo img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.month-cap { position: relative; width: 100%; padding: 16px 20px; background: rgba(12,16,23,.78); color: #F1EEE6; }
.month-kicker { font-family: var(--font-mono), monospace; font-size: 12px; color: #E4E6EB; }
.month-focus { font-family: var(--font-head), serif; font-size: 34px; line-height: 40px; overflow-wrap: anywhere; }
.month-line { font-size: 15px; color: #E4E6EB; margin-top: 6px; }
.month-list { flex: 1 1 260px; min-width: 0; --tint: var(--life); }
.month-list .check-row:first-child { border-top: 0; }
```

- [ ] **Step 5: Check by hand**

Run: `npx tsc --noEmit && npx eslint app/page.tsx components/CheckItem.tsx` (expected: no output), then with `npm run dev` open `http://localhost:3000/`.

- With the focus, lines and photos from Task 4: the card shows a photo, "Focus", the goal text and one line; the other goals are a checklist to the right.
- Tick a goal: it ticks, and `/goals` shows it ticked.
- At a 390 px wide window the checklist drops below the photo and nothing overflows sideways.
- On `/goals` remove every photo: Today shows the focus text on the plain dark block.
- Unstar the focus: Today shows "Pick a focus" and the full checklist.
- Switch to light theme: the caption over the photo is still light text on the dark band.

- [ ] **Step 6: Commit**

```bash
git add components/CheckItem.tsx app/page.tsx app/globals.css
git commit -m "Today: month card with the focus, an hourly photo and the month's checklist"
```

---

### Task 6: Year collage on Today

**Files:**
- Modify: `app/page.tsx`, `app/globals.css` (append)

**Interfaces:**
- Consumes: `goalProgress` (Task 2); `yearGoals`, `urlFor` (Task 5); the `/life?goal=<slug>` link that Task 7 makes work.

- [ ] **Step 1: Render the collage**

Change the life import in `app/page.tsx` to:

```tsx
import { goalProgress, moveGoalForDay, pickForHour } from "@/lib/life";
```

After the closing `</section>` of `week-card`, before the final `</div>`, add:

```tsx
      {yearGoals.length > 0 && (
        <section className="year-card">
          <header className="area-head">
            <span className="area-name">This year</span>
            <Link href="/life" className="area-count">Choose goals</Link>
          </header>
          <div className="year-grid">
            {yearGoals.map((g) => {
              const img = (g.photo_path ? urlFor(g.photo_path) : undefined) ?? g.cover_url ?? undefined;
              const p = goalProgress(g, today);
              return (
                <Link
                  key={g.id}
                  href={`/life?goal=${encodeURIComponent(g.slug)}`}
                  className="year-tile"
                  data-cat={g.category}
                  style={img ? { backgroundImage: `url(${JSON.stringify(img)})` } : undefined}
                >
                  <div className="year-cap">
                    <div className="year-title">{g.title}</div>
                    {p && <div className={`year-track${g.status === "done" ? " done" : ""}`}>{p.label}</div>}
                    {p?.pct != null && <div className="year-bar"><i style={{ width: `${p.pct}%` }} /></div>}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}
```

- [ ] **Step 2: Styles**

Append to `app/globals.css`:

```css
.year-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); grid-auto-rows: 180px; grid-auto-flow: dense; gap: 12px; }
.year-tile { position: relative; border-radius: 14px; overflow: hidden; display: flex; align-items: flex-end; text-decoration: none; background-color: #1D2B53; background-size: cover; background-position: center; }
.year-tile[data-cat="Adventure"] { background-color: #0E5C63; }
.year-tile[data-cat="Body"]      { background-color: #8C2F1B; }
.year-tile[data-cat="Build"]     { background-color: #1D2B53; }
.year-tile[data-cat="Skills"]    { background-color: #5B2A4E; }
.year-tile[data-cat="People"]    { background-color: #7A3B2E; }
.year-tile[data-cat="Mind"]      { background-color: #23452F; }
.year-tile:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
.year-cap { width: 100%; padding: 10px 12px; background: rgba(12,16,23,.78); color: #F1EEE6; }
.year-title { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.year-track { font-family: var(--font-mono), monospace; font-size: 12px; color: #E4E6EB; }
.year-track.done { color: #6FD68A; }
.year-bar { height: 4px; border-radius: 2px; background: rgba(255,255,255,.2); margin-top: 6px; }
.year-bar i { display: block; height: 4px; border-radius: 2px; background: #6FD68A; }
/* The first goal is the big tile once there is room for two columns beside it. */
@media (min-width: 720px) {
  .year-tile:first-child { grid-column: span 2; grid-row: span 2; }
  .year-tile:first-child .year-title { font-family: var(--font-head), serif; font-size: 26px; font-weight: 400; }
}
```

- [ ] **Step 3: Check by hand**

Run: `npx tsc --noEmit && npx eslint app/page.tsx` (expected: no output), then open `http://localhost:3000/`.

- One tile per goal marked "this year" on `/life`, in the same order as there; the first is double size on a wide window.
- A count goal reads "N of M" with a bar; a ladder goal reads "N of M steps"; a done goal reads "Done" in green with no bar; an experience goal shows only its title.
- A goal with its own photo shows it; one with only an Unsplash cover shows that; one with neither is a flat category colour.
- At 390 px wide the tiles sit two across and none is cut off.
- On `/life`, turn "this year" off for one goal: its tile is gone from Today.

- [ ] **Step 4: Commit**

```bash
git add app/page.tsx app/globals.css
git commit -m "Today: year collage of this year's goals with trackers"
```

---

### Task 7: `/life?goal=<slug>` opens that goal

**Files:**
- Modify: `app/life/page.tsx:11-15,40-46`, `app/life/LifeContent.tsx:45-59`

**Interfaces:**
- Produces: `LifeContent` prop `openGoalId?: string`.

- [ ] **Step 1: Read the param in `app/life/page.tsx`**

Change the signature and read the param after the redirect:

```tsx
export default async function LifePage({ searchParams }: { searchParams: Promise<{ goal?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { goal: openSlug } = await searchParams;
```

Add this prop to `<LifeContent … />`:

```tsx
        openGoalId={openSlug ? ((goals ?? []) as LifeGoal[]).find((g) => g.slug === openSlug)?.id : undefined}
```

- [ ] **Step 2: Use it in `app/life/LifeContent.tsx`**

Add `openGoalId` to the destructured props and their type:

```tsx
export function LifeContent({
  goals: serverGoals,
  entries,
  media,
  canFetchCovers,
  todayStr: today,
  openGoalId,
}: {
  goals: Goal[];
  entries: LifeCounterEntry[];
  media: Media[];
  canFetchCovers: boolean;
  todayStr: string;
  openGoalId?: string; // from /life?goal=<slug>: that goal's dialog opens on arrival
}) {
```

and change the `openId` state line to:

```tsx
  const [openId, setOpenId] = useState<string | null>(openGoalId ?? null);
```

The existing effect (`if (openId && dialog.current && !dialog.current.open) dialog.current.showModal();`) opens the dialog on mount.

- [ ] **Step 3: Check by hand**

Run: `npx tsc --noEmit && npx eslint app/life` (expected: no output).

- On Today, click a count goal's tile: `/life` loads with that goal's dialog open, showing its dated entry list.
- Close the dialog: the wall is behind it and other goals open normally.
- Open `/life?goal=does-not-exist`: the page loads with no dialog and no error.
- Open plain `/life`: no dialog.

- [ ] **Step 4: Commit**

```bash
git add app/life/page.tsx app/life/LifeContent.tsx
git commit -m "Goals: /life?goal=<slug> opens that goal"
```

---

### Task 8: Docs and final checks

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Document the schema**

In `CLAUDE.md`, add this section directly above `### Brick: Today, rings, areas (redesign, Dec 2026)`:

````markdown
### `monthly_goal` (+ `month_photo`) — vision board on Today
```sql
monthly_goal: id, user_id, text, month text (YYYY-MM), done, origin_month, is_focus boolean, lines text[], created_at, updated_at
month_photo: id, user_id, month text (YYYY-MM), path text, created_at
```
- **Month card** (under the rings): the one `is_focus` goal of the month over one `month_photo`, with one of its `lines`. Photo and line are picked by clock hour (`pickForHour` in `lib/life.ts`) at render, so they change on the next load after the hour. The month's other goals are a checklist (`CheckItem` act `monthly`).
- One focus per user and month (partial unique index); `setMonthFocus` clears the month before setting. Photos belong to the month, lines to the focus goal. `carryOverGoals` copies neither `is_focus` nor `lines`.
- Photos are uploaded on `/goals` (linked from the month card, not in the nav) to the private `goal-photos` bucket at `<user_id>/month-<YYYY-MM>/<ts>-<filename>`. Today signs only the photo it shows.
- **Year collage** (bottom of Today): one tile per `life_goal` with `active = true`, done ones included, with the usual cover precedence and a tracker from `goalProgress` in `lib/life.ts`. A tile links to `/life?goal=<slug>`, which opens that goal's dialog.
````

In the same file, replace the sentence `Habits, monthly goals, targets, weekly goals and ideas pages still exist by URL but nothing links to them.` with:

```markdown
Habits, targets, weekly goals and ideas pages still exist by URL but nothing links to them; monthly goals (`/goals`) is linked from the month card on Today.
```

- [ ] **Step 2: Full checks**

Run each; all must pass with the output shown.

```bash
node lib/life.check.mjs     # life.ts ok
node lib/rings.check.mjs    # prints its ok line, no assertion error
npx tsc --noEmit            # no output
npm run lint                # no errors
npm run build               # ends with the route table, no errors
```

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md
git commit -m "CLAUDE.md: vision board on Today"
```

- [ ] **Step 4: Stop and report**

Tell Jacob what is committed locally and ask before `git push` (a push deploys to production).
