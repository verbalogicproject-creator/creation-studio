// Standard MIDI File export and import, pure TypeScript. Positions are beats; the file stores
// ticks at `ppq` (default 960, so the 1/960-beat grid the song model snaps to is exact).
// Note ids are not in the file: `writeMidi` returns a sidecar and `readMidi` takes it back.

export type MidiNote = { id: string; pitch: number; start: number; duration: number; velocity: number };
export type MidiTrack = { name: string; channel?: number; program?: number; notes: MidiNote[] };
export type MidiTempoPoint = { beat: number; bpm: number };
export type MidiMeterPoint = { beat: number; numerator: number; denominator: number };

export type MidiSong = {
  tracks: MidiTrack[];
  tempos: MidiTempoPoint[];
  meters?: MidiMeterPoint[];
  ppq?: number;
  title?: string;
};

export type ParsedMidi = {
  ppq: number;
  tracks: MidiTrack[];
  tempos: MidiTempoPoint[];
  meters: MidiMeterPoint[];
  title?: string;
};

export const DEFAULT_PPQ = 960;

// ---------- writing ----------

type Ev = { tick: number; order: number; pitch: number; bytes: number[] };

function vlq(n: number): number[] {
  const out = [n & 0x7f];
  for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) out.unshift((v & 0x7f) | 0x80);
  return out;
}

const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const utf8 = (s: string) => Array.from(new TextEncoder().encode(s));

function meta(type: number, data: number[]): number[] {
  return [0xff, type, ...vlq(data.length), ...data];
}

/** Events sorted by tick, then note-offs before note-ons, then pitch; a delta-time is added to each. */
function trackChunk(events: Ev[]): number[] {
  const sorted = events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.tick - b.e.tick || a.e.order - b.e.order || a.e.pitch - b.e.pitch || a.i - b.i)
    .map((x) => x.e);
  const body: number[] = [];
  let last = 0;
  for (const e of sorted) {
    body.push(...vlq(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  body.push(...vlq(0), ...meta(0x2f, []));
  return [...ascii("MTrk"), ...u32(body.length), ...body];
}

const toTick = (beats: number, ppq: number) => Math.max(0, Math.round(beats * ppq));
const toVelocity = (v: number) => Math.min(127, Math.max(1, Math.round(v * 127)));

// Order values at one tick: meta and program first, then note-offs, then note-ons.
const ORDER_META = 0;
const ORDER_OFF = 1;
const ORDER_ON = 2;

function conductorEvents(song: MidiSong, ppq: number): Ev[] {
  const evs: Ev[] = [];
  if (song.title) evs.push({ tick: 0, order: ORDER_META, pitch: 0, bytes: meta(0x03, utf8(song.title)) });
  const tempos = song.tempos.length ? song.tempos : [{ beat: 0, bpm: 120 }];
  for (const t of tempos) {
    const us = Math.min(0xffffff, Math.max(1, Math.round(60_000_000 / t.bpm)));
    evs.push({ tick: toTick(t.beat, ppq), order: ORDER_META, pitch: 0, bytes: meta(0x51, u32(us).slice(1)) });
  }
  for (const m of song.meters ?? []) {
    const dd = Math.round(Math.log2(m.denominator));
    evs.push({
      tick: toTick(m.beat, ppq), order: ORDER_META, pitch: 0,
      bytes: meta(0x58, [m.numerator, dd, 24, 8]),
    });
  }
  return evs;
}

function noteEvents(track: MidiTrack, ppq: number, ids: string[]): Ev[] {
  const ch = (track.channel ?? 0) & 0x0f;
  const evs: Ev[] = [{ tick: 0, order: ORDER_META, pitch: 0, bytes: meta(0x03, utf8(track.name)) }];
  if (track.program !== undefined) {
    evs.push({ tick: 0, order: ORDER_META, pitch: 0, bytes: [0xc0 | ch, track.program & 0x7f] });
  }
  // Note-ons in written order (tick, pitch) define the sidecar order.
  const notes = track.notes
    .map((n) => {
      const on = toTick(n.start, ppq);
      return { n, on, off: Math.max(on + 1, toTick(n.start + n.duration, ppq)) };
    })
    .sort((a, b) => a.on - b.on || a.n.pitch - b.n.pitch);
  for (const { n, on, off } of notes) {
    const pitch = n.pitch & 0x7f;
    ids.push(n.id);
    evs.push({ tick: on, order: ORDER_ON, pitch, bytes: [0x90 | ch, pitch, toVelocity(n.velocity)] });
    evs.push({ tick: off, order: ORDER_OFF, pitch, bytes: [0x80 | ch, pitch, 0] });
  }
  return evs;
}

export function writeMidi(song: MidiSong): { bytes: Uint8Array; sidecar: Record<string, string[]> } {
  const ppq = song.ppq ?? DEFAULT_PPQ;
  const sidecar: Record<string, string[]> = {};
  const chunks = [trackChunk(conductorEvents(song, ppq))];
  for (const track of song.tracks) {
    const ids: string[] = [];
    chunks.push(trackChunk(noteEvents(track, ppq, ids)));
    // Duplicate track names share one list, in track order.
    sidecar[track.name] = (sidecar[track.name] ?? []).concat(ids);
  }
  const header = [...ascii("MThd"), ...u32(6), ...u16(1), ...u16(chunks.length), ...u16(ppq)];
  return { bytes: Uint8Array.from([...header, ...chunks.flat()]), sidecar };
}

// ---------- reading ----------

type Reader = { b: Uint8Array; p: number };

function byte(r: Reader): number {
  if (r.p >= r.b.length) throw new Error("MIDI: unexpected end of data");
  return r.b[r.p++]!;
}

function readVlq(r: Reader): number {
  let v = 0;
  for (let i = 0; i < 4; i++) {
    const c = byte(r);
    v = v * 128 + (c & 0x7f);
    if (!(c & 0x80)) return v;
  }
  throw new Error("MIDI: bad variable-length quantity");
}

const be = (b: Uint8Array, p: number, n: number) => {
  let v = 0;
  for (let i = 0; i < n; i++) v = v * 256 + (b[p + i] ?? 0);
  return v;
};

const text = (b: Uint8Array) => new TextDecoder().decode(b);

type RawNote = { pitch: number; startTick: number; endTick: number; velocity: number; channel: number };
type RawTrack = {
  name?: string;
  program?: number;
  channel?: number;
  notes: RawNote[];
  tempos: { tick: number; us: number }[];
  meters: { tick: number; numerator: number; denominator: number }[];
};

function parseTrack(b: Uint8Array): RawTrack {
  const r: Reader = { b, p: 0 };
  const out: RawTrack = { notes: [], tempos: [], meters: [] };
  const open = new Map<number, RawNote[]>(); // channel*128+pitch -> FIFO of sounding notes
  let tick = 0;
  let status = 0;
  while (r.p < b.length) {
    tick += readVlq(r);
    let s = byte(r);
    if (s === 0xff) {
      const type = byte(r);
      const len = readVlq(r);
      const data = b.subarray(r.p, r.p + len);
      r.p += len;
      if (type === 0x03 && out.name === undefined) out.name = text(data);
      else if (type === 0x51 && len === 3) out.tempos.push({ tick, us: be(data, 0, 3) });
      else if (type === 0x58 && len >= 2) {
        out.meters.push({ tick, numerator: data[0]!, denominator: 2 ** data[1]! });
      } else if (type === 0x2f) break;
      continue;
    }
    if (s === 0xf0 || s === 0xf7) {
      const skip = readVlq(r);
      r.p += skip;
      continue;
    }
    if (s & 0x80) status = s;
    else {
      if (!status) throw new Error("MIDI: data byte without running status");
      r.p--; // running status: this byte is data
      s = status;
    }
    const kind = s & 0xf0;
    const ch = s & 0x0f;
    const a = byte(r);
    const c = kind === 0xc0 || kind === 0xd0 ? 0 : byte(r);
    if (kind === 0xc0) {
      out.program ??= a;
      out.channel ??= ch;
    } else if (kind === 0x90 && c > 0) {
      out.channel ??= ch;
      const n: RawNote = { pitch: a, startTick: tick, endTick: -1, velocity: c / 127, channel: ch };
      out.notes.push(n);
      const key = ch * 128 + a;
      open.set(key, [...(open.get(key) ?? []), n]);
    } else if (kind === 0x80 || kind === 0x90) {
      const n = open.get(ch * 128 + a)?.shift();
      if (n) n.endTick = tick;
    }
    // Other channel messages (controllers, bend, pressure) are skipped.
  }
  for (const n of out.notes) if (n.endTick < 0) n.endTick = Math.max(tick, n.startTick + 1);
  return out;
}

function splitChunks(bytes: Uint8Array): { format: number; ppq: number; tracks: Uint8Array[] } {
  if (text(bytes.subarray(0, 4)) !== "MThd" || be(bytes, 4, 4) < 6) throw new Error("MIDI: missing MThd header");
  const format = be(bytes, 8, 2);
  const division = be(bytes, 12, 2);
  if (format > 1) throw new Error(`MIDI: format ${format} is not supported`);
  if (division & 0x8000) throw new Error("MIDI: SMPTE time division is not supported");
  const tracks: Uint8Array[] = [];
  let p = 8 + be(bytes, 4, 4);
  while (p + 8 <= bytes.length) {
    const len = be(bytes, p + 4, 4);
    if (text(bytes.subarray(p, p + 4)) === "MTrk") tracks.push(bytes.subarray(p + 8, p + 8 + len));
    p += 8 + len;
  }
  return { format, ppq: division, tracks };
}

function splitByChannel(t: RawTrack | undefined): RawTrack[] {
  if (!t) return [];
  const channels = [...new Set(t.notes.map((n) => n.channel))].sort((a, b) => a - b);
  if (channels.length <= 1) return [t];
  return channels.map((ch) => ({
    ...t,
    name: `${t.name ?? "Track"} ch${ch + 1}`,
    channel: ch,
    notes: t.notes.filter((n) => n.channel === ch),
  }));
}

export function readMidi(bytes: Uint8Array, sidecar?: Record<string, string[]>): ParsedMidi {
  const { format, ppq, tracks: chunks } = splitChunks(bytes);
  const raws = chunks.map(parseTrack);
  const beat = (tick: number) => tick / ppq;
  const tempos: MidiTempoPoint[] = [];
  const meters: MidiMeterPoint[] = [];
  for (const t of raws) {
    for (const x of t.tempos) tempos.push({ beat: beat(x.tick), bpm: 60_000_000 / x.us });
    for (const m of t.meters) meters.push({ beat: beat(m.tick), numerator: m.numerator, denominator: m.denominator });
  }
  tempos.sort((a, b) => a.beat - b.beat);
  meters.sort((a, b) => a.beat - b.beat);

  // Format 1: track 0 is the conductor, its name is the title. Format 0: one track, split by channel.
  let title: string | undefined;
  let noteTracks: RawTrack[];
  if (format === 1 && raws.length > 0) {
    title = raws[0]!.name;
    noteTracks = raws.slice(1);
  } else {
    noteTracks = splitByChannel(raws[0]);
  }

  const used = new Map<string, number>();
  const tracks = noteTracks.map((t, i): MidiTrack => {
    const name = t.name ?? `Track ${i + 1}`;
    const ids = sidecar?.[name];
    const base = used.get(name) ?? 0;
    used.set(name, base + t.notes.length);
    const sorted = [...t.notes].sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
    const notes = sorted.map((n, k): MidiNote => ({
      id: ids?.[base + k] ?? `${name}-${k}`,
      pitch: n.pitch,
      start: beat(n.startTick),
      duration: beat(n.endTick - n.startTick),
      velocity: n.velocity,
    }));
    const track: MidiTrack = { name, notes };
    if (t.channel !== undefined) track.channel = t.channel;
    if (t.program !== undefined) track.program = t.program;
    return track;
  });
  const parsed: ParsedMidi = { ppq, tracks, tempos, meters };
  if (title) parsed.title = title;
  return parsed;
}
