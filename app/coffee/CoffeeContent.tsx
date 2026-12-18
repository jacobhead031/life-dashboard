"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import type { CoffeeMedia, CoffeeShop } from "@/lib/types";
import { DAYS, clock, mapsUrl, openState, type Hours } from "@/lib/coffee";
import { addCoffeeShop, deleteCoffeeMedia, deleteCoffeeShop, recordCoffeeMedia, saveCoffeeShop, type CoffeeEdit } from "@/app/actions";

type Media = CoffeeMedia & { url?: string };
type Patch = Partial<CoffeeShop> & { id: string };
type View = "visited" | "study" | "want";

const VIEWS: Record<View, string> = { visited: "visited", study: "study spots", want: "want to go" };
const PRICES = ["free", "$", "$$", "$$$"] as const;
const ONE_TO_TEN = Array.from({ length: 10 }, (_, k) => k + 1);

const longDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// wifi / outlets / noise / seating as short chips; unknowns are left out.
const studyTags = (s: CoffeeShop) => [
  s.wifi === true ? "wifi" : s.wifi === false ? "no wifi" : null,
  s.outlets === true ? "outlets" : s.outlets === false ? "no outlets" : null,
  s.noise,
  s.seating ? `${s.seating} seats` : null,
].filter(Boolean) as string[];

export function CoffeeContent({ shops: serverShops, media, userId, todayStr: today, nowIso }: {
  shops: CoffeeShop[]; media: Media[]; userId: string; todayStr: string; nowIso: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [shops, patch] = useOptimistic(serverShops, (list, p: Patch) => list.map((s) => (s.id === p.id ? { ...s, ...p } : s)));
  const [view, setView] = useState<View>(serverShops.some((s) => s.visited_on) ? "visited" : "want");
  const [area, setArea] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  // The server's clock seeds the first render (no hydration mismatch); the tab then ticks every minute.
  const [now, setNow] = useState(() => new Date(nowIso));
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (openId && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [openId]);

  const save = (id: string, f: CoffeeEdit) => startTransition(async () => { patch({ id, ...f }); await saveCoffeeShop(id, f); });
  // One tap, no confirm (same as /dates). close() fires onClose, which clears openId.
  const remove = (s: CoffeeShop) => {
    dialog.current?.close();
    startTransition(async () => { await deleteCoffeeShop(s.id); });
  };

  const areas = [...new Set(shops.map((s) => s.neighbourhood).filter(Boolean) as string[])].sort();
  const matches = (s: CoffeeShop) => (!area || s.neighbourhood === area) && (!openOnly || openState(s.hours, now)?.open);
  const visited = shops.filter((s) => s.visited_on && matches(s)).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  const study = shops.filter((s) => s.study_score !== null && matches(s)).sort((a, b) => b.study_score! - a.study_score! || (b.rating ?? 0) - (a.rating ?? 0));
  const want = shops.filter((s) => !s.visited_on && matches(s)); // already in position order from the server
  const list = view === "visited" ? visited : view === "study" ? study : want;
  const open = shops.find((s) => s.id === openId);

  return (
    <div className="life dates">
      <div className="life-head">
        <div>
          <div className="life-kicker">coffee · {shops.filter((s) => s.visited_on).length} visited · {shops.filter((s) => !s.visited_on).length} to try</div>
          <h1 className="life-title">Coffee shops</h1>
        </div>
        <button type="button" className="btn primary" onClick={() => setAdding((a) => !a)}>{adding ? "close" : "+ coffee shop"}</button>
      </div>

      {adding && (
        <div className="add-panel">
          <ShopForm busy={isPending} submit={(f) => startTransition(async () => { await addCoffeeShop(f); setAdding(false); setView("want"); })} />
        </div>
      )}

      <div className="dates-filters">
        <div className="dates-seg" role="tablist">
          {(Object.keys(VIEWS) as View[]).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={view === v ? "on" : ""} onClick={() => setView(v)}>{VIEWS[v]}</button>
          ))}
        </div>
        <div className="dates-seg">
          <button type="button" aria-pressed={openOnly} className={openOnly ? "on" : ""} onClick={() => setOpenOnly((o) => !o)}>open now</button>
        </div>
        {areas.length > 0 && (
          <select className="dates-date" aria-label="Neighbourhood" value={area} onChange={(e) => setArea(e.target.value)}>
            <option value="">any neighbourhood</option>
            {areas.map((a) => <option key={a}>{a}</option>)}
          </select>
        )}
      </div>

      <section>
        <div className="life-cat">{view === "visited" ? "visited, best to worst" : view === "study" ? "study spots, best to worst" : "want to go"}</div>
        {list.length === 0 && (
          <p className="life-none">
            {shops.length === 0 ? "No coffee shops yet. Hit + coffee shop to add the first one."
              : area || openOnly ? "Nothing matches. Loosen the filters."
              : view === "visited" ? "Nothing visited yet. Tick a shop on the want-to-go list and it lands here."
              : view === "study" ? "No study spots yet. Open a shop and give it a study score."
              : "Nothing on the list. New recommendations arrive every second Sunday."}
          </p>
        )}
        {list.map((s, n) => {
          const state = openState(s.hours, now);
          const photos = media.filter((m) => m.shop_id === s.id).length;
          return (
            <div key={s.id} className="dates-row">
              {view !== "want" && <span className="dates-rank">{n + 1}</span>}
              <input type="checkbox" className="todo-check" checked={!!s.visited_on} disabled={isPending} title="been here"
                aria-label={`Mark ${s.name} ${s.visited_on ? "not visited" : "visited"}`}
                onChange={(e) => save(s.id, { visited_on: e.target.checked ? today : null })} />
              <button type="button" className="dates-title" onClick={() => setOpenId(s.id)}>
                <span>{s.name}</span>
                <span className="dates-chips">
                  {state ? <span className={`dates-chip ${state.open ? "coffee-open" : "coffee-closed"}`}>{state.label}</span> : <span className="dates-chip">hours unknown</span>}
                  {s.neighbourhood && <span className="dates-chip">{s.neighbourhood}</span>}
                  {s.rating !== null && <span className="dates-chip when">{s.rating}/10</span>}
                  {s.coffee_score !== null && <span className="dates-chip when">coffee {s.coffee_score}/10</span>}
                  {s.study_score !== null && <span className="dates-chip when">study {s.study_score}/10</span>}
                  {view === "study" && studyTags(s).map((t) => <span key={t} className="dates-chip">{t}</span>)}
                  {s.price && <span className="dates-chip">{s.price}</span>}
                  {photos > 0 && <span className="dates-chip">{photos} photos</span>}
                  {s.source === "agent" && !s.visited_on && <span className="dates-chip when">recommended</span>}
                </span>
                {view === "want" && s.why && <span className="coffee-why">{s.why}</span>}
              </button>
              <a className="dates-link" href={mapsUrl(s)} target="_blank" rel="noreferrer" aria-label={`Map for ${s.name}`}>map ↗</a>
              <button type="button" className="d-btn danger dates-x" aria-label={`Delete ${s.name}`} disabled={isPending} onClick={() => remove(s)}>✕</button>
            </div>
          );
        })}
      </section>

      <dialog ref={dialog} className="life life-dialog" aria-label={open?.name} onClose={() => setOpenId(null)}>
        {open && (
          <ShopDetail
            key={open.id}
            shop={open}
            media={media.filter((m) => m.shop_id === open.id)}
            state={openState(open.hours, now)}
            userId={userId}
            today={today}
            busy={isPending}
            save={(f) => save(open.id, f)}
            removeMedia={(m) => startTransition(async () => { await deleteCoffeeMedia(m.id); })}
            remove={() => remove(open)}
            close={() => dialog.current?.close()}
          />
        )}
      </dialog>
    </div>
  );
}

// Add and edit share this form. Hours: a blank row is a closed day.
function ShopForm({ shop: s, busy, submit, cancel }: { shop?: CoffeeShop; busy: boolean; submit: (f: CoffeeEdit) => void; cancel?: () => void }) {
  const [hours, setHours] = useState<Record<string, [string, string]>>(s?.hours ?? {});
  const setTime = (day: string, at: 0 | 1, value: string) =>
    setHours((h) => { const slot: [string, string] = [...(h[day] ?? ["", ""])]; slot[at] = value; return { ...h, [day]: slot }; });
  const yesNo = (v: boolean | null | undefined) => (v === true ? "yes" : v === false ? "no" : "");

  return (
    <form
      className="dates-edit"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const text = (k: string) => String(f.get(k) ?? "").trim() || null;
        const bool = (k: string) => (f.get(k) === "yes" ? true : f.get(k) === "no" ? false : null);
        const complete: Hours = Object.fromEntries(Object.entries(hours).filter(([, [o, c]]) => o && c));
        submit({
          name: String(f.get("name")), neighbourhood: text("neighbourhood"), address: text("address"), maps_url: text("maps_url"),
          price: text("price") as CoffeeShop["price"], go_to_order: text("go_to_order"), wifi: bool("wifi"), outlets: bool("outlets"),
          noise: text("noise") as CoffeeShop["noise"], seating: text("seating") as CoffeeShop["seating"], hours: complete,
        });
      }}
    >
      <div className="d-field"><label htmlFor="cf-name">coffee shop</label><input id="cf-name" name="name" required maxLength={200} defaultValue={s?.name} placeholder="Rooster Coffee House" autoFocus={!s} /></div>
      <div className="dates-grid">
        <div className="d-field"><label htmlFor="cf-area">neighbourhood</label><input id="cf-area" name="neighbourhood" maxLength={60} defaultValue={s?.neighbourhood ?? ""} placeholder="Yorkville" /></div>
        <div className="d-field"><label htmlFor="cf-price">price</label><select id="cf-price" name="price" defaultValue={s?.price ?? ""}><option value="">–</option>{PRICES.map((p) => <option key={p}>{p}</option>)}</select></div>
      </div>
      <div className="d-field"><label htmlFor="cf-address">address</label><input id="cf-address" name="address" maxLength={300} defaultValue={s?.address ?? ""} placeholder="343 Jarvis St" /></div>
      <div className="d-field"><label htmlFor="cf-map">map link (optional, searched by name if blank)</label><input id="cf-map" name="maps_url" type="url" defaultValue={s?.maps_url ?? ""} placeholder="https://maps.app.goo.gl/…" /></div>

      <fieldset className="coffee-hours">
        <legend className="life-kicker">hours · blank = closed</legend>
        {DAYS.map((d, n) => {
          const day = String(n + 1);
          const [o, c] = hours[day] ?? ["", ""];
          return (
            <div key={d} className="coffee-hours-row">
              <span>{d}</span>
              <input type="time" aria-label={`${d} opens`} value={o} required={!!c} onChange={(e) => setTime(day, 0, e.target.value)} />
              <input type="time" aria-label={`${d} closes`} value={c} required={!!o} min={o || undefined} onChange={(e) => setTime(day, 1, e.target.value)} />
            </div>
          );
        })}
        <button type="button" className="d-btn" disabled={!hours["1"]?.[0] || !hours["1"]?.[1]}
          onClick={() => setHours((h) => Object.fromEntries(DAYS.map((_, n) => [String(n + 1), h["1"]])))}>copy Monday to every day</button>
      </fieldset>

      <div className="dates-grid">
        <div className="d-field"><label htmlFor="cf-wifi">wifi</label><select id="cf-wifi" name="wifi" defaultValue={yesNo(s?.wifi)}><option value="">–</option><option>yes</option><option>no</option></select></div>
        <div className="d-field"><label htmlFor="cf-outlets">outlets</label><select id="cf-outlets" name="outlets" defaultValue={yesNo(s?.outlets)}><option value="">–</option><option>yes</option><option>no</option></select></div>
        <div className="d-field"><label htmlFor="cf-noise">noise</label><select id="cf-noise" name="noise" defaultValue={s?.noise ?? ""}><option value="">–</option><option>quiet</option><option>medium</option><option>loud</option></select></div>
        <div className="d-field"><label htmlFor="cf-seating">seating</label><select id="cf-seating" name="seating" defaultValue={s?.seating ?? ""}><option value="">–</option><option>few</option><option>some</option><option>lots</option></select></div>
      </div>
      <div className="d-field"><label htmlFor="cf-order">go-to order</label><input id="cf-order" name="go_to_order" maxLength={300} defaultValue={s?.go_to_order ?? ""} placeholder="oat flat white, $5.50" /></div>
      <div className="gd-actions">
        <button type="submit" className="btn primary" disabled={busy}>{s ? "save" : "add"}</button>
        {cancel && <button type="button" className="d-btn" onClick={cancel}>cancel</button>}
      </div>
    </form>
  );
}

function ShopDetail({ shop: s, media, state, userId, today, busy, save, removeMedia, remove, close }: {
  shop: CoffeeShop; media: Media[]; state: ReturnType<typeof openState>; userId: string; today: string; busy: boolean;
  save: (f: CoffeeEdit) => void; removeMedia: (m: Media) => void; remove: () => void; close: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const tags = studyTags(s);

  async function upload(files: File[]) {
    if (!files.length || progress) return;
    setErrors([]);
    const failed: string[] = [];
    const supabase = createClient();
    for (const [n, file] of files.entries()) {
      setProgress(`uploading ${n + 1} of ${files.length}…`);
      try {
        const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "image" : null;
        if (!kind) throw new Error("not a photo or video");
        const path = `${userId}/${s.id}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
        const { error } = await supabase.storage.from("goal-photos").upload(path, file, { contentType: file.type });
        if (error) throw error;
        try {
          await recordCoffeeMedia(s.id, path, kind);
        } catch (err) {
          await supabase.storage.from("goal-photos").remove([path]);
          throw err;
        }
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof Error ? err.message : "upload failed"}`);
      }
    }
    setErrors(failed);
    setProgress(null);
  }

  const scoreSelect = (label: string, value: number | null, set: (v: number | null) => void) => (
    <>
      <span>{label}</span>
      <select aria-label={label} value={value ?? ""} disabled={busy} onChange={(e) => set(e.target.value ? Number(e.target.value) : null)}>
        <option value="">–</option>
        {ONE_TO_TEN.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </>
  );

  return (
    <div className="gd-body">
      <div className="album-head">
        <div>
          <div className="life-kicker">
            {s.visited_on ? `been here ${longDate(s.visited_on)}` : s.source === "agent" ? "recommended" : "want to go"}
            {s.neighbourhood ? ` · ${s.neighbourhood}` : ""}{s.price ? ` · ${s.price}` : ""}
          </div>
          <h2 className="album-title">{s.name}</h2>
        </div>
        <button type="button" className="gd-close" style={{ position: "static" }} aria-label="Close" onClick={close}>✕</button>
      </div>

      {editing ? (
        <ShopForm shop={s} busy={busy} submit={(f) => { save(f); setEditing(false); }} cancel={() => setEditing(false)} />
      ) : (
        <>
          {s.why && <p className="dates-note">{s.why}</p>}
          <p className="dates-note">
            {state ? <span className={`dates-chip ${state.open ? "coffee-open" : "coffee-closed"}`}>{state.label}</span> : <span className="dates-chip">hours unknown</span>}
            {" "}{s.address}{" "}
            <a className="dates-link" href={mapsUrl(s)} target="_blank" rel="noreferrer">map ↗</a>
          </p>
          {Object.keys(s.hours).length > 0 && (
            <div className="coffee-hours">
              {DAYS.map((d, n) => {
                const slot = s.hours[String(n + 1)];
                return <div key={d} className="coffee-hours-row"><span>{d}</span><span>{slot ? `${clock(slot[0])} – ${clock(slot[1])}` : "closed"}</span></div>;
              })}
            </div>
          )}
          {s.go_to_order && <p className="dates-note">Go-to: {s.go_to_order}</p>}
          {tags.length > 0 && <div className="dates-chips">{tags.map((t) => <span key={t} className="dates-chip">{t}</span>)}</div>}
          <div className="gd-actions">
            <label className="gd-check"><input type="checkbox" checked={!!s.visited_on} disabled={busy} onChange={(e) => save({ visited_on: e.target.checked ? today : null })} /> been here</label>
            {s.visited_on && (
              <label className="gd-check">on <input type="date" className="dates-date" value={s.visited_on} max={today} disabled={busy} aria-label="Date visited" onChange={(e) => { if (e.target.value) save({ visited_on: e.target.value }); }} /></label>
            )}
            <button type="button" className="d-btn" onClick={() => setEditing(true)}>edit</button>
            <button type="button" className="d-btn danger" disabled={busy} onClick={remove}>delete</button>
          </div>
        </>
      )}

      {s.visited_on && !editing && (
        <>
          <div className="dates-scores">
            <div className="life-kicker">scores · a study score puts it in the study ranking</div>
            <div className="dates-score-row">
              {scoreSelect("rating", s.rating, (v) => save({ rating: v }))}
              {scoreSelect("coffee", s.coffee_score, (v) => save({ coffee_score: v }))}
              {scoreSelect("study", s.study_score, (v) => save({ study_score: v }))}
            </div>
          </div>

          <div className="gd-actions">
            <button type="button" className="btn primary" disabled={!!progress} onClick={() => fileInput.current?.click()}>{progress ?? "add photos"}</button>
            <input ref={fileInput} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          </div>
          {errors.map((msg) => <p key={msg} className="gd-error" role="alert">{msg}</p>)}
          {media.length > 0 && (
            <div className="album-grid">
              {media.map((m) => (
                <figure key={m.id} className={m.kind === "video" ? "wide" : ""}>
                  {m.kind === "video" ? (
                    <video src={m.url} controls playsInline preload="metadata" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage URL
                    <a href={m.url} target="_blank" rel="noreferrer"><img src={m.url} alt="" loading="lazy" /></a>
                  )}
                  <button type="button" className="gd-close" aria-label="Delete from album" onClick={() => removeMedia(m)}>✕</button>
                </figure>
              ))}
            </div>
          )}

          <div className="album-notes">
            <div className="life-kicker">review</div>
            <textarea defaultValue={s.review ?? ""} placeholder="How was the coffee? Easy to get a seat? Would you study here again?" aria-label="Review" maxLength={20000}
              onBlur={(e) => { if (e.target.value !== (s.review ?? "")) save({ review: e.target.value }); }} />
          </div>
        </>
      )}
    </div>
  );
}
