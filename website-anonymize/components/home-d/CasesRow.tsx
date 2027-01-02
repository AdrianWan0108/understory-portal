/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import styles from "./CasesRow.module.css";

// "Recent cases" is a set of pages. Each page is a board of 15 cells
// (5 across, 3 down) and every tile on it covers a rectangle of those cells.
// A case tile is one card holding the picture and its write-up; the leftover
// cells hold a number, a quote or a sticker.

type CaseKey =
  | "boardwalkRebrand"
  | "tomFord"
  | "theo"
  | "familyFunDay"
  | "rehabWeek"
  | "polestar"
  | "mvpWebsite"
  | "mvpRebrand"
  | "greenApricot";

type Case = {
  title: string;
  what: string;
  // TODO: placeholder copy. Replace with the real write-up for each project.
  description: string;
  image: string;
  alt: string;
  // Shown behind the picture while it loads.
  background?: string;
  // Which part of the picture stays in view when it's cropped, as a CSS
  // object-position. Centre if left out.
  focus?: string;
};

const CASES: Record<CaseKey, Case> = {
  boardwalkRebrand: {
    title: "Eye-Care Clinic Rebrand",
    what: "Logo and brand identity",
    description:
      "An independent eye-care clinic had great care but a look that didn't match it. We built a new identity around the sun on the water: a calm blue, a warm gold and a logo that works from storefront to business card. Now every touchpoint, from signage to social, feels like the same clinic.",
    image: "/home-d/work/boardwalk-rebranding.webp",
    alt: "Eye-care clinic rebrand: a blue, gold and white palette, a sun-over-water graphic and a business card",
    background: "#F3F1ED",
  },
  tomFord: {
    title: "Designer Eyewear Trunk Show",
    what: "Event campaign and promotion",
    description:
      "A one-night designer eyewear showcase at an eye-care clinic. We ran the invites, content and on-the-night shoot, turning a frame launch into an evening clients still talk about.",
    image: "/home-d/work/tom-ford-trunk-show.webp",
    alt: "Designer sunglasses on display for a clinic trunk show, one pair lit in colour",
  },
  theo: {
    title: "Independent Eyewear Trunk Show",
    what: "Event campaign and promotion",
    description:
      "Bold independent frames needed a bold night. We promoted it, filled the room and captured the colour for social.",
    image: "/home-d/work/theo-trunk-show.webp",
    alt: "Trays of colourful frames laid out for a clinic trunk show",
  },
  familyFunDay: {
    title: "Family Fun Day",
    what: "Event campaign",
    description:
      "An eye-care clinic took over the street for a day built around eye health and fun. We planned the activities, brought families in and shot the day, so the clinic became part of the neighbourhood, not just a shop on it.",
    image: "/home-d/work/family-fun-day.webp",
    alt: "Family Fun Day street festival: a child points at an eye chart on an easel that reads Vision ate, no crumbs, with tents and families along the street behind",
  },
  rehabWeek: {
    title: "Studio Anniversary Rehab Week",
    what: "Event campaign",
    description:
      "To mark a Pilates studio's anniversary, we turned a week of free rehab sessions into a community moment: the campaign, the bookings and the content from inside a full studio.",
    image: "/home-d/work/mvp-rehab-week.webp",
    alt: "A studio in motion, built to walk into: people moving through a Pilates studio during its anniversary rehab week",
    background: "#F1ECE4",
  },
  polestar: {
    title: "Pilates Teacher Training Program",
    what: "Student recruitment and content",
    description:
      "We marketed the program to recruit its students, and documented the training along the way.",
    image: "/home-d/work/polestar-teaching-program.webp",
    alt: "A hand holding a wooden keychain in front of a Pilates Teacher Training Host Site sign that reads Yes, you CAN.",
    // Keeps "Teacher Training" on the sign in view in the narrow L card.
    focus: "22% 50%",
  },
  mvpWebsite: {
    title: "Pilates Studio Website",
    what: "Website design",
    description:
      "A Pilates and rehab studio had outgrown a basic site. We designed one that feels like walking into the studio: real people, clear pricing and booking one click away.",
    image: "/home-d/work/mvp-website.webp",
    alt: "Angled, blurred screens from a Pilates studio website in green and off-white",
    background: "#DDE5DF",
  },
  mvpRebrand: {
    title: "Pilates Studio Rebrand",
    what: "Logo and brand identity",
    description:
      "A brand as steady as the studio: a green palette, a logo that moves, and one line that says it all, “Everyone is our MVP.”",
    image: "/home-d/work/mvp-rebranding.webp",
    alt: "Pilates studio rebrand: the MVP logo on white and green business cards, a four-colour green palette, and the line Everyone is our MVP",
    background: "#D3EBDD",
  },
  greenApricot: {
    title: "Artist Studio Website",
    what: "Website design",
    description:
      "This artist studio's work blends ink painting, calligraphy and craft. We built a bilingual site that lets each piece breathe, with deep reds and greens taken from the work itself.",
    image: "/home-d/work/green-apricot.webp",
    alt: "Angled, blurred screens from a bilingual artist studio website in deep reds and greens",
    background: "#16140F",
  },
};

// Where a tile sits on the board: "column / row" start and how many cells it
// covers each way. Columns run 1 to 5, rows 1 to 3.
type Place = { col: number; row: number; cols: number; rows: number };

type CaseTile = Place & {
  kind: "case";
  case: CaseKey;
  // Which side of the card the picture is on.
  picture: "left" | "right" | "top" | "bottom";
  // How the card's cells are shared out: picture cells, then write-up cells.
  split: readonly [number, number];
  // Roomier type for cards whose write-up has two cells to itself.
  roomy?: boolean;
  // L-shaped card two rows tall: write-up across the top row, picture down
  // the whole right column, and the cells below the write-up left open for
  // the tile that sits there.
  notched?: boolean;
};

type NumberTile = Place & {
  kind: "number";
  value: string;
  label: string;
  image: string;
};

type QuoteTile = Place & { kind: "quote"; text: string };

type StickerTile = Place & { kind: "sticker"; art: "star" | "badge" | "arrow" };

type Tile = CaseTile | NumberTile | QuoteTile | StickerTile;

const PAGES: readonly (readonly Tile[])[] = [
  // Page 1
  //   bw bw bw th 120K
  //   bw bw bw th star
  //   tf tf tf th quote
  [
    {
      kind: "case",
      case: "boardwalkRebrand",
      col: 1,
      row: 1,
      cols: 3,
      rows: 2,
      picture: "left",
      split: [2, 1],
      roomy: true,
    },
    {
      kind: "case",
      case: "theo",
      col: 4,
      row: 1,
      cols: 1,
      rows: 3,
      picture: "top",
      split: [2, 1],
    },
    {
      kind: "number",
      col: 5,
      row: 1,
      cols: 1,
      rows: 1,
      value: "120K+",
      label: "views on a single reel",
      image: "/home-d/blur-green.webp",
    },
    { kind: "sticker", art: "star", col: 5, row: 2, cols: 1, rows: 1 },
    {
      kind: "case",
      case: "tomFord",
      col: 1,
      row: 3,
      cols: 3,
      rows: 1,
      picture: "left",
      split: [3, 2],
    },
    {
      kind: "quote",
      col: 5,
      row: 3,
      cols: 1,
      rows: 1,
      text: "One team behind every part of it.",
    },
  ],
  // Page 2 (Teacher training is an L: write-up across the top, picture down the right)
  //   pl  pl  pl  ff ff
  //   mv  mv  pl  ff ff
  //   mv  mv  bdg ff ff
  [
    {
      kind: "case",
      case: "polestar",
      col: 1,
      row: 1,
      cols: 3,
      rows: 2,
      picture: "right",
      split: [1, 1],
      roomy: true,
      notched: true,
    },
    {
      kind: "case",
      case: "familyFunDay",
      col: 4,
      row: 1,
      cols: 2,
      rows: 3,
      picture: "top",
      split: [5, 2],
      roomy: true,
    },
    {
      kind: "case",
      case: "rehabWeek",
      col: 1,
      row: 2,
      cols: 2,
      rows: 2,
      picture: "left",
      split: [3, 2],
      roomy: true,
    },
    { kind: "sticker", art: "badge", col: 3, row: 3, cols: 1, rows: 1 },
  ],
  // Page 3
  //   mw mw arrow ga ga
  //   mw mw mr    ga ga
  //   quote quote mr ga ga
  [
    {
      kind: "case",
      case: "mvpWebsite",
      col: 1,
      row: 1,
      cols: 2,
      rows: 2,
      picture: "right",
      split: [1, 1],
      roomy: true,
    },
    { kind: "sticker", art: "arrow", col: 3, row: 1, cols: 1, rows: 1 },
    {
      kind: "case",
      case: "greenApricot",
      col: 4,
      row: 1,
      cols: 2,
      rows: 3,
      picture: "bottom",
      split: [2, 1],
      roomy: true,
    },
    {
      kind: "case",
      case: "mvpRebrand",
      col: 3,
      row: 2,
      cols: 1,
      rows: 2,
      picture: "top",
      split: [6, 7],
    },
    {
      kind: "quote",
      col: 1,
      row: 3,
      cols: 2,
      rows: 1,
      text: "The growth team a local business can't hire.",
    },
  ],
];

const STAR =
  "98.0,50.0 66.6,56.9 83.9,83.9 56.9,66.6 50.0,98.0 43.1,66.6 16.1,83.9 33.4,56.9 2.0,50.0 33.4,43.1 16.1,16.1 43.1,33.4 50.0,2.0 56.9,33.4 83.9,16.1 66.6,43.1";

// How long the old page takes to leave before the new one comes in.
const LEAVE_MS = 380;

function place(tile: Place, order: number): CSSProperties {
  return {
    gridColumn: `${tile.col} / span ${tile.cols}`,
    gridRow: `${tile.row} / span ${tile.rows}`,
    "--i": order,
  } as CSSProperties;
}

function CaseCardTile({ tile, order }: { tile: CaseTile; order: number }) {
  const item = CASES[tile.case];
  const sideways = tile.picture === "left" || tile.picture === "right";
  const pictureFirst = tile.picture === "left" || tile.picture === "top";
  const [pictureCells, textCells] = tile.split;
  const tracks = pictureFirst
    ? `${pictureCells}fr ${textCells}fr`
    : `${textCells}fr ${pictureCells}fr`;

  const picture = (
    <div
      className={styles.picture}
      style={{ background: item.background ?? "#2A1639" }}
    >
      <img
        src={item.image}
        alt={item.alt}
        className={styles.pictureImage}
        style={item.focus ? { objectPosition: item.focus } : undefined}
      />
    </div>
  );
  const text = (
    <div className={`${styles.text} ${tile.roomy ? styles.textRoomy : ""}`}>
      <div className={styles.textHead}>
        <h3 className={styles.title}>{item.title}</h3>
        <p className={styles.what}>{item.what}</p>
      </div>
      <p className={styles.description}>{item.description}</p>
    </div>
  );

  if (tile.notched) {
    return (
      <article
        className={`${styles.tile} ${styles.card} ${styles.cardNotched}`}
        style={
          {
            ...place(tile, order),
            "--cols": tile.cols,
            gridTemplateColumns: `${tile.cols - 1}fr 1fr`,
          } as CSSProperties
        }
      >
        <span className={styles.notchTop} aria-hidden="true"></span>
        <span className={styles.notchSide} aria-hidden="true"></span>
        <span className={styles.notchFillet} aria-hidden="true"></span>
        {text}
        {picture}
      </article>
    );
  }

  return (
    <article
      className={`${styles.tile} ${styles.card}`}
      style={{
        ...place(tile, order),
        ...(sideways
          ? { gridTemplateColumns: tracks }
          : { gridTemplateRows: tracks }),
      }}
    >
      {pictureFirst ? (
        <>
          {picture}
          {text}
        </>
      ) : (
        <>
          {text}
          {picture}
        </>
      )}
    </article>
  );
}

function Sticker({ art }: { art: StickerTile["art"] }) {
  if (art === "star") {
    return (
      <div className={`${styles.sticker} ${styles.stickerGold}`}>
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          className={`${styles.stickerArt} ${styles.spinSlow}`}
        >
          <polygon points={STAR} fill="#1E1030" />
        </svg>
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          className={styles.stickerStarSmall}
        >
          <polygon points={STAR} fill="#F6F1E7" />
        </svg>
      </div>
    );
  }
  if (art === "badge") {
    return (
      <div className={`${styles.sticker} ${styles.stickerPlum}`}>
        <svg
          aria-hidden="true"
          viewBox="0 0 200 200"
          className={`${styles.stickerArt} ${styles.spinSlow}`}
        >
          <defs>
            <path
              id="cases-badge-ring"
              d="M100,100 m-72,0 a72,72 0 1,1 144,0 a72,72 0 1,1 -144,0"
            />
          </defs>
          <text className={styles.badgeText} fill="#F6F1E7">
            <textPath href="#cases-badge-ring" textLength="440">
              UNDERSTORY · ONE TEAM · LOCAL GROWTH ·
            </textPath>
          </text>
        </svg>
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          className={styles.badgeStar}
        >
          <polygon points={STAR} fill="#E9B44C" />
        </svg>
      </div>
    );
  }
  return (
    <div className={`${styles.sticker} ${styles.stickerGreen}`}>
      <img src="/home-d/blur-green.webp" alt="" className={styles.cover} />
      <svg
        aria-hidden="true"
        viewBox="0 0 200 70"
        fill="none"
        stroke="#F6F1E7"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={styles.stickerArrow}
      >
        <path d="M6 44 C26 8 44 8 50 34 S78 62 92 30 S124 10 132 36 S160 52 186 34" />
        <path d="M170 22 L188 34 L168 46" />
      </svg>
    </div>
  );
}

function BoardTile({ tile, order }: { tile: Tile; order: number }) {
  if (tile.kind === "case") {
    return <CaseCardTile tile={tile} order={order} />;
  }
  if (tile.kind === "number") {
    return (
      <div
        className={`${styles.tile} ${styles.number}`}
        style={place(tile, order)}
      >
        <img src={tile.image} alt="" className={styles.cover} />
        <div className={styles.numberShade}></div>
        <span className={styles.numberValue}>{tile.value}</span>
        <span className={styles.numberLabel}>{tile.label}</span>
      </div>
    );
  }
  if (tile.kind === "quote") {
    return (
      <div
        className={`${styles.tile} ${styles.quote} ${tile.cols > 1 ? styles.quoteWide : ""}`}
        style={place(tile, order)}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          className={styles.quoteStar}
        >
          <polygon points={STAR} fill="#E9B44C" />
        </svg>
        <p className={styles.quoteText}>{tile.text}</p>
      </div>
    );
  }
  return (
    <div className={styles.tile} style={place(tile, order)}>
      <Sticker art={tile.art} />
    </div>
  );
}

export function CasesRow() {
  const boardRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [page, setPage] = useState(0);
  // "out" while the current page is leaving, "in" once the next one is up.
  const [phase, setPhase] = useState<"in" | "out">("in");
  // The first page waits until the board scrolls into view before coming in.
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const board = boardRef.current;
    if (!board || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    observer.observe(board);
    return () => observer.disconnect();
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const go = (direction: 1 | -1) => {
    if (phase === "out") return;
    const next = (page + direction + PAGES.length) % PAGES.length;
    setPhase("out");
    timerRef.current = setTimeout(() => {
      setPage(next);
      setPhase("in");
    }, LEAVE_MS);
  };

  const state = !seen ? styles.waiting : phase === "out" ? styles.leaving : "";

  return (
    <div className={styles.wrap}>
      <div className={styles.head}>
        <h2 className={styles.heading}>Recent cases</h2>
        <div className={styles.headSide}>
          <p className={styles.intro}>
            Recent projects, one team behind every part of them.
          </p>
          <div className={styles.pager}>
            <button
              type="button"
              aria-label="Previous page of cases"
              onClick={() => go(-1)}
              className={styles.arrow}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M19 12H5M11 6l-6 6 6 6" />
              </svg>
            </button>
            <span className={styles.count} aria-live="polite">
              <span className={styles.countNow}>
                {String(page + 1).padStart(2, "0")}
              </span>
              <span aria-hidden="true"> / </span>
              <span className={styles.srOnly}> of </span>
              {String(PAGES.length).padStart(2, "0")}
            </span>
            <button
              type="button"
              aria-label="Next page of cases"
              onClick={() => go(1)}
              className={styles.arrow}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </button>
          </div>
        </div>
      </div>
      <div
        ref={boardRef}
        role="group"
        aria-label={`Recent cases, page ${page + 1} of ${PAGES.length}`}
        className={`${styles.board} ${state}`}
      >
        {PAGES[page].map((tile, index) => (
          <BoardTile
            key={`${page}-${tile.kind}-${tile.col}-${tile.row}`}
            tile={tile}
            order={index}
          />
        ))}
      </div>
    </div>
  );
}
