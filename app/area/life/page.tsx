import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { addDays, todayStr } from "@/lib/utils";
import { Greeting } from "@/components/Greeting";
import { SignOutButton } from "@/components/SignOutButton";
import { TabNav } from "@/components/TabNav";
import type { LearningTrack } from "@/lib/types";

type Area = "body" | "work" | "life";
type Event = { date: string; area: Area; title: string; meta: string; href: string };

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const shift = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const fmt = (date: string, opts: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });

// Life overview: one calendar with everything that has a date on it, from all three areas.
export default async function LifePage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const today = todayStr();
  const { m } = await searchParams;
  const month = m && MONTH.test(m) ? m : today.slice(0, 7);
  const first = `${month}-01`;
  const last = addDays(`${shift(month, 1)}-01`, -1);
  // One window covers the month on screen and the "coming up" week.
  const from = first < today ? first : today;
  const soon = addDays(today, 7);
  const to = last > soon ? last : soon;

  const [{ data: school }, { data: sessions }, { data: dates }, { data: followups }, { data: tracks }, { data: birthdays }] = await Promise.all([
    supabase.from("school_item").select("title, kind, due_on, done, school_class(name)").gte("due_on", from).lte("due_on", to),
    supabase.from("tri_session").select("title, sport, date, is_key").gte("date", from).lte("date", to).or("is_key.eq.true,sport.in.(race,test)"),
    supabase.from("date_idea").select("title, event_on, done_on").gte("event_on", from).lte("event_on", to).is("done_on", null),
    supabase.from("career_contact").select("name, next_followup").gte("next_followup", from).lte("next_followup", to).eq("do_not_contact", false).eq("followup_sent", false),
    supabase.from("learning_track").select("name, steps"),
    supabase.from("recurring_date").select("name, month, day"),
  ]);

  const events: Event[] = [
    ...(school ?? []).filter((s) => !s.done).map((s) => {
      const cls = s.school_class as unknown as { name: string } | null; // one class per item
      return { date: s.due_on, area: "work" as const, title: s.title, meta: [cls?.name, s.kind].filter(Boolean).join(" · "), href: "/school" };
    }),
    ...((tracks ?? []) as Pick<LearningTrack, "name" | "steps">[]).flatMap((t) =>
      t.steps.filter((s) => !s.done && s.due && s.due >= from && s.due <= to).map((s) => ({ date: s.due!, area: "work" as const, title: s.title || t.name, meta: t.name, href: "/learning" })),
    ),
    ...(followups ?? []).map((c) => ({ date: c.next_followup as string, area: "work" as const, title: `Follow up with ${c.name}`, meta: "Career", href: "/career" })),
    ...(sessions ?? []).map((s) => ({ date: s.date, area: "body" as const, title: s.title, meta: s.sport === "race" ? "Race" : s.sport === "test" ? "Test" : "Key session", href: "/coach" })),
    ...(dates ?? []).map((d) => ({ date: d.event_on as string, area: "life" as const, title: d.title, meta: "Dates", href: "/dates" })),
    // A birthday lands once in each year the window touches.
    ...[...new Set([from.slice(0, 4), to.slice(0, 4)])].flatMap((y) =>
      (birthdays ?? []).map((b) => ({
        date: `${y}-${String(b.month).padStart(2, "0")}-${String(b.day).padStart(2, "0")}`,
        area: "life" as const, title: `${b.name}'s birthday`, meta: "Birthday", href: "/birthdays",
      })),
    ).filter((e) => e.date >= from && e.date <= to && addDays(e.date, 0) === e.date), // drops Feb 29 in a non-leap year
  ].sort((a, b) => a.date.localeCompare(b.date));

  const byDay = new Map<string, Event[]>();
  for (const e of events) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);

  // Monday-first grid: blanks before the 1st, then every day of the month.
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const days = Array.from({ length: Number(last.slice(8)) }, (_, i) => addDays(first, i));
  const coming = events.filter((e) => e.date >= today && e.date <= soon);

  return (
    <div className="wrap">
      <div className="top">
        <Greeting />
        <SignOutButton />
      </div>
      <div className="rule" />
      <TabNav active="life" />

      <section className="area-band area-life">
        <div>
          <h1 className="hero-title">Life</h1>
          <p className="hero-sub">Everything with a date on it, in one place.</p>
        </div>
      </section>

      <div className="cal-layout">
        <section className="area-card month-card">
          <header className="area-head">
            <h2 className="month-title">{fmt(first, { month: "long", year: "numeric" })}</h2>
            <span className="month-nav">
              <Link href={`/area/life?m=${shift(month, -1)}`} aria-label="Previous month">←</Link>
              <Link href="/area/life">Today</Link>
              <Link href={`/area/life?m=${shift(month, 1)}`} aria-label="Next month">→</Link>
            </span>
          </header>
          <div className="month-legend">
            <span className="area-body"><i className="tab-dot" />Body</span>
            <span className="area-work"><i className="tab-dot" />Work</span>
            <span className="area-life"><i className="tab-dot" />Life</span>
          </div>
          <div className="month-grid">
            {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} className="month-dow">{d}</span>)}
            {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
            {days.map((d) => {
              const list = byDay.get(d) ?? [];
              return (
                <div key={d} className={`month-cell${d === today ? " now" : ""}${d < today ? " past" : ""}`} title={list.map((e) => e.title).join("\n") || undefined}>
                  <span className="month-num">{Number(d.slice(8))}</span>
                  <span className="month-dots">
                    {list.slice(0, 5).map((e, i) => <i key={i} className={`tab-dot area-${e.area}`} />)}
                  </span>
                  {list.length > 0 && <span className="sr-only">{list.map((e) => e.title).join(", ")}</span>}
                </div>
              );
            })}
          </div>
        </section>

        <section className="area-card">
          <header className="area-head">
            <span className="area-name">Coming up</span>
            <span className="area-count">next 7 days</span>
          </header>
          {coming.length === 0 && <p className="area-empty">Nothing with a date in the next week.</p>}
          {coming.map((e, i) => (
            <Link key={i} href={e.href} className={`due-row area-${e.area}`}>
              <span className="due-day">{e.date === today ? "Today" : fmt(e.date, { weekday: "short", day: "numeric" })}</span>
              <i className="tab-dot" />
              <span className="check-text">
                <span className="check-title">{e.title}</span>
                <span className="check-meta">{e.meta}</span>
              </span>
            </Link>
          ))}
        </section>
      </div>

      <nav className="link-row" aria-label="More in Life">
        <Link href="/life">Goals</Link>
        <Link href="/dates">Dates</Link>
        <Link href="/coffee">Coffee</Link>
        <Link href="/budget">Budget</Link>
        <Link href="/books">Books</Link>
        <Link href="/birthdays">Birthdays</Link>
        <Link href="/reflection">Reflection</Link>
      </nav>
    </div>
  );
}
