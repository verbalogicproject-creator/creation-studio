import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { HelperRequest, type HelperEvent, type OutFile } from "./protocol.ts";

/** A deterministic, tiny fixture, never a model or a GPU consumer. */
export function sineWav(frequency = 440, seconds = 0.05, sampleRate = 8000): Buffer {
  const samples = Math.round(seconds * sampleRate);
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(1000 * Math.sin(2 * Math.PI * frequency * i / sampleRate)), 44 + i * 2);
  return wav;
}

export function runFakeHelper(env: NodeJS.ProcessEnv = process.env) {
  const protocol = fs.createWriteStream("", { fd: 3, autoClose: false });
  const emit = (event: HelperEvent) => protocol.write(`${JSON.stringify(event)}\n`);
  const delay = (name: string, fallback: number) => Number(env[name] ?? fallback);
  const hangs = (stage: string) => env.FAKE_GPU_HANG === "1" || env.FAKE_GPU_HANG === stage;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (fn: () => void, ms: number) => { const timer = setTimeout(() => { timers.delete(timer); fn(); }, ms); timers.add(timer); };
  let active: string | undefined;
  let quitting = false;
  const clear = () => { for (const timer of timers) clearTimeout(timer); timers.clear(); };
  // Explicit descriptors also work in restricted workers where Node guesses a socket as unknown.
  fs.writeSync(1, "Fake GPU stdout log (not protocol)\n");
  fs.writeSync(2, "Fake GPU stderr log (not protocol)\n");
  if (!hangs("load")) later(() => {
    if (env.FAKE_GPU_FAIL === "malformed") { protocol.write("not-json\n"); return; }
    if (env.FAKE_GPU_FAIL === "load") { emit({ event: "error", message: "Fake load failure" }); return; }
    emit({ event: "ready", model: env.STUDIO_GPU_MODEL === "minimax" ? "minimax" : env.STUDIO_GPU_MODEL === "demucs" ? "demucs" : env.STUDIO_GPU_MODEL === "ace-base" ? "ace-base" : "ace-turbo", loadSeconds: 0 });
  }, delay("FAKE_GPU_READY_MS", 5));
  const stdin = fs.createReadStream("", { fd: 0, autoClose: false });
  const input = readline.createInterface({ input: stdin });
  input.on("line", (line) => {
    const request = HelperRequest.parse(JSON.parse(line));
    if (request.op === "ping") { emit({ event: "pong" }); return; }
    if (request.op === "quit") {
      if (hangs("quit") || hangs("cancel")) return;
      quitting = true; clear(); input.close(); stdin.destroy(); protocol.end(() => process.exit(0)); return;
    }
    if (request.op === "cancel") {
      if (request.id === active && !hangs("cancel")) { clear(); active = undefined; emit({ event: "error", id: request.id, message: "Cancelled" }); }
      return;
    }
    active = request.id;
    if (env.FAKE_GPU_FAIL === "1" || env.FAKE_GPU_FAIL === "run") { emit({ event: "error", id: request.id, message: "Fake generation failure" }); active = undefined; return; }
    emit({ event: "progress", id: request.id, stage: "generating", frac: 0.4 });
    emit({ event: "progress", id: request.id, stage: "generating", frac: 0.2 });
    if (hangs("run") || hangs("cancel")) return;
    later(() => {
      fs.mkdirSync(request.outDir, { recursive: true });
      const roles = request.task.task === "stems" ? (request.task.two ? ["vocals", "no_vocals"] : ["drums", "bass", "other", "vocals"]) : ["main"];
      const files: OutFile[] = roles.map((role, index) => {
        const output = path.join(request.outDir, `${role}.wav`);
        fs.writeFileSync(output, sineWav(220 + index * 110));
        return { path: output, role, seconds: 0.05, sampleRate: 8000 };
      });
      emit({ event: "done", id: request.id, files, meta: { gpuSeconds: 0, engineVersion: "fake-1", ...("seed" in request.task ? { seed: request.task.seed } : {}) } });
      active = undefined;
    }, delay("FAKE_GPU_JOB_MS", 10));
  });
  input.on("close", () => { if (!quitting) { clear(); protocol.end(() => process.exit(0)); } });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runFakeHelper();
