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
