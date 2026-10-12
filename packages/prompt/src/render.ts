// The pure half of the prompt engine: the spec a prompt is made from, the renderer that turns it into prompt text, and the free linter that checks a prompt
// before it costs anything. No Gemini, no node APIs: the web app imports this file directly (the guided designer previews prompts with it).
// Re-exported from index.ts, so `import { lint, renderPrompt } from "@creation-studio/prompt"` keeps working.
import { modelInfo } from "@creation-studio/core/models"; // a pure table: its own entry, so this file stays free of the core package's Gemini client

/** The structured description Gemini fills in; every renderer reads from this. */
export type MusicSpec = {
  title: string;
  genre: string;
  instruments: string[];
  /** 0 means no tempo (an abstract sound, a pad): the prompt then leaves the tempo out. */
  bpm: number;
  /** An empty key means no key. */
  key: string;
  mood: string[];
  instrumental: boolean;
  lengthSeconds: number;
  sections: { from: string; to: string; label: string; description: string }[];
  avoid: string[];
  notes: string;
};

/** Render a spec into prompt text for a model (timestamps only where the model supports them). */
export function renderPrompt(spec: MusicSpec, model: string): string {
  const m = modelInfo(model);
  const parts = [
    `${cap(spec.genre)}${spec.bpm > 0 ? ` at ${spec.bpm} BPM` : ""}${spec.key.trim() !== "" ? ` in ${spec.key}` : ""}.`,
    `${cap(listJoin(spec.instruments))}.`,
    `${cap(listJoin(spec.mood))}.`,
  ];
  if (m.timestamps && spec.sections.length) {
    parts.push(spec.sections.map((s) => `[${s.from}-${s.to}] ${s.label}: ${s.description.trim().replace(/[.;\s]+$/, "")}.`).join(" "));
    if (!m.seconds) parts.push(`About ${spec.lengthSeconds} seconds long.`);
  } else if (spec.sections.length) {
    parts.push(`Shape: ${spec.sections.map((s) => s.description.trim().replace(/[.;\s]+$/, "")).join("; then ")}.`);
  }
  // Phrased positively where possible; the filter and the model both respond better to "keep".
  if (spec.avoid.length) parts.push(`Keep it free of ${listJoin(spec.avoid)}.`);
  if (spec.instrumental) parts.push("Instrumental only, no vocals.");
  return parts.join(" ");
}

export type Lint = { level: "error" | "warn" | "tip"; message: string };

const ARTIST_HINTS = /\b(in the style of|like (?:the )?[A-Z][a-z]+ [A-Z][a-z]+|sounds like|by [A-Z][a-z]+)\b/;

/** Free, instant checks before spending money: Google's guidance plus known filter triggers. */
/** `tempo` and `key` false say the prompt is meant to have neither (an abstract sound), so their tips are not shown. */
export function lint(prompt: string, model: string, opts: { instrumental?: boolean; tempo?: boolean; key?: boolean } = {}): Lint[] {
  const out: Lint[] = [];
  const m = modelInfo(model);
  if (prompt.trim().length < 20) out.push({ level: "error", message: "Too short to steer the music. Name a genre, instruments, tempo and mood." });
  if (opts.tempo !== false && !/\b\d{2,3}\s*BPM\b/i.test(prompt)) out.push({ level: "tip", message: "Add a tempo, e.g. '72 BPM'." });
  if (opts.key !== false && !/\b[A-G](?:#|♯|b|♭)?\s*(major|minor)\b/i.test(prompt)) out.push({ level: "tip", message: "Add a key, e.g. 'in G major'." });
  if (ARTIST_HINTS.test(prompt)) out.push({ level: "error", message: "Looks like it references an artist or song; Google blocks those. Describe the sound instead." });
  if (opts.instrumental && !/instrumental only|no vocals/i.test(prompt)) out.push({ level: "warn", message: "This project is instrumental: add 'Instrumental only, no vocals.'" });
  if (/\[\d+:\d{2}/.test(prompt) && !m.timestamps) out.push({ level: "warn", message: `${m.name} ignores timestamps; use a model with timestamp support for timed structure.` });
  if (m.seconds === 30 && /\b([2-9]|\d{2,})[- ]minute/i.test(prompt)) out.push({ level: "warn", message: `${m.name} always makes 30 seconds.` });
  if (prompt.length > 1500) out.push({ level: "warn", message: "Very long prompt; the most important details should come first." });
  return out;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function listJoin(xs: string[]) {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
}

