-- One morning brief instead of two: the Project Manager's daily brief now
-- carries the event plans (planning or live), and the Event Planner's own daily
-- check is paused. The Events board in AI Workspace is unchanged.
update public.ai_agent_configs
set allowed_tools = array(select distinct unnest(allowed_tools || array['events']::text[]) order by 1),
    updated_at = now()
where agent_key = 'pm' and not ('events' = any(allowed_tools));

update public.ai_agent_configs
set enabled = false,
    schedule_config = '{}'::jsonb,
    updated_at = now()
where agent_key = 'events';

update public.ai_agents
set responsibility = 'Paused: its daily event check is now part of the Project Manager''s morning brief. The Events board still works.'
where key = 'events';
