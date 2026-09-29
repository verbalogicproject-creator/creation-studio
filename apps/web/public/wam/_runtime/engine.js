// Main-thread side of the studio engine (M1 spike). Works with AudioContext and OfflineAudioContext.
const compiled = new Map();
const wamRoot = new URL("../", import.meta.url);

async function loadType(type) {
  if (!compiled.has(type)) {
    compiled.set(type, (async () => {
      const base = new URL(`${type}/`, wamRoot);
      const desc = await (await fetch(new URL("descriptor.json", base))).json();
      const meta = await (await fetch(new URL("dsp-meta.json", base))).json();
      const module = await WebAssembly.compileStreaming(fetch(new URL(desc.sharedModule, base)));
      return { module, meta };
    })());
  }
  return compiled.get(type);
}

/**
 * @param {BaseAudioContext} ctx
 * @param {{ instances: {key: string, type: string, voices?: number}[], chain: string[], params?: Record<string, Record<string, number>> }} graph
 */
export async function createEngine(ctx, graph) {
  await ctx.audioWorklet.addModule(new URL("engine-processor.js", import.meta.url));
  const modules = {};
  for (const type of new Set(graph.instances.map((i) => i.type))) modules[type] = await loadType(type);
  const node = new AudioWorkletNode(ctx, "studio-engine", {
    numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { ...graph, modules },
  });
  const errors = [];
  node.onprocessorerror = () => errors.push("engine processor error");
  let nextId = 0;
  const pending = new Map();
  node.port.onmessage = (e) => { pending.get(e.data.id)?.(e.data); pending.delete(e.data.id); };
  const call = (msg) => new Promise((resolve) => { const id = ++nextId; pending.set(id, resolve); node.port.postMessage({ ...msg, id }); });
  const frame = (t) => Math.round(t * ctx.sampleRate);
  return {
    node, errors,
    /** events: {key, time, midi: [status, note, vel]} | {key, time, param, value} */
    send: (events) => node.port.postMessage({ type: "events", events: events.map(({ time, ...e }) => ({ ...e, frame: frame(time) })) }),
    sync: () => call({ type: "ping" }),
    stats: () => call({ type: "stats" }),
  };
}

/**
 * Render-ahead playback: the graph renders on Web Workers (other CPU cores) into a
 * SharedArrayBuffer ring `aheadMs` ahead of the playhead; the audio thread only copies.
 * Needs cross-origin isolation (COOP/COEP). With workers > 1, instruments are split across
 * stem workers and the master worker mixes them and runs the effect chain.
 * @param {AudioContext} ctx
 * @param {{ instances: {key: string, type: string, voices?: number}[], chain: string[], params?: Record<string, Record<string, number>> }} graph
 * @param {{ workers?: number, aheadMs?: number, patternUrl: string, bpm: number, initialEvents?: {key: string, frame: number, midi: number[]}[] }} opts
 */
export async function createRenderAhead(ctx, graph, { workers = 1, aheadMs = 300, patternUrl, bpm, initialEvents = [] }) {
  if (!self.crossOriginIsolated) throw new Error("Render-ahead needs cross-origin isolation (COOP/COEP headers).");
  const sr = ctx.sampleRate, chunk = 512;
  const aheadFrames = Math.round((aheadMs / 1000) * sr);
  const cap = 2 ** Math.ceil(Math.log2(aheadFrames + chunk * 4));
  const makeRing = () => {
    const ring = { data: new SharedArrayBuffer(cap * 8), idx: new SharedArrayBuffer(16), cap };
    new Int32Array(ring.idx)[3] = cap;
    return ring;
  };
  const modules = {};
  for (const type of new Set(graph.instances.map((i) => i.type))) modules[type] = await loadType(type);
  const pick = (keys) => {
    const instances = graph.instances.filter((i) => keys.includes(i.key));
    return { instances, chain: graph.chain.filter((k) => keys.includes(k)), params: graph.params ?? {}, modules: Object.fromEntries([...new Set(instances.map((i) => i.type))].map((t) => [t, modules[t]])) };
  };
  // Split instruments over the stem workers by voice count (greedy, heaviest first).
  const instruments = graph.instances.filter((i) => (i.voices ?? 0) > 0).sort((a, b) => b.voices - a.voices);
  const stemCount = Math.max(0, workers - 1);
  const stemKeys = Array.from({ length: stemCount }, () => ({ keys: [], load: 0 }));
  const masterKeys = graph.instances.filter((i) => !(i.voices > 0)).map((i) => i.key);
  for (const i of instruments) {
    if (!stemCount) { masterKeys.push(i.key); continue; }
    const s = stemKeys.reduce((a, b) => (b.load < a.load ? b : a));
    s.keys.push(i.key); s.load += i.voices;
  }
  const out = makeRing();
  const stems = stemKeys.map(makeRing);
  const loads = {};
  const spawn = (name, keys, ring, inputs) => {
    const w = new Worker(new URL("render-worker.js", import.meta.url), { type: "module" });
    w.onmessage = ({ data }) => { if (data.type === "stats") loads[name] = data; };
    w.onerror = (e) => (loads[name] = { error: e.message });
    w.postMessage({ type: "init", name, graph: pick(keys), sampleRate: sr, out: ring, stems: inputs, patternUrl, bpm, initialEvents, aheadFrames, chunk });
    return w;
  };
  const threads = [spawn("master", masterKeys, out, stems), ...stemKeys.map((s, k) => spawn(`stem${k + 1}`, s.keys, stems[k], []))];
  await ctx.audioWorklet.addModule(new URL("ra-player-processor.js", import.meta.url));
  const node = new AudioWorkletNode(ctx, "studio-ra-player", {
    numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions: { ...out, prime: Math.min(aheadFrames, cap - chunk) },
  });
  const idx = new Int32Array(out.idx);
  return {
    node,
    /** Seconds of audio played so far. */
    position: () => Atomics.load(idx, 1) / sr,
    stats: () => ({ underrunQuanta: Atomics.load(idx, 2), minAheadMs: Math.round((Atomics.load(idx, 3) / sr) * 1000), threads: { ...loads } }),
    stop: () => { threads.forEach((w) => w.terminate()); node.disconnect(); },
  };
}
