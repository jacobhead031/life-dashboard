// Run: node lib/life.check.mjs
import assert from "node:assert/strict";
import { countryKey, distinctCountries, niceCountry } from "./countries.ts";
import { goalProgress, moveGoalForDay, nextStep, pickForDay, pickForHour, tickNextStep } from "./life.ts";

const list = ["a", "b", "c"];
assert.equal(pickForDay([], "2026-10-05"), null);
assert.equal(pickForDay(list, "2026-10-05"), pickForDay(list, "2026-10-05"));
assert.notEqual(pickForDay(list, "2026-10-05"), pickForDay(list, "2026-10-06"));
assert.equal(pickForDay(list, "2026-10-05"), pickForDay(list, "2026-10-08"));
assert.ok(list.includes(pickForDay(list, "1960-01-01"))); // negative day numbers still land in range

const goal = (over) => ({ active: true, status: "active", next_move: "go", ...over });
const only = goal({ next_move: "the one" });
const goals = [goal({ status: "done" }), goal({ active: false }), goal({ next_move: " " }), goal({ next_move: null }), only];
for (const day of ["2026-10-05", "2026-10-06", "2026-10-07"]) assert.equal(moveGoalForDay(goals, day), only);
assert.equal(moveGoalForDay([], "2026-10-05"), null);

const steps = [{ label: "one", done: true }, { label: "two", done: false }, { label: "three", done: false }];
assert.equal(nextStep(steps).label, "two");
const ticked = tickNextStep(steps, "2026-10-05");
assert.deepEqual(ticked[1], { label: "two", done: true, doneDate: "2026-10-05" });
assert.equal(ticked[2].done, false);
assert.equal(steps[1].done, false); // input untouched
assert.equal(nextStep(tickNextStep(ticked, "2026-10-06")), null);

// Countries: repeat trips and different spellings are one country.
assert.equal(distinctCountries(["France", "france ", "FRANCE"]), 1);
assert.equal(distinctCountries(["France", "Italy", "France"]), 2);
assert.equal(countryKey("USA"), countryKey(niceCountry("United States of America")));
assert.equal(countryKey("England"), countryKey("United Kingdom"));
assert.equal(countryKey("Curaçao"), countryKey("curacao"));
assert.equal(countryKey("Côte d'Ivoire"), countryKey("Ivory Coast"));
assert.equal(countryKey(niceCountry("Dominican Rep.")), countryKey("Dominican Republic"));
assert.equal(distinctCountries(["", "  "]), 0);

// The month photo: one per clock hour, in order, wrapping.
const HOUR = 3_600_000;
assert.equal(pickForHour([], 5 * HOUR), null);
assert.equal(pickForHour(list, 0), "a");
assert.equal(pickForHour(list, HOUR - 1), "a");
assert.equal(pickForHour(list, HOUR), "b");
assert.equal(pickForHour(list, 3 * HOUR), "a");
assert.notEqual(pickForHour(list, 8 * HOUR), pickForHour(list, 32 * HOUR)); // same clock hour, next day: a different one
assert.ok(list.includes(pickForHour(list))); // defaults to now

// Trackers on the year collage.
const g = (over) => ({ type: "experience", status: "active", steps: [], count_current: 0, season_target: null, lifetime_target: null, target_date: null, ...over });
assert.deepEqual(goalProgress(g({ type: "count", count_current: 4, season_target: 12 }), "2027-01-10"), { label: "4 of 12", pct: 33 });
assert.deepEqual(goalProgress(g({ type: "count", count_current: 4, lifetime_target: 8 }), "2027-01-10"), { label: "4 of 8", pct: 50 });
assert.deepEqual(goalProgress(g({ type: "count", count_current: 20, season_target: 12 }), "2027-01-10"), { label: "20 of 12", pct: 100 });
assert.deepEqual(goalProgress(g({ type: "count", count_current: 3, season_target: 6, lifetime_target: 30 }), "2027-01-10"), { label: "3 of 6", pct: 50 });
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

console.log("life.ts ok");
