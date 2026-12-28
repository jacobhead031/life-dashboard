import type { LifeGoal } from "./types";

// "This season" on the count tiles. Roll it over by editing these three values.
export const SEASON = { label: "2027 Season", start: "2026-10-01", end: "2027-12-31" };

export const LIFE_CATEGORIES = ["Adventure", "Body", "Build", "Skills", "People", "Mind"] as const;

// Counts are derived from life_counter_entry rows; only the targets live here.
export const LIFE_COUNTERS = [
  { key: "countries", label: "Countries", target: 50 },
  { key: "continents", label: "Continents", target: 6 },
  { key: "wonders", label: "Wonders", target: 7 },
  { key: "concerts", label: "Concerts", target: 20 },
] as const;

/** One item per calendar day, the same all day and on every device. */
export function pickForDay<T>(list: readonly T[], today: string): T | null {
  if (!list.length) return null;
  const day = Math.round(Date.parse(today) / 86_400_000);
  return list[((day % list.length) + list.length) % list.length];
}

/** One item per clock hour, in list order, wrapping; shifted by one each day so the same hour shows a different item tomorrow. The month photo on Today. */
export function pickForHour<T>(list: readonly T[], now: number = Date.now()): T | null {
  if (!list.length) return null;
  const hour = Math.floor(now / 3_600_000);
  return list[(Math.floor(hour / 24) + (hour % 24)) % list.length];
}

type Tracked = Pick<LifeGoal, "type" | "status" | "steps" | "unit" | "count_current" | "season_target" | "lifetime_target" | "target_date">;

/** The tracker on a year-collage tile. pct draws the bar; null = text only; no tracker = null. */
export function goalProgress(g: Tracked, today: string): { label: string; pct: number | null } | null {
  if (g.status === "done") return { label: "Done", pct: null };
  // An amount goal (unit set): one number filling toward lifetime_target. No target yet = the number alone.
  if (g.unit) {
    const amount = (n: number) => (g.unit === "$" ? `$${n.toLocaleString("en-US")}` : `${n.toLocaleString("en-US")}`);
    const suffix = g.unit === "$" ? "" : ` ${g.unit}`;
    if (!g.lifetime_target) return { label: `${amount(g.count_current)}${suffix}`, pct: null };
    return { label: `${amount(g.count_current)} of ${amount(g.lifetime_target)}${suffix}`, pct: Math.min(100, Math.round((g.count_current / g.lifetime_target) * 100)) };
  }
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
