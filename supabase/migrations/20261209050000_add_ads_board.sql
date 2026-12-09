-- Live ad status the Media Buyer keeps current (one row per ad account), shown
-- on its board in the AI Office. Written by the Mac ads worker with the service
-- role; read only through the server.
create table if not exists public.ai_ads_board (
  account_id text primary key,
  name text not null,
  client_slug text,
  currency text not null default 'CAD',
  status text not null check (status in ('healthy','watch','problem','no_spend')),
  spend_today numeric,
  spend_7d numeric,
  results_7d text,
  cost_per_result numeric,
  active_ads integer,
  headline text,
  alerts jsonb not null default '[]'::jsonb,
  checked_at timestamptz not null default now()
);
alter table public.ai_ads_board enable row level security;
