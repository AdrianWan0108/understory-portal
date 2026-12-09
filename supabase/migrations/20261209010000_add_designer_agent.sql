-- Designer: a ninth AI Workspace agent that replaces Creative for design work. Like the Video Editor, its
-- tasks are not sent to n8n: the design worker on the team Mac picks up queued designer tasks and has Claude
-- make the post, carousel, story or deck page in Figma from the client's brand file, then reports the Figma
-- link through the task-events RPC. Nothing is exported, published or sent to a client. Creative is paused.
begin;

alter table public.ai_agents drop constraint if exists ai_agents_key_check;
alter table public.ai_agents add constraint ai_agents_key_check
  check (key in ('operations', 'content', 'research', 'creative', 'growth', 'events', 'pm', 'video_editor', 'designer'));

insert into public.ai_agents (key, name, responsibility, visual_key) values
  ('designer', 'Designer', 'Makes posts, carousels, stories and deck pages in Figma from a brief and the client''s brand guide, on the team Mac, for a person to review.', 'designer')
on conflict (key) do nothing;

insert into public.ai_agent_configs (agent_key, provider_routes, allowed_tools, approval_policy, schedule_config) values
  ('designer',
   '{"primary":{"provider":"worker","model":"claude-code-figma"}}',
   array[]::text[],
   'Drafts only, in Figma. Never exports, uploads, schedules, publishes or sends anything to a client; a person reviews the Figma file.',
   '{}')
on conflict (agent_key) do nothing;

update public.ai_agent_configs set enabled = false, updated_at = now() where agent_key = 'creative';
update public.ai_agents set responsibility = 'Paused: replaced by the Designer.' where key = 'creative';

commit;
