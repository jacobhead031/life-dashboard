// The three daily rings on Today. Pure: every input is dated rows, every output a 0..1 fraction.
import type { LearningTrack } from "./types";

/** Finish this many work things in a day and the Work ring closes. */
export const WORK_TARGET = 2;

export type Rings = { body: number; work: number; life: number };

export type RingData = {
  sessions: { date: string; sport: string; status: string }[];
  workDone: string[]; // one date per assignment, career to-do or course step finished
  journal: string[]; // dates journaled
  moves: string[]; // dates a "today's move" was finished
};

const count = (dates: string[], d: string) => dates.filter((x) => x === d).length;

/**
 * Body: every session planned for the day is done (a day with none is a rest day and counts as closed).
 * Work: WORK_TARGET things finished that day. Life: the journal and the day's move.
 */
export function ringsForDay(d: string, x: RingData): Rings {
  const planned = x.sessions.filter((s) => s.date === d && s.sport !== "rest");
  const done = planned.filter((s) => s.status === "done" || s.status === "partial").length;
  return {
    body: planned.length ? done / planned.length : 1,
    work: Math.min(1, count(x.workDone, d) / WORK_TARGET),
    life: (Math.min(1, count(x.journal, d)) + Math.min(1, count(x.moves, d))) / 2,
  };
}

export const closedCount = (r: Rings) => [r.body, r.work, r.life].filter((v) => v >= 1).length;

/** Every date on which a work thing was finished, repeated once per thing. */
export function workDoneDates(
  school: { done_on: string | null }[],
  todos: { done_on: string | null }[],
  tracks: Pick<LearningTrack, "steps">[],
): string[] {
  return [
    ...school.map((s) => s.done_on),
    ...todos.map((t) => t.done_on),
    ...tracks.flatMap((t) => t.steps.filter((s) => s.done).map((s) => s.doneDate)),
  ].filter((d): d is string => !!d);
}
