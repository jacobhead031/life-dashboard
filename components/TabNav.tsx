import Link from "next/link";
import { ThemeToggle } from "./ThemeToggle";

// Four areas (plus Career, on trial) on the top row; the pages inside the open one on a second row.
// Move a line to move a tab; add a line to add one. An area's first tab is where its name links to.
const GROUPS = [
  { key: "today", label: "Today", tabs: [{ key: "dashboard", href: "/", label: "Today" }] },
  { key: "body", label: "Body", tabs: [{ key: "coach", href: "/coach", label: "Coach" }] }, // /stats lives inside Coach
  {
    key: "work",
    label: "Work",
    tabs: [
      { key: "work", href: "/area/work", label: "Overview" },
      { key: "school", href: "/school", label: "School" },
      { key: "projects", href: "/notes", label: "Projects" },
    ],
  },
  { key: "career", label: "Career", tabs: [{ key: "career", href: "/career", label: "Career" }] }, // trial, Dec 20: one click away; shares Work's colour
  {
    key: "life",
    label: "Life",
    tabs: [
      { key: "life", href: "/area/life", label: "Calendar" },
      { key: "goals", href: "/life", label: "Goals" },
      { key: "dates", href: "/dates", label: "Dates" },
      { key: "coffee", href: "/coffee", label: "Coffee" },
      { key: "budget", href: "/budget", label: "Budget" },
    ],
  },
] as const;

export type TabKey = (typeof GROUPS)[number]["tabs"][number]["key"];

export function TabNav({ active, guest = false }: { active: TabKey; guest?: boolean }) {
  if (guest) return null; // the partner only has /dates, so there is nothing to switch between
  const open = GROUPS.find((g) => g.tabs.some((t) => t.key === active)) ?? GROUPS[0];
  return (
    <nav className="tab-nav">
      <div className="tab-row">
        {GROUPS.map((g) => (
          <Link key={g.key} href={g.tabs[0].href} className={`tab-link area-${g.key}${g === open ? " active" : ""}`}>
            <span className="tab-dot" />
            {g.label}
          </Link>
        ))}
        <ThemeToggle />
      </div>
      {open.tabs.length > 1 && (
        <div className={`tab-row sub area-${open.key}`}>
          {open.tabs.map((t) => (
            <Link key={t.key} href={t.href} className={`tab-link${t.key === active ? " active" : ""}`}>
              {t.label}
            </Link>
          ))}
        </div>
      )}
    </nav>
  );
}
