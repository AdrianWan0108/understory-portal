"use client";

import { useEffect } from "react";
import { supabase } from "@/lib/supabase";

declare global {
  interface Window { __officeAccessToken?: () => Promise<string | null> }
}

// The office in the frame asks this page for the signed-in person's AI
// Workspace token; supabase-js here keeps it refreshed.
export function OfficeFrame() {
  useEffect(() => {
    window.__officeAccessToken = async () => (await supabase.auth.getSession()).data.session?.access_token ?? null;
    return () => { delete window.__officeAccessToken; };
  }, []);
  return (
    <iframe
      src="/ai-office/index.html"
      title="AI Office"
      allowFullScreen
      className="w-full flex-1 overflow-hidden rounded-2xl border border-[#DED2E5] bg-[#101318]"
    />
  );
}
