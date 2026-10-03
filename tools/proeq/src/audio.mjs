import { parameters, MAX_PCM_BYTES } from "./model.mjs";
import { levelMatch, waveformPeaks, testSignal } from "./analysis.mjs";

export class AudioHost {
  constructor({ notice, meters, spectrum, matched, loaded, ended, cancelled }) {
    Object.assign(this, { notice, meters, spectrum, matched, loaded, ended, cancelled });
    this.context = null; this.node = null; this.buffer = null; this.media = null; this.source = null;
    this.duration = 0; this.offset = 0; this.startedAt = 0; this.playing = false; this.loop = true;
    this.loopStart = 0; this.loopEnd = 0; this.peaks = null; this.state = null; this.loadId = 0;
    this.worker = new Worker(new URL("./spectrum-worker.mjs", import.meta.url), { type: "module" });
    this.worker.onmessage = ({ data }) => this.spectrum(data);
  }
  async start(state) {
    if (this.starting) return this.starting;
    this.starting = this.initialize(state);
    try { await this.starting; } finally { this.starting = null; }
  }
  async initialize(state) {
    if (this.context) { await this.context.resume(); return; }
    const context = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
    try {
      const [module, meta] = await Promise.all([
        fetch("proeq/dsp-module-shared.wasm").then(r => { if (!r.ok) throw new Error("Missing DSP. Run the build."); return r.arrayBuffer(); }).then(b => WebAssembly.compile(b)),
        fetch("proeq/dsp-meta.json").then(r => r.json()),
        context.audioWorklet.addModule(new URL("./worklet.mjs", import.meta.url)),
      ]);
      const node = new AudioWorkletNode(context, "proeq", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2,
        channelCountMode: "explicit", processorOptions: { module, meta, params: parameters(state) } });
      node.onprocessorerror = () => { this.pause(); this.notice("Audio processor stopped. Reload the page to restart it."); };
      node.port.onmessage = ({ data }) => {
        if (data.meters) this.meters(data.meters);
        if (data.channels) this.worker.postMessage(data, data.channels.map(c => c.buffer));
        if (data.matched) this.matched(levelMatch(data.matched.pre, data.matched.post, data.matched.frames));
      };
      node.connect(context.destination);
      Object.assign(this, { context, node, module, meta }); await context.resume();
    } catch (e) { await context.close(); throw e; }
  }
  update(state) { this.state = state; this.node?.port.postMessage({ params: parameters(state), cancelMatch: true }); }
  config(mode, resolution, frozen, visible = true) {
    this.worker.postMessage({ config: true, mode, frozen }); this.node?.port.postMessage({ config: true, resolution, visible: visible && !frozen });
  }
  listen(band) { this.node?.port.postMessage({ listen: band ? { freq: band.freq, q: band.q, stereo: band.stereo } : null }); }
  match() { if (!this.playing) throw new Error("Play audio before matching levels."); this.node.port.postMessage({ match: true }); }
  position() {
    if (this.media) return this.media.currentTime;
    if (!this.playing) return this.offset;
    let t = this.offset + this.context.currentTime - this.startedAt;
    if (this.loop && t >= this.loopEnd) t = this.loopStart + (t - this.loopStart) % (this.loopEnd - this.loopStart);
    return Math.min(t, this.duration);
  }
  pause() {
    this.offset = this.position(); this.playing = false;
    this.node?.port.postMessage({ cancelMatch: true });
    this.cancelled?.();
    if (this.source) { this.source.onended = null; this.source.stop(); this.source.disconnect(); this.source = null; }
    this.media?.pause();
  }
  async play() {
    if (!this.context || (!this.buffer && !this.media)) throw new Error("Load a song or test signal first.");
    await this.context.resume();
    if (this.playing) return;
    if (this.offset >= this.duration || (this.loop && this.offset >= this.loopEnd)) this.offset = this.loopStart;
    if (this.media) { this.media.currentTime = this.offset; await this.media.play(); }
    else {
      const source = this.context.createBufferSource(); source.buffer = this.buffer;
      source.loop = this.loop; source.loopStart = this.loopStart; source.loopEnd = this.loopEnd;
      source.connect(this.node); source.onended = () => { this.playing = false; this.offset = 0; source.disconnect(); this.ended(); };
      source.start(0, this.offset); this.source = source;
    }
    this.startedAt = this.context.currentTime; this.playing = true;
  }
  async seek(t) { const was = this.playing; this.pause(); this.offset = Math.min(this.duration, Math.max(0, t)); if (this.media) this.media.currentTime = this.offset; if (was) await this.play(); }
  async setLoop(start, end, enabled = this.loop) {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > this.duration || end - start < .02) throw new Error("Loop must be at least 0.02 seconds and fit inside the song.");
    const was = this.playing; this.pause(); Object.assign(this, { loopStart: start, loopEnd: end, loop: enabled });
    if (enabled && (this.offset < start || this.offset >= end)) this.offset = start;
    if (was) await this.play();
  }
  release() {
    this.pause(); this.buffer = null; this.peaks = null;
    this.duration = this.offset = this.loopStart = this.loopEnd = 0;
    if (this.media) { this.media.pause(); this.media.src = ""; this.media.load(); this.media = null; }
    if (this.mediaSource) { this.mediaSource.disconnect(); this.mediaSource = null; }
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
  }
  async load(file, state) {
    await this.start(state); this.release(); const id = ++this.loadId;
    this.notice("Reading audio…");
    const url = URL.createObjectURL(file), media = new Audio(url); media.preload = "metadata";
    try {
      await new Promise((resolve, reject) => {
        media.onloadedmetadata = resolve; media.onerror = () => reject(new Error("This browser could not read the audio file."));
      });
      if (id !== this.loadId) { URL.revokeObjectURL(url); return; }
      const estimate = media.duration * this.context.sampleRate * 2 * 4;
      if (!Number.isFinite(media.duration) || media.duration <= 0) throw new Error("Audio file has no finite duration.");
      if (estimate > MAX_PCM_BYTES) {
        this.url = url; this.media = media; this.duration = media.duration;
        this.mediaSource = this.context.createMediaElementSource(media); this.mediaSource.connect(this.node);
        media.ontimeupdate = () => { if (this.loop && media.currentTime >= this.loopEnd) media.currentTime = this.loopStart; };
        media.onended = () => { if (this.loop) { media.currentTime = this.loopStart; media.play().catch(e => this.notice(e.message)); } else { this.playing = false; this.ended(); } };
        this.notice("Streaming large file: full waveform and WAV export unavailable; loop timing is approximate.");
      } else {
        this.notice("Decoding waveform and precise playback…");
        const buffer = await this.context.decodeAudioData(await file.arrayBuffer());
        URL.revokeObjectURL(url); media.src = "";
        if (id !== this.loadId) return;
        if (buffer.length * buffer.numberOfChannels * 4 > MAX_PCM_BYTES || buffer.numberOfChannels > 2) throw new Error("Decoded file exceeds the stereo memory budget.");
        this.useBuffer(buffer); this.notice("Ready. Drag the waveform handles to choose a passage.");
      }
      this.offset = 0; this.loopStart = 0; this.loopEnd = this.duration; this.loaded(file.name);
    } catch (error) { URL.revokeObjectURL(url); media.src = ""; if (id === this.loadId) this.release(); throw error; }
  }
  useBuffer(buffer) {
    this.buffer = buffer; this.duration = buffer.duration;
    this.peaks = waveformPeaks(Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)));
  }
  async signal(kind, state) {
    await this.start(state); ++this.loadId; this.release();
    const data = testSignal(kind, this.context.sampleRate), buffer = this.context.createBuffer(2, data[0].length, this.context.sampleRate);
    data.forEach((c, i) => buffer.copyToChannel(c, i)); this.useBuffer(buffer);
    this.loopStart = 0; this.loopEnd = this.duration; this.offset = 0; this.loaded(`Test signal · ${kind}`); await this.play();
  }
  async exportLoop(state) {
    if (!this.buffer) throw new Error("WAV export requires decoded audio.");
    const sr = this.context.sampleRate, first = Math.round(this.loopStart * sr), last = Math.min(this.buffer.length, Math.round(this.loopEnd * sr));
    const warm = Math.max(0, first - sr), skip = first - warm;
    if (((last - warm) * 16 + (last - first) * 16) > MAX_PCM_BYTES) throw new Error("This loop is too long to export within the memory budget. Choose a shorter passage.");
    const left = this.buffer.getChannelData(0).slice(warm, last);
    const right = this.buffer.getChannelData(this.buffer.numberOfChannels > 1 ? 1 : 0).slice(warm, last);
    // Input copies + float output + WAV must fit the export budget too.
    const worker = new Worker(new URL("./export-worker.mjs", import.meta.url), { type: "module" });
    try {
      return await new Promise((resolve, reject) => {
        worker.onerror = e => reject(new Error(e.message));
        worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.wav);
        worker.postMessage({ module: this.module, meta: this.meta, params: parameters(state), left, right, sr, skip }, [left.buffer, right.buffer]);
      });
    } finally { worker.terminate(); }
  }
}
