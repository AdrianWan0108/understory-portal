-- Project Manager: meetings, per-person morning lists and meeting reminders.
-- The PM's 15-minute tick (n8n, no model) reads meetings and the board, sends
-- each listed person a prioritized morning list and a prep note about an hour
-- before each meeting. Service-role only, like the other AI Workspace tables.
begin;

create table public.pm_meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz,
  client_id uuid references public.clients(id) on delete set null,
  project_id uuid references public.division_tasks(id) on delete set null,
  attendees text[] not null default '{}' check (cardinality(attendees) <= 20),
  agenda text check (agenda is null or char_length(agenda) <= 4000),
  location text check (location is null or char_length(location) <= 500),
  source text not null default 'portal' check (source in ('portal', 'slack', 'google')),
  external_id text check (external_id is null or char_length(external_id) <= 300),
  status text not null default 'scheduled' check (status in ('scheduled', 'cancelled', 'done')),
  created_by uuid references public.profiles(id) on delete set null,
  hour_reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);
create unique index pm_meetings_source_external_idx on public.pm_meetings (source, external_id) where external_id is not null;
create index pm_meetings_upcoming_idx on public.pm_meetings (starts_at) where status = 'scheduled';
alter table public.pm_meetings enable row level security;

-- One row per person per day once their morning list is claimed, so the
-- 15-minute tick sends it exactly once.
create table public.pm_daily_lists (
  person text not null check (char_length(btrim(person)) between 1 and 80),
  list_date date not null,
  fingerprint text not null,
  item_count integer not null default 0,
  sent_at timestamptz not null default now(),
  primary key (person, list_date)
);
alter table public.pm_daily_lists enable row level security;

-- Who gets a morning list, and when. Usernames match profiles.team_username.
update public.ai_agent_configs
set schedule_config = coalesce(schedule_config, '{}'::jsonb) || jsonb_build_object(
  'daily_lists', jsonb_build_object('time', '08:30', 'timezone', 'America/Toronto', 'people', jsonb_build_array('Understory_Karen', 'Understory_Adrian')),
  'meeting_reminder_minutes', 60,
  'tick_minutes', 15)
where agent_key = 'pm';

commit;
