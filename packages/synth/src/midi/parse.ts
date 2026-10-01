// A standard MIDI file reader (task A13): formats 0 and 1, running status, note-on with velocity 0 as note-off, overlapping notes of the
// same pitch (a note-off closes the oldest one that is still open), tempo and time-signature metas read. Notes always come out in BEATS
// (ticks / ppq), whatever the tempo map says. Pure: bytes in, data out, in the browser and in Node. (The reader of our own exports,
// which restores note ids from a sidecar, is `readMidi` in ../midi.ts; this one is for files from anywhere.)

export type MidiFileNote = { pitch: number; /** Beats from the start of the file. */ start: number; /** Beats. */ duration: number; /** 0..1 */ velocity: number; /** 0..15 */ channel: number };
export type MidiFileTrack = { name?: string; notes: MidiFileNote[]; /** Where the track ends (its end-of-track event), in beats. */ endBeat: number };
export type MidiFile = {
  format: 0 | 1 | 2;
  ppq: number;
  /** The first tempo of the file in BPM, when it has one. */
  tempo?: number;
  tempos: { beat: number; bpm: number }[];
  timeSignatures: { beat: number; numerator: number; denominator: number }[];
  tracks: MidiFileTrack[];
};

export class MidiParseError extends Error {}

/** Read a standard MIDI file. Throws MidiParseError for anything that is not one (or uses SMPTE time, which has no beats). */
export function parseMidi(bytes: Uint8Array): MidiFile {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => (at + 4 <= bytes.length ? String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!) : "");
  if (bytes.length < 14 || tag(0) !== "MThd") throw new MidiParseError("Not a MIDI file (no MThd header).");
  const headerLen = dv.getUint32(4), format = dv.getUint16(8), division = dv.getUint16(12);
  if (format > 2) throw new MidiParseError(`Unknown MIDI file format ${format}.`);
  if (division & 0x8000) throw new MidiParseError("MIDI files with SMPTE time have no beats; only ticks per quarter note are supported.");
  if (division === 0) throw new MidiParseError("The file says 0 ticks per quarter note.");
  const out: MidiFile = { format: format as 0 | 1 | 2, ppq: division, tempos: [], timeSignatures: [], tracks: [] };
  let at = 8 + headerLen;
  while (at + 8 <= bytes.length) {
    const id = tag(at), len = dv.getUint32(at + 4), start = at + 8, end = Math.min(bytes.length, start + len);
    at = start + len;
    if (id !== "MTrk") continue; // unknown chunks are skipped, as the standard asks
    out.tracks.push(readTrack(bytes, start, end, division, out));
  }
  out.tempo = out.tempos[0]?.bpm;
  return out;
}

function readTrack(b: Uint8Array, from: number, to: number, ppq: number, file: MidiFile): MidiFileTrack {
  const notes: MidiFileNote[] = [];
  const open = new Map<number, { start: number; velocity: number }[]>(); // key = channel * 128 + pitch
  let p = from, tick = 0, running = 0, name: string | undefined, endTick = 0;
  const vlq = () => { let v = 0; for (let i = 0; i < 4 && p < to; i++) { const c = b[p++]!; v = (v << 7) | (c & 0x7f); if (!(c & 0x80)) break; } return v; };
  const close = (channel: number, pitch: number, atTick: number) => {
    const o = open.get(channel * 128 + pitch)?.shift();
    if (o) notes.push({ pitch, start: o.start / ppq, duration: Math.max(0, atTick - o.start) / ppq, velocity: o.velocity, channel });
  };
  while (p < to) {
    tick += vlq();
    let status = b[p]!;
    if (status < 0x80) status = running; // running status: the data bytes follow directly
    else { p++; if (status < 0xf0) running = status; }
    const kind = status & 0xf0, channel = status & 0x0f;
    if (status === 0xff) {
      const type = b[p++]!, len = vlq(), data = b.subarray(p, p + len);
      p += len;
      if (type === 0x2f) { endTick = Math.max(endTick, tick); break; }
      if (type === 0x03 && name === undefined) name = new TextDecoder("latin1").decode(data);
      else if (type === 0x51 && len === 3) file.tempos.push({ beat: tick / ppq, bpm: 60_000_000 / ((data[0]! << 16) | (data[1]! << 8) | data[2]!) });
      else if (type === 0x58 && len >= 2) file.timeSignatures.push({ beat: tick / ppq, numerator: data[0]!, denominator: 2 ** data[1]! });
    } else if (status === 0xf0 || status === 0xf7) {
      p += vlq();
    } else if (kind === 0x90 || kind === 0x80) {
      const pitch = b[p++]!, vel = b[p++]!;
      if (kind === 0x90 && vel > 0) {
        const key = channel * 128 + pitch, list = open.get(key) ?? [];
        list.push({ start: tick, velocity: vel / 127 });
        open.set(key, list);
      } else close(channel, pitch, tick);
    } else if (kind === 0xc0 || kind === 0xd0) p += 1;
    else if (kind >= 0xa0 && kind <= 0xe0) p += 2;
    else break; // a byte we cannot place: stop reading this track rather than guess
    endTick = Math.max(endTick, tick);
  }
  // Notes still open at the end of the track end there.
  for (const [key, list] of open) for (let i = list.length; i > 0; i--) close(Math.floor(key / 128), key % 128, endTick);
  notes.sort((x, y) => x.start - y.start || x.pitch - y.pitch);
  return { ...(name !== undefined ? { name } : {}), notes, endBeat: endTick / ppq };
}
