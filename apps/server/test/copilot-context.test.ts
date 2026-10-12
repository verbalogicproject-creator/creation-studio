import { expect, it, vi } from "vitest";
const calls = vi.hoisted(() => ({ propose: vi.fn(async () => ({ problem: "Fixture" })) }));
vi.mock("@creation-studio/synth/node", async (actual) => ({ ...await actual<typeof import("@creation-studio/synth/node")>(), propose: calls.propose }));
const { createSong } = await import("@creation-studio/synth/node");
const { localRoutes } = await import("../src/local.ts");
it("passes the validated context as the proposal's fourth argument", async () => {
  const song = createSong("Context seam"), context = { focusedWindow: "w:plugin", openWindows: ["w:plugin", "w:mixer"], selection: ["c:transport.play"] };
  const response = await localRoutes.request(`/songs/${song.id}/copilot`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: "Filter", baseRevision: song.revision, context }) });
  expect(response.status).toBe(200);
  expect(calls.propose).toHaveBeenCalledWith(song, "Filter", expect.any(Function), { context, contextTokens: 7900 });
});
