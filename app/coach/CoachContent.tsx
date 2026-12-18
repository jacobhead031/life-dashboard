"use client";

import Link from "next/link";
import { useOptimistic, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { addTriCheckin, saveKcalTarget, saveTriCalories, setTriGearStatus, setTriSessionStatus } from "@/app/actions";
import type { HealthDay, TriCheckin, TriGear, TriLiftSet, TriPhase, TriProfile, TriSession, TriSessionStatus } from "@/lib/types";
import { parseExercises, sessionName, suggest } from "@/lib/lifts";
import { addDays, daysBetween, weekMonday } from "@/lib/utils";
import { recoveryColor, Sparkline } from "@/components/Charts";

const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const STATUS_COLOR: Record<TriSessionStatus, string> = {
  planned: "var(--muted-2)", adjusted: "var(--amber)", done: "var(--green)",
  partial: "var(--amber)", skipped: "var(--coral)", moved: "var(--muted-2)",
};
const SPORT_LABEL: Record<string, string> = {
  swim: "Swim", bike: "Bike", run: "Run", brick: "Brick", strength: "Lift", hockey: "Hockey", mobility: "Mobility", test: "Test", race: "Race", rest: "Rest",
};
const GEAR_STATUSES = ["need", "shopping", "ordered", "have"] as const;
// Goal splits from the build spec (sub-5:45); re-evaluated at each test checkpoint.
const GOAL_SPLITS = [
  { leg: "swim 1.9 km", time: "0:35", needs: "~2:15 /100 m + current" },
  { leg: "T1 + T2", time: "0:10", needs: "practised, spread-out venue" },
  { leg: "bike 90 km", time: "2:58", needs: "~30 km/h at 70-78% FTP" },
  { leg: "run 21.1 km", time: "2:02", needs: "~5:47 /km off the bike" },
];

function hms(s: number) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}`;
}

function fmtDay(d: string) {
  return new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

// Push-to-talk into a textarea. Web Speech API only (Chrome, iOS Safari); no key, no server.
function useDictation(onText: (t: string) => void) {
  const [listening, setListening] = useState(false);
  const rec = useRef<{ stop: () => void } | null>(null);
  // Server says no, the browser answers after hydration (a plain typeof window check mismatches).
  const supported = useSyncExternalStore(() => () => {}, () => "webkitSpeechRecognition" in window || "SpeechRecognition" in window, () => false);
  function toggle() {
    if (listening) { rec.current?.stop(); return; }
    const w = window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike; SpeechRecognition?: new () => SpeechRecognitionLike };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "en-CA"; r.interimResults = false; r.continuous = true;
    r.onresult = (e) => {
      let t = "";
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) t += e.results[i][0].transcript + " ";
      if (t) onText(t.trim());
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r; r.start(); setListening(true);
  }
  return { supported, listening, toggle };
}
type SpeechRecognitionLike = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: (() => void) | null; start: () => void; stop: () => void;
};

// A progress ring with whatever sits in the middle. No max (or no value) draws the empty track.
function Dial({ value, max, size, stroke, color = "var(--accent)", label, children }: {
  value: number | null | undefined; max: number | null | undefined; size: number; stroke: number; color?: string; label: string; children: React.ReactNode;
}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, mid = size / 2;
  const frac = value != null && max ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className="dial" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
        <g fill="none" strokeWidth={stroke} strokeLinecap="round" transform={`rotate(-90 ${mid} ${mid})`}>
          <circle className="ring-track" cx={mid} cy={mid} r={r} />
          {frac > 0 && <circle cx={mid} cy={mid} r={r} stroke={color} strokeDasharray={`${frac * c} ${c}`} />}
        </g>
      </svg>
      <div className="dial-mid">{children}</div>
    </div>
  );
}

// The workout shows as a name; the sets open on click (native <details>).
function SessionCard({ s, today, lifts, onStatus, busy }: {
  s: TriSession; today: string; lifts: TriLiftSet[]; onStatus: (id: string, st: TriSessionStatus, date?: string) => void; busy: boolean;
}) {
  const [moving, setMoving] = useState(false);
  const [to, setTo] = useState(addDays(s.date, 1));
  const terminal = s.status === "done" || s.status === "skipped";
  const { name, sub } = sessionName(s.title);
  const exercises = s.sport === "strength" ? parseExercises(s.structure) : [];
  // With a set table, only the lines it leaves out (warm-up, core) are shown as text.
  const text = exercises.length ? (s.structure ?? "").split("\n").filter((l) => /^- (warm-up|core) /i.test(l)).join("\n") : s.structure;
  const facts = [sub, exercises.length ? `${exercises.length} exercises` : "", s.duration_min ? `${s.duration_min} min` : "", s.location ?? ""].filter(Boolean).join(" · ");
  const hasBody = Boolean(s.purpose || s.structure);
  return (
    <div className="sess" style={{ "--chip": STATUS_COLOR[s.status] } as React.CSSProperties}>
      <details>
        <summary>
          <span className="sess-text">
            <span className="sess-kicker">
              {SPORT_LABEL[s.sport] ?? s.sport} · {s.date === today ? "today" : fmtDay(s.date)}
              {s.status !== "planned" && <em> · {s.status}</em>}
            </span>
            <span className="sess-name">{name}</span>
            {facts && <span className="sess-sub">{facts}</span>}
          </span>
          {hasBody && <span className="sess-hint" aria-hidden="true" />}
        </summary>
        {hasBody && (
          <div className="sess-body">
            {s.purpose && <p className="coach-why">{s.purpose}</p>}
            {exercises.length > 0 && (
              <div className="sess-table">
                <div className="sess-row sess-th"><span>Exercise</span><span>Sets</span><span>Last</span><span>Today</span></div>
                {exercises.map((ex) => {
                  const mine = lifts.filter((h) => h.exercise === ex.name);
                  const lastDate = mine.find((h) => h.date !== s.date)?.date;
                  const last = lastDate ? mine.filter((h) => h.date === lastDate) : [];
                  const lastW = last.length ? Math.max(...last.map((h) => h.weight_lb ?? 0)) : null;
                  const next = ex.bodyweight ? null : suggest(last, ex).weight;
                  return (
                    <div className="sess-row" key={ex.name}>
                      <span>{ex.name}</span>
                      <span>{ex.sets} x {ex.reps}</span>
                      <span>{ex.bodyweight ? "body" : lastW ? `${lastW} lb` : "—"}</span>
                      <span>{next ? `${next} lb` : "—"}</span>
                    </div>
                  );
                })}
              </div>
            )}
            {text && <pre className="coach-steps">{text}</pre>}
          </div>
        )}
      </details>
      {s.adjusted_reason && <p className="coach-adjust">Adjusted: {s.adjusted_reason}</p>}
      {s.sport !== "hockey" && s.sport !== "rest" && (
        <div className="coach-actions">
          {!terminal && <button className="btn primary" disabled={busy} onClick={() => onStatus(s.id, "done")}>Done</button>}
          {!terminal && <button className="btn" disabled={busy} onClick={() => onStatus(s.id, "skipped")}>Skipped</button>}
          {terminal && <button className="btn" disabled={busy} onClick={() => onStatus(s.id, "planned")}>Undo</button>}
          {!terminal && !moving && <button className="btn" disabled={busy} onClick={() => setMoving(true)}>Move</button>}
          {s.sport === "strength" && <Link className="btn" href={`/coach/lift?date=${s.date}`}>Log weights</Link>}
          {moving && (
            <>
              <input type="date" value={to} min={today} onChange={(e) => setTo(e.target.value)} aria-label="New date" />
              <button className="btn" disabled={busy} onClick={() => { setMoving(false); onStatus(s.id, "moved", to); }}>Move it</button>
              <button className="btn" onClick={() => setMoving(false)}>Cancel</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const n0 = (v: number) => Math.round(v).toLocaleString("en-US");

export function CoachContent({ today, profile, phases, week, tests, health, checkins, gear, lifts, syncOn }: {
  today: string; profile: TriProfile | null; phases: TriPhase[]; week: TriSession[]; tests: TriSession[];
  health: HealthDay[]; checkins: TriCheckin[]; gear: TriGear[]; lifts: TriLiftSet[]; syncOn: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const [sessions, patchSession] = useOptimistic(week, (state, p: Partial<TriSession> & { id: string }) =>
    state.map((s) => (s.id === p.id ? { ...s, ...p } : s)));
  const [picked, setPicked] = useState<string | null>(null);
  const [weekOffset, setWeekOffset] = useState(0); // 0 = this week; the page loads 2 back and 6 ahead
  const thisMonday = weekMonday(today);
  const monday = addDays(thisMonday, 7 * weekOffset);
  const weekSessions = sessions.filter((s) => s.date >= monday && s.date <= addDays(monday, 6));
  const isDraft = weekOffset > 1; // only next week is written in full and on the watch
  const todays = sessions.filter((s) => s.date === today);
  const pickedSession = sessions.find((s) => s.id === picked && s.date !== today) ?? null; // today's are already on show
  const todayHealth = health.find((h) => h.date === today) ?? null;
  const rec = [...health].reverse().find((h) => h.recovery_pct != null) ?? null; // WHOOP can lag a day or more
  const phase = phases.find((p) => p.start_on <= today && p.end_on >= today) ?? null;
  const daysToRace = profile ? daysBetween(today, profile.race_date) : null;
  const trend = health.filter((h) => h.ctl != null).map((h) => ({ date: h.date, value: h.ctl as number }));
  const fatigue = health.filter((h) => h.atl != null).map((h) => ({ date: h.date, value: h.atl as number }));

  function status(id: string, st: TriSessionStatus, date?: string) {
    startTransition(async () => {
      patchSession({ id, status: st === "moved" ? "planned" : st, ...(date ? { date } : {}) });
      await setTriSessionStatus(id, st, date);
    });
  }

  // ── check-in form ──
  const [rpe, setRpe] = useState<number | null>(null);
  const [pain, setPain] = useState(false);
  const [crowd, setCrowd] = useState<number | null>(null);
  const [notes, setNotes] = useState("");
  const swamToday = todays.some((s) => s.sport === "swim");
  const dictation = useDictation((t) => setNotes((n) => (n ? `${n} ${t}` : t)));
  const [calDate, setCalDate] = useState(today);
  const calRow = health.find((h) => h.date === calDate) ?? null;

  const counted = weekSessions.filter((s) => s.sport !== "hockey");
  const plannedMin = counted.reduce((a, s) => a + (s.duration_min ?? 0), 0);
  const doneMin = counted.filter((s) => s.status === "done" || s.status === "partial").reduce((a, s) => a + (s.duration_min ?? 0), 0);

  // ── fuel ──
  const kcal = todayHealth?.calories ?? null;
  const target = profile?.kcal_target ?? null;
  const fuelSub = kcal == null ? "Nothing logged today"
    : target == null ? `${n0(kcal)} kcal today`
    : kcal <= target ? `${n0(target - kcal)} kcal left today` : `${n0(kcal - target)} kcal over today`;
  const macros = [
    { label: "Protein g", value: todayHealth?.protein ?? null, max: todayHealth?.target_protein_g ?? null },
    { label: "Carbs g", value: todayHealth?.carbs ?? null, max: todayHealth?.target_carbs_g ?? null },
    { label: "Fat g", value: todayHealth?.fat ?? null, max: null },
  ];

  return (
    <div className="coach">
      {!syncOn && <p className="coach-notice">Watch sync is off: set INTERVALS_API_KEY and INTERVALS_ATHLETE_ID in Vercel. Buttons still update the dashboard.</p>}

      <div className="lanes">
        <section className="card lane">
          <div>
            <h2 className="lane-title">Train</h2>
            <p className="lane-sub">{phase ? phase.name : fmtDay(today)}{isPending ? " · saving…" : ""}</p>
          </div>
          {todays.length === 0 && <div className="empty-state"><p>Nothing planned today.</p></div>}
          {todays.map((s) => <SessionCard key={s.id} s={s} today={today} lifts={lifts} onStatus={status} busy={isPending} />)}

          <div>
            <div className="lane-row">
              <span className="lane-h">{weekOffset === 0 ? "This week" : weekOffset === 1 ? "Next week" : `Week of ${fmtDay(monday)}`}</span>
              <span className="coach-weeknav">
                <button className="d-btn" onClick={() => { setWeekOffset(weekOffset - 1); setPicked(null); }} disabled={weekOffset <= -2} aria-label="Previous week">‹</button>
                <button className="d-btn" onClick={() => { setWeekOffset(0); setPicked(null); }} disabled={weekOffset === 0}>today</button>
                <button className="d-btn" onClick={() => { setWeekOffset(weekOffset + 1); setPicked(null); }} disabled={weekOffset >= 6} aria-label="Next week">›</button>
              </span>
            </div>
            <p className="coach-meta wk-note">
              {isDraft ? "Rough shape only. The exact sessions are written the Sunday before."
                : weekSessions.length === 0 ? "Nothing planned this week yet."
                : `${Math.round(doneMin / 6) / 10} of ${Math.round(plannedMin / 6) / 10} h done`}
            </p>
            <div className="wk">
              {DOW.map((d, i) => {
                const date = addDays(monday, i);
                return (
                  <div key={d} className={`wk-day${date === today ? " today" : ""}`}>
                    <span className="wk-dow">{d}<br />{Number(date.slice(8))}</span>
                    {weekSessions.filter((s) => s.date === date).map((s) => (
                      <button
                        key={s.id}
                        className={`wk-chip ${s.status}${picked === s.id ? " on" : ""}`}
                        title={s.title}
                        aria-pressed={picked === s.id}
                        onClick={() => setPicked(picked === s.id ? null : s.id)}
                      >
                        {SPORT_LABEL[s.sport] ?? s.sport}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
            {pickedSession && <SessionCard key={pickedSession.id} s={pickedSession} today={today} lifts={lifts} onStatus={status} busy={isPending} />}
          </div>
          <p className="lane-links"><Link href={`/coach/lift?week=${monday}`}>Lift log</Link><Link href="/coach/stretch">Nightly stretch</Link></p>
        </section>

        <section className="card lane">
          <div>
            <h2 className="lane-title">Fuel</h2>
            <p className="lane-sub">{fuelSub}</p>
          </div>
          <div className="fuel-big">
            <Dial value={kcal} max={target} size={200} stroke={18} label={`Calories: ${kcal ?? 0}${target ? ` of ${target}` : ""}`}>
              <span className="dial-num" style={{ fontSize: 40 }}>{kcal != null ? n0(kcal) : "—"}</span>
              <span className="dial-cap">{target ? `of ${n0(target)} kcal` : "kcal"}</span>
            </Dial>
          </div>
          {target == null && profile && <p className="coach-meta" style={{ textAlign: "center" }}>Set a daily target under Log food to fill the ring.</p>}
          <div className="fuel-macros">
            {macros.map((m) => (
              <div className="fuel-macro" key={m.label}>
                <Dial value={m.value} max={m.max} size={84} stroke={8} label={`${m.label}: ${m.value ?? 0}${m.max ? ` of ${m.max}` : ""}`}>
                  <span className="dial-num" style={{ fontSize: 18 }}>{m.value != null ? n0(m.value) : "—"}</span>
                </Dial>
                <span>{m.label}{m.max ? <><br />of {m.max}</> : null}</span>
              </div>
            ))}
          </div>
          <details className="lane-fold">
            <summary>Log food</summary>
            <form
              className="coach-cal"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const f = new FormData(form);
                const n = (k: string) => (f.get(k) ? Number(f.get(k)) : null);
                const data = { date: calDate, calories: n("calories"), protein: n("protein"), carbs: n("carbs"), fat: n("fat") };
                form.reset();
                startTransition(() => saveTriCalories(data));
              }}
            >
              <select value={calDate} onChange={(e) => setCalDate(e.target.value)} aria-label="Day">
                <option value={today}>today</option>
                <option value={addDays(today, -1)}>yesterday</option>
                <option value={addDays(today, -2)}>{fmtDay(addDays(today, -2))}</option>
              </select>
              <input name="calories" type="number" inputMode="numeric" placeholder="kcal" aria-label="Calories" />
              <div className="coach-macros">
                <input name="protein" type="number" inputMode="numeric" placeholder="P g" aria-label="Protein grams" />
                <input name="carbs" type="number" inputMode="numeric" placeholder="C g" aria-label="Carbs grams" />
                <input name="fat" type="number" inputMode="numeric" placeholder="F g" aria-label="Fat grams" />
              </div>
              <button className="btn primary" disabled={isPending}>Save</button>
              <p className="coach-meta">
                {calRow?.calories != null
                  ? `Logged: ${calRow.calories} kcal${calRow.protein != null ? ` · P ${calRow.protein}` : ""}${calRow.carbs != null ? ` · C ${calRow.carbs}` : ""}${calRow.fat != null ? ` · F ${calRow.fat}` : ""}`
                  : "Nothing logged for this day yet."}
              </p>
            </form>
            {profile && (
              <div className="coach-cal fuel-target">
                <label htmlFor="kcal-target">Daily target, kcal</label>
                <input
                  id="kcal-target" key={target ?? "none"} type="number" inputMode="numeric" min={0} defaultValue={target ?? ""} placeholder="for example 2800"
                  onBlur={(e) => {
                    const v = e.target.value ? Number(e.target.value) : null;
                    if (v !== target) startTransition(() => saveKcalTarget(v));
                  }}
                />
              </div>
            )}
          </details>
        </section>

        <section className="card lane">
          <div>
            <h2 className="lane-title">Recover</h2>
            <p className="lane-sub">{rec ? (rec.date === today ? "This morning" : `Last reading ${fmtDay(rec.date)}`) : "No recovery data yet"}</p>
          </div>
          <div className="rec-top">
            <Dial value={rec?.recovery_pct} max={100} size={120} stroke={12} color={rec?.recovery_pct != null ? recoveryColor(rec.recovery_pct) : undefined} label={`Recovery ${rec?.recovery_pct != null ? Math.round(rec.recovery_pct) : 0} percent`}>
              <span className="dial-num" style={{ fontSize: 24 }}>{rec?.recovery_pct != null ? `${Math.round(rec.recovery_pct)}%` : "—"}</span>
              <span className="dial-cap">recovery</span>
            </Dial>
            <div className="rec-facts">
              <span>Sleep <b>{rec?.sleep_hours != null ? `${Number(rec.sleep_hours).toFixed(1)} h` : "—"}</b></span>
              <span>HRV <b>{rec?.hrv != null ? Math.round(rec.hrv) : "—"}</b></span>
              <span>Resting HR <b>{rec?.rhr != null ? Math.round(rec.rhr) : "—"}</b></span>
            </div>
          </div>
          <div>
            <div className="lane-row">
              <span className="lane-h">Fitness and fatigue</span>
              <Link href="/stats" className="card-nav">stats →</Link>
            </div>
            {trend.length >= 2 ? (
              <>
                <Sparkline points={trend} color="var(--accent)" format={(v) => `Fitness ${v.toFixed(0)}`} height={56} />
                {fatigue.length >= 2 && <Sparkline points={fatigue} color="var(--muted-2)" format={(v) => `Fatigue ${v.toFixed(0)}`} height={40} />}
              </>
            ) : (
              <p className="coach-meta">Fills in once workouts flow back from Intervals.icu.</p>
            )}
          </div>
          <details className="lane-fold">
            <summary>Check in after training</summary>
            <form
              className="coach-checkin"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const v = (k: string) => (f.get(k) ? String(f.get(k)) : null);
                const data = {
                  date: today, session_id: todays.find((s) => s.is_key)?.id ?? todays[0]?.id ?? null, rpe,
                  legs: v("legs"), sleep: v("sleep"), mood: v("mood"), pain, pain_where: pain ? v("pain_where") : null,
                  notes: notes || null, channel: "tab" as const, crowd: swamToday ? crowd : null,
                };
                startTransition(async () => { await addTriCheckin(data); setRpe(null); setPain(false); setCrowd(null); setNotes(""); });
              }}
            >
              <div className="rpe-row" role="radiogroup" aria-label="Effort 1 to 10">
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <button type="button" key={n} className={`class-pill${rpe === n ? " on" : ""}`} aria-pressed={rpe === n} onClick={() => setRpe(n)}>{n}</button>
                ))}
              </div>
              <div className="d-form-row">
                <div className="d-field"><label>legs</label><select name="legs" defaultValue=""><option value="">—</option><option>fresh</option><option>ok</option><option>heavy</option><option>dead</option><option>sore</option></select></div>
                <div className="d-field"><label>sleep</label><select name="sleep" defaultValue=""><option value="">—</option><option>good</option><option>ok</option><option>bad</option></select></div>
                <div className="d-field"><label>mood</label><select name="mood" defaultValue=""><option value="">—</option><option>good</option><option>flat</option><option>stressed</option><option>great</option></select></div>
              </div>
              {swamToday && (
                <div className="rpe-row" role="radiogroup" aria-label="How crowded was the pool, 1 to 5">
                  <span className="coach-meta" style={{ alignSelf: "center" }}>pool crowd</span>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button type="button" key={n} className={`class-pill${crowd === n ? " on" : ""}`} style={{ "--chip": "var(--amber)" } as React.CSSProperties} aria-pressed={crowd === n} onClick={() => setCrowd(n)}>{n}</button>
                  ))}
                </div>
              )}
              <label className="coach-pain"><input type="checkbox" checked={pain} onChange={(e) => setPain(e.target.checked)} /> pain</label>
              {pain && <input name="pain_where" placeholder="where, and what kind" />}
              <div className="coach-notes">
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="one line" rows={2} />
                {dictation.supported && (
                  <button type="button" className={`d-btn${dictation.listening ? " danger" : ""}`} onClick={dictation.toggle} aria-pressed={dictation.listening}>
                    {dictation.listening ? "stop" : "dictate"}
                  </button>
                )}
              </div>
              <button className="btn primary" disabled={isPending || (rpe == null && !notes)}>Log check-in</button>
            </form>
            {checkins.length > 0 && (
              <ul className="rec-list coach-recent">
                {checkins.map((c) => (
                  <li key={c.id}><span className="coach-meta">{fmtDay(c.date)}</span> {c.rpe != null ? `RPE ${c.rpe}` : ""}{c.legs ? ` · legs ${c.legs}` : ""}{c.crowd != null ? ` · crowd ${c.crowd}/5` : ""}{c.pain ? " · pain" : ""}{c.notes || c.raw_text ? ` · ${c.notes ?? c.raw_text}` : ""}</li>
                ))}
              </ul>
            )}
          </details>
          {profile && <p className="lane-sub">{daysToRace} days to Maine</p>}
        </section>
      </div>

      <div className="folds">
        <details className="card fold">
          <summary>Season <span>{profile ? `${daysToRace} days to Maine${phase ? ` · ${phase.name}` : ""}` : "no profile yet"}</span></summary>
          {profile ? (
            <div className="coach-season">
              <div>
                <p className="coach-goal" style={{ marginTop: 0 }}>
                  <strong>Goal {hms(profile.goal_s)}</strong>
                  {profile.floor_s && <span className="coach-meta"> · floor {hms(profile.floor_s)}</span>}
                  {profile.stretch_s && <span className="coach-meta"> · stretch {hms(profile.stretch_s)}</span>}
                </p>
                <div className="coach-splits">
                  {GOAL_SPLITS.map((g) => (
                    <div key={g.leg}><dt>{g.leg}</dt><dd>{g.time}</dd><span className="coach-meta">{g.needs}</span></div>
                  ))}
                </div>
                {phase && <p className="coach-phase"><strong>{phase.name}</strong> · {fmtDay(phase.start_on)} to {fmtDay(phase.end_on)}<br /><span className="coach-meta">{phase.focus}</span></p>}
                <dl className="coach-zones">
                  <div><dt>FTP</dt><dd>{profile.ftp_watts ? `${profile.ftp_watts} W` : "not tested"}</dd></div>
                  <div><dt>CSS</dt><dd>{profile.css_s_100m ? `${Math.floor(profile.css_s_100m / 60)}:${String(profile.css_s_100m % 60).padStart(2, "0")} /100 m` : "not tested"}</dd></div>
                  <div><dt>Run threshold</dt><dd>{profile.thr_run_s_km ? `${Math.floor(profile.thr_run_s_km / 60)}:${String(profile.thr_run_s_km % 60).padStart(2, "0")} /km` : "not tested"}</dd></div>
                </dl>
              </div>
              <table className="coach-tests">
                <tbody>
                  {tests.map((t) => (
                    <tr key={t.id} className={t.date < today ? "past" : ""} style={{ "--chip": STATUS_COLOR[t.status] } as React.CSSProperties}>
                      <td className="coach-meta">{fmtDay(t.date)}</td>
                      <td>{t.title}</td>
                      <td className="coach-status">{t.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state"><p>No profile yet. Run <code>tri_season.py seed</code>.</p></div>
          )}
        </details>

        <details className="card fold">
          <summary>Gear <span>{gear.filter((g) => g.status === "have").length} of {gear.length}</span></summary>
          <table className="coach-gear">
            <tbody>
              {[...gear].sort((a, b) => Number(a.status === "have") - Number(b.status === "have") || (a.rank ?? 99) - (b.rank ?? 99)).map((g) => (
                <tr key={g.id} className={g.status === "have" ? "have" : ""}>
                  <td className="coach-meta">{g.rank ?? ""}</td>
                  <td>{g.item}{g.buy_by && <span className="cal-meta"> · by {new Date(`${g.buy_by}T12:00:00`).toLocaleDateString("en-US", { month: "short" })}</span>}</td>
                  <td>
                    <select value={g.status} aria-label={`${g.item} status`} onChange={(e) => startTransition(() => setTriGearStatus(g.id, e.target.value as TriGear["status"]))}>
                      {GEAR_STATUSES.map((st) => <option key={st}>{st}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </div>
    </div>
  );
}
