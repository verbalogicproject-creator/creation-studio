// Oracle performance is live-only. Cells are value plans, never part of unit structure.
import type { Oracle, OracleCell } from "../schema/oracle.ts";
import { bpmAt, beatAt, songPosition, type TempoMap } from "../time.ts";
import { AudioPlayer, type AudioPlay, type AudioGain } from "./audioplayer.ts";
import type { SampleData } from "./sampler.ts";

export type OracleUnitSpec = { kind: "oracle"; key: string; type: string; out: number };
export type OraclePlan = { grid: Oracle; tempo: TempoMap; loop: { enabled: boolean; start: number; end: number } };
export type OracleOperation =
  | { kind: "launch"; cell: string }
  | { kind: "stop"; row?: string }
  | { kind: "scene"; col: number }
  | { kind: "key"; note: number; on?: boolean; velocity?: number }
  | { kind: "view"; cell: string; view: OracleCell["view"] };
export type OracleMessage = OracleOperation & { oracle: string };
/** The selected source and its original phase clock, plus the frame at which it actually enters the render. */
export type OraclePlaying = {
  row: string; cell: string; asset: string; view: OracleCell["view"]; startFrame: number; fromFrame: number;
  endFrame: number | null; srcIn: number; srcOut: number; rate: number; semitones: number; note?: number;
};
export type OracleState = {
  type: "oracle-state"; oracle: string; key: string; kind: OracleOperation["kind"] | "ended" | "reset";
  requestedFrame: number; frame: number; playing: OraclePlaying[];
  /** A seek's reset only: the last audible frame on the old clock, where a recorded take ends (`frame` is the new position the lights use). */
  heardFrame?: number;
};
type Current = { state: OraclePlaying; play: AudioPlay };
type MixVoice = { row: string; play: AudioPlay; envelope: (frame: number) => number; retire: number; stopped?: number };
const progress = (frame: number, from: number, length: number) => length === 0 ? 1 : Math.max(0, Math.min(1, (frame - from + 1) / length));

export class OracleUnit {
  readonly player: AudioPlayer;
  private plan?: OraclePlan;
  private current = new Map<string, Current>();
  private serial = 0;
  private mixes = new Map<string, MixVoice>();
  private rowGains = new Map<string, number>();
  private gain = 1;
  private edgeFrames: number;
  private values: Record<string, number> = { gain: 0, xfade: 20, ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`row${i + 1}_level`, 0])) };
  private sink?: (state: OracleState) => void;

  constructor(readonly unit: OracleUnitSpec, private samples: Record<string, SampleData> | undefined, readonly sampleRate: number, private offline = false) {
    this.player = new AudioPlayer(samples, sampleRate);
    this.edgeFrames = Math.max(1, Math.round(0.005 * sampleRate));
  }
  update(plan?: OraclePlan) {
    if (!plan && this.current.size) { this.panic(); }
    this.plan = plan;
    this.updateLevels();
  }
  observe(sink?: (state: OracleState) => void) { this.sink = sink; }
  param(name: string): number | undefined { return this.values[name]; }
  setParam(name: string, value: number) {
    const level = name === "gain" || /^row[1-8]_level$/.test(name);
    if (!Number.isFinite(value) && !(level && value === -Infinity)) return;
    this.values[name] = value;
    if (level) this.updateLevels();
  }
  private updateLevels() {
    this.gain = 10 ** (this.values.gain / 20);
    this.rowGains.clear();
    this.plan?.grid.rows.forEach((row, i) => this.rowGains.set(row.id, 10 ** ((this.values[`row${i + 1}_level`] ?? 0) / 20)));
  }

  private voiceGain: AudioGain = (p, frame) => {
    const mix = this.mixes.get(p.id);
    if (!mix || frame >= mix.retire) return null;
    let envelope = mix.envelope(frame);
    if (p.fadeOut) { const d = p.endFrame - 1 - frame; if (d < this.edgeFrames) envelope *= (d + 1) / (this.edgeFrames + 1); }
    return envelope * (this.rowGains.get(mix.row) ?? 0) * this.gain;
  };
  get activeVoices() { return this.player.activeVoices; }
  get playing(): OraclePlaying[] { return [...this.current.values()].map((c) => ({ ...c.state })); }

  private post(kind: OracleState["kind"], requestedFrame: number, frame: number) {
    if (this.plan) this.sink?.({ type: "oracle-state", oracle: this.plan.grid.id, key: this.unit.key, kind, requestedFrame, frame, playing: this.playing });
  }
  panic() { this.player.panic(); this.current.clear(); this.mixes.clear(); }

  private start(cell: OracleCell, startFrame: number, frame: number, view = cell.view, note?: number, phase?: Current): boolean {
    if (!this.plan || cell.status !== "ready" || !cell.asset) return false;
    const asset = view === "full" ? cell.asset.id : cell.stems?.[view]?.id;
    const data = asset ? this.samples?.[asset] : undefined;
    if (!asset || !data?.channels[0]?.length) return false;
    const srcOut = Math.min(cell.srcOut ?? Infinity, data.channels[0].length / data.rate);
    if (srcOut <= cell.srcIn) return false;
    const bpm = bpmAt(this.plan.tempo, songPosition(beatAt(this.plan.tempo, startFrame / this.sampleRate), this.plan.loop));
    const rate = phase?.play.rate ?? bpm / (cell.gate?.conformedAt?.bpm ?? cell.recipe?.bpm ?? bpm);
    const semitones = phase?.state.semitones ?? (note === undefined ? 0 : Math.max(-24, Math.min(24, note - (cell.root ?? 60))));
    const duration = cell.lengthBeats === undefined ? (srcOut - cell.srcIn) / rate : cell.lengthBeats * 60 / bpm;
    const endFrame = phase?.play.endFrame ?? (cell.oneShot ? startFrame + Math.max(1, Math.round(duration * this.sampleRate)) : Infinity);
    if (frame >= endFrame) return false;
    const p: AudioPlay = { id: `${this.unit.key}:${++this.serial}`, asset, startFrame, endFrame, src0: cell.srcIn, rate,
      srcIn: cell.srcIn, srcOut, loop: !cell.oneShot, fadeIn: false, fadeOut: cell.oneShot,
      ...(note === undefined ? {} : { stretch: { semitones } }) };
    // Snapshot the entire outgoing row, including an interrupted fade's older voices.
    // Each old coefficient gets the same cosine; the new voice gets the sine. Thus the
    // sum of squared coefficients stays one, without a jump at another rapid launch.
    const outgoing: MixVoice[] = [];
    for (const mix of this.mixes.values()) if (mix.row === cell.row && mix.retire > frame && mix.play.endFrame > frame) {
      if (mix.stopped !== undefined) mix.retire = frame;
      else outgoing.push(mix);
    }
    const length = Math.round(Math.max(0, Math.min(2000, this.values.xfade)) * this.sampleRate / 1000);
    for (const mix of outgoing) {
      const fromGain = mix.envelope(frame - 1);
      mix.envelope = (at) => fromGain * Math.cos(progress(at, frame, length) * Math.PI / 2);
      mix.retire = Math.min(mix.play.endFrame, frame + length);
    }
    const envelope = outgoing.length > 0
      ? (at: number) => Math.sin(progress(at, frame, length) * Math.PI / 2)
      : frame > startFrame ? (at: number) => Math.min(1, (at - frame + 1) / (this.edgeFrames + 1)) : () => 1;
    this.mixes.set(p.id, { row: cell.row, play: p, envelope, retire: endFrame });
    this.player.play(p, frame);
    this.current.set(cell.row, { play: p, state: { row: cell.row, cell: cell.id, asset, view, startFrame, fromFrame: frame,
      endFrame: Number.isFinite(endFrame) ? endFrame : null, srcIn: cell.srcIn, srcOut, rate, semitones, ...(note === undefined ? {} : { note }) } });
    return true;
  }

  operation(op: OracleOperation, requestedFrame: number, frame: number): void {
    if (this.offline || !this.plan) return;
    let changed = false;
    if (op.kind === "stop" || (op.kind === "key" && (op.on === false || op.velocity === 0))) {
      for (const [row, c] of this.current) {
        const matches = op.kind === "stop" ? op.row === undefined || op.row === row : c.state.note === op.note;
        if (matches) {
          for (const mix of this.mixes.values()) if (mix.row === row) {
            this.player.stop(mix.play.id, frame);
            mix.stopped = frame;
            mix.retire = Math.min(mix.retire, frame + this.edgeFrames);
          }
          this.current.delete(row); changed = true;
        }
      }
    } else if (op.kind === "scene") {
      for (const cell of this.plan.grid.cells) if (cell.col === op.col) changed = this.start(cell, requestedFrame, frame) || changed;
    } else if (op.kind === "key") {
      const cell = this.plan.grid.cells.find((c) => c.id === this.plan!.grid.keys?.cell);
      if (cell && Number.isFinite(op.note)) changed = this.start(cell, requestedFrame, frame, cell.view, op.note);
    } else {
      const cell = this.plan.grid.cells.find((c) => c.id === op.cell);
      if (cell && op.kind === "launch") changed = this.start(cell, requestedFrame, frame);
      else if (cell && op.kind === "view") {
        const old = this.current.get(cell.row);
        if (old?.state.cell === cell.id) changed = this.start(cell, old.state.startFrame, frame, op.view, old.state.note, old);
      }
    }
    if (changed) this.post(op.kind, requestedFrame, frame);
  }

  midi(midi: number[], frame: number): void {
    const kind = midi[0]! & 0xf0;
    if (kind === 0x90 || kind === 0x80) this.operation({ kind: "key", note: midi[1]!, on: kind === 0x90 && midi[2] !== 0, velocity: midi[2] }, frame, frame);
    else if (kind === 0xb0 && (midi[1] === 120 || midi[1] === 123)) this.operation({ kind: "stop" }, frame, frame);
  }

  render(pcm: Float32Array, l: number, r: number, pos: number, next: number, first: number): void {
    if (this.offline) return;
    this.player.render(pcm, l, r, pos, next, first, this.voiceGain);
    const end = first + next - pos;
    for (const [id, mix] of this.mixes) if (mix.retire <= end) this.mixes.delete(id);
    const ends = [...new Set([...this.current.values()].filter((c) => c.play.endFrame <= end).map((c) => c.play.endFrame))].sort((a, b) => a - b);
    for (const at of ends) {
      for (const [row, c] of this.current) if (c.play.endFrame <= at) this.current.delete(row);
      this.post("ended", at, at);
    }
  }
}
