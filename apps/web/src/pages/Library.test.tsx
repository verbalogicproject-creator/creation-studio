import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importActual) => {
  const actual = await importActual<typeof import("react")>();
  const { hooks } = await import("./page-test-support.ts");
  return { ...actual, ...hooks };
});
vi.mock("../api", async (importActual) => {
  const actual = await importActual<typeof import("../api")>();
  return { ...actual, api: { assets: vi.fn(), find: vi.fn(), estimateAction: vi.fn() } };
});
import { api, type Asset } from "../api";
import { TakeRow } from "../components/TakeRow";
import Library from "./Library";
import { button, elements, renderPage, resetPage, textOf } from "./page-test-support";

const take = { id: "take-1", title: "Main take" } as Asset;
// Invoke the page directly so its hooks are supplied by the offline harness.
const page = () => renderPage(Library);
const input = (tree: ReturnType<typeof page>) => elements(tree).find((el) => el.props["aria-label"] === "Search the library")!;
const type = (q: string) => { input(page()).props.onChange({ target: { value: q } }); return page(); };
const tick = () => vi.advanceTimersByTimeAsync(1000);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(api.assets).mockResolvedValue([take]);
  vi.mocked(api.find).mockResolvedValue({ results: [{ id: take.id, score: 1, asset: take }], pending: { takes: 2, usd: 0.12 } });
  vi.mocked(api.estimateAction).mockResolvedValue({ calls: 1, usd: 0.0002, needsConfirm: false, leftToday: 0 });
});
afterEach(() => { resetPage(); vi.useRealTimers(); });

describe("explicit sound searches", () => {
  it("never embeds while typing, then sends one query on Search", async () => {
    button(page(), "By sound").props.onClick();
    for (const q of ["r", "rolling", "rolling drums"]) {
      type(q);
      await tick();
    }
    expect(api.find).not.toHaveBeenCalled();
    const search = button(page(), "Search by sound");
    expect(textOf(search)).toContain("about $0.0002");
    await search.props.onClick();
    expect(api.find).toHaveBeenCalledTimes(1);
    expect(api.find).toHaveBeenCalledWith({ q: "rolling drums" });
  });

  it("Enter sends one query and ignores IME composition and repeated input while busy", async () => {
    button(page(), "By sound").props.onClick();
    const field = input(type("drums"));
    const event = { key: "Enter", nativeEvent: { isComposing: true }, preventDefault: vi.fn() };
    field.props.onKeyDown(event);
    expect(api.find).not.toHaveBeenCalled();
    event.nativeEvent.isComposing = false;
    field.props.onKeyDown(event);
    field.props.onKeyDown(event);
    await tick();
    expect(api.find).toHaveBeenCalledTimes(1);
  });

  it("indexes on one Add them request and never carries that flag into later searches", async () => {
    button(page(), "By sound").props.onClick();
    type("drums");
    await button(page(), "Search by sound").props.onClick();
    await tick();
    await button(page(), "Add them").props.onClick();
    await tick();
    type("acid");
    await button(page(), "Search by sound").props.onClick();
    await tick();
    expect(vi.mocked(api.find).mock.calls.map(([query]) => query)).toEqual([
      { q: "drums" }, { q: "drums", index: true }, { q: "acid" },
    ]);
  });

  it("does not reuse the index flag even if indexing fails", async () => {
    button(page(), "By sound").props.onClick();
    type("drums");
    button(page(), "Search by sound").props.onClick();
    await tick();
    vi.mocked(api.find).mockRejectedValueOnce(new Error("offline"));
    button(page(), "Add them").props.onClick();
    await tick();
    button(page(), "Search by sound").props.onClick();
    await tick();
    expect(vi.mocked(api.find).mock.calls.at(-1)![0]).toEqual({ q: "drums" });
  });

  it("runs Find similar only once per click and does not repeat it on filter changes", async () => {
    page();
    await tick();
    const row = elements(page()).find((el) => el.type === TakeRow)!;
    row.props.onMoreLike(take);
    page();
    await tick();
    expect(api.find).toHaveBeenCalledExactlyOnceWith({ like: take.id });
    button(page(), "Kept only").props.onClick();
    page();
    await tick();
    expect(api.find).toHaveBeenCalledTimes(1);
  });

  it("keeps plain text search automatic and free", async () => {
    type("rolling drums");
    await tick();
    expect(api.assets).toHaveBeenCalledExactlyOnceWith({ q: "rolling drums" });
    expect(api.find).not.toHaveBeenCalled();
    expect(api.estimateAction).not.toHaveBeenCalled();
  });

  it("clears an empty sound search back to free text browsing without another paid search", async () => {
    vi.mocked(api.find).mockResolvedValueOnce({ results: [], pending: { takes: 0, usd: 0 } });
    button(page(), "By sound").props.onClick();
    type("unmatched drums");
    await button(page(), "Search by sound").props.onClick();
    await tick();
    expect(textOf(page())).toContain("No takes match.");
    button(page(), "Clear search").props.onClick();
    page();
    await tick();
    expect(api.assets).toHaveBeenLastCalledWith({ q: "" });
    expect(api.find).toHaveBeenCalledTimes(1);
    expect(textOf(page())).not.toContain("No takes match.");
  });

  it("shows a recovery action for a failed library load", async () => {
    vi.mocked(api.assets).mockRejectedValueOnce(new Error("offline"));
    page();
    await tick();
    const tree = page();
    expect(textOf(tree)).toContain("Check your connection, then try again.");
    expect(button(tree, "Reload library")).toBeDefined();
    expect(elements(tree).some((el) => el.props.role === "alert")).toBe(true);
    expect(api.find).not.toHaveBeenCalled();
  });

});
