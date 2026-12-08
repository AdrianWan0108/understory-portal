-- Project Manager: a seventh AI Workspace agent that takes an instruction,
-- splits it into role steps for the other agents and people, and sends one
-- daily brief on what is overdue, due soon, blocked or stuck. Read-only on
-- Projects and posts; it only creates AI Workspace tasks for other agents.
begin;

alter table public.ai_agents drop constraint if exists ai_agents_key_check;
alter table public.ai_agents add constraint ai_agents_key_check
  check (key in ('operations', 'content', 'research', 'creative', 'growth', 'events', 'pm'));

insert into public.ai_agents (key, name, responsibility, visual_key) values
  ('pm', 'Project Manager', 'Takes instructions, splits them into tasks for each role, tracks deadlines and chases what is overdue or stuck. Sends one daily brief.', 'pm')
on conflict (key) do nothing;

insert into public.ai_agent_configs (agent_key, provider_routes, allowed_tools, approval_policy, schedule_config) values
  ('pm',
   '{"primary":{"provider":"anthropic","model":"claude-sonnet-5-5"},"brief":{"provider":"anthropic","model":"claude-haiku-5-5"}}',
   array['pm_board', 'projects', 'tasks'],
   'Plans and chases only. May create AI Workspace tasks for other agents; never messages clients, publishes, schedules, changes ads or commits to deadlines with clients.',
   '{"daily_brief":{"time":"09:00","timezone":"America/Toronto","skip_model_when_unchanged":true}}')
on conflict (agent_key) do nothing;

commit;
