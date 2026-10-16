// SPDX-License-Identifier: Apache-2.0
export const EARS_CONTROLS = [
  { id: "c:ears.track", name: "Selected track source" },
  { id: "c:ears.master", name: "Master source" },
  { id: "c:ears.microphone", name: "Microphone source" },
  { id: "c:ears.open-microphone", name: "Open microphone", userClick: true },
  { id: "c:ears.stop", name: "Stop listening" },
  { id: "c:ears.reset", name: "Reset loudness" },
  { id: "c:ears.identify", name: "Identify live audio" },
  { id: "c:ears.pitch", name: "Live pitch" },
  { id: "c:ears.loudness", name: "Live loudness" },
  { id: "c:ears.tempo", name: "Live tempo" },
] as const;
export const isEarsIdentity = (id: string) => EARS_CONTROLS.some((control) => control.id === id);
