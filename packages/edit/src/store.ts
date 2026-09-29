// Edit projects are JSON files in <data>/edits/<id>.json, with a short undo history.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "@creation-studio/core";
import { Project } from "./schema.ts";

const dir = path.join(dataDir, "edits");
const file = (id: string) => path.join(dir, `${path.basename(id)}.json`);
const HISTORY = 50;

export function listProjects(): { id: string; title: string; updated?: string; tracks: number }[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => {
    const p = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).current as Project;
    return { id: p.id, title: p.title, updated: p.updated, tracks: p.tracks.length };
  }).sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""));
}

type Doc = { current: Project; undo: Project[]; redo: Project[] };

function read(id: string): Doc {
  if (!fs.existsSync(file(id))) throw new Error(`No edit project ${id}`);
  return JSON.parse(fs.readFileSync(file(id), "utf8"));
}

export function newProject(title: string, bpm = 90): Project {
  fs.mkdirSync(dir, { recursive: true });
  const p = Project.parse({ id: `edit-${crypto.randomBytes(4).toString("hex")}`, title, bpm, tracks: [{ id: "t1", name: "Music" }, { id: "t2", name: "Voice" }, { id: "t3", name: "Effects" }], updated: new Date().toISOString() });
  fs.writeFileSync(file(p.id), JSON.stringify({ current: p, undo: [], redo: [] } satisfies Doc, null, 2));
  return p;
}

export const getProject = (id: string) => read(id).current;

/** Save a new version (validated); the previous one goes onto the undo stack. */
export function saveProject(next: Project): Project {
  const doc = read(next.id);
  const p = Project.parse({ ...next, updated: new Date().toISOString() });
  fs.writeFileSync(file(p.id), JSON.stringify({ current: p, undo: [...doc.undo, doc.current].slice(-HISTORY), redo: [] } satisfies Doc, null, 2));
  return p;
}

export function undo(id: string): Project {
  const doc = read(id);
  const prev = doc.undo.pop();
  if (!prev) return doc.current;
  fs.writeFileSync(file(id), JSON.stringify({ current: prev, undo: doc.undo, redo: [...doc.redo, doc.current] } satisfies Doc, null, 2));
  return prev;
}

export function redo(id: string): Project {
  const doc = read(id);
  const next = doc.redo.pop();
  if (!next) return doc.current;
  fs.writeFileSync(file(id), JSON.stringify({ current: next, undo: [...doc.undo, doc.current], redo: doc.redo } satisfies Doc, null, 2));
  return next;
}

export function deleteProject(id: string) {
  fs.rmSync(file(id), { force: true });
}
