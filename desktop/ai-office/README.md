# AI Office (desktop)

A small Mac app that shows the AI Workspace agents as staff in a 3D
office (three.js), so you can see at a glance who is working on which brand,
who is waiting for your approval, who is queued, who hit an error and who is
free. It refreshes every 10 seconds. Click a person to open that task in the
portal.

The floor has three offices: **Boardwalk** on the left, **Understory HQ** (the
biggest) in the middle and **MVP** on the right, joined by a stone road along
the front and corridors between them. Each office is painted in its brand
colour: a light brand-colour floor with the logo painted large in the middle
(`renderer/logos/`). An
agent walks to the zone of the brand its current task belongs to: the task's
client, or, when a task has no client, "MVP" or "Boardwalk" in its title.
Everything else is Understory's own work in HQ. Every office has the five client
stations and a library shelf (brand guides, past reports, briefs); HQ also has
finance, sales, ops, a glass meeting room and the lounge. Around the building
are a lawn, street trees and city towers.

The camera is a perspective view you can move around:

- Scroll, or pinch on a trackpad or phone, to zoom towards the pointer.
- Drag to move around; right-drag or Shift-drag to turn and tilt.
- The buttons at the bottom right zoom, turn, go back to the whole floor (⟲,
  or double-click, or `0`) and go full screen. `+`, `-` and the arrow keys
  work too.

When an agent starts a new task it first walks to that brand's library to pick
up the material, then on to its station. While a task's stage mentions reading
or gathering material (for example `reading_brand_guide`, `gathering_assets`,
`loading_context`) it stays at the library with 📚 攞緊資料.

| Role | Station and what they do while working |
| --- | --- |
| Designer (Creative Designer) | Draws at a drafting table with a cup of colour pens |
| PM (Project Manager, Event Planner) | Stands at the planning table and directs, clipboard in hand |
| Strategist (Research, Content) | Writes a mind map on the whiteboard |
| Video Editor | Cuts on two timeline screens, headphones on |
| Media Buyer (Growth Analyst) | Watches ad charts on screen |
| Ops (Operations) | Headset at the HQ desk |
| Ops & Finance | Taps a calculator over a stack of receipts (HQ) |
| Sales | On the phone at a standing desk (HQ) |

| State | Meaning |
| --- | --- |
| At the station, 做緊 + the task title | Working on a task |
| At the station, 排隊 N | Tasks queued |
| At the station, hand up, 等你批 | Waiting for your approval or input |
| At the station, 出錯 | Latest task failed |
| In the HQ lounge, 得閒 | Free |
| Faded, 未上線 | A planned role with no agent yet |
| Not in the office | Agent paused in AI Workspace Settings |

Each zone's sign shows how many agents are busy there, and active event plans
from AI Workspace → Events show as a card on their brand's sign (countdown,
progress, blocked and overdue counts). The log, the full agent list and the
event details open from **動態 log** in the top-right corner.

Add `?demo` to the Team Hub page URL of the office (`/ai-office/index.html?demo`)
to see it with made-up sample data.

## How it gets data

The same office is also a Team Hub page at `/team-hub/ai-office` for every signed-in team member (not guests). `scripts/sync-ai-office.mjs` copies `renderer/` and `web/` into `public/ai-office` before `next dev` and `next build`; the page reads the snapshot with the team session cookie.

The desktop app calls `GET /api/ai/office` on the portal with
`Authorization: Bearer <AI_OFFICE_TOKEN>`. That endpoint is read-only and
returns only agent names and states, task titles, stages and links, recent
event summaries and the IDs of tasks with a pending approval. It never returns
objectives, outputs, client data, costs or approval content, and the token
cannot change anything.

1. Generate a token of at least 32 characters, for example `openssl rand -hex 32`.
2. Add it as `AI_OFFICE_TOKEN` in the portal's Vercel environment variables and redeploy.
3. Open AI Office, enter the portal URL and the token. The token is stored with
   macOS Keychain encryption (`safeStorage`).

## Install on a Mac

The GitHub workflow **Build AI Office for Mac** builds the app on every change
under `desktop/ai-office`. Download the `AI-Office-mac` artifact from the run,
unzip it, and use `AI-Office-mac-arm64.zip` on Apple Silicon (M1 and later) or
`AI-Office-mac-x64.zip` on Intel Macs. Move **AI Office** into Applications.

The app is not notarised, so the first time macOS blocks it. Open **System
Settings → Privacy & Security** and choose **Open Anyway** (or right-click the
app and choose **Open**). After that it opens normally.

The **Office** menu has **Always on top**, **Open at login**, **Connection
settings…** and **Refresh now** (⌘R).

## Develop

```bash
cd desktop/ai-office
npm install
npm test        # state logic
npm start       # run the app
npm run dist:mac  # build unsigned .app bundles into dist/ (macOS)
```

## The real people

Karen and Adrian sit at desks in Understory HQ, Gary at MVP and Sarah at Boardwalk. An agent waiting for an
approval walks to whoever asked for the task (Karen by default) and stands at their desk with its hand up; an
agent waiting for a comment on a client task walks to that client's person. Their tag counts what is waiting.
Only working agents sit; queued and failed agents stand by their own desk.

## Running the team from the office

The AI Office is now where the team is run from; the AI Workspace is the backend (data, history, usage, settings).
Click an agent to see its task, open what it made, approve / ask for changes / reject, retry or cancel, or hand it a
new task. Click Karen, Adrian, Gary or Sarah (or the yellow "等你批" button) to see what is waiting for them. Every
action calls the portal's own `/api/ai/*` endpoints with the person's AI Workspace sign-in, so the same owner checks
apply; without a sign-in the office is read-only and shows a sign-in button. The desktop app opens the portal's
`/ai-office/index.html` directly (menu: Office ▸ Back to the office / Open the AI Workspace backend).

## People

Everyone in the office is one rigged, animated person built in Blender by
`blender/person.py`, exported to `renderer/models/person.glb`. The body is
the MakeHuman base mesh with its joints and skin weights, which the MakeHuman
team released as CC0 (makehumancommunity.org); the script downloads them once
into `blender/makehuman/`, which is not committed. To change the body or the
animations, edit the script and rebuild:

```sh
pip install bpy   # the Blender Python module (or run it with Blender)
python3 desktop/ai-office/blender/person.py desktop/ai-office/renderer/models/person.glb
```

The clips are Idle, Walk, SitType, SitIdle, Draw, Board, Direct, Phone, Calc,
Wave, Fetch, Lounge, Coffee and Upset. The office plays the right one for each
person's pose and task state and blends between them. It also colours each
person's skin, shirt, trousers and hair, picks a hair style, and adds glasses,
headphones, a beret, a tie, a pen, a phone or a clipboard. If the model can't
load, the office falls back to simple built-in people.
