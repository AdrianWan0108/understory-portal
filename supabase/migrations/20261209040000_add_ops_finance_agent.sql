-- Ops & Finance: a twelfth AI Workspace agent for admin and finance, replacing Operations (paused). Run by a
-- worker on the team Mac: every Monday 09:00 Toronto (or on request) it writes a read-only brief with staff
-- hours, staff invoices waiting to be paid, bills and invoices found in the finance inbox (Zoho Mail, read
-- only) and reminders. It never pays, invoices, emails anyone or changes a record.
begin;

alter table public.ai_agents drop constraint if exists ai_agents_key_check;
alter table public.ai_agents add constraint ai_agents_key_check
  check (key in ('operations', 'content', 'research', 'creative', 'growth', 'events', 'pm', 'video_editor', 'designer', 'media_buyer', 'strategist', 'ops_finance'));

insert into public.ai_agents (key, name, responsibility, visual_key) values
  ('ops_finance', 'Ops & Finance', 'Admin and finance: a weekly brief on staff hours, invoices waiting to be paid, bills in the inbox and payroll reminders.', 'ops_finance')
on conflict (key) do nothing;

insert into public.ai_agent_configs (agent_key, provider_routes, allowed_tools, approval_policy, schedule_config) values
  ('ops_finance',
   '{"primary":{"provider":"worker","model":"claude-code-ops"}}',
   array[]::text[],
   'Read-only. Never pays, creates invoices or bills, emails anyone or changes payroll, invoices or records; a person does all of that.',
   '{"weekly_brief":{"day":"monday","time":"09:00","timezone":"America/Toronto"}}')
on conflict (agent_key) do nothing;

update public.ai_agent_configs set enabled = false, updated_at = now() where agent_key = 'operations';
update public.ai_agents set responsibility = 'Paused: replaced by Ops & Finance (admin and finance) and the Project Manager (projects and deadlines).' where key = 'operations';

commit;
