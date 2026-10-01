// Web MIDI input messages (task A13), pure: the bytes of one message in, a typed message out. The package makes no Web MIDI calls; the
// page's `MIDIInput.onmidimessage` hands `event.data` here.
export type MidiMessage =
  | { type: "noteOn"; channel: number; note: number; /** 1..127 */ velocity: number }
  | { type: "noteOff"; channel: number; note: number; velocity: number }
  | { type: "cc"; channel: number; controller: number; value: number }
  /** -1..1 (0 = centre) and the raw 14-bit value 0..16383. */
  | { type: "pitchbend"; channel: number; value: number; raw: number }
  | { type: "aftertouch"; channel: number; note?: number; pressure: number }
  | { type: "clock" }
  | { type: "start" }
  | { type: "continue" }
  | { type: "stop" }
  | { type: "other"; status: number };

/** Parse one MIDI message. A note-on with velocity 0 is a note-off. Channels are 0..15. Truncated messages are "other". */
export function parseMidiMessage(bytes: ArrayLike<number>): MidiMessage {
  const status = bytes[0];
  if (status === undefined) return { type: "other", status: 0 };
  if (status >= 0xf8) {
    if (status === 0xf8) return { type: "clock" };
    if (status === 0xfa) return { type: "start" };
    if (status === 0xfb) return { type: "continue" };
    if (status === 0xfc) return { type: "stop" };
    return { type: "other", status };
  }
  const kind = status & 0xf0, channel = status & 0x0f, a = bytes[1], b = bytes[2];
  if (kind === 0x90 || kind === 0x80) {
    if (a === undefined || b === undefined) return { type: "other", status };
    return kind === 0x90 && b > 0 ? { type: "noteOn", channel, note: a & 127, velocity: b & 127 } : { type: "noteOff", channel, note: a & 127, velocity: b & 127 };
  }
  if (kind === 0xb0 && a !== undefined && b !== undefined) return { type: "cc", channel, controller: a & 127, value: b & 127 };
  if (kind === 0xe0 && a !== undefined && b !== undefined) {
    const raw = ((b & 127) << 7) | (a & 127);
    return { type: "pitchbend", channel, raw, value: raw >= 8192 ? (raw - 8192) / 8191 : (raw - 8192) / 8192 };
  }
  if (kind === 0xa0 && a !== undefined && b !== undefined) return { type: "aftertouch", channel, note: a & 127, pressure: b & 127 };
  if (kind === 0xd0 && a !== undefined) return { type: "aftertouch", channel, pressure: a & 127 };
  return { type: "other", status };
}
