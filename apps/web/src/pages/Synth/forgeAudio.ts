// Hearing the Forge's window: the decoded (processed) take is cut to the window with a 2 ms fade at both ends and looped through Web Audio, so the chunk is
// heard at once while the finger is on the waveform. A separate AudioContext from the engine's (it is a preview, not the song). Browser only; every call is
// safe where there is no audio (a test, a locked-down browser): it does nothing.
import { windowSlice } from "./forge.ts";

let ctx: AudioContext | undefined;
let node: AudioBufferSourceNode | undefined;

function context(): AudioContext | undefined {
  if (typeof AudioContext === "undefined") return undefined;
  ctx ??= new AudioContext();
  void ctx.resume().catch(() => undefined);
  return ctx;
}

/** Stop the loop. */
export function stopLoop(): void {
  try {
    node?.stop();
    node?.disconnect();
  } catch {
    /* already stopped */
  }
  node = undefined;
}

/** Loop the window [start, start + length) of the decoded take. Calling it again (the finger moved) replaces the loop. */
export function loopWindow(channels: readonly Float32Array[], rate: number, start: number, length: number): void {
  const c = context();
  if (c === undefined || channels.length === 0) return;
  stopLoop();
  const slice = windowSlice(channels, rate, start, length);
  const buffer = c.createBuffer(slice.length, slice[0]!.length, rate);
  slice.forEach((data, i) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, i));
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.connect(c.destination);
  src.start();
  node = src;
}

/** Play a library sound once (a chunk in the strip). */
export function playUrl(url: string): void {
  if (typeof Audio === "undefined") return;
  void new Audio(url).play().catch(() => undefined);
}
