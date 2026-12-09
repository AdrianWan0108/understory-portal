import type { Metadata } from "next";
import { OfficeFrame } from "./_components/OfficeFrame";

export const metadata: Metadata = {
  title: "AI Office | Understory",
  description: "Run the Understory AI team: see who is working on what, approve, ask for changes and hand out tasks.",
};

// The 3D office (desktop/ai-office, copied into public/ai-office at build
// time) is where the AI team is run from; actions use the person's AI
// Workspace sign-in. It refreshes every 10 seconds.
export default function AiOfficePage() {
  return (
    <div className="flex h-[calc(100dvh-6rem)] min-h-[560px] flex-col gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-[#321D4B]">AI Office</h1>
        <p className="text-sm text-[#776581]">撳 AI 同事睇佢做緊乜、批准、叫佢改或者派新 task；撳 Karen、Adrian、Gary、Sarah 睇有咩等緊佢哋。AI Workspace 而家係後台，淨係睇數據同設定。</p>
      </div>
      <OfficeFrame />
    </div>
  );
}
