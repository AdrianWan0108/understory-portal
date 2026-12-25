import type { CSSProperties, ReactNode } from "react";
import type { Division } from "@/lib/division-tasks";

/*
 * Colour illustrations on the Projects section tiles. Each one animates
 * while its tile (.section-tile) is hovered or focused; see the "Section
 * tile art" block in globals.css.
 */

type ArtKind = Division | "sprints";

const INK = "#1E1030";
const YELLOW = "#F5C443";
const PINK = "#F0567A";
const BLUE = "#3B7DD8";
const GREEN = "#3FB37F";
const ORANGE = "#F08A3C";
const PURPLE = "#7D4698";

const at = (ms: number) => ({ animationDelay: `${ms}ms` }) as CSSProperties;
const burst = (dx: number, dy: number, ms: number) =>
  ({ "--dx": `${dx}px`, "--dy": `${dy}px`, animationDelay: `${ms}ms` }) as CSSProperties;

function Heart({ x, y, delay, fill }: { x: number; y: number; delay: number; fill: string }) {
  return (
    <path
      className="art-fx art-float"
      style={at(delay)}
      fill={fill}
      d={`M${x} ${y + 5}c-4-3.5-7-6-7-9.5a3.6 3.6 0 0 1 7-1.2 3.6 3.6 0 0 1 7 1.2c0 3.5-3 6-7 9.5Z`}
    />
  );
}

const ART: Record<ArtKind, ReactNode> = {
  sprints: (
    <>
      <circle cx="50" cy="52" r="36" fill="#EFE6F7" />
      <g className="art-spin">
        <path d="M20 52a30 30 0 0 1 51-21.5" fill="none" stroke={PURPLE} strokeWidth="9" strokeLinecap="round" />
        <path d="M80 52a30 30 0 0 1-51 21.5" fill="none" stroke={YELLOW} strokeWidth="9" strokeLinecap="round" />
        <path d="M64 18l14 12-17 6Z" fill={PURPLE} />
        <path d="M36 86l-14-12 17-6Z" fill={YELLOW} />
      </g>
      <circle className="art-pop" cx="50" cy="52" r="8" fill={PINK} />
    </>
  ),
  "social-media": (
    <>
      <defs>
        <linearGradient id="art-insta" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#FEC053" />
          <stop offset="0.45" stopColor="#F2203E" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
      </defs>
      <rect x="16" y="22" width="66" height="66" rx="20" fill="url(#art-insta)" />
      <circle className="art-focus" cx="49" cy="55" r="16" fill="none" stroke="#fff" strokeWidth="7" />
      <circle className="art-flash" cx="68" cy="36" r="4.5" fill="#fff" />
      <Heart x={30} y={8} delay={100} fill={PINK} />
      <Heart x={56} y={4} delay={450} fill="#FF8FAB" />
      <Heart x={80} y={12} delay={800} fill={PINK} />
    </>
  ),
  website: (
    <>
      <rect x="10" y="18" width="80" height="66" rx="10" fill="#fff" stroke="#DCE6F5" strokeWidth="2" />
      <path d="M10 28a10 10 0 0 1 10-10h60a10 10 0 0 1 10 10v6H10Z" fill={BLUE} />
      <circle cx="20" cy="26" r="3" fill={PINK} />
      <circle cx="29" cy="26" r="3" fill={YELLOW} />
      <circle cx="38" cy="26" r="3" fill={GREEN} />
      <rect className="art-load" x="10" y="34" width="80" height="4" fill={YELLOW} />
      <rect className="art-fx art-rise" style={at(100)} x="18" y="44" width="28" height="22" rx="4" fill="#BFD6F6" />
      <rect className="art-fx art-rise" style={at(220)} x="52" y="45" width="30" height="5" rx="2.5" fill={BLUE} />
      <rect className="art-fx art-rise" style={at(320)} x="52" y="55" width="22" height="5" rx="2.5" fill="#BFD6F6" />
      <rect className="art-fx art-rise" style={at(420)} x="18" y="72" width="44" height="5" rx="2.5" fill="#BFD6F6" />
      <path
        className="art-cursor"
        fill={INK}
        stroke="#fff"
        strokeWidth="2"
        strokeLinejoin="round"
        d="M66 62l18 7-7.5 2.5 5 8.5-4 2.5-5-8.5-6 5Z"
      />
    </>
  ),
  ads: (
    <>
      <g className="art-shake">
        <path d="M14 50l46-20v44L14 58Z" fill={ORANGE} />
        <rect x="8" y="48" width="12" height="12" rx="3" fill="#C45E1C" />
        <path d="M60 30c8 0 14 10 14 22s-6 22-14 22Z" fill="#FFB27A" />
        <path d="M24 58l6 22h12l-8-24Z" fill={INK} />
      </g>
      <path className="art-fx art-wave" style={at(0)} d="M80 40a14 14 0 0 1 0 24" fill="none" stroke={YELLOW} strokeWidth="6" strokeLinecap="round" />
      <path className="art-fx art-wave" style={at(220)} d="M88 32a26 26 0 0 1 0 40" fill="none" stroke={PINK} strokeWidth="6" strokeLinecap="round" />
      <path className="art-fx art-wave" style={at(440)} d="M96 24a38 38 0 0 1 0 56" fill="none" stroke={PURPLE} strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  branding: (
    <>
      <path
        d="M50 12a38 38 0 1 0 0 76h6a9 9 0 0 0 0-18h-6a9 9 0 0 1 0-18h15a23 23 0 0 0 23-23C88 20 72 12 50 12Z"
        fill="#F6E3C4"
        stroke="#E2C495"
        strokeWidth="2"
      />
      <circle className="art-pop" style={at(0)} cx="30" cy="38" r="7" fill={PINK} />
      <circle className="art-pop" style={at(160)} cx="44" cy="25" r="7" fill={YELLOW} />
      <circle className="art-pop" style={at(320)} cx="62" cy="26" r="7" fill={BLUE} />
      <circle className="art-pop" style={at(480)} cx="28" cy="58" r="7" fill={GREEN} />
      <g className="art-paint">
        <rect x="70" y="52" width="7" height="34" rx="3.5" transform="rotate(20 73 69)" fill="#B9773F" />
        <path d="M70 46c4-6 12-5 12 1l-2 7-9-2Z" fill={PURPLE} />
      </g>
    </>
  ),
  event: (
    <>
      <rect x="14" y="20" width="72" height="66" rx="10" fill="#fff" stroke="#F1D9D9" strokeWidth="2" />
      <path d="M14 30a10 10 0 0 1 10-10h52a10 10 0 0 1 10 10v10H14Z" fill="#E5484D" />
      <rect x="28" y="12" width="7" height="16" rx="3.5" fill={INK} />
      <rect x="65" y="12" width="7" height="16" rx="3.5" fill={INK} />
      <path
        className="art-fx art-line"
        style={at(200)}
        pathLength={1}
        d="M34 63l10 10 22-24"
        fill="none"
        stroke={GREEN}
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle className="art-fx art-burst" style={burst(-34, -30, 450)} cx="50" cy="60" r="4" fill={YELLOW} />
      <circle className="art-fx art-burst" style={burst(34, -34, 470)} cx="50" cy="60" r="4" fill={BLUE} />
      <rect className="art-fx art-burst" style={burst(-40, 4, 490)} x="47" y="57" width="7" height="7" rx="1.5" fill={PINK} />
      <rect className="art-fx art-burst" style={burst(40, 0, 510)} x="47" y="57" width="7" height="7" rx="1.5" fill={PURPLE} />
      <circle className="art-fx art-burst" style={burst(0, -42, 530)} cx="50" cy="60" r="3.5" fill={ORANGE} />
    </>
  ),
  strategy: (
    <>
      <circle cx="46" cy="56" r="34" fill="#E5484D" />
      <circle cx="46" cy="56" r="25" fill="#fff" />
      <circle cx="46" cy="56" r="16" fill="#E5484D" />
      <circle cx="46" cy="56" r="7" fill="#fff" />
      <circle className="art-fx art-ripple" style={at(500)} cx="46" cy="56" r="16" fill="none" stroke={YELLOW} strokeWidth="4" />
      <circle className="art-fx art-ripple" style={at(750)} cx="46" cy="56" r="16" fill="none" stroke={YELLOW} strokeWidth="4" />
      <g className="art-hit">
        <path d="M47 55l34-34" stroke={INK} strokeWidth="5" strokeLinecap="round" />
        <path d="M78 12l12 2-4 4 2 12-10-8Z" fill={YELLOW} />
        <path d="M86 18l6 6-8 2Z" fill={GREEN} />
      </g>
    </>
  ),
};

export function SectionArt({ kind }: { kind: ArtKind }) {
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      className="section-art size-full overflow-visible"
    >
      {ART[kind]}
    </svg>
  );
}
