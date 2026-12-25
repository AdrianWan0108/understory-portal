-- Projects: sprints plan whole tasks (a content calendar, a research log,
-- a landing page) rather than single posts.
--
-- Adds sprint_id to division_tasks. Deleting a sprint returns its tasks to
-- the backlog. Needs 20261222000000_add_strategy_division_and_sprints.sql.
-- Safe to run again.

begin;

alter table public.division_tasks
  add column if not exists sprint_id uuid
    references public.project_sprints(id) on delete set null;

create index if not exists division_tasks_sprint_idx
  on public.division_tasks (sprint_id) where sprint_id is not null;

-- Projects refreshes live when a task moves between sprints.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'division_tasks'
    )
  then
    alter publication supabase_realtime add table public.division_tasks;
  end if;
end $$;

commit;
