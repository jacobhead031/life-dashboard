// The Work to-do rows shown on Today and on the Work overview: assignments, this week's
// career to-dos and the next step of each course, each one tickable.
import type { CheckAct } from "@/components/CheckItem";
import type { CareerTodo, LearningTrack, SchoolItem } from "./types";
import { daysBetween } from "./utils";

export type SchoolRow = SchoolItem & { school_class: { name: string } | null };
export type WorkRow = { key: string; title: string; meta: string; done: boolean; act: CheckAct; url?: string };

/** "today", "tomorrow", "overdue", or a short date. */
export function dueLabel(due: string, today: string): string {
  const n = daysBetween(today, due);
  if (n < 0) return "overdue";
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  return new Date(`${due}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

export function schoolRows(items: SchoolRow[], today: string): WorkRow[] {
  return items.map((i) => ({
    key: `s-${i.id}`,
    title: i.title,
    meta: [i.school_class?.name, i.done ? "done" : `due ${dueLabel(i.due_on, today)}`].filter(Boolean).join(" · "),
    done: i.done,
    act: { kind: "school", id: i.id },
  }));
}

export function careerRows(todos: CareerTodo[]): WorkRow[] {
  return todos.map((t) => ({ key: `c-${t.id}`, title: t.text, meta: "Career", done: t.done, act: { kind: "career", id: t.id } }));
}

function stepRows(t: LearningTrack, today: string, steps = t.steps): WorkRow[] {
  return steps.map((s) => ({
    key: `l-${t.id}-${s.id}`,
    title: s.title || t.name,
    meta: [t.name, !s.done && s.due ? `due ${dueLabel(s.due, today)}` : null].filter(Boolean).join(" · "),
    done: s.done,
    url: s.url,
    act: { kind: "step", trackId: t.id, stepId: s.id } as CheckAct,
  }));
}

/** The Work overview, per course: any step ticked today, then the first open one. */
export function nextStepRows(tracks: LearningTrack[], today: string): WorkRow[] {
  return tracks.flatMap((t) => {
    const next = t.steps.find((s) => !s.done);
    return stepRows(t, today, [...t.steps.filter((s) => s.done && s.doneDate === today), ...(next ? [next] : [])]);
  });
}

/**
 * Today's list: what is due by today, plus anything finished today. Finishing something never
 * pulls the next thing forward, so a finished day reads as all ticks.
 */
export function todayWorkRows(school: SchoolRow[], todos: CareerTodo[], tracks: LearningTrack[], today: string): WorkRow[] {
  const steps = tracks.map((t) => ({ ...t, steps: t.steps.filter((s) => (s.done ? s.doneDate === today : !!s.due && s.due <= today)) }));
  const all = [
    ...schoolRows(school.filter((i) => (i.done ? i.done_on === today : i.due_on <= today)), today),
    ...steps.flatMap((t) => stepRows(t, today)),
    // Career to-dos belong to a week, not a day: they show here once ticked.
    ...careerRows(todos.filter((t) => t.done && t.done_on === today)),
  ];
  return [...all.filter((r) => r.done), ...all.filter((r) => !r.done)];
}
