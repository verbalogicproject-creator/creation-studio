import type { ParamBridge } from "@creation-studio/plugin-ui";
import { clamp } from "@creation-studio/plugin-ui/kit";

export const PAD_FIELDS = ["tune", "decay", "cutoff", "level", "pan", "start", "end", "reverse", "choke", "mute"] as const;
export type PadField = (typeof PAD_FIELDS)[number];
/** Face pad numbers are 1..8; song sample slots are 0..7 (descriptor.samples.reference). */
export const padParam = (pad: number, field: PadField) => `pad${pad}/${field}`;
export const padNote = (pad: number) => 35 + pad;

export type DrumPadMedia = {
  name?: string;
  /** Signed mono sample values, or signed waveform peaks in chronological order, supplied by the host. */
  waveform?: ArrayLike<number>;
};

/** The bridge has no sample readback/picker API. The coordinator supplies this optional media adapter on mounting. */
export interface DrumKitMedia {
  /** Eight slots, indexed 0..7. Never derive sample names or audio from numeric parameters. */
  pads(): readonly DrumPadMedia[];
  subscribe(fn: () => void): () => void;
  /** Returns the bridge adapter's complete pad-sample payload; undefined means the picker was cancelled. */
  samplePayload?(pad: number): Promise<unknown | undefined>;
}

/** Draw real host-provided samples without inventing an audio trace. Preserve both polarities in every pixel bucket. */
export function waveformPath(samples: ArrayLike<number> | undefined, width = 196, height = 54): string | undefined {
  if (!samples?.length) return undefined;
  const columns = Math.max(1, Math.floor(width - 4));
  const middle = height / 2, amplitude = Math.max(0, middle - 2);
  return Array.from({ length: Math.min(columns, samples.length) }, (_, i) => {
    const count = Math.min(columns, samples.length);
    const a = Math.floor(i * samples.length / count), b = Math.max(a + 1, Math.floor((i + 1) * samples.length / count));
    let lo = 0, hi = 0;
    for (let j = a; j < b; j++) { const raw = samples[j]!; const v = Number.isFinite(raw) ? clamp(raw, -1, 1) : 0; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const x = 2 + (count === 1 ? 0 : i / (count - 1)) * (width - 4);
    return `M${x.toFixed(2)},${(middle - hi * amplitude).toFixed(2)} L${x.toFixed(2)},${(middle - lo * amplitude).toFixed(2)}`;
  }).join(" ");
}

/** Proposed slot-index payloads: the bridge's untyped action API needs host adapter confirmation on integration. */
export function copyPad(bridge: ParamBridge, from: number, to: number) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || from > 8 || to < 1 || to > 8 || from === to) return false;
  return bridge.action("pad-copy", { from: from - 1, to: to - 1 });
}

export function clearPad(bridge: ParamBridge, pad: number) {
  if (!Number.isInteger(pad) || pad < 1 || pad > 8) return false;
  return bridge.action("pad-clear", { pad: pad - 1 });
}

/** A cancelled picker makes no action; a chosen sample makes exactly one bridge action. */
export async function choosePadSample(bridge: ParamBridge, pad: number, media: DrumKitMedia): Promise<boolean | undefined> {
  if (!media.samplePayload || !Number.isInteger(pad) || pad < 1 || pad > 8) return false;
  const payload = await media.samplePayload(pad - 1);
  return payload === undefined ? undefined : (await bridge.action("pad-sample", payload)) === true;
}

/** Audition is not an edit. Return the release function so every pointer/keyboard exit can end the hit. */
export function auditionPad(bridge: ParamBridge, pad: number) {
  if (!bridge.capabilities.audition || !bridge.audition) return () => {};
  const audition = bridge.audition, note = padNote(pad);
  audition.noteOn(note, 100);
  let down = true;
  return () => { if (down) audition.noteOff(note); down = false; };
}
