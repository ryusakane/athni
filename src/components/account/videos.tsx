"use client";

import { useState, type FormEvent } from "react";
import type { Locale } from "@/i18n/config";
import { getAccountDictionary } from "@/i18n/account";
import { getSupabase } from "@/lib/supabase/client";
import type { StudentVideo, VideoKind } from "@/lib/supabase/account-types";
import { DateSelect, Field, Input, inputClass, Notice, Section, secondaryButtonClass } from "./ui";

const kinds: VideoKind[] = ["swing_face_on", "swing_down_the_line", "short_game", "putting", "on_course", "highlight", "other"];

// Video links on the golf page (student_videos, 0017_student_resume.sql). The resume shows
// the first four with a QR code each.
export function Videos({
  lang,
  studentId,
  videos,
  onChange,
}: {
  lang: Locale;
  studentId: string;
  videos: StudentVideo[];
  onChange: () => void;
}) {
  const t = getAccountDictionary(lang);
  const v = t.videos;
  const [error, setError] = useState<string | null>(null);
  // Remounting the form clears it, including the date picker's own state.
  const [formKey, setFormKey] = useState(0);
  const thisYear = new Date().getFullYear();

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const url = String(form.get("url") ?? "").trim();
    if (!/^https:\/\/\S+$/.test(url)) {
      setError(v.httpsOnly);
      return;
    }
    const { error } = await getSupabase()
      .from("student_videos")
      .insert({
        student_id: studentId,
        kind: String(form.get("kind")),
        url,
        note: String(form.get("note") ?? "").trim() || null,
        recorded_on: String(form.get("recorded_on") ?? "") || null,
      });
    setError(error ? error.message : null);
    if (!error) {
      setFormKey((k) => k + 1);
      onChange();
    }
  }

  async function remove(id: string) {
    const { error } = await getSupabase().from("student_videos").delete().eq("id", id);
    setError(error ? error.message : null);
    onChange();
  }

  return (
    <Section id="videos" title={v.title}>
      <p className="text-sm text-foreground/70">{v.lead}</p>
      {videos.length === 0 ? (
        <p className="text-sm text-foreground/70">{v.none}</p>
      ) : (
        <ul className="divide-y divide-black/5 text-sm dark:divide-white/10">
          {videos.map((video) => (
            <li key={video.id} className="flex items-start justify-between gap-4 py-2">
              <span className="min-w-0">
                <span className="font-medium">{v.kinds[video.kind]}</span>
                {video.recorded_on && <span className="text-foreground/60"> · {video.recorded_on}</span>}
                {video.note && <span className="block text-foreground/70">{video.note}</span>}
                <a href={video.url} target="_blank" rel="noreferrer" className="block break-all text-xs underline">
                  {video.url}
                </a>
              </span>
              <button type="button" onClick={() => remove(video.id)} className="whitespace-nowrap text-xs underline">
                {t.remove}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form key={formKey} onSubmit={add} className="grid gap-4 sm:grid-cols-2">
        <Field label={v.kind}>
          <select name="kind" defaultValue="swing_face_on" className={inputClass}>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {v.kinds[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={v.url}>
          <Input name="url" type="url" required placeholder="https://youtu.be/…" />
        </Field>
        <Field label={v.note}>
          <Input name="note" maxLength={200} placeholder="7-iron, driving range" lang="en" />
        </Field>
        <Field label={v.recordedOn}>
          <DateSelect
            name="recorded_on"
            fromYear={thisYear - 4}
            toYear={thisYear}
            labels={{ year: t.year, month: t.month, day: t.day }}
          />
        </Field>
        <div>
          <button type="submit" className={secondaryButtonClass}>
            {t.add}
          </button>
        </div>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
    </Section>
  );
}
