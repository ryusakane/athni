import type { ClassYear, Program, Ranking } from "./types";

// Pure helpers shared by the list page (build time) and the college page (browser).

export const CLASS_YEARS: ClassYear[] = ["FR", "SO", "JR", "SR", "GR"];

/** The most recent ranking, preferring the official one (Clippd Scoreboard) when two share a date. */
export function latestRanking(program: Program | undefined): Ranking | null {
  if (!program?.rankings.length) return null;
  return [...program.rankings].sort(
    (a, b) =>
      b.as_of.localeCompare(a.as_of) ||
      Number(b.source.includes("Scoreboard")) - Number(a.source.includes("Scoreboard")),
  )[0];
}

/**
 * The college season a ranking belongs to. Seasons run fall to spring and span two calendar
 * years, so a ranking dated from July onward opens a new season: 2026-08-31 → "2026–27",
 * 2026-05-27 → "2025–26".
 */
export function rankingSeason(ranking: Ranking): string {
  const year = Number(ranking.as_of.slice(0, 4));
  const start = Number(ranking.as_of.slice(5, 7)) >= 7 ? year : year - 1;
  return `${start}–${String(start + 1).slice(-2)}`;
}

/**
 * The one country whose players the site counts (players_by_country keeps every country as data).
 * Japan for now; later this follows the viewer's own country.
 */
export const FOCUS_COUNTRY = "JP";

/** Players from FOCUS_COUNTRY on the team since 2016-17, current roster included. */
export function focusPlayersSince2016(program: Program) {
  return program.players_by_country[FOCUS_COUNTRY] ?? 0;
}

/**
 * Hometowns that count as domestic: the US and its territories, whose people are US citizens or nationals.
 * Roster data gives a hometown country, not citizenship, so this is an estimate of who counts as international.
 */
const DOMESTIC = new Set(["US", "PR", "GU", "VI", "AS", "MP", "UM"]);

/**
 * Proposed federal cap (Protect College Sports Act): from the 2029–30 academic year at most 20% of a
 * varsity team's official roster may be international athletes, and a team with fewer than 10 athletes
 * may have at most one.
 */
export const INTERNATIONAL_CAP = { share: 0.2, smallTeam: 10, smallTeamMax: 1, fromSeason: "2029–30" } as const;

/** The most international players a roster of this size could have under the proposed cap. */
export function internationalCapFor(total: number) {
  return total < INTERNATIONAL_CAP.smallTeam
    ? INTERNATIONAL_CAP.smallTeamMax
    : Math.floor(total * INTERNATIONAL_CAP.share);
}

/**
 * The current roster's international players: their share of the roster, a breakdown by home country
 * (most first, every country), and how the team compares with the proposed 20% cap.
 * Players with no known hometown country are counted in the roster but in neither group.
 */
export function internationalSummary(program: Program) {
  const total = program.roster.length;
  const counts = new Map<string, number>();
  let unknown = 0;
  for (const p of program.roster) {
    if (!p.country) unknown++;
    else if (!DOMESTIC.has(p.country)) counts.set(p.country, (counts.get(p.country) ?? 0) + 1);
  }
  const byCountry = [...counts.entries()]
    .map(([country, count]) => ({ country, count, share: total ? count / total : 0 }))
    .sort((a, b) => b.count - a.count || a.country.localeCompare(b.country));
  const international = byCountry.reduce((n, c) => n + c.count, 0);
  const cap = internationalCapFor(total);
  return {
    total,
    international,
    unknown,
    share: total ? international / total : null,
    byCountry,
    cap,
    overCap: Math.max(0, international - cap),
  };
}

export function rosterSummary(program: Program) {
  const byClass = Object.fromEntries(CLASS_YEARS.map((c) => [c, 0])) as Record<ClassYear, number>;
  for (const player of program.roster) if (player.class_year) byClass[player.class_year]++;
  return {
    total: program.roster.length,
    byClass,
    international: program.roster.filter((p) => p.country && !DOMESTIC.has(p.country)).length,
    japanese: program.roster.filter((p) => p.country === FOCUS_COUNTRY),
  };
}
