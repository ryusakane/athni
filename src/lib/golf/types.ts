// Row shapes of the Supabase tables (supabase/migrations). src/data/seed.json uses the same shapes.

export type Gender = "male" | "female";

export type School = {
  id: string;
  name_ja: string;
  name_en: string | null;
  prefecture: string;
};

export type Player = {
  id: string;
  school_id: string | null;
  name_ja: string;
  name_kana: string | null;
  name_en: string | null;
  gender: Gender;
  graduation_year: number | null;
  prefecture: string | null;
};

export type Course = {
  id: string;
  name_ja: string;
  name_en: string | null;
  prefecture: string | null;
  latitude: number | null;
  longitude: number | null;
};

export type CourseTee = {
  id: string;
  course_id: string;
  tee_name: string;
  gender: Gender;
  par: number;
  yardage: number | null;
  course_rating: number | null;
  slope_rating: number | null;
  /** Page the rating and slope were taken from. */
  source_url?: string | null;
  /** Internal note on how the values were checked. */
  note?: string | null;
};

export type Tournament = {
  id: string;
  name_ja: string;
  name_en: string | null;
  organizer: string | null;
  level: string | null;
  gender: Gender | "mixed" | null;
  course_id: string | null;
  start_date: string;
  /** How much of start_date is known; "year" and "month" dates are the 1st of the year or month. */
  date_precision: "day" | "month" | "year";
  end_date: string | null;
  field_size: number | null;
  winning_score: number | null;
  source_url: string | null;
};

export type ResultStatus = "finished" | "cut" | "wd" | "dq";

export type TournamentResult = {
  id: string;
  tournament_id: string;
  player_id: string;
  position: number | null;
  tied: boolean;
  total_score: number | null;
  to_par: number | null;
  rank_percentile: number | null;
  status: ResultStatus;
  /** "self_reported": no published result was found; the row comes from the player's own record. */
  source: "public" | "self_reported";
  /** Label for results that are not a stroke-play finish (e.g. "Round of 64"). */
  note: string | null;
};

export type Round = {
  id: string;
  result_id: string;
  round_number: number;
  played_on: string | null;
  course_tee_id: string | null;
  score: number | null;
  holes: number;
  score_differential: number | null;
  weather: string | null;
  weather_en: string | null;
  temperature_c: number | null;
  wind_speed_ms: number | null;
  precipitation_mm: number | null;
};

export type PlayerRanking = {
  id: string;
  player_id: string;
  /** "wagr", "jga", ... */
  system: string;
  category: string | null;
  rank: number;
  points: number | null;
  as_of: string;
  source_url: string | null;
};

export type Dataset = {
  schools: School[];
  players: Player[];
  courses: Course[];
  course_tees: CourseTee[];
  tournaments: Tournament[];
  tournament_results: TournamentResult[];
  rounds: Round[];
  player_rankings: PlayerRanking[];
};
