import type { SagRect } from "./live.ts";

/** The pure parts of apps/web/scripts/faces-check.ts: everything that can be judged without a browser. */
export type FaceSurface = { modules: readonly { id: string; name: string; category: string }[]; windows: readonly { id: string; status: string }[] };
export type FaceModule = { id: string; name: string; category: "instrument" | "effect"; handMade: boolean };

/** Ids passed to `registerFace("id", ...)` in the face registry's source. */
export function registeredFaces(source: string): string[] {
  return [...source.matchAll(/registerFace\(\s*["']([\w-]+)["']/g)].map((m) => m[1]!);
}

/** Every instrument and effect has a face: a hand-made one if registered, otherwise the AutoFace. */
export function faceModules(surface: FaceSurface, registered: readonly string[]): FaceModule[] {
  return surface.modules.filter((m): m is typeof m & { category: "instrument" | "effect" } => m.category === "instrument" || m.category === "effect")
    .map((m) => ({ id: m.id, name: m.name, category: m.category, handMade: registered.includes(m.id) }));
}

/** The windows added with the debug console, checked when the surface says they are built. */
export const NEW_WINDOWS = ["w:glassbox", "w:findings", "w:copilot", "w:journeys", "w:ears"] as const;
export const newWindows = (surface: FaceSurface): string[] => NEW_WINDOWS.filter((id) => surface.windows.some((w) => w.id === id && w.status === "built"));

/** A face must not change height between tabs (sub-pixel layout noise is allowed). */
export function heightsEqual(heights: readonly number[], tolerance = 0.5): boolean {
  return heights.length < 2 || Math.max(...heights) - Math.min(...heights) <= tolerance;
}

export type ClipRow = { id: string; drawn: boolean; rect: SagRect };
/** Drawn controls that have no size, or stick out of the face's box by more than the tolerance. */
export function clippedControls(rows: readonly ClipRow[], face: SagRect, tolerance = 1): string[] {
  const out: string[] = [];
  for (const r of rows) {
    if (!r.drawn) continue;
    const b = r.rect;
    if (b.width <= 0 || b.height <= 0) { out.push(`zero size ${r.id}`); continue; }
    if (b.x < face.x - tolerance || b.y < face.y - tolerance || b.x + b.width > face.x + face.width + tolerance || b.y + b.height > face.y + face.height + tolerance) out.push(`clipped ${r.id}`);
  }
  return out;
}

/** A value for the gesture that differs visibly from the current one: a quarter of the range up, or down at the top. */
export function gestureTarget(range: readonly [number, number], step: number | null, current: number): number {
  const [lo, hi] = range, span = hi - lo;
  let v = current + span * 0.25 <= hi ? current + span * 0.25 : current - span * 0.25;
  if (step && step > 0) v = lo + Math.round((v - lo) / step) * step;
  v = Math.min(hi, Math.max(lo, v));
  return v === current ? (current === lo ? hi : lo) : v;
}

export type TabResult = { tab: string; height: number; clipped: string[]; shots: { scale: 1 | 2; file: string }[] };
export type FaceResult = { module: string; name: string; handMade: boolean; address: string | null; tabs: TabResult[]; errors: string[]; gesture: { ok: boolean; detail: string } | null; failures: string[] };
export type WindowResult = { id: string; file: string | null; errors: string[]; failures: string[] };

export const faceSummary = (f: FaceResult) => {
  const heights = f.tabs.map((t) => t.height), clipped = f.tabs.reduce((n, t) => n + t.clipped.length, 0);
  return { module: f.module, tabs: f.tabs.length, "heights equal": heightsEqual(heights), "clipped controls": clipped, errors: f.errors.length, "one gesture, one undo": f.gesture ? (f.gesture.ok ? "yes" : "NO") : "n/a" };
};
export const facePassed = (f: FaceResult) => f.failures.length === 0 && f.errors.length === 0 && f.tabs.length > 0 && heightsEqual(f.tabs.map((t) => t.height)) && f.tabs.every((t) => t.clipped.length === 0) && (f.gesture?.ok ?? true);
export function facesReport(url: string, song: string, faces: FaceResult[], windows: WindowResult[], failures: string[]) {
  return { version: 1, url, song, faces: faces.map((f) => ({ ...f, summary: faceSummary(f), passed: facePassed(f) })), windows, failures,
    passed: failures.length === 0 && faces.length > 0 && faces.every(facePassed) && windows.every((w) => w.errors.length === 0 && w.failures.length === 0) };
}

export const safeName = (s: string) => s.replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "") || "face";
export const shotFile = (module: string, tab: string, scale: 1 | 2) => `${safeName(module)}/${safeName(tab)}@${scale}x.png`;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export type SheetEntry = { module: string; tab: string; scale: 1 | 2; file: string };
/** A static grid of every screenshot with its module and tab: no scripts, no network, desk-like tokens. */
export function contactSheet(entries: readonly SheetEntry[], title = "Faces contact sheet"): string {
  const modules = [...new Set(entries.map((e) => e.module))];
  const sections = modules.map((m) => `<section><h2>${esc(m)}</h2><div class="grid">${entries.filter((e) => e.module === m).map((e) =>
    `<figure><a href="${esc(e.file)}"><img loading="lazy" src="${esc(e.file)}" alt="${esc(`${m} ${e.tab} ${e.scale}x`)}"></a><figcaption>${esc(e.tab)} <span>${e.scale}x</span></figcaption></figure>`).join("")}</div></section>`).join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>:root{--bg:#14161a;--panel:#1d2026;--ink:#e6e8ec;--dim:#8b919c;--line:#2c3038;--accent:#e8a33d}body{margin:0;padding:16px;background:var(--bg);color:var(--ink);font:14px/1.4 system-ui,sans-serif}
h1{font-size:18px;margin:0 0 16px}h2{font-size:15px;margin:24px 0 8px;color:var(--accent)}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
figure{margin:0;background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:8px}img{width:100%;height:auto;display:block;background:#000}figcaption{margin-top:6px;color:var(--dim)}figcaption span{color:var(--accent)}</style></head>
<body><h1>${esc(title)} (${entries.length} screenshots, ${modules.length} faces)</h1>
${sections}
</body></html>
`;
}
