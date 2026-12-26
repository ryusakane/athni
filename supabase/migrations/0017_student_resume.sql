-- The student's one-page English resume for college coaches (/[lang]/account/resume/):
-- several videos (swing from two angles, short game, on-course), an English introduction,
-- the email coaches should write to, and the school name in English. Stats on the resume
-- are computed in the browser from the results staff approved (player_claims), so they need
-- no columns here.

alter table student_profiles
  add column intro_en text check (char_length(intro_en) <= 2500),
  add column contact_email text check (contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column school_name_en text;

comment on column student_profiles.video_url is
  'Replaced by student_videos (0017_student_resume.sql); kept for old rows, no longer written.';

create table student_videos (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references student_profiles (user_id) on delete cascade,
  kind text not null
    check (kind in ('swing_face_on', 'swing_down_the_line', 'short_game', 'putting', 'on_course', 'highlight', 'other')),
  url text not null check (url ~ '^https://'),
  note text check (char_length(note) <= 200),
  recorded_on date,
  created_at timestamptz not null default now()
);

create index student_videos_student on student_videos (student_id);

alter table student_videos enable row level security;

create policy "student or parent read" on student_videos for select
  using (student_id = auth.uid() or private.is_guardian_of(student_id));
create policy "student or parent insert" on student_videos for insert
  with check (student_id = auth.uid() or private.is_guardian_of(student_id));
create policy "student or parent update" on student_videos for update
  using (student_id = auth.uid() or private.is_guardian_of(student_id));
create policy "student or parent delete" on student_videos for delete
  using (student_id = auth.uid() or private.is_guardian_of(student_id));
create policy "verified coaches read shown students" on student_videos for select
  using (
    private.is_verified_coach()
    and exists (select 1 from student_profiles s where s.user_id = student_videos.student_id and s.visible_to_coaches)
  );

-- The one link saved before this migration becomes the first video.
insert into student_videos (student_id, kind, url)
select user_id, 'highlight', video_url
from student_profiles
where video_url ~ '^https://';
