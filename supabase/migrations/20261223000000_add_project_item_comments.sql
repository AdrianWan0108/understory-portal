-- Projects: comments on work items.
--
-- Social posts (tasks) and division task items get their comments here.
-- Website tasks keep using page_comments, which the website workspace
-- already shows. Access follows the other Projects tables (permissive
-- policy, enforced in the app layer). Safe to run again.

begin;

create table if not exists public.project_item_comments (
  id uuid primary key default gen_random_uuid(),
  item_source text not null check (item_source in ('tasks', 'division_task_items')),
  item_id uuid not null,
  author text not null check (char_length(btrim(author)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists project_item_comments_item_idx
  on public.project_item_comments (item_source, item_id, created_at);

alter table public.project_item_comments enable row level security;

drop policy if exists "Allow all project item comment access"
  on public.project_item_comments;
create policy "Allow all project item comment access"
  on public.project_item_comments
  for all
  using (true)
  with check (true);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'project_item_comments'
    )
  then
    alter publication supabase_realtime add table public.project_item_comments;
  end if;
end $$;

commit;
