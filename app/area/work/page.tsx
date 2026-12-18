import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { addDays, todayStr, weekMonday } from "@/lib/utils";
import { Greeting } from "@/components/Greeting";
import { SignOutButton } from "@/components/SignOutButton";
import { TabNav } from "@/components/TabNav";
import { CheckItem } from "@/components/CheckItem";
import { careerRows, schoolRows, stepRows, type SchoolRow, type WorkRow } from "@/lib/work";
import { workDoneDates, WORK_TARGET } from "@/lib/rings";
import type { CareerTodo, LearningTrack } from "@/lib/types";

function Card({ title, count, href, rows, empty }: { title: string; count: string; href: string; rows: WorkRow[]; empty: string }) {
  return (
    <section className="area-card area-work">
      <header className="area-head">
        <Link href={href} className="area-name">{title}</Link>
        <span className="area-count">{count}</span>
      </header>
      {rows.length === 0 && <p className="area-empty">{empty}</p>}
      {rows.map((r) => <CheckItem key={r.key} area="work" title={r.title} meta={r.meta} done={r.done} act={r.act} />)}
    </section>
  );
}

// Work overview: everything with a tick box across school, career and courses, in one place.
export default async function WorkPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const today = todayStr();
  const weekStr = weekMonday(today);
  const [{ data: schoolOpen }, { data: schoolDone }, { data: todos }, { data: tracks }] = await Promise.all([
    supabase.from("school_item").select("*, school_class(name)").eq("done", false).lte("due_on", addDays(today, 14)).order("due_on").order("position"),
    supabase.from("school_item").select("*, school_class(name)").gte("done_on", weekStr),
    supabase.from("career_todo").select("*").gte("week", weekStr).order("position"),
    supabase.from("learning_track").select("*").order("updated_at", { ascending: false }),
  ]);
  const school = [...(schoolOpen ?? []), ...(schoolDone ?? [])] as SchoolRow[];
  const career = (todos ?? []) as CareerTodo[];
  const courses = (tracks ?? []) as LearningTrack[];
  const doneToday = workDoneDates(school, career, courses).filter((d) => d === today).length;

  return (
    <div className="wrap">
      <div className="top">
        <Greeting />
        <SignOutButton />
      </div>
      <div className="rule" />
      <TabNav active="work" />

      <section className="area-band area-work">
        <div>
          <h1 className="hero-title">Work</h1>
          <p className="hero-sub">{Math.min(doneToday, WORK_TARGET)} of {WORK_TARGET} today. Finish {WORK_TARGET} things and the ring closes.</p>
        </div>
      </section>

      <div className="area-grid">
        <Card title="School" count="next 14 days" href="/school" rows={schoolRows(school, today)} empty="Nothing due in the next two weeks." />
        <Card title="Career" count={`${career.filter((t) => t.done).length} of ${career.length} this week`} href="/career" rows={careerRows(career)} empty="No priorities set this week." />
        <Card title="Courses" count={`${courses.length} ${courses.length === 1 ? "track" : "tracks"}`} href="/learning" rows={stepRows(courses, today)} empty="No course steps left." />
      </div>

      <nav className="link-row" aria-label="More in Work">
        <Link href="/notes">Projects</Link>
        <Link href="/learning">Courses and due dates</Link>
        <Link href="/career">Outreach and applications</Link>
        <Link href="/school">Class calendar</Link>
      </nav>
    </div>
  );
}
