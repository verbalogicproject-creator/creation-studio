import type { WindowState } from "@creation-studio/synth";

export type Rect = { x: number; y: number; w: number; h: number };
export type Bench = { w: number; h: number };
export type Guide = { axis: "x" | "y"; at: number };
export type Edges = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
export const MIN_WINDOW = { w: 280, h: 160 };
export const minimumSize = (_type: string): Bench => MIN_WINDOW;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** On tiny benches keep the title and resize grip reachable through the bench's scroll area. */
export function clampRect<T extends Rect>(r: T, bench: Bench, min = MIN_WINDOW): T {
  const w = clamp(r.w, min.w, Math.max(min.w, bench.w));
  const h = clamp(r.h, min.h, Math.max(min.h, bench.h));
  return { ...r, w, h, x: clamp(r.x, 0, Math.max(0, bench.w - w)), y: clamp(r.y, 0, Math.max(0, bench.h - h)) };
}

export function resizeRect(r: Rect, dx: number, dy: number, edge: Edges, min = MIN_WINDOW): Rect {
  if (edge === "move") return { ...r, x: r.x + dx, y: r.y + dy };
  const x = edge.includes("w") ? Math.min(r.x + dx, r.x + r.w - min.w) : r.x;
  const y = edge.includes("n") ? Math.min(r.y + dy, r.y + r.h - min.h) : r.y;
  return { x, y, w: edge.includes("w") ? r.x + r.w - x : edge.includes("e") ? Math.max(min.w, r.w + dx) : r.w,
    h: edge.includes("n") ? r.y + r.h - y : edge.includes("s") ? Math.max(min.h, r.h + dy) : r.h };
}

/** Constrain a resize without moving its stationary edge when a moving edge hits the bench. */
export function clampGestureRect(r: Rect, bench: Bench, edge: Edges, min = MIN_WINDOW): Rect {
  if (edge === "move") return clampRect(r, bench, min);
  const x = clamp(r.x, 0, Math.max(0, bench.w - min.w));
  const y = clamp(r.y, 0, Math.max(0, bench.h - min.h));
  const w = edge.includes("w") ? Math.max(min.w, Math.min(Math.max(min.w, bench.w), r.x + r.w) - x) : clamp(r.w, min.w, Math.max(min.w, bench.w - x));
  const h = edge.includes("n") ? Math.max(min.h, Math.min(Math.max(min.h, bench.h), r.y + r.h) - y) : clamp(r.h, min.h, Math.max(min.h, bench.h - y));
  return { x, y, w, h };
}

/** The closest edge within eight pixels wins. Resizing only snaps the edges being moved. */
export function snapRect(r: Rect, bench: Bench, others: readonly Rect[], edge: Edges = "move", distance = 8): { rect: Rect; guides: Guide[] } {
  let rect = { ...r };
  const guides: Guide[] = [];
  for (const axis of ["x", "y"] as const) {
    const size = axis === "x" ? "w" : "h";
    const low = axis === "x" ? "w" : "n", high = axis === "x" ? "e" : "s";
    const points = [0, bench[size], ...others.flatMap((o) => [o[axis], o[axis] + o[size]])];
    const ends = edge === "move" ? [0, 1] : [...(edge.includes(low) ? [0] : []), ...(edge.includes(high) ? [1] : [])];
    let best: { delta: number; at: number; end: number } | undefined;
    for (const end of ends) for (const at of points) {
      const delta = at - (r[axis] + end * r[size]);
      if (Math.abs(delta) <= distance && (best === undefined || Math.abs(delta) < Math.abs(best.delta))) best = { delta, at, end };
    }
    if (best !== undefined) {
      if (edge === "move") rect[axis] += best.delta;
      else if (best.end === 0) { rect[axis] += best.delta; rect[size] -= best.delta; }
      else rect[size] += best.delta;
      guides.push({ axis, at: best.at });
    }
  }
  return { rect, guides };
}

/** Windows that hold a plugin face: Tile places them but never stretches them past the size that fits the face. */
const FACE_WINDOWS = new Set(["plugin", "instrument"]);

export type LayoutResult = { windows: WindowState[]; problem?: string };
/** Fill the bench by recursive partitions. Larger windows get first choice and more area.
 * If the minimum rectangles cannot fit, retain the layout and explain why; never overlap or shrink below minimum. */
export function tileWindows(windows: readonly WindowState[], bench: Bench): LayoutResult {
  const visible = windows.filter((w) => !w.minimised).sort((a, b) => b.w * b.h - a.w * a.h);
  const partition = (items: WindowState[], area: Rect): WindowState[] | undefined => {
    if (items.length === 0) return [];
    if (items.some((w) => area.w < minimumSize(w.type).w || area.h < minimumSize(w.type).h)) return undefined;
    if (items.length === 1) return [{ ...items[0]!, ...area, maximised: false }];
    if (items.reduce((sum, w) => sum + minimumSize(w.type).w * minimumSize(w.type).h, 0) > area.w * area.h) return undefined;
    const total = items.reduce((sum, w) => sum + w.w * w.h, 0);
    for (const axis of area.w >= area.h ? ["w", "h"] as const : ["h", "w"] as const) {
      for (let i = 1; i < items.length; i++) {
        const a = items.slice(0, i), b = items.slice(i);
        const ma = Math.max(...a.map((w) => minimumSize(w.type)[axis])), mb = Math.max(...b.map((w) => minimumSize(w.type)[axis]));
        if (ma + mb > area[axis]) continue;
        const share = a.reduce((sum, w) => sum + w.w * w.h, 0) / total;
        const split = clamp(Math.round(area[axis] * share), ma, area[axis] - mb);
        const left = partition(a, { ...area, [axis]: split });
        if (left === undefined) continue;
        const right = partition(b, { ...area, [axis]: area[axis] - split, [axis === "w" ? "x" : "y"]: area[axis === "w" ? "x" : "y"] + split });
        if (right !== undefined) return [...left, ...right];
      }
    }
    return undefined;
  };
  const fitted = partition(visible, { x: 0, y: 0, ...bench });
  if (fitted === undefined) return { windows: [...windows], problem: "These windows do not fit at their minimum sizes. Minimise some windows, then Tile again." };
  // A face window keeps its fitted size inside its slot: a face stretched into a larger window is mostly empty glass.
  const keepFace = (f: WindowState): WindowState => {
    const before = windows.find((w) => w.id === f.id)!;
    return FACE_WINDOWS.has(f.type) ? { ...f, w: Math.min(f.w, before.w), h: Math.min(f.h, before.h) } : f;
  };
  return { windows: windows.map((w) => { const f = fitted.find((x) => x.id === w.id); return f ? keepFace(f) : w; }) };
}

export type BuiltinLayout = "arrange" | "mix" | "sound";
export function builtinLayout(kind: BuiltinLayout, windows: readonly WindowState[], bench: Bench): LayoutResult {
  const types = kind === "arrange" ? ["playlist", "rack", "mixer"] : kind === "mix" ? ["playlist", "mixer"] : ["rack", windows.some((w) => w.type === "instrument") ? "instrument" : "plugin", "roll"];
  const active = types.map((t) => windows.find((w) => w.type === t)).filter((w): w is WindowState => w !== undefined);
  const topH = Math.round(bench.h * (kind === "arrange" ? 0.6 : kind === "mix" ? 0.25 : 0.65));
  const leftW = Math.round(bench.w * 0.35);
  const areas: Rect[] = kind === "arrange" ? [
    { x: 0, y: 0, w: bench.w, h: topH }, { x: 0, y: topH, w: leftW, h: bench.h - topH }, { x: leftW, y: topH, w: bench.w - leftW, h: bench.h - topH },
  ] : kind === "mix" ? [
    { x: 0, y: 0, w: bench.w, h: topH }, { x: 0, y: topH, w: bench.w, h: bench.h - topH },
  ] : [
    { x: 0, y: 0, w: leftW, h: topH }, { x: leftW, y: 0, w: bench.w - leftW, h: topH }, { x: 0, y: topH, w: bench.w, h: bench.h - topH },
  ];
  if (areas.some((r) => r.w < MIN_WINDOW.w || r.h < MIN_WINDOW.h)) {
    const tiled = tileWindows(active.map((w) => ({ ...w, minimised: false })), bench);
    if (tiled.problem) return { windows: [...windows], problem: tiled.problem };
    return { windows: windows.map((w) => tiled.windows.find((f) => f.id === w.id) ?? { ...w, minimised: true }) };
  }
  return { windows: windows.map((w) => {
    const i = active.findIndex((a) => a.id === w.id);
    return i < 0 ? { ...w, minimised: true } : { ...w, ...areas[types.indexOf(w.type)]!, minimised: false, maximised: false };
  }) };
}
