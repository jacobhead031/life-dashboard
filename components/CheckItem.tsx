"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { completeMove, logJournal, setTriSessionStatus, tickTrackStep, toggleCareerTodo, toggleGoal, toggleGoalEntry, toggleSchoolItem } from "@/app/actions";

// What ticking the row does. Each one is an existing server action, so the Today and
// Work lists write exactly what the full pages write.
export type CheckAct =
  | { kind: "school"; id: string }
  | { kind: "career"; id: string }
  | { kind: "session"; id: string }
  | { kind: "step"; trackId: string; stepId: string }
  | { kind: "journal"; date: string }
  | { kind: "move"; goalId: string; move: string }
  | { kind: "entry"; id: string } // an item on a goal's list
  | { kind: "monthly"; id: string };

function run(act: CheckAct, done: boolean) {
  switch (act.kind) {
    case "school": return toggleSchoolItem(act.id, done);
    case "career": return toggleCareerTodo(act.id, done);
    case "session": return setTriSessionStatus(act.id, "done");
    case "step": return tickTrackStep(act.trackId, act.stepId, done);
    case "journal": return logJournal(act.date, done);
    case "move": return completeMove(act.goalId, act.move);
    case "entry": return toggleGoalEntry(act.id, done);
    case "monthly": return toggleGoal(act.id, done);
  }
}

export function CheckItem({ title, meta, done, area, act, url }: {
  title: string;
  meta?: string;
  url?: string; // the title opens it in a new tab (a course step's video)
  done: boolean;
  area: "body" | "work" | "life";
  act?: CheckAct; // none = a finished thing shown for the record
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [on, setOn] = useOptimistic(done);
  // A finished move or session is not undone from here: the move is logged, and /coach knows the
  // session's real status (partial, adjusted) that a blind "planned" would wipe.
  const locked = !act || ((act.kind === "move" || act.kind === "session") && on);

  function toggle() {
    if (!act || locked) return;
    startTransition(async () => {
      setOn(!on);
      await run(act, !on);
      router.refresh(); // the rings are drawn on the server
    });
  }

  return (
    <div className={`check-row area-${area}${on ? " done" : ""}`}>
      <button type="button" className="check-box" role="checkbox" aria-checked={on} aria-label={title} disabled={locked || pending} onClick={toggle}>
        {on && (
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
      <div className="check-text">
        <div className="check-title">{url ? <a href={url} target="_blank" rel="noreferrer">{title}</a> : title}</div>
        {meta && <div className="check-meta">{meta}</div>}
      </div>
    </div>
  );
}
