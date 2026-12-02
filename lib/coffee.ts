// Coffee tab helpers: opening hours and map links. Pure, checked by lib/coffee.check.mjs.

// ISO weekday "1" (Mon) .. "7" (Sun) -> ["07:00", "18:00"]; a missing day is closed.
// ponytail: one open/close pair per day, no past-midnight or split hours. Add a second pair if a shop needs it.
export type Hours = Record<string, [string, string]>;

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const TZ = "America/Toronto";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "18:00" -> "6 pm", "07:30" -> "7:30 am" */
export function clock(t: string): string {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/** Keeps the days that have a valid open < close pair; throws on anything malformed. */
export function cleanHours(v: unknown): Hours {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Hours are not valid");
  const out: Hours = {};
  for (const [day, slot] of Object.entries(v)) {
    if (!/^[1-7]$/.test(day) || !Array.isArray(slot) || slot.length !== 2 || !TIME.test(slot[0]) || !TIME.test(slot[1]) || slot[0] >= slot[1]) {
      throw new Error("Hours are not valid");
    }
    out[day] = [slot[0], slot[1]];
  }
  return out;
}

/** Open or closed right now in Toronto, with a short label. null = no hours on file. */
export function openState(hours: Hours | null | undefined, now: Date = new Date()): { open: boolean; label: string } | null {
  if (!hours || !Object.keys(hours).length) return null;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  const day = DAYS.indexOf(part("weekday")) + 1;
  const time = `${part("hour")}:${part("minute")}`;
  const today = hours[day];
  if (today && time >= today[0] && time < today[1]) return { open: true, label: `open until ${clock(today[1])}` };
  if (today && time < today[0]) return { open: false, label: `opens ${clock(today[0])}` };
  for (let i = 1; i <= 7; i++) {
    const d = ((day - 1 + i) % 7) + 1;
    if (hours[d]) return { open: false, label: `closed · opens ${DAYS[d - 1]} ${clock(hours[d][0])}` };
  }
  return { open: false, label: "closed" };
}

/** The saved map link, or a Google Maps search for the name and address. */
export function mapsUrl(shop: { name: string; address: string | null; maps_url: string | null }): string {
  return shop.maps_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name} ${shop.address ?? "Toronto"}`)}`;
}
