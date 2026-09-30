// The prompt designer on the page: NOTHING SPENDS WITHOUT THE CLICK (the store driven through every question, model and edit: no generate call; a press above the
// confirm limit asks first and only the confirmation posts), the measured line, the audio-track envelope, the Sound made from a take, and the tab as markup.
import { Sound, applyEnvelope, type Command } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Asset, Estimate, JobEvent, Model } from "../../api.ts";
import { MAX_AUDIO_TAKES, MEASURED_NOTE, STRETCH_NOTE, audioTrackCommands, audioTrackProblem, contextOf, createDesigner, measuredLine, takeSoundDraft, viewOf, type DesignerApi } from "./designer.ts";
import { SOUND_TYPES, defaultAnswers, soundType } from "./designer-lib.ts";
import { resolveSampleWav, useSamples } from "./samples.ts";
import { DesignerContent } from "./parts/PromptDesigner.tsx";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const t = psyTemplate();
const ctx = () => contextOf(t);
const CLIP: Model = { id: "lyria-3-clip-preview", name: "Lyria 3 Clip", kind: "clip", seconds: 30, usdPerCall: 0.04, bestFor: "", images: 10, timestamps: false };
const PRO: Model = { id: "lyria-3.5", name: "Lyria 3.5", kind: "pro", seconds: null, usdPerCall: 0.08, bestFor: "", images: 10, timestamps: true };
const RT: Model = { id: "lyria-realtime-exp", name: "Lyria RealTime", kind: "realtime", seconds: null, usdPerCall: null, bestFor: "", images: 0, timestamps: false };

/** A fake server: every call is recorded; `generate` is the only one that would spend. */
function fake(estimate: Estimate = { calls: 1, usd: 0.04, needsConfirm: false, leftToday: 1 }) {
  const calls: { name: string; arg?: unknown }[] = [];
  const events: ((e: JobEvent) => void)[] = [];
  const api: DesignerApi = {
    models: async () => (calls.push({ name: "models" }), { models: [CLIP, PRO, RT], discovery: { usable: [CLIP.id, PRO.id, RT.id] } }),
    estimate: async (model, takes) => (calls.push({ name: "estimate", arg: { model, takes } }), estimate),
    generate: async (body) => (calls.push({ name: "generate", arg: body }), { job: "job1" }),
    follow: (job, on) => (calls.push({ name: "follow", arg: job }), events.push(on), () => undefined),
  };
  return { api, calls, events, spent: () => calls.filter((c) => c.name === "generate") };
}

describe("nothing spends without the click", () => {
  it("answering every question of every type, changing the model, editing and rebuilding the prompt and asking the price never posts a generation", async () => {
    const f = fake();
    const d = createDesigner(f.api, ctx);
    await d.init();
    expect(d.getState().models.map((m) => m.id)).toEqual([CLIP.id, PRO.id]); // RealTime is not offered
    expect(d.getState().model).toBe(CLIP.id);
    for (const type of SOUND_TYPES) {
      d.pick(type.id);
      for (const q of type.questions) {
        if (q.kind === "chips") for (const o of q.options!) d.answer(q.id, o.id);
        if (q.kind === "toggle") (d.answer(q.id, false), d.answer(q.id, true));
        if (q.kind === "number") d.answer(q.id, Number(q.max ?? q.default));
        if (q.kind === "text") d.answer(q.id, "slow breathing");
      }
      for (const m of [PRO.id, CLIP.id]) {
        d.setModel(m);
        await d.refreshEstimate();
      }
      d.editPrompt("Something I typed myself, in psychedelic trance at 145 BPM in F minor. Instrumental only, no vocals.");
      d.rebuild();
    }
    expect(f.calls.some((c) => c.name === "estimate")).toBe(true);
    expect(f.spent()).toEqual([]);
    expect(f.calls.some((c) => c.name === "follow")).toBe(false);
    expect(d.getState().phase).toBe("idle");
  });
  it("a press before the price is known, with an error in the prompt, with nothing picked, or with a model change pending does not post either", async () => {
    const f = fake();
    const d = createDesigner(f.api, ctx);
    await d.init();
    d.press();
    d.pick("pad");
    d.press(); // no price yet
    await d.refreshEstimate();
    d.editPrompt("sounds like Radiohead");
    d.press(); // a lint error
    d.rebuild();
    d.setModel(PRO.id);
    d.press(); // the price for the new model is not in yet
    d.confirm(); // nothing was asked to be confirmed
    expect(f.spent()).toEqual([]);
    expect(d.getState().confirming).toBe(false);
  });
  it("a press below the confirm limit generates once, with the prompt and model shown, `confirmed` set by that press, and follows the job", async () => {
    const f = fake();
    const d = createDesigner(f.api, ctx);
    await d.init();
    d.pick("abstract");
    await d.refreshEstimate();
    const shown = viewOf(d.getState(), ctx())!;
    expect(shown.canGenerate).toBe(true);
    d.press();
    await Promise.resolve();
    await Promise.resolve();
    expect(f.spent()).toHaveLength(1);
    expect(f.spent()[0]!.arg).toMatchObject({ model: CLIP.id, takes: 1, prompt: shown.prompt, confirmed: true });
    expect(f.calls.some((c) => c.name === "follow")).toBe(true);
    expect(d.getState().phase).toBe("running");
    d.press(); // a second press while it runs does nothing
    await Promise.resolve();
    expect(f.spent()).toHaveLength(1);
  });
  it("above the confirm limit the press only asks; cancelling asks nothing more; only the confirmation posts", async () => {
    const f = fake({ calls: 1, usd: 0.08, needsConfirm: true, leftToday: 0.5 });
    const d = createDesigner(f.api, ctx);
    await d.init();
    d.pick("lead");
    d.setModel(PRO.id);
    await d.refreshEstimate();
    d.press();
    expect(d.getState().confirming).toBe(true);
    expect(f.spent()).toEqual([]);
    d.cancelConfirm();
    expect(d.getState().confirming).toBe(false);
    d.confirm(); // after a cancel there is nothing to confirm
    expect(f.spent()).toEqual([]);
    d.press();
    expect(f.spent()).toEqual([]);
    d.confirm();
    await Promise.resolve();
    await Promise.resolve();
    expect(f.spent()).toHaveLength(1);
    expect(f.spent()[0]!.arg).toMatchObject({ model: PRO.id, confirmed: true });
    expect(d.getState().confirming).toBe(false);
  });
  it("takes arrive as results with their measured values, and an error ends the run with its sentence", async () => {
    const f = fake();
    const d = createDesigner(f.api, ctx);
    await d.init();
    d.pick("pad");
    await d.refreshEstimate();
    d.press();
    await Promise.resolve();
    await Promise.resolve();
    const asset = { id: "a1", title: "Pad", bpm: 70.2, key: "A minor", loudness: -14.25, duration: 24, model: CLIP.id, prompt: "p" } as unknown as Asset;
    f.events[0]!({ type: "start" });
    f.events[0]!({ type: "take", take: 1, asset });
    f.events[0]!({ type: "done" });
    expect(d.getState().results.map((a) => a.id)).toEqual(["a1"]);
    expect(d.getState().phase).toBe("done");
    const g = fake();
    const e = createDesigner(g.api, ctx);
    await e.init();
    e.pick("pad");
    await e.refreshEstimate();
    e.press();
    await Promise.resolve();
    await Promise.resolve();
    g.events[0]!({ type: "error", message: "Blocked by the filter." });
    g.events[0]!({ type: "done" });
    expect(e.getState()).toMatchObject({ phase: "error", error: "Blocked by the filter." });
  });
  it("the page's view says why Generate is off, and on turns to a price on the button's model", async () => {
    const d = createDesigner(fake().api, ctx);
    await d.init();
    expect(viewOf(d.getState(), ctx())).toBeUndefined();
    d.pick("riser");
    expect(viewOf(d.getState(), ctx())!.why).toBe("Waiting for the price.");
    d.editPrompt("sounds like Radiohead");
    await d.refreshEstimate();
    expect(viewOf(d.getState(), ctx())!.why).toBe("Fix the error in the prompt first.");
    d.editPrompt("   ");
    expect(viewOf(d.getState(), ctx())!.why).toMatch(/error|empty/);
    d.rebuild();
    expect(viewOf(d.getState(), ctx())!.canGenerate).toBe(true);
    expect(viewOf(d.getState(), ctx())!.lengthNote).toMatch(/always makes 30 s/);
  });
});

describe("the song's context and the measured facts", () => {
  it("takes the song's tempo and key", () => {
    expect(ctx()).toEqual({ bpm: 145 });
    const keyed = applyEnvelope(t, { baseRevision: t.revision, idempotencyKey: "ctx-key-0001", commands: [{ op: "set", field: "key", value: { tonic: "F", mode: "minor" } }] }).song;
    expect(contextOf(keyed)).toEqual({ bpm: 145, key: "F minor" });
    const d = createDesigner(fake().api, () => contextOf(keyed));
    d.pick("lead");
    expect(d.getState().answers).toMatchObject({ bpm: 145, key: "F minor" });
  });
  it("shows the DSP's tempo, key and loudness, and says when one is missing", () => {
    expect(measuredLine({ bpm: 145.24, key: "F minor", loudness: -14.2 })).toBe("Measured: 145.2 BPM · F minor · −14.2 LUFS");
    expect(measuredLine({ bpm: null, key: null, loudness: null })).toBe("Measured: tempo not measured · key not measured · loudness not measured");
    expect(MEASURED_NOTE).toMatch(/not from the model/);
  });
});

describe("the result's keys", () => {
  const asset = { id: "take1", title: "Glassy sequence", model: CLIP.id, duration: 12.4 };
  it("Use as audio track is ONE envelope: a channel, an audio pattern of the take's length in beats, its own lane and a block at the start; undo takes it all back", () => {
    const s = createSynthStore(t);
    const before = s.getState().song;
    expect(s.getState().edit("Add audio track", audioTrackCommands(before, asset))).toBe(true);
    const after = s.getState();
    expect(after.undoStack).toHaveLength(1);
    const ch = after.song.channels.find((c) => c.id === "lyria1")!;
    expect(ch).toMatchObject({ kind: "audio", name: "Glassy sequence" });
    const pat = after.song.patterns.find((p) => p.id === "take1")!;
    expect(pat).toMatchObject({ kind: "audio", channel: "lyria1", asset: { id: "take1", provider: "lyria" } });
    expect(pat.lengthBeats).toBeCloseTo((12.4 * 145) / 60, 2);
    expect(after.song.lanes.find((l) => l.id === "A1")!.blocks).toMatchObject([{ pattern: "take1", start: 0 }]);
    // A second take gets its own ids.
    const again = audioTrackCommands(after.song, { ...asset, id: "take2" });
    expect(again.map((c) => ("item" in c ? (c.item as { id: string }).id : ""))).toEqual(["lyria2", "take2", "A2", "bk2"]);
    after.undo();
    expect(JSON.stringify(s.getState().song.channels)).toBe(JSON.stringify(before.channels));
    expect(s.getState().song.patterns.some((p) => p.id === "take1")).toBe(false);
  });
  it("the take plays at its own speed by default; with Fit to the song's tempo and a measured tempo the pattern stretches tape-style from the take's tempo", () => {
    const s = createSynthStore(t);
    const plain = audioTrackCommands(t, { ...asset, bpm: 101.3 });
    const p0 = plain.find((c) => c.op === "add" && c.coll === "patterns") as unknown as { item: { stretch?: unknown; lengthBeats: number } };
    expect(p0.item.stretch).toBeUndefined();
    const conformed = audioTrackCommands(t, { ...asset, bpm: 101.3 }, undefined, { conform: true });
    const p1 = conformed.find((c) => c.op === "add" && c.coll === "patterns") as unknown as { item: { stretch: { sourceBpm: number; semitones: number }; lengthBeats: number } };
    expect(p1.item.stretch).toEqual({ sourceBpm: 101.3, semitones: 0 });
    expect(p1.item.lengthBeats).toBeCloseTo((12.4 * 101.3) / 60, 2);
    expect(s.getState().edit("conform", conformed)).toBe(true);
    // No measured tempo, nothing to conform from.
    const none = audioTrackCommands(t, { ...asset, bpm: null }, undefined, { conform: true }).find((c) => c.op === "add" && c.coll === "patterns") as unknown as { item: { stretch?: unknown } };
    expect(none.item.stretch).toBeUndefined();
    expect(STRETCH_NOTE).toMatch(/^Tape-style stretch/);
  });
  it("the song holds at most 16 audio takes; a take already in the song can be added again", () => {
    let song = t;
    for (let i = 0; i < MAX_AUDIO_TAKES; i++) song = applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: `cap-key-${i}-${Math.random().toString(36).slice(2, 10)}`, commands: audioTrackCommands(song, { ...asset, id: `t${i}` }) }).song;
    expect(audioTrackProblem(song, "another")).toMatch(/already holds 16 audio takes/);
    expect(audioTrackProblem(song, "another")).toMatch(/11 MB/);
    expect(audioTrackProblem(song, "t3")).toBeUndefined();
    expect(audioTrackProblem(t, "x")).toBeUndefined();
  });
  it("Save as Sound is a Sample Synth Sound with the take as its sample and the detected root (a guess is marked)", () => {
    const d = takeSoundDraft({ name: " Glassy ", sample: { id: "wav1", licence: "yours" }, root: { midi: 57, confidence: 0.4, pitched: false }, type: "abstract" });
    const s = Sound.parse({ ...d, id: "user-x", origin: "user", created: "now" });
    expect(s).toMatchObject({ name: "Glassy", module: { id: "samplesynth" }, tags: ["lyria", "abstract"] });
    expect(s.data).toMatchObject({ sample: { id: "wav1", provider: "lyria", licence: "yours" }, root: 57, rootConfidence: 0.4, pitched: false, loop: "off" });
    expect(takeSoundDraft({ name: "  ", sample: { id: "w" }, root: { midi: 999, confidence: 1, pitched: true } }).data).toMatchObject({ root: 127 });
    expect(takeSoundDraft({ name: "  ", sample: { id: "w" }, root: { midi: 1, confidence: 1, pitched: true } }).name).toBe("Lyria take");
  });
});

describe("the designer as markup", () => {
  const html = (seed: Parameters<typeof createDesigner>[2]) => renderToStaticMarkup(<DesignerContent store={createDesigner(fake().api, ctx, seed)} />);
  const tag = (m: string, ctl: string) => {
    const at = m.indexOf(`data-ctl="${ctl}"`);
    if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
    return m.slice(m.lastIndexOf("<", at), m.indexOf(">", at) + 1);
  };
  it("opens on the four sound types, in order, with what each is", () => {
    const m = html({});
    const at = SOUND_TYPES.map((x) => m.indexOf(`data-ctl="designer.type.${x.id}"`));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(m).toContain("Abstract sequence for the Forge");
    expect(m).toContain("Nothing is spent until you press Generate");
    expect(m).not.toContain("designer.generate");
  });
  it("after a type: its questions as chip rows with examples, the prompt, the checks, the model, the price on the Generate key", () => {
    const m = html({ type: "abstract", answers: defaultAnswers("abstract"), models: [CLIP, PRO], model: CLIP.id, estimate: { calls: 1, usd: 0.04, needsConfirm: false, leftToday: 0.96 } });
    for (const q of soundType("abstract").questions) expect(m).toContain(`data-ctl="designer.q.${q.id}"`);
    expect(tag(m, "designer.q.family.glassy")).toContain('aria-pressed="true"');
    expect(tag(m, "designer.q.family.metallic")).toContain('aria-pressed="false"');
    expect(m).toContain("vocal-like");
    expect(tag(m, "designer.q.length.input")).toContain('type="number"');
    expect(m).toMatch(/<textarea[^>]*data-ctl="designer.prompt"[^>]*>[^<]*Glassy bell-like harmonics/);
    expect(m).not.toMatch(/\d+ BPM/);
    expect(m).toContain("No problems found");
    expect(tag(m, "designer.model.lyria-3-clip-preview")).toContain('aria-pressed="true"');
    expect(m).toMatch(/data-ctl="designer.price"[^>]*>Price: \$0\.04 · left today: \$0\.96/);
    expect(m).toMatch(/data-ctl="designer.generate"[^>]*><span class="cs-key__label">Generate · \$0\.04<\/span>/);
    expect(tag(m, "designer.generate")).not.toContain("disabled");
    expect(tag(m, "designer.rebuild")).toContain("disabled");
    expect(m).toContain("always makes 30 s");
    expect(m).toContain("Nothing is spent until you press Generate.");
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("Generate is off, and says why, while the price is unknown or the prompt has an error; an edit shows as edited", () => {
    const off = html({ type: "pad", answers: defaultAnswers("pad"), models: [CLIP], model: CLIP.id });
    expect(tag(off, "designer.generate")).toContain("disabled");
    expect(off).toMatch(/data-ctl="designer.why"[^>]*>Waiting for the price/);
    const bad = html({ type: "pad", answers: defaultAnswers("pad"), models: [CLIP], model: CLIP.id, estimate: { calls: 1, usd: 0.04, needsConfirm: false, leftToday: 1 }, edited: "sounds like Radiohead" });
    expect(tag(bad, "designer.generate")).toContain("disabled");
    expect(bad).toContain("Error: ");
    expect(bad).toContain("edited");
    expect(tag(bad, "designer.rebuild")).not.toContain("disabled");
    const noPrice = html({ type: "pad", answers: defaultAnswers("pad"), models: [CLIP], model: CLIP.id, estimateError: "offline" });
    expect(noPrice).toContain("The price could not be read (offline)");
  });
  it("above the confirm limit the price line says so; the confirm sheet is not open until asked", () => {
    const m = html({ type: "lead", answers: defaultAnswers("lead"), models: [PRO], model: PRO.id, estimate: { calls: 1, usd: 0.08, needsConfirm: true, leftToday: 0.3 } });
    expect(m).toContain("above your confirm limit, so you will be asked");
    expect(m).not.toContain("designer.confirm");
  });
  it("a result card shows the audio, the measured line with its note, the prompt used, and the four keys with the audio-player chip", () => {
    const asset = { id: "a1", title: "Pad take", bpm: 70.2, key: "A minor", loudness: -14.25, duration: 24.1, model: CLIP.id, prompt: "Ambient psychedelic pad in A minor." } as unknown as Asset;
    const m = html({ type: "pad", answers: defaultAnswers("pad"), models: [CLIP], model: CLIP.id, results: [asset], phase: "done" });
    expect(tag(m, "designer.result.a1.audio")).toContain("<audio");
    expect(m).toMatch(/data-ctl="designer.result.a1.measured"[^>]*>Measured: 70\.2 BPM · A minor · −14\.3 LUFS/);
    expect(m).toContain("not from the model");
    expect(m).toContain("Prompt used: Ambient psychedelic pad in A minor.");
    for (const k of ["track", "forge", "sound", "export.mp3", "export.wav"]) expect(tag(m, `designer.result.a1.${k}`)).toContain("<button");
    expect(m).not.toContain("audio player lands");
    expect(tag(m, "designer.result.a1.conform")).toContain("aria-pressed");
  });
});

// Keep the imported command type in use: the envelope helper above builds plain commands.
void (null as unknown as Command);

describe("the engine decodes WAV only", () => {
  const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
  const bytes = () => Promise.resolve(new Response(new Uint8Array([82, 73, 70, 70]), { status: 200 }));
  it("a library take is converted on the server first, and the copy's audio is what the transport gets; a kit sound is fetched as it is", async () => {
    const urls: string[] = [];
    const fetcher = (url: string, init?: RequestInit) => {
      urls.push(`${init?.method ?? "GET"} ${url}`);
      return url.endsWith("/wav") ? reply({ asset: { id: "wavcopy" } }) : bytes();
    };
    expect(await resolveSampleWav("take7", fetcher)).toEqual(new Uint8Array([82, 73, 70, 70]));
    expect(urls).toEqual(["POST /api/samples/take7/wav", "GET /api/assets/wavcopy/audio"]);
    urls.length = 0;
    expect(await resolveSampleWav("kit:psy-starter/zap", fetcher)).toBeDefined();
    expect(urls).toEqual(["GET /kits/psy-starter/zap.wav"]);
  });
  it("a take that cannot be converted is marked missing, so its region says so instead of being silently silent", async () => {
    expect(await resolveSampleWav("broken", () => reply({ error: "no" }, 415))).toBeUndefined();
    expect(useSamples.getState().missing).toContain("broken");
    expect(await resolveSampleWav("offline", () => Promise.reject(new Error("offline")))).toBeUndefined();
    expect(useSamples.getState().missing).toContain("offline");
  });
});
