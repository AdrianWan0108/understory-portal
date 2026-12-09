import type { NextRequest } from "next/server";
import { aiAdmin, aiError } from "@/lib/ai-workspace/server";
import { pmMeetingsToolRequestSchema } from "@/lib/ai-workspace/schemas";
import { verifyAiPayload } from "@/lib/ai-workspace/signatures";
import { personMatcher } from "@/lib/ai-workspace/pm-day";

export const runtime = "nodejs";

// Save meetings for the Project Manager: from a Slack message the PM read, or
// from a calendar sync. A meeting with an external id is updated in place, so
// a calendar can be synced again and again. Attendee names are matched to team
// usernames ("Karen" -> "Understory_Karen") so reminders reach the right DMs.
export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (!verifyAiPayload({
    secret: process.env.N8N_PORTAL_SHARED_SECRET ?? "",
    timestamp: request.headers.get("x-ai-timestamp"),
    signature: request.headers.get("x-ai-signature"),
    body: raw,
  })) return aiError("Invalid integration signature.", 401);
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return aiError("Invalid JSON.", 400); }
  const parsed = pmMeetingsToolRequestSchema.safeParse(payload);
  if (!parsed.success) return aiError("Invalid pm_meetings request.", 400);

  const admin = aiAdmin();
  const [{ data: profiles }, { data: clients }] = await Promise.all([
    admin.from("profiles").select("team_username, full_name").in("role", ["owner", "staff"]),
    admin.from("clients").select("id, name"),
  ]);
  const usernameFor = (name: string) => {
    const matches = personMatcher(name);
    const profile = (profiles ?? []).find((row) => matches(row.team_username) || matches(row.full_name));
    return profile?.team_username ?? name;
  };
  const clientFor = (name: string | null | undefined) => {
    const wanted = String(name ?? "").trim().toLowerCase();
    if (!wanted) return null;
    return (clients ?? []).find((row) => String(row.name).toLowerCase() === wanted)?.id
      ?? (clients ?? []).find((row) => String(row.name).toLowerCase().includes(wanted) || wanted.includes(String(row.name).toLowerCase()))?.id
      ?? null;
  };

  const saved: Array<{ id: string; title: string; starts_at: string; attendees: string[] }> = [];
  for (const meeting of parsed.data.meetings) {
    const row = {
      title: meeting.title, starts_at: meeting.starts_at, ends_at: meeting.ends_at ?? null,
      client_id: meeting.client_id ?? clientFor(meeting.client_name), project_id: meeting.project_id ?? null,
      attendees: [...new Set(meeting.attendees.map(usernameFor))], agenda: meeting.agenda ?? null, location: meeting.location ?? null,
      source: meeting.source, external_id: meeting.external_id ?? null, status: meeting.status, updated_at: new Date().toISOString(),
    };
    let result;
    if (row.external_id) {
      const { data: existing } = await admin.from("pm_meetings").select("id, starts_at").eq("source", row.source).eq("external_id", row.external_id).maybeSingle();
      // A moved meeting gets a fresh reminder.
      const moved = existing && Date.parse(existing.starts_at) !== Date.parse(row.starts_at);
      result = existing
        ? await admin.from("pm_meetings").update({ ...row, ...(moved ? { hour_reminder_sent_at: null } : {}) }).eq("id", existing.id).select("id, title, starts_at, attendees").single()
        : await admin.from("pm_meetings").insert(row).select("id, title, starts_at, attendees").single();
    } else {
      result = await admin.from("pm_meetings").insert(row).select("id, title, starts_at, attendees").single();
    }
    if (result.error || !result.data) return aiError("Could not save the meeting.", 500);
    saved.push(result.data);
  }
  return Response.json({ schema_version: 1, tool: "pm_meetings", meetings: saved });
}
