-- Messages between college coaches and students, coaches' profile views, and notifications
-- (in the account pages and by email). Roadmap stage 1, steps 3, 4 and 6 (2026-12-26).
--
-- Rules:
-- * A conversation is one coach and one student (private, 1:1). The student's linked
--   parents can read it. Parents do not write in it.
-- * Only a verified coach can write. A coach can start a conversation only with a student
--   who shows their profile to coaches, and can write only from June 15 after the student's
--   sophomore year (NCAA D1/D2 golf). For a student finishing high school in March or June of
--   graduation_year that day is June 15 of graduation_year - 2 (Japan: during 高2). With no
--   graduation year the coach cannot write.
-- * A student can write to any verified coach at any time. The student (or a parent) can
--   block a coach; a blocked coach cannot write in that conversation.
-- * Every message, profile view, review decision and upcoming roadmap step becomes a row in
--   notifications. A cron job (below) hands unsent rows to the Edge Function
--   send-notification-emails, which emails them through Google Workspace SMTP.

-- Conversations and messages ---------------------------------------------------------------

create table conversations (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references coach_profiles (user_id) on delete cascade,
  student_id uuid not null references student_profiles (user_id) on delete cascade,
  started_by text not null check (started_by in ('coach', 'student')),
  blocked_at timestamptz, -- set when the student or a parent blocks the coach
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (coach_id, student_id)
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations (id) on delete cascade,
  sender_id uuid not null references profiles (id) on delete cascade,
  sender_role text not null check (sender_role in ('coach', 'student')),
  body text not null check (length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index messages_conversation on messages (conversation_id, created_at);

-- How far each reader (coach, student, parent) has read a conversation.
create table conversation_reads (
  conversation_id uuid not null references conversations (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

-- Coaches' profile views: one row per coach, student and day ------------------------------

create table coach_profile_views (
  coach_id uuid not null references coach_profiles (user_id) on delete cascade,
  student_id uuid not null references student_profiles (user_id) on delete cascade,
  viewed_on date not null default current_date,
  views int not null default 1,
  last_viewed_at timestamptz not null default now(),
  primary key (coach_id, student_id, viewed_on)
);
create index coach_profile_views_student on coach_profile_views (student_id, viewed_on desc);

-- Notifications --------------------------------------------------------------------------

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  kind text not null check (kind in (
    'message', 'profile_view', 'claim_decided', 'request_decided', 'coach_verification', 'roadmap_due')),
  -- What the notification is about, e.g. {"conversation_id", "from", "college", "count"}.
  data jsonb not null default '{}'::jsonb,
  -- The student a parent's notification is about (null for the student's or coach's own).
  about_student uuid references student_profiles (user_id) on delete cascade,
  -- One notification per key (roadmap step reminders), so a reminder is never repeated.
  dedupe_key text unique,
  read_at timestamptz,
  email_status text not null default 'pending' check (email_status in ('pending', 'sending', 'sent', 'skipped', 'failed')),
  emailed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notifications_user on notifications (user_id, created_at desc);
create index notifications_pending on notifications (created_at) where email_status in ('pending', 'sending');

-- On by default: a user can turn email notifications off on the notifications page.
alter table profiles add column email_notifications boolean not null default true;

-- Helpers --------------------------------------------------------------------------------

-- The first day a coach may write to a student (NCAA D1/D2: June 15 after sophomore year).
create function private.coach_contact_from(student uuid) returns date
language sql stable security definer set search_path = public as $$
  select make_date(graduation_year - 2, 6, 15) from student_profiles where user_id = student;
$$;

create function private.in_conversation(conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from conversations c
    where c.id = conv
      and (c.coach_id = auth.uid() or c.student_id = auth.uid() or private.is_guardian_of(c.student_id))
  );
$$;

-- A student and their linked parents: who hears about what happens to the student.
create function private.student_audience(student uuid)
returns table (user_id uuid, about_student uuid)
language sql stable security definer set search_path = public as $$
  select student, null::uuid
  union all
  select parent_id, student from guardian_links where student_id = student;
$$;

-- The name, title and college coaches show under (the profile, or the published staff list).
create function private.coach_card(coach uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'coach_id', c.user_id,
    'name', coalesce(nullif(p.display_name, ''), cc.name),
    'title', coalesce(c.title, cc.title),
    'college', coalesce(nullif(c.college_name, ''), col.name_en),
    'college_ja', col.name_ja
  )
  from coach_profiles c
  join profiles p on p.id = c.user_id
  left join college_coaches cc on cc.id = c.college_coach_id
  left join college_programs cp on cp.id = cc.program_id
  left join colleges col on col.id = cp.college_id
  where c.user_id = coach;
$$;

create function private.student_name(student uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'student_id', s.user_id,
    'name', coalesce(nullif(p.display_name, ''), s.name_ja, s.name_en, ''),
    'name_en', coalesce(s.name_en, nullif(concat_ws(' ', s.given_name_en, s.family_name_en), '')),
    'graduation_year', s.graduation_year,
    'school', s.school_name
  )
  from student_profiles s join profiles p on p.id = s.user_id
  where s.user_id = student;
$$;

-- Sending ----------------------------------------------------------------------------------

-- Write a message. A coach passes the student; a student passes the coach. Returns the
-- conversation id. Raises a short code the site translates: not_verified, not_visible,
-- too_early (with the date), no_grad_year, blocked, not_allowed.
create function public.send_message(to_user uuid, body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  my_role text;
  conv conversations;
  contact_from date;
  text_body text := btrim(body);
begin
  select role into my_role from profiles where id = me;
  if text_body is null or length(text_body) = 0 or length(text_body) > 5000 then
    raise exception 'empty_or_long';
  end if;

  if my_role = 'coach' then
    if not private.is_verified_coach() then
      raise exception 'not_verified';
    end if;
    if not exists (select 1 from student_profiles where user_id = to_user) then
      raise exception 'not_allowed';
    end if;
    select * into conv from conversations where coach_id = me and student_id = to_user;
    if conv.blocked_at is not null then
      raise exception 'blocked';
    end if;
    -- A new conversation needs a student who shows their profile to coaches. A student who
    -- wrote first may be answered even if their profile is hidden.
    if conv.id is null and not exists (
      select 1 from student_profiles where user_id = to_user and visible_to_coaches
    ) then
      raise exception 'not_visible';
    end if;
    contact_from := private.coach_contact_from(to_user);
    if contact_from is null then
      raise exception 'no_grad_year';
    end if;
    if (now() at time zone 'America/New_York')::date < contact_from then
      raise exception 'too_early:%', contact_from;
    end if;
    if conv.id is null then
      insert into conversations (coach_id, student_id, started_by)
      values (me, to_user, 'coach') returning * into conv;
    end if;
  elsif my_role = 'student' then
    if not exists (
      select 1 from coach_profiles c where c.user_id = to_user and c.verification_status = 'verified'
    ) then
      raise exception 'not_allowed';
    end if;
    select * into conv from conversations where coach_id = to_user and student_id = me;
    if conv.id is null then
      insert into conversations (coach_id, student_id, started_by)
      values (to_user, me, 'student') returning * into conv;
    end if;
  else
    raise exception 'not_allowed';
  end if;

  insert into messages (conversation_id, sender_id, sender_role, body)
  values (conv.id, me, my_role, text_body);
  update conversations set last_message_at = now() where id = conv.id;
  insert into conversation_reads (conversation_id, user_id, last_read_at)
  values (conv.id, me, now())
  on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
  return conv.id;
end;
$$;

-- The student or a parent blocks (or unblocks) the coach of a conversation.
create function public.set_conversation_blocked(conv uuid, blocked boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update conversations
  set blocked_at = case when blocked then now() else null end
  where id = conv and (student_id = auth.uid() or private.is_guardian_of(student_id));
  if not found then
    raise exception 'not_allowed';
  end if;
end;
$$;

create function public.mark_conversation_read(conv uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not private.in_conversation(conv) then
    raise exception 'not_allowed';
  end if;
  insert into conversation_reads (conversation_id, user_id, last_read_at)
  values (conv, auth.uid(), now())
  on conflict (conversation_id, user_id) do update set last_read_at = excluded.last_read_at;
  update notifications set read_at = now(), updated_at = now()
  where user_id = auth.uid() and kind = 'message' and read_at is null
    and data ->> 'conversation_id' = conv::text;
end;
$$;

-- The signed-in user's conversations with the other side's name and the unread count.
-- A parent passes the student; everyone else leaves it null.
create function public.my_conversations(for_student uuid default null)
returns table (
  id uuid, coach jsonb, student jsonb, started_by text, blocked boolean,
  last_message_at timestamptz, last_body text, last_sender_role text, unread int, contact_from date
)
language sql stable security definer set search_path = public as $$
  select c.id, private.coach_card(c.coach_id), private.student_name(c.student_id), c.started_by,
    c.blocked_at is not null, c.last_message_at,
    left(m.body, 140), m.sender_role,
    (select count(*)::int from messages x
      where x.conversation_id = c.id and x.sender_id <> auth.uid()
        and x.created_at > coalesce(r.last_read_at, '-infinity')),
    private.coach_contact_from(c.student_id)
  from conversations c
  left join conversation_reads r on r.conversation_id = c.id and r.user_id = auth.uid()
  left join lateral (
    select body, sender_role from messages where conversation_id = c.id order by created_at desc limit 1
  ) m on true
  where (for_student is null and (c.coach_id = auth.uid() or c.student_id = auth.uid()))
     or (for_student is not null and c.student_id = for_student and private.is_guardian_of(for_student))
  order by c.last_message_at desc;
$$;

-- Verified coaches a student can write to, with their college. Names, titles and colleges
-- are already public on the college pages; emails are not returned.
create function public.message_coaches()
returns table (coach jsonb)
language sql stable security definer set search_path = public as $$
  select private.coach_card(c.user_id)
  from coach_profiles c
  where c.verification_status = 'verified'
    and exists (select 1 from profiles where id = auth.uid() and role in ('student', 'parent'))
  order by private.coach_card(c.user_id) ->> 'college', private.coach_card(c.user_id) ->> 'name';
$$;

-- For a coach about to write: the student's name and the first day they may write.
create function public.message_target(student uuid)
returns table (student_info jsonb, contact_from date, visible boolean, conversation_id uuid, blocked boolean)
language sql stable security definer set search_path = public as $$
  select private.student_name(s.user_id), private.coach_contact_from(s.user_id), s.visible_to_coaches,
    c.id, c.blocked_at is not null
  from student_profiles s
  left join conversations c on c.student_id = s.user_id and c.coach_id = auth.uid()
  where s.user_id = student
    and private.is_verified_coach()
    and (s.visible_to_coaches or c.id is not null);
$$;

-- Profile views ------------------------------------------------------------------------------

-- Called by the student profile/resume page when a verified coach opens it. The student
-- (and their parents) hear about it at most once a week per coach: "A coach from X viewed
-- your profile". The coach's name is not shown to the student, only the college.
create function public.record_profile_view(student uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  card jsonb;
begin
  if not private.is_verified_coach() then
    return;
  end if;
  if not exists (select 1 from student_profiles where user_id = student and visible_to_coaches)
     and not exists (select 1 from conversations where coach_id = me and student_id = student) then
    return;
  end if;
  insert into coach_profile_views (coach_id, student_id)
  values (me, student)
  on conflict (coach_id, student_id, viewed_on)
  do update set views = coach_profile_views.views + 1, last_viewed_at = now();

  if exists (
    select 1 from notifications
    where kind = 'profile_view' and data ->> 'coach_id' = me::text
      and data ->> 'student_id' = student::text and created_at > now() - interval '7 days'
  ) then
    return;
  end if;
  card := private.coach_card(me);
  insert into notifications (user_id, kind, data, about_student)
  select a.user_id, 'profile_view',
    jsonb_build_object('coach_id', me, 'student_id', student, 'college', card ->> 'college',
      'college_ja', card ->> 'college_ja', 'student', private.student_name(student) ->> 'name'),
    a.about_student
  from private.student_audience(student) a;
end;
$$;

-- Colleges whose coaches viewed the student's profile (no coach names), newest first.
create function public.my_profile_views(for_student uuid default null)
returns table (college text, college_ja text, last_viewed date, days int)
language sql stable security definer set search_path = public as $$
  select coalesce(private.coach_card(v.coach_id) ->> 'college', ''), private.coach_card(v.coach_id) ->> 'college_ja',
    max(v.viewed_on), count(*)::int
  from coach_profile_views v
  where v.student_id = coalesce(for_student, auth.uid())
    and (v.student_id = auth.uid() or private.is_guardian_of(v.student_id))
  group by 1, 2
  order by 3 desc;
$$;

-- Notifications from events --------------------------------------------------------------

-- A new message: the other side (the coach, or the student and their parents). An unread,
-- not yet emailed notification for the same conversation is counted up instead of repeated.
create function private.notify_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  conv conversations;
  sender jsonb;
  card jsonb;
  r record;
begin
  select * into conv from conversations where id = new.conversation_id;
  card := private.coach_card(conv.coach_id);
  sender := case when new.sender_role = 'coach' then card else private.student_name(conv.student_id) end;
  for r in
    select conv.coach_id as user_id, null::uuid as about_student where new.sender_role = 'student'
    union all
    select a.user_id, a.about_student from private.student_audience(conv.student_id) a
    where new.sender_role = 'coach'
    union all
    -- Parents also hear when their child writes, so they can follow the conversation.
    select g.parent_id, conv.student_id from guardian_links g
    where new.sender_role = 'student' and g.student_id = conv.student_id
  loop
    update notifications
    set data = jsonb_set(data, '{count}', to_jsonb(coalesce((data ->> 'count')::int, 1) + 1)),
        updated_at = now()
    where user_id = r.user_id and kind = 'message' and read_at is null and email_status = 'pending'
      and data ->> 'conversation_id' = conv.id::text;
    if not found then
      insert into notifications (user_id, kind, data, about_student)
      values (r.user_id, 'message', jsonb_build_object(
        'conversation_id', conv.id, 'sender_role', new.sender_role,
        'from', sender ->> 'name', 'college', card ->> 'college', 'college_ja', card ->> 'college_ja',
        'student', private.student_name(conv.student_id) ->> 'name', 'count', 1),
        r.about_student);
    end if;
  end loop;
  return null;
end;
$$;

create trigger notify_message after insert on messages
  for each row execute function private.notify_message();

-- A staff decision on a results claim or a missing-result request (any change of status,
-- including a later change of mind).
create function private.notify_review() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  what jsonb;
begin
  if new.status is not distinct from old.status or new.status = 'pending' then
    return null;
  end if;
  if tg_table_name = 'player_claims' then
    select jsonb_build_object('status', new.status, 'player', coalesce(p.name_ja, p.name_en), 'player_id', new.player_id,
      'note', new.reviewer_note)
    into what from players p where p.id = new.player_id;
    insert into notifications (user_id, kind, data, about_student)
    select a.user_id, 'claim_decided', coalesce(what, jsonb_build_object('status', new.status)), a.about_student
    from private.student_audience(new.student_id) a;
  else
    insert into notifications (user_id, kind, data, about_student)
    select a.user_id, 'request_decided',
      jsonb_build_object('status', new.status, 'tournament', new.tournament_name, 'note', new.reviewer_note),
      a.about_student
    from private.student_audience(new.student_id) a;
  end if;
  return null;
end;
$$;

create trigger notify_review after update of status on player_claims
  for each row execute function private.notify_review();
create trigger notify_review after update of status on result_requests
  for each row execute function private.notify_review();

-- A coach's account was verified or rejected (by the staff list, an invite or staff review).
create function private.notify_coach_verification() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.verification_status is distinct from old.verification_status and new.verification_status <> 'pending' then
    insert into notifications (user_id, kind, data)
    values (new.user_id, 'coach_verification', jsonb_build_object('status', new.verification_status));
  end if;
  return null;
end;
$$;

create trigger notify_coach_verification after update of verification_status on coach_profiles
  for each row execute function private.notify_coach_verification();

-- Roadmap reminders ------------------------------------------------------------------------

-- The roadmap steps and their "by" month, copied from src/i18n/roadmap.ts (steps[].monthsBefore):
-- the by-date is the 1st of (August of entry_year minus monthsBefore). Keep the two in step.
create function private.roadmap_steps() returns table (step text, months_before int, ord int)
language sql immutable set search_path = '' as $$
  values ('goal', 36, 1), ('grades', 36, 2), ('english', 30, 3), ('results', 30, 4), ('ncaa', 26, 5),
    ('profile', 26, 6), ('video', 26, 7), ('list', 25, 8), ('contact', 24, 9), ('visits', 20, 10),
    ('tests', 18, 11), ('offer', 15, 12), ('commit', 12, 13), ('apply', 9, 14), ('i20', 5, 15),
    ('visa', 3, 16), ('documents', 2, 17), ('arrive', 0, 18);
$$;

-- Steps the student's data already shows as done: the same checks as autoDone() in
-- src/components/account/roadmap.tsx, plus the ones ticked by hand (student_roadmap_steps).
create function private.roadmap_done(s student_profiles) returns text[]
language sql stable security definer set search_path = public as $$
  with t as (select array_agg(test) as tests from student_test_scores where student_id = s.user_id),
  g as (select array_agg(status) as st, count(*) filter (where status <> 'dropped') as n
        from student_target_colleges where student_id = s.user_id)
  select array_remove(array[
    case when s.entry_year is not null and cardinality(coalesce(s.target_divisions, '{}')) > 0 then 'goal' end,
    case when s.gpa_jp is not null or s.gpa_us is not null then 'grades' end,
    case when t.tests && array['toefl_ibt', 'ielts', 'duolingo'] then 'english' end,
    case when s.scoring_average is not null or exists (
      select 1 from player_claims where student_id = s.user_id and status = 'approved') then 'results' end,
    case when s.ncaa_status in ('registered', 'certified') then 'ncaa' end,
    case when s.visible_to_coaches and coalesce(s.name_en, '') <> '' and s.graduation_year is not null
      and s.scoring_average is not null then 'profile' end,
    case when coalesce(s.video_url, '') <> '' then 'video' end,
    case when g.n >= 5 then 'list' end,
    case when g.st && array['contacted', 'applied', 'offer', 'committed'] then 'contact' end,
    case when t.tests && array['sat', 'act'] then 'tests' end,
    case when g.st && array['offer', 'committed'] then 'offer' end,
    case when g.st && array['committed'] then 'commit' end,
    case when s.ncaa_status = 'certified' then 'documents' end
  ], null) || coalesce((select array_agg(step) from student_roadmap_steps where student_id = s.user_id), '{}')
  from t, g;
$$;

-- Daily (cron below): a reminder for each step that is not done and whose by-date is in the
-- next 30 days. Each step is reminded once per student and entry year.
create function private.queue_roadmap_reminders() returns int
language plpgsql security definer set search_path = public as $$
declare
  n int := 0;
  s student_profiles;
  done text[];
  r record;
begin
  for s in select * from student_profiles where entry_year is not null loop
    done := private.roadmap_done(s);
    for r in
      select st.step, (make_date(s.entry_year, 8, 1) - make_interval(months => st.months_before))::date as due
      from private.roadmap_steps() st
      where not (st.step = any (done))
    loop
      if r.due >= current_date and r.due <= current_date + 30 then
        insert into notifications (user_id, kind, data, about_student, dedupe_key)
        select a.user_id, 'roadmap_due',
          jsonb_build_object('step', r.step, 'due', r.due, 'student', private.student_name(s.user_id) ->> 'name'),
          a.about_student,
          format('roadmap:%s:%s:%s:%s', a.user_id, s.user_id, s.entry_year, r.step)
        from private.student_audience(s.user_id) a
        on conflict (dedupe_key) do nothing;
        n := n + 1;
      end if;
    end loop;
  end loop;
  return n;
end;
$$;

-- Email delivery ---------------------------------------------------------------------------

-- The Edge Function takes a batch of unsent notifications with the recipient's address and
-- language. Only the service role may call it, and only with the token kept in the vault.
-- Notifications older than 3 days (e.g. while email was not set up) are not emailed.
create function public.take_notification_emails(token text, max_rows int default 50)
returns table (id uuid, email text, locale text, role text, kind text, data jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if token is distinct from (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'notify_token') then
    raise exception 'bad token';
  end if;
  update notifications n set email_status = 'skipped', updated_at = now()
  where n.email_status = 'pending'
    and (n.created_at < now() - interval '3 days'
      or n.read_at is not null
      or not exists (select 1 from profiles p where p.id = n.user_id and p.email_notifications)
      or not exists (select 1 from auth.users u where u.id = n.user_id and u.email_confirmed_at is not null));
  -- Rows stuck in "sending" (the function died) are tried again after 15 minutes.
  update notifications n set email_status = 'pending'
  where n.email_status = 'sending' and n.updated_at < now() - interval '15 minutes';
  return query
  with picked as (
    select n.id from notifications n
    where n.email_status = 'pending'
      -- Wait 2 minutes so a burst of messages goes out as one email.
      and n.updated_at < now() - interval '2 minutes'
    order by n.created_at
    limit max_rows
    for update skip locked
  ), marked as (
    update notifications n set email_status = 'sending', updated_at = now()
    from picked where n.id = picked.id
    returning n.id, n.user_id, n.kind,
      n.data || case when n.about_student is null then '{}'::jsonb
                     else jsonb_build_object('student_id', n.about_student) end as data
  )
  select m.id, u.email::text, p.locale, p.role, m.kind, m.data
  from marked m
  join profiles p on p.id = m.user_id
  join auth.users u on u.id = m.user_id;
end;
$$;

create function public.finish_notification_emails(token text, sent uuid[], failed uuid[])
returns void
language plpgsql security definer set search_path = public as $$
begin
  if token is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'notify_token') then
    raise exception 'bad token';
  end if;
  update notifications set email_status = 'sent', emailed_at = now(), updated_at = now() where id = any (sent);
  update notifications set email_status = 'failed', updated_at = now() where id = any (failed);
end;
$$;

-- Marks notifications read (all of the user's when ids is null).
create function public.mark_notifications_read(ids uuid[] default null) returns void
language sql security definer set search_path = public as $$
  update notifications set read_at = now(), updated_at = now()
  where user_id = auth.uid() and read_at is null and (ids is null or id = any (ids));
$$;

-- Row level security -----------------------------------------------------------------------

alter table conversations enable row level security;
alter table messages enable row level security;
alter table conversation_reads enable row level security;
alter table coach_profile_views enable row level security;
alter table notifications enable row level security;

-- Everything is written through the functions above; tables are read-only to users.
create policy "members read" on conversations for select
  using (coach_id = auth.uid() or student_id = auth.uid() or private.is_guardian_of(student_id));
create policy "members read" on messages for select using (private.in_conversation(conversation_id));
create policy "own reads" on conversation_reads for select using (user_id = auth.uid());
create policy "coach reads own views" on coach_profile_views for select using (coach_id = auth.uid());
create policy "own notifications" on notifications for select using (user_id = auth.uid());

revoke all on conversations, messages, conversation_reads, coach_profile_views, notifications from anon;
revoke insert, update, delete on conversations, messages, conversation_reads, coach_profile_views, notifications from authenticated;

-- Function privileges: users call the public RPCs; the email ones are for the service role.
revoke execute on function private.coach_contact_from(uuid), private.in_conversation(uuid),
  private.student_audience(uuid), private.coach_card(uuid), private.student_name(uuid),
  private.notify_message(), private.notify_review(), private.notify_coach_verification(),
  private.roadmap_steps(), private.roadmap_done(student_profiles), private.queue_roadmap_reminders()
  from public, anon;
grant execute on function private.in_conversation(uuid) to authenticated;

revoke execute on function public.send_message(uuid, text), public.set_conversation_blocked(uuid, boolean),
  public.mark_conversation_read(uuid), public.my_conversations(uuid), public.message_coaches(),
  public.message_target(uuid), public.record_profile_view(uuid), public.my_profile_views(uuid),
  public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.send_message(uuid, text), public.set_conversation_blocked(uuid, boolean),
  public.mark_conversation_read(uuid), public.my_conversations(uuid), public.message_coaches(),
  public.message_target(uuid), public.record_profile_view(uuid), public.my_profile_views(uuid),
  public.mark_notifications_read(uuid[]) to authenticated;

revoke execute on function public.take_notification_emails(text, int), public.finish_notification_emails(text, uuid[], uuid[])
  from public, anon, authenticated;
grant execute on function public.take_notification_emails(text, int), public.finish_notification_emails(text, uuid[], uuid[])
  to service_role;

-- Scheduled jobs (pg_cron + pg_net, both free) -------------------------------------------
-- Every 5 minutes, if any email is waiting, call the Edge Function with the vault token.
-- Every day at 09:05 JST, queue roadmap reminders.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- A random token shared by the cron job and the two email functions (never leaves the DB
-- except in the cron job's request header).
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'notify_token', 'Cron to send-notification-emails')
where not exists (select 1 from vault.secrets where name = 'notify_token');

create function private.kick_email_sender() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from notifications where email_status = 'pending' and updated_at < now() - interval '2 minutes') then
    perform net.http_post(
      url := 'https://ynapxeymwrhtijbnijaz.supabase.co/functions/v1/send-notification-emails',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-notify-token', (select decrypted_secret from vault.decrypted_secrets where name = 'notify_token')),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    );
  end if;
end;
$$;
revoke execute on function private.kick_email_sender() from public, anon, authenticated;

select cron.schedule('send-notification-emails', '*/5 * * * *', 'select private.kick_email_sender()');
select cron.schedule('queue-roadmap-reminders', '5 0 * * *', 'select private.queue_roadmap_reminders()');
