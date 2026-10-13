// What the engine needs from the browser, and plain-language reasons when starting it fails.
// Both are pure, so they are tested without a browser.

export type Missing = { id: "isolation" | "sharedarraybuffer" | "audioworklet" | "wasm" | "worker" | "atomics"; what: string; fix: string };

/** The parts of the browser the check looks at (a plain object in tests). */
export type SupportEnv = {
  crossOriginIsolated?: boolean;
  SharedArrayBuffer?: unknown;
  AudioWorkletNode?: unknown;
  AudioContext?: unknown;
  WebAssembly?: unknown;
  Worker?: unknown;
  Atomics?: { waitAsync?: unknown };
};

/** The list of what is missing; empty when the engine can run. */
export function checkSupport(env: SupportEnv = globalThis as unknown as SupportEnv): Missing[] {
  const missing: Missing[] = [];
  if (env.crossOriginIsolated !== true) {
    missing.push({
      id: "isolation",
      what: "This page is not cross-origin isolated, so the browser withholds shared memory.",
      fix: "Open Fractal Creation Studio from the studio server (npm start) and reload once. The server adds the COOP and COEP headers that isolation needs; a page opened from a file, from another address or from an old cached copy has none.",
    });
  }
  if (typeof env.SharedArrayBuffer === "undefined") {
    missing.push({ id: "sharedarraybuffer", what: "SharedArrayBuffer is not available.", fix: "Use a current Chrome or another Chromium browser. It only offers SharedArrayBuffer on isolated pages." });
  }
  if (typeof env.AudioContext === "undefined" || typeof env.AudioWorkletNode === "undefined") {
    missing.push({ id: "audioworklet", what: "AudioWorklet is not available.", fix: "Use Chrome 66 or newer (Android Chrome works). Older browsers can't run audio off the main thread." });
  }
  if (typeof env.WebAssembly === "undefined") {
    missing.push({ id: "wasm", what: "WebAssembly is not available.", fix: "Use a current browser, and check that no setting turns WebAssembly off." });
  }
  if (typeof env.Worker === "undefined") {
    missing.push({ id: "worker", what: "Web Workers are not available.", fix: "Use a current browser. The sound is rendered ahead in a Worker." });
  }
  if (env.Atomics === undefined || typeof env.Atomics.waitAsync !== "function") {
    missing.push({ id: "atomics", what: "Atomics.waitAsync is not available.", fix: "Use Chrome 87 or newer. The render Worker sleeps on it while the buffer is full." });
  }
  return missing;
}

export type AudioIssue = { title: string; fix: string; detail?: string };

/** Why the engine didn't start, in a sentence, with what to do about it. */
export function explainAudioError(error: unknown): AudioIssue {
  const detail = error instanceof Error ? error.message : String(error);
  const name = error instanceof Error ? error.name : "";
  const has = (re: RegExp) => re.test(detail) || re.test(name);
  if (has(/cross-origin isolation|crossOriginIsolated|SharedArrayBuffer/i)) {
    return { title: "The page is not cross-origin isolated", fix: "Open Fractal Creation Studio from the studio server (npm start), then reload once. The server sends the headers that isolation needs.", detail };
  }
  if (has(/NotAllowedError|not allowed|user gesture|autoplay/i)) {
    return { title: "The browser kept the sound off", fix: "Tap Play or the speaker button once more. Chrome only starts sound after a tap.", detail };
  }
  if (has(/took too long|timed out|timeout/i)) {
    return { title: "The sound engine took too long to start", fix: "Wait for any build or download on the device to finish, then try again.", detail };
  }
  if (has(/isn't installed|not installed|is not an instrument|CompileError/i)) {
    return { title: "A sound module in this song is missing", fix: "The song uses a module the engine doesn't have. Rebuild the modules (npm run build -w packages/synth-dsp) or open a song made from Kick, Psy Bass and Zita.", detail };
  }
  if (has(/Failed to fetch|NetworkError|Load failed|descriptor|dsp-meta|\.wasm|404|Failed to load|addModule|AbortError/i)) {
    return { title: "The sound engine files did not load", fix: "Check that the studio server is running, then reload. If you changed the engine, run npm run bundle -w packages/synth and restart the server.", detail };
  }
  return { title: "The sound engine could not start", fix: "Reload the page and tap Play again. If it keeps failing, open the Dev panel: it lists the engine's errors.", detail };
}
