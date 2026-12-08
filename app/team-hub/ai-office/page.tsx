import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "AI Office | Understory",
  description: "See what each Understory AI teammate is working on right now.",
};

// The 3D office is the same renderer as the desktop app, copied into
// public/ai-office at build time. It reads /api/ai/office with the team
// member's session cookie and refreshes every 10 seconds.
export default function AiOfficePage() {
  return (
    <div className="flex h-[calc(100dvh-6rem)] min-h-[560px] flex-col gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-[#321D4B]">AI Office</h1>
        <p className="text-sm text-[#776581]">AI 同事而家喺邊個 brand 做緊乜，每 10 秒更新。撳個人打開嗰個 task，碌滑鼠 zoom、拖動行嚟行去，撳右上角「動態 log」睇記錄。</p>
      </div>
      <iframe
        src="/ai-office/index.html"
        title="AI Office"
        allowFullScreen
        className="w-full flex-1 overflow-hidden rounded-2xl border border-[#DED2E5] bg-[#101318]"
      />
    </div>
  );
}
