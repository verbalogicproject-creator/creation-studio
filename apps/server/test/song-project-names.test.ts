import { describe, expect, it } from "vitest";
import { attachment, safeFileName } from "../src/song-project.ts";

describe("project download names", () => {
  it("name the file by a filename-safe title", () => {
    expect(safeFileName('a/b:c"d')).toBe("a b c d");
    expect(safeFileName("...")).toBe("project");
    expect(attachment("psy roll copy", "cspz")).toBe(`attachment; filename="psy roll copy.cspz"; filename*=UTF-8''psy%20roll%20copy.cspz`);
  });
  it("keeps a non-ASCII title in the UTF-8 name and an ASCII fallback", () => {
    const header = attachment("שיר", "csp");
    expect(header).toContain('filename="___.csp"');
    expect(header).toContain(`filename*=UTF-8''${encodeURIComponent("שיר.csp")}`);
  });
});
