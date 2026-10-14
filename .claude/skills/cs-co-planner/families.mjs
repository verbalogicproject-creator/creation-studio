#!/usr/bin/env node
// Families and ecosystem map from the committed surface graph (read-only, free).
// Usage (from the repo root): node .claude/skills/cs-co-planner/families.mjs [module-id|window-id]
import { readFileSync } from "node:fs";

const g = JSON.parse(readFileSync("packages/synth/surface-graph.json", "utf8"));
const byId = new Map(g.nodes.map((n) => [n.id, n]));
const kind = (id) => id.split("::")[0];
const count = (pred) => g.edges.filter(pred).length;
const focus = process.argv[2];

if (focus) {
  // Everything the graph knows that touches one node: its neighbours, grouped by edge type.
  const id = byId.has(focus) ? focus : [...byId.keys()].find((k) => k.endsWith("::" + focus));
  if (!id) { console.error(`no node matches "${focus}"`); process.exit(1); }
  console.log(id, JSON.stringify(byId.get(id).extra ?? {}));
  const groups = {};
  for (const e of g.edges) {
    if (e.src === id) (groups[`-${e.type}->`] ??= []).push(e.tgt);
    if (e.tgt === id) (groups[`<-${e.type}-`] ??= []).push(e.src);
  }
  for (const [k, v] of Object.entries(groups)) console.log(`  ${k} (${v.length}): ${v.slice(0, 12).join(", ")}${v.length > 12 ? " …" : ""}`);
  process.exit(0);
}

console.log("## Module families (module -in_category-> category)");
const fam = {};
for (const e of g.edges.filter((e) => e.type === "in_category")) (fam[e.tgt] ??= []).push(e.src);
for (const [cat, mods] of Object.entries(fam)) {
  console.log(`\n${cat} (${mods.length})`);
  for (const m of mods.sort()) {
    const x = byId.get(m)?.extra ?? {};
    const sounds = count((e) => e.type === "sound_uses" && e.tgt === m);
    const presets = count((e) => e.type === "preset_for" && e.tgt === m);
    const ports = count((e) => e.type === "has_port" && e.src === m);
    console.log(`  ${x.id ?? m}  v${x.version ?? "?"}  ${x.runtime ?? "?"}  voices=${x.voices ?? "?"}  ports=${ports}  sounds=${sounds}  presets=${presets}`);
  }
}

console.log("\n## Windows and how they connect");
const windows = g.nodes.filter((n) => kind(n.id) === "window");
for (const w of windows) {
  const opens = g.edges.filter((e) => e.type === "opens" && e.tgt === w.id).map((e) => e.src.replace("command::", ""));
  const links = count((e) => (e.src === w.id || e.tgt === w.id) && e.type !== "opens");
  console.log(`  ${w.id.replace("window::", "")}  opened-by=[${opens.join(", ")}]  other-edges=${links}`);
}
const handoffs = count((e) => kind(e.src) === "window" && kind(e.tgt) === "window");
console.log(`\nwindow->window edges declared: ${handoffs}${handoffs ? "" : " (no handoffs are declared: drag, send-to and focus links between windows are invisible to the graph)"}`);

// ---------- Shared state: which stores each window's code touches (fix 4, 2026-10-14) ----------
// The graph has no window->window edges, but two windows that touch the same store can hand off through it (or already
// do). A static scan of the code each window wraps: zustand stores (`create(` exports) and the song store. Read-only.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const WEB = "apps/web/src";
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : []; });
const files = walk(WEB);
const text = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
const stores = new Set();
for (const t of text.values()) for (const m of t.matchAll(/export const (\w+)\s*(?::[^=]+)?=\s*(?:create|createStore|create\w+Store)\b/g)) stores.add(m[1]);
stores.add("synthStore"); stores.add("session");
const registry = readFileSync(`${WEB}/desk/registry.ts`, "utf8");
const wraps = new Map([...registry.matchAll(/type: "([\w-]+)"[^\n]*?wraps: \[([^\]]*)\]/g)].map((m) => [m[1], [...m[2].matchAll(/"([^"]+)"/g)].map((x) => `${WEB}/pages/Synth/${x[1]}`)]));
for (const [f, t] of text) for (const m of t.matchAll(/registerBody\("([\w-]+)"/g)) wraps.set(m[1], [...(wraps.get(m[1]) ?? []), f]);
const usedBy = new Map();
console.log("\n## Shared state by window (stores each window's code touches; w = writes: setState, a store action or a session call)");
for (const [w, fs] of [...wraps].sort()) {
  const t = fs.map((f) => text.get(f) ?? "").join("\n");
  const touched = [...stores].filter((s) => new RegExp(`\\b${s}\\b`).test(t)).map((s) => {
    const writes = new RegExp(`\\b${s}\\.(setState|getState\\(\\)\\.(set|commit|apply|add|remove|update|toggle|open|select)\\w*)|\\b${s}\\.(?!subscribe|getState)\\w+\\(`).test(t);
    (usedBy.get(s) ?? usedBy.set(s, []).get(s)).push(w);
    return writes ? `${s}(w)` : s;
  });
  console.log(`  ${w}: ${touched.join(", ") || "(none found)"}`);
}
console.log("\n## Stores shared by 2+ windows (possible handoff channels)");
for (const [s, ws] of [...usedBy].filter(([, ws]) => ws.length > 1).sort((a, b) => b[1].length - a[1].length)) console.log(`  ${s}: ${ws.join(", ")}`);
