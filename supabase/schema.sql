-- =============================================================================
-- SnapFix — Supabase PostgreSQL Schema, RLS Policies, Storage & Sample Data
-- =============================================================================
-- Run this script in the Supabase SQL Editor when deploying standalone with
-- Vercel serverless functions (/api/*).

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

create table if not exists public.issues (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 140),
  complaint text not null check (char_length(trim(complaint)) between 5 and 2000),
  category text not null,
  severity integer not null check (severity between 1 and 5),
  department text not null,
  location text not null,
  note text not null default '',
  photo_url text not null,
  after_photo_url text,
  status text not null default 'open' check (status in ('open', 'in_progress', 'fixed')),
  vote_count integer not null default 0 check (vote_count >= 0),
  ai_triaged boolean not null default false,
  ai_duration_ms integer,
  ai_fix_check jsonb,
  device_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues(id) on delete cascade,
  device_id text not null check (char_length(trim(device_id)) >= 8),
  created_at timestamptz not null default now(),
  constraint votes_issue_device_unique unique (issue_id, device_id)
);

create table if not exists public.status_history (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references public.issues(id) on delete cascade,
  from_status text check (from_status is null or from_status in ('open', 'in_progress', 'fixed')),
  to_status text not null check (to_status in ('open', 'in_progress', 'fixed')),
  changed_by text not null default 'student' check (changed_by in ('student', 'staff')),
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_issues_status_created on public.issues (status, created_at desc);
create index if not exists idx_issues_severity on public.issues (severity desc, created_at desc);
create index if not exists idx_status_history_issue on public.status_history (issue_id, created_at asc);

-- -----------------------------------------------------------------------------
-- 2. Triggers: updated_at + atomic vote_count maintenance
-- -----------------------------------------------------------------------------

create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_issues_updated_at on public.issues;
create trigger trg_issues_updated_at
  before update on public.issues
  for each row execute function public.handle_updated_at();

create or replace function public.handle_vote_count()
returns trigger
language plpgsql
security definer
as $$
begin
  if (tg_op = 'INSERT') then
    update public.issues set vote_count = vote_count + 1 where id = new.issue_id;
    return new;
  elsif (tg_op = 'DELETE') then
    update public.issues set vote_count = greatest(vote_count - 1, 0) where id = old.issue_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_votes_count on public.votes;
create trigger trg_votes_count
  after insert or delete on public.votes
  for each row execute function public.handle_vote_count();

-- -----------------------------------------------------------------------------
-- 3. Row Level Security (RLS)
-- Staff updates, deletes, and status_history writes go through /api/* using
-- SUPABASE_SERVICE_ROLE_KEY only (which bypasses RLS safely on the server).
-- -----------------------------------------------------------------------------

alter table public.issues enable row level security;
alter table public.votes enable row level security;
alter table public.status_history enable row level security;

-- Public read access for campus board
drop policy if exists "issues_public_read" on public.issues;
create policy "issues_public_read"
  on public.issues for select
  using (true);

-- Anyone may submit a new OPEN issue (cannot spoof fixed status or vote_count)
drop policy if exists "issues_public_insert" on public.issues;
create policy "issues_public_insert"
  on public.issues for insert
  with check (status = 'open' and vote_count = 0 and after_photo_url is null);

-- No direct client UPDATE or DELETE on issues (staff writes go through /api only)

-- Votes: public read + insert (uniqueness enforced by unique constraint)
drop policy if exists "votes_public_read" on public.votes;
create policy "votes_public_read"
  on public.votes for select
  using (true);

drop policy if exists "votes_public_insert" on public.votes;
create policy "votes_public_insert"
  on public.votes for insert
  with check (true);

-- Status history: public read only (writes go through /api only)
drop policy if exists "status_history_public_read" on public.status_history;
create policy "status_history_public_read"
  on public.status_history for select
  using (true);

-- -----------------------------------------------------------------------------
-- 4. Storage Bucket & Policies (snapfix-photos)
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'snapfix-photos',
  'snapfix-photos',
  true,
  524288, -- 500 KB max per compressed upload
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists "snapfix_photos_public_read" on storage.objects;
create policy "snapfix_photos_public_read"
  on storage.objects for select
  using (bucket_id = 'snapfix-photos');

drop policy if exists "snapfix_photos_public_upload" on storage.objects;
create policy "snapfix_photos_public_upload"
  on storage.objects for insert
  with check (bucket_id = 'snapfix-photos');

-- -----------------------------------------------------------------------------
-- 5. Seed: 10 Fictional Sample Campus Issues
-- -----------------------------------------------------------------------------

insert into public.issues (
  id, title, complaint, category, severity, department, location, note,
  photo_url, status, vote_count, ai_triaged, ai_duration_ms, created_at
) values
  ('00000000-0000-4000-8000-000000000001', 'Active pipe leak under sink in Science Hall restroom',
   'Water is dripping continuously from the P-trap beneath the second-floor restroom sink, forming a slippery puddle across the tile floor. Please isolate the valve and repair the joint promptly to avoid a slip hazard.',
   'Plumbing', 5, 'Plumbing & Utilities', 'Science Hall — Level 2 Restroom',
   'Puddle growing toward doorway since morning lab.', '', 'open', 18, true, 2410, now() - interval '2 hours'),
  ('00000000-0000-4000-8000-000000000002', 'Loose cracked wall outlet beside library study desk',
   'The electrical outlet faceplate next to the quiet study table has cracked and pulled away from the wall box, leaving wiring partially visible. Immediate lock-out and electrician repair is recommended.',
   'Electrical', 5, 'Electrical Engineering Ops', 'Main Library — Level 3 Quiet Zone',
   'Desk closest to the north window.', '', 'in_progress', 24, true, 1980, now() - interval '9 hours'),
  ('00000000-0000-4000-8000-000000000003', 'Raised cracked concrete slab on main quad walkway',
   'A section of the concrete sidewalk outside the brick academic wing has heaved upward by roughly two inches, creating a tripping hazard for pedestrians and wheelchair users.',
   'Safety', 4, 'Grounds & Civil Maintenance', 'Central Quad — West Walkway',
   'Two students nearly tripped between classes.', '', 'open', 15, true, 2630, now() - interval '18 hours'),
  ('00000000-0000-4000-8000-000000000004', 'Hallway ceiling light fixture out outside Lecture Hall 301',
   'The center recessed fluorescent fixture outside Lecture Hall 301 is completely dark and should be replaced to maintain consistent corridor visibility during evening classes.',
   'Lighting', 2, 'Electrical Engineering Ops', 'Engineering Block A — Corridor 3',
   'Noticed after the 6 PM seminar.', '', 'open', 7, true, 1820, now() - interval '26 hours'),
  ('00000000-0000-4000-8000-000000000005', 'Automatic door opener unresponsive at Student Union',
   'The push-button accessibility actuator at the east glass entrance fails to trigger the door latch, requiring manual force to open.',
   'Accessibility', 4, 'Campus Accessibility & Facilities', 'Student Union — East Entrance',
   'Pressing the pad makes a faint click with no movement.', '', 'in_progress', 19, true, 2150, now() - interval '35 hours'),
  ('00000000-0000-4000-8000-000000000006', 'Air conditioning stuck blowing warm air in Seminar 204',
   'Room temperature stays uncomfortably warm despite the wall thermostat being set to 21°C. Airflow feels weak from the supply vents.',
   'HVAC', 3, 'HVAC & Mechanical Systems', 'Business Building — Room 204',
   'Issue persists through afternoon lectures.', '', 'open', 11, true, 2340, now() - interval '44 hours'),
  ('00000000-0000-4000-8000-000000000007', 'Wobbly front row desk leg in Auditorium B',
   'The third desk from the left aisle rocks sharply whenever leaning forward to write, risking spilled drinks or injury during exams.',
   'Furniture', 2, 'Building Maintenance', 'Lecture Center — Auditorium B',
   'Fastener under the right bracket appears loose.', '', 'fixed', 6, true, 1750, now() - interval '68 hours'),
  ('00000000-0000-4000-8000-000000000008', 'Overflowing recycling bins near Cafeteria Patio',
   'Both aluminum and mixed-paper bins next to the outdoor seating area are completely full with loose litter blowing across the walkway.',
   'Cleaning', 2, 'Custodial Services', 'Student Union — Cafeteria Patio',
   'Peak lunch rush spilled over onto the bench.', '', 'fixed', 9, true, 1640, now() - interval '79 hours'),
  ('00000000-0000-4000-8000-000000000009', 'Weak Wi-Fi dropouts in Dormitory Wing C study lounge',
   'The ceiling access point displays a solid amber indicator and devices disconnect every few minutes during evening study sessions.',
   'IT / Network', 3, 'Campus IT Network Desk', 'North Residence — Wing C Lounge',
   'Other floors appear unaffected.', '', 'open', 14, false, null, now() - interval '92 hours'),
  ('00000000-0000-4000-8000-000000000010', 'Loose wooden handrail bolt on South Parking stairwell',
   'The upper bracket of the steel-and-wood handrail moves roughly an inch when gripped descending between levels 2 and 1.',
   'Safety', 4, 'Building Maintenance', 'South Parking Structure — Stairwell 1',
   'Stairwell used heavily before 8 AM classes.', '', 'in_progress', 12, true, 2290, now() - interval '120 hours')
on conflict (id) do nothing;

insert into public.status_history (issue_id, from_status, to_status, changed_by, note, created_at) values
  ('00000000-0000-4000-8000-000000000001', null, 'open', 'student', 'Issue reported via SnapFix.', now() - interval '2 hours'),
  ('00000000-0000-4000-8000-000000000002', null, 'open', 'student', 'Issue reported via SnapFix.', now() - interval '9 hours'),
  ('00000000-0000-4000-8000-000000000002', 'open', 'in_progress', 'staff', 'Electrician dispatched with lock-out kit.', now() - interval '6 hours'),
  ('00000000-0000-4000-8000-000000000003', null, 'open', 'student', 'Issue reported via SnapFix.', now() - interval '18 hours'),
  ('00000000-0000-4000-8000-000000000004', null, 'open', 'student', 'Issue reported via SnapFix.', now() - interval '26 hours'),
  ('00000000-0000-4000-8000-000000000005', null, 'open', 'student', 'Issue reported via SnapFix.', now() - interval '35 hours'),
  ('00000000-0000-4000-8000-000000000005', 'open', 'in_progress', 'staff', 'Replacement actuator ordered.', now() - interval '20 hours'),
  ('00000000-0000-4000-8000-000000000006', null, 'open', 'student', 'Issue reported via SnapFix.', now() - interval '44 hours'),
  ('00000000-0000-4000-8000-000000000007', null, 'open', 'student', 'Issue reported via SnapFix.', now() - interval '68 hours'),
  ('00000000-0000-4000-8000-000000000007', 'open', 'in_progress', 'staff', 'Technician scheduled for bracket tightening.', now() - interval '62 hours'),
  ('00000000-0000-4000-8000-000000000007', 'in_progress', 'fixed', 'staff', 'Bracket secured and torque-checked.', now() - interval '55 hours'),
  ('00000000-0000-4000-8000-000000000008', null, 'open', 'student', 'Issue reported via SnapFix.', now() - interval '79 hours'),
  ('00000000-0000-4000-8000-000000000008', 'open', 'fixed', 'staff', 'Bins emptied and liners replaced.', now() - interval '74 hours'),
  ('00000000-0000-4000-8000-000000000009', null, 'open', 'student', 'Issue reported via SnapFix.', now() - interval '92 hours'),
  ('00000000-0000-4000-8000-000000000010', null, 'open', 'student', 'Issue reported via SnapFix.', now() - interval '120 hours'),
  ('00000000-0000-4000-8000-000000000010', 'open', 'in_progress', 'staff', 'Area coned off; masonry anchor replacement underway.', now() - interval '96 hours')
on conflict do nothing;
