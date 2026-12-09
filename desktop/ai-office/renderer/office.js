// 3D office (perspective camera you can zoom, pan and turn) split into three brand zones: Understory HQ, Boardwalk
// and MVP. Each agent walks to the zone of the brand its current task belongs
// to and works at its role's station: the designer draws at a drafting table,
// the PM directs at a planning table, the strategist maps ideas on a
// whiteboard, the video editor cuts on a timeline, the media buyer watches ad
// charts, finance taps a calculator and sales is on the phone. Name tags,
// what each agent is doing and the zone signs are HTML on top of the canvas.
// The log, the agent list and event details live in a drawer opened on demand.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";

const { STATES, ZONES, ROLES, CLIENT_ROLES, deriveOffice, zoneCounts, deriveEventBoards, pmDutyLines, applyPmDuty, ago, label } = window.OfficeState;
const POLL_MS = 10000;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const host = document.getElementById("stage");
const tagLayer = document.getElementById("tags");
const tooltip = document.getElementById("tooltip");

// ---------- renderer, camera, lights ----------
// Without WebGL the drawer still works; only the floor is replaced by a note.
let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias: true }); }
catch {
  renderer = { domElement: document.createElement("canvas"), setSize() {}, setPixelRatio() {}, render() {}, shadowMap: {} };
  host.append(Object.assign(document.createElement("p"), { className: "no-3d", textContent: "呢部機開唔到 3D 畫面，撳「動態 log」照樣睇到狀態。" }));
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// The room never moves, so its shadows are redrawn only every few frames for the people walking about.
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
host.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color("#101318");
const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 600);
// Ambient occlusion darkens corners, under desks and where things meet the
// floor, the soft contact shadows that make a room look real. It switches
// itself off if the machine can't keep up.
let composer = null, gtao = null;
if (renderer.isWebGLRenderer) {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  gtao = new GTAOPass(scene, camera, 64, 64);
  gtao.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.6, thickness: 1.2, scale: 1.3, samples: 16, distanceFallOff: 1 });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
  gtao.blendIntensity = 1.0;
  composer.addPass(gtao);
  composer.addPass(new OutputPass());
}
const frameTimes = [];
function watchFrameRate(dt) {
  if (!gtao?.enabled || new URLSearchParams(location.search).has("hq")) return;
  frameTimes.push(dt); if (frameTimes.length < 40) return;
  const average = frameTimes.reduce((sum, value) => sum + value, 0) / frameTimes.length; frameTimes.length = 0;
  if (average > 0.026) gtao.enabled = false;
}

scene.add(new THREE.HemisphereLight("#ffffff", "#b9a58c", 0.7));
// A soft studio around the scene for gentle reflections and fill light.
if (renderer.isWebGLRenderer) {
  const studio = new THREE.Scene();
  studio.add(new THREE.Mesh(new THREE.BoxGeometry(30, 14, 30), new THREE.MeshBasicMaterial({ color: "#9a958e", side: THREE.BackSide })));
  for (const [x, y, z, w, h, intensity] of [[0, 6.9, 0, 18, 18, 2.2], [-14.9, 4, 0, 8, 6, 1.2], [14.9, 4, 0, 8, 6, 0.9], [0, 4, -14.9, 12, 6, 1.0]]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff6ea").multiplyScalar(intensity), side: THREE.DoubleSide }));
    panel.position.set(x, y, z); panel.lookAt(0, 2, 0); studio.add(panel);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studio, 0.04).texture;
  scene.environmentIntensity = 0.45;
  pmrem.dispose();
}
const sun = new THREE.DirectionalLight("#fff4e0", 2.0);
sun.position.set(14, 26, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 2048);
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 20, bottom: -20, near: 1, far: 80 });
sun.shadow.bias = -0.0004;
sun.shadow.radius = 4;
scene.add(sun);

// ---------- materials and helpers ----------
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.02, ...extra });

// ---------- surface textures ----------
// Drawn once on canvases: wood grain, fabric weave, carpet, plaster and
// laminate. Each is a light grey pattern that the material's colour tints, and
// doubles as a bump map so light catches the surface.
let textureSeed = 1;
function rand() { textureSeed = (textureSeed * 16807) % 2147483647; return textureSeed / 2147483647; }
function surface(size, draw, repeat = 1) {
  const texture = canvasTexture(size, size, draw);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(repeat, repeat); texture.anisotropy = 8;
  return texture;
}
function speckle(c, w, h, count, size, alpha, low = 150) {
  for (let i = 0; i < count; i++) { const v = Math.floor(low + rand() * (255 - low)); c.fillStyle = `rgba(${v},${v},${v},${rand() * alpha})`; c.fillRect(rand() * w, rand() * h, size * (0.5 + rand()), size * (0.5 + rand())); }
}
const SURFACE = {
  grain: surface(512, (c, w, h) => {
    c.fillStyle = "#d9d9d9"; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const y = rand() * h, tone = 150 + rand() * 90, amp = 2 + rand() * 6, freq = 0.004 + rand() * 0.01, phase = rand() * 6;
      c.strokeStyle = `rgba(${tone},${tone},${tone},${0.15 + rand() * 0.35})`; c.lineWidth = 0.6 + rand() * 2.2; c.beginPath();
      for (let x = -4; x <= w + 4; x += 8) c.lineTo(x, y + Math.sin(x * freq + phase) * amp);
      c.stroke();
    }
    for (let i = 0; i < 6; i++) { const x = rand() * w, y = rand() * h; const g = c.createRadialGradient(x, y, 0, x, y, 18 + rand() * 12); g.addColorStop(0, "rgba(120,120,120,0.45)"); g.addColorStop(1, "rgba(120,120,120,0)"); c.fillStyle = g; c.beginPath(); c.ellipse(x, y, 30, 9, 0, 0, 7); c.fill(); }
  }),
  fabric: surface(256, (c, w, h) => {
    c.fillStyle = "#cfcfcf"; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) { c.fillStyle = `rgba(255,255,255,${0.08 + rand() * 0.1})`; c.fillRect(0, y, w, 1); }
    for (let x = 0; x < w; x += 2) { c.fillStyle = `rgba(0,0,0,${0.05 + rand() * 0.08})`; c.fillRect(x, 0, 1, h); }
    speckle(c, w, h, 2500, 1.2, 0.18);
  }, 3),
  carpet: surface(256, (c, w, h) => { c.fillStyle = "#dadada"; c.fillRect(0, 0, w, h); speckle(c, w, h, 24000, 1, 0.22, 170); }),
  tiles: surface(256, (c, w, h) => {
    c.fillStyle = "#e2e2e2"; c.fillRect(0, 0, w, h); speckle(c, w, h, 16000, 1, 0.16, 180);
    // Carpet tiles laid in alternating directions.
    for (const [x, y, flip] of [[0, 0, 0], [128, 0, 1], [0, 128, 1], [128, 128, 0]]) {
      for (let k = 4; k < 124; k += 4) { c.fillStyle = "rgba(0,0,0,0.05)"; if (flip) c.fillRect(x + k, y, 1.5, 128); else c.fillRect(x, y + k, 128, 1.5); }
      c.strokeStyle = "rgba(0,0,0,0.16)"; c.lineWidth = 1.5; c.strokeRect(x + 0.75, y + 0.75, 126.5, 126.5);
    }
  }),
  plaster: surface(256, (c, w, h) => { c.fillStyle = "#e6e6e6"; c.fillRect(0, 0, w, h); speckle(c, w, h, 5000, 3, 0.05); speckle(c, w, h, 3000, 1, 0.08); }),
  laminate: surface(256, (c, w, h) => { c.fillStyle = "#f2f2f2"; c.fillRect(0, 0, w, h); speckle(c, w, h, 3000, 1, 0.05); for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(0,0,0,${rand() * 0.025})`; c.fillRect(0, rand() * h, w, 1 + rand() * 3); } }),
};
// A material with a surface pattern repeated to suit the size of the face.
function textured(color, kind, w = 1, d = 1, extra = {}) {
  const map = SURFACE[kind].clone(); map.needsUpdate = true; map.repeat.set(w, d);
  return mat(color, { map, bumpMap: map, bumpScale: { grain: 1.2, fabric: 0.8 }[kind] ?? 0.25, ...extra });
}
const M = {
  wall: textured("#f4f2ee", "plaster", 6, 2, { roughness: 0.92 }), wallEdge: mat("#d9d4cc"), deskTop: textured("#fbfaf7", "laminate", 1, 1, { roughness: 0.45 }), wood: textured("#c79a62", "grain", 1, 1, { roughness: 0.55 }),
  darkWood: textured("#8a6342", "grain", 1, 1, { roughness: 0.55 }), dark: mat("#2b2d33", { roughness: 0.5 }), chair: textured("#3a3d45", "fabric", 1, 1, { roughness: 0.9 }),
  metal: mat("#9aa0a8", { metalness: 0.6, roughness: 0.35 }), leaf: mat("#4f8f4a"), leafLight: mat("#6aab5c"), pot: mat("#f1efe9"),
  glass: new THREE.MeshPhysicalMaterial({ color: "#cfe8f3", transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0, depthWrite: false }),
  sofa: textured("#7b6a92", "fabric", 2, 2, { roughness: 0.95 }), sky: new THREE.MeshBasicMaterial({ map: canvasTexture(256, 96, (c, w, h) => {
    const sky = c.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, "#9fcdee"); sky.addColorStop(1, "#e4f1f8"); c.fillStyle = sky; c.fillRect(0, 0, w, h);
    let x = 0, seed = 7;
    while (x < w) { seed = (seed * 9301 + 49297) % 233280; const bw = 14 + seed % 22, bh = 24 + seed % 52; c.fillStyle = ["#8fa3b8", "#a9b8c8", "#7d92a8"][seed % 3]; c.fillRect(x, h - bh, bw, bh); c.fillStyle = "rgba(255,255,255,0.45)"; for (let wy = h - bh + 5; wy < h - 4; wy += 7) for (let wx = x + 3; wx < x + bw - 3; wx += 5) c.fillRect(wx, wy, 2, 3); x += bw + 2; }
  }) }), frame: mat("#e9e6e0"), paper: mat("#ffffff"),
  art: [mat("#3b6ea5"), mat("#e2a54b"), mat("#7a9d6b"), mat("#c0394b")],
};

// Every box has softly rounded edges, so furniture and walls look made, not
// built from blocks. Shapes are cached by size.
const roundedCache = new Map();
function roundedBox(w, h, d, radius = Math.min(0.05, Math.min(w, h, d) * 0.3), m = 2) {
  const key = `${w}|${h}|${d}|${radius}|${m}`;
  if (roundedCache.has(key)) return roundedCache.get(key);
  const seg = m * 2 + 1;
  const geometry = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg);
  const position = geometry.attributes.position, normal = geometry.attributes.normal;
  const half = [w / 2, h / 2, d / 2], r = Math.max(0, Math.min(radius, ...half.map((value) => value - 1e-4)));
  const point = new THREE.Vector3(), dir = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const inner = [], v = [];
    for (let axis = 0; axis < 3; axis++) {
      const value = point.getComponent(axis), sign = Math.sign(value) || 1;
      const t = Math.abs(value) * 2; // 1/seg … 1
      const j = Math.round((t * seg - 1) / 2), frac = m ? j / m : 1;
      inner.push(sign * (half[axis] - r));
      v.push(sign * Math.tan(frac * Math.PI / 4));
    }
    dir.set(...v).normalize();
    position.setXYZ(i, inner[0] + dir.x * r, inner[1] + dir.y * r, inner[2] + dir.z * r);
    normal.setXYZ(i, dir.x, dir.y, dir.z);
  }
  geometry.computeBoundingSphere();
  roundedCache.set(key, geometry);
  return geometry;
}
function box(w, h, d, material, x = 0, y = 0, z = 0, parent = scene) {
  const mesh = new THREE.Mesh(roundedBox(w, h, d), material);
  mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function cylinder(rTop, rBottom, h, material, x = 0, y = 0, z = 0, parent = scene, segments = 20) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, segments), material);
  mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function group(x, z, rotation = 0, parent = scene) {
  const node = new THREE.Group(); node.position.set(x, 0, z); node.rotation.y = rotation; parent.add(node);
  return node;
}
function canvasTexture(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  draw(canvas.getContext("2d"), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
function plane(w, h, texture, parent, x, y, z, basic = true) {
  const material = basic ? new THREE.MeshBasicMaterial({ map: texture }) : new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  mesh.position.set(x, y, z); parent.add(mesh);
  return mesh;
}
function textPanel(textValue, w, h, color, background, weight = 700) {
  const texture = canvasTexture(1024, Math.round(1024 * h / w), (ctx, width, height) => {
    ctx.fillStyle = background; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = color; ctx.font = `${weight} ${height * 0.5}px -apple-system, "PingFang HK", "Helvetica Neue", sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(textValue, width / 2, height / 2);
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture, transparent: true }));
}

// ---------- room ----------
// Three offices side by side along x: Boardwalk, Understory HQ in the middle
// (the biggest: it also has finance, sales, ops and the lounge) and MVP. A
// stone road runs along the front and through the corridors between them;
// everyone walks along it from office to office.
const ZONE_BOUNDS = { boardwalk: [-27, -14], hq: [-11, 11], mvp: [14, 27] };
const CORRIDORS = [[-14, -11], [11, 14]];
const ROOM = { minX: -27, maxX: 27, minZ: -11, maxZ: 5.4 };
// Rows of furniture: desks along the back wall, tables in the middle.
const DESK_Z = ROOM.minZ + 1.0, SEAT_Z = DESK_Z + 1.05, MID_Z = -3.2;
const OFFICE_FRONT = 1.0; // offices are walled up to here; the road runs in front
const AISLE_Z = 2.2;
const zoneColor = Object.fromEntries(ZONES.map((zone) => [zone.key, zone.color]));

// Oak planks of random lengths with grain, laid along the room.
function woodTexture() {
  const texture = canvasTexture(1024, 1024, (c, w, h) => {
    const rows = 8, rowH = h / rows;
    c.fillStyle = "#6e5236"; c.fillRect(0, 0, w, h);
    for (let row = 0; row < rows; row++) {
      let x = -rand() * 300;
      while (x < w) {
        const len = 260 + rand() * 360, y = row * rowH;
        const base = [196 + rand() * 30, 150 + rand() * 26, 100 + rand() * 22];
        c.fillStyle = `rgb(${base.map(Math.round).join(",")})`; c.fillRect(x + 1.5, y + 1.5, len - 3, rowH - 3);
        c.save(); c.beginPath(); c.rect(x + 1.5, y + 1.5, len - 3, rowH - 3); c.clip();
        for (let i = 0; i < 26; i++) {
          const gy = y + rand() * rowH, dark = rand() < 0.5, amp = 1 + rand() * 4, freq = 0.005 + rand() * 0.012, phase = rand() * 6;
          c.strokeStyle = dark ? `rgba(90,60,30,${0.12 + rand() * 0.25})` : `rgba(255,235,200,${0.08 + rand() * 0.15})`; c.lineWidth = 0.8 + rand() * 2; c.beginPath();
          for (let gx = x; gx <= x + len; gx += 10) c.lineTo(gx, gy + Math.sin(gx * freq + phase) * amp);
          c.stroke();
        }
        if (rand() < 0.35) { const kx = x + rand() * len, ky = y + rowH * (0.3 + rand() * 0.4); const g = c.createRadialGradient(kx, ky, 0, kx, ky, 10); g.addColorStop(0, "rgba(80,50,25,0.6)"); g.addColorStop(1, "rgba(80,50,25,0)"); c.fillStyle = g; c.beginPath(); c.ellipse(kx, ky, 16, 6, 0, 0, 7); c.fill(); }
        c.restore();
        x += len;
      }
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.repeat.set(roomW / 2.2, roomD / 2.2);
  return texture;
}
const roomW = ROOM.maxX - ROOM.minX, roomD = ROOM.maxZ - ROOM.minZ, roomCX = (ROOM.minX + ROOM.maxX) / 2, roomCZ = (ROOM.minZ + ROOM.maxZ) / 2;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomD), (() => { const map = woodTexture(); return new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 1.5, roughness: 0.42 }); })());
floor.rotation.x = -Math.PI / 2; floor.position.set(roomCX, 0, roomCZ); floor.receiveShadow = true; scene.add(floor);
box(roomW + 0.4, 0.4, roomD + 0.4, M.wallEdge, roomCX, -0.21, roomCZ);
box(roomW, 4, 0.3, M.wall, roomCX, 2, ROOM.minZ - 0.15);
box(0.3, 4, roomD + 0.3, M.wall, ROOM.minX - 0.15, 2, roomCZ - 0.15);
box(roomW, 0.12, 0.34, M.wallEdge, roomCX, 0.06, ROOM.minZ - 0.12);

// Road and corridors between the offices.
const stone = canvasTexture(256, 256, (c, w, h) => {
  c.fillStyle = "#b9b3a8"; c.fillRect(0, 0, w, h);
  const shades = ["#d8d2c6", "#cfc8bb", "#e2ddd3", "#c8c1b3"];
  for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
    c.fillStyle = shades[(r * 3 + k) % shades.length];
    const off = r % 2 ? 32 : 0;
    c.fillRect((k * 64 + off) % w + 3, r * 64 + 3, 58, 58);
    if (off && k === 3) c.fillRect(3, r * 64 + 3, 26, 58);
  }
});
stone.wrapS = stone.wrapT = THREE.RepeatWrapping;
function stoneStrip(x0, x1, z0, z1) {
  const texture = stone.clone(); texture.needsUpdate = true; texture.repeat.set((x1 - x0) / 1.6, (z1 - z0) / 1.6);
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9 }));
  strip.rotation.x = -Math.PI / 2; strip.position.set((x0 + x1) / 2, 0.018, (z0 + z1) / 2); strip.receiveShadow = true; scene.add(strip);
}
stoneStrip(ROOM.minX + 0.2, ROOM.maxX - 0.2, AISLE_Z - 0.65, AISLE_Z + 0.65);
for (const [x0, x1] of CORRIDORS) {
  stoneStrip(x0 + 0.2, x1 - 0.2, ROOM.minZ + 0.2, AISLE_Z - 0.65);
  plant((x0 + x1) / 2, -8.8, 0.9); plant((x0 + x1) / 2, -5.6, 0.75); plant((x0 + x1) / 2, -2.4, 0.75);
  const lamp = cylinder(0.05, 0.05, 2.2, M.dark, (x0 + x1) / 2, 1.1, AISLE_Z + 1.0, scene, 8);
  lamp.castShadow = false; cylinder(0.18, 0.12, 0.2, mat("#fff2c4", { emissive: "#ffe6a0", emissiveIntensity: 0.6 }), (x0 + x1) / 2, 2.25, AISLE_Z + 1.0);
}

// Each office has its brand's logo painted large in the middle of its floor.
const LOGOS = { hq: "logos/understory.png", boardwalk: "logos/boardwalk.png", mvp: "logos/mvp.png" };
function floorLogo(key, x, z, maxW, maxD) {
  const image = new Image();
  image.onload = () => {
    const texture = new THREE.Texture(image); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8; texture.needsUpdate = true;
    const aspect = image.width / image.height;
    const w = Math.min(maxW, maxD * aspect), d = w / aspect;
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: texture, transparent: true, opacity: 0.95, roughness: 0.8, depthWrite: false }));
    decal.rotation.x = -Math.PI / 2; decal.position.set(x, 0.03, z); decal.receiveShadow = true; scene.add(decal);
  };
  image.src = LOGOS[key];
}

// Each office is painted in its brand colour: the back wall, a floor rug and
// low partitions with glass on top, open at the front door onto the road.
const FLOORS = { hq: "#e3d3ef", boardwalk: "#c6dcec", mvp: "#cdebd9" };
const officeWall = (x, z0, z1, color) => {
  box(0.14, 1.0, z1 - z0, mat(color, { roughness: 0.6 }), x, 0.5, (z0 + z1) / 2);
  box(0.06, 1.1, z1 - z0, M.glass, x, 1.55, (z0 + z1) / 2);
  box(0.1, 0.06, z1 - z0, M.metal, x, 2.1, (z0 + z1) / 2);
};
for (const zone of ZONES) {
  const [x0, x1] = ZONE_BOUNDS[zone.key];
  const cx = (x0 + x1) / 2;
  const brand = new THREE.Color(zone.color);
  const tint = new THREE.Color(FLOORS[zone.key]);
  const rug = box(x1 - x0 - 0.3, 0.02, OFFICE_FRONT - ROOM.minZ - 0.3, textured(tint, "tiles", (x1 - x0) / 2.4, (OFFICE_FRONT - ROOM.minZ) / 2.4, { roughness: 1 }), cx, 0.012, (ROOM.minZ + OFFICE_FRONT) / 2); rug.castShadow = false;
  const wallPaint = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, 3.9), textured(brand.clone().lerp(new THREE.Color("#ffffff"), 0.4), "plaster", (x1 - x0) / 3, 1.3, { roughness: 0.92 }));
  wallPaint.position.set(cx, 2.05, ROOM.minZ + 0.008); wallPaint.receiveShadow = true; scene.add(wallPaint);
  box(x1 - x0, 0.14, 0.06, mat(zone.color), cx, 0.07, ROOM.minZ + 0.03);
  const sign = textPanel(zone.name.toUpperCase(), 4.6, 0.62, zone.color, "rgba(255,255,255,0)", 800);
  sign.position.set(x0 + 2.4, 3.45, ROOM.minZ + 0.02); scene.add(sign);
  const wx = x0 + 7.6;
  for (const windowX of zone.key === "hq" ? [wx, x0 + 12.6] : [wx]) {
    box(3.4, 1.3, 0.06, M.frame, windowX, 2.75, ROOM.minZ + 0.02); box(3.2, 1.1, 0.04, M.sky, windowX, 2.75, ROOM.minZ + 0.06); box(0.06, 1.1, 0.06, M.frame, windowX, 2.75, ROOM.minZ + 0.08);
    box(3.4, 0.08, 0.22, M.frame, windowX, 2.06, ROOM.minZ + 0.12);
  }
  wallClock(zone.key === "hq" ? x0 + 15.0 : x0 + 11.4, 3.0, zone.color);
  // Side walls, with the door gap where the office meets the road.
  if (x0 > ROOM.minX) officeWall(x0, ROOM.minZ, OFFICE_FRONT - 0.2, zone.color); else box(0.08, 3.9, OFFICE_FRONT - ROOM.minZ, mat(tint), x0 + 0.01, 2.05, (ROOM.minZ + OFFICE_FRONT) / 2);
  if (x1 < ROOM.maxX) officeWall(x1, ROOM.minZ, OFFICE_FRONT - 0.2, zone.color);
  const doorstep = box(x1 - x0 - 0.3, 0.03, 0.18, mat(zone.color), cx, 0.02, OFFICE_FRONT); doorstep.castShadow = false;
  floorLogo(zone.key, cx, -0.45, x1 - x0 - 2.5, 2.4);
}

// ---------- furniture ----------
function plant(x, z, scale = 1) {
  const node = group(x, z); node.scale.setScalar(scale);
  cylinder(0.32, 0.25, 0.6, M.pot, 0, 0.3, 0, node);
  cylinder(0.04, 0.05, 0.9, mat("#6b4f2a"), 0, 0.9, 0, node, 8);
  [[0, 1.55, 0, 0.45, M.leaf], [0.25, 1.3, 0.15, 0.32, M.leafLight], [-0.22, 1.35, -0.1, 0.34, M.leaf], [0.05, 1.85, 0.05, 0.3, M.leafLight]].forEach(([px, py, pz, r, material]) => {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), material); leaf.position.set(px, py, pz); leaf.castShadow = true; node.add(leaf);
  });
}
// A chair's rotation is the direction the sitter faces.
function chair(x, z, rotation, stool = false) {
  const node = group(x, z, rotation);
  if (stool) { cylinder(0.24, 0.24, 0.08, M.chair, 0, 0.62, 0, node); cylinder(0.04, 0.04, 0.6, M.metal, 0, 0.3, 0, node, 8); cylinder(0.22, 0.22, 0.03, M.metal, 0, 0.02, 0, node); return node; }
  box(0.6, 0.1, 0.6, M.chair, 0, 0.5, 0, node);
  box(0.6, 0.7, 0.1, M.chair, 0, 0.9, -0.3, node);
  cylinder(0.04, 0.04, 0.45, M.metal, 0, 0.25, 0, node, 8);
  for (let i = 0; i < 5; i++) { const leg = box(0.32, 0.04, 0.06, M.dark, Math.cos(i * 1.256) * 0.16, 0.04, Math.sin(i * 1.256) * 0.16, node); leg.rotation.y = -i * 1.256; }
  return node;
}

// Screen pictures, drawn once and shared.
const TEX = {
  timeline: canvasTexture(320, 180, (c, w, h) => {
    c.fillStyle = "#1b1e26"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#e9a86b"; c.fillRect(90, 12, 140, 78); c.fillStyle = "#f6d38a"; c.beginPath(); c.arc(190, 40, 16, 0, 7); c.fill();
    c.fillStyle = "#5d8f4f"; c.fillRect(90, 66, 140, 24);
    const rows = [["#7fa7ff", [[8, 60], [74, 90], [170, 120]]], ["#c77dd8", [[20, 50], [80, 70], [160, 100]]], ["#5fd38a", [[8, 240]]], ["#f2c14e", [[40, 30], [120, 50], [210, 60]]]];
    rows.forEach(([color, clips], row) => { c.fillStyle = color; for (const [x, cw] of clips) c.fillRect(x, 104 + row * 17, cw, 12); });
    c.fillStyle = "#ff5d5d"; c.fillRect(150, 98, 2, 80);
  }),
  chart: canvasTexture(320, 180, (c, w, h) => {
    c.fillStyle = "#12202b"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#cfe3ef"; c.font = "bold 16px sans-serif"; c.fillText("ROAS 3.4×", 14, 26); c.fillStyle = "#5fd38a"; c.fillText("▲ 12%", 120, 26);
    [40, 62, 54, 80, 72, 96, 110, 104].forEach((v, i) => { c.fillStyle = i % 2 ? "#4aa3df" : "#7fc4ef"; c.fillRect(18 + i * 36, h - 14 - v, 24, v); });
    c.strokeStyle = "#f2c14e"; c.lineWidth = 3; c.beginPath(); [70, 60, 74, 52, 58, 40, 30, 34].forEach((v, i) => c.lineTo(30 + i * 36, v + 20)); c.stroke();
  }),
  ops: canvasTexture(320, 180, (c, w, h) => {
    c.fillStyle = "#f4f2f8"; c.fillRect(0, 0, w, h);
    ["#5b3a82", "#3a6b8a", "#4f9a74"].forEach((color, col) => {
      c.fillStyle = color; c.fillRect(10 + col * 102, 10, 94, 16);
      for (let i = 0; i < 4 - col; i++) { c.fillStyle = "#ffffff"; c.fillRect(10 + col * 102, 34 + i * 34, 94, 28); c.fillStyle = "#c9c2d3"; c.fillRect(16 + col * 102, 42 + i * 34, 60, 5); c.fillRect(16 + col * 102, 52 + i * 34, 40, 5); }
    });
  }),
  sketch: canvasTexture(256, 320, (c, w, h) => {
    c.fillStyle = "#fffdf6"; c.fillRect(0, 0, w, h);
    c.lineCap = "round";
    const strokes = [["#e4572e", 9, [[40, 80], [90, 50], [140, 90], [200, 60]]], ["#29a3a3", 7, [[30, 180], [100, 140], [160, 200], [220, 160]]], ["#f2c14e", 14, [[60, 250], [130, 240], [200, 270]]], ["#8e5aa8", 5, [[50, 120], [210, 120]]]];
    for (const [color, width, points] of strokes) { c.strokeStyle = color; c.lineWidth = width; c.beginPath(); points.forEach(([x, y]) => c.lineTo(x, y)); c.stroke(); }
    c.fillStyle = "#4f9a74"; c.beginPath(); c.arc(170, 230, 26, 0, 7); c.fill();
    c.strokeStyle = "#2b2d33"; c.lineWidth = 3; c.strokeRect(20, 20, w - 40, h - 40);
  }),
  mindmap: canvasTexture(512, 300, (c, w, h) => {
    c.fillStyle = "#ffffff"; c.fillRect(0, 0, w, h);
    const center = [256, 150];
    const nodes = [[90, 60, "#e4572e", "受眾"], [420, 60, "#29a3a3", "渠道"], [70, 230, "#8e5aa8", "內容"], [440, 235, "#f2c14e", "預算"], [256, 262, "#4f9a74", "KPI"]];
    c.lineWidth = 4;
    for (const [x, y, color] of nodes) { c.strokeStyle = color; c.beginPath(); c.moveTo(...center); c.quadraticCurveTo((x + center[0]) / 2, y, x, y); c.stroke(); }
    c.fillStyle = "#2b2d33"; c.beginPath(); c.ellipse(...center, 74, 36, 0, 0, 7); c.fill();
    c.fillStyle = "#ffffff"; c.font = "bold 28px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("Campaign", ...center);
    c.font = "bold 24px -apple-system, 'PingFang HK', sans-serif";
    for (const [x, y, color, text] of nodes) { c.strokeStyle = color; c.lineWidth = 4; c.strokeRect(x - 46, y - 22, 92, 44); c.fillStyle = color; c.fillText(text, x, y); }
    [["#ffe36e", 330, 140], ["#ffb3c7", 160, 140]].forEach(([color, x, y]) => { c.fillStyle = color; c.fillRect(x, y, 36, 36); });
  }),
  plan: canvasTexture(256, 160, (c, w, h) => {
    c.fillStyle = "#ffffff"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#2b2d33"; c.font = "bold 18px sans-serif"; c.fillText("PLAN", 12, 24);
    [["#5fd38a", 160], ["#7fa7ff", 110], ["#f2c14e", 180], ["#ff6b6b", 70], ["#c77dd8", 130]].forEach(([color, width], i) => { c.fillStyle = color; c.fillRect(12 + i * 12, 38 + i * 22, width, 14); });
  }),
  calculator: canvasTexture(64, 96, (c, w, h) => {
    c.fillStyle = "#2b2d33"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#b6d7a8"; c.fillRect(6, 6, 52, 18);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { c.fillStyle = k === 3 ? "#f29e4c" : "#d9d4cc"; c.fillRect(6 + k * 13, 30 + r * 15, 10, 11); }
  }),
};
// Screens tint with the agent's state; a lit screen means the agent is on it.
const SCREEN_TINT = { working: "#ffffff", waiting: "#ffe8a8", queued: "#c8d6ff", failed: "#ff9a9a", idle: "#5a6070", paused: "#3a3d45", planned: "#3a3d45", off: "#3a3d45" };
function monitor(parent, x, texture, width = 0.8) {
  cylinder(0.03, 0.03, 0.25, M.dark, x, 0.93, -0.2, parent, 8);
  box(0.22, 0.02, 0.16, M.dark, x, 0.82, -0.2, parent);
  box(width + 0.06, 0.5, 0.04, M.dark, x, 1.25, -0.24, parent);
  const screen = plane(width, 0.44, texture, parent, x, 1.25, -0.215);
  screen.material.color.set(SCREEN_TINT.off);
  return screen;
}
function deskFrame(parent, width = 1.6) {
  box(width, 0.06, 0.8, M.deskTop, 0, 0.78, 0, parent);
  box(0.05, 0.74, 0.74, M.wood, -width / 2 + 0.06, 0.38, 0, parent); box(0.05, 0.74, 0.74, M.wood, width / 2 - 0.06, 0.38, 0, parent);
  box(width - 0.1, 0.4, 0.04, M.wood, 0, 0.55, -0.36, parent);
}

// ---------- stations ----------
// A station is the furniture for one role in one zone plus the spots where
// its agents stand or sit. Spots are in world coordinates; `via` are the
// waypoints between the aisle and the spot.
const stations = new Map();
// A role can have more than one desk in a zone (two video editors): each desk
// adds its spots to the same station, and each spot keeps its own screens.
function station(zone, role, spots, screens = []) {
  for (const place of spots) place.screens = screens;
  const found = stations.get(`${zone}:${role}`);
  if (found) { found.spots.push(...spots); found.screens.push(...screens); } else stations.set(`${zone}:${role}`, { spots, screens: [...screens] });
}
function spot(x, z, facing, pose, via = []) { return { position: new THREE.Vector3(x, 0, z), facing, pose, via: via.map(([vx, vz]) => new THREE.Vector3(vx, 0, vz)) }; }
const BACK = Math.PI; // facing the back wall

function whiteboard(zone, x) {
  const node = group(x, ROOM.minZ + 0.08);
  box(2.5, 1.5, 0.06, M.frame, 0, 1.75, 0, node);
  plane(2.36, 1.38, TEX.mindmap, node, 0, 1.75, 0.035);
  box(2.4, 0.05, 0.12, M.metal, 0, 0.98, 0.07, node);
  ["#e4572e", "#29a3a3", "#2b2d33"].forEach((color, i) => box(0.12, 0.03, 0.03, mat(color), -0.6 + i * 0.2, 1.02, 0.09, node));
  station(zone, "strategist", [spot(x - 0.4, ROOM.minZ + 1.4, BACK, "board"), spot(x + 0.8, ROOM.minZ + 1.3, BACK, "board")]);
}
function monitorDesk(zone, role, x, texture, extras) {
  const node = group(x, DESK_Z);
  deskFrame(node);
  const screens = role === "video" ? [monitor(node, -0.42, texture, 0.7), monitor(node, 0.42, texture, 0.7)] : [monitor(node, 0, texture)];
  box(0.6, 0.02, 0.2, M.dark, 0, 0.82, 0.18, node);
  extras?.(node);
  deskClutter(node, x);
  chair(x, SEAT_Z, BACK);
  station(zone, role, [spot(x, SEAT_Z, BACK, "sit")], screens);
}
function draftingTable(zone, x) {
  const node = group(x, MID_Z);
  for (const [lx, lz] of [[-0.55, -0.35], [0.55, -0.35], [-0.55, 0.35], [0.55, 0.35]]) box(0.06, 0.9, 0.06, M.darkWood, lx, 0.45, lz, node);
  const board = new THREE.Group(); board.position.set(0, 1.05, 0); board.rotation.x = 0.6; node.add(board);
  box(1.4, 0.04, 1.05, M.wood, 0, 0, 0, board);
  const sheet = plane(1.2, 0.92, TEX.sketch, board, 0, 0.025, 0, false); sheet.rotation.x = -Math.PI / 2;
  box(1.4, 0.05, 0.05, M.darkWood, 0, 0.03, 0.52, board);
  // A cup of colour pens and a palette beside the board.
  const cup = cylinder(0.08, 0.07, 0.16, M.pot, 0.85, 0.98, 0.1, node);
  box(0.3, 0.04, 0.3, M.darkWood, 0.85, 0.88, 0.1, node);
  ["#e4572e", "#29a3a3", "#f2c14e", "#8e5aa8", "#4f9a74"].forEach((color, i) => { const pen = cylinder(0.014, 0.014, 0.3, mat(color), 0.85 + Math.cos(i * 1.3) * 0.04, 1.12, 0.1 + Math.sin(i * 1.3) * 0.04, node, 6); pen.rotation.z = (i - 2) * 0.12; });
  cup.castShadow = true;
  cylinder(0.04, 0.04, 0.9, M.darkWood, 0.85, 0.44, 0.1, node, 8);
  chair(x, MID_Z + 1.1, BACK, true);
  station(zone, "designer", [spot(x, MID_Z + 1.1, BACK, "draw")]);
}
function planningTable(zone, x) {
  const node = group(x, MID_Z);
  box(1.9, 0.07, 1.1, M.darkWood, 0, 0.92, 0, node);
  for (const [lx, lz] of [[-0.85, -0.45], [0.85, -0.45], [-0.85, 0.45], [0.85, 0.45]]) box(0.07, 0.9, 0.07, M.dark, lx, 0.45, lz, node);
  const sheet = plane(1.1, 0.68, TEX.plan, node, -0.1, 0.96, 0, false); sheet.rotation.x = -Math.PI / 2;
  ["#ffe36e", "#ffb3c7", "#9fd3f0", "#b6e3a8"].forEach((color, i) => box(0.16, 0.01, 0.16, mat(color), 0.62, 0.965, -0.36 + i * 0.22, node));
  box(0.24, 0.24, 0.24, M.art[3], -0.7, 1.08, -0.3, node);
  station(zone, "pm", [spot(x, MID_Z + 1.05, BACK, "direct"), spot(x + 1.3, MID_Z, -Math.PI / 2, "direct")]);
}
// The office library: brand guides, past reports and briefs. An agent walks
// here to pick up what it needs when it starts a task, and stays while its
// stage says it is reading or gathering material.
const BOOK_COLORS = ["#3b6ea5", "#e2a54b", "#7a9d6b", "#c0394b", "#8e5aa8", "#2b2d33", "#e9e4d8"];
function bookshelf(zone, x0, color) {
  const node = group(x0 + 0.32, -0.55, Math.PI / 2);
  const wood = M.darkWood;
  box(2.1, 2.3, 0.06, wood, 0, 1.15, -0.22, node);
  for (const side of [-1, 1]) box(0.06, 2.3, 0.5, wood, side * 1.02, 1.15, 0, node);
  for (let shelf = 0; shelf < 5; shelf++) box(2.04, 0.05, 0.48, wood, 0, 0.05 + shelf * 0.55, 0, node);
  box(2.1, 0.08, 0.52, mat(color), 0, 2.32, 0, node);
  let seed = x0 * 7 + 13;
  const rand = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let shelf = 0; shelf < 4; shelf++) {
    let x = -0.95;
    while (x < 0.9) {
      const w = 0.07 + rand() * 0.07, h = 0.3 + rand() * 0.15;
      // Thick binders in the brand colour are the brand guides and reports.
      const binder = rand() < 0.25;
      box(binder ? 0.13 : w, binder ? 0.42 : h, 0.34, binder ? mat(color) : mat(BOOK_COLORS[Math.floor(rand() * BOOK_COLORS.length)]), x, 0.1 + shelf * 0.55 + (binder ? 0.21 : h / 2), 0.02, node);
      x += (binder ? 0.13 : w) + 0.015;
      if (rand() < 0.08) x += 0.15;
    }
  }
  const label = textPanel("資料庫 · Brand guide · Reports", 1.9, 0.22, "#ffffff", color, 700);
  label.position.set(0, 2.32, 0.265); node.add(label);
  stations.set(`${zone}:library`, { spots: [spot(x0 + 1.05, -1.05, -Math.PI / 2, "fetch"), spot(x0 + 1.05, -0.05, -Math.PI / 2, "fetch"), spot(x0 + 1.2, 0.85, -Math.PI / 2 - 0.4, "fetch")], screens: [] });
}

function clientZone(zone) {
  const [x0] = ZONE_BOUNDS[zone];
  bookshelf(zone, x0, zoneColor[zone]);
  whiteboard(zone, x0 + 1.7);
  // Two editing desks side by side; both editors share one station.
  monitorDesk(zone, "video", x0 + 5.0, TEX.timeline, (node) => { box(0.3, 0.06, 0.2, M.dark, 0.55, 0.84, 0.2, node); });
  monitorDesk(zone, "video", x0 + 6.9, TEX.timeline, (node) => { box(0.3, 0.06, 0.2, M.dark, 0.55, 0.84, 0.2, node); });
  monitorDesk(zone, "media", x0 + 9.4, TEX.chart);
  draftingTable(zone, x0 + 3.4);
  planningTable(zone, x0 + 7.4);
  if (zone !== "hq") { plant(x0 + 0.6, 4.6, 0.8); plant(x0 + 12.4, 4.6, 0.8); }
}
for (const zone of ZONES) clientZone(zone.key);

// HQ extras: finance with a calculator, ops on a headset, sales on the phone.
{
  const [x0] = ZONE_BOUNDS.hq;
  const financeX = x0 + 11.9, opsX = x0 + 13.7, salesX = x0 + 10.6;
  // Finance desk: no screen, a calculator and stacks of receipts.
  const fin = group(financeX, DESK_Z);
  deskFrame(fin, 1.4);
  const calc = plane(0.22, 0.32, TEX.calculator, fin, 0.05, 0.815, 0.1, false); calc.rotation.x = -Math.PI / 2;
  box(0.24, 0.03, 0.34, M.dark, 0.05, 0.8, 0.1, fin);
  for (let i = 0; i < 4; i++) box(0.3, 0.02, 0.4, M.paper, -0.42, 0.82 + i * 0.022, -0.05 + (i % 2) * 0.02, fin);
  box(0.4, 0.02, 0.3, mat("#fff6d6"), 0.45, 0.82, 0.05, fin);
  cylinder(0.05, 0.05, 0.12, M.art[0], 0.55, 0.87, -0.2, fin, 10);
  box(0.35, 0.5, 0.45, M.metal, -0.45, 0.25, 0.05, fin); box(0.3, 0.02, 0.02, M.dark, -0.45, 0.4, 0.28, fin); box(0.3, 0.02, 0.02, M.dark, -0.45, 0.2, 0.28, fin);
  chair(financeX, SEAT_Z, BACK);
  station("hq", "finance", [spot(financeX, SEAT_Z, BACK, "calc")]);
  monitorDesk("hq", "ops", opsX, TEX.ops, (node) => { box(0.3, 0.3, 0.02, M.paper, -0.6, 0.9, 0.05, node); });
  // Sales: a standing desk with a desk phone and a call list.
  const sales = group(salesX, MID_Z);
  box(1.0, 0.06, 0.7, M.deskTop, 0, 1.05, 0, sales); box(0.08, 1.02, 0.08, M.dark, 0, 0.52, 0, sales); box(0.6, 0.04, 0.5, M.dark, 0, 0.02, 0, sales);
  box(0.26, 0.08, 0.2, M.dark, -0.25, 1.12, 0, sales); box(0.06, 0.04, 0.2, M.art[3], -0.25, 1.18, 0, sales);
  box(0.3, 0.01, 0.4, M.paper, 0.22, 1.085, 0, sales);
  station("hq", "sales", [spot(salesX, MID_Z + 1.0, BACK, "phone")]);
}

// HQ lounge: a sofa facing the room, a coffee counter and a water cooler.
const LOUNGE = [];
{
  const [x0] = ZONE_BOUNDS.hq;
  const sofaX = x0 + 3.6, sofaZ = 4.0;
  const node = group(sofaX, sofaZ);
  box(3, 0.45, 1, M.sofa, 0, 0.3, 0, node); box(3, 0.7, 0.25, M.sofa, 0, 0.75, -0.4, node);
  box(0.25, 0.6, 1, M.sofa, -1.5, 0.45, 0, node); box(0.25, 0.6, 1, M.sofa, 1.5, 0.45, 0, node);
  const rug = box(4.4, 0.02, 2.6, textured("#e7ddd0", "carpet", 3, 2, { roughness: 1 }), sofaX, 0.01, 4.2); rug.castShadow = false;
  const outside = sofaX + 2.1;
  for (const dx of [-0.9, 0, 0.9]) LOUNGE.push(spot(sofaX + dx, sofaZ + 0.1, 0, "lounge", [[outside, AISLE_Z + 0.5], [outside, 5.0], [sofaX + dx, 5.0]]));
  const counterX = x0 + 8.6;
  box(2.4, 0.95, 0.6, M.darkWood, counterX, 0.48, 4.8); box(2.5, 0.06, 0.7, M.deskTop, counterX, 0.98, 4.8);
  box(0.36, 0.44, 0.32, M.dark, counterX - 0.6, 1.23, 4.85); box(0.1, 0.1, 0.1, M.paper, counterX + 0.2, 1.06, 4.7); box(0.1, 0.1, 0.1, M.paper, counterX + 0.4, 1.06, 4.75);
  LOUNGE.push(spot(counterX - 0.7, 3.95, 0, "coffee"), spot(counterX + 0.5, 3.95, 0, "coffee"), spot(counterX + 1.6, 3.7, -0.6, "coffee"));
  cylinder(0.25, 0.25, 0.9, M.paper, x0 + 0.5, 0.45, 4.0); cylinder(0.22, 0.22, 0.55, mat("#9fd3f0", { transparent: true, opacity: 0.8 }), x0 + 0.5, 1.2, 4.0);
  plant(x0 + 15.4, 4.6, 0.8); plant(x0 + 20.4, 4.6, 0.8);
  meetingRoom(ZONE_BOUNDS.hq[1] - 3.6, ZONE_BOUNDS.hq[1] - 0.05);
}
// The real people: Karen (CEO) and Adrian (CTO) in their own glass offices in HQ,
// Xiyangcen at an HQ desk, Gary at MVP and Sarah at Boardwalk. Each sits at a desk
// facing the room. An agent that needs one of them (an approval, or a comment
// it is waiting for) walks over and stands in front of their desk with its hand
// up until it is answered.
// Karen (CEO) and Adrian (CTO) each have a glass office in a front corner of HQ.
const EXEC_ROOMS = {
  karen: { x0: ZONE_BOUNDS.hq[1] - 4.1, x1: ZONE_BOUNDS.hq[1] - 0.05, z0: -3.8, z1: OFFICE_FRONT, door: [ZONE_BOUNDS.hq[1] - 3.85, ZONE_BOUNDS.hq[1] - 2.65], shelf: "right", sign: "CEO" },
  adrian: { x0: ZONE_BOUNDS.hq[0] + 0.05, x1: ZONE_BOUNDS.hq[0] + 4.0, z0: -2.4, z1: OFFICE_FRONT, door: [ZONE_BOUNDS.hq[0] + 2.75, ZONE_BOUNDS.hq[0] + 3.75], shelf: "left", sign: "CTO" },
};
const doorX = (room) => (room.door[0] + room.door[1]) / 2;
const HUMANS = [
  { key: "karen", name: "Karen", title: "CEO", zone: "hq", x: ZONE_BOUNDS.hq[1] - 1.6, z: -2.0, offsets: [0, -0.75, 0.75, -1.5], via: [[doorX(EXEC_ROOMS.karen), AISLE_Z - 0.4], [doorX(EXEC_ROOMS.karen), 0.2]], look: { shirt: "#c9a6d8", pants: "#2a2d36", hair: "#1c1414", skin: "#f1c9a5", prop: "longHair" } },
  { key: "adrian", name: "Adrian", title: "CTO", zone: "hq", x: ZONE_BOUNDS.hq[0] + 1.8, z: -0.75, offsets: [0, 0.75, -0.75, 1.5], via: [[doorX(EXEC_ROOMS.adrian), AISLE_Z - 0.4], [doorX(EXEC_ROOMS.adrian), 0.5]], look: { shirt: "#263248", pants: "#3f4a5c", hair: "#151018", skin: "#e8b894", prop: "" } },
  { key: "xiyangcen", name: "Xiyangcen", zone: "hq", x: -0.4, z: -0.35, look: { shirt: "#e2a54b", pants: "#2f3a4a", hair: "#1c1414", skin: "#efc6a0", prop: "" } },
  { key: "gary", name: "Gary", zone: "mvp", x: ZONE_BOUNDS.mvp[0] + 6.5, z: -0.35, look: { shirt: "#4f9a74", pants: "#2a2d36", hair: "#151018", skin: "#e2b08a", prop: "" } },
  { key: "sarah", name: "Sarah", zone: "boardwalk", x: ZONE_BOUNDS.boardwalk[0] + 6.5, z: -0.35, look: { shirt: "#ffffff", pants: "#2f3a4a", hair: "#151018", skin: "#e6b48e", prop: "longHair" } },
];
const seatZ = (human) => human.z - 1.0, visitZ = (human) => human.z + 1.0;
for (const human of HUMANS) {
  const node = group(human.x, human.z, Math.PI);
  deskFrame(node, human.title ? 1.8 : 1.5);
  if (human.title) node.children[0].material = M.darkWood;
  box(0.5, 0.32, 0.03, M.dark, 0, 1.0, 0.18, node); box(0.08, 0.14, 0.08, M.dark, 0, 0.86, 0.18, node);
  box(0.3, 0.02, 0.22, M.paper, 0.45, 0.82, -0.05, node);
  chair(human.x, seatZ(human), 0);
  const name = textPanel(human.title ? `${human.name} · ${human.title}` : human.name, human.title ? 1.4 : 0.9, 0.2, "#ffffff", zoneColor[human.zone], 800);
  name.position.set(human.x, 0.68, human.z + 0.43); scene.add(name);
}
for (const room of Object.values(EXEC_ROOMS)) execOffice(room);
boardwalkExamCorner();
mvpPilatesCorner();
const EXIT = new THREE.Vector3(roomCX, 0, ROOM.maxZ + 1.5);
officeDetails();
cityOutside();
bakeStatic();

// The room is built from a few thousand small meshes. Drawing each on its own
// is what made the office lag, so once it is built every mesh that never moves
// is merged with the others sharing its material: a few hundred draws instead.
// Materials are kept, so a screen that lights up still does.
function bakeStatic() {
  scene.updateMatrixWorld(true);
  const groups = new Map(), merged = [];
  scene.traverse((node) => {
    if (!node.isMesh || node.userData.dynamic || Array.isArray(node.material)) return;
    const key = `${node.material.uuid}:${node.castShadow}:${node.receiveShadow}:${node.renderOrder}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  });
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((mesh) => {
      let geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      geometry.applyMatrix4(mesh.matrixWorld);
      for (const name of Object.keys(geometry.attributes)) if (!["position", "normal", "uv"].includes(name)) geometry.deleteAttribute(name);
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      if (!geometry.attributes.uv) geometry.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
      geometry.morphAttributes = {};
      return geometry;
    });
    const geometry = mergeGeometries(parts, false);
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, meshes[0].material);
    Object.assign(mesh, { castShadow: meshes[0].castShadow, receiveShadow: meshes[0].receiveShadow, renderOrder: meshes[0].renderOrder });
    merged.push(mesh);
    for (const old of meshes) old.removeFromParent();
  }
  for (const mesh of merged) scene.add(mesh);
}


// ---------- details ----------
function wallClock(x, y, color) {
  const node = group(x, ROOM.minZ + 0.05);
  const face = cylinder(0.36, 0.36, 0.06, M.paper, 0, y, 0, node, 28); face.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.04, 8, 28), mat(color)); rim.position.set(0, y, 0.02); node.add(rim);
  for (let i = 0; i < 12; i++) { const tick = box(0.03, i % 3 ? 0.05 : 0.09, 0.01, M.dark, Math.sin(i / 6 * Math.PI) * 0.29, y + Math.cos(i / 6 * Math.PI) * 0.29, 0.04, node); tick.rotation.z = -i / 6 * Math.PI; }
  const hour = box(0.035, 0.18, 0.01, M.dark, 0, y, 0.05, node); hour.geometry = hour.geometry.clone().translate(0, 0.09, 0); hour.rotation.z = -1.1;
  const minute = box(0.025, 0.26, 0.01, M.dark, 0, y, 0.055, node); minute.geometry = minute.geometry.clone().translate(0, 0.13, 0); minute.rotation.z = 0.6;
}
// A mug, a notebook, a little plant and a bin, varied per desk.
function deskClutter(node, seed) {
  const n = Math.abs(Math.round(seed * 10)) % 4;
  const mug = cylinder(0.05, 0.045, 0.1, mat(["#ffffff", "#e2a54b", "#3b6ea5", "#c0394b"][n]), -0.62, 0.86, 0.12, node, 12);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.01, 6, 10), mug.material); handle.position.set(-0.56, 0.86, 0.12); node.add(handle);
  box(0.06, 0.02, 0.1, M.dark, 0.42, 0.82, 0.2, node);
  if (n !== 1) { const book = box(0.24, 0.025, 0.32, mat(["#3b6ea5", "#7a9d6b", "#e9e4d8", "#8e5aa8"][n]), -0.5, 0.825, -0.18, node); book.rotation.y = 0.2; }
  if (n !== 2) { cylinder(0.06, 0.05, 0.1, M.pot, 0.66, 0.86, -0.22, node, 10); const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 14), M.leafLight); leaf.position.set(0.66, 0.98, -0.22); leaf.castShadow = true; node.add(leaf); }
  cylinder(0.13, 0.11, 0.32, M.dark, 0.55, 0.16, 0.22, node, 12);
}
// HQ's glass meeting room in the back corner, with a TV and a long table.
function meetingRoom(x0, x1) {
  const z0 = ROOM.minZ, z1 = ROOM.minZ + 4.2, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, door = 1.1;
  const glass = (w, d, x, z) => { box(w, 2.5, d, M.glass, x, 1.25, z); box(Math.max(w, 0.06), 0.06, Math.max(d, 0.06), M.metal, x, 2.5, z); box(Math.max(w, 0.06), 0.05, Math.max(d, 0.06), M.metal, x, 0.03, z); };
  glass(0.05, z1 - z0, x0, cz);
  glass(x1 - x0 - door, 0.05, (x0 + door + x1) / 2, z1);
  box(0.06, 2.5, 0.06, M.metal, x0, 1.25, z1); box(0.06, 2.5, 0.06, M.metal, x0 + door, 1.25, z1);
  const rug = box(x1 - x0 - 0.3, 0.01, z1 - z0 - 0.3, textured("#5f5670", "carpet", 3, 4, { roughness: 1 }), cx, 0.03, cz); rug.castShadow = false;
  box(1.2, 0.07, 2.4, M.darkWood, cx, 0.76, cz + 0.2); box(0.12, 0.72, 1.8, M.dark, cx, 0.37, cz + 0.2);
  for (const side of [-1, 1]) for (const dz of [-0.6, 0.2, 1.0]) chair(cx + side * 0.95, cz + dz, side > 0 ? -Math.PI / 2 : Math.PI / 2);
  box(2.0, 1.15, 0.08, M.dark, cx, 2.0, z0 + 0.06); plane(1.9, 1.05, TEX.chart, scene, cx, 2.0, z0 + 0.105);
  for (let i = 0; i < 3; i++) box(0.22, 0.02, 0.3, M.paper, cx - 0.2 + i * 0.2, 0.805, cz - 0.4 + i * 0.6);
  const sign = textPanel("Meeting Room", 1.6, 0.22, "#5b3a82", "rgba(255,255,255,0.9)", 700); sign.position.set((x0 + door + x1) / 2, 2.25, z1 + 0.04); scene.add(sign);
  plant(x1 - 0.45, z1 - 0.45, 0.7);
}
// A glass office in a front corner of HQ: a wood desk, a bookshelf, a rug, a
// door onto the aisle and the title over the door.
function execOffice(room) {
  const { x0, x1, z0, z1, door } = room;
  const glass = (w, d, x, z) => { box(w, 2.5, d, M.glass, x, 1.25, z); box(Math.max(w, 0.06), 0.06, Math.max(d, 0.06), M.metal, x, 2.5, z); box(Math.max(w, 0.06), 0.05, Math.max(d, 0.06), M.metal, x, 0.03, z); };
  glass(0.05, z1 - z0, x0, (z0 + z1) / 2);
  glass(x1 - x0, 0.05, (x0 + x1) / 2, z0);
  glass(door[0] - x0, 0.05, (x0 + door[0]) / 2, z1);
  glass(x1 - door[1], 0.05, (door[1] + x1) / 2, z1);
  for (const x of door) box(0.06, 2.5, 0.06, M.metal, x, 1.25, z1);
  const rug = box(x1 - x0 - 0.4, 0.01, z1 - z0 - 0.4, textured("#d8c6e4", "carpet", 3, 3, { roughness: 1 }), (x0 + x1) / 2, 0.03, (z0 + z1) / 2); rug.castShadow = false;
  // A low bookshelf along the side wall and two guest chairs.
  const shelf = room.shelf === "right" ? group(x1 - 0.25, (z0 + z1) / 2 - 0.2, -Math.PI / 2) : group(x0 + 0.25, (z0 + z1) / 2 - 0.2, Math.PI / 2);
  box(1.6, 0.9, 0.35, M.darkWood, 0, 0.45, 0, shelf);
  for (let i = 0; i < 7; i++) box(0.09, 0.26, 0.24, mat(BOOK_COLORS[i % BOOK_COLORS.length]), -0.6 + i * 0.13, 0.78, 0, shelf);
  plant(room.shelf === "right" ? x1 - 0.45 : x0 + 0.45, z0 + 0.45, 0.8);
  const signX = room.shelf === "right" ? (door[1] + x1) / 2 : (x0 + door[0]) / 2;
  const sign = textPanel(room.sign, 0.7, 0.22, "#5b3a82", "rgba(255,255,255,0.9)", 800); sign.position.set(signX, 2.25, z1 + 0.04); scene.add(sign);
}
// Boardwalk: an eye chart on the back wall and an exam chair with a phoropter.
function boardwalkExamCorner() {
  const [x0] = ZONE_BOUNDS.boardwalk;
  const chartX = x0 + 11.4;
  const chart = canvasTexture(256, 400, (c, w, h) => {
    c.fillStyle = "#ffffff"; c.fillRect(0, 0, w, h); c.fillStyle = "#111"; c.textAlign = "center"; c.textBaseline = "middle";
    const rows = [["E", 96], ["F P", 58], ["T O Z", 42], ["L P E D", 30], ["P E C F D", 22], ["E D F C Z P", 16], ["F E L O P Z D", 12], ["D E F P O T E C", 9]];
    let y = 52; for (const [letters, size] of rows) { c.font = `700 ${size}px Helvetica, Arial, sans-serif`; c.fillText(letters, w / 2, y); y += size * 0.75 + 20; }
    c.fillStyle = "#c0394b"; c.fillRect(30, y - 8, w - 60, 2);
  });
  box(0.72, 1.12, 0.04, M.frame, chartX, 1.75, ROOM.minZ + 0.03);
  plane(0.62, 1.0, chart, scene, chartX, 1.75, ROOM.minZ + 0.06);
  // Exam chair facing the back wall, phoropter on an arm in front of it.
  const ex = group(x0 + 10.1, -1.1, BACK + 0.8);
  cylinder(0.3, 0.36, 0.08, M.dark, 0, 0.04, 0, ex); cylinder(0.08, 0.08, 0.4, M.metal, 0, 0.26, 0, ex);
  box(0.62, 0.14, 0.62, mat("#2f5f8a", { roughness: 0.6 }), 0, 0.52, 0, ex); box(0.62, 0.7, 0.14, mat("#2f5f8a", { roughness: 0.6 }), 0, 0.92, -0.26, ex);
  for (const side of [-0.34, 0.34]) box(0.08, 0.08, 0.5, M.dark, side, 0.7, 0, ex);
  const arm = group(0.5, 0, 0, ex);
  cylinder(0.05, 0.05, 1.5, M.metal, 0, 0.75, -0.1, arm, 10); box(0.5, 0.05, 0.05, M.metal, -0.25, 1.45, 0.15, arm);
  const phoropter = group(-0.5, 0.2, 0, arm);
  box(0.6, 0.3, 0.14, mat("#3a3d45", { roughness: 0.4 }), 0, 1.32, 0.12, phoropter);
  for (const dx of [-0.17, 0.17]) { const dial = cylinder(0.12, 0.12, 0.05, mat("#e9e6e0"), dx, 1.32, 0.21, phoropter, 20); dial.rotation.x = Math.PI / 2; const lens = cylinder(0.04, 0.04, 0.06, M.dark, dx, 1.32, 0.23, phoropter, 14); lens.rotation.x = Math.PI / 2; }
  // A small instrument stand beside it.
  box(0.45, 0.8, 0.45, M.frame, x0 + 11.1, 0.4, -0.3); box(0.36, 0.22, 0.3, M.dark, x0 + 11.1, 0.92, -0.3); box(0.1, 0.12, 0.1, M.metal, x0 + 11.1, 1.08, -0.15);
}
// MVP: a framed portrait in tribute to Joseph Pilates and a reformer.
function mvpPilatesCorner() {
  const [x0] = ZONE_BOUNDS.mvp;
  const photoX = x0 + 11.4;
  const portrait = canvasTexture(256, 340, (c, w, h) => {
    const bg = c.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, "#d9cbb0"); bg.addColorStop(1, "#b9a583"); c.fillStyle = bg; c.fillRect(0, 0, w, 280);
    c.fillStyle = "#3d3325";
    // A figure in the classic "teaser" pose, drawn as a sepia silhouette.
    c.beginPath(); c.arc(92, 118, 18, 0, 7); c.fill();
    c.lineCap = "round"; c.lineWidth = 22; c.strokeStyle = "#3d3325";
    c.beginPath(); c.moveTo(100, 140); c.lineTo(128, 214); c.stroke();
    c.lineWidth = 16; c.beginPath(); c.moveTo(128, 214); c.lineTo(196, 128); c.stroke();
    c.lineWidth = 10; c.beginPath(); c.moveTo(106, 150); c.lineTo(178, 116); c.stroke();
    c.fillStyle = "#8a7656"; c.fillRect(20, 226, w - 40, 6);
    c.fillStyle = "#f6f1e6"; c.fillRect(0, 280, w, h - 280);
    c.fillStyle = "#2b2418"; c.textAlign = "center"; c.font = "700 24px Georgia, serif"; c.fillText("Joseph Pilates", w / 2, 306); c.font = "italic 15px Georgia, serif"; c.fillText("1883 – 1967", w / 2, 328);
  });
  box(0.86, 1.12, 0.05, M.darkWood, photoX, 1.8, ROOM.minZ + 0.03);
  plane(0.72, 0.96, portrait, scene, photoX, 1.8, ROOM.minZ + 0.07);
  // Reformer: wood frame on legs, a sliding carriage, springs, foot bar and straps.
  const rf = group(x0 + 10.4, -2.0, Math.PI / 2);
  const frameWood = textured("#d8b48a", "grain", 1, 1, { roughness: 0.5 });
  for (const side of [-0.32, 0.32]) box(2.4, 0.12, 0.08, frameWood, 0, 0.32, side, rf);
  for (const end of [-1.16, 1.16]) box(0.08, 0.12, 0.72, frameWood, end, 0.32, 0, rf);
  for (const [lx, lz] of [[-1.1, -0.3], [-1.1, 0.3], [1.1, -0.3], [1.1, 0.3]]) box(0.08, 0.26, 0.08, M.dark, lx, 0.13, lz, rf);
  for (const side of [-0.29, 0.29]) box(2.3, 0.02, 0.03, M.metal, 0, 0.39, side, rf);
  box(0.9, 0.09, 0.56, mat("#3f8f6e", { roughness: 0.7 }), -0.15, 0.44, 0, rf);
  box(0.12, 0.16, 0.5, mat("#3f8f6e", { roughness: 0.7 }), -0.55, 0.55, 0, rf);
  for (const side of [-0.18, 0.18]) box(0.14, 0.2, 0.14, mat("#3f8f6e", { roughness: 0.7 }), -0.44, 0.56, side, rf);
  for (let i = 0; i < 4; i++) { const spring = cylinder(0.02, 0.02, 0.5, mat("#e2a54b", { metalness: 0.5, roughness: 0.4 }), 0.55, 0.36, -0.18 + i * 0.12, rf, 8); spring.rotation.z = Math.PI / 2; }
  const footbar = cylinder(0.025, 0.025, 0.66, M.metal, 0.98, 0.72, 0, rf, 10); footbar.rotation.x = Math.PI / 2;
  for (const side of [-0.32, 0.32]) box(0.04, 0.4, 0.04, M.metal, 0.98, 0.52, side, rf);
  for (const side of [-0.3, 0.3]) box(0.06, 0.6, 0.06, M.dark, -1.16, 0.62, side, rf);
  for (const side of [-0.22, 0.22]) box(0.5, 0.015, 0.03, M.dark, -0.9, 0.86, side, rf);
}
function officeDetails() {
  for (const zone of ZONES) {
    const [x0, x1] = ZONE_BOUNDS[zone.key];
    const brand = new THREE.Color(zone.color);
    // Rugs under the desk row and the table row.
    const rugMat = textured(brand.clone().lerp(new THREE.Color("#5a5f6b"), 0.45), "carpet", 6, 2, { roughness: 1 });
    const backEnd = zone.key === "hq" ? x0 + 14.6 : x1 - 0.5;
    const back = box(backEnd - (x0 + 3.5), 0.01, SEAT_Z + 0.75 - (DESK_Z - 0.55), rugMat, (x0 + 3.5 + backEnd) / 2, 0.03, (DESK_Z - 0.55 + SEAT_Z + 0.75) / 2); back.castShadow = false;
    const mid = box(6.8, 0.01, 2.5, textured(brand.clone().lerp(new THREE.Color("#ffffff"), 0.35), "carpet", 4, 2, { roughness: 1 }), x0 + 5.6, 0.03, MID_Z + 0.25); mid.castShadow = false;
    // Framed posters between the window and the clock.
    const posterX = zone.key === "hq" ? x0 + 10.2 : x0 + 11.4;
    if (zone.key === "hq") for (const [dx, color] of [[-0.45, M.art[1]], [0.45, M.art[0]]]) { box(0.7, 0.9, 0.04, M.frame, posterX + dx, 2.5, ROOM.minZ + 0.03); box(0.56, 0.76, 0.02, color, posterX + dx, 2.5, ROOM.minZ + 0.06); }

    // A wall shelf with small plants and files above the desks.
    const shelfX = zone.key === "hq" ? x0 + 3.4 : x0 + 3.4;
    box(1.6, 0.05, 0.28, M.darkWood, shelfX, 3.15, ROOM.minZ + 0.16);
    cylinder(0.08, 0.07, 0.14, M.pot, shelfX - 0.5, 3.25, ROOM.minZ + 0.16, scene, 10);
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), M.leaf); leaf.position.set(shelfX - 0.5, 3.42, ROOM.minZ + 0.16); scene.add(leaf);
    for (let i = 0; i < 4; i++) box(0.09, 0.3, 0.22, mat(i % 2 ? zone.color : "#e9e4d8"), shelfX + 0.1 + i * 0.12, 3.33, ROOM.minZ + 0.16);
    // A tall plant in the front corner and a floor lamp by the bookshelf.
    plant(x1 - 0.6, OFFICE_FRONT - 0.7, 0.9);
    const lampX = x0 + 0.5, lampZ = -2.1;
    cylinder(0.18, 0.2, 0.04, M.dark, lampX, 0.02, lampZ, scene, 14); cylinder(0.025, 0.025, 1.7, M.dark, lampX, 0.87, lampZ, scene, 8);
    cylinder(0.14, 0.26, 0.3, mat("#fff3d6", { emissive: "#ffe2a0", emissiveIntensity: 0.5 }), lampX, 1.8, lampZ, scene, 16);
  }
  // HQ: printer, filing cabinets, a bench and a coat stand by the entrance.
  const [h0] = ZONE_BOUNDS.hq;
  box(0.8, 0.7, 0.6, M.frame, h0 + 15.6, 0.35, -4.6); box(0.7, 0.25, 0.5, mat("#d3d0cb"), h0 + 15.6, 0.82, -4.6); box(0.5, 0.02, 0.35, M.paper, h0 + 15.6, 0.96, -4.6); box(0.2, 0.04, 0.1, mat("#5fd38a", { emissive: "#5fd38a", emissiveIntensity: 0.6 }), h0 + 15.8, 0.86, -4.29);
  for (let i = 0; i < 2; i++) { box(0.55, 1.3, 0.6, M.metal, h0 + 16.5 + i * 0.6, 0.65, -4.6); for (let d = 0; d < 3; d++) box(0.3, 0.04, 0.02, M.dark, h0 + 16.5 + i * 0.6, 0.3 + d * 0.4, -4.29); }
  for (const [bx, color] of [[h0 + 1.6, "#e2a54b"], [h0 + 5.6, "#7a9d6b"]]) { const bag = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), mat(color, { roughness: 0.95 })); bag.scale.set(1, 0.6, 1); bag.position.set(bx, 0.27, 3.6); bag.castShadow = true; scene.add(bag); }
  // Benches and planters along the road.
  for (const x of [-19.5, 19.5]) {
    const bench = group(x, ROOM.maxZ - 0.55);
    box(1.6, 0.06, 0.45, M.wood, 0, 0.45, 0, bench); box(1.6, 0.35, 0.05, M.wood, 0, 0.7, -0.2, bench);
    for (const side of [-0.7, 0.7]) box(0.06, 0.44, 0.4, M.dark, side, 0.22, 0, bench);
  }
  for (const x of [-24, -15.5, 15.5, 24]) {
    box(1.4, 0.45, 0.5, M.wallEdge, x, 0.23, ROOM.maxZ - 0.4);
    for (let i = 0; i < 5; i++) { const blade = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.55 + (i % 2) * 0.2, 5), M.leafLight); blade.position.set(x - 0.5 + i * 0.25, 0.7, ROOM.maxZ - 0.4); blade.castShadow = true; scene.add(blade); }
  }
}
function tree(x, z, scale = 1) {
  const node = group(x, z); node.position.y = -0.4; node.scale.setScalar(scale);
  cylinder(0.12, 0.16, 1.6, mat("#7a5a3a"), 0, 0.8, 0, node, 8);
  [[0, 2.1, 0, 0.8], [0.45, 1.8, 0.2, 0.55], [-0.4, 1.85, -0.15, 0.6], [0.05, 2.6, 0.05, 0.5]].forEach(([px, py, pz, radius], i) => {
    const crown = new THREE.Mesh(new THREE.SphereGeometry(radius, 18, 14), i % 2 ? M.leafLight : M.leaf); crown.position.set(px, py, pz); crown.castShadow = true; node.add(crown);
  });
}
// The city around the building: a plaza, street trees and towers behind.
function cityOutside() {
  scene.background = canvasTexture(4, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#7fb3dd"); g.addColorStop(0.6, "#bcd9ee"); g.addColorStop(1, "#e8eef2"); c.fillStyle = g; c.fillRect(0, 0, w, h); });
  scene.fog = new THREE.Fog("#d6e5ef", 70, 200);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), mat("#8c939b", { roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.42; ground.receiveShadow = true; scene.add(ground);
  const lawn = box(roomW + 10, 0.04, 9, mat("#7fae6a", { roughness: 1 }), roomCX, -0.4, ROOM.maxZ + 5.2); lawn.castShadow = false;
  const road = box(600, 0.03, 8, mat("#4a4f57", { roughness: 1 }), 0, -0.4, ROOM.maxZ + 14); road.castShadow = false;
  for (let x = -120; x < 120; x += 6) box(2.5, 0.01, 0.2, M.paper, x, -0.37, ROOM.maxZ + 14);
  for (let x = -30; x <= 30; x += 6) tree(x, ROOM.maxZ + 4.2, 0.75 + (Math.abs(x) % 4) * 0.05);
  for (let x = -60; x <= 60; x += 9) if (Math.abs(x) > 32) tree(x, ROOM.maxZ + 4.2, 0.9);
  const windows = canvasTexture(64, 64, (c, w, h) => {
    c.fillStyle = "#8193a6"; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) { c.fillStyle = "#b9cada"; c.fillRect(0, y + 3, w, 9); c.fillStyle = "#8193a6"; for (let x = 0; x < w; x += 16) c.fillRect(x, y, 2, 16); }
  });
  windows.wrapS = windows.wrapT = THREE.RepeatWrapping;
  let seed = 11;
  const rand = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let row = 0; row < 3; row++) for (let x = -110; x < 110; x += 9 + rand() * 7) {
    const w = 6 + rand() * 7, d = 6 + rand() * 6, h = 10 + rand() * (12 + row * 18);
    const texture = windows.clone(); texture.needsUpdate = true; texture.repeat.set(w / 4, h / 3);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ map: texture, color: ["#ffffff", "#dfe6ee", "#c9d3de"][row], roughness: 0.7 }));
    tower.position.set(x, h / 2 - 0.42, ROOM.minZ - 40 - row * 20 - rand() * 8); scene.add(tower);
    box(w + 0.3, 0.4, d + 0.3, mat("#3f4a57"), x, h - 0.22, tower.position.z);
  }
}

// ---------- people ----------
const looks = {
  operations: { shirt: "#3d4f7a", pants: "#2a2d36", hair: "#2b1e1a", skin: "#f1c9a5", prop: "headset" },
  content: { shirt: "#d2648a", pants: "#3a3340", hair: "#6b3a22", skin: "#e8b48e", prop: "longHair" },
  research: { shirt: "#f2f2f2", pants: "#3f5b73", hair: "#1f1b24", skin: "#f4d3b5", prop: "glasses" },
  creative: { shirt: "#e0913f", pants: "#2f3a4a", hair: "#3b2a4a", skin: "#c98e66", prop: "beret" },
  growth: { shirt: "#2f6f4f", pants: "#2a2d36", hair: "#8a5a2b", skin: "#f0c29c", prop: "tie" },
  events: { shirt: "#b8476b", pants: "#2f3a4a", hair: "#2a1a14", skin: "#efc6a2", prop: "longHair" },
  pm: { shirt: "#5b3a82", pants: "#2a2d36", hair: "#151018", skin: "#e2b08a", prop: "glasses" },
  video: { shirt: "#2b2d33", pants: "#3f5b73", hair: "#3a2a1e", skin: "#d6a07a", prop: "headphones" },
  ops_finance: { shirt: "#6b7a8f", pants: "#2a2d36", hair: "#3a2a1e", skin: "#e9be98", prop: "tie" },
  strategist: { shirt: "#3d5a80", pants: "#2a2d36", hair: "#1c1c1c", skin: "#e8b894", prop: "glasses" },
  media_buyer: { shirt: "#2f6f4f", pants: "#2a2d36", hair: "#8a5a2b", skin: "#f0c29c", prop: "tie" },
  designer: { shirt: "#e0913f", pants: "#2f3a4a", hair: "#3b2a4a", skin: "#c98e66", prop: "beret" },
  video_editor: { shirt: "#1f1f24", pants: "#3a3f4a", hair: "#2b1e1a", skin: "#e2b08a", prop: "headphones" },
  finance: { shirt: "#e9e4d8", pants: "#2a2d36", hair: "#6b6b6b", skin: "#f1c9a5", prop: "glasses" },
  sales: { shirt: "#3a6b8a", pants: "#2a2d36", hair: "#2a1a14", skin: "#c98e66", prop: "tie" },
};
const spareLooks = [{ shirt: "#5c7bd6", pants: "#2a2d36", hair: "#3a2a1e", skin: "#e9be98", prop: "" }, { shirt: "#8e5aa8", pants: "#2a2d36", hair: "#151018", skin: "#d6a07a", prop: "" }];
// What each role holds in its hands.
const HAND_PROPS = { designer: "pen", strategist: "marker", pm: "clipboard", sales: "phone" };

// People are smooth: capsule arms and legs, a shaped torso, a neck, a head
// with hair, and rounded shoes.
function limb(radius, length, material, parent, x, y, z) {
  const pivot = new THREE.Group(); pivot.position.set(x, y, z); parent.add(pivot);
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 6, 14), material); mesh.position.y = -(length / 2 + radius * 0.6); pivot.add(mesh);
  return pivot;
}
function makePerson(look, role, planned) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const extra = planned ? { transparent: true, opacity: 0.45 } : {};
  const shirt = mat(look.shirt, { roughness: 0.85, ...extra }), pants = mat(look.pants, { roughness: 0.8, ...extra }), skin = mat(look.skin, { roughness: 0.55, ...extra }), hair = mat(look.hair, { roughness: 0.7, ...extra }), dark = planned ? mat("#2b2d33", extra) : M.dark;
  const shoe = mat("#24262b", { roughness: 0.45, ...extra });
  const legL = limb(0.085, 0.62, pants, body, -0.1, 0.86, 0), legR = limb(0.085, 0.62, pants, body, 0.1, 0.86, 0);
  for (const leg of [legL, legR]) { const foot = new THREE.Mesh(roundedBox(0.15, 0.09, 0.27, 0.045), shoe); foot.position.set(0, -0.8, 0.05); leg.add(foot); }
  // Hips, a torso that narrows to the waist, and shoulders.
  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.12, 6, 16), pants); hips.rotation.z = Math.PI / 2; hips.scale.set(1, 1, 0.8); hips.position.y = 0.9; body.add(hips);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.165, 0.5, 20), shirt); torso.position.y = 1.18; torso.scale.z = 0.68; body.add(torso);
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.3, 6, 16), shirt); shoulders.rotation.z = Math.PI / 2; shoulders.scale.set(1, 1, 0.9); shoulders.position.y = 1.43; body.add(shoulders);
  const armL = limb(0.058, 0.5, shirt, body, -0.27, 1.45, 0), armR = limb(0.058, 0.5, shirt, body, 0.27, 1.45, 0);
  const hands = [armL, armR].map((arm) => { const hand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), skin); hand.scale.set(0.85, 1.15, 0.7); hand.position.y = -0.68; arm.add(hand); return hand; });
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.12, 12), skin); neck.position.y = 1.54; body.add(neck);
  const head = new THREE.Group(); head.position.y = 1.7; body.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 18), skin); skull.scale.set(0.95, 1.1, 1); head.add(skull);
  for (const side of [-1, 1]) { const ear = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), skin); ear.scale.set(0.6, 1, 0.8); ear.position.set(side * 0.143, 0, 0); head.add(ear); }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), skin); nose.position.set(0, -0.01, 0.15); head.add(nose);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.158, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52), hair); hairCap.rotation.x = -0.3; hairCap.position.set(0, 0.025, -0.012); hairCap.scale.set(1, 1.1, 1.05); head.add(hairCap);
  for (const side of [-1, 1]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), dark); eye.position.set(side * 0.052, 0.02, 0.138); head.add(eye); }
  if (look.prop === "glasses") for (const side of [-1, 1]) { const lens = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.007, 6, 16), dark); lens.position.set(side * 0.052, 0.02, 0.152); head.add(lens); }
  if (look.prop === "headset" || look.prop === "headphones") {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.016, 6, 20, Math.PI), dark); band.rotation.y = Math.PI / 2; band.position.y = 0.02; head.add(band);
    for (const side of look.prop === "headphones" ? [-1, 1] : [1]) cylinder(0.055, 0.055, 0.05, look.prop === "headphones" ? mat("#c0394b", extra) : dark, side * 0.16, 0.01, 0, head, 16).rotation.z = Math.PI / 2;
  }
  if (look.prop === "beret") { const beret = cylinder(0.17, 0.15, 0.06, mat("#c0394b", extra), 0.02, 0.15, -0.02, head, 24); beret.rotation.z = -0.2; }
  if (look.prop === "longHair") { const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.16, 6, 16), hair); back.scale.set(1.1, 1, 0.55); back.position.set(0, -0.1, -0.09); head.add(back); }
  else { const back = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), hair); back.scale.set(1, 0.75, 0.7); back.position.set(0, 0.01, -0.06); head.add(back); }
  if (look.prop === "tie") { box(0.05, 0.3, 0.02, mat("#1d2f4d", extra), 0, 1.24, 0.145, body); }
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.02, 6, 16), shirt); collar.rotation.x = Math.PI / 2; collar.position.y = 1.5; body.add(collar);
  const prop = HAND_PROPS[role];
  if (prop === "pen" || prop === "marker") { const pen = cylinder(0.014, 0.014, 0.18, mat(prop === "pen" ? "#e4572e" : "#29a3a3"), 0, -0.05, 0.05, hands[1], 8); pen.rotation.x = 1.1; }
  if (prop === "phone") box(0.06, 0.14, 0.02, dark, 0.03, -0.02, 0.03, hands[0]);
  if (prop === "clipboard") { const board = box(0.24, 0.32, 0.02, M.darkWood, 0, -0.05, 0.1, hands[0]); box(0.2, 0.25, 0.01, M.paper, 0, -0.05, 0.112, hands[0]); board.rotation.x = -0.4; }
  root.traverse((node) => { if (node.isMesh) node.castShadow = !planned; });
  return { root, body, legL, legR, armL, armR, head };
}


// ---------- rigged people ----------
// Everyone is the same smooth, rigged body built in Blender
// (desktop/ai-office/blender/person.py) with real skeletal animations:
// walking, typing, drawing, writing on the board, directing, on the phone,
// waving, reading at the library, relaxing. Each person gets their own
// colours, hair style and props, and blends smoothly from one clip to the
// next. If the model can't load, the simple built-in people are used instead.
let personModel = null;
try {
  const gltf = await new GLTFLoader().loadAsync("models/person.glb");
  personModel = { scene: gltf.scene, clips: new Map(gltf.animations.map((clip) => [clip.name, clip])) };
} catch (error) { console.warn("AI Office: person model not loaded, using simple people", error); }

const lookMaterials = new Map();
function lookMaterial(kind, color, planned, source) {
  const key = `${kind}|${color}|${planned}`;
  if (!lookMaterials.has(key)) {
    const material = source.clone();
    if (color) material.color.set(color);
    material.envMapIntensity = 0.8;
    if (planned) { material.transparent = true; material.opacity = 0.45; }
    lookMaterials.set(key, material);
  }
  return lookMaterials.get(key);
}
// A frame on a bone that lines up with the person (Y up, Z forward) in the
// rest pose, so props can be placed in plain terms.
function boneAnchor(root, bone, point) {
  root.updateMatrixWorld(true);
  const anchor = new THREE.Group();
  const quaternion = bone.getWorldQuaternion(new THREE.Quaternion()).invert();
  anchor.position.copy(bone.worldToLocal(point.clone()));
  anchor.quaternion.copy(quaternion);
  bone.add(anchor);
  return anchor;
}
function makeRigged(look, role, planned) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const model = cloneSkinned(personModel.scene);
  body.add(model);
  const hairStyle = look.prop === "longHair" ? "Hair_long" : look.hairStyle ?? "Hair_short";
  const colors = { Skin: look.skin, Shirt: look.shirt, Pants: look.pants, Shoes: "#24262b", Hair: look.hair, Eyes: null };
  model.traverse((node) => {
    if (node.name.startsWith("Hair_") && !node.name.startsWith(hairStyle)) node.visible = false;
    if (!node.isMesh) return;
    node.castShadow = !planned; node.receiveShadow = true; node.frustumCulled = false;
    const kind = node.material.name;
    node.material = lookMaterial(kind, colors[kind] ?? null, planned, node.material);
  });
  const bones = {};
  model.traverse((node) => { if (node.isBone) { bones[node.name] = node; bones[node.name.replace(/[^a-zA-Z_]/g, "")] = node; } });
  for (const name of ["hand.L", "hand.R"]) bones[name] ??= bones[name.replace(".", "")];
  const extra = planned ? { transparent: true, opacity: 0.45 } : {};
  const dark = planned ? mat("#2b2d33", extra) : M.dark;
  // Head props, placed around the centre of the head.
  const head = boneAnchor(root, bones.head, new THREE.Vector3(0, 1.6, 0.06));
  if (look.prop === "glasses") {
    for (const side of [-1, 1]) { const lens = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.004, 8, 20), dark); lens.position.set(side * 0.032, -0.009, 0.105); head.add(lens); }
    box(0.022, 0.005, 0.005, dark, 0, -0.007, 0.107, head);
  }
  if (look.prop === "headset" || look.prop === "headphones") {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.011, 8, 24, Math.PI), dark); band.rotation.y = Math.PI / 2; band.position.y = 0.01; head.add(band);
    for (const side of look.prop === "headphones" ? [-1, 1] : [1]) cylinder(0.036, 0.036, 0.03, look.prop === "headphones" ? mat("#c0394b", extra) : dark, side * 0.1, -0.005, 0, head, 18).rotation.z = Math.PI / 2;
    if (look.prop === "headset") { const mic = cylinder(0.006, 0.006, 0.1, dark, -0.09, -0.06, 0.06, head, 6); mic.rotation.set(0.9, 0, 0.4); }
  }
  if (look.prop === "beret") { const beret = cylinder(0.1, 0.092, 0.035, mat("#c0394b", extra), 0.012, 0.112, -0.015, head, 28); beret.rotation.z = -0.25; }
  if (look.prop === "tie") { const chest = boneAnchor(root, bones.chest, new THREE.Vector3(0, 1.3, 0.148)); box(0.045, 0.26, 0.015, mat("#1d2f4d", extra), 0, 0, 0, chest); }
  // Hand props.
  const prop = HAND_PROPS[role];
  if (prop === "pen" || prop === "marker") { const hand = boneAnchor(root, bones["hand.R"], new THREE.Vector3(-0.215, 0.83, 0.05)); cylinder(0.009, 0.009, 0.15, mat(prop === "pen" ? "#e4572e" : "#29a3a3"), 0, 0, 0.03, hand, 8).rotation.x = 1.2; }
  if (prop === "phone") { const hand = boneAnchor(root, bones["hand.L"], new THREE.Vector3(0.215, 0.83, 0.045)); box(0.05, 0.11, 0.012, dark, 0.012, 0, 0.02, hand); }
  if (prop === "clipboard") { const hand = boneAnchor(root, bones["hand.L"], new THREE.Vector3(0.215, 0.83, 0.05)); const board = box(0.2, 0.27, 0.015, M.darkWood, 0, -0.02, 0.06, hand); box(0.17, 0.21, 0.006, M.paper, 0, -0.025, 0.07, hand); board.rotation.x = -0.3; }
  root.traverse((node) => { if (node.isMesh && !node.isSkinnedMesh) node.castShadow = !planned; });
  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map();
  for (const [name, clipData] of personModel.clips) actions.set(name, mixer.clipAction(clipData));
  // Start each person at a different point so no two move in step.
  mixer.setTime(Math.random() * 4);
  return { root, body, rigged: true, mixer, actions, current: null };
}
// Which clip a person plays for where they are and what their task is doing.
const SEATED = new Set(["sit", "draw", "calc", "lounge"]);
function clipFor(person) {
  if (person.path.length) return "Walk";
  const state = person.info?.state, kind = person.target.pose;
  if (kind === "fetch" && BUSY.has(state)) return "Fetch";
  if (state === "waiting") return kind === "visit" ? "Wave" : "Wave";
  if (state === "waiting-human") return "SitIdle";
  if (state === "failed") return "Upset";
  if (kind === "lounge") return "Lounge";
  if (kind === "coffee") return "Coffee";
  if (state === "idle" && person.human) return "SitType";
  if (state !== "working") return SEATED.has(kind) ? "SitIdle" : "Idle";
  return { draw: "Draw", board: "Board", direct: "Direct", phone: "Phone", calc: "Calc", sit: "SitType" }[kind] ?? (SEATED.has(kind) ? "SitType" : "Idle");
}
function playClip(person, name, dt) {
  if (person.current !== name) {
    const next = person.actions.get(name) ?? person.actions.get("Idle");
    next.reset().setEffectiveWeight(1).fadeIn(0.35).play();
    const previous = person.current && person.actions.get(person.current);
    if (previous && previous !== next) previous.fadeOut(0.35);
    person.current = name;
  }
  // Walk in step with the distance covered.
  if (name === "Walk") person.actions.get("Walk").timeScale = 1.3;
  person.mixer.update(reducedMotion ? 0 : dt);
}
function makeSomeone(look, role, planned) { return personModel ? makeRigged(look, role, planned) : makePerson(look, role, planned); }

const people = new Map();
const humans = new Map();
function syncHumans(visits) {
  for (const human of HUMANS) {
    let person = humans.get(human.key);
    if (!person) {
      person = { ...makeSomeone(human.look, "human", false), human: true, key: human.key, path: [], target: { ...spot(human.x, seatZ(human), 0, "sit"), key: `human:${human.key}` } };
      person.root.position.copy(person.target.position); person.root.rotation.y = 0;
      person.root.traverse((node) => { node.userData.human = human.key; });
      scene.add(person.root);
      person.tag = document.createElement("div"); person.tag.className = "tag human"; tagLayer.append(person.tag);
      humans.set(human.key, person);
    }
    const waiting = visits.get(human.key) ?? 0;
    person.info = { state: waiting ? "waiting-human" : "idle", name: human.name };
    const nodes = [];
    if (waiting) nodes.push(Object.assign(document.createElement("span"), { className: "bubble waiting", textContent: `✋ ${waiting} 樣等你` }));
    nodes.push(Object.assign(document.createElement("span"), { className: "name", textContent: human.name }));
    person.tagSize = null;
    person.tag.replaceChildren(...nodes);
  }
}
let office = [], snapshot = null, boards = [], hoveredKey = null, selectedKey = null;

// An agent works seated at its role's station in the zone of its current task (standing beside it while
// its task waits), rests
// in the HQ lounge when free and leaves the floor when paused. Each agent keeps
// its own spot, so one agent moving never makes another get up.
const WAIT_STATES = new Set(["queued", "waiting", "failed"]);
// Who an agent that is waiting needs: a client's comment comes from that
// client's person; an approval (or anything else) from whoever asked for the
// task, Karen by default.
function humanFor(info) {
  if (info.state !== "waiting") return null;
  const task = info.current ?? {};
  const clientPerson = { mvp: "gary", boardwalk: "sarah" }[info.brand ?? ""];
  if (task.status === "waiting_for_input" && clientPerson) return clientPerson;
  const asker = String(task.requested_by_name ?? "").toLowerCase();
  return HUMANS.find((human) => human.zone === "hq" && asker && human.name.toLowerCase() === asker)?.key ?? "karen";
}
function visitSpot(humanKey, slot) {
  const human = HUMANS.find((entry) => entry.key === humanKey);
  const offsets = human.offsets ?? [0, -0.75, 0.75, -1.5, 1.5];
  return { ...spot(human.x + offsets[slot % offsets.length], visitZ(human) + Math.floor(slot / offsets.length) * 0.7, Math.PI, "visit", human.via ?? []), key: `visit:${humanKey}:${slot}` };
}
function targetFor(info, slot, loungeIndex) {
  if (info.visiting) return visitSpot(info.visiting, info.visitSlot);
  if (info.state === "paused") return { ...spot(EXIT.x, EXIT.z, -Math.PI / 2, "away"), key: "away" };
  if (info.state === "idle") { const place = LOUNGE[loungeIndex % LOUNGE.length]; return { ...place, key: `lounge:${loungeIndex % LOUNGE.length}` }; }
  const zone = info.zone ?? "hq";
  const found = stations.get(`${zone}:${info.role}`) ?? stations.get(`hq:${info.role}`) ?? stations.get("hq:ops");
  const place = found.spots[slot % found.spots.length];
  // Only an agent that is actually working sits down. One with a task that is
  // queued, waiting for a person or failed stands beside its desk until it can go on.
  if (WAIT_STATES.has(info.state) || slot >= found.spots.length) {
    const stand = spot(place.position.x + 0.55 + Math.floor(slot / found.spots.length) * 0.6, place.position.z + 0.75, place.facing, info.state === "working" ? "stand" : "wait", place.via.map((point) => [point.x, point.z]));
    return { ...stand, screens: place.screens, key: `${zone}:${info.role}:${slot}:wait`, station: found };
  }
  return { ...place, key: `${zone}:${info.role}:${slot}`, station: found };
}
function aislePoint(place) { return new THREE.Vector3((place.via[0] ?? place.position).x, 0, AISLE_Z); }
function routeTo(person, target) {
  const from = person.target;
  const points = [...[...from.via].reverse(), aislePoint(from), aislePoint(target), ...target.via, target.position];
  person.path = points.map((point) => point.clone());
  person.target = target;
}

const BUBBLE = {
  waiting: "✋ 等你批", queued: "⏳ 排隊", failed: "× 出錯", idle: "☕ 得閒", paused: "暫停", planned: "未上線",
};
const shorten = (text, size = 22) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);
function bubbleText(info) {
  const role = ROLES[info.role] ?? ROLES.ops;
  if (info.watchingAds) return adsProblem() ? "🚨 廣告有問題" : "📈 睇住廣告";
  if (info.pmDuty) return "📋 值班中";
  if (info.state === "working") return `${role.icon} ${role.doing}`;
  if (info.state === "queued") return `${BUBBLE.queued} ${info.queued}`;
  if (info.visiting) {
    const who = HUMANS.find((human) => human.key === info.visiting)?.name ?? "";
    return info.current?.status === "waiting_for_input" ? `💬 等 ${who} comment` : `✋ 等 ${who} 批`;
  }
  return BUBBLE[info.state] ?? "";
}
const BUSY = new Set(["working", "queued"]);
const FETCH_SECONDS = 4;
function isFetching(person) { return BUSY.has(person.info?.state) && (Boolean(person.after) || person.target.pose === "fetch"); }
function renderTag(person) {
  const { info } = person;
  const bubble = document.createElement("span"); bubble.className = `bubble ${info.state}`;
  bubble.textContent = isFetching(person) ? "📚 攞緊資料" : info.state === "working" && info.current?.approval_status === "changes_requested" && info.current.status === "waiting_for_input" ? "📝 收到 comment，等開工" : bubbleText(info);
  const name = document.createElement("span"); name.className = "name"; name.textContent = info.name.replace(/ Agent$/, "");
  person.tagSize = null;
  person.tag.replaceChildren(bubble);
  // What the agent is working on, right under the bubble.
  if (info.current && ["working", "waiting", "failed", "queued"].includes(info.state)) person.tag.append(Object.assign(document.createElement("span"), { className: "doing", textContent: shorten(info.current.title) }));
  else if (info.pmDuty) person.tag.append(Object.assign(document.createElement("span"), { className: "doing", textContent: shorten(pmDutyLines(info.pmDuty).slice(0, 2).join(" · "), 30) }));
  person.tag.append(name);
  person.tag.classList.toggle("planned", Boolean(info.planned));
  if (isMediaBuyer(info) && snapshot?.ads_board?.length) person.tag.prepend(adsBoardNode());
  person.adsSig = isMediaBuyer(info) ? adsSignature() : null;
}

// ---------- Media Buyer's live ads board ----------
// The Mac ads worker checks every account around the clock and keeps
// ads_board current; the board floats over the Media Buyer.
const isMediaBuyer = (info) => info.role === "media" && !info.extra && !info.planned;
const adsProblem = () => (snapshot?.ads_board ?? []).some((row) => row.status === "problem");
const adsSignature = () => JSON.stringify((snapshot?.ads_board ?? []).map((row) => [row.account_id, row.status, row.spend_today, row.checked_at, row.alerts?.length]));
function money(value, currency) {
  if (value === null || value === undefined) return "–";
  const n = Number(value);
  return `${currency === "HKD" ? "HK$" : "$"}${n >= 100 ? Math.round(n) : n.toFixed(n >= 10 ? 0 : 2)}`;
}
function adsBoardNode() {
  const rows = [...(snapshot?.ads_board ?? [])].filter((row) => row.status !== "no_spend" || row.alerts?.some((alert) => alert.severity === "problem"));
  const order = { problem: 0, watch: 1, healthy: 2, no_spend: 3 };
  rows.sort((a, b) => order[a.status] - order[b.status]);
  const board = document.createElement("div"); board.className = `ads-board${adsProblem() ? " alarm" : ""}`;
  const checked = (snapshot.ads_board ?? []).map((row) => row.checked_at).sort().pop();
  const head = document.createElement("div"); head.className = "ads-head";
  head.textContent = `📊 廣告 · ${checked ? ago(checked) : ""}`;
  board.append(head);
  for (const row of rows.slice(0, 4)) {
    const line = document.createElement("div"); line.className = `ads-row ${row.status}`;
    const label = `${{ boardwalk: "Boardwalk", mvp: "MVP" }[row.client_slug] ?? row.name.split(" (")[0].split(" · ")[0]} ${row.account_id.startsWith("gads-") ? "Google" : "Meta"}`;
    line.append(Object.assign(document.createElement("b"), { textContent: label }),
      Object.assign(document.createElement("span"), { textContent: `今日 ${money(row.spend_today, row.currency)} · 7日 ${money(row.spend_7d, row.currency)}${row.cost_per_result ? ` · ${money(row.cost_per_result, row.currency)}/個` : ""}` }));
    board.append(line);
    const alert = (row.alerts ?? []).find((item) => item.severity === "problem") ?? (row.status !== "healthy" ? row.alerts?.[0] : null);
    if (alert) board.append(Object.assign(document.createElement("div"), { className: `ads-alert ${alert.severity}`, textContent: `⚠️ ${alert.title}`, title: alert.detail }));
  }
  return board;
}
function syncAdsBoard() {
  for (const person of people.values()) {
    if (person.info && isMediaBuyer(person.info) && person.adsSig !== adsSignature()) renderTag(person);
  }
}
function librarySpot(zone, slots) {
  const library = stations.get(`${zone}:library`) ?? stations.get("hq:library");
  const key = `${zone}:library`;
  const slot = slots.get(key) ?? 0; slots.set(key, slot + 1);
  return { ...library.spots[slot % library.spots.length], key: `${key}:${slot % library.spots.length}` };
}
function syncPeople() {
  const seen = new Set();
  const slots = new Map();
  let loungeIndex = 0;
  const visits = new Map();
  office.forEach((info) => {
    const who = humanFor(info);
    info.visiting = who; info.visitSlot = who ? visits.get(who) ?? 0 : 0;
    if (who) visits.set(who, info.visitSlot + 1);
  });
  syncHumans(visits);
  office.forEach((info, index) => {
    seen.add(info.key);
    const stationKey = `${info.zone}:${info.role}`;
    const slot = slots.get(stationKey) ?? 0; slots.set(stationKey, slot + 1);
    // While its stage says it is gathering material, the agent stays at the
    // library of the brand it is working for.
    const target = info.fetching && BUSY.has(info.state) ? librarySpot(info.zone, slots) : targetFor(info, slot, info.state === "idle" ? loungeIndex++ : 0);
    let person = people.get(info.key);
    const taskId = info.current?.id ?? null;
    if (!person) {
      const look = looks[info.visual_key] ?? looks[info.key] ?? looks[info.role] ?? spareLooks[index % spareLooks.length];
      person = { ...makeSomeone(look, info.role, info.planned), key: info.key, path: [], target, taskId };
      person.root.position.copy(target.position); person.root.rotation.y = target.facing;
      person.root.traverse((node) => { node.userData.key = info.key; });
      scene.add(person.root);
      person.tag = document.createElement("div"); person.tag.className = "tag"; tagLayer.append(person.tag);
      people.set(info.key, person);
    } else if (taskId && taskId !== person.taskId && BUSY.has(info.state) && target.pose !== "fetch") {
      // A new task: first walk to the library for the brand guide and past
      // reports, then on to the station.
      routeTo(person, librarySpot(info.zone, slots));
      person.after = target; person.dwellUntil = null;
    } else if (person.after && BUSY.has(info.state) && target.pose !== "fetch") person.after = target;
    else {
      person.after = null;
      if (person.target.key !== target.key) routeTo(person, target); else person.target = target;
    }
    person.taskId = taskId;
    Object.assign(person, { info, index });
    renderTag(person);
  });
  for (const [key, person] of people) if (!seen.has(key)) { scene.remove(person.root); person.tag.remove(); people.delete(key); }
  lightScreens();
}
// Light the screens of stations whose agent is sitting there.
function lightScreens() {
  for (const entry of stations.values()) for (const screen of entry.screens) screen.material.color.set(SCREEN_TINT.off);
  for (const person of people.values()) {
    if (person.path.length) continue;
    const screens = person.target.screens ?? person.target.station?.screens ?? [];
    for (const screen of screens) screen.material.color.set(SCREEN_TINT[person.info.state] ?? SCREEN_TINT.off);
  }
}

// ---------- animation ----------
const timer = new THREE.Timer();
function pose(person, t) {
  const { body, legL, legR, armL, armR, head } = person;
  const state = person.info?.state;
  const kind = person.target.pose;
  const move = reducedMotion ? 0 : 1;
  const busy = state === "working";
  armL.rotation.set(0, 0, 0); armR.rotation.set(0, 0, 0); head.rotation.set(0, 0, 0);
  const seated = kind === "sit" || kind === "draw" || kind === "calc" || kind === "lounge";
  body.position.y = seated ? (kind === "draw" ? -0.18 : -0.3) : Math.sin(t * 2) * 0.01 * move;
  legL.rotation.x = legR.rotation.x = seated ? -Math.PI / 2 : 0;
  if (kind === "fetch" && BUSY.has(state)) { // takes a binder off the shelf and leafs through it
    const reach = Math.sin(t * 1.3) > 0;
    armR.rotation.set(reach ? -2.0 + Math.sin(t * 3) * 0.1 * move : -1.1, 0, -0.1); armL.rotation.set(-1.0, 0, 0.2); head.rotation.set(reach ? -0.25 : 0.3, 0, 0); return;
  }
  if (state === "waiting") { armR.rotation.set(-2.9 + Math.sin(t * 3) * 0.12 * move, 0, -0.15); head.rotation.set(-0.15, 0, 0); return; }
  if (state === "failed") { armL.rotation.x = armR.rotation.x = -0.4; head.rotation.set(0.25, Math.sin(t * 2) * 0.4 * move, 0); return; }
  if (state === "planned") { armL.rotation.x = armR.rotation.x = seated ? -0.3 : 0; head.rotation.set(0.3, 0, 0.15); return; }
  if (kind === "lounge") { armR.rotation.x = -1.3; armL.rotation.x = -0.3; head.rotation.set(0.1, Math.sin(t * 0.5) * 0.3 * move, 0.15); return; }
  if (kind === "coffee") { armR.rotation.x = -1.4; head.rotation.set(0, Math.sin(t * 0.6) * 0.3 * move, 0); return; }
  if (!busy) { armL.rotation.x = armR.rotation.x = seated ? -0.8 : -0.1; head.rotation.set(0, Math.sin(t * 0.8) * 0.3 * move, 0); return; }
  switch (kind) {
    case "draw": // circles with the pen on the drafting board
      armR.rotation.set(-1.25 + Math.sin(t * 5) * 0.12 * move, 0, Math.cos(t * 5) * 0.15 * move); armL.rotation.set(-0.9, 0, 0.1); head.rotation.set(0.35, 0, 0); break;
    case "board": // writing on the mind map
      armR.rotation.set(-2.2 + Math.sin(t * 4) * 0.15 * move, 0, Math.sin(t * 2.3) * 0.25 * move); armL.rotation.x = -0.2; head.rotation.set(-0.15, Math.sin(t * 1.1) * 0.15 * move, 0); break;
    case "direct": // points across the planning table, clipboard in the other hand
      armR.rotation.set(-1.45 + Math.sin(t * 1.6) * 0.1 * move, 0, -0.25 + Math.sin(t * 0.9) * 0.35 * move); armL.rotation.set(-1.0, 0, 0.25); head.rotation.set(0.2, Math.sin(t * 0.9) * 0.3 * move, 0); break;
    case "phone": // phone at the ear, talking with the other hand
      armL.rotation.set(-2.45, 0, 0.45); armR.rotation.set(-0.9 + Math.sin(t * 2.4) * 0.3 * move, 0, -Math.abs(Math.sin(t * 1.2)) * 0.3 * move); head.rotation.set(0, 0, -0.2 + Math.sin(t * 0.7) * 0.1 * move); body.rotation.y = Math.sin(t * 0.5) * 0.25 * move; break;
    case "calc": // taps the calculator, the other hand on the receipts
      armR.rotation.set(-1.05 + Math.abs(Math.sin(t * 9)) * 0.12 * move, 0, -0.18); armL.rotation.set(-1.0, 0, 0.1); head.rotation.set(0.35, 0, 0); break;
    default: // typing
      armL.rotation.x = -1.1 + Math.sin(t * 14) * 0.08 * move; armR.rotation.x = -1.1 + Math.sin(t * 14 + 1.4) * 0.08 * move; head.rotation.set(0.12, 0, 0);
  }
}
let frameCount = 0;
function animate() {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05), t = timer.getElapsed();
  for (const person of people.values()) {
    const next = person.path[0];
    const { root, body, legL, legR, armL, armR, head } = person;
    body.rotation.y = 0;
    if (next && person.rigged) {
      person.arrived = null;
      const delta = next.clone().sub(root.position); delta.y = 0;
      const step = reducedMotion ? Infinity : 2.0 * dt;
      if (delta.length() <= step) { root.position.copy(next); person.path.shift(); }
      else {
        root.position.addScaledVector(delta.normalize(), step);
        // Turn smoothly towards where they are going.
        const want = Math.atan2(delta.x, delta.z);
        const turn = Math.atan2(Math.sin(want - root.rotation.y), Math.cos(want - root.rotation.y));
        root.rotation.y += turn * Math.min(1, dt * 10);
      }
      root.visible = true;
      playClip(person, "Walk", dt);
      continue;
    }
    if (next) {
      person.arrived = null;
      const delta = next.clone().sub(root.position); delta.y = 0;
      const step = reducedMotion ? Infinity : 3.6 * dt;
      if (delta.length() <= step) { root.position.copy(next); person.path.shift(); }
      else { root.position.addScaledVector(delta.normalize(), step); root.rotation.y = Math.atan2(delta.x, delta.z); }
      const swing = Math.sin(t * 10) * 0.6;
      body.position.y = Math.abs(Math.sin(t * 10)) * 0.04;
      legL.rotation.x = swing; legR.rotation.x = -swing; armL.rotation.set(-swing * 0.8, 0, 0); armR.rotation.set(swing * 0.8, 0, 0); head.rotation.set(0, 0, 0);
      root.visible = true;
      continue;
    }
    if (person.arrived !== person.target.key) { person.arrived = person.target.key; lightScreens(); }
    if (person.after) {
      person.dwellUntil ??= t + FETCH_SECONDS;
      if (t >= person.dwellUntil) { const next = person.after; person.after = null; routeTo(person, next); renderTag(person); continue; }
    }
    if (person.rigged) {
      const turn = Math.atan2(Math.sin(person.target.facing - root.rotation.y), Math.cos(person.target.facing - root.rotation.y));
      root.rotation.y += turn * Math.min(1, dt * 8);
      root.visible = person.target.pose !== "away";
      playClip(person, clipFor(person), dt);
      continue;
    }
    root.rotation.y = person.target.facing;
    root.visible = person.target.pose !== "away";
    pose(person, t);
  }
  for (const person of humans.values()) { if (person.rigged) { playClip(person, clipFor(person), dt); continue; } person.body.rotation.y = 0; pose(person, t); if (person.info.state === "waiting-human") { person.head.rotation.set(-0.05, Math.sin(t * 0.7) * 0.25, 0); } }
  stepCamera(dt);
  if (++frameCount % 3 === 0) renderer.shadowMap.needsUpdate = true;
  if (composer) { composer.render(dt); watchFrameRate(dt); } else renderer.render(scene, camera);
  placeOverlays();
  requestAnimationFrame(animate);
}

const projected = new THREE.Vector3();
function toScreen(vector, width, height) {
  projected.copy(vector).project(camera);
  return [(projected.x + 1) / 2 * width, (1 - projected.y) / 2 * height];
}
let hudCache = null, hudAt = 0;
function hudBox() {
  const now = performance.now();
  if (!hudCache || now - hudAt > 1000) { const hostRect = host.getBoundingClientRect(), rect = document.querySelector(".hud").getBoundingClientRect(); hudCache = { left: rect.left - hostRect.left, right: rect.right - hostRect.left, bottom: rect.bottom - hostRect.top }; hudAt = now; }
  return hudCache;
}
function placeOverlays() {
  const { width, height } = host.getBoundingClientRect();
  // Tags nearer the front are placed first; a tag that would cover one already
  // placed moves up until it is clear.
  const placed = [];
  const visible = [...people.values(), ...humans.values()].filter((person) => person.root.visible);
  for (const person of people.values()) if (!person.root.visible) person.tag.hidden = true;
  const spots = visible.map((person) => {
    const [x, y] = toScreen(new THREE.Vector3(0, 2.2 + person.body.position.y, 0).applyMatrix4(person.root.matrixWorld), width, height);
    return { person, x, y };
  }).sort((a, b) => b.y - a.y);
  for (const entry of spots) {
    const { person } = entry;
    person.tag.hidden = entry.x < -80 || entry.x > width + 80 || entry.y < -20 || entry.y > height + 160;
    if (person.tag.hidden) continue;
    // Measuring a tag forces a page layout, so its size is kept until its text changes.
    person.tagSize ??= [person.tag.offsetWidth, person.tag.offsetHeight];
    const [w, h] = person.tagSize;
    let y = entry.y;
    for (let tries = 0; tries < 6; tries++) {
      const hit = placed.find((box) => Math.abs(box.x - entry.x) < (box.w + w) / 2 + 2 && y > box.y - box.h - 1 && y - h < box.y + 1);
      if (!hit) break;
      y = hit.y - hit.h - 2;
    }
    placed.push({ x: entry.x, y, w, h });
    person.tag.style.transform = `translate(${entry.x}px, ${y}px) translate(-50%, -100%)`;
    person.tag.classList.toggle("active", hoveredKey === person.key || selectedKey === person.key);
  }
  // Zone signs sit above each zone's back wall.
  for (const [key, node] of zoneTags) {
    const [x0, x1] = ZONE_BOUNDS[key];
    let [x, y] = toScreen(new THREE.Vector3((x0 + x1) / 2 + 1, 6.4, ROOM.minZ - 0.3), width, height);
    const hud = hudBox();
    if (x + node.offsetWidth / 2 > hud.left && x - node.offsetWidth / 2 < hud.right && y - node.offsetHeight < hud.bottom + 8) y = hud.bottom + 8 + node.offsetHeight;
    node.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
  }
}

// ---------- camera: a perspective view you can zoom, pan and turn ----------
// Scroll or pinch to zoom (towards the pointer), drag to move around, and
// right-drag or shift-drag to turn and tilt. Double-click or ⟲ goes back to
// the whole floor.
const HOME = { azimuth: 0.32, elevation: 0.56 };
const view = { target: new THREE.Vector3(roomCX, 0, roomCZ), distance: 60, azimuth: HOME.azimuth, elevation: HOME.elevation };
const goal = { target: view.target.clone(), distance: 60, azimuth: HOME.azimuth, elevation: HOME.elevation };
let fitDistance = 60;
const homeTarget = new THREE.Vector3(roomCX, 0, roomCZ);
function placeCamera(state, target = camera) {
  const flat = Math.cos(state.elevation) * state.distance;
  target.position.set(state.target.x + Math.sin(state.azimuth) * flat, state.target.y + Math.sin(state.elevation) * state.distance, state.target.z + Math.cos(state.azimuth) * flat);
  target.lookAt(state.target);
  target.updateMatrixWorld();
}
// The farthest the camera needs to be for the whole floor to fit under the
// status bar, at the home angle.
function fitHome(width, height) {
  const top = 1 - 2 * Math.min(140, height * 0.2) / height;
  const corners = [];
  for (const x of [ROOM.minX, ROOM.maxX]) for (const z of [ROOM.minZ, ROOM.maxZ + 0.6]) for (const y of [0, 4.2]) corners.push(new THREE.Vector3(x, y, z));
  const probe = { target: homeTarget, distance: 0, ...HOME };
  const forward = new THREE.Vector3(-Math.sin(HOME.azimuth), 0, -Math.cos(HOME.azimuth));
  const fits = (distance) => {
    probe.distance = distance; placeCamera(probe);
    let minY = Infinity, maxY = -Infinity;
    for (const corner of corners) {
      const p = corner.clone().project(camera);
      if (Math.abs(p.x) > 0.98) return [false, 0];
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    return [maxY - minY < top + 0.98, (maxY + minY) / 2 - (top - 0.98) / 2];
  };
  let hi = 300;
  // Find the distance, then centre the floor vertically under the status bar.
  for (let round = 0; round < 4; round++) {
    let lo = 8; hi = 300;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(mid)[0]) hi = mid; else lo = mid; }
    homeTarget.addScaledVector(forward, fits(hi)[1] * hi * 0.4);
  }
  return hi;
}
function resetView() {
  goal.target.copy(homeTarget); goal.distance = fitDistance; goal.azimuth = HOME.azimuth; goal.elevation = HOME.elevation;
}
let firstFit = true;
function resize() {
  const { width, height } = host.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setSize(width, height);
  composer?.setPixelRatio(Math.min(devicePixelRatio, 1.5)); composer?.setSize(width, height);
  camera.aspect = width / height; camera.updateProjectionMatrix();
  const wasHome = firstFit || (Math.abs(goal.distance - fitDistance) < 0.01 && goal.target.distanceTo(homeTarget) < 0.01);
  homeTarget.set(roomCX, 0, roomCZ);
  fitDistance = fitHome(width, height);
  if (wasHome) { resetView(); if (firstFit) { view.target.copy(goal.target); view.distance = goal.distance * 1.25; } firstFit = false; }
  placeCamera(view);
}
const clampGoal = () => {
  goal.distance = THREE.MathUtils.clamp(goal.distance, 9, fitDistance * 1.5);
  goal.elevation = THREE.MathUtils.clamp(goal.elevation, 0.28, 1.4);
  goal.azimuth = THREE.MathUtils.clamp(goal.azimuth, -1.25, 1.25);
  goal.target.x = THREE.MathUtils.clamp(goal.target.x, ROOM.minX, ROOM.maxX);
  goal.target.z = THREE.MathUtils.clamp(goal.target.z, ROOM.minZ, ROOM.maxZ + 2);
};
function stepCamera(dt) {
  const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 9);
  view.target.lerp(goal.target, k);
  view.distance += (goal.distance - view.distance) * k;
  view.azimuth += (goal.azimuth - view.azimuth) * k;
  view.elevation += (goal.elevation - view.elevation) * k;
  placeCamera(view);
}
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function groundAt(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((clientX - rect.left) / rect.width * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), camera);
  return ray.ray.intersectPlane(groundPlane, new THREE.Vector3());
}
function zoomBy(factor, clientX, clientY) {
  const before = goal.distance;
  goal.distance = THREE.MathUtils.clamp(before * factor, 9, fitDistance * 1.5);
  // Zoom towards the point under the pointer.
  const point = clientX === undefined ? null : groundAt(clientX, clientY);
  if (point) goal.target.lerp(point, 1 - goal.distance / before);
  clampGoal();
}
function panBy(dx, dy) {
  const { height } = host.getBoundingClientRect();
  const perPixel = 2 * view.distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / height;
  const right = new THREE.Vector3(Math.cos(view.azimuth), 0, -Math.sin(view.azimuth));
  const forward = new THREE.Vector3(-Math.sin(view.azimuth), 0, -Math.cos(view.azimuth));
  goal.target.addScaledVector(right, -dx * perPixel).addScaledVector(forward, dy * perPixel / Math.max(Math.sin(view.elevation), 0.35));
  clampGoal();
}
function turnBy(dx, dy) { goal.azimuth -= dx * 0.006; goal.elevation += dy * 0.004; clampGoal(); }

const canvas = renderer.domElement;
canvas.style.touchAction = "none";
const pointers = new Map();
let dragMode = null, dragged = 0, pinch = null;
canvas.addEventListener("pointerdown", (event) => {
  canvas.setPointerCapture?.(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  dragged = 0;
  dragMode = event.button === 2 || event.shiftKey || event.altKey ? "turn" : "pan";
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { gap: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
});
canvas.addEventListener("pointermove", (event) => {
  const last = pointers.get(event.pointerId);
  if (!last) return;
  const dx = event.clientX - last.x, dy = event.clientY - last.y;
  last.x = event.clientX; last.y = event.clientY;
  dragged += Math.abs(dx) + Math.abs(dy);
  if (pointers.size === 2 && pinch) {
    const [a, b] = [...pointers.values()];
    const gap = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    if (gap > 0 && pinch.gap > 0) zoomBy(pinch.gap / gap, x, y);
    panBy(x - pinch.x, y - pinch.y);
    pinch = { gap, x, y };
    return;
  }
  if (dragged < 4) return;
  canvas.classList.add("dragging"); tooltip.hidden = true;
  if (dragMode === "turn") turnBy(dx, dy); else panBy(dx, dy);
});
const endPointer = (event) => {
  pointers.delete(event.pointerId);
  if (pointers.size < 2) pinch = null;
  if (!pointers.size) canvas.classList.remove("dragging");
};
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);
canvas.addEventListener("contextmenu", (event) => event.preventDefault());
canvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  // Trackpad pinch arrives as a wheel event with ctrlKey.
  const scale = event.ctrlKey ? 0.01 : 0.0015;
  zoomBy(Math.exp(event.deltaY * scale), event.clientX, event.clientY);
}, { passive: false });
canvas.addEventListener("dblclick", resetView);
{
  const controls = document.createElement("div"); controls.className = "view-controls";
  const button = (text, title, action) => { const node = document.createElement("button"); node.type = "button"; node.textContent = text; node.title = title; node.setAttribute("aria-label", title); node.addEventListener("click", action); controls.append(node); };
  button("＋", "放大", () => zoomBy(0.7));
  button("－", "縮細", () => zoomBy(1.4));
  button("⟲", "睇返成層", resetView);
  button("↺", "向左轉", () => { goal.azimuth += 0.35; clampGoal(); });
  button("↻", "向右轉", () => { goal.azimuth -= 0.35; clampGoal(); });
  if (document.fullscreenEnabled) button("⛶", "全螢幕", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
  host.append(controls);
}
document.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (event.key === "+" || event.key === "=") zoomBy(0.8);
  else if (event.key === "-") zoomBy(1.25);
  else if (event.key === "0") resetView();
  else if (event.key.startsWith("Arrow")) panBy({ ArrowLeft: 40, ArrowRight: -40 }[event.key] ?? 0, { ArrowUp: 40, ArrowDown: -40 }[event.key] ?? 0);
});

// ---------- zone signs with the event board ----------
const zoneTags = new Map();
for (const zone of ZONES) {
  const node = document.createElement("div"); node.className = "zone-tag"; node.style.setProperty("--zone", zone.color);
  tagLayer.append(node); zoneTags.set(zone.key, node);
}
const el = (tag, className, content) => { const node = document.createElement(tag); if (className) node.className = className; if (content !== undefined) node.textContent = content; return node; };
function renderZoneTags() {
  const counts = zoneCounts(office);
  for (const zone of ZONES) {
    const node = zoneTags.get(zone.key);
    const count = counts[zone.key];
    const head = el("span", "zone-head");
    head.append(el("strong", "", zone.name), el("span", "zone-count", count.total ? [count.busy && `${count.busy} 做緊`, count.waiting && `${count.waiting} 等批`, count.total - count.busy - count.waiting > 0 && `${count.total - count.busy - count.waiting} 其他`].filter(Boolean).join(" · ") : "冇人做緊"));
    node.replaceChildren(head);
    for (const board of boards.filter((entry) => entry.zone === zone.key).slice(0, 2)) {
      const chip = el("button", "zone-event"); chip.type = "button";
      const top = el("span", "zone-event-top"); top.append(el("span", "", `🎪 ${shorten(board.title, 26)}`), el("b", "", board.countdown));
      const bar = el("span", "event-bar"); const fill = el("i"); fill.style.width = `${board.percent}%`; bar.append(fill);
      const flags = [board.counts.blocked && `🔴 ${board.counts.blocked} 卡住`, board.counts.overdue && `⚠️ ${board.counts.overdue} 過期`, board.counts.due_soon && `⏰ ${board.counts.due_soon} 就到期`].filter(Boolean).join("  ");
      chip.append(top, bar, el("small", "", `${board.progressText}${flags ? ` · ${flags}` : ""}`));
      chip.addEventListener("click", () => openDrawer("events"));
      node.append(chip);
    }
  }
}

// ---------- interaction ----------
const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
function personAt(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects([...people.values(), ...humans.values()].filter((person) => person.root.visible).map((person) => person.root), true);
  if (!hits.length) return null;
  const data = hits[0].object.userData;
  return data.human ? { human: data.human } : people.get(data.key) ?? null;
}
// Clicking an agent opens its console (task, approve / ask for changes, new
// task); clicking a person lists what is waiting for them.
function openAgent(key, taskId) {
  const info = office.find((item) => item.key === key);
  if (!info || info.planned) return;
  selectedKey = key; renderDrawer(); closeDrawer();
  void window.OfficeControl.openAgent(info, snapshot?.tasks ?? [], taskId);
}
function openHuman(key) { closeDrawer(); window.OfficeControl.openHuman(key, office); }
window.addEventListener("office-open-agent", (event) => openAgent(event.detail.key, event.detail.taskId));
window.addEventListener("office-refresh", () => { setTimeout(() => void refresh(), 600); });
window.addEventListener("office-console-closed", () => { selectedKey = null; });
const zoneName = Object.fromEntries(ZONES.map((zone) => [zone.key, zone.name]));
function describe(info) {
  if (info.planned) return "呢個崗位未有 AI 員工。";
  if (info.state === "paused") return "暫停中，唔會接新 task";
  if (info.pmDuty) return pmDutyLines(info.pmDuty).join(" · ");
  if (!info.current) return "冇手頭嘢做";
  return `${info.current.title}${info.current.current_stage ? ` — ${label(info.current.current_stage)}` : ""}`;
}
function showTooltip(info, x, y) {
  tooltip.replaceChildren();
  const role = ROLES[info.role]?.label ?? "";
  tooltip.append(el("strong", "", `${info.name} · ${STATES[info.state].label}`), el("div", "", describe(info)),
    el("small", "", [role, info.brand ? zoneName[info.brand] : null, info.queued ? `排隊 ${info.queued}` : null].filter(Boolean).join(" · ")));
  const rect = host.getBoundingClientRect();
  tooltip.style.left = `${Math.min(x - rect.left + 16, rect.width - 290)}px`;
  tooltip.style.top = `${y - rect.top + 16}px`;
  tooltip.hidden = false;
}
renderer.domElement.addEventListener("mousemove", (event) => {
  if (pointers.size) return;
  const person = personAt(event);
  hoveredKey = person?.key ?? null;
  renderer.domElement.style.cursor = person && !person.info?.planned ? "pointer" : "default";
  if (person?.info) showTooltip(person.info, event.clientX, event.clientY); else tooltip.hidden = true;
});
renderer.domElement.addEventListener("mouseleave", () => { hoveredKey = null; tooltip.hidden = true; });
renderer.domElement.addEventListener("click", (event) => { if (dragged >= 4) return; const person = personAt(event); if (person?.human) openHuman(person.human); else if (person) openAgent(person.key); });

// ---------- HUD and drawer ----------
const drawer = document.getElementById("drawer");
const drawerButton = document.getElementById("drawer-button");
function openDrawer(section) {
  drawer.hidden = false; drawerButton.setAttribute("aria-expanded", "true");
  if (section) document.getElementById(`${section}-title`)?.scrollIntoView({ block: "start" });
}
function closeDrawer() { drawer.hidden = true; drawerButton.setAttribute("aria-expanded", "false"); }
drawerButton.addEventListener("click", () => (drawer.hidden ? openDrawer() : closeDrawer()));
document.getElementById("drawer-close").addEventListener("click", closeDrawer);
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !drawer.hidden) closeDrawer(); });

function renderHud() {
  const real = office.filter((info) => !info.planned);
  const count = (state) => real.filter((info) => info.state === state).length;
  document.getElementById("summary").replaceChildren(...[["working", "做緊"], ["waiting", "等你批"], ["queued", "排隊"], ["failed", "出錯"], ["idle", "得閒"]].map(([state, text]) => {
    const chip = el("span", "chip"); const dot = el("i"); dot.style.background = STATES[state].color; chip.append(dot, `${count(state)} ${text}`);
    return chip;
  }));
  const pending = snapshot?.pending_approvals?.length ?? 0;
  const approvals = document.getElementById("approvals");
  approvals.hidden = !pending; approvals.textContent = `✋ 有 ${pending} 樣嘢等你批`;
  const latest = snapshot?.events?.[0];
  drawerButton.querySelector("small").textContent = latest ? ago(latest.created_at) : "";
}
function renderDrawer() {
  const groups = ZONES.map((zone) => {
    const here = office.filter((info) => (info.state === "idle" || info.state === "paused" || info.planned ? "hq" : info.zone) === zone.key);
    const section = el("li", "agent-zone");
    section.append(el("span", "agent-zone-name", zone.name)); section.style.setProperty("--zone", zone.color);
    if (!here.length) section.append(el("span", "agent-meta", "冇人喺度"));
    for (const info of here) {
      const button = el("button", `agent${selectedKey === info.key ? " selected" : ""}${info.planned ? " planned" : ""}`); button.type = "button";
      const top = el("span", "agent-top"); top.append(el("span", "", `${ROLES[info.role]?.icon ?? ""} ${info.name}`));
      const state = el("span", "agent-state"); const swatch = el("i"); swatch.style.background = STATES[info.state].color; state.append(swatch, STATES[info.state].label); top.append(state);
      const meta = el("span", "agent-meta", info.planned ? ROLES[info.role]?.label : [info.current?.current_stage ? label(info.current.current_stage) : null, `排隊 ${info.queued}`, `今日完成 ${info.doneToday}`].filter(Boolean).join(" · "));
      button.append(top, el("span", "agent-task", describe(info)), meta);
      button.addEventListener("click", () => openAgent(info.key));
      button.addEventListener("mouseenter", () => { hoveredKey = info.key; });
      button.addEventListener("mouseleave", () => { hoveredKey = null; });
      section.append(button);
    }
    return section;
  });
  document.getElementById("agents").replaceChildren(...groups);
  const tasks = new Map((snapshot?.tasks ?? []).map((task) => [task.id, task]));
  const names = new Map(office.map((info) => [info.key, info.name]));
  const events = (snapshot?.events ?? []).slice(0, 25);
  document.getElementById("feed").replaceChildren(...(events.length ? events.map((event) => {
    const task = tasks.get(event.task_id);
    const item = el("li"); const button = el("button", "", event.summary);
    button.type = "button"; button.addEventListener("click", () => (task ? openAgent(task.assigned_agent, task.id) : undefined));
    item.append(button, el("small", "", [names.get(task?.assigned_agent) ?? "AI", task?.title, ago(event.created_at)].filter(Boolean).join(" · ")));
    return item;
  }) : [el("li", "", "未有 activity。")]));
}
function renderEventBoards() {
  const container = document.getElementById("events");
  document.getElementById("events-title").hidden = !boards.length;
  container.replaceChildren(...boards.map((board) => {
    const card = el("button", "event-card"); card.type = "button";
    card.addEventListener("click", () => void window.office.open("/team-hub/ai-workspace/events"));
    const top = el("span", "event-top"); top.append(el("strong", "", board.title), el("span", "event-countdown", board.countdown));
    const bar = el("span", "event-bar"); const fill = el("i"); fill.style.width = `${board.percent}%`; bar.append(fill);
    card.append(top, bar, el("span", "agent-meta", `${zoneName[board.zone]} · ${board.progressText} · ${board.percent}%`));
    for (const section of board.sections) {
      card.append(el("span", `event-section ${section.key}`, section.title));
      for (const [title, meta] of section.items.slice(0, 4)) { const line = el("span", "event-line"); line.append(el("span", "", title), el("small", "", meta)); card.append(line); }
      if (section.items.length > 4) card.append(el("small", "event-more", `仲有 ${section.items.length - 4} 項`));
    }
    if (board.owners.length) {
      card.append(el("span", "event-section owners", "👤 邊個要做咩"));
      for (const entry of board.owners) { const line = el("span", "event-line"); line.append(el("span", "", `${entry.owner}：${entry.open} 項`), el("small", "", entry.next ? `下一樣：${entry.next}` : "")); card.append(line); }
    }
    return card;
  }));
}
document.getElementById("approvals").addEventListener("click", () => openHuman(null));

// ---------- data ----------
function setStatus(kind, message) {
  document.getElementById("status").className = `status ${kind}`;
  document.getElementById("status-text").textContent = message;
}
async function refresh() {
  const result = await window.office.snapshot();
  if (result.error === "not_configured") { setStatus("bad", "未連接"); void showSettings(); return; }
  if (result.error === "bad_token") { setStatus("bad", "Token 唔啱"); void showSettings("Token 唔啱，請再貼一次。"); return; }
  if (result.error === "signed_out") { setStatus("bad", "請先登入"); window.OfficeControl.signInPrompt(); return; }
  if (result.error) { setStatus("bad", `連唔到 portal（${result.error}）`); return; }
  snapshot = result.data;
  office = deriveOffice(snapshot);
  // With the ads watch running the Media Buyer is on duty around the clock.
  if (snapshot.ads_board?.length) for (const info of office) if (isMediaBuyer(info) && info.state === "idle") { info.state = "working"; info.watchingAds = true; }
  // With the 15-minute tick running the Project Manager is on duty at its station.
  applyPmDuty(office, snapshot);
  boards = deriveEventBoards(snapshot);
  syncPeople();
  renderHud();
  renderZoneTags();
  renderDrawer();
  renderEventBoards();
  syncAdsBoard();
  setStatus("ok", snapshot.demo ? "示範數據，唔係真嘅 task" : `每 10 秒更新 · ${new Date().toLocaleTimeString("en-GB")}`);
}

const settings = document.getElementById("settings");
async function showSettings(message = "") {
  const config = await window.office.getConfig();
  document.getElementById("portal-url").value = config.portalUrl;
  document.getElementById("token").placeholder = config.hasToken ? "已儲存（留空就唔改）" : "AI_OFFICE_TOKEN";
  const error = document.getElementById("settings-error");
  error.textContent = message; error.hidden = !message;
  settings.hidden = false;
}
document.getElementById("settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const error = document.getElementById("settings-error");
  try {
    await window.office.saveConfig({ portalUrl: document.getElementById("portal-url").value, token: document.getElementById("token").value });
    document.getElementById("token").value = "";
    settings.hidden = true;
    await refresh();
  } catch (caught) { error.textContent = String(caught?.message ?? caught).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""); error.hidden = false; }
});
document.getElementById("settings-cancel").addEventListener("click", () => { settings.hidden = true; });
document.getElementById("settings-button").addEventListener("click", () => void showSettings());
window.office.onShowSettings(() => void showSettings());
window.office.onRefresh(() => void refresh());

new ResizeObserver(resize).observe(host);
window.addEventListener("focus", () => void refresh());
resize();
animate();
void refresh();
setInterval(() => void refresh(), POLL_MS);
