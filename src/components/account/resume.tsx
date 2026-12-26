"use client";

import Link from "next/link";
import QRCode from "qrcode";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { Locale } from "@/i18n/config";
import { getAccountDictionary } from "@/i18n/account";
import { formatPosition, formatToPar, formatTournamentDate } from "@/lib/golf/format";
import {
  finishPhrase,
  resumeResultSelect,
  resumeStats,
  round1,
  topResults,
  type ResumeResult,
  type ResumeStats,
} from "@/lib/golf/resume-stats";
import type { PlayerRanking } from "@/lib/golf/types";
import { prefectureLabel } from "@/lib/regions";
import { getSupabase } from "@/lib/supabase/client";
import type { StudentProfile, StudentVideo, TestName, TestScore } from "@/lib/supabase/account-types";
import { buttonClass, Field, Input, inputClass, Notice, Section, secondaryButtonClass } from "./ui";
import { accountHref } from "./views";

type ResumeData = {
  student: StudentProfile;
  tests: TestScore[];
  videos: StudentVideo[];
  results: ResumeResult[];
  rankings: PlayerRanking[];
  /** Player records staff linked to the student. */
  playerIds: string[];
  pendingClaims: number;
};

/**
 * Everything the resume shows, read with the viewer's own rights: the student and linked
 * parents see all of it; verified coaches see students who show their profile, and only
 * approved claims (RLS in 0004_accounts.sql, 0012_hidden_results.sql, 0017_student_resume.sql).
 */
export function useResumeData(studentId: string) {
  const [data, setData] = useState<ResumeData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = getSupabase();
    const [student, tests, videos, claims, hidden] = await Promise.all([
      supabase.from("student_profiles").select("*").eq("user_id", studentId).maybeSingle(),
      supabase.from("student_test_scores").select("*").eq("student_id", studentId).order("taken_on"),
      supabase.from("student_videos").select("*").eq("student_id", studentId).order("created_at"),
      supabase.from("player_claims").select("player_id, status").eq("student_id", studentId),
      supabase.from("student_hidden_results").select("result_id").eq("student_id", studentId),
    ]);
    if (student.error || !student.data) {
      setError(student.error?.message ?? "not found");
      return;
    }
    const claimRows = (claims.data ?? []) as { player_id: string; status: string }[];
    const playerIds = [...new Set(claimRows.filter((c) => c.status === "approved").map((c) => c.player_id))];
    const hiddenIds = new Set((hidden.data ?? []).map((r) => r.result_id as string));
    const [results, rankings] = playerIds.length
      ? await Promise.all([
          supabase.from("tournament_results").select(resumeResultSelect).in("player_id", playerIds),
          supabase.from("player_rankings").select("*").in("player_id", playerIds).order("as_of", { ascending: false }),
        ])
      : [{ data: [] }, { data: [] }];
    setData({
      student: student.data as StudentProfile,
      tests: (tests.data ?? []) as TestScore[],
      videos: (videos.data ?? []) as StudentVideo[],
      results: ((results.data ?? []) as unknown as ResumeResult[]).filter((r) => !hiddenIds.has(r.id)),
      rankings: (rankings.data ?? []) as PlayerRanking[],
      playerIds,
      pendingClaims: claimRows.filter((c) => c.status === "pending").length,
    });
  }, [studentId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount
    load();
  }, [load]);

  return { data, error, reload: load };
}

// /account/resume/: the editor and preview for the student (or a linked parent), and the
// same page read-only for a verified coach (?student=<id>).
export function StudentResume({
  lang,
  studentId,
  viewer,
}: {
  lang: Locale;
  studentId: string;
  viewer: "student" | "parent" | "coach";
}) {
  const t = getAccountDictionary(lang);
  const r = t.resume;
  const { data, error, reload } = useResumeData(studentId);

  // Tell the student a coach looked (the messaging work adds this function; until it is
  // there the call fails quietly).
  useEffect(() => {
    if (viewer !== "coach") return;
    getSupabase()
      .rpc("record_profile_view", { student: studentId })
      .then(() => undefined, () => undefined);
  }, [viewer, studentId]);

  if (error) return <Notice tone="error">{viewer === "coach" ? r.noAccess : error}</Notice>;
  if (!data) return <p className="text-sm">{t.loading}</p>;

  const stats = resumeStats(data.results);
  const owner = viewer !== "coach";

  return (
    <>
      {owner && <p className="text-sm text-foreground/70 print:hidden">{r.lead}</p>}
      {owner && <ResumeEditor lang={lang} data={data} stats={stats} onSaved={reload} />}
      {owner && <Missing lang={lang} data={data} linkId={viewer === "parent" ? studentId : undefined} />}
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <button type="button" onClick={() => window.print()} className={buttonClass}>
          {r.print}
        </button>
        <span className="text-xs text-foreground/60">{r.printNote}</span>
      </div>
      <div className="-mx-4 overflow-x-auto px-4 print:m-0 print:overflow-visible print:p-0">
        <ResumeSheet data={data} stats={stats} />
      </div>
    </>
  );
}

const hasJapanese = (value: string | null | undefined) => Boolean(value && /[\u3040-\u30ff\u3400-\u9fff]/.test(value));

function ResumeEditor({
  lang,
  data,
  stats,
  onSaved,
}: {
  lang: Locale;
  data: ResumeData;
  stats: ResumeStats;
  onSaved: () => void;
}) {
  const t = getAccountDictionary(lang);
  const r = t.resume;
  const { student } = data;
  const [intro, setIntro] = useState(student.intro_en ?? "");
  const [status, setStatus] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const words = intro.trim() ? intro.trim().split(/\s+/).length : 0;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim() || null;
    const { error } = await getSupabase()
      .from("student_profiles")
      .update({
        intro_en: intro.trim() || null,
        contact_email: text("contact_email"),
        school_name_en: text("school_name_en"),
      })
      .eq("user_id", student.user_id);
    setStatus(error ? { tone: "error", text: error.message } : { tone: "success", text: t.saved });
    if (!error) onSaved();
  }

  function draft() {
    if (intro.trim() && !window.confirm(r.draftConfirm)) return;
    setIntro(draftIntro(data, stats));
  }

  return (
    <form onSubmit={onSubmit} className="print:hidden">
      <Section id="resume" title={r.edit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={r.schoolEn} hint={hasJapanese(student.school_name_en) ? r.notEnglish : r.schoolHint}>
            <Input name="school_name_en" defaultValue={student.school_name_en ?? ""} placeholder={student.school_name ?? ""} />
          </Field>
          <Field label={r.contactEmail} hint={r.contactHint}>
            <Input name="contact_email" type="email" defaultValue={student.contact_email ?? ""} />
          </Field>
        </div>
        <Field label={r.intro} hint={hasJapanese(intro) ? r.notEnglish : `${r.introHint} (${words} words)`}>
          <textarea
            name="intro_en"
            rows={8}
            maxLength={2500}
            lang="en"
            value={intro}
            onChange={(e) => setIntro(e.target.value)}
            className={inputClass}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={buttonClass}>
            {t.save}
          </button>
          <button type="button" onClick={draft} className={secondaryButtonClass}>
            {r.draft}
          </button>
          {status && <Notice tone={status.tone}>{status.text}</Notice>}
        </div>
      </Section>
    </form>
  );
}

function Missing({ lang, data, linkId }: { lang: Locale; data: ResumeData; linkId?: string }) {
  const t = getAccountDictionary(lang);
  const r = t.resume;
  const s = data.student;
  const englishTests: TestName[] = ["toefl_ibt", "ielts", "duolingo"];
  const missing = (
    [
      ["name", !s.name_en || hasJapanese(s.name_en), "settings"],
      ["gradYear", s.graduation_year == null, "school"],
      ["school", !s.school_name_en || hasJapanese(s.school_name_en), null],
      ["email", !s.contact_email, null],
      ["intro", !s.intro_en?.trim(), null],
      ["video", data.videos.length === 0, "golf"],
      ["test", !data.tests.some((x) => englishTests.includes(x.test)), "school"],
      ["gpa", s.gpa_jp == null && s.gpa_us == null, "school"],
    ] as const
  ).filter(([, isMissing]) => isMissing);
  if (missing.length === 0) return null;
  return (
    <div className="rounded-md bg-amber-500/10 px-4 py-3 text-sm print:hidden">
      <p className="font-medium">{r.missing}</p>
      <ul className="mt-1 list-disc pl-5">
        {missing.map(([key, , view]) => (
          <li key={key}>
            {view ? (
              <Link href={accountHref(lang, view, linkId, view === "golf" ? "videos" : undefined)} className="underline">
                {r.fieldNames[key]}
              </Link>
            ) : (
              r.fieldNames[key]
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- The sheet itself: always English, sized to one Letter or A4 page ----------

const testLabels: Record<TestName, string> = {
  toefl_ibt: "TOEFL iBT",
  ielts: "IELTS",
  duolingo: "Duolingo English Test",
  eiken: "Eiken",
  toeic: "TOEIC",
  sat: "SAT",
  act: "ACT",
};

const videoLabels: Record<StudentVideo["kind"], string> = {
  swing_face_on: "Swing, face-on",
  swing_down_the_line: "Swing, down the line",
  short_game: "Short game",
  putting: "Putting",
  on_course: "On-course play",
  highlight: "Highlights",
  other: "Video",
};

const rankingLabels: Record<string, string> = {
  wagr: "World Amateur Golf Ranking",
  jga: "JGA Amateur Ranking (Japan)",
  jjga: "JJGA Junior Ranking (Japan)",
};

const divisionLabels: Record<string, string> = { d1: "NCAA D1", d2: "NCAA D2", d3: "NCAA D3", naia: "NAIA", njcaa: "NJCAA" };

const signed = (value: number | null) => {
  const v = round1(value);
  if (v == null) return "—";
  return v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1);
};

function feetInches(cm: number) {
  const inches = Math.round(cm / 2.54);
  return `${Math.floor(inches / 12)}′${inches % 12}″`;
}

function englishName(s: StudentProfile) {
  if (s.given_name_en || s.family_name_en) return [s.given_name_en, s.family_name_en?.toUpperCase()].filter(Boolean).join(" ");
  return s.name_en ?? s.name_ja ?? "";
}

function place(s: StudentProfile) {
  const country = s.country ? new Intl.DisplayNames(["en"], { type: "region" }).of(s.country) : null;
  return [s.hometown, prefectureLabel(s.prefecture, "en"), country].filter(Boolean).join(", ");
}

// The best score of each test (latest when scores aren't numbers, e.g. Eiken grades).
function bestTests(tests: TestScore[]) {
  const best = new Map<TestName, TestScore>();
  for (const test of tests) {
    const prev = best.get(test.test);
    const better = !prev || (Number(test.score) > Number(prev.score) || Number.isNaN(Number(test.score)));
    if (better) best.set(test.test, test);
  }
  return [...best.values()];
}

// Latest ranking per system.
function latestRankings(rankings: PlayerRanking[]) {
  const latest = new Map<string, PlayerRanking>();
  for (const r of rankings) {
    const prev = latest.get(r.system);
    if (!prev || r.as_of > prev.as_of) latest.set(r.system, r);
  }
  return [...latest.values()];
}

function useQr(url: string) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M" }).then(
      (out) => live && setSvg(out),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [url]);
  return svg;
}

function Qr({ url, size }: { url: string; size: string }) {
  const svg = useQr(url);
  return (
    <span
      aria-hidden="true"
      className="block shrink-0 [&>svg]:h-full [&>svg]:w-full"
      style={{ width: size, height: size }}
      // The SVG comes from the qrcode library, built from the URL only.
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}

const shortUrl = (url: string) => url.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "");

// Printable height of one page: Letter (11in) less the 0.5in margins in globals.css. A4 is
// taller, so a sheet that fits Letter fits A4 too.
const pageHeightPx = 9.9 * 96;

// Shrinks the sheet (CSS zoom) when its content is taller than one page, so a long
// introduction or many results never spill onto a second page.
function useFitToPage() {
  const ref = useRef<HTMLElement>(null);
  const [zoom, setZoom] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const height = el.scrollHeight;
      setZoom(height > pageHeightPx ? Math.floor((pageHeightPx / height) * 1000) / 1000 : 1);
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, zoom };
}

export function ResumeSheet({ data, stats }: { data: ResumeData; stats: ResumeStats }) {
  const { ref, zoom } = useFitToPage();
  const s = data.student;
  const profileUrl = data.playerIds[0] ? `https://athtouni.com/en/player/?id=${data.playerIds[0]}` : null;
  const top = topResults(data.results, 8).toSorted((a, b) =>
    (b.tournaments?.start_date ?? "").localeCompare(a.tournaments?.start_date ?? ""),
  );
  const tests = bestTests(data.tests);
  const rankings = latestRankings(data.rankings);
  const videos = data.videos.slice(0, 4);
  const today = new Date().toISOString().slice(0, 10);

  const facts = [
    s.graduation_year && `Class of ${s.graduation_year}`,
    s.entry_year && `College start: Fall ${s.entry_year}`,
    s.height_cm && `${s.height_cm} cm (${feetInches(s.height_cm)})`,
    s.handedness && (s.handedness === "right" ? "Right-handed" : "Left-handed"),
    s.birth_date && `Born ${s.birth_date.slice(0, 4)}`,
  ].filter(Boolean);

  const golfRows: [string, string][] = [];
  if (stats.rounds > 0) {
    golfRows.push(["Scoring average (18 holes)", `${round1(stats.scoringAverage)!.toFixed(1)} · ${stats.rounds} rounds`]);
    if (stats.recentRounds > 0)
      golfRows.push(["Last 12 months", `${round1(stats.recentAverage)!.toFixed(1)} · ${stats.recentRounds} rounds`]);
    if (stats.ratedRounds > 0)
      golfRows.push(["Average vs course rating", `${signed(stats.toCourseRating)} · ${stats.ratedRounds} rated rounds`]);
    if (stats.slopedRounds > 0)
      golfRows.push(["Average score differential (WHS)", `${signed(stats.differential)} · ${stats.slopedRounds} rounds`]);
    if (stats.toPar != null) golfRows.push(["Average vs par", signed(stats.toPar)]);
    golfRows.push(["Low tournament round", String(stats.lowRound)]);
    golfRows.push(["Tournaments · wins · top 10s", `${stats.events} · ${stats.wins} · ${stats.topTens}`]);
  }
  const selfRows: [string, string][] = (
    [
      ["Handicap index", s.handicap],
      ["Scoring average (self-reported)", s.scoring_average != null ? `${s.scoring_average}${s.scoring_rounds ? ` · ${s.scoring_rounds} rounds` : ""}` : null],
      ["Best 18 holes", s.best_18 != null ? `${s.best_18}${s.best_18_event ? ` (${s.best_18_event})` : ""}` : null],
      ["Driving distance", s.driving_distance_yd != null ? `${s.driving_distance_yd} yd` : null],
      ["Home course", s.home_course],
    ] as [string, unknown][]
  )
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => [k, String(v)]);

  const academicRows: [string, string][] = (
    [
      ["High school", s.school_name_en ?? s.school_name],
      ["GPA", [s.gpa_us != null && `${s.gpa_us} / 4.0`, s.gpa_jp != null && `${s.gpa_jp} / 5.0 (Japanese scale)`].filter(Boolean).join(" · ") || null],
      ["Class rank", s.class_rank && s.class_size ? `${s.class_rank} of ${s.class_size}` : null],
      ["Intended major", s.intended_major],
      ["NCAA Eligibility Center", s.ncaa_status ? `${{ not_registered: "Not registered", registered: "Registered", certified: "Certified" }[s.ncaa_status]}${s.ncaa_eligibility_id ? ` · ID ${s.ncaa_eligibility_id}` : ""}` : null],
      ["Divisions of interest", s.target_divisions?.length ? s.target_divisions.map((d) => divisionLabels[d]).join(", ") : null],
      ...tests.map((x) => [testLabels[x.test], `${x.score}${x.taken_on ? ` (${x.taken_on.slice(0, 7)})` : ""}`]),
    ] as [string, unknown][]
  )
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => [k, String(v)]);

  return (
    <div className="resume-sheet mx-auto w-fit" style={{ zoom }}>
    <article
      ref={ref}
      lang="en"
      className=" mx-auto box-border w-[7.25in] min-w-[7.25in] bg-white p-[0.35in] text-[9pt] leading-snug text-neutral-900 shadow-sm ring-1 ring-black/10 print:w-[7.25in] print:p-0 print:shadow-none print:ring-0"
    >
      <header className="flex items-start justify-between gap-4 border-b-2 border-neutral-900 pb-2">
        <div>
          <h2 className="text-[20pt] font-bold leading-tight tracking-tight">{englishName(s)}</h2>
          {s.name_ja && <p className="text-[9pt] text-neutral-600">{s.name_ja}</p>}
          <p className="mt-1">{facts.join(" · ")}</p>
          <p className="text-neutral-700">
            {[place(s), s.contact_email].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex shrink-0 items-start gap-2 text-right text-[7.5pt] text-neutral-600">
          <div>
            <p className="text-[11pt] font-bold tracking-tight text-neutral-900">AthNi</p>
            <p>Golf recruiting profile</p>
            {profileUrl && <p>Verified results online</p>}
          </div>
          {profileUrl && <Qr url={profileUrl} size="0.7in" />}
        </div>
      </header>

      {s.intro_en?.trim() && (
        <section className="mt-2">
          <SheetHeading>About me</SheetHeading>
          <p className="whitespace-pre-line text-[8.5pt]">{s.intro_en.trim()}</p>
        </section>
      )}

      <div className="mt-2 grid grid-cols-2 gap-x-5">
        <section>
          <SheetHeading>Golf · verified tournament stats</SheetHeading>
          {golfRows.length > 0 ? (
            <Rows rows={golfRows} />
          ) : (
            <p className="text-neutral-600">No results linked yet.</p>
          )}
          {rankings.length > 0 && (
            <Rows
              rows={rankings.map((x) => [
                rankingLabels[x.system] ?? x.system.toUpperCase(),
                `#${x.rank} (${x.as_of.slice(0, 7)})`,
              ])}
            />
          )}
          {s.wagr_rank != null && !rankings.some((x) => x.system === "wagr") && (
            <Rows rows={[["WAGR (self-reported)", `#${s.wagr_rank}`]]} />
          )}
          {selfRows.length > 0 && (
            <>
              <p className="mt-1.5 text-[7.5pt] font-semibold uppercase tracking-wide text-neutral-500">Self-reported</p>
              <Rows rows={selfRows} />
            </>
          )}
        </section>
        <section>
          <SheetHeading>Academics</SheetHeading>
          {academicRows.length > 0 ? <Rows rows={academicRows} /> : <p className="text-neutral-600">—</p>}
          {(s.coach_name || s.coach_contact) && (
            <>
              <SheetHeading className="mt-2">Reference</SheetHeading>
              <p>{[s.coach_name, s.coach_contact].filter(Boolean).join(" · ")}</p>
            </>
          )}
        </section>
      </div>

      {top.length > 0 && (
        <section className="mt-2">
          <SheetHeading>Tournament results</SheetHeading>
          <table className="w-full border-collapse text-[8pt]">
            <thead>
              <tr className="border-b border-neutral-400 text-left text-neutral-600">
                <th className="py-0.5 pr-2 font-medium">Date</th>
                <th className="py-0.5 pr-2 font-medium">Tournament</th>
                <th className="py-0.5 pr-2 font-medium">Course</th>
                <th className="py-0.5 pr-2 text-right font-medium">Finish</th>
                <th className="py-0.5 pr-2 text-right font-medium">Field</th>
                <th className="py-0.5 pr-2 text-right font-medium">Rounds</th>
                <th className="py-0.5 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {top.map((r) => {
                const tour = r.tournaments!;
                const rounds = r.rounds
                  .toSorted((a, b) => a.round_number - b.round_number)
                  .map((x) => x.score)
                  .filter((x) => x != null);
                return (
                  <tr key={r.id} className="border-b border-neutral-200 align-top">
                    <td className="whitespace-nowrap py-0.5 pr-2">{formatTournamentDate("en", { ...tour, end_date: null })}</td>
                    <td className="py-0.5 pr-2">{tour.name_en ?? tour.name_ja}</td>
                    <td className="py-0.5 pr-2">{tour.courses ? (tour.courses.name_en ?? tour.courses.name_ja) : ""}</td>
                    <td className="whitespace-nowrap py-0.5 pr-2 text-right">{r.note ?? formatPosition(r)}</td>
                    <td className="py-0.5 pr-2 text-right">{tour.field_size ?? ""}</td>
                    <td className="whitespace-nowrap py-0.5 pr-2 text-right">{rounds.join("-")}</td>
                    <td className="whitespace-nowrap py-0.5 text-right">
                      {r.total_score ?? ""}
                      {r.to_par != null && ` (${formatToPar(r.to_par)})`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {videos.length > 0 && (
        <section className="mt-2">
          <SheetHeading>Video</SheetHeading>
          <ul className="grid grid-cols-2 gap-x-5 gap-y-1.5">
            {videos.map((v) => (
              <li key={v.id} className="flex items-center gap-2">
                <Qr url={v.url} size="0.6in" />
                <span className="min-w-0">
                  <span className="block font-medium">
                    {videoLabels[v.kind]}
                    {v.recorded_on && <span className="font-normal text-neutral-600"> · {v.recorded_on.slice(0, 7)}</span>}
                  </span>
                  {v.note && <span className="block text-neutral-700">{v.note}</span>}
                  <a href={v.url} className="block break-all text-[7.5pt] text-blue-800 underline">
                    {shortUrl(v.url)}
                  </a>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="mt-3 border-t border-neutral-300 pt-1 text-[7pt] text-neutral-500">
        Verified stats are calculated by AthNi from official tournament results that AthNi staff matched to this
        player; they exclude self-reported results. Differential = (113 / slope) × (score − course rating).
        {profileUrl && ` Full record: ${shortUrl(profileUrl)}.`} Generated {today} · athtouni.com
      </footer>
    </article>
    </div>
  );
}

function SheetHeading({ children, className = "" }: { children: string; className?: string }) {
  return (
    <h3 className={`mb-0.5 border-b border-neutral-300 text-[8pt] font-bold uppercase tracking-wider text-neutral-700 ${className}`}>
      {children}
    </h3>
  );
}

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-neutral-600">{k}</dt>
          <dd className="text-right font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------- Stats panel for the golf page, in the page language ----------

export function ResumeStatsPanel({ lang, studentId }: { lang: Locale; studentId: string }) {
  const t = getAccountDictionary(lang);
  const r = t.resume;
  const st = r.stat;
  const { data } = useResumeData(studentId);
  if (!data) return null;
  const stats = resumeStats(data.results);
  const rows: [string, string][] = [
    [st.scoringAverage, stats.rounds ? `${round1(stats.scoringAverage)!.toFixed(1)} · ${st.rounds(stats.rounds)}` : "—"],
    [st.recent, stats.recentRounds ? `${round1(stats.recentAverage)!.toFixed(1)} · ${st.rounds(stats.recentRounds)}` : "—"],
    [st.toCourseRating, stats.ratedRounds ? `${signed(stats.toCourseRating)} · ${st.rounds(stats.ratedRounds)}` : "—"],
    [st.differential, stats.slopedRounds ? `${signed(stats.differential)} · ${st.rounds(stats.slopedRounds)}` : "—"],
    [st.toPar, signed(stats.toPar)],
    [st.lowRound, stats.lowRound != null ? String(stats.lowRound) : "—"],
    [st.events, String(stats.events)],
    [st.winsTopTens, `${stats.wins} / ${stats.topTens}`],
  ];
  return (
    <Section id="stats" title={r.statsTitle}>
      <p className="text-sm text-foreground/70">{r.statsLead}</p>
      {stats.events === 0 ? (
        <Notice>{r.statsNone}</Notice>
      ) : (
        <>
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 border-b border-black/5 py-1 dark:border-white/10">
                <dt className="text-foreground/70">{k}</dt>
                <dd className="font-medium tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-foreground/60">{st.ratedNote}</p>
        </>
      )}
      {data.pendingClaims > 0 && <p className="text-xs text-foreground/60">{r.pendingClaims(data.pendingClaims)}</p>}
    </Section>
  );
}

// ---------- Draft introduction from the profile ----------

export function draftIntro(data: ResumeData, stats: ResumeStats) {
  const s = data.student;
  const name = [s.given_name_en, s.family_name_en].filter(Boolean).join(" ") || s.name_en || "[your name]";
  const from = place(s) || "[your hometown]";
  const school = s.school_name_en || "[your high school]";
  const parts: string[] = [];
  parts.push(
    `I am ${name}, a ${s.handedness === "left" ? "left-handed " : ""}golfer from ${from}, ` +
      `attending ${school}${s.graduation_year ? ` (Class of ${s.graduation_year})` : ""}. ` +
      `I hope to start college${s.entry_year ? ` in fall ${s.entry_year}` : ""}, compete for a college team, ` +
      `and study ${s.intended_major || "[your intended major]"}.`,
  );
  if (stats.rounds > 0) {
    const rating =
      stats.ratedRounds > 0
        ? `, ${Math.abs(round1(stats.toCourseRating)!).toFixed(1)} strokes ${stats.toCourseRating! >= 0 ? "over" : "under"} the course rating on average`
        : "";
    let golf =
      `My 18-hole scoring average in official tournaments is ${round1(stats.scoringAverage)!.toFixed(1)} over ${stats.rounds} rounds${rating}.`;
    const best = topResults(data.results, 2).filter((r) => r.status === "finished" && r.position != null);
    if (best.length) {
      golf +=
        " I " +
        best
          .map((r) => {
            const event = r.tournaments!.name_en ?? r.tournaments!.name_ja;
            // Most names already start with the year.
            const year = /^\d{4}/.test(event) ? "" : `${r.tournaments!.start_date.slice(0, 4)} `;
            const finish = finishPhrase(r);
            return `${finish === "won" ? "won" : `${finish} at`} the ${year}${event}`;
          })
          .join(" and ") +
        ".";
    }
    parts.push(golf);
  }
  const english = bestTests(data.tests).find((x) => ["toefl_ibt", "ielts", "duolingo"].includes(x.test));
  if (english) parts.push(`My ${testLabels[english.test]} score is ${english.score}.`);
  parts.push(
    "[Why you want to play college golf in the US, what you are working on in your game, and something about you outside golf.]",
  );
  const lines = [parts.join(" ")];
  return lines.join("\n");
}
