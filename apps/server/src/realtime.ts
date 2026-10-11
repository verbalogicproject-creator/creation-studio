// Lyria RealTime relay. The browser sends JSON commands; the server holds the Lyria session
// (and the API key) and forwards raw audio chunks (16-bit PCM, 48 kHz stereo) back as binary
// frames. "record" captures the stream into a library take (FLAC, lossless).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import type { Context } from "hono";
import type { WSContext, WSEvents } from "hono/ws";
import { addAsset, geminiKey, pcmToFile, record } from "@creation-studio/core";

type Command =
  | { type: "start"; weightedPrompts: { text: string; weight: number }[]; config?: Record<string, unknown> }
  | { type: "prompts"; weightedPrompts: { text: string; weight: number }[] }
  | { type: "config"; config: Record<string, unknown>; reset?: boolean }
  | { type: "play" | "pause" | "stop" }
  | { type: "record"; on: boolean; title?: string; project?: string };

const MAX_RECORD_SECONDS = 300;
const BYTES_PER_SECOND = 48000 * 2 * 2;
// RealTime has no published price: every session the user starts is ledgered by its streamed
// seconds, and a session stops itself after this long (STUDIO_REALTIME_SESSION_MAX_S).
const MAX_SESSION_SECONDS = Number(process.env.STUDIO_REALTIME_SESSION_MAX_S ?? 1800);

export function realtimeSocket(_c: Context): WSEvents {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let session: any;
  let recording: Buffer[] | null = null;
  let recordBytes = 0;
  let recordMeta: { title?: string; project?: string; prompts?: unknown; config?: unknown } = {};
  let lastPrompts: unknown = null;
  let lastConfig: unknown = null;
  let streamedBytes = 0;
  const send = (ws: WSContext, msg: unknown) => ws.send(JSON.stringify(msg));

  function endSession() {
    if (!session) return;
    try {
      session.stop();
      session.close();
    } catch {
      /* already closed */
    }
    session = undefined;
    const seconds = Math.round(streamedBytes / BYTES_PER_SECOND);
    if (seconds > 0) record("lyria-realtime-exp", 0, undefined, `RealTime console ${seconds} s (price unknown)`);
    streamedBytes = 0;
  }

  async function finishRecording(ws: WSContext) {
    if (!recording) return;
    const chunks = recording;
    recording = null;
    if (!recordBytes) return send(ws, { type: "recorded", error: "Nothing was recorded (was the music playing?)." });
    const tmp = path.join(os.tmpdir(), `lyria-rt-${Date.now()}.pcm`);
    fs.writeFileSync(tmp, Buffer.concat(chunks));
    const flac = tmp.replace(/\.pcm$/, ".flac");
    await pcmToFile(tmp, flac, 48000, 2);
    const asset = await addAsset({
      source: "realtime",
      model: "lyria-realtime-exp", kind: "realtime", title: recordMeta.title ?? "RealTime take", audio: fs.readFileSync(flac), ext: "flac", mime: "audio/flac",
      prompt: JSON.stringify(recordMeta.prompts), project: recordMeta.project ?? null, meta: { config: recordMeta.config, recordedSeconds: recordBytes / BYTES_PER_SECOND },
    });
    fs.rmSync(tmp, { force: true });
    fs.rmSync(flac, { force: true });
    recordBytes = 0;
    send(ws, { type: "recorded", asset });
  }

  return {
    async onMessage(evt, ws) {
      let cmd: Command;
      try {
        cmd = JSON.parse(String(evt.data));
      } catch {
        return send(ws, { type: "error", message: "Commands must be JSON." });
      }
      try {
        if (cmd.type === "start") {
          endSession();
          const ai = new GoogleGenAI({ apiKey: geminiKey(), apiVersion: "v1alpha" });
          session = await ai.live.music.connect({
            model: "models/lyria-realtime-exp",
            callbacks: {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              onmessage: (m: any) => {
                if (m.setupComplete) send(ws, { type: "ready" });
                if (m.filteredPrompt) send(ws, { type: "filtered", prompt: m.filteredPrompt });
                for (const chunk of m.serverContent?.audioChunks ?? []) {
                  const pcm = Buffer.from(chunk.data, "base64");
                  ws.send(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength) as never);
                  streamedBytes += pcm.length;
                  if (streamedBytes >= MAX_SESSION_SECONDS * BYTES_PER_SECOND) {
                    void finishRecording(ws).then(() => {
                      endSession();
                      send(ws, { type: "error", message: `Stopped after ${MAX_SESSION_SECONDS / 60} minutes (STUDIO_REALTIME_SESSION_MAX_S), because RealTime has no published price.` });
                    });
                    return;
                  }
                  if (recording) {
                    recording.push(pcm);
                    recordBytes += pcm.length;
                    if (recordBytes >= MAX_RECORD_SECONDS * BYTES_PER_SECOND) void finishRecording(ws);
                  }
                }
              },
              onerror: (e: ErrorEvent) => send(ws, { type: "error", message: e.message ?? "RealTime connection error" }),
              onclose: () => send(ws, { type: "closed" }),
            },
          });
          lastPrompts = cmd.weightedPrompts;
          lastConfig = cmd.config ?? {};
          await session.setWeightedPrompts({ weightedPrompts: cmd.weightedPrompts });
          if (cmd.config) await session.setMusicGenerationConfig({ musicGenerationConfig: cmd.config });
          session.play();
          return send(ws, { type: "playing" });
        }
        if (!session) return send(ws, { type: "error", message: "Start a session first." });
        if (cmd.type === "prompts") {
          lastPrompts = cmd.weightedPrompts;
          await session.setWeightedPrompts({ weightedPrompts: cmd.weightedPrompts });
        } else if (cmd.type === "config") {
          lastConfig = cmd.config;
          // The whole config must be sent each time; BPM and key changes need a context reset.
          await session.setMusicGenerationConfig({ musicGenerationConfig: cmd.config });
          if (cmd.reset) session.resetContext();
        } else if (cmd.type === "play") session.play();
        else if (cmd.type === "pause") session.pause();
        else if (cmd.type === "stop") {
          await finishRecording(ws);
          endSession();
        } else if (cmd.type === "record") {
          if (cmd.on) {
            recording = [];
            recordBytes = 0;
            recordMeta = { title: cmd.title, project: cmd.project, prompts: lastPrompts, config: lastConfig };
            send(ws, { type: "recording" });
          } else await finishRecording(ws);
        }
      } catch (err) {
        send(ws, { type: "error", message: (err as Error).message });
      }
    },
    onClose() {
      recording = null;
      endSession();
    },
  };
}
