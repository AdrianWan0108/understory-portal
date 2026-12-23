export type ClientBrandProfile = {
  name: string;
  logoUrl: string;
  palette: Array<{
    name: string;
    hex: string;
  }>;
};

const CLIENT_BRANDS: Record<string, ClientBrandProfile> = {
  "unknown-dancecrew": {
    name: "Unknown Dance Crew",
    logoUrl: "/unknown-dancecrew-logo.jpeg",
    palette: [
      { name: "Midnight navy", hex: "#071B3D" },
      { name: "Crew blue", hex: "#173E73" },
      { name: "Steel silver", hex: "#98A4B6" },
      { name: "Bright silver", hex: "#D7DCE4" },
    ],
  },
};

export function clientBrandProfile(
  slug: string | null | undefined,
): ClientBrandProfile | null {
  return slug ? CLIENT_BRANDS[slug] ?? null : null;
}

/**
 * Brand mark drawn faintly behind the Projects work area. `invert` is for
 * logos supplied light-on-dark (the mark is flipped so it reads on a light
 * page). Clients without a logo file get the colour treatment only.
 */
export type ClientBrandMark = {
  src: string;
  width: number;
  height: number;
  invert?: boolean;
};

const CLIENT_MARKS: Record<string, ClientBrandMark> = {
  mvp: { src: "/ai-office/logos/mvp.png", width: 1024, height: 320 },
  boardwalk: { src: "/ai-office/logos/boardwalk.png", width: 1024, height: 295 },
  "red-house": {
    src: "/red-house-logo.png",
    width: 720,
    height: 720,
    invert: true,
  },
  "unknown-dancecrew": {
    src: "/unknown-dancecrew-logo.jpeg",
    width: 566,
    height: 503,
    invert: true,
  },
};

export function clientBrandMark(slug: string | null | undefined): ClientBrandMark | null {
  return slug ? CLIENT_MARKS[slug] ?? null : null;
}

/** Main brand colour per client, for small client badges (pickers, lists). */
const CLIENT_COLORS: Record<string, string> = {
  understory: "#7D4698",
  mvp: "#518A6C",
  boardwalk: "#3A6B8A",
  "red-house": "#AD0217",
  "unknown-dancecrew": "#173E73",
};

/** Muted fallbacks for clients without brand colours on file. */
const FALLBACK_COLORS = ["#5F6B7A", "#7A6A58", "#5D7268", "#6E5F7D", "#7B5F66"];

export function isUnderstoryClient(slug: string, name?: string) {
  return slug === "understory" || name?.trim().toLowerCase() === "understory";
}

export function clientBrandColor(slug: string) {
  if (CLIENT_COLORS[slug]) return CLIENT_COLORS[slug];
  let hash = 0;
  for (const char of slug) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}
