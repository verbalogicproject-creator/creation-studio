// Sample packs in the page: the calls to /api/packs (with a fake fetch), the pure parts of "Fill the kit" from a pack (one sample per pad by type, a shuffle for others,
// ONE command that undoes), and the Packs tab as markup (claims worded as claims, folders with counts, paging, the plain errors). No server, no real pack.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { padsOf, padParam, starterPads } from "./drumkit.ts";
import { PackPanelView, type PackPanelProps } from "./parts/PackPanel.tsx";
import { PickerView, type PickerViewProps } from "./parts/SamplePicker.tsx";
import {
  DEFAULT_PACK_PATH, addPack, dirLabel, groupFolders, displayName, fetchPackFiles, fetchPackMidi, packMidiUrl, fetchPacks, fillFromPackCommand, forgetPack, packFileUrl, packFillPlan, padSampleOfPack, rowFacts, sizeText, takePackFile,
  type PackFile, type PackSummary,
} from "./packs.ts";
import { TABS, libraryRows, padSampleFor, type LibraryAsset } from "./picker.ts";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const html = (n: React.ReactElement) => renderToStaticMarkup(n);
const has = (m: string, ctl: string) => m.includes(`data-ctl="${ctl}"`);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}

const file = (name: string, dir: string, type: PackFile["type"], over: Partial<PackFile> = {}): PackFile => ({ path: `${dir}/${name}`, name, dir, bytes: 4096, ext: ".wav", type, tag: dir.split("/")[0]!.toLowerCase(), claims: {}, claim: null, seconds: 0.25, ...over });
const POOLS = {
  snare: [file("@icceplugg SNARE 1.wav", "SNARES", "snare"), file("@icceplugg SNARE 2.wav", "SNARES", "snare"), file("@icceplugg SNARE 3.wav", "SNARES", "snare")],
  clap: [file("@icceplugg CLAP 1.wav", "CLAPS", "clap")],
  "hat-closed": [file("@icceplugg HAT 1.wav", "HIHATS", "hat-closed"), file("@icceplugg HAT 2.wav", "HIHATS", "hat-closed")],
  "hat-open": [file("@icceplugg OPEN 1.wav", "OPENHATS", "hat-open")],
  cymbal: [file("@icceplugg CRASH 1.wav", "CRASH", "cymbal"), file("@icceplugg CRASH 2.wav", "CRASH", "cymbal"), file("@icceplugg CRASH 3.wav", "CRASH", "cymbal")],
  perc: [file("@icceplugg PERC 1.wav", "PERCS", "perc")],
  other: [file("@icceplugg FX 1.wav", "FX", "other")],
};

describe("the calls to /api/packs", () => {
  const fake = (answer: unknown, status = 200) => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = (url: string, init?: RequestInit) => (calls.push({ url, init }), Promise.resolve(new Response(JSON.stringify(answer), { status })));
    return { f, calls };
  };
  it("lists, adds (POST with the path), forgets (DELETE) and uses (POST with the file's path)", async () => {
    const a = fake({ packs: [], roots: [] });
    await fetchPacks(a.f);
    expect(a.calls[0]!.url).toBe("/api/packs");
    const b = fake({ pack: {}, reused: false });
    await addPack("/storage/emulated/0/Download/ALI3N KIT", b.f);
    expect(b.calls[0]).toMatchObject({ url: "/api/packs", init: { method: "POST", body: JSON.stringify({ path: "/storage/emulated/0/Download/ALI3N KIT" }) } });
    const c = fake({ ok: true });
    await forgetPack("ali3n-kit-1234abcd", c.f);
    expect(c.calls[0]).toMatchObject({ url: "/api/packs/ali3n-kit-1234abcd", init: { method: "DELETE" } });
    const d = fake({ asset: {}, ref: {}, reused: false });
    await takePackFile("p1", "KICKS/@icceplugg KICK 1.wav", d.f);
    expect(d.calls[0]).toMatchObject({ url: "/api/packs/p1/use", init: { method: "POST", body: JSON.stringify({ path: "KICKS/@icceplugg KICK 1.wav" }) } });
  });
  it("asks for a page with the folder, type, words and paging in the query, and leaves empty ones out", async () => {
    const a = fake({ total: 0, offset: 0, limit: 50, files: [] });
    await fetchPackFiles("p1", { under: "808/MONO 808", q: "a#", offset: 50, limit: 50 }, a.f);
    expect(a.calls[0]!.url).toBe("/api/packs/p1/files?under=808%2FMONO+808&q=a%23&offset=50&limit=50");
    await fetchPackFiles("p1", {}, a.f);
    expect(a.calls[1]!.url).toBe("/api/packs/p1/files");
    await fetchPackFiles("p1", { type: "kick", q: "" }, a.f);
    expect(a.calls[2]!.url).toBe("/api/packs/p1/files?type=kick");
  });
  it("lists a pack's MIDI files, and says where one's bytes come from (a read)", async () => {
    const a = fake({ files: [{ path: "HAT PATTERNS/pattern 1.mid", name: "pattern 1.mid", bytes: 300 }] });
    expect((await fetchPackMidi("p1", a.f)).files).toHaveLength(1);
    expect(a.calls[0]!.url).toBe("/api/packs/p1/midi");
    expect(packMidiUrl("p1", "HAT PATTERNS/pattern 1.mid")).toBe("/api/packs/p1/midi/file?path=HAT%20PATTERNS%2Fpattern%201.mid");
  });
  it("a preview URL is a GET that only reads, with the path encoded", () => {
    expect(packFileUrl("p1", "808/MONO 808/a b.wav")).toBe("/api/packs/p1/file?path=808%2FMONO%20808%2Fa%20b.wav");
  });
  it("says what the server said in plain words, and says the server did not answer when it did not", async () => {
    await expect(addPack("/x", fake({ error: "That folder is outside the allowed places." }, 403).f)).rejects.toThrow("That folder is outside the allowed places.");
    await expect(addPack("/x", fake({ error: "No audio files found in that folder." }, 422).f)).rejects.toThrow("No audio files found in that folder.");
    await expect(fetchPacks(() => Promise.reject(new Error("network")))).rejects.toThrow("The studio server did not answer");
  });
  it("suggests the Download folder", () => {
    expect(DEFAULT_PACK_PATH).toBe("/storage/emulated/0/Download/");
  });
});

describe("what a row says", () => {
  it("drops the extension and the producer tag from a name", () => {
    expect(displayName("@icceplugg CLAP 3GP.wav")).toBe("CLAP 3GP");
    expect(displayName("@icceplugg MELODY 140 BPM A# Phrygian KYOTO.wav")).toBe("MELODY 140 BPM A# Phrygian KYOTO");
    expect(displayName("plain name.wav")).toBe("plain name");
  });
  it("shows length, size and the claim, the claim always worded as the name's", () => {
    expect(rowFacts({ seconds: 0.25, bytes: 25_000, claim: null })).toEqual(["0.25 s", "24 KB"]);
    expect(rowFacts({ seconds: 12.34, bytes: 3_400_000, claim: "name says: 140 BPM, A# Phrygian" })).toEqual(["12.3 s", "3.2 MB", "name says: 140 BPM, A# Phrygian"]);
    expect(rowFacts({ seconds: null, bytes: 10, claim: null })).toEqual(["10 B"]);
    expect(sizeText(1_048_576)).toBe("1.0 MB");
  });
  it("labels folders, the sub-folders with their parent", () => {
    expect(dirLabel("KICKS")).toBe("KICKS");
    expect(dirLabel("808/MONO 808")).toBe("808 / MONO 808");
    expect(dirLabel("")).toBe("(top of the pack)");
  });
});

describe("Fill the kit from a pack", () => {
  it("takes the first of each type for pads 1 to 8 (snare, clap, closed hat, open hat, two cymbals, perc, other)", () => {
    const plan = packFillPlan(POOLS, 0);
    expect(plan.map((i) => [i.pad, i.file?.name])).toEqual([
      [1, "@icceplugg SNARE 1.wav"], [2, "@icceplugg CLAP 1.wav"], [3, "@icceplugg HAT 1.wav"], [4, "@icceplugg OPEN 1.wav"], [5, "@icceplugg CRASH 1.wav"], [6, "@icceplugg CRASH 2.wav"], [7, "@icceplugg PERC 1.wav"], [8, "@icceplugg FX 1.wav"],
    ]);
  });
  it("never places a kick: the kick has its own track", () => {
    expect(packFillPlan({ ...POOLS, kick: [file("@icceplugg KICK 1.wav", "KICKS", "kick")] }, 0).some((i) => i.file?.type === "kick")).toBe(false);
  });
  it("shuffle picks others, deterministically, and a pool of one gives the same sample whatever the shuffle", () => {
    const a = packFillPlan(POOLS, 1), b = packFillPlan(POOLS, 1), zero = packFillPlan(POOLS, 0);
    expect(a).toEqual(b);
    expect(a[0]!.file).not.toEqual(zero[0]!.file); // three snares: another one
    expect(a[1]!.file).toEqual(zero[1]!.file); // one clap
    expect(new Set([1, 2, 3, 4].map((s) => packFillPlan(POOLS, s)[0]!.file?.name)).size).toBeGreaterThan(1);
  });
  it("the two cymbal pads never get the same sample", () => {
    for (let s = 0; s < 8; s++) {
      const p = packFillPlan(POOLS, s);
      expect(p[4]!.file?.name).not.toBe(p[5]!.file?.name);
    }
  });
  it("a missing type leaves its pad alone, and one cymbal fills pad 5 only", () => {
    const plan = packFillPlan({ snare: POOLS.snare, cymbal: [POOLS.cymbal[0]!] }, 0);
    expect(plan.filter((i) => i.file !== undefined).map((i) => i.pad)).toEqual([1, 5]);
    expect(packFillPlan({}, 0).every((i) => i.file === undefined)).toBe(true);
  });
  it("a used file becomes a pad sample with provider pack, the whole licence and a short name", () => {
    expect(padSampleOfPack(file("@icceplugg SNARE 1.wav", "SNARES", "snare"), { id: "20261001-abc", provider: "pack", licence: "pack: ALI3N KIT, terms unknown" })).toEqual({ asset: { id: "20261001-abc", provider: "pack", licence: "pack: ALI3N KIT, terms unknown" }, name: "SNARE 1" });
  });
  it("is ONE command: the used samples on their pads (the hats in choke group 1), the other pads untouched, and it undoes", () => {
    const s = createSynthStore(psyTemplate());
    const before = s.getState().song;
    const used = packFillPlan(POOLS, 0).map((i) => ({ pad: i.pad, sample: padSampleOfPack(i.file!, { id: `a${i.pad}`, provider: "pack", licence: "pack: T, terms unknown" }) })).filter((u) => [1, 3, 4].includes(u.pad));
    const cmd = fillFromPackCommand(before, "drums", used)!;
    expect(s.getState().edit("Fill the kit from a pack", [cmd])).toBe(true);
    const pads = padsOf(s.getState().song, "drums");
    expect([pads[0]!.asset.id, pads[2]!.asset.id, pads[3]!.asset.id]).toEqual(["a1", "a3", "a4"]);
    expect(pads[0]!.asset).toMatchObject({ provider: "pack", licence: "pack: T, terms unknown" });
    expect(pads[1]!.asset.id).toBe(starterPads()[1]!.asset.id); // pad 2 untouched
    const params = s.getState().song.channels.find((c) => c.id === "drums")!.instrument!.nodes[0]!.state.params;
    expect([params[padParam(3, "choke")], params[padParam(4, "choke")]]).toEqual([1, 1]);
    expect(s.getState().undoStack).toHaveLength(1);
    s.getState().undo();
    expect(padsOf(s.getState().song, "drums")[0]!.asset.id).toBe(starterPads()[0]!.asset.id);
    expect(fillFromPackCommand(before, "no-such", used)).toBeUndefined();
  });
});

describe("the Packs tab", () => {
  const pack: PackSummary = {
    id: "ali3n-kit-1234abcd", name: "ALI3N KIT", path: "/storage/emulated/0/Download/ALI3N KIT", added: "2026-10-01", files: 928, bytes: 737 * 1048576, midi: 29,
    folders: [{ dir: "808/MONO 808", files: 20, type: null, tag: "808" }, { dir: "808/STEREO 808", files: 20, type: null, tag: "808" }, { dir: "FOLEY/Doors", files: 100, type: null, tag: "foley" }, { dir: "FOLEY/Steps", files: 265, type: null, tag: "foley" }, { dir: "KICKS", files: 60, type: "kick", tag: "kicks" }],
  };
  const base: PackPanelProps = {
    pad: 3, state: "ready", packs: [pack], roots: ["/root"], packId: pack.id, onPack: () => undefined, top: undefined, onTop: () => undefined, sub: undefined, onSub: () => undefined, query: "", onQuery: () => undefined,
    page: undefined, loadingPage: false, onMore: () => undefined, playing: undefined, onPlay: () => undefined, onUse: () => undefined, onForge: () => undefined, busyPath: undefined,
    addPath: DEFAULT_PACK_PATH, onAddPath: () => undefined, onAdd: () => undefined, adding: false, onForget: () => undefined, confirmForget: false,
    plan: packFillPlan(POOLS, 0), onShuffle: () => undefined, onFill: () => undefined, filling: false, onSave: () => undefined,
  };
  const page = (n: number, total = n) => ({ total, offset: 0, limit: 50, files: Array.from({ length: n }, (_, i) => file(`@icceplugg FOLEY ${i + 1}.wav`, "FOLEY", null, { claim: i === 0 ? "name says: 140 BPM, A# Phrygian" : null, seconds: 1.5 })) });

  it("is a tab of the picker, named Packs, beside Kit, My library and Upload", () => {
    expect(TABS.map((t) => t.label)).toEqual(["Kit", "My library", "Upload", "Packs"]);
  });
  it("with no pack yet: the add row with the suggested path, a plain line, and how it works", () => {
    const m = html(<PackPanelView {...base} packs={[]} packId={undefined} plan={undefined} />);
    expect(tagOf(m, "picker.pack.path")).toContain(`value="${DEFAULT_PACK_PATH}"`);
    expect(has(m, "picker.pack.add")).toBe(true);
    expect(has(m, "picker.pack.none")).toBe(true);
    expect(m).toContain("not copied");
    expect(m).toContain("STUDIO_PACK_ROOTS");
    expect(has(m, "picker.pack.dirs")).toBe(false);
  });
  it("the add key is off while the field is empty or an add is running", () => {
    expect(tagOf(html(<PackPanelView {...base} addPath="  " />), "picker.pack.add")).toContain("disabled");
    expect(tagOf(html(<PackPanelView {...base} adding />), "picker.pack.add")).toContain("disabled");
    expect(tagOf(html(<PackPanelView {...base} />), "picker.pack.add")).not.toContain("disabled");
  });
  it("lists the pack's drum patterns with Hear and Load, and the notes that are not drum notes", () => {
    const files = [{ path: "HAT PATTERNS/pattern 1.mid", name: "pattern 1.mid", bytes: 400 }];
    const m = html(<PackPanelView {...base} midiFiles={files} midiMessage="Loaded pattern 1" midiUnmapped={["note 20 (G#0) × 1, played as perc"]} onMidiLoad={() => undefined} onMidiPreview={() => undefined} />);
    expect(m).toContain("pattern 1");
    expect(tagOf(m, "picker.pack.midi.load.1")).not.toContain("disabled");
    expect(has(m, "picker.pack.midi.hear.1")).toBe(true);
    expect(m).toContain("note 20");
    expect(has(m, "picker.pack.midi")).toBe(true);
    expect(has(html(<PackPanelView {...base} packs={[{ ...pack, midi: 0 }]} />), "picker.pack.midi")).toBe(false);
  });
  it("shows the pack's folders with their counts, and says the MIDI patterns are drum patterns to load", () => {
    const m = html(<PackPanelView {...base} />);
    expect(tagOf(m, `picker.pack.pick.${pack.id}`)).toContain('aria-pressed="true"');
    expect(m).toContain("928 samples");
    expect(m).toContain("29 MIDI patterns (drum patterns, below)");
    expect(m).toContain("808 (40)");
    expect(m).toContain("FOLEY (365)");
    expect(m).toContain("KICKS (60)");
    expect(has(m, "picker.pack.top.3")).toBe(true);
    expect(has(m, "picker.pack.top.4")).toBe(false); // five folders, three keys: grouped by top folder
    expect(has(m, "picker.pack.subs")).toBe(false); // the second row waits for a top folder
  });
  it("a top folder with sub-folders shows them as a second row with 'All of ...'; one without shows its files directly", () => {
    const m = html(<PackPanelView {...base} top="FOLEY" page={page(3, 365)} />);
    expect(tagOf(m, "picker.pack.sub.all")).toContain('aria-pressed="true"');
    expect(m).toContain("All of FOLEY (365)");
    expect(m).toContain("Doors (100)");
    expect(m).toContain("Steps (265)");
    const picked = html(<PackPanelView {...base} top="FOLEY" sub="FOLEY/Steps" page={page(3, 265)} />);
    expect(tagOf(picked, "picker.pack.sub.2")).toContain('aria-pressed="true"');
    expect(tagOf(picked, "picker.pack.sub.all")).toContain('aria-pressed="false"');
    const kicks = html(<PackPanelView {...base} top="KICKS" page={page(3, 60)} />);
    expect(has(kicks, "picker.pack.subs")).toBe(false);
    expect(has(kicks, "picker.pack.files")).toBe(true);
  });
  it("73 folders of a 17-folder pack are 17 keys, with their totals, and the sub-folder labels drop their top", () => {
    const tops = Array.from({ length: 17 }, (_, i) => `TOP${String(i + 1).padStart(2, "0")}`);
    const folders = tops.flatMap((t, i) => (i === 3 ? Array.from({ length: 50 }, (_, k) => ({ dir: `${t}/sub ${k + 1}`, files: 7, type: null, tag: "top" })) : i === 4 ? Array.from({ length: 13 }, (_, k) => ({ dir: `${t}/m ${k + 1}`, files: 3, type: null, tag: "top" })) : [{ dir: t, files: 10, type: null, tag: "top" }]));
    expect(folders.length).toBe(15 + 50 + 13);
    const g = groupFolders(folders);
    expect(g).toHaveLength(17);
    expect(g[3]).toMatchObject({ top: "TOP04", files: 350 });
    expect(g[3]!.subs).toHaveLength(50);
    expect(g[3]!.subs[0]!.label).toBe("sub 1");
    expect(g[3]!.subs[9]!.label).toBe("sub 10"); // natural order
    expect(g[0]!.subs).toEqual([]);
    expect(groupFolders([{ dir: "A/B/C", files: 2, type: null, tag: "a" }])[0]!.subs[0]!.label).toBe("B / C");
    expect(groupFolders([{ dir: "A", files: 1, type: null, tag: "a" }, { dir: "A/x", files: 2, type: null, tag: "a" }])[0]).toMatchObject({ files: 3 }); // files directly in A count in its total
  });
  it("a folder opened lists its files: name, length, size, the claim as a claim, a Use key for the pad and a Forge key", () => {
    const m = html(<PackPanelView {...base} top="FOLEY" page={page(3, 365)} />);
    expect(tagOf(m, "picker.pack.top.2")).toContain('aria-pressed="true"');
    expect(m).toMatch(/data-ctl="picker.pack.name.1"[^>]*>FOLEY 1</);
    expect(m).toMatch(/data-ctl="picker.pack.facts.1"[^>]*>1.50 s · 4 KB · name says: 140 BPM, A# Phrygian</);
    expect(m).not.toMatch(/measured|detected/i);
    expect(tagOf(m, "picker.pack.use.1")).toContain('aria-label="Use FOLEY 1 for pad 3"');
    expect(m).toContain("Use for pad 3");
    expect(has(m, "picker.pack.forge.1")).toBe(true);
    expect(tagOf(m, "picker.pack.play.1")).toContain('aria-label="Play FOLEY 1"');
  });
  it("a long folder is paged: Show more with how many are left, gone when all are shown", () => {
    expect(html(<PackPanelView {...base} top="FOLEY" page={page(50, 365)} />)).toContain("Show more (315 left)");
    expect(has(html(<PackPanelView {...base} top="FOLEY" page={page(3, 3)} />), "picker.pack.more")).toBe(false);
  });
  it("the file being copied shows Working and its keys are off; the playing one shows Stop", () => {
    const m = html(<PackPanelView {...base} top="FOLEY" page={page(2)} busyPath={page(2).files[0]!.path} playing={`pack:${page(2).files[1]!.path}`} />);
    expect(m).toContain("Working…");
    expect(tagOf(m, "picker.pack.use.1")).toContain("disabled");
    expect(tagOf(m, "picker.pack.play.2")).toContain('aria-label="Stop FOLEY 2"');
  });
  it("an empty folder or search says so, in words", () => {
    expect(html(<PackPanelView {...base} top="FOLEY" page={{ total: 0, offset: 0, limit: 50, files: [] }} />)).toContain("Nothing in this folder.");
    expect(html(<PackPanelView {...base} top="FOLEY" query="zzz" page={{ total: 0, offset: 0, limit: 50, files: [] }} />)).toContain('No samples match &quot;zzz&quot;.');
  });
  it("Fill the kit previews each pad before the press, says which types have no folder, and counts the pads", () => {
    const m = html(<PackPanelView {...base} plan={packFillPlan({ snare: POOLS.snare, "hat-closed": POOLS["hat-closed"] }, 0)} />);
    expect(m).toMatch(/Pad 1<\/b> Snare: SNARE 1</);
    expect(m).toMatch(/Pad 2<\/b> Clap: no clap folder found, the pad stays as it is/);
    expect(m).toContain("Fill the kit (2 pads)");
    expect(m).toContain("choke group 1");
    expect(m).toContain("kicks are left alone");
    expect(tagOf(html(<PackPanelView {...base} plan={packFillPlan({}, 0)} />), "picker.pack.fill.go")).toContain("disabled");
    expect(has(m, "picker.pack.shuffle")).toBe(true);
    expect(has(m, "picker.pack.save")).toBe(true);
  });
  it("Forget needs a second press and says what stays; an error is an alert; a saved kit is a status line", () => {
    expect(html(<PackPanelView {...base} confirmForget />)).toContain("Press again to forget");
    expect(tagOf(html(<PackPanelView {...base} />), "picker.pack.forget")).toContain("the folder and the samples you used stay");
    expect(html(<PackPanelView {...base} error="That folder is outside the allowed places." />)).toMatch(/role="alert"[^>]*data-ctl="picker.pack.error"[^>]*>That folder is outside the allowed places\./);
    expect(html(<PackPanelView {...base} message="Saved ALI3N KIT: 7 pads." />)).toMatch(/role="status"[^>]*data-ctl="picker.pack.message"[^>]*>Saved ALI3N KIT/);
  });
  it("the server not answering is an alert, and the packs are not listed", () => {
    const m = html(<PackPanelView {...base} state="offline" error="The studio server did not answer." packs={[]} packId={undefined} plan={undefined} />);
    expect(m).toMatch(/role="alert"[^>]*data-ctl="picker.pack.offline"/);
  });

  it("the picker shows the Packs slot instead of the list and the Use key, with only Cancel in the foot", () => {
    const rows = libraryRows([]);
    const p: PickerViewProps = { pad: 3, tab: "packs", onTab: () => undefined, query: "", onQuery: () => undefined, rows, state: "empty", onRetry: () => undefined, selected: undefined, onSelect: () => undefined, playing: undefined, onPlay: () => undefined, peaks: {}, grid: "beat", onGrid: () => undefined, onSlice: () => undefined, slicing: undefined, onFile: () => undefined, uploading: false, onUse: () => undefined, onCancel: () => undefined, using: false, packs: <span data-ctl="the.packs.slot">slot</span> };
    const m = html(<PickerView {...p} />);
    expect(has(m, "picker.tab.packs")).toBe(true);
    expect(tagOf(m, "picker.tab.packs")).toContain('aria-selected="true"');
    expect(has(m, "the.packs.slot")).toBe(true);
    expect(has(m, "picker.use")).toBe(false);
    expect(has(m, "picker.empty")).toBe(false);
    expect(has(m, "picker.hint")).toBe(false);
    expect(has(m, "picker.cancel")).toBe(true);
  });
  it("a pack sample found in My library reads Pack, is not sliceable, and keeps its provider and whole licence on a pad", () => {
    const a: LibraryAsset = { id: "20261001-pk1", title: "SNARE 1", mime: "audio/wav", kind: "derived", model: "pack", duration: 0.3, created: "2026-10-01T10:00:00Z", parentId: null, meta: { licence: "pack: ALI3N KIT, terms unknown" } };
    const [row] = libraryRows([a]);
    expect(row).toMatchObject({ chip: "Pack", sliceable: false, choppable: false, meta: "from a pack" });
    expect(padSampleFor(row!)).toEqual({ asset: { id: "20261001-pk1", provider: "pack", licence: "pack: ALI3N KIT, terms unknown" }, name: "SNARE 1" });
  });
});
