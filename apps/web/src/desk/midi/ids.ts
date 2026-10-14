export const MIDI_ACTIONS = ["connect", "cancel", "learn", "modulate", "forget", "display", "role", "device", "channel", "cc", "min", "max", "invert", "pickup", "encoder", "curve", "apply", "to-song", "to-global", "cables"] as const;
export const midiId = (action: typeof MIDI_ACTIONS[number], ref = "setup") => `c:midi.${action}:${encodeURIComponent(ref)}`;
