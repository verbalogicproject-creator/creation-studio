// The guided designer: every type and every combination of its chips builds a spec that renders to a prompt that lints clean for a clip model and a
// timestamp model; lengths, avoid lists and the no-tempo/no-key rule; the filter-risk tip; the length note. Pure: no model is called.
import { describe, expect, it } from "vitest";
import { SOUND_TYPES, barsToSeconds, buildSpec, check, chipCombinations, defaultAnswers, design, filterRisk, lengthNote, soundType, visibleQuestions, type SoundTypeId } from "../src/designer.ts";
import { lint, renderPrompt } from "../src/render.ts";
import * as index from "../src/index.ts";

const CLIP = "lyria-3-clip-preview";
const PRO = "lyria-3.5";
const ctx = { bpm: 145, key: "F minor" };
const ids = SOUND_TYPES.map((t) => t.id);

describe("the sound types", () => {
  it("are the four, in the user's order, each with three to five questions (and an optional free line)", () => {
    expect(ids).toEqual(["abstract", "pad", "riser", "lead"]);
    for (const t of SOUND_TYPES) {
      const asked = t.questions.filter((q) => q.id !== "extra");
      expect(asked.length).toBeGreaterThanOrEqual(3);
      expect(asked.length).toBeLessThanOrEqual(5);
      expect(new Set(t.questions.map((q) => q.id)).size).toBe(t.questions.length);
      for (const q of t.questions) {
        expect(q.help.length).toBeGreaterThan(10);
        if (q.kind === "chips") {
          expect(q.options!.length).toBeGreaterThanOrEqual(2);
          expect(q.options!.map((o) => o.id)).toContain(String(q.default));
        }
      }
    }
  });
  it("ask what the brief names", () => {
    const q = (t: SoundTypeId) => soundType(t).questions.map((x) => x.id);
    expect(q("abstract")).toEqual(["family", "brightness", "motion", "pitched", "length", "extra"]);
    expect(q("pad")).toEqual(["key", "mood", "density", "evolution", "length", "extra"]);
    expect(q("riser")).toEqual(["kind", "bars", "direction", "tonal", "extra"]);
    expect(q("lead")).toEqual(["bpm", "key", "family", "form", "bars", "extra"]);
    expect(soundType("abstract").questions[0]!.options!.map((o) => o.id)).toEqual(["glassy", "metallic", "liquid", "granular", "vowel", "noisy"]);
    expect(soundType("riser").questions[0]!.options!.map((o) => o.id)).toEqual(["riser", "downlifter", "impact", "atmosphere", "glitch"]);
  });
  it("start from defaults, with the song's tempo and key for a lead", () => {
    expect(defaultAnswers("abstract").pitched).toBe(true);
    expect(defaultAnswers("lead", { bpm: 138, key: "G minor" })).toMatchObject({ bpm: 138, key: "G minor" });
    expect(defaultAnswers("lead", { bpm: 400, key: "H flat" })).toMatchObject({ bpm: 200, key: "F minor" });
    expect(visibleQuestions("pad", defaultAnswers("pad")).length).toBe(soundType("pad").questions.length);
  });
});

describe("every combination of the chips", () => {
  for (const type of ids) {
    it(`${type}: builds a spec that renders and lints clean for a clip model and a timestamp model, and never trips the filter words`, () => {
      let n = 0;
      for (const answers of chipCombinations(type, ctx)) {
        n++;
        for (const model of [CLIP, PRO]) {
          const d = design(type, answers, model, ctx);
          const bad = d.lint.filter((l) => l.level !== "tip");
          expect(bad, `${type} ${JSON.stringify(answers)} on ${model}: ${JSON.stringify(bad)}`).toEqual([]);
          expect(d.lint, `${type} ${JSON.stringify(answers)} keeps tips out too`).toEqual([]);
          expect(d.risk).toEqual([]);
          expect(d.prompt).toMatch(/Instrumental only, no vocals\.$/);
          expect(d.spec.instrumental).toBe(true);
          expect(d.spec.notes).toMatch(/length/);
        }
      }
      expect(n).toBe({ abstract: 6 * 3 * 3 * 2, pad: 8 * 5 * 3 * 3, riser: 5 * 4 * 3 * 2, lead: 8 * 6 * 2 * 2 }[type]);
    });
  }
  it("the four types make four different prompts", () => {
    const p = ids.map((t) => design(t, defaultAnswers(t, ctx), CLIP, ctx).prompt);
    expect(new Set(p).size).toBe(4);
  });
});

describe("the specs", () => {
  it("an abstract sound has no tempo and no key, says so in words, and keeps drums and a beat out", () => {
    const d = design("abstract", defaultAnswers("abstract"), CLIP, ctx);
    expect(d.spec.bpm).toBe(0);
    expect(d.spec.key).toBe("");
    expect(d.prompt).not.toMatch(/BPM/);
    expect(d.prompt).not.toMatch(/\bin [A-G]/);
    expect(d.spec.avoid).toEqual(expect.arrayContaining(["drums", "percussion", "a steady beat", "vocals"]));
    expect(d.prompt).toMatch(/free of any steady pulse|Keep it free of drums/);
    expect(design("abstract", { ...defaultAnswers("abstract"), pitched: false }, CLIP).prompt).toMatch(/completely unpitched/);
    expect(design("abstract", defaultAnswers("abstract"), CLIP).prompt).toMatch(/sustained note/);
  });
  it("lengths: abstract 6 to 12 s, pad 20 to 30 s (a number out of range is held to it)", () => {
    for (const [v, lo, hi] of [[1, 6, 12], [8, 6, 12], [99, 6, 12]] as const) {
      const s = buildSpec("abstract", { length: v });
      expect(s.lengthSeconds).toBeGreaterThanOrEqual(lo);
      expect(s.lengthSeconds).toBeLessThanOrEqual(hi);
    }
    expect(buildSpec("abstract", { length: 99 }).lengthSeconds).toBe(12);
    expect(buildSpec("pad", { length: 5 }).lengthSeconds).toBe(20);
    expect(buildSpec("pad", { length: 25 }).lengthSeconds).toBe(25);
    expect(buildSpec("pad", {}).lengthSeconds).toBe(24);
    expect(buildSpec("abstract", { length: Number.NaN }).lengthSeconds).toBe(8);
  });
  it("a pad has its key, no tempo, and keeps rhythm out; it asks for no intro or ending", () => {
    const s = buildSpec("pad", { key: "D minor", mood: "eerie" });
    expect(s).toMatchObject({ key: "D minor", bpm: 0 });
    expect(s.avoid).toEqual(expect.arrayContaining(["drums", "rhythm"]));
    expect(s.mood.join(" ")).toMatch(/no intro and no ending/);
    expect(renderPrompt(s, CLIP)).toMatch(/^Ambient psychedelic pad in D minor\./);
  });
  it("a riser's length is bars at the song's tempo; tonal needs the song's key, noise has none", () => {
    expect(barsToSeconds(4, 120)).toBe(8);
    expect(barsToSeconds(1, 145)).toBeCloseTo(1.7, 1);
    const s = buildSpec("riser", { bars: "8", kind: "downlifter", direction: "down", tonal: "tonal" }, ctx);
    expect(s.lengthSeconds).toBe(barsToSeconds(8, 145));
    expect(s).toMatchObject({ bpm: 145, key: "F minor" });
    expect(buildSpec("riser", { tonal: "noise" }, ctx).key).toBe("");
    expect(buildSpec("riser", { tonal: "tonal" }, { bpm: 145 }).key).toBe("");
    expect(design("riser", { tonal: "noise" }, CLIP, ctx).lint).toEqual([]);
    expect(buildSpec("riser", { kind: "impact" }, ctx).sections[0]!.description).toMatch(/deep impact/);
  });
  it("a lead is 8 or 16 bars at its own tempo; a phrase is the lead alone, a loop has drums and bass", () => {
    const phrase = buildSpec("lead", { bpm: 138, bars: "16", form: "phrase", key: "G minor" });
    expect(phrase).toMatchObject({ bpm: 138, key: "G minor", lengthSeconds: barsToSeconds(16, 138) });
    expect(phrase.avoid).toEqual(expect.arrayContaining(["drums", "bass line"]));
    const loop = buildSpec("lead", { form: "loop", bars: "8" });
    expect(loop.avoid).not.toContain("drums");
    expect(loop.instruments.join(" ")).toMatch(/kick/);
    expect(buildSpec("lead", { bpm: 5 }).bpm).toBe(60);
  });
  it("the free line goes into the instruments, trimmed, and an artist reference in it is an error the lint catches", () => {
    const s = buildSpec("pad", { extra: "   slow   breathing   texture  " });
    expect(s.instruments).toContain("slow breathing texture");
    const bad = design("pad", { extra: "sounds like Radiohead" }, CLIP);
    expect(bad.lint.some((l) => l.level === "error")).toBe(true);
    expect(buildSpec("pad", { extra: "x".repeat(300) }).instruments.at(-1)!.length).toBe(80);
  });
});

describe("the free checks", () => {
  it("warn about words that have tripped the safety filter, as a tip, and say what the studio does about a real block", () => {
    expect(filterRisk("light percussion like a distant bus rolling through the city")).toEqual(["bus", "city"]);
    expect(filterRisk("glassy bell-like harmonics")).toEqual([]);
    const c = check("Psychedelic trance at 145 BPM in F minor. Saw lead like a distant bus. Instrumental only, no vocals.", CLIP);
    expect(c.risk).toEqual(["bus"]);
    expect(c.lint.find((l) => l.level === "tip" && /safety filter/.test(l.message))!.message).toMatch(/rewrites the prompt in purely musical terms/);
    expect(c.lint.some((l) => l.level === "error")).toBe(false);
  });
  it("turn the tempo and key tips off only where the type has none", () => {
    expect(check("Abstract sound design, glassy harmonics, evenly sustained. Instrumental only, no vocals.", CLIP, { bpm: 0, key: "" }).lint).toEqual([]);
    expect(check("Abstract sound design, glassy harmonics, evenly sustained. Instrumental only, no vocals.", CLIP).lint.map((l) => l.level)).toEqual(["tip", "tip"]);
  });
  it("say what the model will really do with the length", () => {
    const spec = { lengthSeconds: 8 };
    expect(lengthNote(spec, { name: "Lyria 3 Clip", seconds: 30 })).toBe("Lyria 3 Clip always makes 30 s. The target is 8 s, so cut it afterwards.");
    expect(lengthNote(spec, { name: "Lyria 3.5", seconds: null })).toMatch(/decides the length itself/);
  });
});

describe("the prompt package keeps its exports", () => {
  it("lint, renderPrompt and the rest are still on the index, and an unchanged spec renders as before", () => {
    for (const name of ["craftSpecs", "renderPrompt", "renderRealtime", "lint", "rewriteBlocked", "cuePrompt", "generateSmart"]) expect(typeof (index as Record<string, unknown>)[name]).toBe("function");
    const spec = { title: "t", genre: "ambient", instruments: ["felt piano"], bpm: 66, key: "D major", mood: ["calm"], instrumental: true, lengthSeconds: 60, sections: [], avoid: [], notes: "" };
    expect(index.renderPrompt(spec, CLIP)).toBe("Ambient at 66 BPM in D major. Felt piano. Calm. Instrumental only, no vocals.");
    expect(lint("piano", CLIP)[0]!.level).toBe("error");
  });
});
