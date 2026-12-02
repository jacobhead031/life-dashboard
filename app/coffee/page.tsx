import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { TabNav } from "@/components/TabNav";
import { Greeting } from "@/components/Greeting";
import { SignOutButton } from "@/components/SignOutButton";
import { todayStr } from "@/lib/utils";
import type { CoffeeMedia, CoffeeShop } from "@/lib/types";
import { CoffeeContent } from "./CoffeeContent";

export default async function CoffeePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: shops }, { data: media }] = await Promise.all([
    supabase.from("coffee_shop").select("*").order("position").order("created_at", { ascending: false }),
    supabase.from("coffee_media").select("*").order("created_at"),
  ]);

  // Private bucket: signed per render, good for a day (tabs get left open).
  const paths = ((media ?? []) as CoffeeMedia[]).map((m) => m.path);
  const { data: signed } = paths.length ? await supabase.storage.from("goal-photos").createSignedUrls(paths, 86400) : { data: null };
  const urlFor = (path: string) => signed?.find((s) => s.path === path)?.signedUrl || undefined;

  return (
    <div className="wrap">
      <div className="top">
        <Greeting name="Jacob" />
        <SignOutButton />
      </div>
      <div className="rule" />
      <TabNav active="coffee" />
      <CoffeeContent
        shops={(shops ?? []) as CoffeeShop[]}
        media={((media ?? []) as CoffeeMedia[]).map((m) => ({ ...m, url: urlFor(m.path) }))}
        userId={user.id}
        todayStr={todayStr()}
        nowIso={new Date().toISOString()}
      />
    </div>
  );
}
