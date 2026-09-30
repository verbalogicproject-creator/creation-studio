// The sample picker's data: rows from the built-in kit and from the library, the licence chip, the
// search, and the reference a chosen row becomes on a pad. No DOM.
import { KIT_ID, KIT_LICENCE, kitAssetId, type PadSample } from "./drumkit.ts";
import { sampleUrl } from "./samples.ts";

export type Row = {
  /** Unique in the list. */
  key: string;
  origin: "kit" | "library" | "upload";
  /** The asset id the pad will hold: `kit:psy-starter/snare` or a library asset id. */
  id: string;
  name: string;
  seconds: number | undefined;
  /** The chip text: Mine (kit), the provider (library), Yours (upload). */
  chip: string;
  mime: string;
  /** A take (music) that can be cut into slices, as opposed to a sound that is already short. */
  sliceable: boolean;
  /** The library asset this came from (a slice's take), for the reference. */
  parent?: string;
  /** Extra words after the name: where it came from. */
  meta: string;
  url: string;
};

/** What the server sends for an asset (only the fields the picker reads). */
export type LibraryAsset = { id: string; title: string; mime: string; kind: string; model: string; duration: number | null; created: string; parentId: string | null; meta: Record<string, unknown> };

export type KitJson = { id?: string; name?: string; licence?: string; pads: { name: string; file: string; seconds?: number; asset?: { id: string; licence?: string } }[] };

export const kitRows = (kit: KitJson): Row[] =>
  kit.pads.map((p) => {
    const id = p.asset?.id ?? `kit:${kit.id ?? KIT_ID}/${p.file.replace(/\.wav$/, "")}`;
    return { key: `kit:${id}`, origin: "kit", id, name: p.name, seconds: p.seconds, chip: "Mine", mime: "audio/wav", sliceable: false, meta: `${kit.name ?? "Kit"} · built in`, url: sampleUrl(id) };
  });

const isWav = (mime: string) => mime === "audio/wav" || mime === "audio/x-wav";

/** The chip for a library row: the recorded licence, else who made it (the model or provider). */
export function libraryChip(a: Pick<LibraryAsset, "model" | "meta">): string {
  const licence = a.meta.licence;
  if (typeof licence === "string" && licence !== "") return licence;
  return a.model === "upload" ? "Yours" : a.model;
}

/** Library rows: audio assets only, newest first. A slice or an upload is a short sound; anything else is a take. */
export function libraryRows(assets: readonly LibraryAsset[]): Row[] {
  return assets
    .filter((a) => a.mime.startsWith("audio/"))
    .sort((a, b) => b.created.localeCompare(a.created))
    .map((a): Row => {
      const short = a.model === "slice" || a.model === "upload" || a.model === "magic" || a.model === "wav";
      return {
        key: `lib:${a.id}`,
        origin: a.model === "upload" ? "upload" : "library",
        id: a.id,
        name: a.title,
        seconds: a.duration ?? undefined,
        chip: libraryChip(a),
        mime: a.mime,
        sliceable: !short && a.kind !== "sfx" && a.kind !== "voice",
        ...(a.parentId === null ? {} : { parent: a.parentId }),
        meta: a.model === "slice" ? "slice of a take" : a.model === "upload" ? "uploaded" : a.model === "magic" ? "processed" : a.kind,
        url: sampleUrl(a.id),
      };
    });
}

/** Rows whose name, origin words or chip contain every word of the query (case does not matter). */
export function filterRows(rows: readonly Row[], query: string): Row[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((r) => {
    const hay = `${r.name} ${r.meta} ${r.chip}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** The engine decodes WAV only: a library row that is not WAV has to be converted on the server first. */
export const needsWav = (row: Row): boolean => row.origin !== "kit" && !isWav(row.mime);

/** The pad reference for a row: the asset, who made it, the licence, and where it came from. `id` overrides the asset (a converted copy). */
export function padSampleFor(row: Row, opts: { id?: string } = {}): PadSample {
  const id = opts.id ?? row.id;
  if (row.origin === "kit") return { asset: { id, provider: "kit", licence: KIT_LICENCE }, name: row.name };
  const provider = row.origin === "upload" ? "upload" : row.meta === "slice of a take" ? "slice" : "library";
  const asset: PadSample["asset"] = { id, provider };
  if (row.origin === "upload") asset.licence = "yours";
  else if (row.chip !== "" && row.chip !== row.meta) asset.licence = row.chip;
  const parent = opts.id !== undefined && opts.id !== row.id ? row.id : row.parent;
  if (parent !== undefined) asset.parentAsset = parent;
  return { asset, name: row.name };
}

/** "0.26 s", "12.4 s", "1:05". */
export function lengthText(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds)) return "—";
  if (seconds < 10) return `${seconds.toFixed(2)} s`;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  return `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
}

export type Tab = "kit" | "library" | "upload";
export const TABS: readonly { id: Tab; label: string }[] = [{ id: "kit", label: "Kit" }, { id: "library", label: "My library" }, { id: "upload", label: "Upload" }];

/** The kit built into the app; `kitAssetId` makes the ids so the picker and the template agree. */
export const starterRowId = (file: string) => kitAssetId(file);
