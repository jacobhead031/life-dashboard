// Run: node lib/rings.check.mjs
import assert from "node:assert/strict";
import { closedCount, ringsForDay, workDoneDates, WORK_TARGET } from "./rings.ts";

const D = "2026-12-18";
const empty = { sessions: [], workDone: [], journal: [], moves: [] };

// Nothing planned is a rest day: Body is closed, the others are empty.
assert.deepEqual(ringsForDay(D, empty), { body: 1, work: 0, life: 0 });

// Body: only that day's sessions count, rest rows don't, partial counts as done, skipped keeps it open.
const sessions = [
  { date: D, sport: "bike", status: "done" },
  { date: D, sport: "swim", status: "planned" },
  { date: D, sport: "rest", status: "planned" },
  { date: "2026-12-19", sport: "run", status: "done" },
];
assert.equal(ringsForDay(D, { ...empty, sessions }).body, 0.5);
assert.equal(ringsForDay(D, { ...empty, sessions: [{ date: D, sport: "run", status: "partial" }] }).body, 1);
assert.equal(ringsForDay(D, { ...empty, sessions: [{ date: D, sport: "run", status: "skipped" }] }).body, 0);

// Work: fills toward the target and never passes 1.
assert.equal(WORK_TARGET, 2);
assert.equal(ringsForDay(D, { ...empty, workDone: [D] }).work, 0.5);
assert.equal(ringsForDay(D, { ...empty, workDone: [D, D, D, "2026-12-17"] }).work, 1);

// Life: journal and move are half each; a doubled row can't count twice.
assert.equal(ringsForDay(D, { ...empty, journal: [D, D] }).life, 0.5);
assert.equal(ringsForDay(D, { ...empty, journal: [D], moves: [D] }).life, 1);

assert.equal(closedCount({ body: 1, work: 0.5, life: 1 }), 2);

// Old ticks with no date, and unticked steps that still carry one, are ignored.
assert.deepEqual(
  workDoneDates(
    [{ done_on: D }, { done_on: null }],
    [{ done_on: "2026-12-17" }],
    [{ steps: [{ id: "a", title: "", done: true, doneDate: D }, { id: "b", title: "", done: true }, { id: "c", title: "", done: false, doneDate: D }] }],
  ),
  [D, "2026-12-17", D],
);
console.log("rings ok");
