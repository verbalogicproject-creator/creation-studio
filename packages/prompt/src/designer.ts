// The guided Lyria prompt designer, as data and pure functions. The user picks a SOUND TYPE; each type asks three to five short questions
// (with example chips) and `buildSpec` turns the answers into a MusicSpec that `renderPrompt` renders for a model. Nothing here calls a model:
// the live preview is free (this file, render.ts and lint), and the only spend is the Generate key in the page.
//
// What LABS found, and the designer obeys:
//  - Lyria drifts from specs (§5): tempo and key are stated in the prompt where the type has them, and measured afterwards by DSP, never believed;
//  - length is not controllable by prompt (§4): the spec carries a target length for the models that honour one, and `lengthNote` tells the
//    user plainly what the chosen model will really do (Clip always makes 30 s, so the sound is cut shorter afterwards);
//  - the safety filter blocks harmless prompts on similes about people, vehicles and places (§2): every phrase here is purely musical,
//    `filterRisk` warns about words in a free-text answer, and a real block is handled by `generateSmart` (rewrite in musical terms, retry, fall back).
//
// Pure: no DOM, no network, no node APIs, so the web app imports it directly.
import { lint, renderPrompt, type Lint, type MusicSpec } from "./render.ts";

export type Answer = string | number | boolean;
export type Answers = Record<string, Answer>;

export type Option = {
  id: string;
  /** The chip. */
  label: string;
  /** What goes into the prompt. */
  phrase: string;
};

export type Question = {
  id: string;
  label: string;
  kind: "chips" | "text" | "number" | "toggle";
  /** The example chips (for `chips`). */
  options?: Option[];
  default: Answer;
  /** One line under the question. */
  help: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** Asked only while this holds for the answers so far. */
  showIf?: (a: Answers) => boolean;
};

/** What the song tells the designer: its tempo (a riser's bars are at this tempo) and key, when it has one. */
export type Context = { bpm: number; key?: string };

export type SoundTypeId = "abstract" | "pad" | "riser" | "lead";

export type SoundType = {
  id: SoundTypeId;
  label: string;
  blurb: string;
  questions: Question[];
};

// ---------- helpers ----------

const opt = (id: string, phrase = id, label = id): Option => ({ id, label, phrase });
const opts = (...ids: string[]): Option[] => ids.map((i) => opt(i));
const phraseOf = (q: Question, a: Answers): string => {
  const id = String(a[q.id] ?? q.default);
  return (q.options?.find((o) => o.id === id) ?? q.options?.[0])?.phrase ?? id;
};
const questionOf = (t: SoundType, id: string): Question => t.questions.find((q) => q.id === id)!;
const num = (a: Answers, q: Question): number => {
  const v = Number(a[q.id] ?? q.default);
  return Math.min(q.max ?? Infinity, Math.max(q.min ?? -Infinity, Number.isFinite(v) ? v : Number(q.default)));
};
const tidy = (s: string): string => s.trim().replace(/\s+/g, " ").slice(0, 80);
const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
/** Seconds of `bars` 4/4 bars at `bpm`. */
export const barsToSeconds = (bars: number, bpm: number): number => Math.round((bars * 4 * 60) / Math.max(20, bpm) * 10) / 10;

const KEYS = ["C minor", "D minor", "E minor", "F minor", "G minor", "A minor", "C major", "F major"];
const EXTRA: Question = { id: "extra", label: "Anything else (optional)", kind: "text", default: "", help: "A few plain words about the sound. Describe it, never name an artist or a song." };

/** The rules every type ends its notes with: what LABS found helps adherence. */
const RULES = "State the tempo and key where there are any; describe textures in musical terms (no similes about people, vehicles or places); Lyria decides the length, so cut to length afterwards.";

// ---------- the four types ----------

export const SOUND_TYPES: SoundType[] = [
  {
    id: "abstract",
    label: "Abstract sequence for the Forge",
    blurb: "A few seconds of seamless psychedelic sounds, made to be chopped into pieces.",
    questions: [
      { id: "family", label: "Texture family", kind: "chips", options: [opt("glassy", "glassy bell-like harmonics"), opt("metallic", "metallic resonant tones"), opt("liquid", "liquid bubbling resonances"), opt("granular", "granular particle clouds"), opt("vowel", "vowel-like formant textures made with synthesisers", "vocal-like"), opt("noisy", "filtered noise washes", "noisy")], default: "glassy", help: "What the sound is made of." },
      { id: "brightness", label: "Brightness", kind: "chips", options: [opt("dark", "dark and deep"), opt("warm", "warm and rounded"), opt("bright", "bright and shimmering")], default: "warm", help: "Where the energy sits in the spectrum." },
      { id: "motion", label: "Motion", kind: "chips", options: [opt("still", "barely moving, even", "still"), opt("evolving", "slowly evolving, morphing", "evolving"), opt("chaotic", "restless, unpredictable, chaotic", "chaotic")], default: "evolving", help: "How much it changes from moment to moment. The more it moves, the more there is to chop." },
      { id: "pitched", label: "Pitched", kind: "toggle", default: true, help: "On: it hums around one note. Off: no pitch at all (noise, clicks, textures)." },
      { id: "length", label: "Length", kind: "number", default: 8, min: 6, max: 12, step: 1, unit: "s", help: "A target of 6 to 12 seconds. Lyria may make it longer; you cut it in the Forge." },
      EXTRA,
    ],
  },
  {
    id: "pad",
    label: "Texture or pad",
    blurb: "A long sustained bed, for the pumping-pad trick.",
    questions: [
      { id: "key", label: "Key", kind: "chips", options: KEYS.map((k) => opt(k)), default: "A minor", help: "The bed's key. The take's real key is measured afterwards." },
      { id: "mood", label: "Mood", kind: "chips", options: [opt("dark", "dark, brooding"), opt("warm", "warm, enveloping"), opt("eerie", "eerie, hollow"), opt("hopeful", "hopeful, open"), opt("tense", "tense, suspended")], default: "dark", help: "One word for the colour." },
      { id: "density", label: "Density", kind: "chips", options: [opt("thin", "sparse, a few voices"), opt("medium", "medium, layered voices"), opt("thick", "thick, dense, many layered voices")], default: "medium", help: "How full the bed is. Thin pads sit under a bass; thick ones need the room." },
      { id: "evolution", label: "Evolution", kind: "chips", options: [opt("static", "static, even, sustained"), opt("swell", "slowly swelling and fading"), opt("filter", "a slow filter sweep opening and closing")], default: "swell", help: "What it does over its length." },
      { id: "length", label: "Length", kind: "number", default: 24, min: 20, max: 30, step: 1, unit: "s", help: "A target of 20 to 30 seconds." },
      EXTRA,
    ],
  },
  {
    id: "riser",
    label: "Riser, impact, SFX",
    blurb: "Transitions and effects in time with the song.",
    questions: [
      { id: "kind", label: "Kind", kind: "chips", options: [opt("riser", "a riser building tension"), opt("downlifter", "a downlifter releasing tension"), opt("impact", "a single deep impact with a long decay"), opt("atmosphere", "a sparse atmosphere with slow movement"), opt("glitch", "short glitchy digital artefacts")], default: "riser", help: "What the effect is for." },
      { id: "bars", label: "Length in bars", kind: "chips", options: [opt("1", "one bar long", "1 bar"), opt("2", "two bars long", "2 bars"), opt("4", "four bars long", "4 bars"), opt("8", "eight bars long", "8 bars")], default: "4", help: "At the song's tempo. Lyria may make it longer or shorter; you trim it." },
      { id: "direction", label: "Direction", kind: "chips", options: [opt("up", "rising in pitch and intensity", "rising"), opt("down", "falling in pitch and intensity", "falling"), opt("none", "holding steady", "steady")], default: "up", help: "Which way it moves." },
      { id: "tonal", label: "Tonal or noise", kind: "chips", options: [opt("noise", "made of filtered noise, no pitch", "noise"), opt("tonal", "tonal, a pitched synthesiser sweep", "tonal")], default: "noise", help: "Noise sits on top of anything; tonal needs the song's key." },
      EXTRA,
    ],
  },
  {
    id: "lead",
    label: "Lead phrase or full loop",
    blurb: "The loosest for Lyria: it follows tempo and key only roughly, so the grid is fitted afterwards.",
    questions: [
      { id: "bpm", label: "Tempo", kind: "number", default: 145, min: 60, max: 200, step: 1, unit: "BPM", help: "The song's tempo. The take's real tempo is measured afterwards." },
      { id: "key", label: "Key", kind: "chips", options: KEYS.map((k) => opt(k)), default: "F minor", help: "The key of the lead, and of the bass in a loop." },
      { id: "family", label: "Instrument", kind: "chips", options: [opt("saw", "a bright sawtooth lead synthesiser", "saw lead"), opt("pluck", "a short plucked synthesiser", "pluck"), opt("acid", "a squelchy resonant acid synthesiser", "acid"), opt("arp", "a fast arpeggiated synthesiser", "arpeggio"), opt("fm", "an FM bell-like synthesiser", "FM bell"), opt("mono", "a fat analogue mono synthesiser", "mono")], default: "saw", help: "The voice of the lead." },
      { id: "form", label: "Phrase or loop", kind: "chips", options: [opt("phrase", "a lead phrase on its own", "phrase"), opt("loop", "a full loop with a driving kick, a rolling bassline and a lead", "full loop")], default: "phrase", help: "A phrase is the lead alone; a loop has drums and bass too." },
      { id: "bars", label: "Length in bars", kind: "chips", options: [opt("8", "eight bars", "8 bars"), opt("16", "sixteen bars", "16 bars")], default: "8", help: "The phrase's length." },
      EXTRA,
    ],
  },
];

export const soundType = (id: SoundTypeId): SoundType => SOUND_TYPES.find((t) => t.id === id)!;

/** The answers a type starts with (the tempo and key from the song where the type asks for them). */
export function defaultAnswers(type: SoundTypeId, ctx: Context = { bpm: 145 }): Answers {
  const t = soundType(type);
  const out: Answers = {};
  for (const q of t.questions) out[q.id] = q.default;
  if (type === "lead") {
    out.bpm = Math.round(Math.min(200, Math.max(60, ctx.bpm)));
    if (ctx.key !== undefined && KEYS.includes(ctx.key)) out.key = ctx.key;
  }
  return out;
}

/** The questions to show for these answers (a question with `showIf` only while it holds). */
export const visibleQuestions = (type: SoundTypeId, a: Answers): Question[] => soundType(type).questions.filter((q) => q.showIf === undefined || q.showIf(a));

// ---------- building the spec ----------

const base = (title: string): Pick<MusicSpec, "title" | "instrumental" | "notes"> => ({ title, instrumental: true, notes: RULES });

/** The spec for a type and its answers. Every combination of the chips is valid; a number is held to its range. */
export function buildSpec(type: SoundTypeId, answers: Answers, ctx: Context = { bpm: 145 }): MusicSpec {
  const t = soundType(type);
  const a: Answers = { ...defaultAnswers(type, ctx), ...answers };
  const extra = tidy(String(a.extra ?? ""));
  const more = extra === "" ? [] : [extra];
  switch (type) {
    case "abstract": {
      const length = num(a, questionOf(t, "length"));
      const pitched = a.pitched === true;
      return {
        ...base("Abstract sequence"),
        genre: "abstract psychedelic sound design",
        instruments: [phraseOf(questionOf(t, "family"), a), "made with synthesisers", pitched ? "centred on one sustained note" : "completely unpitched", ...more],
        bpm: 0,
        key: "",
        mood: [phraseOf(questionOf(t, "brightness"), a), phraseOf(questionOf(t, "motion"), a), "seamless, evenly sustained, with no intro and no ending"],
        lengthSeconds: length,
        sections: [{ from: "0:00", to: mmss(length), label: "Sequence", description: `${phraseOf(questionOf(t, "motion"), a)}, free of any steady pulse` }],
        avoid: ["drums", "percussion", "melody", "bass line", "a steady beat", "vocals"],
      };
    }
    case "pad": {
      const length = num(a, questionOf(t, "length"));
      return {
        ...base("Texture pad"),
        genre: "ambient psychedelic pad",
        instruments: ["sustained synthesiser pad", phraseOf(questionOf(t, "density"), a), ...more],
        bpm: 0,
        key: String(a.key),
        mood: [phraseOf(questionOf(t, "mood"), a), phraseOf(questionOf(t, "evolution"), a), "seamless, no intro and no ending"],
        lengthSeconds: length,
        sections: [{ from: "0:00", to: mmss(length), label: "Pad", description: phraseOf(questionOf(t, "evolution"), a) }],
        avoid: ["drums", "percussion", "rhythm", "melody", "a steady beat", "vocals"],
      };
    }
    case "riser": {
      const kind = String(a.kind);
      const bars = Number(a.bars);
      const length = Math.max(1, barsToSeconds(bars, ctx.bpm));
      const tonal = String(a.tonal) === "tonal" && ctx.key !== undefined && ctx.key !== "";
      return {
        ...base("Transition effect"),
        genre: "psychedelic trance sound effect",
        instruments: [phraseOf(questionOf(t, "kind"), a), phraseOf(questionOf(t, "tonal"), a), ...more],
        bpm: Math.round(ctx.bpm),
        key: tonal ? ctx.key! : "",
        mood: [phraseOf(questionOf(t, "direction"), a), phraseOf(questionOf(t, "bars"), a)],
        lengthSeconds: length,
        sections: [{ from: "0:00", to: mmss(length), label: kind === "impact" ? "Hit" : "Effect", description: kind === "impact" ? "a deep impact, then a long decay" : `${phraseOf(questionOf(t, "direction"), a)} over ${bars} ${bars === 1 ? "bar" : "bars"}` }],
        avoid: ["melody", "vocals", ...(kind === "impact" ? ["a rhythm"] : ["a kick drum"])],
      };
    }
    case "lead": {
      const bpm = Math.round(num(a, questionOf(t, "bpm")));
      const bars = Number(a.bars);
      const loop = String(a.form) === "loop";
      const length = Math.max(1, barsToSeconds(bars, bpm));
      return {
        ...base(loop ? "Loop" : "Lead phrase"),
        genre: "psychedelic trance",
        instruments: [phraseOf(questionOf(t, "family"), a), phraseOf(questionOf(t, "form"), a), ...more],
        bpm,
        key: String(a.key),
        mood: ["driving, hypnotic", phraseOf(questionOf(t, "bars"), a), loop ? "steady energy, looping cleanly" : "a clear repeating melodic phrase"],
        lengthSeconds: length,
        sections: [{ from: "0:00", to: mmss(length), label: loop ? "Loop" : "Phrase", description: loop ? "steady energy, looping cleanly" : "a clear repeating melodic phrase" }],
        avoid: loop ? ["vocals", "breakdowns"] : ["drums", "bass line", "vocals"],
      };
    }
  }
}

// ---------- the prompt, the lint, the length note ----------

/** Words that have tripped Google's safety filter on harmless music prompts (LABS §2: similes about people, vehicles and places). */
const RISKY = /\b(bus|buses|car|cars|train|trains|plane|planes|truck|street|streets|city|crowd|people|person|child|children|baby|soldier|war|gun|blood|church|prayer|god|police|siren)\b/gi;

/** The risky words in a prompt (distinct, lowercase). */
export function filterRisk(prompt: string): string[] {
  return [...new Set((prompt.match(RISKY) ?? []).map((w) => w.toLowerCase()))];
}

export type Designed = { spec: MusicSpec; prompt: string; lint: Lint[]; risk: string[] };

/** The prompt a type's answers make for a model, with the free checks: the linter, plus a tip when a word may trip the filter. */
export function design(type: SoundTypeId, answers: Answers, model: string, ctx: Context = { bpm: 145 }): Designed {
  const spec = buildSpec(type, answers, ctx);
  const prompt = renderPrompt(spec, model);
  return { spec, prompt, ...check(prompt, model, spec) };
}

/** The free checks for a prompt (as built, or as the user edited it). The tempo and key tips are off where the type has none. */
export function check(prompt: string, model: string, spec?: Pick<MusicSpec, "bpm" | "key">): { lint: Lint[]; risk: string[] } {
  const risk = filterRisk(prompt);
  const found = lint(prompt, model, { instrumental: true, tempo: spec === undefined ? undefined : spec.bpm > 0, key: spec === undefined ? undefined : spec.key.trim() !== "" });
  if (risk.length > 0) found.push({ level: "tip", message: `Words like “${risk.join("”, “")}” can trip Google's safety filter. If it is blocked, the studio rewrites the prompt in purely musical terms and tries again; you can also describe the sound instead.` });
  return { lint: found, risk };
}

/** What the chosen model will really do with the length: it is not controllable by prompt (LABS §4). */
export function lengthNote(spec: Pick<MusicSpec, "lengthSeconds">, info: { name: string; seconds: number | null }): string {
  return info.seconds === null
    ? `${info.name} decides the length itself; the target is ${spec.lengthSeconds} s and it may be much longer. Cut it afterwards.`
    : `${info.name} always makes ${info.seconds} s. The target is ${spec.lengthSeconds} s, so cut it afterwards.`;
}

/** Every combination of the chips and toggles of a type (the numbers and the text stay at their defaults). For tests, and for anyone checking a type. */
export function* chipCombinations(type: SoundTypeId, ctx: Context = { bpm: 145 }): Generator<Answers> {
  const qs = soundType(type).questions.filter((q) => q.kind === "chips" || q.kind === "toggle");
  const values = (q: Question): Answer[] => (q.kind === "toggle" ? [true, false] : q.options!.map((o) => o.id));
  function* go(i: number, acc: Answers): Generator<Answers> {
    if (i === qs.length) return void (yield { ...defaultAnswers(type, ctx), ...acc });
    for (const v of values(qs[i]!)) yield* go(i + 1, { ...acc, [qs[i]!.id]: v });
  }
  yield* go(0, {});
}
