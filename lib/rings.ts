// The three daily rings on Today. Pure: every input is dated rows, every output a 0..1 fraction.
import type { LearningTrack } from "./types";

export type Rings = { body: number; work: number; life: number };

/** An assignment, course step or career to-do. No due date = not owed on any particular day. */
export type WorkThing = { due: string | null; done: boolean; doneOn: string | null };

export type RingData = {
  sessions: { date: string; sport: string; status: string }[];
  work: WorkThing[];
  journal: string[]; // dates journaled
  moves: string[]; // dates a "today's move" was finished
};

const count = (dates: string[], d: string) => dates.filter((x) => x === d).length;

/** How the Work ring stands on day d: what was owed that day, and how much of it got finished that day. */
export function workOn(d: string, things: WorkThing[]): { done: number; total: number } {
  // Ticked before done dates existed (doneOn null): long finished, never owed again.
  const live = things.filter((t) => !t.done || t.doneOn);
  const done = live.filter((t) => t.done && t.doneOn === d).length; // includes things finished early or with no due date
  const stillOwed = live.filter((t) => t.due && t.due <= d && (!t.done || t.doneOn! > d)).length;
  return { done, total: done + stillOwed };
}

/**
 * Body: every session planned for the day is done (a day with none is a rest day and counts as closed).
 * Work: everything due by that day is finished (nothing due = closed). Life: the journal and the day's move.
 */
export function ringsForDay(d: string, x: RingData): Rings {
  const planned = x.sessions.filter((s) => s.date === d && s.sport !== "rest");
  const done = planned.filter((s) => s.status === "done" || s.status === "partial").length;
  const work = workOn(d, x.work);
  return {
    body: planned.length ? done / planned.length : 1,
    work: work.total ? work.done / work.total : 1,
    life: (Math.min(1, count(x.journal, d)) + Math.min(1, count(x.moves, d))) / 2,
  };
}

export const closedCount = (r: Rings) => [r.body, r.work, r.life].filter((v) => v >= 1).length;

/** Assignments, career to-dos (no due date) and course steps as one list. */
export function workThings(
  school: { due_on: string; done: boolean; done_on: string | null }[],
  todos: { done: boolean; done_on: string | null }[],
  tracks: Pick<LearningTrack, "steps">[],
): WorkThing[] {
  return [
    ...school.map((s) => ({ due: s.due_on, done: s.done, doneOn: s.done_on })),
    ...todos.map((t) => ({ due: null, done: t.done, doneOn: t.done_on })),
    ...tracks.flatMap((t) => t.steps.map((s) => ({ due: s.due ?? null, done: s.done, doneOn: s.done ? s.doneDate ?? null : null }))),
  ];
}
