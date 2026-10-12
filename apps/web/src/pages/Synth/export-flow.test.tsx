import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importActual) => {
  const actual = await importActual<typeof import("react")>();
  const { hooks } = await import("../page-test-support.ts");
  return { ...actual, ...hooks };
});
vi.mock("./store.ts", async (importActual) => {
  const actual = await importActual<typeof import("./store.ts")>();
  return { ...actual, useSynth: (selector: (state: ReturnType<typeof actual.synthStore.getState>) => unknown) => selector(actual.synthStore.getState()) };
});
vi.mock("./exportApi.ts", async (importActual) => ({ ...await importActual<typeof import("./exportApi.ts")>(), runExport: vi.fn(), cancelExportJob: vi.fn() }));
vi.mock("./sync.ts", () => ({ refreshSync: vi.fn() }));
import { cancelExportJob, runExport, StaleExportError, type ExportReply } from "./exportApi.ts";
import { synthStore } from "./store.ts";
import { refreshSync } from "./sync.ts";
import { psyTemplate } from "./template.ts";
import { ExportSheet, type ExportView } from "./parts/ExportSheet.tsx";
import { renderPage, resetPage } from "../page-test-support.ts";
import type { ReactElement } from "react";

const reply: ExportReply = { seconds: 1, peakDb: null, truePeakDb: null, warnings: [], files: [] };
const page = () => (renderPage(() => ExportSheet({ open: true, onClose: vi.fn() })) as ReactElement<{ children: ReactElement<Parameters<typeof ExportView>[0]> }>).props.children;

beforeEach(() => {
  vi.clearAllMocks();
  synthStore.getState().loadSong(psyTemplate(), { sync: "server" });
  vi.mocked(runExport).mockResolvedValue(reply);
  vi.mocked(cancelExportJob).mockResolvedValue();
  vi.mocked(refreshSync).mockResolvedValue();
});
afterEach(resetPage);

describe("the export action", () => {
  it("waits for the existing sync acknowledgement, then exports once with its revision", async () => {
    synthStore.getState().edit("Rename", [{ op: "set", field: "title", value: "Latest title" }]);
    const view = page();
    expect(view.props.unsaved).toBe(true);
    const go = view.props.onExport() as unknown as Promise<void>;
    await Promise.resolve();
    expect(runExport).not.toHaveBeenCalled();
    expect(page().props.status.kind).toBe("saving");
    page().props.onExport();
    const envelope = synthStore.getState().pending[0]!;
    synthStore.getState().acknowledge(envelope.idempotencyKey, 1);
    await go;
    expect(runExport).toHaveBeenCalledExactlyOnceWith("sketch", expect.objectContaining({ revision: 1 }), undefined, expect.any(Function));
    expect(page().props.status).toEqual({ kind: "done", reply });
  });

  it("offers the retry after a stale response and refreshes through existing sync before exporting", async () => {
    vi.mocked(runExport).mockRejectedValueOnce(new StaleExportError());
    await page().props.onExport();
    expect(page().props.status).toMatchObject({ kind: "failed", stale: true, message: "The song changed. Save, then export again." });
    vi.mocked(refreshSync).mockImplementationOnce(async () => {
      synthStore.getState().loadSong({ ...synthStore.getState().song, revision: 2 }, { sync: "server" });
    });
    await page().props.onExport();
    expect(refreshSync).toHaveBeenCalledTimes(1);
    expect(runExport).toHaveBeenLastCalledWith("sketch", expect.objectContaining({ revision: 2 }), undefined, expect.any(Function));
  });

  it("shows progress and cancels the running job", async () => {
    let complete: (reply: ExportReply) => void = () => {};
    vi.mocked(runExport).mockImplementationOnce(async (_song, _opts, _fetch, onJob) => {
      onJob?.({ id: "job-test", kind: "export", songId: "sketch", revision: 0, options: {}, status: "running", progress: 0.4, createdAt: "t", files: [] });
      return new Promise((resolve) => { complete = resolve; });
    });
    const go = page().props.onExport() as unknown as Promise<void>;
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(page().props.status).toMatchObject({ kind: "working", progress: 0.4 });
    page().props.onCancel?.();
    expect(cancelExportJob).toHaveBeenCalledWith("job-test");
    complete(reply); await go;
  });

  it("does not export if saving fails", async () => {
    synthStore.getState().edit("Rename", [{ op: "set", field: "title", value: "Latest title" }]);
    const go = page().props.onExport() as unknown as Promise<void>;
    synthStore.getState().setSaving(false, true);
    await go;
    expect(runExport).not.toHaveBeenCalled();
    expect(page().props.status).toMatchObject({ kind: "failed" });
  });
});
