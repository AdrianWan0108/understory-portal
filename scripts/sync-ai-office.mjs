// Copies the AI Office renderer (shared with the desktop app) into
// public/ai-office so the Team Hub can show the same 3D office.
// Runs before `next dev` and `next build`; the output is not committed.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "ai-office");
const renderer = join(root, "desktop", "ai-office", "renderer");
const web = join(root, "desktop", "ai-office", "web");
const three = join(root, "node_modules", "three", "build");

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "vendor", "three"), { recursive: true });
for (const file of ["state.js", "office.js", "control.js", "style.css"]) cpSync(join(renderer, file), join(out, file));
for (const file of ["index.html", "bridge.js", "demo.json"]) cpSync(join(web, file), join(out, file));
cpSync(join(renderer, "logos"), join(out, "logos"), { recursive: true });
// The rigged, animated person built in Blender (desktop/ai-office/blender/person.py).
cpSync(join(renderer, "models"), join(out, "models"), { recursive: true });
// The public Supabase URL and anon key (the same values the portal ships in its
// own browser bundle), so the office can keep the AI Workspace sign-in fresh.
const env = { ...process.env };
for (const file of [".env.local", ".env"]) {
  if (!existsSync(join(root, file))) continue;
  for (const line of readFileSync(join(root, file), "utf8").split("\n")) {
    const match = /^(NEXT_PUBLIC_SUPABASE_(?:URL|ANON_KEY))=(.*)$/.exec(line.trim());
    if (match && !env[match[1]]) env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}
writeFileSync(join(out, "auth-config.js"), `window.OFFICE_AUTH = ${JSON.stringify({ url: env.NEXT_PUBLIC_SUPABASE_URL ?? "", anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "" })};\n`);
for (const file of ["three.module.js", "three.core.js"]) {
  const source = join(three, file);
  if (existsSync(source)) cpSync(source, join(out, "vendor", "three", file));
}
// Post-processing add-ons (ambient occlusion), served as three/addons/.
const addons = join(root, "node_modules", "three", "examples", "jsm");
for (const dir of ["postprocessing", "shaders", "math", "utils", "loaders"]) if (existsSync(join(addons, dir))) cpSync(join(addons, dir), join(out, "vendor", "three", "addons", dir), { recursive: true });
if (!existsSync(join(out, "vendor", "three", "three.module.js"))) throw new Error("three is not installed: run npm install.");
console.log("AI Office copied to public/ai-office");
