// Run: node lib/coffee.check.mjs
import assert from "node:assert/strict";
import { cleanHours, clock, mapsUrl, openState } from "./coffee.ts";

assert.equal(clock("18:00"), "6 pm");
assert.equal(clock("07:30"), "7:30 am");
assert.equal(clock("12:00"), "12 pm");
assert.equal(clock("00:15"), "12:15 am");

// Dec 2, 2026 is a Wednesday (ISO 3); Toronto is UTC-5 in December.
const at = (hhmm, day = "02") => new Date(`2026-12-${day}T${hhmm}:00-05:00`);
const hours = { 1: ["07:00", "18:00"], 3: ["08:00", "17:30"], 6: ["09:00", "15:00"] };

assert.equal(openState({}, at("10:00")), null);
assert.equal(openState(null, at("10:00")), null);
assert.deepEqual(openState(hours, at("10:00")), { open: true, label: "open until 5:30 pm" });
assert.deepEqual(openState(hours, at("08:00")), { open: true, label: "open until 5:30 pm" }); // opening minute counts
assert.deepEqual(openState(hours, at("17:30")), { open: false, label: "closed · opens Sat 9 am" }); // closing minute does not
assert.deepEqual(openState(hours, at("07:59")), { open: false, label: "opens 8 am" });
assert.deepEqual(openState(hours, at("10:00", "03")), { open: false, label: "closed · opens Sat 9 am" }); // Thursday: no hours
assert.deepEqual(openState(hours, at("16:00", "06")), { open: false, label: "closed · opens Mon 7 am" }); // Sunday wraps the week
assert.deepEqual(openState({ 3: ["08:00", "17:00"] }, at("18:00")), { open: false, label: "closed · opens Wed 8 am" }); // only day, next week
// 23:30 Toronto on Wednesday is already Thursday in UTC; the day must still be Wednesday.
assert.deepEqual(openState({ 3: ["08:00", "23:45"] }, at("23:30")), { open: true, label: "open until 11:45 pm" });

assert.deepEqual(cleanHours({ 1: ["07:00", "18:00"] }), { 1: ["07:00", "18:00"] });
assert.deepEqual(cleanHours({}), {});
for (const bad of [null, [], { 8: ["07:00", "18:00"] }, { 1: ["18:00", "07:00"] }, { 1: ["7am", "6pm"] }, { 1: ["07:00"] }, { 1: "07:00" }]) {
  assert.throws(() => cleanHours(bad), /Hours/);
}

assert.equal(mapsUrl({ name: "X", address: null, maps_url: "https://maps.app.goo.gl/abc" }), "https://maps.app.goo.gl/abc");
assert.equal(mapsUrl({ name: "Rooster Coffee", address: "479 Broadview Ave", maps_url: null }), "https://www.google.com/maps/search/?api=1&query=Rooster%20Coffee%20479%20Broadview%20Ave");

console.log("coffee check ok");
