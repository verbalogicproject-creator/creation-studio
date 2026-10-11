// The Export sheet: its request body, its working / done / failed states, and the client's use of the server's own error words.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { exportBody, exportProblem, formatBytes, runExport, type ExportOptions, type ExportReply } from "./exportApi.ts";
import { ExportView } from "./parts/ExportSheet.tsx";

const html = (n: React.ReactElement) => renderToStaticMarkup(n);
const base: ExportOptions = { wav: true, mp3: false, stems: false, midi: false, tailSeconds: 2 };
const view = (status: Parameters<typeof ExportView>[0]["status"], options = base, unsaved = false) => html(<ExportView options={options} status={status} unsaved={unsaved} onChange={() => undefined} onExport={() => undefined} />);
function tagOf(markup: string, ctl: string): string {
  const at = markup.indexOf(`data-ctl="${ctl}"`);
  if (at < 0) throw new Error(`no element with data-ctl="${ctl}"`);
  return markup.slice(markup.lastIndexOf("<", at), markup.indexOf(">", at) + 1);
}
const reply: ExportReply = { seconds: 12.5, peakDb: -3, truePeakDb: -2.5, warnings: ["The mix clips."], files: [{ kind: "wav", name: "song.wav", bytes: 2_500_000, url: "/api/songs/s1/export/file?path=song.wav" }] };

describe("export options", () => {
  it("sends only the formats that are on, the bars typed, and the tail", () => {
    expect(exportBody(base)).toEqual({ wav: true, tailSeconds: 2 });
    expect(exportBody({ ...base, wav: false, mp3: true, midi: true, fromBar: 3, toBar: 9, tailSeconds: 0 })).toEqual({ mp3: true, midi: true, fromBar: 3, toBar: 9, tailSeconds: 0 });
  });
  it("names the problems before anything is sent", () => {
    expect(exportProblem({ ...base, wav: false })).toMatch(/at least one/);
    expect(exportProblem({ ...base, fromBar: 5, toBar: 2 })).toMatch(/before/);
    expect(exportProblem(base)).toBeUndefined();
    expect(formatBytes(2_500_000)).toBe("2.4 MB");
  });
});

describe("the client", () => {
  it("posts to the song's export route and returns the reply", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, json: async () => reply }));
    expect(await runExport("song-1", base, fetchImpl)).toEqual(reply);
    expect(fetchImpl).toHaveBeenCalledWith("/api/songs/song-1/export", expect.objectContaining({ method: "POST", body: JSON.stringify({ wav: true, tailSeconds: 2 }) }));
  });
  it("throws the server's own words, or says it could not be reached", async () => {
    await expect(runExport("s", base, async () => ({ ok: false, status: 500, json: async () => ({ error: "ffmpeg fell over" }) }))).rejects.toThrow("ffmpeg fell over");
    await expect(runExport("s", base, async () => { throw new Error("offline"); })).rejects.toThrow(/could not be reached: offline/);
    await expect(runExport("s", { ...base, wav: false }, vi.fn())).rejects.toThrow(/at least one/);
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
