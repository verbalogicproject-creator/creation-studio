// The sample picker: rows and chips, filtering, the pad reference a row becomes, the API client with a fake
// fetch, and the sheet's markup for each state (server-side render).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import kitRaw from "../../../public/kits/psy-starter/kit.json?raw";
import { OfflineError, fetchLibrary, processSample, sliceTake, uploadSample } from "./samplesApi.ts";
import { PickerView, type PickerViewProps } from "./parts/SamplePicker.tsx";
import { filterRows, kitRows, lengthText, libraryChip, libraryRows, needsWav, padSampleFor, type KitJson, type LibraryAsset } from "./picker.ts";
import { sampleUrl } from "./samples.ts";

const asset = (over: Partial<LibraryAsset> & { id: string }): LibraryAsset => ({ title: "Take", mime: "audio/mpeg", kind: "clip", model: "lyria-3", duration: 30, created: "2026-09-29T10:00:00Z", parentId: null, meta: {}, ...over });
const html = (n: React.ReactElement) => renderToStaticMarkup(n);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}

describe("rows", () => {
  it("the kit's rows come from kit.json with its asset ids, the chip Mine and the file's URL", () => {
    const rows = kitRows(JSON.parse(kitRaw) as KitJson);
    expect(rows).toHaveLength(8);
    expect(rows[0]).toMatchObject({ id: "kit:psy-starter/snare", name: "Snare", chip: "Mine", origin: "kit", sliceable: false, url: "/kits/psy-starter/snare.wav" });
    expect(rows.map((r) => r.key)).toHaveLength(new Set(rows.map((r) => r.key)).size);
  });
  it("library rows keep audio only, newest first, and say what they are", () => {
    const rows = libraryRows([
      asset({ id: "a1", title: "Old take", created: "2026-09-01T00:00:00Z" }),
      asset({ id: "img", mime: "image/png", kind: "image" }),
      asset({ id: "a2", title: "New take", created: "2026-09-28T00:00:00Z", kind: "pro" }),
      asset({ id: "s1", title: "Take · slice 1", mime: "audio/wav", model: "slice", kind: "derived", parentId: "a2", duration: 0.4 }),
      asset({ id: "u1", title: "boom.wav", mime: "audio/wav", model: "upload", kind: "derived", duration: 1 }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["s1", "u1", "a2", "a1"]);
    expect(rows.find((r) => r.id === "img")).toBeUndefined();
    expect(rows.findIndex((r) => r.id === "a2")).toBeLessThan(rows.findIndex((r) => r.id === "a1"));
    expect(rows.find((r) => r.id === "a2")).toMatchObject({ sliceable: true, origin: "library", url: "/api/assets/a2/audio" });
    expect(rows.find((r) => r.id === "s1")).toMatchObject({ sliceable: false, parent: "a2", meta: "slice of a take" });
    expect(rows.find((r) => r.id === "u1")).toMatchObject({ origin: "upload", chip: "Yours", sliceable: false });
  });
  it("the licence chip is the recorded licence, else the model or provider; uploads are Yours", () => {
    expect(libraryChip({ model: "lyria-3", meta: {} })).toBe("lyria-3");
    expect(libraryChip({ model: "freesound", meta: { licence: "CC-BY-4.0" } })).toBe("CC-BY-4.0");
    expect(libraryChip({ model: "upload", meta: {} })).toBe("Yours");
  });
  it("leaves wavetables out: they are frames for the Wavetable synth, not pad sounds", () => {
    const rows = libraryRows([asset({ id: "t", title: "Growl table", mime: "audio/wav", meta: { kind: "wavetable" } }), asset({ id: "k", title: "Kick hit", mime: "audio/wav" })]);
    expect(rows.map((r) => r.id)).toEqual(["k"]);
  });
  it("filters by every word of the query in the name, origin words or chip", () => {
    const rows = libraryRows([asset({ id: "a", title: "Rolling bass loop" }), asset({ id: "b", title: "Kick hit", model: "upload", mime: "audio/wav" })]);
    expect(filterRows(rows, "").map((r) => r.id).sort()).toEqual(["a", "b"]);
    expect(filterRows(rows, "bass loop").map((r) => r.id)).toEqual(["a"]);
    expect(filterRows(rows, "KICK yours").map((r) => r.id)).toEqual(["b"]);
    expect(filterRows(rows, "nothing")).toEqual([]);
  });
  it("formats lengths", () => {
    expect(lengthText(0.26)).toBe("0.26 s");
    expect(lengthText(12.44)).toBe("12.4 s");
    expect(lengthText(65)).toBe("1:05");
    expect(lengthText(undefined)).toBe("—");
  });
  it("kit ids and library ids get their URLs", () => {
    expect(sampleUrl("kit:psy-starter/hat-open")).toBe("/kits/psy-starter/hat-open.wav");
    expect(sampleUrl("20260930-abcd1234")).toBe("/api/assets/20260930-abcd1234/audio");
  });
});

describe("what a chosen row becomes on the pad", () => {
  const rows = libraryRows([asset({ id: "take1", title: "Take", model: "lyria-3" }), asset({ id: "s1", title: "Take · slice 2", mime: "audio/wav", model: "slice", kind: "derived", parentId: "take1" }), asset({ id: "u1", title: "boom.wav", mime: "audio/wav", model: "upload", kind: "derived" })]);
  const byId = (id: string) => rows.find((r) => r.id === id)!;
  it("a kit sound keeps its kit reference; an upload is yours; a slice remembers its take", () => {
    expect(padSampleFor(kitRows(JSON.parse(kitRaw) as KitJson)[2]!)).toEqual({ asset: { id: "kit:psy-starter/hat-closed", provider: "kit", licence: "LicenseRef-Creation-Studio-Original" }, name: "Closed hat" });
    expect(padSampleFor(byId("u1"))).toEqual({ asset: { id: "u1", provider: "upload", licence: "yours" }, name: "boom.wav" });
    expect(padSampleFor(byId("s1"))).toMatchObject({ asset: { id: "s1", provider: "slice", parentAsset: "take1" } });
  });
  it("a take that is not WAV is converted first, and the pad points at the copy with the take as its parent", () => {
    expect(needsWav(byId("take1"))).toBe(true);
    expect(needsWav(byId("u1"))).toBe(false);
    expect(needsWav(kitRows(JSON.parse(kitRaw) as KitJson)[0]!)).toBe(false);
    expect(padSampleFor(byId("take1"), { id: "copy1" })).toMatchObject({ asset: { id: "copy1", provider: "library", parentAsset: "take1" }, name: "Take" });
  });
});

describe("the API client", () => {
  const ok = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  it("uploads the raw bytes with the content type and the encoded file name", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const made = await uploadSample(new Blob(["abc"], { type: "audio/wav" }), "my boom.wav", async (url, init) => {
      seen = { url, init: init! };
      return new Response(JSON.stringify({ asset: { id: "u1" }, ref: { id: "u1", provider: "upload" } }), { status: 201 });
    });
    expect(made.ref.id).toBe("u1");
    expect(seen!.url).toBe("/api/samples/upload");
    expect(seen!.init.method).toBe("POST");
    expect(seen!.init.headers).toEqual({ "content-type": "audio/wav", "x-filename": "my%20boom.wav" });
  });
  it("slices with the grid and a limit, and searches the library", async () => {
    let body = "";
    await sliceTake("t1", "1/16", 8, async (url, init) => {
      expect(url).toBe("/api/samples/t1/slices");
      body = String(init!.body);
      return new Response(JSON.stringify({ bpm: 145, assets: [], refs: [] }));
    });
    expect(JSON.parse(body)).toEqual({ grid: "1/16", max: 8 });
    let asked = "";
    await fetchLibrary("bass loop", async (url) => ((asked = url), new Response("[]")));
    expect(asked).toBe("/api/assets?limit=200&q=bass%20loop");
  });
  it("says what the server said when it refuses, and offline when it does not answer", async () => {
    await expect(processSample("x", [], false, ok({ error: "There is no sound x." }, 404))).rejects.toThrow("There is no sound x.");
    const err = await fetchLibrary("", async () => {
      throw new TypeError("fetch failed");
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(OfflineError);
    expect((err as Error).message).toMatch(/did not answer/);
  });
});

describe("the picker sheet", () => {
  const rows = libraryRows([asset({ id: "t1", title: "Groove take" })]);
  const base: PickerViewProps = { pad: 3, tab: "library", onTab: () => undefined, query: "", onQuery: () => undefined, rows, state: "ready", onRetry: () => undefined, selected: undefined, onSelect: () => undefined, playing: undefined, onPlay: () => undefined, peaks: {}, grid: "beat", onGrid: () => undefined, onSlice: () => undefined, slicing: undefined, onFile: () => undefined, uploading: false, onUse: () => undefined, onCancel: () => undefined, using: false };
  it("has the tabs, with Freesound disabled and saying later", () => {
    const m = html(<PickerView {...base} />);
    for (const t of ["kit", "library", "upload"]) expect(m).toContain(`data-ctl="picker.tab.${t}"`);
    expect(tagOf(m, "picker.tab.library")).toContain('aria-selected="true"');
    expect(tagOf(m, "picker.tab.freesound")).toContain("disabled");
    expect(m).toContain("Freesound · later");
  });
  it("shows a row with play, name, length, a waveform place, a licence chip and a Slice key for a take", () => {
    const m = html(<PickerView {...base} />);
    expect(m).toContain("Groove take");
    expect(m).toContain("30.0 s");
    expect(tagOf(m, "picker.play.1")).toContain("Play Groove take");
    expect(m).toContain('data-ctl="picker.chip.1">lyria-3<');
    expect(tagOf(m, "picker.slice.1")).toContain("Slice Groove take on its beat grid");
    expect(tagOf(m, "picker.pick.1")).toContain('aria-pressed="false"');
    expect(tagOf(m, "picker.search")).toContain('type="search"');
    expect(tagOf(m, "picker.grid.beat")).toContain('aria-pressed="true"');
  });
  it("disables Use until a row is chosen and says so; a chosen row is pressed and Use names the pad", () => {
    const none = html(<PickerView {...base} />);
    expect(tagOf(none, "picker.use")).toContain("disabled");
    expect(tagOf(none, "picker.use")).toContain("Choose a sound first");
    expect(none).toContain("Use for pad 3");
    const chosen = html(<PickerView {...base} selected="lib:t1" />);
    expect(tagOf(chosen, "picker.use")).not.toContain("disabled");
    expect(tagOf(chosen, "picker.pick.1")).toContain('aria-pressed="true"');
    expect(tagOf(chosen, "picker.cancel")).toContain("<button");
  });
  it("has a state for loading, no results, and offline with a way to try again", () => {
    expect(html(<PickerView {...base} state="loading" rows={[]} />)).toContain('data-ctl="picker.loading"');
    const empty = html(<PickerView {...base} state="empty" rows={[]} query="zzz" />);
    expect(empty).toContain('data-ctl="picker.empty"');
    expect(empty).toContain("No sounds match");
    const off = html(<PickerView {...base} state="offline" rows={[]} error="The studio server did not answer." />);
    expect(tagOf(off, "picker.offline")).toContain('role="alert"');
    expect(off).toContain("Kit tab works without the server");
    expect(tagOf(off, "picker.retry")).toContain("<button");
  });
  it("the upload tab has a file input for audio", () => {
    const m = html(<PickerView {...base} tab="upload" rows={[]} state="empty" />);
    expect(tagOf(m, "picker.file")).toContain('accept="audio/*"');
    expect(m).toContain("20 MB");
    expect(m).toContain("Nothing uploaded yet.");
    expect(m).not.toContain('data-ctl="picker.search"');
  });
  it("has unique ids", () => {
    const m = html(<PickerView {...base} rows={libraryRows([asset({ id: "a" }), asset({ id: "b" })])} />);
    const ids = [...m.matchAll(/data-ctl="([^"]+)"/g)].map((x) => x[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
