-- Media Buyer: a tenth AI Workspace agent for Meta ads. Like the Video Editor and Designer it is run by a
-- worker on the team Mac (Claude Code with the Meta Ads connector, read-only tools only). It writes a weekly
-- report every Monday 09:00 Toronto, or one on request, with findings and recommended changes. It never
-- changes budgets, targeting, creatives or campaigns: every change is a proposal for a person to approve.
begin;

alter table public.ai_agents drop constraint if exists ai_agents_key_check;
alter table public.ai_agents add constraint ai_agents_key_check
  check (key in ('operations', 'content', 'research', 'creative', 'growth', 'events', 'pm', 'video_editor', 'designer', 'media_buyer'));

insert into public.ai_agents (key, name, responsibility, visual_key) values
  ('media_buyer', 'Media Buyer', 'Watches the Meta ad accounts: a weekly report on spend, results and problems, with recommended changes that a person approves before anything is touched.', 'media_buyer')
on conflict (key) do nothing;

insert into public.ai_agent_configs (agent_key, provider_routes, allowed_tools, approval_policy, schedule_config) values
  ('media_buyer',
   '{"primary":{"provider":"worker","model":"claude-code-meta-ads"}}',
   array[]::text[],
   'Read-only. Reports and recommends; never changes a budget, audience, creative, campaign or billing setting. Every change needs a person''s approval and is made by a person.',
   '{"weekly_report":{"day":"monday","time":"09:00","timezone":"America/Toronto"}}')
on conflict (agent_key) do nothing;

commit;
