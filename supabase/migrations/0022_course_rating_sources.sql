-- Where each course's and tee's course rating / slope came from (2026-12: ratings collected for every venue).
alter table courses add column if not exists source_url text;
alter table course_tees add column if not exists source_url text;
-- e.g. "JGA連携の楽天GORAでも同じ値" or a second source's differing value.
alter table course_tees add column if not exists note text;
