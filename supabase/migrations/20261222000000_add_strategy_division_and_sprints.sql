-- Projects: a Strategy division, and sprints.
--
-- 1. Allow 'strategy' as a division on division_tasks.
-- 2. project_sprints: time-boxed iterations per client (name, dates, goal).
--    A sprint spans every division of that client.
-- 3. sprint_id on every work-item table, so an item can be planned into a
--    sprint. Deleting a sprint returns its items to the backlog.
--
-- Access follows the existing Projects prototype tables (permissive policy,
-- enforced in the app layer). Safe to run again.

begin;

-- 1. Strategy division -------------------------------------------------------

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.division_tasks'::regclass
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%division%social-media%'
  loop
    execute format(
      'alter table public.division_tasks drop constraint %I',
      constraint_name
    );
  end loop;
end $$;

alter table public.division_tasks
  add constraint division_tasks_division_check check (
    division in ('social-media', 'website', 'ads', 'branding', 'event', 'strategy')
  );

-- 2. Sprints -----------------------------------------------------------------

create table if not exists public.project_sprints (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  goal text,
  start_date date not null,
  end_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create index if not exists project_sprints_client_start_idx
  on public.project_sprints (client_id, start_date);

alter table public.project_sprints enable row level security;

drop policy if exists "Allow all project sprint access"
  on public.project_sprints;
create policy "Allow all project sprint access"
  on public.project_sprints
  for all
  using (true)
  with check (true);

-- 3. Items can belong to a sprint --------------------------------------------

alter table public.division_task_items
  add column if not exists sprint_id uuid
    references public.project_sprints(id) on delete set null;
create index if not exists division_task_items_sprint_idx
  on public.division_task_items (sprint_id) where sprint_id is not null;

alter table public.tasks
  add column if not exists sprint_id uuid
    references public.project_sprints(id) on delete set null;
create index if not exists tasks_sprint_idx
  on public.tasks (sprint_id) where sprint_id is not null;

alter table public.website_tasks
  add column if not exists sprint_id uuid
    references public.project_sprints(id) on delete set null;
create index if not exists website_tasks_sprint_idx
  on public.website_tasks (sprint_id) where sprint_id is not null;

-- Projects refreshes live when sprints change.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'project_sprints'
    )
  then
    alter publication supabase_realtime add table public.project_sprints;
  end if;
end $$;

commit;
