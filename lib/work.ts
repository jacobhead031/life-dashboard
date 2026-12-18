// The Work to-do rows shown on Today and on the Work overview: assignments, this week's
// career to-dos and the next step of each course, each one tickable.
import type { CheckAct } from "@/components/CheckItem";
import type { CareerTodo, LearningTrack, SchoolItem } from "./types";
import { daysBetween } from "./utils";

export type SchoolRow = SchoolItem & { school_class: { name: string } | null };
export type WorkRow = { key: string; title: string; meta: string; done: boolean; act: CheckAct };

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

/** Per course: any step ticked today, then the first open one. */
export function stepRows(tracks: LearningTrack[], today: string): WorkRow[] {
  return tracks.flatMap((t) => {
    const next = t.steps.find((s) => !s.done);
    const shown = [...t.steps.filter((s) => s.done && s.doneDate === today), ...(next ? [next] : [])];
    return shown.map((s) => ({
      key: `l-${t.id}-${s.id}`,
      title: s.title || t.name,
      meta: [t.name, !s.done && s.due ? `due ${dueLabel(s.due, today)}` : null].filter(Boolean).join(" · "),
      done: s.done,
      act: { kind: "step", trackId: t.id, stepId: s.id } as CheckAct,
    }));
  });
}

/** Today's short list: what was finished today, then the next few open things. */
export function todayWorkRows(school: SchoolRow[], todos: CareerTodo[], tracks: LearningTrack[], today: string, open = 4): WorkRow[] {
  const all = [
    ...schoolRows(school.filter((i) => (i.done ? i.done_on === today : true)), today),
    // Only courses in play: the active one, or one whose next step is due within a week.
    ...stepRows(tracks.filter((t) => {
      const next = t.steps.find((x) => !x.done);
      return t.accent === "amber" || (!!next?.due && daysBetween(today, next.due) <= 7) || t.steps.some((x) => x.done && x.doneDate === today);
    }), today),
    ...careerRows(todos.filter((t) => (t.done ? t.done_on === today : true)).sort((a, b) => a.position - b.position)),
  ];
  return [...all.filter((r) => r.done), ...all.filter((r) => !r.done).slice(0, open)];
}
