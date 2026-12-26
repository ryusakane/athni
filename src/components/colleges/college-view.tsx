"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ProgramOrder } from "@/components/colleges/program-order";
import { BrowseStatus } from "@/components/golf/browse-status";
import { Stat } from "@/components/golf/stat";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import {
  CLASS_YEARS,
  focusPlayersSince2016,
  INTERNATIONAL_CAP,
  internationalSummary,
  rankingSeason,
  rosterSummary,
} from "@/lib/colleges/summary";
import type { College, Program, TourLink } from "@/lib/colleges/types";
import { formatDate } from "@/lib/golf/format";

/** public/college-data/<slug>.json, written by scripts/split-colleges.mjs. */
type CollegeFile = { generated_at: string; college: College; names: Record<string, string> };
type State = { status: "loading" | "error" | "notFound" } | { status: "ready"; file: CollegeFile };

const th = "py-2 pr-4 font-medium";
const thNum = `${th} text-right`;
const td = "py-2 pr-4";
const link = "underline decoration-foreground/30 underline-offset-2 hover:decoration-foreground";

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className={link} rel="noopener" target="_blank">
      {children}
    </a>
  );
}

/** A name linked to the person's page on the college site: their bio when collected, else the team page. */
function PersonLink({ href, children }: { href: string | null | undefined; children: React.ReactNode }) {
  return href ? <ExternalLink href={href}>{children}</ExternalLink> : <>{children}</>;
}

/** Rankings get their short names; tours keep theirs. */
const TOUR_LABELS: Record<string, string> = {
  "Official World Golf Ranking": "OWGR",
  "Women's World Golf Rankings": "Rolex Rankings",
};

function TourLinks({ links }: { links: TourLink[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {links.map((l) => (
        <a
          key={l.tour}
          href={l.url}
          rel="noopener"
          target="_blank"
          className="whitespace-nowrap rounded-full border border-black/15 px-2 py-0.5 text-xs hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
        >
          {TOUR_LABELS[l.tour] ?? l.tour} ↗
        </a>
      ))}
    </div>
  );
}

/** "2016-17" → "2016–17"; a run of seasons → "2016–17 – 2019–20". */
function seasonSpan(seasons: string[]) {
  const fmt = (s: string) => s.replace("-", "–");
  const first = seasons[0];
  const last = seasons.at(-1)!;
  return first === last ? fmt(first) : `${fmt(first)} – ${fmt(last)}`;
}

const socials = [
  ["instagram_url", "Instagram"],
  ["x_url", "X"],
  ["facebook_url", "Facebook"],
  ["tiktok_url", "TikTok"],
  ["youtube_url", "YouTube"],
] as const;

/** /[lang]/college/?id=<slug> : loads one college's file (public/college-data/<slug>.json) in the browser. */
export function CollegeView({ lang }: { lang: Locale }) {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    // Read on mount; useSearchParams would need a Suspense boundary in a static export.
    const id = new URLSearchParams(window.location.search).get("id");
    let live = true;
    const load: Promise<CollegeFile | null> =
      id && /^[a-z0-9-]+$/.test(id)
        ? fetch(`/college-data/${id}.json`).then((res) =>
            res.status === 404 ? null : res.ok ? res.json() : Promise.reject(res.status),
          )
        : Promise.resolve(null);
    load
      .then((file) => live && setState(file ? { status: "ready", file } : { status: "notFound" }))
      .catch(() => live && setState({ status: "error" }));
    return () => {
      live = false;
    };
  }, []);
  const college = state.status === "ready" ? state.file.college : null;
  const title = college ? (lang === "ja" && college.name_ja ? college.name_ja : college.name_en) : null;
  useEffect(() => {
    if (title) document.title = `${title} | AthNi`;
  }, [title]);
  if (state.status !== "ready") return <BrowseStatus lang={lang} status={state.status} />;
  return <CollegeDetail lang={lang} college={state.file.college} names={state.file.names} />;
}

function CollegeDetail({ lang, college, names }: { lang: Locale; college: College; names: Record<string, string> }) {
  const dict = getDictionary(lang);
  const t = dict.college;

  const name = lang === "ja" && college.name_ja ? college.name_ja : college.name_en;
  const place = [college.city, college.state].filter(Boolean).join(", ");
  const collected = college.programs
    .map((p) => p.collected_at)
    .filter((d): d is string => !!d)
    .sort()
    .at(-1);

  return (
    <div className="mx-auto max-w-5xl px-4 py-12">
      <h1 className="text-3xl font-bold tracking-tight">{name}</h1>
      <p className="mt-1 text-foreground/60">
        {[name !== college.name_en && college.name_en, college.nickname, college.division, college.conference, place]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {college.website_url && <ExternalLink href={college.website_url}>{t.website}</ExternalLink>}
        {college.athletics_url && <ExternalLink href={college.athletics_url}>{t.athletics}</ExternalLink>}
      </div>

      <ProgramOrder
        genders={college.programs.map((p) => p.gender)}
        labels={{ male: dict.colleges.men, female: dict.colleges.women }}
      >
        {college.programs.map((program) => (
          <ProgramSection key={program.gender} lang={lang} program={program} names={names} />
        ))}
      </ProgramOrder>

      {collected && <p className="mt-10 text-xs text-foreground/50">{t.source(formatDate(lang, collected))}</p>}
    </div>
  );
}

function ProgramSection({
  lang,
  program,
  names,
}: {
  lang: Locale;
  program: Program;
  names: Record<string, string>;
}) {
  const dict = getDictionary(lang);
  const t = dict.college;
  const summary = rosterSummary(program);
  const links = [
    [program.golf_url, t.golfPage],
    [program.roster_url, t.rosterPage],
    [program.coaches_url, t.coachesPage],
  ] as const;
  const rankings = [...program.rankings].sort((a, b) => b.as_of.localeCompare(a.as_of));
  const alumniYears = program.alumni_pros.some((a) => a.final_college_year != null);
  const majors = program.roster.some((p) => p.major);
  const formerMajors = program.former_players.some((p) => p.major);

  return (
    <section data-gender={program.gender} className="mt-12 border-t border-black/10 pt-8 dark:border-white/10">
      <h2 className="text-2xl font-semibold">{t.program[program.gender]}</h2>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {links.map(([href, label]) => href && <ExternalLink key={label} href={href}>{label}</ExternalLink>)}
        {socials.map(([key, label]) => {
          const href = program[key];
          return href && <ExternalLink key={key} href={href}>{label}</ExternalLink>;
        })}
      </div>

      {program.roster.length === 0 && program.coaches.length === 0 && (
        <p className="mt-4 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
          {t.notCollected}
        </p>
      )}

      {rankings.length > 0 && (
        <div className="mt-6">
          <h3 className="font-semibold">{t.rankings}</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {rankings.map((r) => (
              <li key={`${r.source}|${r.as_of}`}>
                <span className="mr-2 text-lg font-semibold tabular-nums">#{r.rank}</span>
                {r.source_url ? <ExternalLink href={r.source_url}>{r.source}</ExternalLink> : r.source}
                <span className="ml-2 text-foreground/50">
                  {t.season(rankingSeason(r))} · {formatDate(lang, r.as_of)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-8">
        <h3 className="font-semibold">{t.coaches}</h3>
        {program.coaches.length === 0 ? (
          <p className="mt-2 text-sm text-foreground/60">{t.noCoaches}</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-black/10 text-left text-foreground/60 dark:border-white/10">
                <tr>
                  <th className={th}>{t.name}</th>
                  <th className={th}>{t.position}</th>
                  <th className={th}>{t.email}</th>
                  <th className={th}>{t.phone}</th>
                </tr>
              </thead>
              <tbody>
                {program.coaches.map((c) => (
                  <tr key={c.name} className="border-b border-black/5 dark:border-white/5">
                    <td className={`${td} font-medium`}>
                      <PersonLink href={c.profile_url ?? program.coaches_url ?? c.source_url}>{c.name}</PersonLink>
                    </td>
                    <td className={`${td} text-foreground/70`}>{c.title ?? "—"}</td>
                    <td className={td}>
                      {c.email ? (
                        <a href={`mailto:${c.email}`} className={link}>
                          {c.email}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      {c.phone ? (
                        <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} className={link}>
                          {c.phone}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-8">
        <h3 className="font-semibold">{t.roster(program.roster_season)}</h3>
        {program.roster.length === 0 ? (
          <p className="mt-2 text-sm text-foreground/60">{t.noRoster}</p>
        ) : (
          <>
            <dl className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-9">
              <Stat label={t.total} value={summary.total} />
              {CLASS_YEARS.map((c) => (
                <Stat key={c} label={t.classes[c]} value={summary.byClass[c]} />
              ))}
              <Stat label={t.international} value={summary.international} />
              <Stat label={t.japanese} value={summary.japanese.length} />
              <Stat label={t.japaneseSince2016} value={focusPlayersSince2016(program)} />
            </dl>
            <InternationalBlock lang={lang} program={program} />
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-black/10 text-left text-foreground/60 dark:border-white/10">
                  <tr>
                    <th className={th}>{t.player}</th>
                    <th className={th}>{t.class}</th>
                    <th className={th}>{t.hometown}</th>
                    <th className={th}>{t.previousSchool}</th>
                    {majors && <th className={th}>{t.major}</th>}
                  </tr>
                </thead>
                <tbody>
                  {[...program.roster]
                    .sort(
                      (a, b) =>
                        CLASS_YEARS.indexOf(a.class_year ?? "GR") - CLASS_YEARS.indexOf(b.class_year ?? "GR") ||
                        a.name.localeCompare(b.name, "en"),
                    )
                    .map((p) => (
                      <tr
                        key={p.name}
                        className={`border-b border-black/5 dark:border-white/5 ${p.country === "JP" ? "bg-red-500/5" : ""}`}
                      >
                        <td className={`${td} font-medium`}>
                          <PersonLink href={p.profile_url ?? program.roster_url ?? program.roster_source_url}>
                            {p.name}
                          </PersonLink>
                        </td>
                        <td className={td}>
                          {p.class_year ? t.classes[p.class_year] : "—"}
                          {p.redshirt && " (RS)"}
                        </td>
                        <td className={`${td} text-foreground/70`}>{p.hometown ?? "—"}</td>
                        <td className={`${td} text-foreground/70`}>{p.previous_school ?? "—"}</td>
                        {majors && <td className={`${td} text-foreground/70`}>{p.major ?? "—"}</td>}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <div className="mt-8">
        <h3 className="font-semibold">{t.alumni}</h3>
        {program.alumni_pros.length === 0 ? (
          <p className="mt-2 text-sm text-foreground/60">{t.noAlumni}</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-black/10 text-left text-foreground/60 dark:border-white/10">
                <tr>
                  <th className={th}>{t.name}</th>
                  <th className={th}>{t.tourProfiles}</th>
                  {alumniYears && <th className={thNum}>{t.lastYear}</th>}
                </tr>
              </thead>
              <tbody>
                {program.alumni_pros.map((a) => (
                  <tr key={a.name} className="border-b border-black/5 dark:border-white/5">
                    <td className={`${td} font-medium`}>
                      {a.source_url ? <ExternalLink href={a.source_url}>{a.name}</ExternalLink> : a.name}
                    </td>
                    <td className={td}>
                      {a.tour_links.length > 0 ? (
                        <TourLinks links={a.tour_links} />
                      ) : (
                        <span className="text-foreground/70">{a.tours.join(", ") || "—"}</span>
                      )}
                    </td>
                    {alumniYears && (
                      <td className={`${td} text-right tabular-nums`}>{a.final_college_year ?? "—"}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-8">
        <h3 className="font-semibold">{t.formerPlayers}</h3>
        {program.former_players.length === 0 ? (
          <p className="mt-2 text-sm text-foreground/60">{t.noFormer}</p>
        ) : (
          <>
            <p className="mt-1 text-xs text-foreground/60">{t.formerNote}</p>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-black/10 text-left text-foreground/60 dark:border-white/10">
                  <tr>
                    <th className={th}>{t.player}</th>
                    <th className={th}>{t.seasons}</th>
                    {formerMajors && <th className={th}>{t.major}</th>}
                    <th className={th}>{t.hometown}</th>
                    <th className={th}>{t.afterCollege}</th>
                  </tr>
                </thead>
                <tbody>
                  {program.former_players.map((p) => (
                    <tr
                      key={p.name}
                      className={`border-b border-black/5 align-top dark:border-white/5 ${p.country === "JP" ? "bg-red-500/5" : ""}`}
                    >
                      <td className={`${td} font-medium`}>
                        <PersonLink href={p.profile_url ?? p.source_url}>{p.name}</PersonLink>
                      </td>
                      <td className={`${td} whitespace-nowrap tabular-nums`}>{seasonSpan(p.seasons)}</td>
                      {formerMajors && <td className={`${td} text-foreground/70`}>{p.major ?? "—"}</td>}
                      <td className={`${td} text-foreground/70`}>{p.hometown ?? "—"}</td>
                      <td className={td}>
                        <div className="text-foreground/70">
                          {p.career_status === "transferred" && p.transferred_to ? (
                            <Link href={`/${lang}/college/?id=${p.transferred_to}`} className={link}>
                              {t.transferredTo(names[p.transferred_to] ?? p.transferred_to)}
                            </Link>
                          ) : (
                            t.career[p.career_status]
                          )}
                        </div>
                        {p.tour_links.length > 0 && (
                          <div className="mt-1">
                            <TourLinks links={p.tour_links} />
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {program.past_coaches.length > 0 && (
        <div className="mt-8">
          <h3 className="font-semibold">{t.pastCoaches}</h3>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-black/10 text-left text-foreground/60 dark:border-white/10">
                <tr>
                  <th className={th}>{t.name}</th>
                  <th className={th}>{t.position}</th>
                  <th className={th}>{t.seasons}</th>
                </tr>
              </thead>
              <tbody>
                {program.past_coaches.map((c) => (
                  <tr key={c.name} className="border-b border-black/5 dark:border-white/5">
                    <td className={`${td} font-medium`}>
                      <PersonLink href={c.profile_url ?? c.source_url}>{c.name}</PersonLink>
                    </td>
                    <td className={`${td} text-foreground/70`}>{c.title ?? "—"}</td>
                    <td className={`${td} whitespace-nowrap tabular-nums`}>{seasonSpan(c.seasons)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

const INTL_SOURCE_URL = "https://www.espn.com/college-sports/story/_/id/50820581/protect-college-sports-act-explained";

function InternationalBlock({ lang, program }: { lang: Locale; program: Program }) {
  const t = getDictionary(lang).college.intl;
  const s = internationalSummary(program);
  const names = new Intl.DisplayNames([lang], { type: "region" });
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  return (
    <div data-international className="mt-6 rounded-md border border-black/10 p-4 dark:border-white/10">
      <h4 className="font-semibold">{t.title}</h4>
      <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-foreground/60">{t.share}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{s.share == null ? "—" : pct(s.share)}</dd>
          <dd className="text-xs text-foreground/60">{t.players(s.international, s.total)}</dd>
        </div>
        <div>
          <dt className="text-xs text-foreground/60">{t.cap(INTERNATIONAL_CAP.fromSeason)}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{t.capValue(s.cap, s.total)}</dd>
          <dd className={`text-xs ${s.overCap ? "font-medium text-red-600 dark:text-red-400" : "text-foreground/60"}`}>
            {s.overCap ? t.over(s.overCap) : t.within}
          </dd>
        </div>
      </dl>
      {s.byCountry.length === 0 ? (
        <p className="mt-3 text-sm text-foreground/60">{t.none}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-black/10 text-left text-foreground/60 dark:border-white/10">
              <tr>
                <th className={th}>{t.byCountry}</th>
                <th className={thNum}>{t.count}</th>
                <th className={thNum}>{t.ofRoster}</th>
              </tr>
            </thead>
            <tbody>
              {s.byCountry.map((c) => (
                <tr key={c.country} className="border-b border-black/5 dark:border-white/5">
                  <td className={td}>{names.of(c.country) ?? c.country}</td>
                  <td className={`${td} text-right tabular-nums`}>{c.count}</td>
                  <td className={`${td} text-right tabular-nums`}>{pct(c.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {s.unknown > 0 && <p className="mt-3 text-xs text-foreground/60">{t.unknown(s.unknown)}</p>}
      <p className="mt-3 text-xs text-foreground/50">
        {t.note}{" "}
        <ExternalLink href={INTL_SOURCE_URL}>{t.source}</ExternalLink>
      </p>
    </div>
  );
}
