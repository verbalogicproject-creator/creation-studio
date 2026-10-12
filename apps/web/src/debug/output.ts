// A tap of the final node feeding the context destination. AudioDestinationNode has no output to tap.
// The director owns this independent analyser branch; it never feeds sound back into the graph.
let source: AudioNode | undefined;
let split: ChannelSplitterNode | undefined;
let analysers: AnalyserNode[] = [];
let buffers: Float32Array<ArrayBuffer>[] = [];
let generation = 0;
export function releaseOutputTap() {
  generation++;
  try { if (split) source?.disconnect(split); } catch { /* Session already closed. */ }
  split?.disconnect();
  for (const analyser of analysers) analyser.disconnect();
  source = undefined; split = undefined; analysers = []; buffers = [];
}
export function attachOutputTap(final: AudioNode) {
  releaseOutputTap();
  try {
    source = final;
    split = final.context.createChannelSplitter(2);
    final.connect(split);
    analysers = [0, 1].map((channel) => {
      const analyser = final.context.createAnalyser(); analyser.fftSize = 2048;
      split!.connect(analyser, channel); return analyser;
    });
    buffers = analysers.map((analyser) => new Float32Array(analyser.fftSize));
  } catch { releaseOutputTap(); }
}
/** Reads only during a note journey, L/R separately so opposite-phase signals do not disappear. */
export async function noteOutput(): Promise<string> {
  if (!analysers.length) return "Master output tap unavailable";
  const mine = generation;
  let peak = 0;
  const read = () => {
    if (mine !== generation) return;
    analysers.forEach((analyser, i) => {
      analyser.getFloatTimeDomainData(buffers[i]!);
      for (const sample of buffers[i]!) peak = Math.max(peak, Math.abs(sample));
    });
  };
  read();
  for (let i = 0; i < 5; i++) { await new Promise<void>((resolve) => setTimeout(resolve, 30)); read(); }
  return mine === generation ? `Master peak ${peak > 0 ? (20 * Math.log10(peak)).toFixed(1) : "-∞"} dBFS (150 ms)` : "Audio output changed during observation";
}
