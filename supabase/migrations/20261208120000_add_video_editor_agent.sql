-- Video Editor: an eighth AI Workspace agent. Its tasks are not sent to n8n: a worker on the team Mac
-- (desktop/video-worker) picks up queued video_editor tasks, builds a first-cut CapCut draft with vedit
-- (house style + the client's brand file), and reports progress through the signed task-events endpoint.
-- It never exports, uploads, schedules or publishes video; a person reviews and finishes the draft in CapCut.
begin;

alter table public.ai_agents drop constraint if exists ai_agents_key_check;
alter table public.ai_agents add constraint ai_agents_key_check
  check (key in ('operations', 'content', 'research', 'creative', 'growth', 'events', 'pm', 'video_editor'));

insert into public.ai_agents (key, name, responsibility, visual_key) values
  ('video_editor', 'Video Editor', 'Turns footage and a brief into a first-cut CapCut draft on the team Mac: edit plan first, then cuts, captions and music in the Understory house style and the client''s brand.', 'video_editor')
on conflict (key) do nothing;

insert into public.ai_agent_configs (agent_key, provider_routes, allowed_tools, approval_policy, schedule_config) values
  ('video_editor',
   '{"primary":{"provider":"worker","model":"vedit"}}',
   array[]::text[],
   'Drafts only, inside CapCut on the team Mac. Shares an edit plan before cutting. Never exports, uploads, schedules or publishes, and never overwrites a draft a person has edited by hand.',
   '{}')
on conflict (agent_key) do nothing;

commit;
