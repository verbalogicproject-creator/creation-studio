// Render-ahead worker: runs an EngineCore on its own thread (its own CPU core) and fills a
// SharedArrayBuffer ring ahead of the playhead. A "stem" worker renders some instruments; the
// "master" worker adds the stems in, runs the effect chain and fills the ring the player reads.
// Ring layout: data = Float32 [L x cap | R x cap]; idx = Int32 [written, read, underruns, minAhead].
import { EngineCore } from "./engine-core.js";

onmessage = async ({ data: msg }) => {
  if (msg.type !== "init") return;
  const { graph, sampleRate, out, stems, patternUrl, bpm, initialEvents, aheadFrames, chunk, name } = msg;
  const core = new EngineCore({ ...graph, sampleRate });
  const keys = new Set(graph.instances.map((i) => i.key));
  core.push(initialEvents.filter((e) => keys.has(e.key)));
  const { pattern } = await import(patternUrl);
  const framesPerBeat = (60 / bpm) * sampleRate;
  const ring = { data: new Float32Array(out.data), idx: new Int32Array(out.idx), cap: out.cap };
  const inputs = stems.map((s) => ({ data: new Float32Array(s.data), idx: new Int32Array(s.idx), cap: s.cap }));

  if (inputs.length) {
    core.mixIn = (L, R, start, n) => {
      for (const s of inputs) {
        let w;
        while ((w = Atomics.load(s.idx, 0)) < start + n) Atomics.wait(s.idx, 0, w, 20);
        for (let k = 0; k < n; k++) {
          const p = (start + k) % s.cap;
          L[k] += s.data[p];
          R[k] += s.data[s.cap + p];
        }
        Atomics.store(s.idx, 1, start + n);
        Atomics.notify(s.idx, 1);
      }
    };
  }

  const tmp = [new Float32Array(chunk), new Float32Array(chunk)];
  const limit = Math.min(aheadFrames, ring.cap - chunk);
  let frame = 0, busy = 0, rendered = 0, maxLoad = 0, winBusy = 0, winFrames = 0, lastReport = performance.now();
  for (;;) {
    const read = Atomics.load(ring.idx, 1);
    if (frame - read >= limit) { Atomics.wait(ring.idx, 1, read, 20); continue; }
    const b0 = frame / framesPerBeat, b1 = (frame + chunk) / framesPerBeat;
    core.push(pattern(b0, b1).filter((e) => keys.has(e.to)).map((e) => ({ key: e.to, frame: Math.round(e.beat * framesPerBeat), midi: e.bytes })));
    const t = performance.now();
    core.render(frame, chunk, tmp);
    const dt = performance.now() - t;
    busy += dt; winBusy += dt; rendered += chunk; winFrames += chunk;
    const p = frame % ring.cap, first = Math.min(chunk, ring.cap - p);
    for (let c = 0; c < 2; c++) {
      ring.data.set(tmp[c].subarray(0, first), c * ring.cap + p);
      if (first < chunk) ring.data.set(tmp[c].subarray(first), c * ring.cap);
    }
    frame += chunk;
    Atomics.store(ring.idx, 0, frame);
    Atomics.notify(ring.idx, 0);
    if (t - lastReport > 1000) {
      maxLoad = Math.max(maxLoad, winBusy / ((winFrames / sampleRate) * 1000));
      postMessage({ type: "stats", name, load: +(busy / ((rendered / sampleRate) * 1000)).toFixed(3), maxLoad: +maxLoad.toFixed(3), activeVoices: core.stats.activeVoices, dspInstances: core.stats.dspInstances });
      winBusy = winFrames = 0;
      lastReport = t;
    }
  }
};
