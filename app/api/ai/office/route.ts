import type { NextRequest } from "next/server";
import { aiActor, aiError } from "@/lib/ai-workspace/server";
import { verifyOfficeToken } from "@/lib/ai-workspace/office-token";
import { loadOfficeSnapshot } from "@/lib/ai-workspace/office-snapshot";
import { TEAM_SESSION_COOKIE, getTeamMemberIdentityForUsername } from "@/lib/team-auth";

export const runtime = "nodejs";

// Status snapshot for the AI Office: the static office token, a signed-in team
// member's Team Hub cookie (guests are refused) or an AI Workspace session.
export async function GET(request: NextRequest) {
  const hasToken = verifyOfficeToken(process.env.AI_OFFICE_TOKEN ?? "", request.headers.get("authorization"));
  const teamMember = getTeamMemberIdentityForUsername(request.cookies.get(TEAM_SESSION_COOKIE)?.value);
  // The office page also sends the person's AI Workspace session, so the
  // desktop app needs no Team Hub cookie once they have signed in.
  const actor = !hasToken && !teamMember ? await aiActor(request).catch(() => null) : null;
  if (!hasToken && !teamMember && !actor) return aiError("Invalid office token.", 401);
  const snapshot = await loadOfficeSnapshot(request.nextUrl.origin);
  if (!snapshot) return aiError("Could not load AI Office.", 500);
  return Response.json(snapshot, { headers: { "Cache-Control": "no-store" } });
}
