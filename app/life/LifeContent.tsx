"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { distinctCountries } from "@/lib/countries";
import type { LifeCounterEntry, LifeGoal, LifeMedia } from "@/lib/types";
import { LIFE_CATEGORIES, LIFE_COUNTERS, goalProgress, pickForDay } from "@/lib/life";
import { CheckItem } from "@/components/CheckItem";
import {
  addCounterEntry,
  addGoalEntry,
  addLifeGoal,
  deleteCounterEntry,
  deleteLifeGoal,
  deleteLifeMedia,
  recordLifeMedia,
  saveEntryNotes,
  saveLifeGoal,
  setGoalAmount,
  setEntryMonth,
  setLifeGoalDone,
  setLifeGoalPhoto,
  toggleGoalEntry,
} from "@/app/actions";

type Goal = LifeGoal & { photo_url?: string };
type Media = LifeMedia & { url?: string };
type Patch = Partial<Goal> & { id: string };

// The map carries ~750 KB of country shapes, so it only loads when Countries is opened.
const CountriesMap = dynamic(() => import("./CountriesMap"), { ssr: false, loading: () => <p className="life-none" style={{ padding: 24 }}>Unrolling the map…</p> });

const longDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
// "2027-03" → "Mar 2027"
const monthLabel = (m: string, long = false) =>
  new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", long ? { month: "long", timeZone: "UTC" } : { month: "short", year: "numeric", timeZone: "UTC" });
// This month and the 13 after it: enough to plan a whole year from any point in it.
function monthOptions(today: string): string[] {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1;
  return Array.from({ length: 14 }, (_, i) => `${y + Math.floor((m + i) / 12)}-${String(((m + i) % 12) + 1).padStart(2, "0")}`);
}
// A goal's list in plan order: by month, unplanned last, then the order they were added.
const inPlanOrder = (a: LifeCounterEntry, b: LifeCounterEntry) =>
  (a.month ?? "9").localeCompare(b.month ?? "9") || a.created_at.localeCompare(b.created_at);

const Chevron = ({ open }: { open: boolean }) => (
  <svg className={`cat-chev${open ? " open" : ""}`} viewBox="0 0 14 14" width="14" height="14" aria-hidden>
    <path d="M5 2l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// Browser → goal-photos bucket → a life_media row. Returns what was stored.
async function uploadMedia(owner: "entry" | "goal", ownerId: string, file: File) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("not signed in");
  const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "image" : null;
  if (!kind) throw new Error("not a photo or video");
  // Storage keys reject spaces and accents; phone filenames are full of them.
  const path = `${user.id}/${ownerId}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
  const { error } = await supabase.storage.from("goal-photos").upload(path, file, { contentType: file.type });
  if (error) throw error;
  try {
    await recordLifeMedia(owner, ownerId, path, kind);
  } catch (err) {
    // No row means nothing would ever list or delete the object.
    await supabase.storage.from("goal-photos").remove([path]);
    throw err;
  }
  return { path, kind };
}

export function LifeContent({
  goals: serverGoals,
  entries,
  media,
  monthPhotoUrl,
  todayStr: today,
  openGoalId,
}: {
  goals: Goal[];
  entries: LifeCounterEntry[];
  media: Media[];
  monthPhotoUrl?: string; // one of this month's photos (uploaded on /goals), changing on the hour
  todayStr: string;
  openGoalId?: string; // from /life?goal=<slug>: that goal's dialog opens on arrival
}) {
  const [isPending, startTransition] = useTransition();
  const [goals, patch] = useOptimistic(serverGoals, (list, p: Patch) => list.map((g) => (g.id === p.id ? { ...g, ...p } : g)));
  const [openId, setOpenId] = useState<string | null>(openGoalId ?? null);
  const [openCounter, setOpenCounter] = useState<string | null>(null);
  const [openCats, setOpenCats] = useState<string[]>([]);
  const [tidy, setTidy] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [albumId, setAlbumId] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const albumDialog = useRef<HTMLDialogElement>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const mapDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (mapOpen && mapDialog.current && !mapDialog.current.open) mapDialog.current.showModal();
  }, [mapOpen]);
  const countryEntries = entries.filter((e) => e.counter === "countries");

  useEffect(() => {
    if (openId && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [openId]);
  // Opened after the goal dialog, so an album launched from a goal sits on top of it.
  useEffect(() => {
    if (albumId && albumDialog.current && !albumDialog.current.open) albumDialog.current.showModal();
  }, [albumId]);

  // albumId is an entry's id or a goal's id; both kinds of album open in the same dialog.
  const albumEntry = entries.find((e) => e.id === albumId);
  const albumGoal = goals.find((g) => g.id === albumId);
  const removeEntry = (e: LifeCounterEntry) => {
    const n = media.filter((m) => m.entry_id === e.id).length;
    if (confirm(n ? `Remove "${e.name}" and the ${n} photo${n === 1 ? "" : "s"}/video${n === 1 ? "" : "s"} in it? This can't be undone.` : `Remove "${e.name}"?`)) {
      startTransition(async () => { await deleteCounterEntry(e.id); });
    }
  };
  const removeGoal = (g: Goal) => {
    if (!confirm(`Delete "${g.title}" with its list, photos and videos? This can't be undone.`)) return;
    dialog.current?.close();
    startTransition(async () => { await deleteLifeGoal(g.id); });
  };

  // Optimistic patch + server write in one transition, so a failure reaches app/error.tsx.
  function update(p: Patch, write: () => Promise<void>) {
    startTransition(async () => {
      patch(p);
      await write();
    });
  }
  const setOnToday = (g: Goal, active: boolean) => update({ id: g.id, active }, () => saveLifeGoal(g.id, { active }));

  const open = goals.find((g) => g.id === openId);
  const counter = LIFE_COUNTERS.find((c) => c.key === openCounter);
  const month = today.slice(0, 7);
  const yearGoals = goals.filter((g) => g.active);
  const thisMonth = entries.filter((e) => e.goal_id && e.month === month).sort(inPlanOrder);
  // A different photo from the goal's vision board each day; the cover until there is a board.
  const tileImage = (g: Goal) =>
    pickForDay(media.filter((m) => m.goal_id === g.id && m.kind === "image" && m.url), today)?.url ?? g.photo_url ?? g.cover_url ?? undefined;

  return (
    <div className="life goals-page">
      <div className="life-head">
        <h1 className="life-title">Goals</h1>
        <div style={{ display: "flex", gap: 8 }}>
          {goals.length > 0 && <button type="button" className="btn" aria-pressed={tidy} onClick={() => { setTidy(!tidy); if (!tidy) setOpenCats([...LIFE_CATEGORIES]); }}>{tidy ? "Done tidying" : "Tidy"}</button>}
          <button type="button" className="btn primary" onClick={() => setShowAdd((v) => !v)}>{showAdd ? "Cancel" : "Add goal"}</button>
        </div>
      </div>

      {showAdd && (
        <form
          className="add-panel d-form-row"
          style={{ alignItems: "flex-end" }}
          onSubmit={(ev) => {
            ev.preventDefault();
            const f = new FormData(ev.currentTarget);
            const title = String(f.get("title") ?? "").trim();
            if (!title) return;
            setShowAdd(false);
            startTransition(async () => { await addLifeGoal(title, String(f.get("category")), f.get("active") === "on"); });
          }}
        >
          <div className="d-field" style={{ flex: 2 }}>
            <label htmlFor="new-goal-title">New goal</label>
            <input id="new-goal-title" name="title" maxLength={200} required autoFocus />
          </div>
          <div className="d-field">
            <label htmlFor="new-goal-cat">Category</label>
            <select id="new-goal-cat" name="category">{LIFE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
          </div>
          <label className="gd-check"><input type="checkbox" name="active" defaultChecked /> This year, on Today</label>
          <button type="submit" className="btn primary">Add</button>
        </form>
      )}

      {/* ── This month: the photo and what each goal asks for this month ── */}
      <section className="month-focus-card area-life">
        <header className="area-head">
          <span className="area-name">This month</span>
          <Link href="/goals" className="area-count">Month photos</Link>
        </header>
        <div className="month-body">
          <div className={`month-photo${monthPhotoUrl ? "" : " bare"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage URL */}
            {monthPhotoUrl && <img src={monthPhotoUrl} alt="" />}
            <div className="month-cap">
              <div className="month-kicker">{month.slice(0, 4)}</div>
              <div className="month-focus">{monthLabel(month, true)}</div>
            </div>
          </div>
          <div className="month-list">
            {thisMonth.length === 0 && <p className="area-empty">Nothing planned for {monthLabel(month, true)} yet. Open a goal and give one of its items this month.</p>}
            {thisMonth.map((e) => (
              <CheckItem key={e.id} area="life" title={e.name} meta={goals.find((g) => g.id === e.goal_id)?.title} done={e.done} act={{ kind: "entry", id: e.id }} />
            ))}
          </div>
        </div>
      </section>

      {/* ── This year: the goals shown on Today ── */}
      <section className="year-card" style={{ marginTop: 0 }}>
        <header className="area-head">
          <span className="area-name">This year</span>
          <span className="area-count">{yearGoals.length} {yearGoals.length === 1 ? "goal" : "goals"} on Today</span>
        </header>
        {yearGoals.length === 0 && <p className="area-empty">No goals on Today yet. Add one, or open a goal and turn on “On Today”.</p>}
        <div className="year-grid">
          {yearGoals.map((g) => {
            const img = tileImage(g);
            const p = goalProgress(g, today);
            return (
              <button key={g.id} type="button" className="year-tile" data-cat={g.category} style={img ? { backgroundImage: `url(${JSON.stringify(img)})` } : undefined} onClick={() => setOpenId(g.id)}>
                <span className="year-cap">
                  <span className="year-title">{g.title}</span>
                  {p && <span className={`year-track${g.status === "done" ? " done" : ""}`}>{p.label}</span>}
                  {p?.pct != null && <span className="year-bar"><i style={{ width: `${p.pct}%` }} /></span>}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Life list: the counters, then every goal by category ── */}
      <h2 className="goals-h2">Life list</h2>
      <div className="life-counters">
        {LIFE_COUNTERS.map((c) => (
          <button
            key={c.key}
            type="button"
            className={`life-counter${openCounter === c.key ? " open" : ""}`}
            aria-expanded={openCounter === c.key}
            onClick={() => (c.key === "countries" ? setMapOpen(true) : setOpenCounter(openCounter === c.key ? null : c.key))}
          >
            <span className="life-counter-num">
              {/* Two trips to France are still one country. */}
              {c.key === "countries" ? distinctCountries(countryEntries.map((e) => e.name)) : entries.filter((e) => e.counter === c.key).length}<small>/{c.target}</small>
            </span>
            <span className="life-kicker">{c.label}</span>
          </button>
        ))}
      </div>
      {counter && (
        <div className="add-panel">
          <div className="add-panel-title">{counter.label}</div>
          {entries.filter((e) => e.counter === counter.key).map((e) => (
            <EntryRow key={e.id} entry={e} media={media} disabled={isPending} open={() => setAlbumId(e.id)} remove={() => removeEntry(e)} />
          ))}
          <form
            className="d-form-row"
            style={{ marginTop: 12, marginBottom: 0, alignItems: "flex-end" }}
            onSubmit={(ev) => {
              ev.preventDefault();
              const form = ev.currentTarget;
              const f = new FormData(form);
              const name = String(f.get("name") ?? "").trim();
              if (!name) return;
              startTransition(async () => {
                await addCounterEntry(counter.key, name, String(f.get("date") ?? "") || null);
                form.reset();
              });
            }}
          >
            <div className="d-field" style={{ flex: 2 }}>
              <label htmlFor="entry-name">name</label>
              <input id="entry-name" name="name" maxLength={200} required placeholder={counter.key === "concerts" ? "Who did you see?" : "Where?"} />
            </div>
            <div className="d-field">
              <label htmlFor="entry-date">date</label>
              <input id="entry-date" name="date" type="date" />
            </div>
            <button type="submit" className="btn primary" disabled={isPending}>add</button>
          </form>
        </div>
      )}

      {goals.length === 0 && <p className="life-none">No goals yet. Add the first one.</p>}
      <div className="cat-list">
        {LIFE_CATEGORIES.map((cat) => {
          const list = goals.filter((g) => g.category === cat);
          if (!list.length) return null;
          const isOpen = openCats.includes(cat);
          return (
            <div key={cat} className="cat-row">
              <button type="button" className="cat-head" aria-expanded={isOpen} onClick={() => setOpenCats(isOpen ? openCats.filter((c) => c !== cat) : [...openCats, cat])}>
                <Chevron open={isOpen} />
                <span className="cat-name">{cat}</span>
                <span className="cat-count">{list.length} {list.length === 1 ? "goal" : "goals"}</span>
              </button>
              {isOpen && (
                <div className="cat-goals">
                  {list.map((g) => tidy ? (
                    <div key={g.id} className="goal-pill">
                      <span>{g.title}</span>
                      <button type="button" className={`d-btn${g.active ? " on" : ""}`} aria-pressed={g.active} disabled={isPending} onClick={() => setOnToday(g, !g.active)}>{g.active ? "on Today" : "put on Today"}</button>
                      <button type="button" className="d-btn danger" disabled={isPending} onClick={() => removeGoal(g)}>delete</button>
                    </div>
                  ) : (
                    <button key={g.id} type="button" className={`goal-pill${g.status === "done" ? " done" : ""}`} onClick={() => setOpenId(g.id)}>
                      <span className={`goal-dot${g.active ? " on" : ""}`} aria-hidden />
                      {g.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {goals.length > 0 && <p className="goals-hint">A green dot means the goal is on Today.</p>}

      <dialog
        ref={dialog}
        className="life life-dialog"
        aria-label={open?.title}
        onClose={() => setOpenId(null)}
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
      >
        {open && (
          <GoalDetail
            key={open.id}
            goal={open}
            today={today}
            update={update}
            close={() => dialog.current?.close()}
            entries={entries.filter((e) => e.goal_id === open.id).sort(inPlanOrder)}
            media={media}
            busy={isPending}
            openAlbum={setAlbumId}
            removeEntry={removeEntry}
            remove={() => removeGoal(open)}
            setOnToday={(on) => setOnToday(open, on)}
            run={(fn) => startTransition(fn)}
          />
        )}
      </dialog>

      {/* Before the album dialog: an album opened from the map has to stack on top of it. */}
      <dialog ref={mapDialog} className="life life-dialog map-dialog" aria-label="Countries I've been to" onClose={() => setMapOpen(false)}>
        {mapOpen && (
          <CountriesMap
            entries={countryEntries}
            target={LIFE_COUNTERS[0].target}
            busy={isPending}
            add={(name, date) => startTransition(async () => { await addCounterEntry("countries", name, date); })}
            openAlbum={setAlbumId}
            renderEntry={(e) => <EntryRow key={e.id} entry={e} media={media} disabled={isPending} open={() => setAlbumId(e.id)} remove={() => removeEntry(e)} />}
            close={() => mapDialog.current?.close()}
          />
        )}
      </dialog>

      <dialog
        ref={albumDialog}
        className="life life-dialog"
        aria-label={albumEntry?.name ?? albumGoal?.title}
        onClose={() => setAlbumId(null)}
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
      >
        {albumId && (albumEntry || albumGoal) && (
          <Album
            key={albumId}
            owner={albumGoal ? "goal" : "entry"}
            ownerId={albumId}
            title={albumGoal ? albumGoal.title : albumEntry!.name}
            kicker={albumGoal ? "vision board" : albumEntry!.goal_id ? "proof" : albumEntry!.happened_on ? longDate(albumEntry!.happened_on) : "album"}
            empty={albumGoal ? "Nothing here yet. Add the photos that make you want this. One of them shows on the goal each day." : albumEntry!.goal_id ? "Nothing here yet. Add the video or photo that proves you did it." : "Nothing here yet. Add the photos and videos that prove it happened."}
            media={media.filter((m) => m.entry_id === albumId || m.goal_id === albumId)}
            coverPath={albumGoal?.photo_path}
            makeCover={albumGoal && ((m) => update({ id: albumGoal.id, photo_path: m.path, photo_url: m.url }, () => setLifeGoalPhoto(albumGoal.id, m.path)))}
            notes={albumEntry ? albumEntry.notes ?? "" : undefined}
            saveNotes={albumEntry && ((notes) => startTransition(async () => { await saveEntryNotes(albumEntry.id, notes); }))}
            close={() => albumDialog.current?.close()}
            remove={(m) => { if (confirm("Delete this from the album? This can't be undone.")) startTransition(async () => { await deleteLifeMedia(m.id); }); }}
          />
        )}
      </dialog>
    </div>
  );
}

// My photo wins, then the stock cover; with neither, CSS paints the category colour.
function coverStyle(g: Goal): React.CSSProperties | undefined {
  const img = g.photo_url ?? g.cover_url;
  return img ? { backgroundImage: `url(${JSON.stringify(img)})` } : undefined;
}

// One line in a counter. The name opens its album.
function EntryRow({ entry: e, media, disabled, open, remove }: { entry: LifeCounterEntry; media: Media[]; disabled: boolean; open: () => void; remove: () => void }) {
  const n = media.filter((m) => m.entry_id === e.id).length;
  return (
    <div className="life-entry">
      <button type="button" className="life-entry-name" onClick={open}>
        {e.name} <span className="life-entry-date">{n ? `${n} in album →` : e.notes ? "open →" : "add photos & video →"}</span>
        {e.notes && <span className="life-entry-note">{e.notes.split("\n")[0]}</span>}
      </button>
      <span className="life-entry-date">{e.happened_on ? longDate(e.happened_on) : ""}</span>
      <button type="button" className="d-btn danger" aria-label={`Remove ${e.name}`} disabled={disabled} onClick={remove}>✕</button>
    </div>
  );
}

// Photos and videos for one entry: a trip, a concert, a song played all the way through.
function Album({
  owner,
  ownerId,
  title,
  kicker,
  media,
  coverPath,
  makeCover,
  empty,
  notes,
  saveNotes,
  close,
  remove,
}: {
  owner: "entry" | "goal";
  ownerId: string;
  title: string;
  kicker: string;
  media: Media[];
  coverPath?: string | null; // goals only: which image is on the card
  makeCover?: (m: Media) => void;
  empty: string; // what the album is for, shown while it has nothing
  notes?: string; // entries only: the recipe, the review
  saveNotes?: (notes: string) => void;
  close: () => void;
  remove: (m: Media) => void;
}) {
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  // Escape closes the dialog without a blur, so an unsaved draft is flushed on unmount instead.
  const draft = useRef<string | null>(null);
  const latest = useRef({ notes, saveNotes });
  useEffect(() => { latest.current = { notes, saveNotes }; });
  useEffect(() => () => {
    const { notes, saveNotes } = latest.current;
    if (draft.current !== null && draft.current !== notes) saveNotes?.(draft.current);
  }, []);

  async function upload(files: File[]) {
    if (!files.length || progress) return;
    setErrors([]);
    const failed: string[] = [];
    for (const [i, file] of files.entries()) {
      setProgress(`uploading ${i + 1} of ${files.length}…`);
      try {
        await uploadMedia(owner, ownerId, file);
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : "upload failed"}`);
      }
    }
    setErrors(failed);
    setProgress(null);
  }

  return (
    // Drop target: photos can be dragged straight out of the Photos app or Finder.
    <div
      className={`gd${dragging ? " dragging" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); upload(Array.from(e.dataTransfer.files)); }}
    >
      <div className="gd-body">
        <div className="album-head">
          <div>
            <div className="life-kicker">{kicker}</div>
            <h2 className="album-title">{title}</h2>
          </div>
          <button type="button" className="gd-close" style={{ position: "static" }} aria-label="Close" onClick={close}>✕</button>
        </div>
        <div className="gd-actions">
          <button type="button" className="btn primary" disabled={!!progress} onClick={() => fileInput.current?.click()}>
            {progress ?? "add photos & videos"}
          </button>
          <input ref={fileInput} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          <span className="ty-sub">or drag them in from Photos</span>
        </div>
        {errors.map((msg) => <p key={msg} className="gd-error" role="alert">{msg}</p>)}
        {media.length === 0 ? (
          <p className="life-none" style={{ marginTop: 0 }}>{empty}</p>
        ) : (
          <div className="album-grid">
            {media.map((m) => (
              <figure key={m.id} className={m.kind === "video" ? "wide" : ""}>
                {m.kind === "video" ? (
                  <video src={m.url} controls playsInline preload="metadata" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage URL; next/image would need remotePatterns and re-optimise private files
                  <a href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt="" loading="lazy" /></a>
                )}
                <button type="button" className="gd-close" aria-label="Delete from album" onClick={() => remove(m)}>✕</button>
                {makeCover && m.kind === "image" && (
                  m.path === coverPath
                    ? <span className="album-cover on">★ cover</span>
                    : <button type="button" className="album-cover" onClick={() => makeCover(m)}>make cover</button>
                )}
              </figure>
            ))}
          </div>
        )}
        {saveNotes && (
          <div className="album-notes">
            <div className="life-kicker">notes</div>
            <textarea
              defaultValue={notes}
              placeholder="The recipe, the review, how it went…"
              aria-label="Notes"
              maxLength={20000}
              onChange={(e) => { draft.current = e.target.value; }}
              onBlur={(e) => { if (e.target.value !== notes) { draft.current = null; saveNotes(e.target.value); } }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function GoalDetail({
  goal: g,
  today,
  update,
  close,
  entries,
  media,
  busy,
  openAlbum,
  removeEntry,
  remove,
  setOnToday,
  run,
}: {
  goal: Goal;
  today: string;
  update: (p: Patch, write: () => Promise<void>) => void;
  close: () => void;
  entries: LifeCounterEntry[]; // this goal's list (songs, dishes, milestones), in plan order
  media: Media[];
  busy: boolean;
  openAlbum: (id: string) => void; // an item's proof, or this goal's vision board
  removeEntry: (e: LifeCounterEntry) => void;
  remove: () => void;
  setOnToday: (on: boolean) => void;
  run: (fn: () => Promise<void>) => void;
}) {
  const [coverError, setCoverError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const coverInput = useRef<HTMLInputElement>(null);
  const board = media.filter((m) => m.goal_id === g.id && m.kind === "image");
  const done = g.status === "done";
  const months = monthOptions(today);
  const doneCount = entries.filter((e) => e.done).length;
  const progress = goalProgress(g, today);

  // A new cover is one more photo on the vision board, marked as the cover.
  async function changeCover(file?: File) {
    if (!file) return;
    setCoverError(null);
    setUploading(true);
    try {
      if (!file.type.startsWith("image/")) throw new Error("The cover has to be a photo");
      const { path } = await uploadMedia("goal", g.id, file);
      await setLifeGoalPhoto(g.id, path);
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : "upload failed");
    }
    setUploading(false);
  }

  return (
    <div className="gd">
      <div className={`gd-hero goal-card own${done ? " done" : ""}`} data-cat={g.category}>
        <span className="g-cover" style={coverStyle(g)} />
        <span className="g-body">
          <input
            className="g-title gd-title"
            aria-label="Goal title"
            defaultValue={g.title}
            maxLength={200}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            onBlur={(e) => {
              const title = e.target.value.trim();
              if (!title) e.target.value = g.title;
              else if (title !== g.title) update({ id: g.id, title }, () => saveLifeGoal(g.id, { title }));
            }}
          />
          {done && <span className="g-caption">{g.completed_on ? longDate(g.completed_on) : "done"}</span>}
        </span>
        <button type="button" className="album-cover gd-cover-btn" disabled={uploading} onClick={() => coverInput.current?.click()}>{uploading ? "uploading…" : "change cover"}</button>
        <input ref={coverInput} type="file" accept="image/*" hidden onChange={(e) => { changeCover(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" className="gd-close" aria-label="Close" onClick={close}>✕</button>
      </div>

      <div className="gd-body">
        {coverError && <p className="gd-error" role="alert">{coverError}</p>}
        <div className="gd-actions">
          <button type="button" className={`btn${g.active ? " on" : ""}`} aria-pressed={g.active} onClick={() => setOnToday(!g.active)}>{g.active ? "On Today ✓" : "Put on Today"}</button>
          {done ? (
            <button type="button" className="btn" onClick={() => update({ id: g.id, status: g.active ? "active" : "someday", completed_on: null }, () => setLifeGoalDone(g.id, false))}>Undo done</button>
          ) : (
            <button type="button" className="btn" onClick={() => update({ id: g.id, status: "done", completed_on: today }, () => setLifeGoalDone(g.id, true))}>Mark done</button>
          )}
        </div>

        <div>
          <div className="gd-sec"><h3>Vision board</h3><span>A different photo shows on the goal each day</span></div>
          <div className="vision-strip">
            {board.slice(0, 7).map((m) => (
              // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage URL
              <button key={m.id} type="button" aria-label="Open the vision board" onClick={() => openAlbum(g.id)}><img src={m.url} alt="" loading="lazy" /></button>
            ))}
            <button type="button" className="vision-add" aria-label="Add photos to the vision board" onClick={() => openAlbum(g.id)}>+</button>
          </div>
        </div>

        {g.unit ? (
          <div>
            <div className="gd-sec"><h3>Progress</h3><span>{progress?.pct != null ? `${progress.pct}%` : "Set a goal to see the bar fill"}</span></div>
            <div className="amount-now">{progress?.label}</div>
            <div className="amount-bar"><i style={{ width: `${progress?.pct ?? 0}%` }} /></div>
            <form
              className="d-form-row"
              style={{ alignItems: "flex-end", marginTop: 12, marginBottom: 0 }}
              onSubmit={(ev) => {
                ev.preventDefault();
                const f = new FormData(ev.currentTarget);
                const now = Number(f.get("now"));
                const goal = String(f.get("goal") ?? "").trim() === "" ? null : Number(f.get("goal"));
                if (!Number.isFinite(now) || now < 0 || (goal !== null && !(goal >= 1))) return;
                update({ id: g.id, count_current: Math.round(now), lifetime_target: goal === null ? null : Math.round(goal) }, () => setGoalAmount(g.id, now, goal));
              }}
            >
              <div className="d-field">
                <label htmlFor="amount-now">Now ({g.unit})</label>
                <input id="amount-now" name="now" type="number" min={0} step="any" inputMode="decimal" key={g.count_current} defaultValue={g.count_current} required />
              </div>
              <div className="d-field">
                <label htmlFor="amount-goal">Goal ({g.unit})</label>
                <input id="amount-goal" name="goal" type="number" min={1} step="any" inputMode="decimal" key={g.lifetime_target ?? "none"} defaultValue={g.lifetime_target ?? ""} />
              </div>
              <button type="submit" className="btn" disabled={busy}>Update</button>
            </form>
          </div>
        ) : (
        <div>
          <div className="gd-sec"><h3>The list</h3><span>{entries.length ? `${doneCount} of ${entries.length}` : "Songs, dishes, milestones"}</span></div>
          {entries.map((e) => {
            const n = media.filter((m) => m.entry_id === e.id).length;
            return (
              <div key={e.id} className={`item-row${e.done ? " done" : ""}`}>
                <input type="checkbox" aria-label={`${e.name} done`} checked={e.done} disabled={busy} onChange={() => run(() => toggleGoalEntry(e.id, !e.done))} />
                <select aria-label={`Month for ${e.name}`} value={e.month ?? ""} disabled={busy} onChange={(ev) => { const m = ev.target.value || null; run(() => setEntryMonth(e.id, m)); }}>
                  <option value="">No month</option>
                  {/* A month already past the 14 offered still has to show as itself. */}
                  {(e.month && !months.includes(e.month) ? [e.month, ...months] : months).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
                </select>
                <span className="item-name">{e.name}</span>
                <button type="button" className={`d-btn${n ? " on" : ""}`} onClick={() => openAlbum(e.id)}>{n ? `proof · ${n}` : "add proof"}</button>
                <button type="button" className="d-btn danger" aria-label={`Remove ${e.name}`} disabled={busy} onClick={() => removeEntry(e)}>✕</button>
              </div>
            );
          })}
          <form
            className="quick-add-row"
            onSubmit={(ev) => {
              ev.preventDefault();
              const form = ev.currentTarget;
              const f = new FormData(form);
              const name = String(f.get("name") ?? "").trim();
              if (!name) return;
              const m = String(f.get("month") ?? "") || null;
              run(async () => { await addGoalEntry(g.id, name, m); });
              form.reset();
            }}
          >
            <input className="quick-add-input" name="name" placeholder="Add a song, a dish, a milestone…" aria-label="Add to the list" maxLength={200} required />
            <select name="month" aria-label="Month" className="item-month">
              <option value="">No month</option>
              {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
            </select>
            <button type="submit" className="d-btn" disabled={busy}>add</button>
          </form>
        </div>
        )}

        <button type="button" className="d-btn danger" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={remove}>delete goal</button>
      </div>
    </div>
  );
}
