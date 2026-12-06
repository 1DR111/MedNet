-- MedNet: server-side guards for community reports (public.facility_confirmations).
--
-- Run once in the Supabase SQL editor. It is safe to run again.
--
-- What it does:
--   1. Shape: an HMO report must name an HMO; other reports carry no HMO fields.
--   2. Identity: `user_id` is always the signed-in patient (or null for a guest),
--      whatever the browser sent, and `created_at` is always the server time.
--   3. Duplicates: one report of each kind, per facility, per reporter, per day
--      (West Africa Time). A signed-in patient is the reporter; a guest is
--      identified by a one-way hash of the network address.
--   4. Rate limit: at most 20 reports per reporter per hour.
--   5. Access: anyone can read and add reports through the API; nobody can
--      edit or delete them through the API.
--
-- The app reads two error codes from this file:
--   23505  the same report was already sent today
--   PT429  too many reports in the last hour (the API answers HTTP 429)

begin;

-- 1. Shape ------------------------------------------------------------------

alter table public.facility_confirmations
  drop constraint if exists facility_confirmations_kind_known,
  drop constraint if exists facility_confirmations_hmo_shape;

alter table public.facility_confirmations
  add constraint facility_confirmations_kind_known check (
    kind in ('phone_worked', 'phone_wrong', 'hmo_accepted', 'hmo_rejected', 'closed_when_listed_open')
  ),
  add constraint facility_confirmations_hmo_shape check (
    case
      when kind in ('hmo_accepted', 'hmo_rejected') then hmo_id is not null
      else hmo_id is null and plan_tier is null
    end
  );

-- 2 to 4. Identity, duplicates, rate limit -------------------------------------

-- Who reported what today. Holds no names and no raw addresses, only hashes,
-- and rows older than two days are removed. The API cannot read or write it.
create table if not exists public.facility_confirmation_throttle (
  reporter_key text not null,
  facility_id uuid not null,
  kind text not null,
  report_day date not null,
  created_at timestamptz not null default now(),
  primary key (reporter_key, facility_id, kind, report_day)
);

create index if not exists facility_confirmation_throttle_recent
  on public.facility_confirmation_throttle (reporter_key, created_at);

alter table public.facility_confirmation_throttle enable row level security;
revoke all on public.facility_confirmation_throttle from anon, authenticated;

create or replace function public.guard_facility_confirmation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_reports_per_hour constant integer := 20;
  api_role text := coalesce(auth.role(), '');
  headers json;
  client_address text;
  reporter text;
  today date := (now() at time zone 'Africa/Lagos')::date;
  recent_reports integer;
begin
  -- Rows added outside the public API (SQL editor, service role) pass through.
  if api_role not in ('anon', 'authenticated') then
    return new;
  end if;

  -- Never trust the browser for who is reporting or when.
  new.user_id := auth.uid();
  new.created_at := now();

  if new.user_id is not null then
    reporter := 'user:' || new.user_id::text;
  else
    headers := nullif(current_setting('request.headers', true), '')::json;
    client_address := coalesce(
      nullif(trim(headers ->> 'cf-connecting-ip'), ''),
      nullif(trim(split_part(headers ->> 'x-forwarded-for', ',', 1)), ''),
      nullif(trim(headers ->> 'x-real-ip'), ''),
      'unknown'
    );
    reporter := 'guest:' || encode(sha256(convert_to(client_address, 'UTF8')), 'hex');
  end if;

  delete from public.facility_confirmation_throttle where report_day < today - 1;

  select count(*)
    into recent_reports
    from public.facility_confirmation_throttle
   where reporter_key = reporter
     and created_at > now() - interval '1 hour';

  if recent_reports >= max_reports_per_hour then
    raise exception 'Too many reports. Try again later.' using errcode = 'PT429';
  end if;

  begin
    insert into public.facility_confirmation_throttle (reporter_key, facility_id, kind, report_day)
    values (reporter, new.facility_id, new.kind, today);
  exception
    when unique_violation then
      raise exception 'This report was already sent today.' using errcode = '23505';
  end;

  return new;
end;
$$;

drop trigger if exists guard_facility_confirmation on public.facility_confirmations;

create trigger guard_facility_confirmation
  before insert on public.facility_confirmations
  for each row
  execute function public.guard_facility_confirmation();

-- 5. Access ---------------------------------------------------------------------

alter table public.facility_confirmations enable row level security;

drop policy if exists "Anyone can read confirmations" on public.facility_confirmations;
create policy "Anyone can read confirmations"
  on public.facility_confirmations
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Guests and patients can add confirmations" on public.facility_confirmations;
create policy "Guests and patients can add confirmations"
  on public.facility_confirmations
  for insert
  to anon, authenticated
  with check (user_id is null or user_id = auth.uid());

grant select, insert on public.facility_confirmations to anon, authenticated;
revoke update, delete, truncate on public.facility_confirmations from anon, authenticated;

commit;
