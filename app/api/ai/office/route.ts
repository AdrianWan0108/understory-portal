import type { NextRequest } from "next/server";
import { aiError } from "@/lib/ai-workspace/server";
import { verifyOfficeToken } from "@/lib/ai-workspace/office-token";
import { loadOfficeSnapshot } from "@/lib/ai-workspace/office-snapshot";
import { TEAM_SESSION_COOKIE, getTeamMemberIdentityForUsername } from "@/lib/team-auth";

export const runtime = "nodejs";

// Read-only status snapshot for the AI Office. The desktop app sends the
// static office token; the Team Hub page relies on the signed-in team member's
// session cookie (guests are refused).
export async function GET(request: NextRequest) {
  const hasToken = verifyOfficeToken(process.env.AI_OFFICE_TOKEN ?? "", request.headers.get("authorization"));
  const teamMember = getTeamMemberIdentityForUsername(request.cookies.get(TEAM_SESSION_COOKIE)?.value);
  if (!hasToken && !teamMember) return aiError("Invalid office token.", 401);
  const snapshot = await loadOfficeSnapshot(request.nextUrl.origin);
  if (!snapshot) return aiError("Could not load AI Office.", 500);
  return Response.json(snapshot, { headers: { "Cache-Control": "no-store" } });
}
