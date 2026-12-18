import { todayStr } from "@/lib/utils";

// The header on every page: the app's name and today's date (Toronto, like every other "today").
export function Greeting() {
  const date = new Date(`${todayStr()}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: "16px", flex: 1 }}>
      <div className="greeting">Brick</div>
      <div className="date-str">{date}</div>
    </div>
  );
}
