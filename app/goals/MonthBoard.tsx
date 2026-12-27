"use client";

import { useRef, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { deleteMonthPhoto, recordMonthPhoto, saveFocusLines } from "@/app/actions";
import type { MonthlyGoal, MonthPhoto } from "@/lib/types";

type Photo = MonthPhoto & { url?: string };

// The month's lines (they belong to the focus goal) and its photos (they belong to the month).
export function MonthBoard({ month, focus, photos }: { month: string; focus: MonthlyGoal | null; photos: Photo[] }) {
  const [pending, startTransition] = useTransition();
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [lineError, setLineError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function upload(files: File[]) {
    if (!files.length || progress) return;
    setErrors([]);
    const failed: string[] = [];
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    for (const [i, file] of files.entries()) {
      setProgress(`uploading ${i + 1} of ${files.length}…`);
      try {
        if (!user) throw new Error("not signed in");
        if (!file.type.startsWith("image/")) throw new Error("not a photo");
        // Storage keys reject spaces and accents; phone filenames are full of them.
        const path = `${user.id}/month-${month}/${Date.now()}-${file.name.replace(/[^\w.-]+/g, "_")}`;
        const { error } = await supabase.storage.from("goal-photos").upload(path, file, { contentType: file.type });
        if (error) throw error;
        try {
          await recordMonthPhoto(month, path);
        } catch (err) {
          // No row means nothing would ever list or delete the object.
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

  return (
    <div className="month-board">
      {focus ? (
        <>
          <label className="month-lines">
            <span className="card-label">Lines for “{focus.text}”, one per row</span>
            <textarea
              key={focus.id}
              defaultValue={focus.lines.join("\n")}
              rows={4}
              placeholder={"A prompt, a thing to try, a reminder…"}
              onBlur={(e) => {
                // Same cleanup and limits as saveFocusLines: a throw there replaces the page and loses the text.
                const lines = e.target.value.split("\n").map((l) => l.trim()).filter(Boolean);
                if (lines.length > 40 || lines.some((l) => l.length > 200)) {
                  setLineError("Up to 40 lines of 200 characters each. Shorten it and click away to save.");
                  return;
                }
                setLineError(null);
                if (lines.join("\n") !== focus.lines.join("\n")) startTransition(async () => { await saveFocusLines(focus.id, lines); });
              }}
            />
          </label>
          {lineError && <p className="month-hint" role="alert">{lineError}</p>}
        </>
      ) : (
        <p className="month-hint">Star a goal above to make it this month’s focus.</p>
      )}

      <div className="card-label" style={{ marginTop: 16 }}>Photos · {photos.length}</div>
      <div className="month-thumbs">
        {photos.map((p, i) => (
          <div key={p.id} className="month-thumb">
            {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived storage URL; next/image would need remotePatterns and re-optimise private files */}
            {p.url && <img src={p.url} alt="" />}
            <button type="button" className="d-btn danger" disabled={pending} aria-label={`Remove photo ${i + 1}`} onClick={() => startTransition(async () => { await deleteMonthPhoto(p.id); })}>
              Remove
            </button>
          </div>
        ))}
      </div>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { upload(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      <button type="button" className="d-btn" disabled={!!progress} onClick={() => fileInput.current?.click()}>
        {progress ?? "Add photos"}
      </button>
      {errors.map((e) => <p key={e} className="month-hint" role="alert">{e}</p>)}
    </div>
  );
}
