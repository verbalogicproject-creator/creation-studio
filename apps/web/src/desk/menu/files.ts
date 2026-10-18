// The File menu's actions, one function per command id (`fileHandlers`). They use the routes and helpers that already exist:
// the project routes (`windows/projectApi.ts`), the sample, wavetable and pack calls and the pack MIDI mapping of the Synth
// page. A file picker must open inside the click that asked for it, so those handlers pick first and await after.
import { parseMidi, type Workspace } from "@creation-studio/synth";
import { session } from "../../pages/Synth/session.ts";
import { saveBadge, synthStore } from "../../pages/Synth/store.ts";
import { uploadSample } from "../../pages/Synth/samplesApi.ts";
import { importTable } from "../../pages/Synth/wavetablesApi.ts";
import { addPack } from "../../pages/Synth/packs.ts";
import { drumRows } from "../../pages/Synth/droll.ts";
import { drumPatternPlan, loadDrumPatternCommands } from "../../pages/Synth/packmidi.ts";
import { createFromTemplate, saveSongAsTemplate, type Template } from "../../pages/Synth/templates.ts";
import { downloadProject, projectApi, type ProjectApi } from "../windows/projectApi.ts";
import { forget, handles, isCancel, isNotFound, loadedHandle, mayWrite, projectFileName, recall, remember, savePicker, writeFile, type HandleStore, type SavePicker } from "../../pages/Synth/filehandle.ts";
import { workspaceSnapshot } from "../workspace.ts";
import type { CommandHandler } from "../commands.ts";
import { host, useMenuHost } from "./host.ts";
import { mergeRecent, readRecent, rememberRecent, type RecentEntry } from "./model.ts";
import { runEdit, type EditAction } from "./edit.ts";

const words = (e: unknown) => e instanceof Error ? e.message : String(e);
const stem = (name: string) => name.replace(/\.[^.]+$/, "") || name;

/** The open song as the menu sees it. */
export function songState(): { songId: string | undefined; saved: boolean; title: string; revision: number } {
  const s = synthStore.getState();
  const savedNow = s.sync === "server" && saveBadge(s).kind === "saved" && s.pending.length === 0;
  return { songId: s.sync === "server" ? s.song.id : undefined, saved: savedNow, title: s.song.title, revision: s.song.revision };
}
function needSaved(what: string): string {
  const s = songState();
  if (s.songId === undefined || !s.saved) throw new Error(`${what} needs a saved song. Wait for the save badge to say saved, then try again.`);
  return s.songId;
}

/** Ask the browser for a file, then run `use` with it. Call from a click or key press (a picker needs one). */
export function pickFile(accept: string, use: (file: File) => Promise<void>, doc: Document = document): void {
  const input = doc.createElement("input");
  input.type = "file"; input.accept = accept; input.hidden = true;
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.remove();
    if (file) void use(file).catch((e: unknown) => host.say(words(e), "fault"));
  }, { once: true });
  input.addEventListener("cancel", () => input.remove(), { once: true });
  doc.body.append(input);
  input.click();
}

export async function openProjectFile(file: File, api: ProjectApi = projectApi): Promise<void> {
  const imported = await api.open(file);
  await session.openSong(imported.song.id);
  noteOpened(imported.song.id, imported.song.title);
  host.say(imported.missing.length ? `Opened ${imported.song.title}. ${imported.missing.length} samples are missing: use Project, Missing media to locate them.` : `Opened ${imported.song.title}.`);
}
export async function importAudio(file: File): Promise<void> {
  const made = await uploadSample(file, file.name);
  host.say(`Added ${made.asset.title || file.name} to the library. Find it in Samples and kits.`);
}
export async function importWavetable(file: File): Promise<void> {
  const made = await importTable(file, file.name);
  host.say(`Added the wavetable ${stem(file.name)}: ${made.frames} frames. Find it in Samples and kits, Wavetables.`);
}
/** A MIDI file becomes a new drum pattern through the same General MIDI mapping as a pack's files. */
export async function importMidi(file: File): Promise<void> {
  const parsed = parseMidi(new Uint8Array(await file.arrayBuffer()));
  const song = synthStore.getState().song;
  const plan = drumPatternPlan(song, parsed);
  if (plan === undefined) throw new Error("This song has no Drum Kit track for the pads. Add one in the Channel rack first.");
  const kit = drumRows(song).find((r) => r.kind === "pad")!.channel;
  const name = stem(file.name);
  const made = loadDrumPatternCommands(song, kit, plan, name);
  if (made === undefined) throw new Error("The Drum Kit track is not in the song.");
  const ok = synthStore.getState().edit(`Import the MIDI file ${name}`, made.commands);
  host.say(ok ? `Imported ${name} as a new drum pattern: ${plan.hits} hits.${plan.unmappedText.length ? ` ${plan.unmappedText.length} kinds of notes play as perc.` : ""}` : "The song did not accept the pattern.", ok ? "ok" : "fault");
}
export async function addPackFolder(path: string): Promise<void> {
  const r = await addPack(path.trim());
  host.say(`${r.reused ? "That folder is already a pack" : "Added the pack"} ${r.pack.name}. Find it in Samples and kits.`);
}
export async function downloadProjectFile(format: "csp" | "cspz", api: ProjectApi = projectApi, workspace: Workspace = workspaceSnapshot()): Promise<void> {
  const id = needSaved(format === "cspz" ? "Saving a collected project" : "Exporting the project");
  const blob = await api.save(id, format, workspace);
  downloadProject(blob, projectFileName(songState().title, format));
  host.say(format === "cspz" ? "The project with its samples is downloading (.cspz)." : "The project is downloading (.csp).");
}
/** What Save as and Save use besides the song: the project routes, the browser's save dialog and the remembered files. */
export interface FileDeps { api?: ProjectApi; picker?: SavePicker | undefined; store?: HandleStore; workspace?: Workspace }

/**
 * Save as, like FL: the browser's save dialog opens first (it needs this click), then the song is branched into a copy, opened,
 * and written to the chosen file, which the copy remembers for Save. Without a dialog (not Chromium) or when it is cancelled,
 * the copy lives in the library only, and the notice says so.
 */
export async function saveAs(title: string, fetcher: typeof fetch = (i, n) => fetch(i, n), deps: FileDeps = {}): Promise<void> {
  const id = needSaved("Save as");
  const name = title.trim();
  if (!name) throw new Error("Give the new project a name.");
  const picker = "picker" in deps ? deps.picker : savePicker();
  let handle;
  let cancelled = false;
  if (picker) {
    try { handle = await picker({ suggestedName: projectFileName(name), types: [{ description: "Creation Studio project", accept: { "application/zip": [".cspz"] } }] }); }
    catch (e) { if (!isCancel(e)) throw e; cancelled = true; }
  }
  const res = await fetcher(`/api/songs/${encodeURIComponent(id)}/branch`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ revision: songState().revision, title: name }) });
  const body = await res.json().catch(() => ({})) as { id?: string; error?: string };
  if (!res.ok || typeof body.id !== "string") throw new Error(body.error ?? `The studio server answered ${res.status}. Try again.`);
  await session.openSong(body.id);
  noteOpened(body.id, name);
  if (!handle) {
    host.say(`Saved as ${name}. The copy is in the studio library, not in a file${picker ? (cancelled ? " (you cancelled the save dialog)" : "") : " (this browser has no save dialog)"}. Use File, Export, Collected project to get a file.`);
    return;
  }
  const bytes = await (deps.api ?? projectApi).save(body.id, "cspz", deps.workspace ?? workspaceSnapshot());
  await writeFile(handle, bytes);
  await remember(body.id, handle, deps.store ?? handles);
  host.say(`Saved ${handle.name}. You are now editing the copy: Save rewrites that file.`);
}
/** Save: the song autosaves, so this keeps a named version of it (Project, Versions) and, when the song remembers a file, rewrites that file. */
export async function saveVersion(api: ProjectApi = projectApi, d: Omit<FileDeps, "api"> = {}): Promise<void> {
  const id = needSaved("Save");
  // The permission request must start in this key press, before any await: use the handle the song opened with.
  const early = loadedHandle(id), asking = early ? mayWrite(early) : undefined;
  const handle = early ?? await recall(id, d.store ?? handles);
  const allowed = handle ? await (asking ?? mayWrite(handle)) : false;
  const v = await api.saveVersion(id, "Saved from the File menu");
  if (!handle) { host.say(`Saved. Revision ${v.revision} is kept in Project, Versions.`); return; }
  if (!allowed) { host.say(`Revision ${v.revision} is kept in Project, Versions, but ${handle.name} was not rewritten: the browser did not give write permission. Use Save as to choose the file again.`, "fault"); return; }
  try { await writeFile(handle, await api.save(id, "cspz", d.workspace ?? workspaceSnapshot())); }
  catch (e) {
    if (!isNotFound(e)) throw e;
    await forget(id, d.store ?? handles);
    host.say(`Revision ${v.revision} is kept in Project, Versions, but ${handle.name} is gone (deleted or moved). Use Save as to choose a file again.`, "fault");
    return;
  }
  host.say(`Saved ${handle.name}. Revision ${v.revision} is kept in Project, Versions.`);
}

/** File, New from template: a new song from the template, opened at once. Refused in words while this song has unsaved edits. */
export async function newFromTemplate(template: Template, create: typeof createFromTemplate = createFromTemplate): Promise<void> {
  const s = songState();
  if (s.songId !== undefined && !s.saved) throw new Error("Wait for the song to finish saving before making a new one.");
  const id = await create(template);
  await session.openSong(id);
  const title = synthStore.getState().song.title;
  noteOpened(id, title);
  host.say(`Made ${title} from the ${template.label} template.`);
}
/** Keep the open song's tracks, Sounds and sections (no notes, no audio) as a template of your own. */
export async function saveTemplateFromSong(name: string, save: typeof saveSongAsTemplate = saveSongAsTemplate): Promise<void> {
  const saved = await save(synthStore.getState().song, name);
  host.say(`Saved the template ${saved.name}. Find it in File, New from template.`);
}

/** Remember a song as recently opened. */
export function noteOpened(id: string, title: string): void { rememberRecent({ id, title }); }
/** The recent list the menu shows: remembered songs first, then the newest in the library, never the open one. */
export async function loadRecent(fetcher: typeof fetch = (i, n) => fetch(i, n)): Promise<RecentEntry[]> {
  const open = songState();
  if (open.songId !== undefined) rememberRecent({ id: open.songId, title: open.title });
  try {
    const res = await fetcher("/api/songs");
    if (!res.ok) throw new Error(String(res.status));
    const library = await res.json() as { id: string; title: string }[];
    return mergeRecent(readRecent(), library, open.songId);
  } catch { return readRecent().filter((r) => r.id !== open.songId); }
}
export async function openRecent(id: string): Promise<void> {
  const s = songState();
  if (s.songId !== undefined && !s.saved) throw new Error("Wait for the song to finish saving before opening another project.");
  await session.openSong(id);
  const found = (await loadRecent()).find((r) => r.id === id);
  if (found) noteOpened(id, found.title);
}

const edit = (action: EditAction): CommandHandler => async () => { const problem = await runEdit(action); if (problem) host.say(problem, "fault"); };
const openExport: CommandHandler = (c) => { needSaved("Export"); c.workspace.getState().open("export"); };

export const fileHandlers: Readonly<Record<string, CommandHandler>> = {
  "file.new-template": async () => {
    const s = songState();
    if (s.songId !== undefined && !s.saved) { host.show({ kind: "new-unsaved" }); return; }
    host.show({ kind: "templates" });
  },
  "file.new": async (c) => {
    const s = songState();
    if (s.songId !== undefined && !s.saved) { host.show({ kind: "new-unsaved" }); return; }
    await c.session.newSong();
  },
  "file.open": () => pickFile(".csp,.cspz,application/json,application/zip", (f) => openProjectFile(f)),
  "file.recent": async () => { useMenuHost.getState().setRecent(await loadRecent()); host.show({ kind: "recent" }); },
  "file.save": () => saveVersion(),
  "file.saveas": () => { needSaved("Save as"); host.show({ kind: "saveas", title: `${songState().title} copy` }); },
  "file.savecollected": () => downloadProjectFile("cspz"),
  "file.import.audio": () => pickFile("audio/*,.wav,.mp3,.flac,.ogg,.m4a", importAudio),
  "file.import.midi": () => { if (songState().songId === undefined) throw new Error("Open a saved song first: a MIDI file becomes a pattern in it."); pickFile(".mid,.midi,audio/midi", importMidi); },
  "file.import.project": () => pickFile(".csp,.cspz,application/json,application/zip", (f) => openProjectFile(f)),
  "file.import.wavetable": () => pickFile(".wav,audio/wav", importWavetable),
  "file.import.pack": () => host.show({ kind: "pack" }),
  "file.export.mix": openExport,
  "file.export.stems": openExport,
  "file.export.midi": openExport,
  "file.export.project": () => downloadProjectFile("csp"),
  "file.export.collected": () => downloadProjectFile("cspz"),
  "edit.cut": edit("cut"),
  "edit.copy": edit("copy"),
  "edit.paste": edit("paste"),
  "edit.selectall": edit("selectall"),
  "help.journeys": (c) => { c.workspace.getState().open("journeys"); },
};
