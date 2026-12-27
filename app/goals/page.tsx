import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { todayStr } from "@/lib/utils";
import { GoalsContent } from "./GoalsContent";

export default async function GoalsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const currentMonth = todayStr().slice(0, 7);

  const [{ data: goals }, { data: photos }] = await Promise.all([
    supabase.from("monthly_goal").select("*").order("month", { ascending: false }).order("created_at", { ascending: true }),
    supabase.from("month_photo").select("*").eq("month", currentMonth).order("created_at"),
  ]);

  // Private bucket: signed per render, good for a day (tabs get left open).
  const paths = (photos ?? []).map((p) => p.path);
  const { data: signed } = paths.length
    ? await supabase.storage.from("goal-photos").createSignedUrls(paths, 86400)
    : { data: null };

  return (
    <div className="wrap">
      <div className="detail-header">
        <Link href="/" className="back-link">← home</Link>
        <h1 className="detail-title">Monthly goals</h1>
      </div>
      <GoalsContent
        goals={goals ?? []}
        currentMonth={currentMonth}
        photos={(photos ?? []).map((p) => ({ ...p, url: signed?.find((s) => s.path === p.path)?.signedUrl || undefined }))}
      />
    </div>
  );
}
