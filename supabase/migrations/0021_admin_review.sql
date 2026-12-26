-- Staff review screen (/[lang]/admin/).
--   Until now staff approved "this is me" claims, missing-tournament requests and coach
--   checks by editing the tables in Supabase. This adds an admin role and the functions the
--   admin screen calls. Every decision still ends up in the same status columns as before
--   (player_claims.status, result_requests.status, coach_profiles.verification_status), so
--   anything that reacts to those columns (notifications, 0020) keeps working.
--
-- Who is an admin: an account with role 'admin' whose email is on private.admin_emails.
-- The admin role can only be chosen at signup by an email on that list, and taking an email
-- off the list removes the access at once.

create table private.admin_emails (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);
insert into private.admin_emails (email) values ('ryu@athtouni.com');
revoke all on private.admin_emails from public, anon, authenticated;

alter table profiles drop constraint profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('student', 'parent', 'coach', 'hs_coach', 'admin'));

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    join private.admin_emails a on a.email = lower(u.email)
    where p.id = auth.uid() and p.role = 'admin' and u.email_confirmed_at is not null
  );
$$;
revoke execute on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

-- So the site can show the admin link without reading the email list.
create function public.am_i_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin();
$$;
revoke execute on function public.am_i_admin() from public, anon;
grant execute on function public.am_i_admin() to authenticated;

-- Signup: the same as before (0011), plus role 'admin' for listed emails only.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  chosen text := meta ->> 'role';
  ja boolean := meta ->> 'locale' = 'ja';
begin
  if chosen = 'admin' then
    if not exists (select 1 from private.admin_emails a where a.email = lower(new.email)) then
      raise exception 'invalid role: admin';
    end if;
  elsif chosen is null or chosen not in ('student', 'parent', 'coach') then
    raise exception 'invalid role: %', coalesce(chosen, '(none)');
  end if;

  insert into profiles (id, role, display_name, name_kana, locale)
  values (
    new.id,
    chosen,
    coalesce(meta ->> 'display_name', ''),
    nullif(meta ->> 'name_kana', ''),
    case when ja then 'ja' else 'en' end
  );

  if chosen = 'student' then
    insert into student_profiles (
      user_id, name_ja, name_en, name_kana,
      family_name_ja, given_name_ja, family_name_kana, given_name_kana, family_name_en, given_name_en,
      birth_date, graduation_year, country, prefecture, school_name
    )
    values (
      new.id,
      nullif(meta ->> 'name_ja', ''),
      nullif(meta ->> 'name_en', ''),
      nullif(meta ->> 'name_kana', ''),
      case when ja then nullif(meta ->> 'family_name', '') end,
      case when ja then nullif(meta ->> 'given_name', '') end,
      nullif(meta ->> 'family_kana', ''),
      nullif(meta ->> 'given_kana', ''),
      case when not ja then nullif(meta ->> 'family_name', '') end,
      case when not ja then nullif(meta ->> 'given_name', '') end,
      nullif(meta ->> 'birth_date', '')::date,
      nullif(meta ->> 'graduation_year', '')::int,
      case when meta ->> 'country' ~ '^[A-Z]{2}$' then meta ->> 'country' end,
      nullif(meta ->> 'prefecture', ''),
      nullif(meta ->> 'school_name', '')
    );
    if nullif(meta ->> 'address_line', '') is not null or nullif(meta ->> 'postal_code', '') is not null then
      insert into student_addresses (student_id, postal_code, address_line)
      values (new.id, nullif(meta ->> 'postal_code', ''), nullif(meta ->> 'address_line', ''));
    end if;
  elsif chosen = 'coach' then
    insert into coach_profiles (user_id, college_name, title)
    values (new.id, meta ->> 'college_name', meta ->> 'title');
  end if;

  perform public.verify_edu_coach(new.id, new.email, new.email_confirmed_at);
  return new;
end;
$$;

-- Every decision made on the admin screen, newest last. Kept even when a decision is changed.
create table admin_review_log (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('claim', 'result_request', 'coach')),
  target_id uuid not null, -- player_claims.id, result_requests.id or coach_profiles.user_id
  decision text not null,
  note text,
  reviewer_id uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index admin_review_log_target on admin_review_log (kind, target_id);
alter table admin_review_log enable row level security;
create policy "admins read" on admin_review_log for select using (private.is_admin());

-- Coaches keep their own note field; the staff note for a coach is the latest log entry.

-- Queues -----------------------------------------------------------------------------------
-- status 'pending' lists what still needs a decision; 'done' the latest 200 decided.

create function public.admin_list_claims(which text default 'pending') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only'; end if;
  return coalesce((
    select jsonb_agg(row order by (row ->> 'created_at') desc)
    from (
      select jsonb_build_object(
        'id', c.id,
        'status', c.status,
        'source', c.source,
        'note', c.note,
        'evidence_url', c.evidence_url,
        'reviewer_note', c.reviewer_note,
        'reviewed_at', c.reviewed_at,
        'created_at', c.created_at,
        'student', jsonb_build_object(
          'id', s.user_id,
          'email', u.email,
          'display_name', p.display_name,
          'name_ja', s.name_ja, 'name_en', s.name_en, 'name_kana', s.name_kana,
          'graduation_year', s.graduation_year, 'birth_date', s.birth_date,
          'gender', s.gender, 'country', s.country, 'prefecture', s.prefecture,
          'school_name', s.school_name),
        'player', jsonb_build_object(
          'id', pl.id, 'name_ja', pl.name_ja, 'name_en', pl.name_en, 'name_kana', pl.name_kana,
          'gender', pl.gender, 'graduation_year', pl.graduation_year, 'prefecture', pl.prefecture,
          'school_ja', sc.name_ja,
          'results', (select count(*) from public.tournament_results r where r.player_id = pl.id)),
        -- Tournaments the student unticked when claiming: a hint the record mixes two people.
        'excluded', coalesce((
          select jsonb_agg(jsonb_build_object(
            'result_id', r.id, 'tournament', t.name_ja, 'start_date', t.start_date,
            'position', r.position, 'total_score', r.total_score) order by t.start_date)
          from public.student_hidden_results h
          join public.tournament_results r on r.id = h.result_id
          join public.tournaments t on t.id = r.tournament_id
          where h.student_id = c.student_id and r.player_id = c.player_id
        ), '[]'::jsonb),
        -- Other accounts that claimed the same record.
        'others', coalesce((
          select jsonb_agg(jsonb_build_object(
            'claim_id', o.id, 'status', o.status, 'display_name', op.display_name, 'email', ou.email))
          from public.player_claims o
          join public.profiles op on op.id = o.student_id
          join auth.users ou on ou.id = o.student_id
          where o.player_id = c.player_id and o.id <> c.id and o.status <> 'rejected'
        ), '[]'::jsonb)
      ) as row
      from public.player_claims c
      join public.student_profiles s on s.user_id = c.student_id
      join public.profiles p on p.id = c.student_id
      join auth.users u on u.id = c.student_id
      join public.players pl on pl.id = c.player_id
      left join public.schools sc on sc.id = pl.school_id
      where case when which = 'pending' then c.status = 'pending' else c.status <> 'pending' end
      order by c.created_at desc
      limit 200
    ) q
  ), '[]'::jsonb);
end;
$$;

create function public.admin_list_result_requests(which text default 'pending') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only'; end if;
  return coalesce((
    select jsonb_agg(row order by (row ->> 'created_at') desc)
    from (
      select jsonb_build_object(
        'id', q.id,
        'status', q.status,
        'tournament_name', q.tournament_name,
        'start_date', q.start_date,
        'venue', q.venue,
        'position', q.position,
        'scores', q.scores,
        'source_url', q.source_url,
        'note', q.note,
        'reviewer_note', q.reviewer_note,
        'reviewed_at', q.reviewed_at,
        'created_at', q.created_at,
        'student', jsonb_build_object(
          'id', s.user_id, 'email', u.email, 'display_name', p.display_name,
          'name_ja', s.name_ja, 'name_en', s.name_en, 'name_kana', s.name_kana,
          'graduation_year', s.graduation_year, 'country', s.country,
          'prefecture', s.prefecture, 'school_name', s.school_name),
        -- Records already linked to the student (approved claims), to add the result to.
        'players', coalesce((
          select jsonb_agg(jsonb_build_object('id', pl.id, 'name_ja', pl.name_ja, 'status', c.status))
          from public.player_claims c join public.players pl on pl.id = c.player_id
          where c.student_id = q.student_id and c.status <> 'rejected'
        ), '[]'::jsonb)
      ) as row
      from public.result_requests q
      join public.student_profiles s on s.user_id = q.student_id
      join public.profiles p on p.id = q.student_id
      join auth.users u on u.id = q.student_id
      where case when which = 'pending' then q.status = 'pending' else q.status <> 'pending' end
      order by q.created_at desc
      limit 200
    ) x
  ), '[]'::jsonb);
end;
$$;

create function public.admin_list_coaches(which text default 'pending') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only'; end if;
  return coalesce((
    select jsonb_agg(row order by (row ->> 'created_at') desc)
    from (
      select jsonb_build_object(
        'user_id', c.user_id,
        'status', c.verification_status,
        'method', c.verification_method,
        'verified_at', c.verified_at,
        'college_name', c.college_name,
        'title', c.title,
        'display_name', p.display_name,
        'email', u.email,
        'email_confirmed', u.email_confirmed_at is not null,
        'created_at', u.created_at,
        'invited_by', (select lp.display_name from public.profiles lp where lp.id = c.invited_by),
        -- Published coaches of colleges on the same email domain, to compare names with.
        'domain_matches', coalesce((
          select jsonb_agg(jsonb_build_object('name', m.name, 'title', m.title, 'email', m.email))
          from (
            select cc.name, cc.title, cc.email
            from public.college_coaches cc
            where cc.email is not null
              and split_part(lower(cc.email), '@', 2) = split_part(lower(u.email), '@', 2)
            limit 15
          ) m
        ), '[]'::jsonb),
        'last_note', (
          select l.note from public.admin_review_log l
          where l.kind = 'coach' and l.target_id = c.user_id
          order by l.created_at desc limit 1)
      ) as row
      from public.coach_profiles c
      join public.profiles p on p.id = c.user_id
      join auth.users u on u.id = c.user_id
      where case when which = 'pending' then c.verification_status = 'pending'
                 else c.verification_status <> 'pending' end
      order by u.created_at desc
      limit 200
    ) x
  ), '[]'::jsonb);
end;
$$;

-- How many items wait in each queue (for the tab counts).
create function public.admin_pending_counts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'admins only'; end if;
  return jsonb_build_object(
    'claims', (select count(*) from public.player_claims where status = 'pending'),
    'result_requests', (select count(*) from public.result_requests where status = 'pending'),
    'coaches', (select count(*) from public.coach_profiles where verification_status = 'pending'));
end;
$$;

-- Decisions --------------------------------------------------------------------------------
-- Each one can also undo an earlier decision (back to 'pending', or the other way).
-- `note` is also a column of player_claims and result_requests: use_variable makes it the argument.

create function public.admin_decide_claim(claim uuid, decision text, note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
begin
  if not private.is_admin() then raise exception 'admins only'; end if;
  if decision not in ('approved', 'rejected', 'pending') then
    raise exception 'invalid decision: %', decision;
  end if;
  update public.player_claims
  set status = decision,
      reviewer_note = nullif(trim(note), ''),
      reviewed_at = case when decision = 'pending' then null else now() end
  where id = claim;
  if not found then raise exception 'claim not found'; end if;
  insert into public.admin_review_log (kind, target_id, decision, note, reviewer_id)
  values ('claim', claim, decision, nullif(trim(note), ''), auth.uid());
end;
$$;

create function public.admin_decide_result_request(request uuid, decision text, note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
begin
  if not private.is_admin() then raise exception 'admins only'; end if;
  if decision not in ('added', 'rejected', 'pending') then
    raise exception 'invalid decision: %', decision;
  end if;
  update public.result_requests
  set status = decision,
      reviewer_note = nullif(trim(note), ''),
      reviewed_at = case when decision = 'pending' then null else now() end
  where id = request;
  if not found then raise exception 'request not found'; end if;
  insert into public.admin_review_log (kind, target_id, decision, note, reviewer_id)
  values ('result_request', request, decision, nullif(trim(note), ''), auth.uid());
end;
$$;

-- 'verified' here is a manual check (verification_method = 'staff_review'). Coaches verified
-- automatically keep their method unless staff change the decision.
create function public.admin_decide_coach(coach uuid, decision text, note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
begin
  if not private.is_admin() then raise exception 'admins only'; end if;
  if decision not in ('verified', 'rejected', 'pending') then
    raise exception 'invalid decision: %', decision;
  end if;
  update public.coach_profiles
  set verification_status = decision,
      verified_at = case when decision = 'verified' then now() end,
      verification_method = case when decision = 'verified' then 'staff_review' end,
      invited_by = case when decision = 'verified' then null else invited_by end,
      updated_at = now()
  where user_id = coach;
  if not found then raise exception 'coach not found'; end if;
  insert into public.admin_review_log (kind, target_id, decision, note, reviewer_id)
  values ('coach', coach, decision, nullif(trim(note), ''), auth.uid());
end;
$$;

revoke execute on function public.admin_list_claims(text) from public, anon;
revoke execute on function public.admin_list_result_requests(text) from public, anon;
revoke execute on function public.admin_list_coaches(text) from public, anon;
revoke execute on function public.admin_pending_counts() from public, anon;
revoke execute on function public.admin_decide_claim(uuid, text, text) from public, anon;
revoke execute on function public.admin_decide_result_request(uuid, text, text) from public, anon;
revoke execute on function public.admin_decide_coach(uuid, text, text) from public, anon;
grant execute on function public.admin_list_claims(text) to authenticated;
grant execute on function public.admin_list_result_requests(text) to authenticated;
grant execute on function public.admin_list_coaches(text) to authenticated;
grant execute on function public.admin_pending_counts() to authenticated;
grant execute on function public.admin_decide_claim(uuid, text, text) to authenticated;
grant execute on function public.admin_decide_result_request(uuid, text, text) to authenticated;
grant execute on function public.admin_decide_coach(uuid, text, text) to authenticated;
