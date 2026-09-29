// Text-to-speech providers. Each returns a checked 24 kHz 16-bit mono WAV.
import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";
import { wavInfo, wrapPcm } from "./audio.mjs";

// Every clip must be the same format, or playback and encoding go wrong (wrong-speed
// "chipmunk" audio, encoder errors). We request 24 kHz and check each clip's WAV header.
export const RATE = 24000;

function toCheckedWav(audio, id) {
  let buf = Buffer.from(audio.data, "base64");
  if (!wavInfo(buf)) {
    const rate = Number(/rate=(\d+)/.exec(audio.mime_type ?? "")?.[1] ?? RATE);
    buf = wrapPcm(buf, rate);
  }
  const w = wavInfo(buf);
  const ok = w && w.format === 1 && w.channels === 1 && w.bits === 16 && w.rate === RATE && w.seconds > 0.3;
  if (!ok) throw new Error(`${id}: unexpected audio format ${JSON.stringify(w)} (${audio.mime_type}); want PCM mono 16-bit ${RATE} Hz`);
  return { buf, ...w };
}

let gemini;
let openai;
const geminiClient = () => (gemini ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }));
const openaiClient = () => (openai ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY }));

async function geminiSpeech(j) {
  const interaction = await geminiClient().interactions.create({
    model: j.model,
    input: [{ type: "user_input", content: [{ type: "text", text: j.say, annotations: [{ type: "speech_metadata", style: j.style }] }] }],
    response_format: { type: "audio", mime_type: "audio/wav", sample_rate: RATE },
    generation_config: { speech_config: [{ voice: j.voice }] },
    store: false,
  });
  const audio = interaction.output_audio;
  if (!audio?.data) throw new Error(`no audio returned ${interaction.output_text ?? ""}`);
  return audio;
}

// Raw 24 kHz 16-bit mono PCM from OpenAI, wrapped as WAV by toCheckedWav.
async function openaiSpeech(j) {
  const res = await openaiClient().audio.speech.create({
    model: j.model, voice: j.voice, input: j.say, instructions: j.style, speed: j.speed, response_format: "pcm",
  });
  return { data: Buffer.from(await res.arrayBuffer()).toString("base64"), mime_type: `audio/pcm;rate=${RATE}` };
}

export async function speak(j, log = console.error) {
  for (let attempt = 1; ; attempt++) {
    try {
      const audio = j.provider === "openai" ? await openaiSpeech(j) : await geminiSpeech(j);
      return toCheckedWav(audio, j.id);
    } catch (err) {
      const msg = err.error?.error?.message ?? err.error?.message ?? err.message;
      // Gemini occasionally returns text instead of audio (a 500); retry server errors.
      if (attempt >= 3 || (err.status && err.status < 500) || msg.includes("unexpected audio format")) throw new Error(`${j.id}: ${msg}`);
      log(`[${j.id}] attempt ${attempt} failed (${msg}); retrying`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

export async function designVoice({ description, name = "Narrator", gender = "male", lang = "en-US", model = "gemini-3.8-flash-tts" }) {
  const voice = await geminiClient().voices.create({
    store: true,
    voice: { model, type: "prompted", display_name: name, gender, language_code: lang, prompted: { input: description } },
  });
  return voice.id;
}
