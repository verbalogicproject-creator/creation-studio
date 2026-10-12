// In-memory FTS5 + weighted columns: hybrid-graph-memory/src/core/database.ts (MIT). See NOTICE.
import { DatabaseSync } from "node:sqlite";
import { compare, type Admission } from "./schema.ts";
import { sanitiseFts } from "./fts.ts";

export type SearchDocument = { id: string; name: string; summary: string; tags: readonly string[]; content?: string; admission?: Admission };
export type LexicalHit = { id: string; score: number; label: "lexical" };
/** Column order: id (unindexed), name, summary, tags, content. */
export const FTS_WEIGHTS = [0, 8, 3, 5, 1] as const;
export class SqliteIndex {
  private readonly db = new DatabaseSync(":memory:");
  constructor(documents: readonly SearchDocument[], weights: readonly number[] = FTS_WEIGHTS) {
    try {
      if (weights.length !== 5 || weights.some((w) => !Number.isFinite(w) || w < 0) || weights.slice(1).every((w) => w === 0)) throw new Error("FTS weights require five finite nonnegative values and a positive indexed weight.");
      this.weights = [...weights];
      this.db.exec("CREATE VIRTUAL TABLE surface USING fts5(id UNINDEXED, name, summary, tags, content, tokenize='unicode61 remove_diacritics 2')");
      const insert = this.db.prepare("INSERT INTO surface(id, name, summary, tags, content) VALUES (?, ?, ?, ?, ?)");
      const ids = new Set<string>();
      for (const d of [...documents].sort((a, b) => compare(a.id, b.id))) {
        if (d.admission !== undefined && d.admission !== "admitted") continue;
        if (ids.has(d.id)) throw new Error(`Duplicate index id: ${d.id}`);
        ids.add(d.id); insert.run(d.id, d.name, d.summary, [...d.tags].sort(compare).join(" "), d.content ?? "");
      }
    } catch (error) { this.db.close(); throw error; }
  }
  private readonly weights: number[];
  search(words: string, limit = 20): LexicalHit[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error("Search limit must be between 1 and 1000.");
    const query = sanitiseFts(words);
    if (!query) return [];
    const rows = this.db.prepare("SELECT id, bm25(surface, ?, ?, ?, ?, ?) AS rank FROM surface WHERE surface MATCH ? ORDER BY rank, id COLLATE BINARY LIMIT ?").all(...this.weights, query, limit) as { id: string; rank: number }[];
    return rows.map(({ id, rank }) => ({ id, score: -rank, label: "lexical" }));
  }
  close(): void { this.db.close(); }
}
