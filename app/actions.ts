"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { HABIT_COLORS, todayStr } from "@/lib/utils";
import { LIFE_CATEGORIES, LIFE_COUNTERS } from "@/lib/life";
import { findCover } from "@/lib/unsplash";
import lifeSeed from "@/lib/life-goals.json";
import dateSeed from "@/lib/date-ideas.json";
import careerSeed from "@/lib/career-seed.json";
import { APP_STATUSES, CONTACT_STAGES } from "@/lib/career";
import type { CoffeeShop, LifeGoal, LifeStep, TriSessionStatus } from "@/lib/types";
import { cleanHours } from "@/lib/coffee";
import { deleteEvent, moveEvent } from "@/lib/intervals";

// ── Helpers ───────────────────────────────────────────────────

// Every Supabase call goes through ok(): a failed query throws instead of vanishing.
async function ok<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}

// RLS is the real guard; this makes a signed-out call fail loudly instead of no-op.
async function authed() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not signed in");
  return { supabase, user };
}

const MONTH = /^\d{4}-\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Required text: trimmed, non-empty, capped.
function str(v: string, label: string, max = 500) {
  const t = typeof v === "string" ? v.trim() : "";
  if (!t || t.length > max) throw new Error(`${label} must be 1-${max} characters`);
  return t;
}

// Required text on a partial update: skipped when absent, trimmed when present.
function optStr(v: string | undefined, label: string) {
  return v === undefined ? undefined : str(v, label);
}

// Optional text: only the cap applies.
function cap(v: string | null | undefined, label: string, max = 500) {
  if (v != null && (typeof v !== "string" || v.length > max)) throw new Error(`${label} is too long`);
  return v;
}

function num(v: number | null | undefined, label: string, min = -Infinity) {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min) throw new Error(`${label} must be a valid number`);
  return v;
}

function pos(v: number, label: string) {
  if (num(v, label) <= 0) throw new Error(`${label} must be more than 0`);
  return v;
}

function fmt(v: string, re: RegExp, label: string) {
  if (typeof v !== "string" || !re.test(v)) throw new Error(`${label} is not valid`);
  return v;
}

// 2024 is a leap year, so Feb 29 passes. A lone day (month omitted) is checked against 31.
function birthday(month = 1, day = 1) {
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error("Month must be 1-12");
  if (!Number.isInteger(day) || day < 1 || day > new Date(2024, month, 0).getDate()) throw new Error("Day isn't valid for that month");
}

// ── Monthly goals ─────────────────────────────────────────────

export async function toggleGoal(id: string, done: boolean) {
  const { supabase } = await authed();
  await ok(supabase.from("monthly_goal").update({ done }).eq("id", id));
  revalidatePath("/");
  revalidatePath("/goals");
}

export async function addGoal(text: string, month: string) {
  const { supabase, user } = await authed();
  fmt(month, MONTH, "Month");
  await ok(supabase.from("monthly_goal").insert({
    user_id: user.id,
    text: str(text, "Goal"),
    month,
    origin_month: month,
    done: false,
  }));
  revalidatePath("/goals");
  revalidatePath("/");
}

export async function carryOverGoals(fromMonth: string, toMonth: string) {
  const { supabase, user } = await authed();
  fmt(fromMonth, MONTH, "Month");
  fmt(toMonth, MONTH, "Month");

  const [incomplete, existing] = await Promise.all([
    ok(supabase
      .from("monthly_goal")
      .select("*")
      .eq("month", fromMonth)
      .eq("done", false)
      .eq("user_id", user.id)),
    ok(supabase
      .from("monthly_goal")
      .select("text")
      .eq("month", toMonth)
      .eq("user_id", user.id)),
  ]);

  if (!incomplete?.length) return;

  const existingTexts = new Set((existing ?? []).map((g) => g.text));
  const toInsert = incomplete
    .filter((g) => !existingTexts.has(g.text))
    .map((g) => ({
      user_id: user.id,
      text: g.text,
      month: toMonth,
      origin_month: g.origin_month,
      done: false,
    }));

  if (toInsert.length > 0) {
    await ok(supabase.from("monthly_goal").insert(toInsert));
  }

  revalidatePath("/goals");
  revalidatePath("/");
}

export async function deleteGoal(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("monthly_goal").delete().eq("id", id));
  revalidatePath("/goals");
  revalidatePath("/");
}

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

// ── Sunrise & sunset ──────────────────────────────────────────

export async function setSunriseSunset(
  month: string,
  sunriseDone: boolean,
  sunsetDone: boolean
) {
  const { supabase, user } = await authed();
  fmt(month, MONTH, "Month");
  await ok(supabase.from("sunrise_sunset").upsert(
    { user_id: user.id, month, sunrise_done: sunriseDone, sunset_done: sunsetDone },
    { onConflict: "user_id,month" }
  ));
  revalidatePath("/");
}

// ── Books ─────────────────────────────────────────────────────

export async function updateBookPage(id: string, currentPage: number) {
  const { supabase } = await authed();
  num(currentPage, "Page", 0);
  await ok(supabase.from("book").update({ current_page: currentPage }).eq("id", id));
  revalidatePath("/");
  revalidatePath("/books");
}

export async function markBookFinished(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("book").update({
    status: "finished",
    date_finished: todayStr(),
    current_page: null,
  }).eq("id", id));
  revalidatePath("/");
  revalidatePath("/books");
}

export async function addBook(data: {
  title: string;
  author: string;
  status: "reading" | "finished" | "abandoned";
  total_pages?: number | null;
  current_page?: number | null;
  rating?: number | null;
  notes?: string | null;
}) {
  const { supabase, user } = await authed();
  for (const k of ["total_pages", "current_page", "rating"] as const) if (data[k] != null) num(data[k], k, 0);
  await ok(supabase.from("book").insert({
    user_id: user.id,
    title: str(data.title, "Title"),
    author: str(data.author, "Author"),
    status: data.status,
    total_pages: data.total_pages,
    current_page: data.current_page,
    rating: data.rating,
    notes: cap(data.notes, "Notes", 10000),
  }));
  revalidatePath("/books");
  revalidatePath("/");
}

export async function updateBook(
  id: string,
  data: {
    title?: string;
    author?: string;
    status?: "reading" | "finished" | "abandoned";
    total_pages?: number | null;
    current_page?: number | null;
    rating?: number | null;
    notes?: string | null;
    date_finished?: string | null;
  }
) {
  const { supabase } = await authed();
  if (data.date_finished != null) fmt(data.date_finished, DATE, "Date finished");
  for (const k of ["total_pages", "current_page", "rating"] as const) if (data[k] != null) num(data[k], k, 0);
  // Explicit picks; undefined keys are dropped when the body is serialised.
  await ok(supabase.from("book").update({
    title: optStr(data.title, "Title"),
    author: optStr(data.author, "Author"),
    status: data.status,
    total_pages: data.total_pages,
    current_page: data.current_page,
    rating: data.rating,
    notes: cap(data.notes, "Notes", 10000),
    date_finished: data.date_finished,
  }).eq("id", id));
  revalidatePath("/books");
  revalidatePath("/");
}

export async function deleteBook(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("book").delete().eq("id", id));
  revalidatePath("/books");
  revalidatePath("/");
}

// ── Learning tracks ───────────────────────────────────────────

// http(s) only, so a stored link can never be a javascript: URL.
function link(v: string | null | undefined) {
  if (v == null || v.trim() === "") return null;
  const u = v.trim();
  if (u.length > 2000 || !/^https?:\/\/\S+$/i.test(u)) throw new Error("Link must start with http:// or https://");
  return u;
}

type StepIn = { id: string; title: string; done: boolean; doneDate?: string; due?: string; url?: string };

// Steps live in one jsonb column; the counters and current_label are derived so the home card keeps reading them.
// ponytail: whole-array write, last save wins. Fine for one user; move to a learning_step table if two tabs ever fight.
function stepColumns(list: StepIn[]) {
  if (!Array.isArray(list) || list.length > 200) throw new Error("A track can have at most 200 steps");
  const steps = list.map((s) => ({
    id: str(s.id, "Step id", 64),
    title: cap(s.title, "Step", 300) ?? "",
    done: s.done === true,
    // Only a ticked step keeps the day it was ticked.
    ...(s.done === true && s.doneDate ? { doneDate: fmt(s.doneDate, DATE, "Done date") } : {}),
    ...(s.due ? { due: fmt(s.due, DATE, "Due date") } : {}),
    ...(s.url && link(s.url) ? { url: link(s.url)! } : {}),
  }));
  if (new Set(steps.map((s) => s.id)).size !== steps.length) throw new Error("Duplicate step");
  return {
    steps,
    total_steps: steps.length,
    completed_steps: steps.filter((s) => s.done).length,
    current_label: steps.find((s) => !s.done)?.title ?? "",
  };
}

export async function addTrack(data: {
  name: string;
  total_steps: number;
  current_label: string;
  accent: "amber" | "sky";
}) {
  const { supabase, user } = await authed();
  const n = Math.min(Math.floor(num(data.total_steps, "Total steps", 0)), 200);
  const first = cap(data.current_label, "Label", 300) ?? "";
  await ok(supabase.from("learning_track").insert({
    user_id: user.id,
    name: str(data.name, "Name"),
    accent: data.accent,
    ...stepColumns(Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), title: i === 0 ? first : "", done: false }))),
  }));
  revalidatePath("/learning");
  revalidatePath("/");
}

export async function updateTrack(
  id: string,
  data: {
    name?: string;
    accent?: "amber" | "sky";
    url?: string | null;
    notes?: string | null;
  }
) {
  const { supabase } = await authed();
  await ok(supabase.from("learning_track").update({
    name: optStr(data.name, "Name"),
    accent: data.accent,
    url: data.url === undefined ? undefined : link(data.url),
    notes: cap(data.notes, "Notes", 10000),
  }).eq("id", id));
  revalidatePath("/learning");
  revalidatePath("/");
}

export async function saveTrackSteps(id: string, steps: StepIn[]) {
  const { supabase } = await authed();
  await ok(supabase.from("learning_track").update(stepColumns(steps)).eq("id", id));
  revalidatePath("/learning");
  revalidatePath("/");
}

/** Tick or untick one step from outside the learning page (the Today and Work lists). */
export async function tickTrackStep(trackId: string, stepId: string, done: boolean) {
  const { supabase } = await authed();
  const track = await ok(supabase.from("learning_track").select("steps").eq("id", trackId).maybeSingle());
  if (!track) throw new Error("Track not found");
  if (!(track.steps as StepIn[]).some((s) => s.id === stepId)) throw new Error("That step no longer exists");
  const steps = (track.steps as StepIn[]).map((s) => (s.id === stepId ? { ...s, done, doneDate: done ? todayStr() : undefined } : s));
  await ok(supabase.from("learning_track").update(stepColumns(steps)).eq("id", trackId));
  revalidatePath("/learning");
  revalidatePath("/");
}

export async function setActiveTrack(activeId: string) {
  const { supabase, user } = await authed();
  // Promote first: if the second write fails there are two ambers, never zero.
  await ok(supabase
    .from("learning_track")
    .update({ accent: "amber" })
    .eq("id", activeId));
  await ok(supabase
    .from("learning_track")
    .update({ accent: "sky" })
    .eq("user_id", user.id)
    .neq("id", activeId));
  revalidatePath("/learning");
  revalidatePath("/");
}

export async function deleteTrack(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("learning_track").delete().eq("id", id));
  revalidatePath("/learning");
  revalidatePath("/");
}

// ── Ideas ─────────────────────────────────────────────────────

export async function addIdea(data: {
  tag: string;
  text: string;
  effort: string;
}) {
  const { supabase, user } = await authed();
  await ok(supabase.from("idea").insert({
    user_id: user.id,
    tag: cap(data.tag, "Tag"),
    text: str(data.text, "Idea", 10000),
    effort: cap(data.effort, "Effort"),
    archived: false,
  }));
  revalidatePath("/ideas");
  revalidatePath("/");
}

export async function archiveIdea(id: string, archived: boolean) {
  const { supabase } = await authed();
  await ok(supabase.from("idea").update({ archived }).eq("id", id));
  revalidatePath("/ideas");
  revalidatePath("/");
}

// ── Yearly targets ────────────────────────────────────────────

export async function addTarget(data: {
  name: string;
  kind: "count" | "best";
  goal: number;
  unit?: string | null;
  year: number;
}) {
  const { supabase, user } = await authed();
  if (!Number.isInteger(data.year)) throw new Error("Year must be a whole number");
  await ok(supabase.from("target").insert({
    user_id: user.id,
    name: str(data.name, "Name"),
    kind: data.kind,
    goal: num(data.goal, "Goal"),
    unit: cap(data.unit, "Unit"),
    year: data.year,
    current: 0,
  }));
  revalidatePath("/targets");
  revalidatePath("/");
}

export async function updateTarget(
  id: string,
  current: number,
  goal: number
) {
  const { supabase } = await authed();
  num(current, "Current");
  num(goal, "Goal");
  await ok(supabase.from("target").update({ current, goal }).eq("id", id));
  revalidatePath("/targets");
  revalidatePath("/");
}

export async function deleteTarget(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("target").delete().eq("id", id));
  revalidatePath("/targets");
  revalidatePath("/");
}

// ── Birthdays ─────────────────────────────────────────────────

export async function addBirthday(data: {
  name: string;
  month: number;
  day: number;
  relationship?: string | null;
  lead_days: number;
}) {
  const { supabase, user } = await authed();
  birthday(data.month, data.day);
  await ok(supabase.from("recurring_date").insert({
    user_id: user.id,
    name: str(data.name, "Name"),
    month: data.month,
    day: data.day,
    relationship: cap(data.relationship, "Relationship"),
    lead_days: num(data.lead_days, "Lead days", 0),
  }));
  revalidatePath("/birthdays");
  revalidatePath("/");
}

export async function updateBirthday(
  id: string,
  data: {
    name?: string;
    month?: number;
    day?: number;
    relationship?: string | null;
    lead_days?: number;
  }
) {
  const { supabase } = await authed();
  if (data.lead_days !== undefined) num(data.lead_days, "Lead days", 0);
  birthday(data.month, data.day);
  await ok(supabase.from("recurring_date").update({
    name: optStr(data.name, "Name"),
    month: data.month,
    day: data.day,
    relationship: cap(data.relationship, "Relationship"),
    lead_days: data.lead_days,
  }).eq("id", id));
  revalidatePath("/birthdays");
  revalidatePath("/");
}

export async function deleteBirthday(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("recurring_date").delete().eq("id", id));
  revalidatePath("/birthdays");
  revalidatePath("/");
}

// ── Reflections ───────────────────────────────────────────────

export async function addReflection(name: string) {
  const { supabase, user } = await authed();
  await ok(supabase.from("reflection").insert({ user_id: user.id, name: str(name, "Name") }));
  revalidatePath("/reflection");
  revalidatePath("/");
}

export async function addReflectionNote(
  reflectionId: string,
  text: string
) {
  const { supabase, user } = await authed();
  await ok(supabase.from("reflection_note").insert({
    user_id: user.id,
    reflection_id: reflectionId,
    text: str(text, "Note", 10000),
  }));
  revalidatePath("/reflection");
  revalidatePath("/");
}

export async function deleteReflectionNote(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("reflection_note").delete().eq("id", id));
  revalidatePath("/reflection");
  revalidatePath("/");
}

export async function deleteReflection(id: string) {
  const { supabase } = await authed();
  // reflection_note rows go with it (FK on delete cascade).
  await ok(supabase.from("reflection").delete().eq("id", id));
  revalidatePath("/reflection");
  revalidatePath("/");
}

// ── Weekly goals ─────────────────────────────────────────────

export async function addWeeklyGoal(text: string, week: string, target: number) {
  const { supabase, user } = await authed();
  fmt(week, DATE, "Week");
  num(target, "Target", 0); // 0 = checkbox goal
  // New goals land at the bottom of that week.
  const last = await ok(supabase.from("weekly_goal").select("position").eq("week", week).order("position", { ascending: false }).limit(1).maybeSingle());
  await ok(supabase.from("weekly_goal").insert({ user_id: user.id, text: str(text, "Goal"), week, done: false, target, current: 0, position: (last?.position ?? 0) + 1 }));
  revalidatePath("/");
}

export async function reorderWeeklyGoal(id: string, position: number) {
  const { supabase } = await authed();
  await ok(supabase.from("weekly_goal").update({ position: num(position, "Position") }).eq("id", id));
  revalidatePath("/");
}

export async function setWeeklyGoalProgress(id: string, current: number, target: number) {
  const { supabase } = await authed();
  num(current, "Progress", 0);
  num(target, "Target", 0);
  await ok(supabase.from("weekly_goal").update({ current, done: current >= target }).eq("id", id));
  revalidatePath("/");
}

export async function toggleWeeklyGoal(id: string, done: boolean) {
  const { supabase } = await authed();
  await ok(supabase.from("weekly_goal").update({ done }).eq("id", id));
  revalidatePath("/");
}

export async function deleteWeeklyGoal(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("weekly_goal").delete().eq("id", id));
  revalidatePath("/");
}

// ── Habits ────────────────────────────────────────────────────

function habitColor(v: string) {
  if (typeof v !== "string" || !Object.hasOwn(HABIT_COLORS, v)) throw new Error("Unknown colour");
  return v;
}

export async function addHabit(name: string, color: string) {
  const { supabase, user } = await authed();
  await ok(supabase.from("habit").insert({ user_id: user.id, name: str(name, "Name"), color: habitColor(color) }));
  revalidatePath("/habits");
  revalidatePath("/");
}

export async function setHabitColor(id: string, color: string) {
  const { supabase } = await authed();
  await ok(supabase.from("habit").update({ color: habitColor(color) }).eq("id", id));
  revalidatePath("/habits");
  revalidatePath("/");
}

export async function deleteHabit(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("habit").delete().eq("id", id));
  revalidatePath("/habits");
  revalidatePath("/");
}

export async function toggleHabitLog(habitId: string, date: string, isDone: boolean) {
  const { supabase, user } = await authed();
  fmt(date, DATE, "Date");
  if (isDone) {
    // Double-tap safe: unique (habit_id, date), duplicates ignored.
    await ok(supabase.from("habit_log").upsert(
      { user_id: user.id, habit_id: habitId, date },
      { onConflict: "habit_id,date", ignoreDuplicates: true }
    ));
  } else {
    await ok(supabase.from("habit_log").delete().eq("habit_id", habitId).eq("date", date));
  }
  revalidatePath("/");
  revalidatePath("/habits");
}

// ── Notes / Projects ─────────────────────────────────────────

async function topPosition(supabase: Awaited<ReturnType<typeof createClient>>, projectId: string) {
  const data = await ok(supabase
    .from("notes").select("position")
    .eq("project_id", projectId)
    .order("position", { ascending: true })
    .limit(1)
    .maybeSingle());
  return (data?.position ?? 0) - 1;
}

export async function deleteProject(id: string) {
  const { supabase } = await authed();
  // Storage objects don't cascade with the row — clear them first.
  const files = await ok(supabase.from("project_files").select("path").eq("project_id", id));
  if (files?.length) {
    await ok(supabase.storage.from("project-files").remove(files.map((f) => f.path)));
  }
  await ok(supabase.from("projects").delete().eq("id", id));
  revalidatePath("/notes");
  revalidatePath("/");
}

export async function updateProject(id: string, data: {
  title?: string;
  area?: "career" | "personal";
  status?: "active" | "seed" | "done";
  why?: string | null;
  repo_url?: string | null;
  live_url?: string | null;
}) {
  const { supabase } = await authed();
  // Explicit picks: touched_at must not move on a metadata edit.
  await ok(supabase.from("projects").update({
    title: optStr(data.title, "Title"),
    area: data.area,
    status: data.status,
    why: cap(data.why, "Why", 10000),
    repo_url: cap(data.repo_url, "Repo URL", 2000),
    live_url: cap(data.live_url, "Live URL", 2000),
  }).eq("id", id));
  revalidatePath("/notes");
  revalidatePath(`/notes/${id}`);
  revalidatePath("/");
}

export async function addProjectNote(projectId: string, body: string) {
  const { supabase, user } = await authed();
  body = str(body, "Note", 10000);
  const position = await topPosition(supabase, projectId);
  await Promise.all([
    ok(supabase.from("notes").insert({ user_id: user.id, project_id: projectId, body, source: "manual", position })),
    ok(supabase.from("projects").update({ touched_at: new Date().toISOString() }).eq("id", projectId)),
  ]);
  revalidatePath(`/notes/${projectId}`);
  revalidatePath("/notes");
  revalidatePath("/");
}

export async function toggleNote(noteId: string, done: boolean) {
  const { supabase } = await authed();
  await ok(supabase.from("notes").update({ done }).eq("id", noteId));
  revalidatePath("/notes");
  revalidatePath("/notes/[id]", "page");
  revalidatePath("/");
}

export async function reorderNote(noteId: string, position: number, projectId: string) {
  const { supabase } = await authed();
  num(position, "Position");
  await ok(supabase.from("notes").update({ position }).eq("id", noteId));
  revalidatePath(`/notes/${projectId}`);
  revalidatePath("/notes");
  revalidatePath("/");
}

export async function recordProjectFile(projectId: string, name: string, path: string, size: number) {
  const { supabase, user } = await authed();
  // The stored path is later handed to storage.remove — keep it inside the owner's folder.
  if (typeof path !== "string" || !path.startsWith(`${user.id}/${projectId}/`) || path.split("/").includes("..") || path.length > 1000) {
    throw new Error("Invalid file path");
  }
  await ok(supabase.from("project_files").insert({
    user_id: user.id,
    project_id: projectId,
    name: str(name, "File name"),
    path,
    size: num(size, "File size", 0),
  }));
  revalidatePath(`/notes/${projectId}`);
}

export async function deleteProjectFile(id: string) {
  const { supabase } = await authed();
  const file = await ok(supabase.from("project_files").select("path").eq("id", id).maybeSingle());
  if (file) {
    // Object first: a failure here leaves the row, so the file stays visible and retryable.
    await ok(supabase.storage.from("project-files").remove([file.path]));
    await ok(supabase.from("project_files").delete().eq("id", id));
  }
  revalidatePath("/notes");
  revalidatePath("/notes/[id]", "page");
}

export async function assignNoteToProject(noteId: string, projectId: string) {
  const { supabase } = await authed();
  const position = await topPosition(supabase, projectId);
  await ok(supabase.from("notes").update({ project_id: projectId, position }).eq("id", noteId));
  await ok(supabase.from("projects").update({ touched_at: new Date().toISOString() }).eq("id", projectId));
  revalidatePath("/notes");
  revalidatePath("/notes/sort");
  revalidatePath(`/notes/${projectId}`);
  revalidatePath("/");
}

export async function promoteNoteToProject(noteId: string, title: string, area: "career" | "personal") {
  const { supabase, user } = await authed();
  const project = await ok(supabase
    .from("projects")
    .insert({ user_id: user.id, title: str(title, "Title"), area, status: "seed", touched_at: new Date().toISOString() })
    .select("id")
    .single());
  if (!project) throw new Error("Project wasn't created"); // type guard: single() is typed nullable
  try {
    // Brand-new project, so the note is its only to-do: position 0.
    await ok(supabase.from("notes").update({ project_id: project.id, position: 0 }).eq("id", noteId));
  } catch (e) {
    // Roll back so a retry doesn't leave a duplicate empty project.
    await ok(supabase.from("projects").delete().eq("id", project.id)).catch(console.error); // best effort — the original error wins
    throw e;
  }
  revalidatePath("/notes");
  revalidatePath("/notes/sort");
}

export async function deleteNote(noteId: string) {
  const { supabase } = await authed();
  await ok(supabase.from("notes").delete().eq("id", noteId));
  revalidatePath("/notes");
  revalidatePath("/notes/sort");
  revalidatePath("/notes/[id]", "page");
  revalidatePath("/");
}

export async function quickCapture(body: string) {
  const { supabase, user } = await authed();
  await ok(supabase.from("notes").insert({ user_id: user.id, body: str(body, "Note", 10000), source: "quick-capture", project_id: null }));
  revalidatePath("/notes");
}

// ── Budget ───────────────────────────────────────────────────

export async function addExpense(data: {
  amount: number;
  category_id: string | null;
  note?: string | null;
  spent_on: string;
}) {
  const { supabase, user } = await authed();
  await ok(supabase.from("expenses").insert({
    user_id: user.id,
    amount: pos(data.amount, "Amount"),
    category_id: data.category_id,
    note: cap(data.note, "Note"),
    spent_on: fmt(data.spent_on, DATE, "Date"),
  }));
  revalidatePath("/budget");
}

export async function deleteExpense(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("expenses").delete().eq("id", id));
  revalidatePath("/budget");
}

export async function addCategory(name: string, budget?: number | null) {
  const { supabase, user } = await authed();
  if (budget != null) pos(budget, "Budget");
  await ok(supabase.from("budget_categories").insert({ user_id: user.id, name: str(name, "Name"), budget: budget ?? null }));
  revalidatePath("/budget");
}

export async function setCategoryBudget(id: string, budget: number | null) {
  const { supabase } = await authed();
  if (budget != null) pos(budget, "Budget");
  await ok(supabase.from("budget_categories").update({ budget }).eq("id", id));
  revalidatePath("/budget");
}

export async function renameCategory(id: string, name: string) {
  const { supabase } = await authed();
  await ok(supabase.from("budget_categories").update({ name: str(name, "Name") }).eq("id", id));
  revalidatePath("/budget");
}

export async function deleteCategory(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("budget_categories").delete().eq("id", id));
  revalidatePath("/budget");
}

export async function setAllowance(amount: number) {
  const { supabase, user } = await authed();
  num(amount, "Allowance", 0); // 0 is allowed: the UI uses it to clear the allowance
  await ok(supabase.from("budget_settings").upsert(
    { user_id: user.id, allowance: amount },
    { onConflict: "user_id" }
  ));
  revalidatePath("/budget");
}

export async function seedDefaultCategories() {
  const { supabase, user } = await authed();
  const defaults = ["Groceries", "Gas", "Dining", "Fun", "Other"];
  await ok(supabase
    .from("budget_categories")
    .insert(defaults.map((name) => ({ user_id: user.id, name }))));
  revalidatePath("/budget");
}

// ── School ───────────────────────────────────────────────────

export async function saveSchoolClass(data: {
  id?: string;
  name: string;
  days: number[];
  start_time: string | null;
  color: string;
}) {
  const { supabase, user } = await authed();
  if (!Array.isArray(data.days) || data.days.length > 7 || !data.days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)) {
    throw new Error("Days must be weekdays 1-7");
  }
  await ok(supabase.from("school_class").upsert({
    ...(data.id ? { id: data.id } : {}),
    user_id: user.id,
    name: str(data.name, "Name"),
    days: data.days,
    start_time: cap(data.start_time, "Start time", 8),
    color: fmt(data.color, /^#[0-9a-fA-F]{6}$/, "Colour"),
  }));
  revalidatePath("/school");
  revalidatePath("/");
}

export async function deleteSchoolClass(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("school_class").delete().eq("id", id));
  revalidatePath("/school");
  revalidatePath("/");
}

export async function addSchoolItem(data: {
  title: string;
  class_id: string;
  kind: "assignment" | "exam";
  due_on: string;
}) {
  const { supabase, user } = await authed();
  // New items land at the bottom of the weekly to-do.
  const last = await ok(supabase
    .from("school_item")
    .select("position")
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle());
  await ok(supabase.from("school_item").insert({
    user_id: user.id,
    title: str(data.title, "Title"),
    class_id: data.class_id,
    kind: data.kind,
    due_on: fmt(data.due_on, DATE, "Due date"),
    position: (last?.position ?? 0) + 1,
  }));
  revalidatePath("/school");
  revalidatePath("/");
}

export async function reorderSchoolItem(id: string, position: number) {
  const { supabase } = await authed();
  num(position, "Position");
  await ok(supabase.from("school_item").update({ position }).eq("id", id));
  revalidatePath("/school");
}

export async function moveSchoolItem(id: string, dueOn: string) {
  const { supabase } = await authed();
  await ok(supabase.from("school_item").update({ due_on: fmt(dueOn, DATE, "Due date") }).eq("id", id));
  revalidatePath("/school");
  revalidatePath("/");
}

export async function toggleSchoolItem(id: string, done: boolean) {
  const { supabase } = await authed();
  await ok(supabase.from("school_item").update({ done: !!done, done_on: done ? todayStr() : null }).eq("id", id));
  revalidatePath("/school");
  revalidatePath("/");
}

export async function deleteSchoolItem(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("school_item").delete().eq("id", id));
  revalidatePath("/school");
  revalidatePath("/");
}

// ── Life goals ────────────────────────────────────────────────

function revalidateLife() {
  revalidatePath("/life");
  revalidatePath("/");
}

type SeedGoal = {
  id: string; title: string; emoji: string; category: string; type: string; active: boolean; status: string;
  why?: string; firstMove?: string; nextMove?: string; targetDate?: string;
  steps?: LifeStep[]; count?: { current: number; seasonTarget?: number; lifetimeTarget?: number };
  requires?: string[]; imageQuery?: string;
};

// First-run import of lib/life-goals.json. Existing slugs are left alone, so re-running never overwrites edits.
export async function seedLifeGoals() {
  const { supabase, user } = await authed();
  const rows = (lifeSeed.goals as SeedGoal[]).map((g, i) => ({
    user_id: user.id,
    slug: g.id,
    title: g.title,
    emoji: g.emoji,
    category: g.category,
    type: g.type,
    active: g.active,
    status: g.status,
    why: g.why ?? null,
    first_move: g.firstMove ?? null,
    next_move: g.nextMove ?? null,
    target_date: g.targetDate ?? null,
    steps: g.steps ?? [],
    count_current: g.count?.current ?? 0,
    season_target: g.count?.seasonTarget ?? null,
    lifetime_target: g.count?.lifetimeTarget ?? null,
    requires: g.requires ?? [],
    image_query: g.imageQuery ?? null,
    position: i,
  }));
  await ok(supabase.from("life_goal").upsert(rows, { onConflict: "user_id,slug", ignoreDuplicates: true }));
  revalidateLife();
}

export async function addLifeGoal(title: string, category: string) {
  const { supabase, user } = await authed();
  if (!(LIFE_CATEGORIES as readonly string[]).includes(category)) throw new Error("Category is not valid");
  const last = await ok(supabase.from("life_goal").select("position").order("position", { ascending: false }).limit(1).maybeSingle());
  await ok(supabase.from("life_goal").insert({
    user_id: user.id,
    slug: crypto.randomUUID(),
    title: str(title, "Title", 200),
    emoji: "✨",
    category,
    position: (last?.position ?? 0) + 1,
  }));
  revalidateLife();
}

type LifeGoalEdit = Partial<Pick<LifeGoal,
  "title" | "emoji" | "category" | "active" | "why" | "first_move" | "next_move" | "target_date" | "notes" | "cover_url" | "season_target" | "lifetime_target"
>>;

// Empty text clears the field. Absent keys are left alone (undefined is dropped from the update).
const blank = (v: string | null | undefined, label: string, max = 500) =>
  v === undefined ? undefined : cap(v, label, max)?.trim() || null;

const target = (v: number | null | undefined, label: string) =>
  v == null ? v : Math.round(num(v, label, 0));

export async function saveLifeGoal(id: string, f: LifeGoalEdit) {
  const { supabase } = await authed();
  if (f.category !== undefined && !(LIFE_CATEGORIES as readonly string[]).includes(f.category)) throw new Error("Category is not valid");
  if (f.active !== undefined && typeof f.active !== "boolean") throw new Error("Active is not valid");
  await ok(supabase.from("life_goal").update({
    title: f.title === undefined ? undefined : str(f.title, "Title", 200),
    emoji: f.emoji === undefined ? undefined : (cap(f.emoji, "Icon", 16) ?? "").trim(),
    category: f.category,
    active: f.active,
    why: blank(f.why, "Why", 2000),
    first_move: blank(f.first_move, "First move"),
    next_move: blank(f.next_move, "Next move"),
    target_date: f.target_date ? fmt(f.target_date, DATE, "Target date") : f.target_date === undefined ? undefined : null,
    notes: blank(f.notes, "Notes", 5000),
    // A hand-pasted cover drops the old photographer credit.
    ...(f.cover_url === undefined ? {} : { cover_url: link(f.cover_url), cover_credit: null }),
    season_target: target(f.season_target, "Season target"),
    lifetime_target: target(f.lifetime_target, "Lifetime target"),
  }).eq("id", id));
  revalidateLife();
}

// ponytail: whole-array write, last save wins (same trade as learning_track.steps).
export async function saveLifeGoalSteps(id: string, list: LifeStep[]) {
  const { supabase } = await authed();
  if (!Array.isArray(list) || list.length > 50) throw new Error("A goal can have at most 50 steps");
  const steps = list.map((s) => ({
    label: str(s.label, "Step", 200),
    done: s.done === true,
    ...(s.done === true && s.doneDate ? { doneDate: fmt(s.doneDate, DATE, "Step date") } : {}),
  }));
  await ok(supabase.from("life_goal").update({ steps }).eq("id", id));
  revalidateLife();
}

export async function setLifeCount(id: string, current: number) {
  const { supabase } = await authed();
  await ok(supabase.from("life_goal").update({ count_current: Math.round(num(current, "Count", 0)) }).eq("id", id));
  revalidateLife();
}

// "Today's move" done: log it and clear it, so the card asks for the next one.
export async function completeMove(goalId: string) {
  const { supabase, user } = await authed();
  const goal = await ok(supabase.from("life_goal").select("next_move").eq("id", goalId).maybeSingle());
  if (!goal?.next_move) throw new Error("That goal has no next move to finish");
  await ok(supabase.from("life_move_log").insert({ user_id: user.id, goal_id: goalId, move: goal.next_move, done_on: todayStr() }));
  await ok(supabase.from("life_goal").update({ next_move: null }).eq("id", goalId));
  revalidateLife();
}

export async function setLifeGoalDone(id: string, done: boolean) {
  const { supabase } = await authed();
  if (done) {
    await ok(supabase.from("life_goal").update({ status: "done", completed_on: todayStr() }).eq("id", id));
  } else {
    const goal = await ok(supabase.from("life_goal").select("active").eq("id", id).maybeSingle());
    await ok(supabase.from("life_goal").update({ status: goal?.active ? "active" : "someday", completed_on: null }).eq("id", id));
  }
  revalidateLife();
}

// The cover is one image from the goal's own album. null goes back to the stock cover.
export async function setLifeGoalPhoto(id: string, path: string | null) {
  const { supabase } = await authed();
  if (path !== null) {
    const media = await ok(supabase.from("life_media").select("id").eq("goal_id", id).eq("path", path).eq("kind", "image").maybeSingle());
    if (!media) throw new Error("That photo isn't in this goal's album");
  }
  await ok(supabase.from("life_goal").update({ photo_path: path }).eq("id", id));
  revalidateLife();
}

// Looks up a stock cover for every goal that has neither a cover nor my own photo.
// Stops at the first Unsplash error (rate limit is 50/hour on a demo key); covers saved before it stay.
export async function fillCovers() {
  const { supabase } = await authed();
  const goals = await ok(supabase.from("life_goal").select("id, image_query").is("cover_url", null).is("photo_path", null).not("image_query", "is", null).order("position"));
  for (const g of goals ?? []) {
    const cover = await findCover(g.image_query);
    if (cover) await ok(supabase.from("life_goal").update({ cover_url: cover.url, cover_credit: cover.credit }).eq("id", g.id));
  }
  revalidateLife();
}

export async function addCounterEntry(counter: string, name: string, happenedOn: string | null) {
  const { supabase, user } = await authed();
  if (!LIFE_COUNTERS.some((c) => c.key === counter)) throw new Error("Counter is not valid");
  await ok(supabase.from("life_counter_entry").insert({
    user_id: user.id,
    counter,
    name: str(name, "Name", 200),
    happened_on: happenedOn ? fmt(happenedOn, DATE, "Date") : null,
  }));
  revalidatePath("/life");
}

// A named item on a count goal (a song, a dish). Adding one counts as +1.
export async function addGoalEntry(goalId: string, name: string, happenedOn: string | null) {
  const { supabase, user } = await authed();
  const goal = await ok(supabase.from("life_goal").select("count_current").eq("id", goalId).maybeSingle());
  if (!goal) throw new Error("Goal not found");
  await ok(supabase.from("life_counter_entry").insert({
    user_id: user.id,
    goal_id: goalId,
    name: str(name, "Name", 200),
    happened_on: happenedOn ? fmt(happenedOn, DATE, "Date") : null,
  }));
  await ok(supabase.from("life_goal").update({ count_current: goal.count_current + 1 }).eq("id", goalId));
  revalidateLife();
}

// Free text on an entry; empty clears it.
export async function saveEntryNotes(id: string, notes: string) {
  const { supabase } = await authed();
  if (typeof notes !== "string" || notes.length > 20_000) throw new Error("Notes must be under 20000 characters");
  await ok(supabase.from("life_counter_entry").update({ notes: notes.trim() || null }).eq("id", id));
  revalidateLife();
}

export async function deleteCounterEntry(id: string) {
  const { supabase } = await authed();
  const entry = await ok(supabase.from("life_counter_entry").select("goal_id, life_media(path)").eq("id", id).maybeSingle());
  if (!entry) return;
  // Storage doesn't cascade: album files go first, so a failure leaves the entry visible and retryable.
  const paths = (entry.life_media ?? []).map((m) => m.path);
  if (paths.length) await ok(supabase.storage.from("goal-photos").remove(paths));
  await ok(supabase.from("life_counter_entry").delete().eq("id", id));
  if (entry.goal_id) {
    const goal = await ok(supabase.from("life_goal").select("count_current").eq("id", entry.goal_id).maybeSingle());
    if (goal) await ok(supabase.from("life_goal").update({ count_current: Math.max(0, goal.count_current - 1) }).eq("id", entry.goal_id));
  }
  revalidateLife();
}

// The browser uploads to the goal-photos bucket, then records each file here.
// A goal's first photo becomes its cover.
export async function recordLifeMedia(owner: "entry" | "goal", ownerId: string, path: string, kind: string) {
  const { supabase, user } = await authed();
  // The stored path is later handed to storage.remove — keep it inside the owner's folder.
  if (typeof path !== "string" || !path.startsWith(`${user.id}/${ownerId}/`) || path.split("/").includes("..") || path.length > 1000) {
    throw new Error("Invalid file path");
  }
  if (kind !== "image" && kind !== "video") throw new Error("Only photos and videos can go in an album");
  if (owner !== "entry" && owner !== "goal") throw new Error("Album is not valid");
  await ok(supabase.from("life_media").insert({ user_id: user.id, [owner === "goal" ? "goal_id" : "entry_id"]: ownerId, path, kind }));
  if (owner === "goal" && kind === "image") {
    await ok(supabase.from("life_goal").update({ photo_path: path }).eq("id", ownerId).is("photo_path", null));
  }
  revalidatePath("/life");
}

export async function deleteLifeMedia(id: string) {
  const { supabase } = await authed();
  const media = await ok(supabase.from("life_media").select("path, goal_id").eq("id", id).maybeSingle());
  if (media) {
    // Object first: a failure here leaves the row, so the file stays visible and retryable.
    await ok(supabase.storage.from("goal-photos").remove([media.path]));
    await ok(supabase.from("life_media").delete().eq("id", id));
    if (media.goal_id) {
      // If that was the cover, the next photo in the album takes over (or none).
      const next = await ok(supabase.from("life_media").select("path").eq("goal_id", media.goal_id).eq("kind", "image").order("created_at").limit(1).maybeSingle());
      await ok(supabase.from("life_goal").update({ photo_path: next?.path ?? null }).eq("id", media.goal_id).eq("photo_path", media.path));
    }
  }
  revalidatePath("/life");
}

// The first log also starts the streak clock if no start date is set yet.
export async function logJournal(date: string, on: boolean) {
  const { supabase, user } = await authed();
  fmt(date, DATE, "Date");
  if (on) {
    await ok(supabase.from("journal_log").upsert({ user_id: user.id, date }, { onConflict: "user_id,date", ignoreDuplicates: true }));
    const settings = await ok(supabase.from("user_settings").select("journal_start").maybeSingle());
    if (!settings?.journal_start) await ok(supabase.from("user_settings").upsert({ user_id: user.id, journal_start: date }));
  } else {
    await ok(supabase.from("journal_log").delete().eq("date", date));
  }
  revalidatePath("/");
}

export async function setJournalStart(date: string | null) {
  const { supabase, user } = await authed();
  await ok(supabase.from("user_settings").upsert({ user_id: user.id, journal_start: date ? fmt(date, DATE, "Start date") : null }));
  revalidatePath("/");
}

// ── Coach (triathlon) ─────────────────────────────────────────
// Rows are written by the ~/health-coach agents too; the tab only flips status,
// logs check-ins and calories, and edits gear. Intervals.icu is told first so the
// watch never disagrees with the dashboard.

const TRI_STATUSES: TriSessionStatus[] = ["planned", "adjusted", "done", "partial", "skipped", "moved"];

export async function setTriSessionStatus(id: string, status: TriSessionStatus, newDate?: string) {
  const { supabase } = await authed();
  if (!TRI_STATUSES.includes(status)) throw new Error("Unknown status");
  const s = await ok(supabase.from("tri_session").select("id,date,intervals_event_id,adjusted_reason").eq("id", id).maybeSingle());
  if (!s) throw new Error("Session not found");
  const patch: Record<string, unknown> = { status };
  if (status === "moved") {
    const to = fmt(newDate ?? "", DATE, "New date");
    if (s.intervals_event_id) await moveEvent(s.intervals_event_id, to);
    Object.assign(patch, { date: to, status: "planned", adjusted_reason: `moved from ${s.date} by Jacob` });
  } else if (status === "skipped" && s.intervals_event_id) {
    await deleteEvent(s.intervals_event_id);
    patch.intervals_event_id = null;
  }
  await ok(supabase.from("tri_session").update(patch).eq("id", id));
  revalidatePath("/coach");
}

export async function addTriCheckin(data: {
  date: string;
  session_id?: string | null;
  rpe: number | null;
  legs: string | null;
  sleep: string | null;
  mood: string | null;
  pain: boolean;
  pain_where: string | null;
  notes: string | null;
  channel: "tab" | "voice";
  crowd?: number | null;
}) {
  const { supabase, user } = await authed();
  if (data.rpe != null && (!Number.isInteger(data.rpe) || data.rpe < 1 || data.rpe > 10)) throw new Error("Effort is 1-10");
  if (data.crowd != null && (!Number.isInteger(data.crowd) || data.crowd < 1 || data.crowd > 5)) throw new Error("Crowd is 1-5");
  await ok(supabase.from("tri_checkin").insert({
    user_id: user.id,
    date: fmt(data.date, DATE, "Date"),
    session_id: data.session_id ?? null,
    kind: "post_session",
    channel: data.channel === "voice" ? "voice" : "tab",
    rpe: data.rpe,
    legs: cap(data.legs, "Legs", 40),
    sleep: cap(data.sleep, "Sleep", 40),
    mood: cap(data.mood, "Mood", 40),
    pain: !!data.pain,
    pain_where: cap(data.pain_where, "Pain", 200),
    notes: cap(data.notes, "Notes", 2000),
    crowd: data.crowd ?? null,
  }));
  revalidatePath("/coach");
}

export async function setTriGearStatus(id: string, status: "have" | "shopping" | "need" | "ordered") {
  const { supabase } = await authed();
  if (!["have", "shopping", "need", "ordered"].includes(status)) throw new Error("Unknown status");
  await ok(supabase.from("tri_gear").update({ status }).eq("id", id));
  revalidatePath("/coach");
}

// Calories typed in the tab (the nightly email was retired Oct 2026). Upsert so a
// day with WHOOP data already in health_day keeps it.
export async function saveTriCalories(data: { date: string; calories: number | null; protein: number | null; carbs: number | null; fat: number | null }) {
  const { supabase, user } = await authed();
  const n = (v: number | null, label: string) => (v == null ? null : num(v, label, 0));
  await ok(supabase.from("health_day").upsert({
    user_id: user.id,
    date: fmt(data.date, DATE, "Date"),
    calories: n(data.calories, "Calories"),
    protein: n(data.protein, "Protein"),
    carbs: n(data.carbs, "Carbs"),
    fat: n(data.fat, "Fat"),
  }, { onConflict: "user_id,date" }));
  revalidatePath("/coach");
}

export async function saveKcalTarget(kcal: number | null) {
  const { supabase, user } = await authed();
  await ok(supabase.from("tri_profile").update({ kcal_target: kcal == null ? null : Math.round(num(kcal, "Daily target", 0)) }).eq("user_id", user.id));
  revalidatePath("/coach");
}

// Lift log: re-saving a day's exercise replaces its sets, so edits are idempotent.
export async function saveLiftSets(data: {
  date: string;
  session_id: string | null;
  exercise: string;
  sets: { set_no: number; reps: number | null; weight_lb: number | null; rpe: number | null }[];
}) {
  const { supabase, user } = await authed();
  const date = fmt(data.date, DATE, "Date");
  const exercise = str(data.exercise, "Exercise", 80);
  if (!Array.isArray(data.sets) || data.sets.length > 12) throw new Error("Sets must be 1-12");
  const rows = data.sets
    .filter((st) => st.reps != null || st.weight_lb != null)
    .map((st) => ({
      user_id: user.id, date, session_id: data.session_id, exercise, set_no: num(st.set_no, "Set", 1),
      reps: st.reps == null ? null : num(st.reps, "Reps", 0),
      weight_lb: st.weight_lb == null ? null : num(st.weight_lb, "Weight", 0),
      rpe: st.rpe == null ? null : num(st.rpe, "RPE", 1),
    }));
  await ok(supabase.from("tri_lift_log").delete().eq("date", date).eq("exercise", exercise));
  if (rows.length) await ok(supabase.from("tri_lift_log").insert(rows));
  revalidatePath("/coach/lift");
  revalidatePath("/coach");
}

// ── Dates ─────────────────────────────────────────────────────
// Shared with the partner in user_settings.partner_id; RLS (shared_with_me) does the sharing.

const DATE_COSTS = ["free", "$", "$$", "$$$"];
const DATE_DURATIONS = ["1h", "evening", "half day", "full day"];

export type DateIdeaEdit = {
  kind?: string; title?: string; note?: string | null; url?: string | null; category?: string;
  cost?: string; duration?: string; event_on?: string | null; event_until?: string | null; want_more?: boolean;
  done_on?: string | null; position?: number;
};

function dateIdeaFields(f: DateIdeaEdit) {
  const row: Record<string, unknown> = {};
  if (f.kind !== undefined) { if (!["activity", "restaurant", "cafe"].includes(f.kind)) throw new Error("Kind is not valid"); row.kind = f.kind; }
  if (f.title !== undefined) row.title = str(f.title, "Title", 200);
  if (f.note !== undefined) row.note = cap(f.note, "Note", 2000)?.trim() || null;
  if (f.url !== undefined) row.url = f.url && /^https?:\/\/\S{1,900}$/.test(f.url.trim()) ? f.url.trim() : null;
  if (f.category !== undefined) row.category = str(f.category, "Category", 30).toLowerCase();
  if (f.cost !== undefined) { if (!DATE_COSTS.includes(f.cost)) throw new Error("Cost is not valid"); row.cost = f.cost; }
  if (f.duration !== undefined) { if (!DATE_DURATIONS.includes(f.duration)) throw new Error("Time is not valid"); row.duration = f.duration; }
  if (f.event_on !== undefined) row.event_on = f.event_on ? fmt(f.event_on, DATE, "Date") : null;
  if (f.event_until !== undefined) row.event_until = f.event_until ? fmt(f.event_until, DATE, "End date") : null;
  if (f.want_more !== undefined) row.want_more = !!f.want_more;
  if (f.done_on !== undefined) row.done_on = f.done_on ? fmt(f.done_on, DATE, "Done date") : null;
  if (f.position !== undefined) row.position = num(f.position, "Position");
  return row;
}

// First-run import of lib/date-ideas.json; a no-op once the starter rows exist (weekly rows don't count).
export async function seedDateIdeas() {
  const { supabase, user } = await authed();
  const existing = await ok(supabase.from("date_idea").select("id").eq("source", "seed").limit(1));
  if (existing?.length) return;
  await ok(supabase.from("date_idea").insert((dateSeed as DateIdeaEdit[]).map((d, i) => ({ ...dateIdeaFields(d), user_id: user.id, source: "seed", position: i }))));
  revalidatePath("/dates");
}

export async function addDateIdea(f: DateIdeaEdit) {
  const { supabase, user } = await authed();
  const top = await ok(supabase.from("date_idea").select("position").is("done_on", null).order("position").limit(1).maybeSingle());
  await ok(supabase.from("date_idea").insert({ ...dateIdeaFields({ cost: "$", duration: "evening", category: "other", ...f }), user_id: user.id, position: (top?.position ?? 1) - 1 }));
  revalidatePath("/dates");
}

export async function saveDateIdea(id: string, f: DateIdeaEdit) {
  const { supabase } = await authed();
  await ok(supabase.from("date_idea").update(dateIdeaFields(f)).eq("id", id));
  revalidatePath("/dates");
}

export async function reorderDateIdea(id: string, position: number) {
  const { supabase } = await authed();
  await ok(supabase.from("date_idea").update({ position: num(position, "Position") }).eq("id", id));
  revalidatePath("/dates");
}

// Done flips it into a scrapbook entry (photos, review, scores). Undone keeps them.
// The date defaults to today and can be changed afterwards via saveDateIdea({ done_on }).
export async function setDateDone(id: string, done: boolean) {
  const { supabase } = await authed();
  await ok(supabase.from("date_idea").update({ done_on: done ? todayStr() : null }).eq("id", id));
  revalidatePath("/dates");
}

export async function saveDateReview(id: string, review: string) {
  const { supabase } = await authed();
  if (typeof review !== "string" || review.length > 20_000) throw new Error("Review must be under 20000 characters");
  await ok(supabase.from("date_idea").update({ review: review.trim() || null }).eq("id", id));
  revalidatePath("/dates");
}

// One score per person; null clears mine.
export async function setDateScore(ideaId: string, score: number | null) {
  const { supabase, user } = await authed();
  if (score === null) {
    await ok(supabase.from("date_score").delete().eq("idea_id", ideaId).eq("user_id", user.id));
  } else {
    if (!Number.isInteger(score) || score < 1 || score > 10) throw new Error("Score must be 1-10");
    await ok(supabase.from("date_score").upsert({ idea_id: ideaId, user_id: user.id, score }, { onConflict: "idea_id,user_id" }));
  }
  revalidatePath("/dates");
}

export async function deleteDateIdea(id: string) {
  const { supabase } = await authed();
  const idea = await ok(supabase.from("date_idea").select("date_media(path)").eq("id", id).maybeSingle());
  if (!idea) return;
  // Storage doesn't cascade: files first, so a failure leaves the idea visible and retryable.
  const paths = (idea.date_media ?? []).map((m) => m.path);
  if (paths.length) await ok(supabase.storage.from("date-photos").remove(paths));
  await ok(supabase.from("date_idea").delete().eq("id", id));
  revalidatePath("/dates");
}

// The browser uploads to the date-photos bucket, then records each file here.
export async function recordDateMedia(ideaId: string, path: string, kind: string) {
  const { supabase, user } = await authed();
  if (typeof path !== "string" || !path.startsWith(`${ideaId}/`) || path.split("/").includes("..") || path.length > 1000) throw new Error("Invalid file path");
  if (kind !== "image" && kind !== "video") throw new Error("Only photos and videos can go in an album");
  await ok(supabase.from("date_media").insert({ idea_id: ideaId, user_id: user.id, path, kind }));
  revalidatePath("/dates");
}

export async function deleteDateMedia(id: string) {
  const { supabase } = await authed();
  const media = await ok(supabase.from("date_media").select("path").eq("id", id).maybeSingle());
  if (media) {
    await ok(supabase.storage.from("date-photos").remove([media.path]));
    await ok(supabase.from("date_media").delete().eq("id", id));
  }
  revalidatePath("/dates");
}

// ── Coffee ────────────────────────────────────────────────────
// Mine only. Photos share the goal-photos bucket: <user_id>/<shop_id>/<ts>-<filename>.

export type CoffeeEdit = Partial<Pick<CoffeeShop,
  "name" | "neighbourhood" | "address" | "maps_url" | "hours" | "visited_on" | "rating" | "coffee_score" | "study_score" | "wifi" | "outlets"
  | "noise" | "seating" | "go_to_order" | "price" | "review">>;

function score10(v: number | null, label: string) {
  if (v !== null && (!Number.isInteger(v) || v < 1 || v > 10)) throw new Error(`${label} must be 1-10`);
  return v;
}

function oneOf<T extends string>(v: T | null, allowed: string[], label: string) {
  if (v !== null && !allowed.includes(v)) throw new Error(`${label} is not valid`);
  return v;
}

const yesNo = (v: boolean | null) => (v === null ? null : !!v);

function coffeeFields(f: CoffeeEdit) {
  const row: Record<string, unknown> = {};
  if (f.name !== undefined) row.name = str(f.name, "Name", 200);
  if (f.neighbourhood !== undefined) row.neighbourhood = cap(f.neighbourhood, "Neighbourhood", 60)?.trim() || null;
  if (f.address !== undefined) row.address = cap(f.address, "Address", 300)?.trim() || null;
  if (f.maps_url !== undefined) row.maps_url = f.maps_url && /^https?:\/\/\S{1,900}$/.test(f.maps_url.trim()) ? f.maps_url.trim() : null;
  if (f.hours !== undefined) row.hours = cleanHours(f.hours);
  if (f.visited_on !== undefined) row.visited_on = f.visited_on ? fmt(f.visited_on, DATE, "Visited date") : null;
  if (f.rating !== undefined) row.rating = score10(f.rating, "Rating");
  if (f.coffee_score !== undefined) row.coffee_score = score10(f.coffee_score, "Coffee score");
  if (f.study_score !== undefined) row.study_score = score10(f.study_score, "Study score");
  if (f.wifi !== undefined) row.wifi = yesNo(f.wifi);
  if (f.outlets !== undefined) row.outlets = yesNo(f.outlets);
  if (f.noise !== undefined) row.noise = oneOf(f.noise, ["quiet", "medium", "loud"], "Noise");
  if (f.seating !== undefined) row.seating = oneOf(f.seating, ["few", "some", "lots"], "Seating");
  if (f.go_to_order !== undefined) row.go_to_order = cap(f.go_to_order, "Go-to order", 300)?.trim() || null;
  if (f.price !== undefined) row.price = oneOf(f.price, DATE_COSTS, "Price");
  if (f.review !== undefined) row.review = cap(f.review, "Review", 20_000)?.trim() || null;
  return row;
}

// New shops land on top of "want to go".
export async function addCoffeeShop(f: CoffeeEdit) {
  const { supabase, user } = await authed();
  const top = await ok(supabase.from("coffee_shop").select("position").order("position").limit(1).maybeSingle());
  await ok(supabase.from("coffee_shop").insert({ ...coffeeFields(f), name: str(f.name ?? "", "Name", 200), user_id: user.id, position: (top?.position ?? 1) - 1 }));
  revalidatePath("/coffee");
}

export async function saveCoffeeShop(id: string, f: CoffeeEdit) {
  const { supabase } = await authed();
  await ok(supabase.from("coffee_shop").update(coffeeFields(f)).eq("id", id));
  revalidatePath("/coffee");
}

export async function deleteCoffeeShop(id: string) {
  const { supabase } = await authed();
  const shop = await ok(supabase.from("coffee_shop").select("coffee_media(path)").eq("id", id).maybeSingle());
  if (!shop) return;
  // Storage doesn't cascade: files first, so a failure leaves the shop visible and retryable.
  const paths = (shop.coffee_media ?? []).map((m) => m.path);
  if (paths.length) await ok(supabase.storage.from("goal-photos").remove(paths));
  await ok(supabase.from("coffee_shop").delete().eq("id", id));
  revalidatePath("/coffee");
}

// The browser uploads to the goal-photos bucket, then records each file here.
export async function recordCoffeeMedia(shopId: string, path: string, kind: string) {
  const { supabase, user } = await authed();
  if (typeof path !== "string" || !path.startsWith(`${user.id}/${shopId}/`) || path.split("/").includes("..") || path.length > 1000) throw new Error("Invalid file path");
  if (kind !== "image" && kind !== "video") throw new Error("Only photos and videos can go in an album");
  await ok(supabase.from("coffee_media").insert({ shop_id: shopId, user_id: user.id, path, kind }));
  revalidatePath("/coffee");
}

export async function deleteCoffeeMedia(id: string) {
  const { supabase } = await authed();
  const media = await ok(supabase.from("coffee_media").select("path").eq("id", id).maybeSingle());
  if (media) {
    await ok(supabase.storage.from("goal-photos").remove([media.path]));
    await ok(supabase.from("coffee_media").delete().eq("id", id));
  }
  revalidatePath("/coffee");
}

// ── Career ────────────────────────────────────────────────────

function revalidateCareer() { revalidatePath("/career"); revalidatePath("/"); }

export type CareerAppEdit = { role?: string; company?: string; location?: string | null; term?: string | null; status?: string; url?: string | null; notes?: string | null; applied_on?: string | null; heard_on?: string | null };
export type CareerContactEdit = {
  name?: string; role?: string | null; company?: string | null; why?: string | null; channel?: string; stage?: string; email?: string | null; linkedin_url?: string | null;
  draft?: string | null; sent_on?: string | null; next_followup?: string | null; last_touch?: string | null; do_not_contact?: boolean;
};

const optDate = (v: string | null | undefined, label: string) => (v === undefined ? undefined : v ? fmt(v, DATE, label) : null);
const optUrl = (v: string | null | undefined) => (v === undefined ? undefined : v && /^https?:\/\/\S{1,900}$/.test(v.trim()) ? v.trim() : null);
const optText = (v: string | null | undefined, label: string, max = 2000) => (v === undefined ? undefined : cap(v, label, max)?.trim() || null);

function careerAppFields(f: CareerAppEdit) {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (f.role !== undefined) row.role = str(f.role, "Role", 200);
  if (f.company !== undefined) row.company = str(f.company, "Company", 200);
  if (f.location !== undefined) row.location = optText(f.location, "Location", 200);
  if (f.term !== undefined) row.term = optText(f.term, "Term", 200);
  if (f.status !== undefined) { if (!APP_STATUSES.includes(f.status as never)) throw new Error("Status is not valid"); row.status = f.status; }
  if (f.url !== undefined) row.url = optUrl(f.url);
  if (f.notes !== undefined) row.notes = optText(f.notes, "Notes");
  if (f.applied_on !== undefined) row.applied_on = optDate(f.applied_on, "Applied date");
  if (f.heard_on !== undefined) row.heard_on = optDate(f.heard_on, "Heard-back date");
  return row;
}

function careerContactFields(f: CareerContactEdit) {
  const row: Record<string, unknown> = {};
  if (f.name !== undefined) row.name = str(f.name, "Name", 200);
  for (const k of ["role", "company", "why", "email"] as const) if (f[k] !== undefined) row[k] = optText(f[k], k, 500);
  if (f.channel !== undefined) { if (f.channel !== "email" && f.channel !== "linkedin") throw new Error("Channel is not valid"); row.channel = f.channel; }
  if (f.stage !== undefined) { if (!CONTACT_STAGES.includes(f.stage as never)) throw new Error("Stage is not valid"); row.stage = f.stage; }
  if (f.linkedin_url !== undefined) row.linkedin_url = optUrl(f.linkedin_url);
  if (f.draft !== undefined) row.draft = optText(f.draft, "Draft", 5000);
  if (f.sent_on !== undefined) row.sent_on = optDate(f.sent_on, "Sent date");
  if (f.next_followup !== undefined) row.next_followup = optDate(f.next_followup, "Follow-up date");
  if (f.last_touch !== undefined) row.last_touch = optDate(f.last_touch, "Last touch");
  if (f.do_not_contact !== undefined) row.do_not_contact = !!f.do_not_contact;
  return row;
}

// First-run import of lib/career-seed.json; a no-op once any pipeline row exists.
export async function seedCareer(week: string) {
  const { supabase, user } = await authed();
  fmt(week, DATE, "Week");
  const existing = await ok(supabase.from("career_app").select("id").limit(1));
  if (existing?.length) return;
  await ok(supabase.from("career_todo").insert(careerSeed.todos.map((text, i) => ({ user_id: user.id, week, text, position: i }))));
  await ok(supabase.from("career_app").insert(careerSeed.apps.map((a) => ({ ...careerAppFields(a), user_id: user.id }))));
  await ok(supabase.from("career_contact").insert(careerSeed.contacts.map((c) => ({ ...careerContactFields(c), user_id: user.id }))));
  await ok(supabase.from("career_win").insert(careerSeed.wins.map((w) => ({ user_id: user.id, text: w.text, metric: w.metric || null }))));
  revalidateCareer();
}

export async function addCareerTodo(week: string, text: string) {
  const { supabase, user } = await authed();
  const top = await ok(supabase.from("career_todo").select("position").eq("week", fmt(week, DATE, "Week")).order("position", { ascending: false }).limit(1).maybeSingle());
  await ok(supabase.from("career_todo").insert({ user_id: user.id, week, text: str(text, "To-do", 500), position: (top?.position ?? 0) + 1 }));
  revalidateCareer();
}
export async function toggleCareerTodo(id: string, done: boolean) {
  const { supabase } = await authed();
  await ok(supabase.from("career_todo").update({ done: !!done, done_on: done ? todayStr() : null }).eq("id", id));
  revalidateCareer();
}
export async function deleteCareerTodo(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("career_todo").delete().eq("id", id));
  revalidateCareer();
}

export async function addCareerApp(f: CareerAppEdit) {
  const { supabase, user } = await authed();
  await ok(supabase.from("career_app").insert({ ...careerAppFields({ status: "to_apply", ...f }), user_id: user.id }));
  revalidateCareer();
}
export async function saveCareerApp(id: string, f: CareerAppEdit) {
  const { supabase } = await authed();
  await ok(supabase.from("career_app").update(careerAppFields(f)).eq("id", id));
  revalidateCareer();
}
export async function reorderCareerApp(id: string, position: number) {
  const { supabase } = await authed();
  await ok(supabase.from("career_app").update({ position: num(position, "Position") }).eq("id", id));
  revalidateCareer();
}
export async function deleteCareerApp(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("career_app").delete().eq("id", id));
  revalidateCareer();
}

export async function addCareerContact(f: CareerContactEdit) {
  const { supabase, user } = await authed();
  await ok(supabase.from("career_contact").insert({ ...careerContactFields(f), user_id: user.id }));
  revalidateCareer();
}
export async function saveCareerContact(id: string, f: CareerContactEdit) {
  const { supabase } = await authed();
  await ok(supabase.from("career_contact").update(careerContactFields(f)).eq("id", id));
  revalidateCareer();
}
export async function deleteCareerContact(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("career_contact").delete().eq("id", id));
  revalidateCareer();
}

export async function addCareerWin(text: string, metric: string | null, happenedOn: string | null) {
  const { supabase, user } = await authed();
  await ok(supabase.from("career_win").insert({ user_id: user.id, text: str(text, "Win", 500), metric: optText(metric, "Metric", 100), happened_on: optDate(happenedOn, "Date") }));
  revalidateCareer();
}
export async function saveCareerWin(id: string, text: string, metric: string | null, happenedOn: string | null) {
  const { supabase } = await authed();
  await ok(supabase.from("career_win").update({ text: str(text, "Win", 500), metric: optText(metric, "Metric", 100), happened_on: optDate(happenedOn, "Date") }).eq("id", id));
  revalidateCareer();
}
export async function deleteCareerWin(id: string) {
  const { supabase } = await authed();
  await ok(supabase.from("career_win").delete().eq("id", id));
  revalidateCareer();
}

export async function setSalesExpSince(since: string | null) {
  const { supabase, user } = await authed();
  await ok(supabase.from("user_settings").upsert({ user_id: user.id, sales_exp_since: optDate(since, "Start date") }, { onConflict: "user_id" }));
  revalidateCareer();
}
export async function reorderCareerTodo(id: string, position: number) {
  const { supabase } = await authed();
  await ok(supabase.from("career_todo").update({ position: num(position, "Position") }).eq("id", id));
  revalidateCareer();
}
