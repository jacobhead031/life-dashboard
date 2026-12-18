import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { addDays, daysBetween, getUpcomingBirthday, todayStr, weekMonday } from "@/lib/utils";
import { Greeting } from "@/components/Greeting";
import { SignOutButton } from "@/components/SignOutButton";
import { BirthdayBanner } from "@/components/BirthdayBanner";
import { TabNav } from "@/components/TabNav";
import { CheckItem } from "@/components/CheckItem";
import { MiniRings, Scene } from "@/components/Rings";
import { closedCount, ringsForDay, workDoneDates, WORK_TARGET, type RingData } from "@/lib/rings";
import { todayWorkRows, type SchoolRow } from "@/lib/work";
import { moveGoalForDay } from "@/lib/life";
import type { CareerTodo, LearningTrack, LifeGoal, TriSession } from "@/lib/types";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Today: the three rings, what is left in each, and the week so far. Everything else lives under Body, Work and Life.
export default async function HomePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const today = todayStr();
  const weekStr = weekMonday(today);
  const weekEnd = addDays(weekStr, 6);

  // RLS keeps every query to this user's rows.
  const [
    { data: sessions }, { data: schoolOpen }, { data: schoolDone }, { data: todos }, { data: tracks },
    { data: journal }, { data: moves }, { data: goals }, { data: profile }, { data: birthdays },
  ] = await Promise.all([
    supabase.from("tri_session").select("*").gte("date", weekStr).lte("date", weekEnd).order("date").order("slot"),
    supabase.from("school_item").select("*, school_class(name)").eq("done", false).lte("due_on", addDays(today, 7)).order("due_on").order("position"),
    supabase.from("school_item").select("*, school_class(name)").gte("done_on", weekStr),
    supabase.from("career_todo").select("*").gte("week", weekStr).order("position"),
    supabase.from("learning_track").select("*").order("updated_at", { ascending: false }),
    supabase.from("journal_log").select("date").gte("date", weekStr),
    supabase.from("life_move_log").select("goal_id, move, done_on").gte("done_on", weekStr),
    supabase.from("life_goal").select("*").eq("active", true).order("position"),
    supabase.from("tri_profile").select("race_date").maybeSingle(),
    supabase.from("recurring_date").select("*"),
  ]);

  const week = (sessions ?? []) as TriSession[];
  const school = [...(schoolDone ?? []), ...(schoolOpen ?? [])] as SchoolRow[];
  const career = (todos ?? []) as CareerTodo[];
  const courses = (tracks ?? []) as LearningTrack[];

  const data: RingData = {
    sessions: week,
    workDone: workDoneDates(school, career, courses),
    journal: (journal ?? []).map((j) => j.date),
    moves: (moves ?? []).map((m) => m.done_on),
  };
  const rings = ringsForDay(today, data);
  const closed = closedCount(rings);
  // The week strip: days still to come stay empty.
  const strip = DAYS.map((label, i) => {
    const d = addDays(weekStr, i);
    return { label, d, r: d <= today ? ringsForDay(d, data) : { body: 0, work: 0, life: 0 } };
  });
  const fullDays = strip.filter((s) => s.d <= today && closedCount(s.r) === 3).length;

  const bodyRows = week.filter((s) => s.date === today && s.sport !== "rest");
  const workRows = todayWorkRows(school, career, courses, today);
  const workToday = data.workDone.filter((d) => d === today).length;
  const journaled = data.journal.includes(today);
  const doneMove = (moves ?? []).find((m) => m.done_on === today);
  const moveGoal = moveGoalForDay((goals ?? []) as LifeGoal[], today);
  const lifeDone = (journaled ? 1 : 0) + (doneMove ? 1 : 0);

  const upcoming = getUpcomingBirthday(birthdays ?? [], today);
  const toRace = profile?.race_date ? daysBetween(today, profile.race_date) : null;

  return (
    <div className="wrap">
      <div className="top">
        <Greeting />
        <SignOutButton />
      </div>
      <div className="rule" />
      <TabNav active="dashboard" />

      {upcoming && <BirthdayBanner name={upcoming.birthday.name} dayName={upcoming.dayName} relLabel={upcoming.relLabel} />}

      <section className="today-hero">
        <Scene r={rings} />
        <div className="hero-text">
          <h1 className="hero-title">{closed === 3 ? "Brick laid" : `${closed} of 3 closed`}</h1>
          <p className="hero-sub">{closed === 3 ? "All three rings closed. That is the day." : "Close all three rings and the day is a brick laid."}</p>
        </div>
        {toRace != null && toRace >= 0 && <div className="hero-note">{toRace} days to Maine</div>}
      </section>

      <div className="area-grid">
        <section className="area-card area-body">
          <header className="area-head">
            <Link href="/coach" className="area-name"><span className="tab-dot" />Body</Link>
            <span className="area-count">{bodyRows.length ? `${bodyRows.filter((s) => s.status === "done" || s.status === "partial").length} of ${bodyRows.length}` : "rest day"}</span>
          </header>
          {bodyRows.length === 0 && <p className="area-empty">Nothing planned today. The ring is yours.</p>}
          {bodyRows.map((s) => (
            <CheckItem
              key={s.id}
              area="body"
              title={s.title}
              meta={[s.duration_min ? `${s.duration_min} min` : null, s.status === "skipped" ? "skipped" : s.slot].filter(Boolean).join(" · ")}
              done={s.status === "done" || s.status === "partial"}
              act={{ kind: "session", id: s.id }}
            />
          ))}
        </section>

        <section className="area-card area-work">
          <header className="area-head">
            <Link href="/area/work" className="area-name"><span className="tab-dot" />Work</Link>
            <span className="area-count">{Math.min(workToday, WORK_TARGET)} of {WORK_TARGET}</span>
          </header>
          {workRows.length === 0 && <p className="area-empty">Nothing on the list. Add an assignment or a to-do under Work.</p>}
          {workRows.map((r) => <CheckItem key={r.key} area="work" title={r.title} meta={r.meta} done={r.done} act={r.act} />)}
        </section>

        <section className="area-card area-life">
          <header className="area-head">
            <Link href="/area/life" className="area-name"><span className="tab-dot" />Life</Link>
            <span className="area-count">{lifeDone} of 2</span>
          </header>
          <CheckItem area="life" title="Journal" meta="Three lines" done={journaled} act={{ kind: "journal", date: today }} />
          {doneMove ? (
            <CheckItem area="life" title={doneMove.move} meta="Today's move" done />
          ) : moveGoal ? (
            <CheckItem area="life" title={moveGoal.next_move ?? ""} meta={`Today's move · ${moveGoal.title}`} done={false} act={{ kind: "move", goalId: moveGoal.id }} />
          ) : (
            <p className="area-empty"><Link href="/life">Give a goal a next move</Link> to have one here.</p>
          )}
        </section>
      </div>

      <section className="week-card">
        <header className="area-head">
          <span className="area-name">This week</span>
          <span className="area-count">{fullDays} {fullDays === 1 ? "brick" : "bricks"} laid</span>
        </header>
        <div className="week-strip">
          {strip.map((s) => (
            <div key={s.d} className={`week-day${s.d === today ? " now" : ""}${s.d > today ? " ahead" : ""}`}>
              <MiniRings r={s.r} />
              <span>{s.label}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
