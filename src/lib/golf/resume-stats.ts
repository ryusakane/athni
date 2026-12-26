// Stats for a student's resume, computed from the tournament results staff linked to the
// student (approved player_claims), minus any the student removed (student_hidden_results).
// Self-reported rows are listed by the player page but never counted here, as in views.ts.

export type ResumeRound = {
  round_number: number;
  holes: number;
  score: number | null;
  score_differential: number | null;
  course_tees: { par: number | null; course_rating: number | null; slope_rating: number | null } | null;
};

export type ResumeResult = {
  id: string;
  player_id: string;
  position: number | null;
  tied: boolean;
  total_score: number | null;
  to_par: number | null;
  status: "finished" | "cut" | "wd" | "dq";
  source: "public" | "self_reported";
  note: string | null;
  tournaments: {
    id: string;
    name_ja: string;
    name_en: string | null;
    start_date: string;
    date_precision: "day" | "month" | "year";
    level: string | null;
    field_size: number | null;
    courses: { name_ja: string; name_en: string | null } | null;
  } | null;
  rounds: ResumeRound[];
};

export const resumeResultSelect =
  "id, player_id, position, tied, total_score, to_par, status, source, note, " +
  "tournaments(id, name_ja, name_en, start_date, date_precision, level, field_size, courses(name_ja, name_en)), " +
  "rounds(round_number, holes, score, score_differential, course_tees(par, course_rating, slope_rating))";

export type ResumeStats = {
  events: number;
  wins: number;
  topTens: number;
  /** 18-hole rounds with a score. */
  rounds: number;
  scoringAverage: number | null;
  /** Same, over the 12 months before `asOf`. */
  recentAverage: number | null;
  recentRounds: number;
  lowRound: number | null;
  /** Mean of score − course rating over rounds whose tee has a course rating. */
  toCourseRating: number | null;
  ratedRounds: number;
  /** Mean WHS score differential, (113 / slope) × (score − course rating). */
  differential: number | null;
  slopedRounds: number;
  /** Mean of score − par over rounds whose par is known. */
  toPar: number | null;
  firstDate: string | null;
  lastDate: string | null;
};

const mean = (values: number[]) =>
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;

export const round1 = (value: number | null) => (value == null ? null : Math.round(value * 10) / 10);

/** Results that count: published (not self-reported), with the tournament row present. */
export function countedResults(results: ResumeResult[]) {
  return results.filter((r) => r.source !== "self_reported" && r.tournaments);
}

export function resumeStats(results: ResumeResult[], asOf = new Date()): ResumeStats {
  const counted = countedResults(results);
  const finished = counted.filter((r) => r.status === "finished" && r.position != null);
  const yearAgo = new Date(asOf);
  yearAgo.setFullYear(yearAgo.getFullYear() - 1);
  const cutoff = yearAgo.toISOString().slice(0, 10);

  const rounds = counted.flatMap((r) =>
    r.rounds
      .filter((round) => round.holes === 18 && round.score != null)
      .map((round) => ({ ...round, date: r.tournaments!.start_date })),
  );
  const scores = rounds.map((r) => r.score!);
  const recent = rounds.filter((r) => r.date >= cutoff).map((r) => r.score!);
  const rated = rounds.filter((r) => r.course_tees?.course_rating != null);
  const differentials = rated
    .map((r) => {
      if (r.score_differential != null) return Number(r.score_differential);
      const slope = r.course_tees!.slope_rating;
      return slope ? (113 / slope) * (r.score! - Number(r.course_tees!.course_rating)) : null;
    })
    .filter((d): d is number => d != null);
  const withPar = rounds.filter((r) => r.course_tees?.par != null);
  const dates = counted.map((r) => r.tournaments!.start_date).sort();

  return {
    events: counted.length,
    wins: finished.filter((r) => r.position === 1).length,
    topTens: finished.filter((r) => r.position! <= 10).length,
    rounds: scores.length,
    scoringAverage: mean(scores),
    recentAverage: mean(recent),
    recentRounds: recent.length,
    lowRound: scores.length ? Math.min(...scores) : null,
    toCourseRating: mean(rated.map((r) => r.score! - Number(r.course_tees!.course_rating))),
    ratedRounds: rated.length,
    differential: mean(differentials),
    slopedRounds: differentials.length,
    toPar: mean(withPar.map((r) => r.score! - r.course_tees!.par!)),
    firstDate: dates[0] ?? null,
    lastDate: dates.at(-1) ?? null,
  };
}

/**
 * The results to list on a one-page resume: best finishes first (wins, then by place and
 * by share of the field), then most recent. Non-finishes and unplaced rows go last.
 */
export function topResults(results: ResumeResult[], limit: number) {
  const score = (r: ResumeResult) => {
    if (r.status !== "finished" || r.position == null) return Number.POSITIVE_INFINITY;
    const field = r.tournaments?.field_size;
    // Share of the field when known, so T5 of 120 ranks above T5 of 20.
    return field ? r.position / field : r.position / 30;
  };
  // Coaches read English, so tournaments with an English name come first at equal merit.
  const english = (r: ResumeResult) => (r.tournaments?.name_en ? 0 : 1);
  const ranked = countedResults(results).toSorted(
    (a, b) =>
      score(a) - score(b) ||
      (b.tournaments?.start_date ?? "").localeCompare(a.tournaments?.start_date ?? ""),
  );
  const named = ranked.filter((r) => english(r) === 0);
  return (named.length >= limit ? named : [...named, ...ranked.filter((r) => english(r) === 1)]).slice(0, limit);
}

/** "won", "finished 2nd", "finished T5" for a sentence. */
export function finishPhrase(r: Pick<ResumeResult, "position" | "tied">) {
  if (r.position == null) return null;
  if (r.position === 1 && !r.tied) return "won";
  const n = r.position;
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `finished ${r.tied ? "T" : ""}${n}${suffix}`;
}
