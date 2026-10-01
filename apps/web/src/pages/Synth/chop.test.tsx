// Chop into hits in the page: the hit rows and their grouping, the plan and the one command that fills the pads (and undoes), whole kits (save and
// load round-trip), the API client with a fake fetch, and the markup of the hits panel and of the picker's new keys.
import { applyEnvelope, Song } from "@creation-studio/synth";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HIT_TYPE_NAMES as SERVER_NAMES, HIT_TYPES as SERVER_TYPES } from "../../../../../packages/edit/src/chop.ts";
import { fillKitCommand, fillPlan, groupHits, hitRows, HIT_TYPE_NAMES, HIT_TYPES, kitBodyFor, loadKitCommand, padSampleOfHit, retitle, setPadsCommand, typeLabel, type HitRow, type KitFile } from "./chopkit.ts";
import { padsOf, PAD_PARAM_NAMES, padParam, starterPads } from "./drumkit.ts";
import { DEFAULT_CHOP, HitsPanel, type HitsPanelProps } from "./parts/HitsPanel.tsx";
import { PickerView, type PickerViewProps } from "./parts/SamplePicker.tsx";
import { libraryRows, padSampleFor, userKitRows, type LibraryAsset } from "./picker.ts";
import { chopTake, deleteKit, fetchKits, saveKit, setHitType } from "./samplesApi.ts";
import { psyTemplate } from "./template.ts";

const html = (n: React.ReactElement) => renderToStaticMarkup(n);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
const has = (markup: string, ctl: string) => markup.includes(`data-ctl="${ctl}"`);

/** A library asset the way the server makes a hit. */
const hitAsset = (index: number, guess: string, over: { confidence?: number; hitType?: string; licence?: string } = {}): LibraryAsset => ({
  id: `hit${index + 1}`,
  title: `Kit 14 · hit ${index + 1} (${guess}?)`,
  mime: "audio/wav",
  kind: "derived",
  model: "chop",
  duration: 0.3 + index * 0.01,
  created: `2026-10-01T10:00:${String(index).padStart(2, "0")}Z`,
  parentId: "file1",
  meta: { chop: { index, start: index, end: index + 0.3, guess, confidence: over.confidence ?? 0.6 }, licence: over.licence ?? "unknown", ...(over.hitType === undefined ? {} : { hitType: over.hitType }) },
});
const ASSETS: LibraryAsset[] = [hitAsset(2, "snare", { confidence: 0.5 }), hitAsset(0, "kick"), hitAsset(1, "snare", { confidence: 0.8 }), hitAsset(3, "hat-closed"), hitAsset(4, "hat-open"), hitAsset(5, "cymbal", { confidence: 0.9 }), hitAsset(6, "cymbal", { confidence: 0.4 }), hitAsset(7, "perc"), hitAsset(8, "clap")];

describe("hit rows", () => {
  it("come in the file's order, keep the guess with a '?', and take the licence and parent", () => {
    const rows = hitRows(ASSETS);
    expect(rows.map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(rows[1]).toMatchObject({ id: "hit2", type: "snare", guessed: "snare", confidence: 0.8, corrected: false, licence: "unknown", parent: "file1", url: "/api/assets/hit2/audio" });
    expect(typeLabel(rows[1]!)).toBe("Snare?");
  });
  it("a corrected type replaces the guess, counts as sure, and loses the '?'", () => {
    const [r] = hitRows([hitAsset(0, "kick", { hitType: "snare" })]);
    expect(r).toMatchObject({ type: "snare", guessed: "kick", corrected: true, confidence: 1 });
    expect(typeLabel(r!)).toBe("Snare");
  });
  it("ignores assets that are not hits", () => {
    expect(hitRows([{ ...hitAsset(0, "kick"), model: "slice" }, { ...hitAsset(1, "kick"), meta: {} }])).toEqual([]);
  });
  it("groups by type in the menu's order and leaves empty groups out", () => {
    const g = groupHits(hitRows(ASSETS));
    expect(g.map((x) => x.type)).toEqual(["kick", "snare", "clap", "hat-closed", "hat-open", "cymbal", "perc"]);
    expect(g.find((x) => x.type === "snare")!.rows.map((r) => r.index)).toEqual([1, 2]);
  });
  it("retitles a corrected hit: '(kick?)' becomes '(snare)'", () => {
    expect(retitle("Kit 14 · hit 3 (kick?)", "snare")).toBe("Kit 14 · hit 3 (snare)");
    expect(retitle("Kit 14 · hit 3 (hat-open)", "perc")).toBe("Kit 14 · hit 3 (perc)");
    expect(retitle("Odd name", "kick")).toBe("Odd name (kick)");
  });
  it("the page's type names are the server's", () => {
    expect([...HIT_TYPES]).toEqual([...SERVER_TYPES]);
    expect(HIT_TYPE_NAMES).toEqual(SERVER_NAMES);
  });
});

describe("the fill plan", () => {
  const rows = hitRows(ASSETS);
  it("puts snare, clap, closed hat, open hat, two cymbals, perc and other on pads 1 to 8, the surest hit of a type first, and never places a kick", () => {
    const plan = fillPlan(rows);
    expect(plan.map((p) => p.pad)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(plan.map((p) => p.hit?.index)).toEqual([1, 8, 3, 4, 5, 6, 7, undefined]);
    expect(plan.some((p) => p.hit?.type === "kick")).toBe(false);
  });
  it("a hit the user chose beats a more confident guess", () => {
    const withChoice = hitRows([...ASSETS, hitAsset(9, "perc", { hitType: "snare" })]);
    expect(fillPlan(withChoice)[0]!.hit?.index).toBe(9);
  });
  it("a missing type leaves its pad out of the plan's command", () => {
    const only = hitRows([hitAsset(0, "kick"), hitAsset(1, "snare")]);
    const plan = fillPlan(only);
    expect(plan.filter((p) => p.hit !== undefined).map((p) => p.pad)).toEqual([1]);
    expect(plan[1]).toMatchObject({ pad: 2, slot: "Clap", hit: undefined });
  });
});

const drumSong = () => psyTemplate();
const apply = (song: Song, command: NonNullable<ReturnType<typeof fillKitCommand>>, key = "chop-key-0001") => applyEnvelope(song, { baseRevision: song.revision, idempotencyKey: key, commands: [command] });
const strip = (s: Song) => ({ ...s, revision: 0, updated: "" });

describe("Fill the kit", () => {
  it("is ONE command: the planned hits on their pads, the other pads untouched, the hats in choke group 1", () => {
    const song = drumSong();
    const rows = hitRows([hitAsset(1, "snare"), hitAsset(3, "hat-closed"), hitAsset(4, "hat-open")]);
    const cmd = fillKitCommand(song, "drums", fillPlan(rows))!;
    expect(cmd.op).toBe("update");
    const next = apply(song, cmd).song;
    const pads = padsOf(next, "drums");
    expect(pads[0]!.asset).toMatchObject({ id: "hit2", provider: "chop", licence: "unknown", parentAsset: "file1" });
    expect(pads[0]!.name).toBe("Snare (hit 2)");
    expect(pads[2]!.asset.id).toBe("hit4");
    expect(pads[3]!.asset.id).toBe("hit5");
    // pads 2, 5, 6, 7, 8 have no hit of their type: still the starter's sounds
    expect(pads[1]!.asset.id).toBe(starterPads()[1]!.asset.id);
    expect(pads[4]!.asset.id).toBe(starterPads()[4]!.asset.id);
    const params = next.channels.find((c) => c.id === "drums")!.instrument!.nodes[0]!.state.params;
    expect(params[padParam(3, "choke")]).toBe(1);
    expect(params[padParam(4, "choke")]).toBe(1);
  });
  it("undoes exactly, in one step", () => {
    const song = drumSong();
    const cmd = fillKitCommand(song, "drums", fillPlan(hitRows(ASSETS)))!;
    const r = apply(song, cmd);
    const undone = applyEnvelope(r.song, { baseRevision: r.song.revision, idempotencyKey: "chop-key-0002", commands: r.inverse });
    expect(strip(undone.song)).toEqual(strip(song));
  });
  it("is nothing when the plan is empty or the channel has no drum kit", () => {
    expect(fillKitCommand(drumSong(), "drums", fillPlan([]))).toBeUndefined();
    expect(fillKitCommand(drumSong(), "no-such", fillPlan(hitRows(ASSETS)))).toBeUndefined();
  });
  it("one hit on the chosen pad is one command too ('Use this kick on a pad')", () => {
    const song = drumSong();
    const kick = hitRows(ASSETS)[0]!;
    const cmd = setPadsCommand(song, "drums", [{ pad: 6, sample: padSampleOfHit(kick) }])!;
    const next = apply(song, cmd).song;
    expect(padsOf(next, "drums")[5]!.asset.id).toBe("hit1");
    expect(padsOf(next, "drums")[5]!.name).toBe("Kick (hit 1)");
    expect(padsOf(next, "drums")[0]!.asset.id).toBe(starterPads()[0]!.asset.id);
  });
  it("the song is still valid after a fill", () => {
    const song = drumSong();
    const next = apply(song, fillKitCommand(song, "drums", fillPlan(hitRows(ASSETS)))!).song;
    expect(Song.safeParse(next).success).toBe(true);
  });
});

describe("whole kits", () => {
  it("the pads as a kit body: sample, name and the settings the song stored, nothing else", () => {
    const song = drumSong();
    const set = setPadsCommand(song, "drums", [{ pad: 1, sample: padSampleOfHit(hitRows(ASSETS)[1]!) }], { [padParam(1, "tune")]: -2, [padParam(3, "choke")]: 1 })!;
    const withTune = apply(song, set).song;
    const body = kitBodyFor(withTune, "drums", "  My kit ")!;
    expect(body.name).toBe("My kit");
    expect(body.pads).toHaveLength(8);
    expect(body.pads[0]).toMatchObject({ pad: 1, name: "Snare (hit 2)", asset: { id: "hit2", provider: "chop" }, params: { tune: -2 } });
    expect(body.pads[2]!.params).toEqual({ choke: 1 });
    expect(body.pads[1]!.params).toBeUndefined();
  });
  it("loading a kit sets every pad and every setting in ONE command, and undoes; a pad the kit lacks goes empty and a setting it lacks goes back to its default", () => {
    const song = drumSong();
    const kit: KitFile = { id: "mine", name: "Mine", builtIn: false, licence: "per sample", pads: [{ pad: 1, name: "Boom", asset: { id: "hit7", provider: "chop", licence: "CC0-1.0" }, params: { tune: 3 } }, { pad: 4, name: "Tss", asset: { id: "hit8", provider: "chop" }, params: { choke: 1 } }] };
    const cmd = loadKitCommand(song, "drums", kit)!;
    const r = apply(song, cmd);
    const pads = padsOf(r.song, "drums");
    expect(pads.map((p) => p?.asset.id ?? null)).toEqual(["hit7", null, null, "hit8", null, null, null, null]);
    expect(pads[0]!.asset.licence).toBe("CC0-1.0");
    const params = r.song.channels.find((c) => c.id === "drums")!.instrument!.nodes[0]!.state.params;
    expect(params[padParam(1, "tune")]).toBe(3);
    expect(params[padParam(3, "choke")]).toBeUndefined(); // the starter's hat choke is not in this kit
    expect(params[padParam(4, "choke")]).toBe(1);
    for (const n of PAD_PARAM_NAMES) expect(params[padParam(2, n)]).toBeUndefined();
    const undone = applyEnvelope(r.song, { baseRevision: r.song.revision, idempotencyKey: "chop-key-0003", commands: r.inverse });
    expect(strip(undone.song)).toEqual(strip(song));
  });
  it("saving the pads and loading them again gives the same pads", () => {
    const song = drumSong();
    const body = kitBodyFor(song, "drums", "Round trip")!;
    const next = apply(song, loadKitCommand(song, "drums", body)!).song;
    expect(padsOf(next, "drums").map((p) => p?.asset.id)).toEqual(padsOf(song, "drums").map((p) => p?.asset.id));
    expect(next.channels.find((c) => c.id === "drums")!.instrument!.nodes[0]!.state.params).toMatchObject({ [padParam(3, "choke")]: 1, [padParam(4, "choke")]: 1 });
  });
  it("is nothing for a channel with no drum kit", () => {
    expect(loadKitCommand(drumSong(), "no-such", { pads: [] })).toBeUndefined();
    expect(kitBodyFor(drumSong(), "no-such", "x")).toBeUndefined();
  });
  it("a user kit's rows keep the saved reference (provider, licence), so choosing one puts the same sample on the pad", () => {
    const rows = userKitRows({ id: "mine", name: "Mine", pads: [{ name: "Boom", asset: { id: "hit7", provider: "chop", licence: "CC0-1.0" } }, { name: "Hat", asset: { id: "kit:psy-starter/hat-closed", provider: "kit" } }] });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ origin: "library", chip: "CC0-1.0", meta: "Mine · my kit", url: "/api/assets/hit7/audio" });
    expect(padSampleFor(rows[0]!)).toEqual({ asset: { id: "hit7", provider: "chop", licence: "CC0-1.0" }, name: "Boom" });
    expect(rows[1]).toMatchObject({ origin: "kit", chip: "Mine", url: "/kits/psy-starter/hat-closed.wav" });
  });
});

describe("the API client", () => {
  const fake = (answer: unknown, status = 200) => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = (url: string, init?: RequestInit) => (calls.push({ url, init }), Promise.resolve(new Response(JSON.stringify(answer), { status })));
    return { f, calls };
  };
  it("chops with a POST and the options as JSON", async () => {
    const { f, calls } = fake({ assets: [], refs: [], guesses: [], reused: false });
    await chopTake("a1", { thresholdDb: -50, minGapMs: 120 }, f);
    expect(calls[0]!.url).toBe("/api/samples/a1/chop");
    expect(calls[0]!.init).toMatchObject({ method: "POST", body: JSON.stringify({ thresholdDb: -50, minGapMs: 120 }) });
  });
  it("says what the server said when a chop fails", async () => {
    const { f } = fake({ error: "No hits found. Try a quieter threshold." }, 422);
    await expect(chopTake("a1", {}, f)).rejects.toThrow("No hits found");
  });
  it("saves a hit's corrected type with a PATCH of the title and meta.hitType", async () => {
    const { f, calls } = fake({});
    await setHitType("h1", "Kit · hit 1 (snare)", "snare", f);
    expect(calls[0]!.url).toBe("/api/assets/h1");
    expect(calls[0]!.init).toMatchObject({ method: "PATCH", body: JSON.stringify({ title: "Kit · hit 1 (snare)", meta: { hitType: "snare" } }) });
  });
  it("lists, saves and deletes kits", async () => {
    const a = fake({ kits: [] });
    await fetchKits(a.f);
    expect(a.calls[0]!.url).toBe("/api/kits");
    const b = fake({ kit: {} });
    await saveKit({ name: "X", pads: [], replace: true }, b.f);
    expect(b.calls[0]!.init).toMatchObject({ method: "POST" });
    const c = fake({ ok: true });
    await deleteKit("x y", c.f);
    expect(c.calls[0]).toMatchObject({ url: "/api/kits/x%20y", init: { method: "DELETE" } });
  });
});

describe("the hits panel", () => {
  const rows: HitRow[] = hitRows([...ASSETS, hitAsset(9, "perc", { hitType: "snare" })]);
  const base: HitsPanelProps = { pad: 3, source: "Kit 14.mp3", rows, reused: false, peaks: {}, playing: undefined, onPlay: () => undefined, onType: () => undefined, onUse: () => undefined, plan: fillPlan(rows), onFill: () => undefined, onBack: () => undefined, busy: false, settings: DEFAULT_CHOP, onSettings: () => undefined, onRechop: () => undefined, rechopping: false };
  it("groups the hits by type with their counts, the '?' on guessed groups and a row per hit", () => {
    const m = html(<HitsPanel {...base} />);
    expect(m).toContain("10 hits in Kit 14.mp3");
    expect(has(m, "picker.hits.group.kick")).toBe(true);
    expect(m).toMatch(/Kick\? \(1\)/);
    expect(m).toMatch(/Snare\? \(3\)/); // two guessed, one chosen: the group still has guesses in it
    for (let n = 1; n <= 10; n++) expect(has(m, `picker.hit.${n}`)).toBe(true);
    expect(m).toContain("Hit 3 · Snare?");
    expect(m).toContain("Hit 10 · Snare");
    expect(m).toContain("your choice");
    expect(m).toContain("guess, 80% sure");
  });
  it("the type is an editable menu of all eight types, labelled, with the guess marked", () => {
    const m = html(<HitsPanel {...base} />);
    const tag = tagOf(m, "picker.hit.type.2");
    expect(tag).toContain('aria-label="Type of hit 2"');
    expect(tag).toContain('aria-label="Type of hit 2"');
    const options = m.slice(m.indexOf('data-ctl="picker.hit.type.2"'), m.indexOf("</select>", m.indexOf('data-ctl="picker.hit.type.2"')));
    for (const t of HIT_TYPES) expect(options).toContain(`value="${t}"`);
    expect(options).toMatch(/<option value="snare" selected="">Snare\? \(guess\)/);
  });
  it("a kick says 'Use this kick on pad N', the others 'Use on pad N', and play keys are labelled", () => {
    const m = html(<HitsPanel {...base} />);
    expect(m).toMatch(/data-ctl="picker.hit.use.1"[^>]*>[^]*?Use this kick on pad 3/);
    expect(m).toMatch(/data-ctl="picker.hit.use.2"[^>]*>[^]*?Use on pad 3/);
    expect(tagOf(m, "picker.hit.play.1")).toContain('aria-label="Play hit 1, Kick?"');
  });
  it("previews what Fill will put where, says so for a type with no hit, and names the choke", () => {
    const m = html(<HitsPanel {...base} />);
    expect(m).toContain("hit 10 (Snare)"); // the chosen snare beats the guessed ones
    expect(m).toMatch(/Pad 8<\/b> Other: no other found, the pad stays as it is/);
    expect(m).toContain("choke group 1");
    expect(m).toContain("Fill the kit (7 pads)");
    expect(tagOf(m, "picker.fill.go")).not.toContain("disabled");
    expect(tagOf(html(<HitsPanel {...base} plan={fillPlan([])} />), "picker.fill.go")).toContain("disabled");
  });
  it("the chop settings are two steppers and a Chop again key", () => {
    const m = html(<HitsPanel {...base} settings={{ thresholdDb: -50, minGapMs: 120 }} />);
    expect(m).toMatch(/data-ctl="picker.chop.threshold.value"[^>]*>−50 dB/);
    expect(m).toMatch(/data-ctl="picker.chop.gap.value"[^>]*>120 ms/);
    expect(has(m, "picker.chop.again")).toBe(true);
  });
  it("says when the hits were already there, and shows an error as an alert", () => {
    expect(html(<HitsPanel {...base} reused />)).toContain("chopped before");
    expect(html(<HitsPanel {...base} error="No hits found." />)).toMatch(/role="alert"[^>]*data-ctl="picker.hits.error"[^>]*>No hits found\./);
  });
});

describe("the picker's new keys", () => {
  const long = libraryRows([
    { id: "file1", title: "Boom Bap Kit 14.mp3", mime: "audio/wav", kind: "derived", model: "upload", duration: 54, created: "2026-10-01T09:00:00Z", parentId: null, meta: {} },
    { id: "short", title: "boom.wav", mime: "audio/wav", kind: "derived", model: "upload", duration: 0.6, created: "2026-10-01T08:00:00Z", parentId: null, meta: {} },
    { id: "take", title: "Lyria take", mime: "audio/mpeg", kind: "clip", model: "lyria-3", duration: 30, created: "2026-09-30T08:00:00Z", parentId: null, meta: {} },
    hitAsset(0, "kick"),
  ]);
  const n = (id: string) => long.findIndex((r) => r.id === id) + 1;
  const base: PickerViewProps = { pad: 3, tab: "library", onTab: () => undefined, query: "", onQuery: () => undefined, rows: long, state: "ready", onRetry: () => undefined, selected: undefined, onSelect: () => undefined, playing: undefined, onPlay: () => undefined, peaks: {}, grid: "beat", onGrid: () => undefined, onSlice: () => undefined, slicing: undefined, onFile: () => undefined, uploading: false, onUse: () => undefined, onCancel: () => undefined, using: false, onChop: () => undefined };
  it("a long file and a take get 'Chop into hits'; a short sound and a hit do not", () => {
    const m = html(<PickerView {...base} />);
    expect(Object.fromEntries(["file1", "short", "take", "hit1"].map((id) => [id, has(m, `picker.chop.${n(id)}`)]))).toEqual({ file1: true, short: false, take: true, hit1: false });
  });
  it("Slice stays for the take (a loop), not for the file of one-shots, and one line says which is which", () => {
    const m = html(<PickerView {...base} />);
    expect(has(m, `picker.slice.${n("take")}`)).toBe(true);
    expect(has(m, `picker.slice.${n("file1")}`)).toBe(false);
    expect(m).toContain("Slice is for a loop on a beat grid");
    expect(m).toContain("Chop into hits is for a file of one-shots");
  });
  it("the Upload tab has the same line and the same key", () => {
    const uploads = long.filter((r) => r.origin === "upload");
    const m = html(<PickerView {...base} tab="upload" rows={uploads} />);
    expect(has(m, "picker.chop.1")).toBe(true);
    expect(has(m, "picker.chop.help")).toBe(true);
  });
  it("a chopping row is disabled and says so", () => {
    const m = html(<PickerView {...base} chopping={long[n("file1") - 1]!.key} />);
    expect(tagOf(m, `picker.chop.${n("file1")}`)).toContain("disabled");
    expect(m).toContain("Chopping…");
  });
  it("the Kit tab shows the kits, Load whole kit, and the name and Save key", () => {
    const kits = { kits: [{ id: "psy-starter", name: "Psy Starter", builtIn: true }, { id: "mine", name: "Mine", builtIn: false }], kitId: "mine", onKit: () => undefined, onLoad: () => undefined, name: "My kit", onName: () => undefined, onSave: () => undefined, saving: false, confirmReplace: false, onDelete: () => undefined, confirmDelete: false, busy: false };
    const m = html(<PickerView {...base} tab="kit" rows={[]} kits={kits} />);
    expect(tagOf(m, "picker.kit.mine")).toContain('aria-pressed="true"');
    expect(tagOf(m, "picker.kit.psy-starter")).toContain('aria-pressed="false"');
    expect(has(m, "picker.kit.load")).toBe(true);
    expect(has(m, "picker.kit.delete")).toBe(true); // a user kit can be deleted
    expect(tagOf(m, "picker.kit.save")).not.toContain("disabled");
    const builtIn = html(<PickerView {...base} tab="kit" rows={[]} kits={{ ...kits, kitId: "psy-starter" }} />);
    expect(has(builtIn, "picker.kit.delete")).toBe(false); // never the built-in one
    expect(tagOf(html(<PickerView {...base} tab="kit" rows={[]} kits={{ ...kits, name: " " }} />), "picker.kit.save")).toContain("disabled");
    expect(html(<PickerView {...base} tab="kit" rows={[]} kits={{ ...kits, confirmReplace: true }} />)).toContain("Press again to replace");
  });
  it("shows an error from a chop that failed as an alert, outside the offline banner", () => {
    expect(html(<PickerView {...base} error="No hits found." />)).toMatch(/data-ctl="picker.error"[^>]*>No hits found\./);
  });
});
