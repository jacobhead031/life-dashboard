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
import { closedCount, ringsForDay, workOn, workThings, type RingData } from "@/lib/rings";
import { todayWorkRows, type SchoolRow } from "@/lib/work";
import { goalProgress, pickForDay, pickForHour } from "@/lib/life";
import type { CareerTodo, LearningTrack, LifeGoal, MonthlyGoal, MonthPhoto, TriSession } from "@/lib/types";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Today: the three rings, what is left in each, and the week so far. Everything else lives under Body, Work and Life.
export default async function HomePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const today = todayStr();
  const weekStr = weekMonday(today);
  const weekEnd = addDays(weekStr, 6);
  const month = today.slice(0, 7);

  // RLS keeps every query to this user's rows.
  const [
    { data: sessions }, { data: schoolOpen }, { data: schoolDone }, { data: todos }, { data: tracks },
    { data: journal }, { data: moves }, { data: goals }, { data: profile }, { data: birthdays }, { data: mgoals }, { data: mphotos },
  ] = await Promise.all([
    supabase.from("tri_session").select("*").gte("date", weekStr).lte("date", weekEnd).order("date").order("slot"),
    supabase.from("school_item").select("*, school_class(name)").eq("done", false).lte("due_on", weekEnd).order("due_on").order("position"),
    supabase.from("school_item").select("*, school_class(name)").gte("done_on", weekStr),
    supabase.from("career_todo").select("*").gte("week", weekStr).order("position"),
    supabase.from("learning_track").select("*").order("updated_at", { ascending: false }),
    supabase.from("journal_log").select("date").gte("date", weekStr),
    supabase.from("life_move_log").select("goal_id, move, done_on").gte("done_on", weekStr),
    supabase.from("life_goal").select("*").eq("active", true).order("position"),
    supabase.from("tri_profile").select("race_date").maybeSingle(),
    supabase.from("recurring_date").select("*"),
    supabase.from("monthly_goal").select("*").eq("month", month).order("created_at"),
    supabase.from("month_photo").select("*").eq("month", month).order("created_at"),
  ]);

  const week = (sessions ?? []) as TriSession[];
  const school = [...(schoolDone ?? []), ...(schoolOpen ?? [])] as SchoolRow[];
  const career = (todos ?? []) as CareerTodo[];
  const courses = (tracks ?? []) as LearningTrack[];

  const data: RingData = {
    sessions: week,
    work: workThings(school, career, courses),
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
  const work = workOn(today, data.work);
  const journaled = data.journal.includes(today);
  const doneMove = (moves ?? []).find((m) => m.done_on === today);
  const lifeDone = (journaled ? 1 : 0) + (doneMove ? 1 : 0);

  const upcoming = getUpcomingBirthday(birthdays ?? [], today);
  const toRace = profile?.race_date ? daysBetween(today, profile.race_date) : null;

  // The month card: one focus, one of its photos and one of its lines, changing on the hour.
  const monthGoals = (mgoals ?? []) as MonthlyGoal[];
  const focus = monthGoals.find((g) => g.is_focus) ?? null;
  const otherGoals = monthGoals.filter((g) => !g.is_focus);
  const monthPhoto = pickForHour((mphotos ?? []) as MonthPhoto[]);
  const monthLine = focus ? pickForHour(focus.lines) : null;
  const monthName = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });

  // The year goals' lists and vision boards: today's move is one of this month's open items,
  // and each tile shows a different board photo each day (the cover until there is a board).
  const yearGoals = (goals ?? []) as LifeGoal[];
  const goalIds = yearGoals.map((g) => g.id);
  const [{ data: monthItems }, { data: boards }] = goalIds.length
    ? await Promise.all([
        supabase.from("life_counter_entry").select("id, goal_id, name").in("goal_id", goalIds).eq("month", month).eq("done", false).order("created_at"),
        supabase.from("life_media").select("goal_id, path").in("goal_id", goalIds).eq("kind", "image").order("created_at"),
      ])
    : [{ data: null }, { data: null }];
  const openGoals = yearGoals.filter((g) => g.status !== "done").map((g) => g.id);
  const moveItem = pickForDay((monthItems ?? []).filter((e) => openGoals.includes(e.goal_id)), today);
  const tilePath = (g: LifeGoal) => pickForDay((boards ?? []).filter((b) => b.goal_id === g.id), today)?.path ?? g.photo_path;

  // Private bucket: only what this render shows is signed, good for a day (tabs get left open).
  const paths = [...(monthPhoto ? [monthPhoto.path] : []), ...yearGoals.flatMap((g) => tilePath(g) ?? [])];
  const { data: signed, error: signError } = paths.length
    ? await supabase.storage.from("goal-photos").createSignedUrls(paths, 86400)
    : { data: null, error: null };
  if (signError) console.error("goal-photos signing failed:", signError.message);
  const urlFor = (path: string) => signed?.find((s) => s.path === path)?.signedUrl || undefined;
  const monthPhotoUrl = monthPhoto ? urlFor(monthPhoto.path) : undefined;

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

      <section className="month-focus-card area-life">
        <header className="area-head">
          <span className="area-name">This month · {monthName}</span>
          <Link href="/goals" className="area-count">{monthGoals.length ? "Edit month" : "Set this month's goals"}</Link>
        </header>
        {monthGoals.length > 0 || monthPhotoUrl ? (
          <div className="month-body">
            {(focus || monthPhotoUrl) && (
              <div className={`month-photo${monthPhotoUrl ? "" : " bare"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage URL; next/image would need remotePatterns and re-optimise private files */}
                {monthPhotoUrl && <img src={monthPhotoUrl} alt="" />}
                {focus && (
                  <div className="month-cap">
                    <div className="month-kicker">Focus</div>
                    <div className="month-focus">{focus.text}</div>
                    {monthLine && <div className="month-line">{monthLine}</div>}
                  </div>
                )}
              </div>
            )}
            {(otherGoals.length > 0 || (!focus && monthGoals.length > 0)) && (
              <div className="month-list">
                {!focus && monthGoals.length > 0 && <p className="area-empty"><Link href="/goals">Pick a focus</Link> to put it over the photo.</p>}
                {otherGoals.map((g) => <CheckItem key={g.id} area="life" title={g.text} done={g.done} act={{ kind: "monthly", id: g.id }} />)}
              </div>
            )}
          </div>
        ) : null}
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
            <span className="area-count">{work.total ? `${work.done} of ${work.total}` : "nothing due"}</span>
          </header>
          {workRows.length === 0 && <p className="area-empty">Nothing due today. The ring is yours.</p>}
          {workRows.map((r) => <CheckItem key={r.key} area="work" title={r.title} meta={r.meta} done={r.done} act={r.act} url={r.url} />)}
        </section>

        <section className="area-card area-life">
          <header className="area-head">
            <Link href="/area/life" className="area-name"><span className="tab-dot" />Life</Link>
            <span className="area-count">{lifeDone} of 2</span>
          </header>
          <CheckItem area="life" title="Journal" meta="Three lines" done={journaled} act={{ kind: "journal", date: today }} />
          {doneMove ? (
            <CheckItem area="life" title={doneMove.move} meta="Today's move" done />
          ) : moveItem ? (
            <CheckItem area="life" title={`Work on ${moveItem.name}`} meta={`Today's move · ${yearGoals.find((g) => g.id === moveItem.goal_id)?.title ?? ""}`} done={false} act={{ kind: "move", goalId: moveItem.goal_id, move: moveItem.name }} />
          ) : (
            <p className="area-empty"><Link href="/life">Give a goal something for this month</Link> to have a move here.</p>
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

      {yearGoals.length > 0 && (
        <section className="year-card">
          <header className="area-head">
            <span className="area-name">This year</span>
            <Link href="/life" className="area-count">Choose goals</Link>
          </header>
          <div className="year-grid">
            {yearGoals.map((g) => {
              const tile = tilePath(g);
              const img = (tile ? urlFor(tile) : undefined) ?? g.cover_url ?? undefined;
              const p = goalProgress(g, today);
              return (
                <Link
                  key={g.id}
                  href={`/life?goal=${encodeURIComponent(g.slug)}`}
                  className="year-tile"
                  data-cat={g.category}
                  style={img ? { backgroundImage: `url(${JSON.stringify(img)})` } : undefined}
                >
                  <div className="year-cap">
                    <div className="year-title">{g.title}</div>
                    {p && <div className={`year-track${g.status === "done" ? " done" : ""}`}>{p.label}</div>}
                    {p?.pct != null && <div className="year-bar"><i style={{ width: `${p.pct}%` }} /></div>}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
