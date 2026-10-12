// DK5: the desk is the desktop's default Synth tab; the phone keeps the page; ?desk=1 and ?desk=0 force either.
import { describe, expect, it } from "vitest";
import { deskWanted } from "./index.tsx";

const at = (search: string, hash = "#synth") => ({ search, hash });
describe("the desk default", () => {
  it("opens the desk on a desktop and the page on a phone", () => {
    expect(deskWanted(at(""), () => true)).toBe(true);
    expect(deskWanted(at(""), () => false)).toBe(false);
  });
  it("lets ?desk=1 and ?desk=0 force either, in the search or after the hash", () => {
    expect(deskWanted(at("?desk=1"), () => false)).toBe(true);
    expect(deskWanted(at("?desk=0"), () => true)).toBe(false);
    expect(deskWanted(at("", "#synth?desk=0"), () => true)).toBe(false);
    expect(deskWanted(undefined, () => true)).toBe(false);
  });
});
