// The Oracle face's contract and its pure helpers (Oracle C2, lane G1). The face never reads the song or the engine: the host
// (the web lane, through session.ts) hands it a grid and a play state as plain data and the face asks for changes through the
// bridge's `action(name, payload)`. The grid's shape follows `song.oracle` (packages/synth/src/schema/oracle.ts), trimmed to what is drawn.

export const ORACLE_ROLES = ["drums", "bass", "lead", "atmos", "vox", "fx", "other"] as const;
export const ORACLE_VIEWS = ["full", "drums", "bass", "other", "vocals", "nodrums"] as const;
export type OracleCellState = "empty" | "queued" | "generating" | "ready" | "playing" | "failed";
export type OracleStemView = (typeof ORACLE_VIEWS)[number];
export type OracleQuantize = "immediate" | "beat" | "bar" | "2bars" | "4bars";

/** The legend of each stem key, in the order of the Segments (a stem is one part of a cell's audio; "No drums" is the rest). */
export const STEM_LEGENDS: readonly string[] = ["Full", "Drums", "Bass", "Other", "Vocals", "No drums"];
export const QUANTIZE_VALUES: readonly OracleQuantize[] = ["immediate", "beat", "bar", "2bars", "4bars"];
export const QUANTIZE_LEGENDS: readonly string[] = ["Now", "Beat", "Bar", "2 bars", "4 bars"];

export const MAX_ROWS = 8, MAX_COLS = 16, DEFAULT_ROWS = 6, DEFAULT_COLS = 8;

export type OracleRowView = { id: string; name: string; role: (typeof ORACLE_ROLES)[number] };
export type OracleSceneView = { id: string; col: number; name: string };
export type OracleCellView = {
  id: string; row: string; col: number;
  status: "queued" | "generating" | "ready" | "failed";
  view: OracleStemView;
  /** Whether the stems exist (the stem switch is live only then). */
  hasStems: boolean;
  /** A line about the recipe, for the cell's tooltip: "ace-turbo, 8 bars". */
  note?: string;
  /** DSP measurements from this cell's gate, never recipe targets. */
  bpm?: number;
  key?: string;
  /** Why a failed cell failed, in plain words. */
  error?: string;
  /** The cell's length in bars, for the progress arc. */
  bars?: number;
};
/** The grid as the face draws it. */
export type OracleGridView = {
  rows: readonly OracleRowView[];
  scenes: readonly OracleSceneView[];
  cells: readonly OracleCellView[];
  quantize: OracleQuantize;
  /** The cell the keyboard plays as a phrase player, when the keys mode is on. */
  keysCell?: string;
  /** Number of columns to draw (at least the highest cell column + 1, 1..16). */
  cols?: number;
};
/** What is sounding and pending right now (from the transport). */
export type OraclePlayView = {
  /** One entry per row that is playing: the cell and how far through its loop it is (0..1). */
  playing: readonly { row: string; cell: string; progress: number }[];
  /** Cells whose launch is waiting for the next quantise boundary. */
  pending: readonly string[];
  /** The GPU is generating for this Oracle now (lights the iris). */
  generating: boolean;
  /** A warm-up is running (the button waits). */
  warming: boolean;
  /** Record arm. */
  armed: boolean;
};
/** What the host gives the face; `subscribe` fires after either view changed. */
export type OracleHost = { grid(): OracleGridView; play(): OraclePlayView; subscribe(fn: () => void): () => void };

/** The actions the face fires through `bridge.action` (payloads are plain data; a refused action returns false). */
export const ORACLE_ACTIONS = ["oracle-launch", "oracle-stop", "oracle-scene", "oracle-view", "oracle-quantize", "oracle-warm-up", "oracle-arm", "oracle-keys", "oracle-reroll"] as const;
export type OracleActionName = (typeof ORACLE_ACTIONS)[number];
export type OracleActionPayload = {
  "oracle-launch": { cell: string };
  "oracle-reroll": { cell: string };
  "oracle-stop": { row: string };
  "oracle-scene": { col: number; scene?: string };
  "oracle-view": { cell: string; view: OracleStemView };
  "oracle-quantize": { quantize: OracleQuantize };
  "oracle-warm-up": Record<string, never>;
  "oracle-arm": { armed: boolean };
  /** `cell: null` turns the keys mode off. */
  "oracle-keys": { cell: string | null };
};

export const EMPTY_GRID: OracleGridView = { rows: [], scenes: [], cells: [], quantize: "bar" };
export const EMPTY_PLAY: OraclePlayView = { playing: [], pending: [], generating: false, warming: false, armed: false };

/** The state a cell is drawn in: playing wins over ready; a position with no cell is empty. */
export function cellState(cell: OracleCellView | undefined, play: OraclePlayView): OracleCellState {
  if (!cell) return "empty";
  if (cell.status === "ready" && play.playing.some((p) => p.cell === cell.id)) return "playing";
  return cell.status;
}

export const columnsOf = (grid: OracleGridView): number => {
  const top = grid.cells.reduce((m, c) => Math.max(m, c.col + 1), 0);
  return Math.min(MAX_COLS, Math.max(grid.cols ?? DEFAULT_COLS, top, grid.scenes.reduce((m, s) => Math.max(m, s.col + 1), 0), 1));
};

/** Which row-level parameter mixes row `index` (0-based): `row1_level` and so on. */
export const levelParam = (index: number) => `row${index + 1}_level`;

export const cellAt = (grid: OracleGridView, row: string, col: number) => grid.cells.find((c) => c.row === row && c.col === col);

/** A column name for its header: the scene's name, else "Scene 3". */
export const sceneName = (grid: OracleGridView, col: number) => grid.scenes.find((s) => s.col === col)?.name || `Scene ${col + 1}`;

/** The arc of one ring: from straight up, clockwise, `progress` (0..1) of the way round. A full circle is drawn as two halves. */
export function ringArc(cx: number, cy: number, r: number, progress: number): string {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  if (p <= 0.0005) return "";
  const pt = (t: number) => { const a = t * 2 * Math.PI - Math.PI / 2; return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`; };
  if (p >= 0.9995) return `M${pt(0)}A${r} ${r} 0 1 1 ${pt(0.5)}A${r} ${r} 0 1 1 ${pt(0)}`;
  return `M${pt(0)}A${r} ${r} 0 ${p > 0.5 ? 1 : 0} 1 ${pt(p)}`;
}

/** The radius of ring `index` out of `count` between `inner` and `outer`. */
export const ringRadius = (index: number, count: number, inner: number, outer: number) => (count <= 1 ? (inner + outer) / 2 : inner + (index * (outer - inner)) / (count - 1));

/** The text a cell tells a screen reader and a tooltip. */
export function cellLabel(row: OracleRowView, col: number, cell: OracleCellView | undefined, state: OracleCellState): string {
  const facts = [cell?.bpm === undefined ? undefined : `${cell.bpm} BPM`, cell?.key, cell?.note].filter(Boolean).join(", ");
  const where = `${row.name}, column ${col + 1}${cell ? `, ${STEM_LEGENDS[ORACLE_VIEWS.indexOf(cell.view)]}${facts ? `, ${facts}` : ""}` : ""}`;
  switch (state) {
    case "empty": return `${where}: empty`;
    case "queued": return `${where}: waiting for the GPU`;
    case "generating": return `${where}: generating`;
    case "failed": return `${where}: failed${cell?.error ? `. ${cell.error}` : ""}`;
    case "playing": return `${where}: playing, press to stop the row`;
    default: return `${where}: ready, press to launch`;
  }
}

/** The cell button an arrow key moves to: the nearest in that direction (same row for left and right, the nearest column in the next row for up and down). */
export function neighbour(items: readonly { id: string; r: number; c: number }[], from: string, key: string): string | undefined {
  const at = items.find((i) => i.id === from);
  if (!at) return undefined;
  if (key === "ArrowRight" || key === "ArrowLeft") {
    const dir = key === "ArrowRight" ? 1 : -1;
    return items.filter((i) => i.r === at.r && (i.c - at.c) * dir > 0).sort((a, b) => Math.abs(a.c - at.c) - Math.abs(b.c - at.c))[0]?.id;
  }
  if (key === "ArrowDown" || key === "ArrowUp") {
    const dir = key === "ArrowDown" ? 1 : -1;
    const rows = [...new Set(items.filter((i) => (i.r - at.r) * dir > 0).map((i) => i.r))].sort((a, b) => Math.abs(a - at.r) - Math.abs(b - at.r));
    const next = rows[0];
    if (next === undefined) return undefined;
    return items.filter((i) => i.r === next).sort((a, b) => Math.abs(a.c - at.c) - Math.abs(b.c - at.c))[0]?.id;
  }
  return undefined;
}

/** What pressing a cell does: stop its row when it plays, launch it when it is ready, nothing otherwise. */
export function pressAction(state: OracleCellState, cell: Pick<OracleCellView, "id" | "row">): { name: "oracle-launch"; payload: OracleActionPayload["oracle-launch"] } | { name: "oracle-stop"; payload: OracleActionPayload["oracle-stop"] } | undefined {
  if (state === "playing") return { name: "oracle-stop", payload: { row: cell.row } };
  if (state === "ready") return { name: "oracle-launch", payload: { cell: cell.id } };
  return undefined;
}

/** The scene action of a column header: the column and, when it has a scene, the scene's id. */
export const sceneAction = (grid: OracleGridView, col: number): OracleActionPayload["oracle-scene"] => {
  const scene = grid.scenes.find((s) => s.col === col);
  return scene ? { col, scene: scene.id } : { col };
};

/** Fire one action on the bridge; resolves to a plain-words problem, or undefined when it was accepted. */
export async function fireAction<N extends OracleActionName>(bridge: { action(name: string, payload: unknown): Promise<boolean> | boolean }, name: N, payload: OracleActionPayload[N]): Promise<string | undefined> {
  try { return (await bridge.action(name, payload)) === false ? "That change was not accepted." : undefined; }
  catch { return "That change could not be made."; }
}
