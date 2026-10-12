import { describe, expect, it } from "vitest";
import { versionDateLabel } from "./ProjectWindow.tsx";
const now = new Date("2026-10-11T16:00:00Z");
describe("dated project versions", () => {
  it("shows today's local time, yesterday and older dates without ISO text", () => {
    expect(versionDateLabel("2026-10-11T14:02:00Z", now, "en-GB", "UTC")).toBe("Today 14:02");
    expect(versionDateLabel("2026-10-10T23:59:00Z", now, "en-GB", "UTC")).toBe("Yesterday");
    expect(versionDateLabel("2026-10-09T12:00:00Z", now, "en-GB", "UTC")).toBe("9 Oct 2026");
  });
  it("uses the viewer's calendar day, including midnight and daylight-saving changes", () => {
    expect(versionDateLabel("2026-10-11T01:00:00Z", now, "en-GB", "America/New_York")).toBe("Yesterday");
    expect(versionDateLabel("2026-03-07T17:00:00Z", new Date("2026-03-08T16:00:00Z"), "en-GB", "America/New_York")).toBe("Yesterday");
    expect(versionDateLabel("2026-10-31T16:00:00Z", new Date("2026-11-01T17:00:00Z"), "en-GB", "America/New_York")).toBe("Yesterday");
  });
  it("handles year boundaries and invalid dates in words", () => {
    expect(versionDateLabel("2025-12-31T15:00:00Z", new Date("2026-01-01T16:00:00Z"), "en-GB", "UTC")).toBe("Yesterday");
    expect(versionDateLabel("invalid", now, "en-GB", "UTC")).toBe("Unknown date");
  });
});
