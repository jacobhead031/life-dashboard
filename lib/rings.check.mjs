// Run: node lib/rings.check.mjs
import assert from "node:assert/strict";
import { closedCount, ringsForDay, workOn, workThings } from "./rings.ts";

const D = "2026-12-18";
const empty = { sessions: [], work: [], journal: [], moves: [] };

// Nothing planned and nothing due: Body and Work are closed, Life is empty.
assert.deepEqual(ringsForDay(D, empty), { body: 1, work: 1, life: 0 });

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

// Work: what is due by the day has to be finished that day.
const open = { due: D, done: false, doneOn: null };
const doneToday = { due: D, done: true, doneOn: D };
assert.deepEqual(workOn(D, [open, doneToday]), { done: 1, total: 2 });
assert.equal(ringsForDay(D, { ...empty, work: [doneToday] }).work, 1);
// Tomorrow's work is not owed today, and finishing today's does not pull it in.
assert.deepEqual(workOn(D, [doneToday, { due: "2026-12-19", done: false, doneOn: null }]), { done: 1, total: 1 });
// Overdue and still open counts against every day until it is done.
assert.deepEqual(workOn(D, [{ due: "2026-12-10", done: false, doneOn: null }]), { done: 0, total: 1 });
// Finished late: it was owed on the due day, and is done on the day it was ticked.
const late = { due: "2026-12-17", done: true, doneOn: D };
assert.deepEqual(workOn("2026-12-17", [late]), { done: 0, total: 1 });
assert.deepEqual(workOn(D, [late]), { done: 1, total: 1 });
assert.deepEqual(workOn("2026-12-19", [late]), { done: 0, total: 0 });
// A thing with no due date (a career to-do) is never owed, but counts the day it is done.
assert.deepEqual(workOn(D, [{ due: null, done: false, doneOn: null }, open]), { done: 0, total: 1 });
assert.deepEqual(workOn(D, [{ due: null, done: true, doneOn: D }, open]), { done: 1, total: 2 });
// Ticked before done dates existed: ignored.
assert.deepEqual(workOn(D, [{ due: "2026-12-01", done: true, doneOn: null }]), { done: 0, total: 0 });

// Life: journal and move are half each; a doubled row can't count twice.
assert.equal(ringsForDay(D, { ...empty, journal: [D, D] }).life, 0.5);
assert.equal(ringsForDay(D, { ...empty, journal: [D], moves: [D] }).life, 1);

assert.equal(closedCount({ body: 1, work: 0.5, life: 1 }), 2);

// An unticked step that still carries a date has no done date.
assert.deepEqual(
  workThings(
    [{ due_on: D, done: true, done_on: D }],
    [{ done: false, done_on: null }],
    [{ steps: [{ id: "a", title: "", done: true, doneDate: D, due: D }, { id: "b", title: "", done: false, doneDate: D }] }],
  ),
  [{ due: D, done: true, doneOn: D }, { due: null, done: false, doneOn: null }, { due: D, done: true, doneOn: D }, { due: null, done: false, doneOn: null }],
);
console.log("rings ok");
