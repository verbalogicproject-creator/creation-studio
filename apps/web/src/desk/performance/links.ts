import { MidiControl, MidiLink, MACRO_SPEC, resolve, type ConnSpec, type SongMidi } from "@creation-studio/synth";

export type CC = { device: string; channel: number; cc: number; value: number };
export const matchesControl = (c: MidiControl, m: CC) => c.kind === "cc" && (c.device === "*" || c.device === m.device) && c.channel === m.channel && c.cc === m.cc;
/** A song hardware assignment wins as a whole, including a modulation-only assignment. */
export function matchingLinks(song: SongMidi, global: SongMidi, message: CC, modulated: readonly string[] = []) {
  const controls = song.controls.filter((c) => (song.links.some((l) => l.control === c.id) || modulated.includes(c.id)) && matchesControl(c, message));
  const layer = controls.length ? song : global;
  const matched = controls.length ? controls : global.controls.filter((c) => global.links.some((l) => l.control === c.id) && matchesControl(c, message));
  return { song: controls.length > 0, controls: matched, links: layer.links.filter((l) => matched.some((c) => c.id === l.control)) };
}
export function encoderDelta(mode: MidiControl["encoder"], value: number): number {
  if (mode === "relative-twos") return value < 64 ? value : value - 128;
  if (mode === "relative-offset") return value - 64;
  if (mode === "relative-sign") return value === 64 ? 0 : value < 64 ? value : -(value - 64);
  return 0;
}
export const mappedUnit = (link: MidiLink, value: number) => resolve(MACRO_SPEC, 0, [{ source: value, c: { min: link.min, max: link.max, invert: link.invert, curve: link.curve, mode: "set", depth: 1 } }]);
export function mappedValue(link: MidiLink, spec: ConnSpec, value: number) {
  // Map in normalized space first, then use the target's taper and stepping.
  return resolve(spec, spec.min, [{ source: value, c: { min: spec.track.fromPos(link.min), max: spec.track.fromPos(link.max), invert: link.invert, curve: link.curve, mode: "set", depth: 1 } }]);
}
/** Per-link pickup state. Re-arm when software changes the target after the last hardware write. */
export class Pickup {
  private previous?: number;
  private following = false;
  private written?: number;
  write(value: number) { this.written = value; }
  accept(link: MidiLink, hardware: number, current: number): boolean {
    if (this.written !== undefined && Math.abs(current - this.written) > 1e-5) this.following = false;
    const crossed = Math.abs(hardware - current) <= 1 / 127 || (this.previous !== undefined && (this.previous - current) * (hardware - current) <= 0);
    this.previous = hardware;
    if (!link.pickup || crossed) this.following = true;
    if (this.following) this.written = hardware;
    return this.following;
  }
}
/** Duplicate-name ports get indices; the browser port id supplies stable ordering on reconnect. */
export function namedInputs(inputs: readonly { id: string; name: string | null }[]) {
  const sorted = [...inputs].sort((a, b) => a.id.localeCompare(b.id));
  return sorted.map((input) => {
    const name = input.name || "MIDI input", peers = sorted.filter((p) => (p.name || "MIDI input") === name);
    return { id: input.id, name: peers.length > 1 ? `${name} (${peers.findIndex((p) => p.id === input.id) + 1})` : name };
  });
}

/** Keep indexed identities when MIDIAccess removes a disconnected port from its map. */
export class InputNames {
  private ports = new Map<string, { name: string; index: number }>();
  names(inputs: readonly { id: string; name: string | null }[]) {
    const sorted = [...inputs].sort((a, b) => a.id.localeCompare(b.id));
    for (const input of sorted) {
      const name = input.name || "MIDI input", previous = this.ports.get(input.id);
      if (previous?.name === name) continue;
      this.ports.delete(input.id);
      const peers = [...this.ports.values()].filter((p) => p.name === name);
      this.ports.set(input.id, { name, index: Math.max(0, ...peers.map((p) => p.index)) + 1 });
    }
    return sorted.map((input) => {
      const port = this.ports.get(input.id)!;
      const indexed = [...this.ports.values()].filter((p) => p.name === port.name).length > 1;
      return { id: input.id, name: indexed ? `${port.name} (${port.index})` : port.name };
    });
  }
}
