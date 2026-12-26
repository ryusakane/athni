import type {
  Course,
  CourseTee,
  Dataset,
  Player,
  Round,
  School,
  Tournament,
  TournamentResult,
} from "./types";

// Joins over a Dataset, done in memory. Used at build time over the whole dataset (queries.ts)
// and in the browser over the few rows one player or tournament page needs (browse.ts).

const mean = (values: number[]) =>
  values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;

const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((row) => [row.id, row]));

const groupBy = <T, K>(rows: T[], key: (row: T) => K) => {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return groups;
};

export type Indexes = ReturnType<typeof indexDataset>;

export function indexDataset(data: Dataset) {
  return {
    data,
    schools: byId(data.schools),
    players: byId(data.players),
    courses: byId(data.courses),
    tees: byId(data.course_tees),
    tournaments: byId(data.tournaments),
    resultsByPlayer: groupBy(data.tournament_results, (r) => r.player_id),
    resultsByTournament: groupBy(data.tournament_results, (r) => r.tournament_id),
    roundsByResult: groupBy(data.rounds, (r) => r.result_id),
    rankingsByPlayer: groupBy(data.player_rankings ?? [], (r) => r.player_id),
  };
}

export type PlayerStats = {
  events: number;
  wins: number;
  topTens: number;
  bestFinish: TournamentResult | null;
  /** Mean of 18-hole rounds only; 9-hole rounds would skew it. */
  scoringAverage: number | null;
  rounds18: number;
  lowRound: number | null;
  /** Mean WHS score differential over rounds whose tee has a rating and slope. */
  averageDifferential: number | null;
  ratedRounds: number;
};

/** Stats count published results only; self-reported rows are listed but not counted. */
function playerStats(allResults: TournamentResult[], allRounds: Round[]): PlayerStats {
  const results = allResults.filter((r) => r.source !== "self_reported");
  const counted = new Set(results.map((r) => r.id));
  const rounds = allRounds.filter((r) => counted.has(r.result_id));
  const finished = results.filter((r) => r.status === "finished" && r.position != null);
  const bestFinish =
    finished.toSorted((a, b) => a.position! - b.position! || Number(a.tied) - Number(b.tied))[0] ??
    null;
  const scores18 = rounds.filter((r) => r.holes === 18 && r.score != null).map((r) => r.score!);
  const differentials = rounds
    .filter((r) => r.score_differential != null)
    .map((r) => r.score_differential!);
  return {
    events: results.length,
    wins: finished.filter((r) => r.position === 1).length,
    topTens: finished.filter((r) => r.position! <= 10).length,
    bestFinish,
    scoringAverage: mean(scores18),
    rounds18: scores18.length,
    lowRound: scores18.length ? Math.min(...scores18) : null,
    averageDifferential: mean(differentials),
    ratedRounds: differentials.length,
  };
}

export type PlayerSummary = {
  player: Player;
  school: School | null;
  stats: PlayerStats;
};

export function listPlayers(ix: Indexes): PlayerSummary[] {
  return ix.data.players.map((player) => {
    const results = ix.resultsByPlayer.get(player.id) ?? [];
    const rounds = results.flatMap((r) => ix.roundsByResult.get(r.id) ?? []);
    return {
      player,
      school: player.school_id ? (ix.schools.get(player.school_id) ?? null) : null,
      stats: playerStats(results, rounds),
    };
  });
}

export type RoundDetail = Round & { tee: CourseTee | null };

export type PlayerResult = {
  result: TournamentResult;
  tournament: Tournament;
  course: Course | null;
  rounds: RoundDetail[];
};

export function getPlayer(ix: Indexes, id: string) {
  const player = ix.players.get(id);
  if (!player) return null;
  const results = ix.resultsByPlayer.get(id) ?? [];
  const history: PlayerResult[] = results
    .map((result) => {
      const tournament = ix.tournaments.get(result.tournament_id)!;
      return {
        result,
        tournament,
        course: tournament.course_id ? (ix.courses.get(tournament.course_id) ?? null) : null,
        rounds: (ix.roundsByResult.get(result.id) ?? [])
          .toSorted((a, b) => a.round_number - b.round_number)
          .map((round) => ({
            ...round,
            tee: round.course_tee_id ? (ix.tees.get(round.course_tee_id) ?? null) : null,
          })),
      };
    })
    .toSorted((a, b) => b.tournament.start_date.localeCompare(a.tournament.start_date));
  return {
    player,
    school: player.school_id ? (ix.schools.get(player.school_id) ?? null) : null,
    stats: playerStats(
      results,
      history.flatMap((h) => h.rounds),
    ),
    history,
    rankings: (ix.rankingsByPlayer.get(id) ?? []).toSorted(
      (a, b) => a.system.localeCompare(b.system) || b.as_of.localeCompare(a.as_of),
    ),
  };
}

export type TournamentSummary = {
  tournament: Tournament;
  course: Course | null;
  winners: Player[];
};

export function listTournaments(ix: Indexes): TournamentSummary[] {
  // Tournaments known only from players' own records or profiles (field size unknown) are reached from
  // those players' pages, not listed: they hold a few players' rows, not the results.
  return ix.data.tournaments
    .filter((tournament) => tournament.field_size != null)
    .map((tournament) => ({
      tournament,
      course: tournament.course_id ? (ix.courses.get(tournament.course_id) ?? null) : null,
      winners: (ix.resultsByTournament.get(tournament.id) ?? [])
        .filter((r) => r.status === "finished" && r.position === 1)
        .map((r) => ix.players.get(r.player_id)!),
    }))
    .toSorted(
      (a, b) =>
        b.tournament.start_date.localeCompare(a.tournament.start_date) ||
        (a.tournament.name_en ?? "").localeCompare(b.tournament.name_en ?? ""),
    );
}

const statusOrder = { finished: 0, cut: 1, wd: 2, dq: 3 } as const;

export type LeaderboardRow = {
  result: TournamentResult;
  player: Player;
  school: School | null;
  rounds: Round[];
};

export type RoundConditions = {
  roundNumber: number;
  playedOn: string | null;
  holes: number;
  weather: string | null;
  weatherEn: string | null;
  temperatureC: number | null;
  windSpeedMs: number | null;
  precipitationMm: number | null;
  averageScore: number | null;
};

export function getTournament(ix: Indexes, id: string) {
  const tournament = ix.tournaments.get(id);
  if (!tournament) return null;

  const leaderboard: LeaderboardRow[] = (ix.resultsByTournament.get(id) ?? [])
    .map((result) => {
      const player = ix.players.get(result.player_id)!;
      return {
        result,
        player,
        school: player.school_id ? (ix.schools.get(player.school_id) ?? null) : null,
        rounds: (ix.roundsByResult.get(result.id) ?? []).toSorted(
          (a, b) => a.round_number - b.round_number,
        ),
      };
    })
    .toSorted(
      (a, b) =>
        statusOrder[a.result.status] - statusOrder[b.result.status] ||
        (a.result.position ?? Infinity) - (b.result.position ?? Infinity) ||
        (a.result.total_score ?? Infinity) - (b.result.total_score ?? Infinity) ||
        (a.player.name_en ?? "").localeCompare(b.player.name_en ?? ""),
    );

  const allRounds = leaderboard.flatMap((row) => row.rounds);
  const roundNumbers = [...new Set(allRounds.map((r) => r.round_number))].toSorted((a, b) => a - b);
  const conditions: RoundConditions[] = roundNumbers.map((n) => {
    const rounds = allRounds.filter((r) => r.round_number === n);
    const first = rounds.find((r) => r.played_on) ?? rounds[0];
    const scores = rounds.filter((r) => r.score != null).map((r) => r.score!);
    return {
      roundNumber: n,
      playedOn: first.played_on,
      holes: first.holes,
      weather: first.weather,
      weatherEn: first.weather_en,
      temperatureC: first.temperature_c,
      windSpeedMs: first.wind_speed_ms,
      precipitationMm: first.precipitation_mm,
      averageScore: mean(scores),
    };
  });

  const teeIds = new Set(allRounds.map((r) => r.course_tee_id).filter((t) => t != null));
  const tees = [...teeIds].map((teeId) => ix.tees.get(teeId)).filter((t) => t != null);
  // When no round is tied to a tee, the course's published tees for this field are shown as reference.
  const publishedTees =
    tees.length === 0 && tournament.course_id
      ? [...ix.tees.values()]
          .filter(
            (t) =>
              t.course_id === tournament.course_id &&
              (tournament.gender == null ||
                tournament.gender === "mixed" ||
                t.gender === tournament.gender),
          )
          .sort((a, b) => (b.yardage ?? 0) - (a.yardage ?? 0))
      : [];

  return {
    tournament,
    course: tournament.course_id ? (ix.courses.get(tournament.course_id) ?? null) : null,
    tees,
    publishedTees,
    leaderboard,
    roundNumbers,
    conditions,
  };
}

/** PostgREST returns numeric columns as strings. */
export function normalizeNumbers(data: Dataset): Dataset {
  for (const tee of data.course_tees) {
    tee.course_rating = tee.course_rating == null ? null : Number(tee.course_rating);
  }
  for (const result of data.tournament_results) {
    result.rank_percentile =
      result.rank_percentile == null ? null : Number(result.rank_percentile);
  }
  for (const ranking of data.player_rankings ?? []) {
    ranking.points = ranking.points == null ? null : Number(ranking.points);
  }
  for (const round of data.rounds) {
    for (const col of [
      "score_differential",
      "temperature_c",
      "wind_speed_ms",
      "precipitation_mm",
    ] as const) {
      round[col] = round[col] == null ? null : Number(round[col]);
    }
  }
  return data;
}
