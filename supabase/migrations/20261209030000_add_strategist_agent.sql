-- Strategist: an eleventh AI Workspace agent for research, planning, strategy and performance reviews. It
-- replaces Research and Growth (both stay paused). Run by a worker on the team Mac (Claude Code with web
-- search and read-only connectors), on request. It never contacts anyone or changes anything.
begin;

alter table public.ai_agents drop constraint if exists ai_agents_key_check;
alter table public.ai_agents add constraint ai_agents_key_check
  check (key in ('operations', 'content', 'research', 'creative', 'growth', 'events', 'pm', 'video_editor', 'designer', 'media_buyer', 'strategist'));

insert into public.ai_agents (key, name, responsibility, visual_key) values
  ('strategist', 'Strategist', 'Research, planning and strategy on request: sourced findings, performance reviews and recommendations for a person to review.', 'strategist')
on conflict (key) do nothing;

insert into public.ai_agent_configs (agent_key, provider_routes, allowed_tools, approval_policy, schedule_config) values
  ('strategist',
   '{"primary":{"provider":"worker","model":"claude-code-research"}}',
   array[]::text[],
   'Read-only. Researches and recommends with sources; never messages clients, publishes, or changes ads, posts or records.',
   '{}')
on conflict (agent_key) do nothing;

update public.ai_agent_configs set enabled = false, updated_at = now() where agent_key in ('research', 'growth');
update public.ai_agents set responsibility = 'Paused: replaced by the Strategist.' where key in ('research', 'growth');

commit;
