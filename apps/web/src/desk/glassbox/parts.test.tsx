import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FactChip } from "./FactChip.tsx";
import { StatusMark, STATUS_WORDS, type FindingStatus } from "./StatusMark.tsx";

describe("shared Glassbox parts", () => {
  for (const status of Object.keys(STATUS_WORDS) as FindingStatus[]) it(`renders ${status} as an accessible shape in a chip`, () => {
    const mark = renderToStaticMarkup(<StatusMark status={status} />);
    expect(mark).toContain(`aria-label="${STATUS_WORDS[status]}"`);
    expect(mark).toContain(status === "CONVENTION" ? "<rect" : "<circle");
    expect(renderToStaticMarkup(<FactChip id="finding::example" name="The claim" status={status} />)).toContain(mark);
  });
  it("keeps identity, type and missing state, and can hide the type", () => {
    const html = renderToStaticMarkup(<FactChip id="param::comp#mix" name="Mix" missing />);
    expect(html).toContain("param missing"); expect(html).toContain("parameter"); expect(html).toContain("param::comp#mix");
    expect(renderToStaticMarkup(<FactChip id="param::comp#mix" name="Mix" hideType />)).not.toContain("glassbox-type");
  });
});
