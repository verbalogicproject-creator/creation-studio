import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importActual) => {
  const actual = await importActual<typeof import("react")>();
  const { hooks } = await import("./page-test-support.ts");
  return { ...actual, ...hooks };
});
vi.mock("../components/player", () => ({ usePlayer: () => ({ current: null }) }));
vi.mock("../api", async (importActual) => {
  const actual = await importActual<typeof import("../api")>();
  return { ...actual, api: { models: vi.fn(), presets: vi.fn(), estimateAction: vi.fn(), craft: vi.fn() } };
});
import { api, type ModelsResponse } from "../api";
import Create from "./Create";
import { button, elements, renderPage, resetPage, textOf } from "./page-test-support";

const page = () => renderPage(() => Create({ onSpent: vi.fn() }));
const type = (text: string) => {
  const field = elements(page()).find((el) => el.type === "textarea" && el.props["aria-label"] === "Describe the music")!;
  field.props.onChange({ target: { value: text } });
  return page();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(api.models).mockResolvedValue({ models: [], discovery: null } as unknown as ModelsResponse);
  vi.mocked(api.presets).mockResolvedValue([]);
  vi.mocked(api.estimateAction).mockResolvedValue({ calls: 1, usd: 0.0043, needsConfirm: false, leftToday: 0 });
  vi.mocked(api.craft).mockResolvedValue([]);
});
afterEach(() => { resetPage(); vi.useRealTimers(); });

describe("prompt writing cost", () => {
  it("states that Gemini prompt writing costs money and shows the API estimate before enabling it", async () => {
    const initial = page();
    expect(textOf(initial)).toContain("Write prompts uses Gemini and costs money.");
    expect(textOf(initial)).not.toContain("nothing is charged until you generate");
    expect(button(type("Rolling drums"), "Write prompts").props.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(api.estimateAction).toHaveBeenCalledExactlyOnceWith("prompt", "Rolling drums", undefined);
    const write = button(page(), "Write prompts");
    expect(textOf(write)).toBe("Write prompts (about $0.0043)");
    expect(write.props.disabled).toBe(false);
    expect(api.craft).not.toHaveBeenCalled();
    await write.props.onClick();
    expect(api.craft).toHaveBeenCalledTimes(1);
  });

  it("does not display an old estimate after the brief changes", async () => {
    type("Rolling drums");
    await vi.advanceTimersByTimeAsync(300);
    expect(button(page(), "Write prompts").props.disabled).toBe(false);
    const write = button(type("Longer brief"), "Write prompts");
    expect(write.props.disabled).toBe(true);
    expect(textOf(write)).toContain("checking cost");
  });

  it("keeps prompt writing disabled when its cost is unavailable", async () => {
    vi.mocked(api.estimateAction).mockRejectedValueOnce(new Error("unknown price"));
    type("Rolling drums");
    await vi.advanceTimersByTimeAsync(300);
    const write = button(page(), "Write prompts");
    expect(write.props.disabled).toBe(true);
    expect(textOf(write)).toContain("cost unavailable");
    expect(api.craft).not.toHaveBeenCalled();
  });
});
