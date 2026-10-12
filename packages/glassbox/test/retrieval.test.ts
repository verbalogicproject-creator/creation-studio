import { describe, expect, it } from "vitest";
import { queryTerms, rrf, sanitiseFts } from "../src/index.ts";
import { SqliteIndex } from "../src/index-sqlite.ts";

it("quotes and OR-joins literal Unicode terms, strips possessives and rejects syntax as syntax", () => {
  expect(sanitiseFts("Kick's OR café’s \"סינתיסייזר\" NEAR(foo) bar* -baz column:thing")).toBe('"kick" OR "or" OR "café" OR "סינתיסייזר" OR "near" OR "foo" OR "bar" OR "baz" OR "column" OR "thing"');
  expect(queryTerms("Café CAFE\u0301 日本語")).toEqual(["café", "日本語"]);
  expect(sanitiseFts("*\"():+-")).toBe("");
});
describe("in-memory FTS5", () => {
  it("weights name over content, breaks ties by id and excludes candidates", () => {
    const index = new SqliteIndex([
      { id: "z", name: "Compressor", summary: "", tags: [] },
      { id: "a", name: "Compressor", summary: "", tags: [] },
      { id: "content", name: "Other", summary: "", tags: [], content: "Compressor" },
      { id: "candidate", name: "Compressor", summary: "", tags: [], admission: "candidate" },
      { id: "unicode", name: "סינתיסייזר 日本語", summary: "café", tags: [] },
    ]);
    try {
      const hits = index.search("Compressor");
      expect(hits.map((h) => h.id)).toEqual(["a", "z", "content"]);
      expect(hits.every((h) => h.label === "lexical" && h.score > 0)).toBe(true);
      expect(index.search("סינתיסייזר").map((h) => h.id)).toEqual(["unicode"]);
      expect(index.search("日本語").map((h) => h.id)).toEqual(["unicode"]);
      expect(index.search("café’s").map((h) => h.id)).toEqual(["unicode"]);
      expect(() => index.search('" OR (name:*) NEAR(foo)')).not.toThrow();
      expect(index.search("***")).toEqual([]); expect(index.search("noexistingword")).toEqual([]);
      expect(() => index.search("compressor", -1)).toThrow();
    } finally { index.close(); }
  });
});
describe("weighted RRF", () => {
  it("uses k=60, source labels, six decimals and score/id ties", () => {
    const hits = rrf([{ label: "lexical", weight: 1, ids: ["z", "a"] }, { label: "graph", weight: 1, ids: ["a", "z"] }]);
    expect(hits.map((h) => h.id)).toEqual(["a", "z"]);
    expect(hits[0].score).toBe(Math.round((1 / 61 + 1 / 62) * 1e6) / 1e6);
    expect(hits[0].signals).toEqual([{ label: "graph", rank: 1, weight: 1, score: 0.016393 }, { label: "lexical", rank: 2, weight: 1, score: 0.016129 }]);
  });
  it("reallocates empty weights proportionally, dedupes list ids, and tolerates all empty", () => {
    const sources = [{ label: "lexical", weight: 2, ids: ["a", "a", "b"] }, { label: "graph", weight: 1, ids: ["b"] }, { label: "semantic", weight: 3, ids: [] }];
    expect(rrf(sources)).toEqual(rrf([...sources].reverse()));
    expect(rrf(sources).find((h) => h.id === "a")!.signals[0].weight).toBe(4);
    expect(rrf(sources).find((h) => h.id === "b")!.signals.find((s) => s.label === "lexical")!.rank).toBe(2);
    expect(rrf([{ label: "none", weight: 1, ids: [] }])).toEqual([]);
    expect(rrf([{ label: "none", weight: 0, ids: ["a"] }])).toEqual([]);
    expect(() => rrf([{ label: "x", weight: -1, ids: ["a"] }])).toThrow();
    expect(() => rrf([{ label: "x", weight: 1, ids: [] }, { label: "x", weight: 1, ids: [] }])).toThrow();
  });
});
