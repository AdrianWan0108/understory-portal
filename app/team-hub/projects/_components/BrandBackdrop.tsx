"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { clientBrandMark } from "@/lib/client-branding";

/**
 * The selected client's brand behind the work views: a tint of the brand's
 * colours, a strip of its palette, and its logo as a faint watermark. All
 * colours come from the client theme tokens set by ProjectThemeProvider.
 */
export function BrandBackdrop({ client, children }: { client: string; children: ReactNode }) {
  const mark = clientBrandMark(client);

  return (
    <div
      className="relative isolate flex min-h-[min(62vh,580px)] flex-col overflow-hidden rounded-2xl border border-[var(--border)]"
      style={{ backgroundColor: "color-mix(in srgb, var(--muted) 45%, var(--background))" }}
    >
      <div aria-hidden="true" className="flex h-1.5">
        <span className="flex-[3]" style={{ backgroundColor: "var(--primary)" }} />
        <span className="flex-[2]" style={{ backgroundColor: "var(--secondary)" }} />
        <span className="flex-1" style={{ backgroundColor: "var(--accent)" }} />
        <span className="flex-1" style={{ backgroundColor: "var(--foreground)" }} />
      </div>

      {mark && (
        <Image
          src={mark.src}
          alt=""
          aria-hidden="true"
          width={mark.width}
          height={mark.height}
          priority={false}
          draggable={false}
          className="pointer-events-none absolute bottom-6 right-6 -z-10 h-auto max-h-[calc(100%-3.5rem)] w-auto max-w-[min(42%,520px)] select-none"
          style={{
            opacity: mark.invert ? 0.1 : 0.09,
            mixBlendMode: "multiply",
            filter: mark.invert
              ? "invert(1) grayscale(1) contrast(1.8) brightness(1.2)"
              : undefined,
          }}
        />
      )}

      <div className="flex-1 p-4">{children}</div>
    </div>
  );
}
