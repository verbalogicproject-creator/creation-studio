import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importActual) => {
  const actual = await importActual<typeof import("react")>();
  const { hooks } = await import("../pages/page-test-support.ts");
  return { ...actual, ...hooks };
});
vi.mock("./player", () => ({ usePlayer: () => ({ current: null }) }));
import { type Asset, type AssetRef } from "../api";
import { button, elements, renderPage, resetPage, textOf } from "../pages/page-test-support";
import { TakeRow } from "./TakeRow";

const asset = { id: "used-asset", title: "Take", model: "lyria-3-clip-preview", tags: [], rating: 0, favorite: false, duration: 30, meta: {} } as unknown as Asset;
const refs: AssetRef[] = [
  { kind: "song", id: "song-1", label: "Psy roll" },
  { kind: "kit", id: "kit-1", label: "Main" },
  { kind: "version", id: "song-1/r1", label: "Psy roll r1" },
  { kind: "sound", id: "sound-1", label: "Snap" },
  { kind: "edit", id: "edit-1", label: "Scene cut" },
  { kind: "parents", id: "parents-1", label: "Morning story" },
];
const onChange = vi.fn();
const page = () => renderPage(() => TakeRow({ asset, onChange }));

beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("confirm", vi.fn(() => true)); });
afterEach(() => { resetPage(); vi.unstubAllGlobals(); });

describe("asset deletion", () => {
  it("shows every reference in a mocked 409 and leaves the asset in its list", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: "in_use", refs }), { status: 409 }));
    vi.stubGlobal("fetch", fetch);
    await button(page(), "Delete").props.onClick();
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/assets/used-asset", expect.objectContaining({ method: "DELETE" }));
    const alert = elements(page()).find((el) => el.props.role === "alert")!;
    expect(textOf(alert)).toContain('Used by: song "Psy roll", kit "Main"');
    for (const ref of refs) expect(textOf(alert)).toContain(`${ref.kind} "${ref.label}"`);
    expect(onChange).not.toHaveBeenCalled();
    expect(button(page(), "Delete").props.disabled).toBe(false);
  });

  it("removes the row only after a successful delete", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    await button(page(), "Delete").props.onClick();
    expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("keeps the row and reports other failures too", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "disk error" }), { status: 500 })));
    await button(page(), "Delete").props.onClick();
    expect(textOf(page())).toContain("disk error");
    expect(onChange).not.toHaveBeenCalled();
  });
});
