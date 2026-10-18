// The Export sheet: its request body, its working / done / failed states, and the client's use of the server's own error words.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { exportBody, exportProblem, formatBytes, loadLoudnessChoice, reportLines, runExport, saveLoudnessChoice, StaleExportError, type ExportFetch, type ExportOptions, type ExportReply } from "./exportApi.ts";
import { ExportView, waitForExportSave } from "./parts/ExportSheet.tsx";
import { createSynthStore } from "./store.ts";
import { psyTemplate } from "./template.ts";

const html = (n: React.ReactElement) => renderToStaticMarkup(n);
const base: ExportOptions = { wav: true, mp3: false, stems: false, midi: false, tailSeconds: 2 };
const view = (status: Parameters<typeof ExportView>[0]["status"], options = base, unsaved = false) => html(<ExportView options={options} status={status} unsaved={unsaved} onChange={() => undefined} onExport={() => undefined} />);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
const doneJob = { id: "job-test", kind: "export", songId: "song-1", revision: 0, status: "done", progress: 1, createdAt: "t", files: [], options: {} };
const reply: ExportReply = { seconds: 12.5, peakDb: -3, truePeakDb: -2.5, warnings: ["The mix clips."], files: [{ kind: "wav", name: "song.wav", bytes: 2_500_000, url: "/api/songs/s1/export/file?path=song.wav" }] };

describe("export options", () => {
  it("sends only the formats that are on, the bars typed, and the tail", () => {
    expect(exportBody(base)).toEqual({ wav: true, tailSeconds: 2 });
    expect(exportBody({ ...base, revision: 7 })).toEqual({ wav: true, tailSeconds: 2, revision: 7 });
    expect(exportBody({ ...base, wav: false, mp3: true, midi: true, fromBar: 3, toBar: 9, tailSeconds: 0 })).toEqual({ mp3: true, midi: true, fromBar: 3, toBar: 9, tailSeconds: 0 });
  });
  it("names the problems before anything is sent", () => {
    expect(exportProblem({ ...base, wav: false })).toMatch(/at least one/);
    expect(exportProblem({ ...base, fromBar: 5, toBar: 2 })).toMatch(/before/);
    expect(exportProblem(base)).toBeUndefined();
    expect(formatBytes(2_500_000)).toBe("2.4 MB");
  });
});

describe("export format and report", () => {
  it("sends the bit depth and rate only when they differ from 24 bit / 48 kHz", () => {
    expect(exportBody({ ...base, format: "s24", sampleRate: 48000 })).toEqual({ wav: true, tailSeconds: 2 });
    expect(exportBody({ ...base, format: "f32", sampleRate: 44100 })).toEqual({ wav: true, tailSeconds: 2, format: "f32", sampleRate: 44100 });
  });
  it("reads the release report file beside the export into the reply", async () => {
    const report = { integratedLufs: -12, truePeakDb: -0.5, loudnessRange: 6, targets: { lufs: -14, truePeakDb: -1 }, lufsOverTarget: 2, truePeakOk: false };
    const job = { ...doneJob, files: [{ name: "s.wav", bytes: 5 }, { name: "s.release-report.json", bytes: 9 }] };
    const fetchImpl = vi.fn<ExportFetch>(async (url) => ({ ok: true, status: 200, json: async () => (url.includes("release-report") ? report : job) }));
    expect((await runExport("song-1", base, fetchImpl)).report).toEqual(report);
  });
  it("shows the report beside the files with the targets, and silence as silent", () => {
    const report = { integratedLufs: -12, truePeakDb: -0.5, loudnessRange: 6, targets: { lufs: -14, truePeakDb: -1 }, lufsOverTarget: 2, truePeakOk: false };
    const m = view({ kind: "done", reply: { ...reply, report } });
    expect(m).toContain("-12.0 LUFS");
    expect(m).toContain("streaming target -14 LUFS, 2.0 LU louder");
    expect(m).toContain("ceiling -1 dBTP");
    expect(reportLines({ ...report, integratedLufs: null, truePeakDb: null, lufsOverTarget: null, truePeakOk: null }).map((l) => l.value)).toEqual(["silent", "silent", "6.0 LU"]);
    expect(view({ kind: "done", reply })).not.toContain("Release report");
  });
  it("offers the bit depths and rates only while WAV is on", () => {
    expect(view({ kind: "idle" })).toContain("export.bits.f32");
    expect(view({ kind: "idle" }, { ...base, wav: false, mp3: true })).not.toContain("export.bits.f32");
  });
});

describe("loudness profiles", () => {
  it("streaming sends nothing extra; club sends its id; custom sends its numbers", () => {
    expect(exportBody({ ...base, profile: "streaming" })).toEqual({ wav: true, tailSeconds: 2 });
    expect(exportBody({ ...base, profile: "club" })).toEqual({ wav: true, tailSeconds: 2, target: "club" });
    expect(exportBody({ ...base, profile: "custom", customTarget: { lufs: -10, truePeakDb: -1 } })).toEqual({ wav: true, tailSeconds: 2, target: { lufs: -10, truePeakDb: -1 } });
  });
  it("refuses a custom target outside the bounds before anything is sent", () => {
    expect(exportProblem({ ...base, profile: "custom", customTarget: { lufs: -2, truePeakDb: -1 } })).toMatch(/-24 and -4 LUFS/);
    expect(exportProblem({ ...base, profile: "custom", customTarget: { lufs: -10, truePeakDb: 0.5 } })).toMatch(/-3 and 0 dBTP/);
    expect(exportProblem({ ...base, profile: "custom", customTarget: { lufs: -10, truePeakDb: -1 } })).toBeUndefined();
  });
  it("the sheet offers the picker, notes that club is to be confirmed by ear, and shows the custom fields only for custom", () => {
    const m = view({ kind: "idle" });
    expect(m).toContain("export.profile.club");
    expect(m).not.toContain("export.custom.lufs");
    expect(view({ kind: "idle" }, { ...base, profile: "club" })).toContain("confirm by ear");
    expect(view({ kind: "idle" }, { ...base, profile: "custom", customTarget: { lufs: -10, truePeakDb: -1 } })).toContain("export.custom.lufs");
  });
  it("the report names the profile and measures against it, never judging", () => {
    const report = { profile: "club" as const, integratedLufs: -6.8, truePeakDb: -0.8, loudnessRange: 5, targets: { lufs: -8, truePeakDb: -0.5 }, lufsOverTarget: 1.2, truePeakOk: true };
    const m = view({ kind: "done", reply: { ...reply, report } });
    expect(m).toContain("club target -8 LUFS, 1.2 LU louder");
    expect(m).not.toMatch(/too loud/);
  });
  it("remembers the last choice, and survives storage that throws", () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(loadLoudnessChoice(storage).profile).toBe("streaming");
    saveLoudnessChoice({ profile: "custom", customTarget: { lufs: -9, truePeakDb: -0.5 } }, storage);
    expect(loadLoudnessChoice(storage)).toEqual({ profile: "custom", customTarget: { lufs: -9, truePeakDb: -0.5 } });
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(loadLoudnessChoice(broken).profile).toBe("streaming");
    expect(() => saveLoudnessChoice({ profile: "club" }, broken)).not.toThrow();
  });
});

describe("the client", () => {
  it("posts to the song's export route and returns the reply", async () => {
    const fetchImpl = vi.fn<ExportFetch>(async () => ({ ok: true, status: 200, json: async () => doneJob }));
    expect((await runExport("song-1", base, fetchImpl)).files).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledWith("/api/songs/song-1/export", expect.objectContaining({ method: "POST", body: JSON.stringify({ wav: true, tailSeconds: 2 }) }));
  });
  it("throws the server's own words, or says it could not be reached", async () => {
    await expect(runExport("s", base, async () => ({ ok: false, status: 500, json: async () => ({ error: "ffmpeg fell over" }) }))).rejects.toThrow("ffmpeg fell over");
    await expect(runExport("s", base, async () => { throw new Error("offline"); })).rejects.toThrow(/could not be reached: offline/);
    await expect(runExport("s", { ...base, wav: false }, vi.fn())).rejects.toThrow(/at least one/);
  });
  it("explains a revision conflict and preserves its type for the retry action", async () => {
    await expect(runExport("s", { ...base, revision: 3 }, async () => ({ ok: false, status: 409, json: async () => ({ error: "stale", saved: 4, sent: 3 }) }))).rejects.toBeInstanceOf(StaleExportError);
    expect(view({ kind: "failed", message: new StaleExportError().message, stale: true })).toContain("Save, then export");
  });
});

describe("save before export", () => {
  function setup() {
    const store = createSynthStore(psyTemplate());
    store.getState().loadSong(store.getState().song, { sync: "server" });
    store.getState().edit("Rename", [{ op: "set", field: "title", value: "Latest title" }]);
    return store;
  }
  it("waits for queued edits to be acknowledged and sends that revision", async () => {
    const store = setup();
    const fetchImpl = vi.fn<ExportFetch>(async () => ({ ok: true, status: 200, json: async () => doneJob }));
    const exportAfterSave = waitForExportSave(store.getState().song.id, store).then((revision) => runExport(store.getState().song.id, { ...base, revision }, fetchImpl));
    await Promise.resolve();
    expect(fetchImpl).not.toHaveBeenCalled();
    store.getState().edit("Rename again", [{ op: "set", field: "title", value: "Even newer title" }]);
    const [first, second] = store.getState().pending;
    store.getState().acknowledge(first!.idempotencyKey, 1);
    await Promise.resolve();
    expect(fetchImpl).not.toHaveBeenCalled();
    store.getState().acknowledge(second!.idempotencyKey, 2);
    await exportAfterSave;
    expect(JSON.parse(fetchImpl.mock.calls[0]![1].body!).revision).toBe(2);
  });
  it("refuses an offline song or a failed save", async () => {
    const store = createSynthStore(psyTemplate());
    await expect(waitForExportSave(store.getState().song.id, store)).rejects.toThrow(/Reconnect/);
    const failed = setup();
    const waiting = waitForExportSave(failed.getState().song.id, failed);
    failed.getState().setSaving(false, true);
    await expect(waiting).rejects.toThrow(/could not be saved/);
  });
  it("offers save, then export while edits are unsaved, and locks controls while saving", () => {
    expect(view({ kind: "idle" }, base, true)).toContain("Save, then export");
    expect(tagOf(view({ kind: "saving" }), "export.go")).toContain("disabled");
  });
  it("stops if sync replaces the song after a conflict instead of acknowledging the edit", async () => {
    const store = setup();
    const waiting = waitForExportSave(store.getState().song.id, store);
    store.getState().loadSong({ ...store.getState().song, revision: 3, title: "Changed elsewhere" }, { sync: "server" });
    await expect(waiting).rejects.toThrow(/changed while saving/);
  });
});

describe("the sheet", () => {
  it("shows the formats as toggles and the Export key ready", () => {
    const m = view({ kind: "idle" });
    expect(tagOf(m, "export.wav")).toContain('aria-pressed="true"');
    expect(tagOf(m, "export.mp3")).toContain('aria-pressed="false"');
    expect(tagOf(m, "export.go")).not.toContain("disabled");
  });
  it("blocks Export with no format chosen", () => {
    const m = view({ kind: "idle" }, { ...base, wav: false });
    expect(tagOf(m, "export.go")).toContain("disabled");
    expect(m).toContain('data-ctl="export.problem"');
  });
  it("shows a working state with the controls locked", () => {
    const m = view({ kind: "working" });
    expect(m).toContain("Rendering");
    expect(tagOf(m, "export.go")).toContain("disabled");
    expect(tagOf(m, "export.wav")).toContain("disabled");
  });
  it("lists each finished file as a download link with its size, and the warnings", () => {
    const m = view({ kind: "done", reply });
    expect(tagOf(m, "export.file")).toContain('href="/api/songs/s1/export/file?path=song.wav"');
    expect(tagOf(m, "export.file")).toContain('download="song.wav"');
    expect(m).toContain("2.4 MB");
    expect(m).toContain("The mix clips.");
  });
  it("shows a failed render's error, and a note when the song is unsaved", () => {
    expect(view({ kind: "failed", message: "ffmpeg fell over" })).toContain("ffmpeg fell over");
    expect(view({ kind: "idle" }, base, true)).toContain('data-ctl="export.unsaved"');
    expect(view({ kind: "idle" })).not.toContain("export.unsaved");
  });
});

 it("offers three explained stem modes and sends the selected mode", () => {
  for (const stemMode of ["tracks", "groups", "reference"] as const) {
    expect(exportBody({ ...base, stems: true, stemMode })).toMatchObject({ stems: true, stemMode });
    expect(view({ kind: "idle" }, { ...base, stems: true, stemMode })).toContain(`export.stemMode.${stemMode}`);
  }
  expect(view({ kind: "idle" }, { ...base, stems: true })).toContain("routing.json");
});

it("reads routing warnings and guard work from the export sidecar and displays them", async () => {
  const metadata = { seconds: 1, peakDb: -1, truePeakDb: -1, warnings: ["Lead outputs to return Reverb: summing both double-counts it."], guardReport: "the guard reduced 3 peaks, max 1.25 dB" };
  const job = { ...doneJob, files: [{ name: "s.export.json", bytes: 9 }] };
  const fetchImpl = vi.fn<ExportFetch>(async (url) => ({ ok: true, status: 200, json: async () => url.includes(".export.json") ? metadata : job }));
  const reply = await runExport("song-1", base, fetchImpl);
  expect(reply).toMatchObject(metadata);
  const m = view({ kind: "done", reply });
  expect(m).toContain("double-counts");
  expect(m).toContain(metadata.guardReport);
});
