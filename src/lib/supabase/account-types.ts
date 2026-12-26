// Row shapes of the account tables (supabase/migrations/0004_accounts.sql, 0006_name_kana.sql,
// 0007_identity_checks.sql, 0008_student_recruiting_fields.sql, 0011_identity_match.sql).

// admin: AthNi staff (0021_admin_review.sql); chosen at signup only by emails on the staff list.
export type Role = "student" | "parent" | "coach" | "hs_coach" | "admin";

export type Profile = {
  id: string;
  role: Role;
  display_name: string;
  name_kana: string | null;
  locale: "en" | "ja";
};

export type Division = "d1" | "d2" | "d3" | "naia" | "njcaa";
export type NcaaStatus = "not_registered" | "registered" | "certified";

export type StudentProfile = {
  user_id: string;
  name_ja: string | null;
  name_en: string | null;
  name_kana: string | null;
  birth_date: string | null;
  graduation_year: number | null;
  gender: "male" | "female" | null;
  school_name: string | null;
  prefecture: string | null;
  bio: string | null;
  gpa_jp: number | null;
  gpa_us: number | null;
  intended_major: string | null;
  ncaa_eligibility_id: string | null;
  handicap: number | null;
  video_url: string | null;
  // Added in 0008_student_recruiting_fields.sql
  family_name_ja: string | null;
  given_name_ja: string | null;
  family_name_kana: string | null;
  given_name_kana: string | null;
  family_name_en: string | null;
  given_name_en: string | null;
  hometown: string | null;
  height_cm: number | null;
  handedness: "right" | "left" | null;
  class_rank: number | null;
  class_size: number | null;
  ncaa_status: NcaaStatus | null;
  entry_year: number | null;
  target_divisions: Division[];
  scoring_average: number | null;
  scoring_rounds: number | null;
  best_18: number | null;
  best_18_event: string | null;
  driving_distance_yd: number | null;
  wagr_rank: number | null;
  home_course: string | null;
  ranking_url: string | null;
  coach_name: string | null;
  coach_contact: string | null;
  parent_invite_code: string;
  visible_to_coaches: boolean;
  // Added in 0011_identity_match.sql: ISO 3166-1 alpha-2, e.g. "JP"
  country: string | null;
  // Added in 0017_student_resume.sql
  intro_en: string | null;
  contact_email: string | null;
  school_name_en: string | null;
};

export type VideoKind =
  | "swing_face_on"
  | "swing_down_the_line"
  | "short_game"
  | "putting"
  | "on_course"
  | "highlight"
  | "other";

// One video link on the student's profile and resume (0017_student_resume.sql).
export type StudentVideo = {
  id: string;
  student_id: string;
  kind: VideoKind;
  url: string;
  note: string | null;
  recorded_on: string | null;
  created_at: string;
};

// Street address, readable by the student and linked parents only (0011_identity_match.sql).
export type StudentAddress = {
  student_id: string;
  postal_code: string | null;
  address_line: string | null;
};

// A results record that may be the student: a row of player_matches() (0011_identity_match.sql).
export type PlayerMatch = {
  player_id: string;
  name_ja: string;
  name_en: string | null;
  gender: "male" | "female";
  graduation_year: number | null;
  prefecture: string | null;
  school_ja: string | null;
  school_en: string | null;
  result_count: number;
  last_tournament_ja: string | null;
  last_tournament_en: string | null;
  last_date: string | null;
  prefecture_match: boolean;
  school_match: boolean;
};

export type CoachProfile = {
  user_id: string;
  college_name: string | null;
  title: string | null;
  verification_status: "pending" | "verified" | "rejected";
  verification_method: "staff_list" | "staff_review" | "team_invite" | null;
  invited_by: string | null;
};

export type TeamInvite = {
  id: string;
  email: string;
  accepted_by: string | null;
};

export type TestName = "toefl_ibt" | "ielts" | "duolingo" | "eiken" | "toeic" | "sat" | "act";

export type TestScore = {
  id: string;
  student_id: string;
  test: TestName;
  score: string;
  taken_on: string | null;
};

export type PlayerClaim = {
  id: string;
  student_id: string;
  player_id: string;
  evidence_url: string | null;
  source: "manual" | "profile_match";
  status: "pending" | "approved" | "rejected";
  reviewer_note: string | null;
};

export type ResultRequest = {
  id: string;
  student_id: string;
  tournament_name: string;
  start_date: string | null;
  position: string | null;
  scores: string | null;
  status: "pending" | "added" | "rejected";
  reviewer_note: string | null;
};

export type TargetStatus = "interested" | "contacted" | "applied" | "offer" | "committed" | "dropped";

export type TargetCollege = {
  id: string;
  student_id: string;
  college_name: string;
  status: TargetStatus;
  note: string | null;
};

export type DocumentKind =
  | "transcript"
  | "graduation"
  | "translation"
  | "test_report"
  | "offer"
  | "i20"
  | "visa"
  | "other";

// supabase/migrations/0010_student_documents.sql: the file is in Storage at storage_path.
export type StudentDocument = {
  id: string;
  student_id: string;
  kind: DocumentKind;
  test_score_id: string | null;
  file_name: string;
  storage_path: string;
  size_bytes: number | null;
  created_at: string;
};
