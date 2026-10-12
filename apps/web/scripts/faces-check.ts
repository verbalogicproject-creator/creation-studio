// Coordinator only: npx tsx apps/web/scripts/faces-check.ts http://127.0.0.1:5174
// A repeatable Chrome check of every instrument and effect face and of the debug windows, on the Browser checks song.
// Needs STUDIO_DEV_BRIDGE=1 on the server (fixtures go through the dev bridge and are removed afterwards).
// Writes .sag/faces-check.json, .sag/faces/<module>/<tab>@{1x,2x}.png and the contact sheet .sag/faces/index.html. Exit 1 on any failure.
// Never invoked by worker tests; no server is started here.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import { allNodes, addressKey, type Command, type Song } from "@creation-studio/synth";
import { sagIds } from "../../../packages/plugin-ui/src/kit/sag.ts";
import { geometryFixture } from "../src/desk/sag/geometry-fixtures.ts";
import { clippedControls, contactSheet, faceModules, facesReport, faceSummary, gestureTarget, newWindows, registeredFaces, safeName, shotFile, type FaceResult, type SheetEntry, type TabResult, type WindowResult } from "../src/desk/sag/faces-check.ts";
import type { SagSurface } from "../src/desk/sag/surface.ts";
import type {} from "../src/debug/dev-director.ts";
import type {} from "../src/desk/sag/live.ts";

const rawUrl = process.argv[2];
if (!rawUrl) throw new Error("Supply the local studio server URL.");
const url = new URL(rawUrl);
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) throw new Error("Faces check requires a local studio server.");
const songId = readFileSync(resolve(homedir(), "pw/.check-song"), "utf8").trim();
if (!songId) throw new Error("~/pw/.check-song is empty.");
const surface: SagSurface = JSON.parse(readFileSync(new URL("../public/sag-surface.json", import.meta.url), "utf8"));
const registry = registeredFaces(readFileSync(new URL("../src/desk/windows/plugins.tsx", import.meta.url), "utf8"));
const modules = faceModules(surface, registry);
const only = process.argv[3]?.split(","); // Optional: faces-check.ts <url> acid,delay
const todo = only ? modules.filter((m) => only.includes(m.id)) : modules;
const OUT = ".sag/faces";
const faces: FaceResult[] = todo.map((m) => ({ module: m.id, name: m.name, handMade: m.handMade, address: null, tabs: [], errors: [], gesture: null, failures: [] }));
const windows: WindowResult[] = [];
const sheet: SheetEntry[] = [];
const failures: string[] = [];
const cleanup: Command[] = [];
const deadline = Date.now() + 570_000;
const budget = () => { if (Date.now() >= deadline) throw new Error("Total timeout (570 seconds)"); };
const save = () => {
  mkdirSync(OUT, { recursive: true });
  const report = facesReport(url.href, songId, faces, windows, failures);
  writeFileSync(".sag/faces-check.json", `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(`${OUT}/index.html`, contactSheet(sheet));
  return report;
};
const requirePw = createRequire(resolve(homedir(), "pw/package.json"));
const { chromium } = requirePw("playwright-core");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any;
// Errors are attributed to the module (or window) being checked; anything else is a global failure.
let current: string[] | null = null;
type Session = Awaited<ReturnType<typeof openSession>>;
async function openSession(scale: 1 | 2) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
  await context.addInitScript((id: string) => {
    localStorage.setItem("creation-studio.synth.song", id);
    localStorage.removeItem(`creation-studio.desk.workspace.${encodeURIComponent(id)}`);
  }, songId);
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const note = (text: string) => { if (current) current.push(text); else failures.push(text); };
  page.on("pageerror", (e: Error) => note(`${scale}x page error: ${e.message}`));
  page.on("console", (m: { type(): string; text(): string }) => { if (m.type() === "error") note(`${scale}x console error: ${m.text().slice(0, 300)}`); });
  const u = new URL(url.href); u.searchParams.set("desk", "1"); u.searchParams.set("dev", "1"); u.hash = "synth";
  await page.goto(u.href, { waitUntil: "networkidle", timeout: 20000 });
  await page.waitForFunction(() => !!window.__sag && !!window.__director);
  const assertSong = async () => {
    const s = await page.evaluate(() => window.__sag!.surface().song);
    if (s.id !== songId || s.name !== "Browser checks") throw new Error("Song changed: refusing further actions");
  };
  await assertSong();
  const request = async (verb: string, args: object = {}): Promise<{ song: Song; revision: number }> => {
    await assertSong();
    const reply = await page.evaluate(async ({ verb, args }: { verb: string; args: object }) => {
      const r = await fetch("/api/dev/bridge/command", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ verb, args }), signal: AbortSignal.timeout(8000) });
      return { status: r.status, data: await r.json() };
    }, { verb, args });
    if (reply.status !== 200 || !reply.data.ok) throw new Error(reply.data.error ?? "Enable STUDIO_DEV_BRIDGE=1 for fixtures");
    return reply.data.result;
  };
  const open = async (id: string) => {
    budget(); await assertSong();
    await page.evaluate(async (id: string) => { await window.__sag!.open(id); }, id);
  };
  const act = async (id: string, action: object) => {
    budget(); await assertSong();
    const r = await page.evaluate(async ({ id, action }: { id: string; action: Parameters<NonNullable<Window["__sag"]>["act"]>[1] }) => window.__sag!.act(id, action), { id, action });
    if (!r.ok) throw new Error(r.error ?? `SAG refused ${id}`);
    return r;
  };
  const dismissSheets = async () => { await page.evaluate(() => { document.querySelector<HTMLElement>('[data-ctl="sound.sheet.scrim"]')?.click(); document.querySelector<HTMLElement>(".cs-scrim")?.click(); }); };
  const closeWindows = async () => {
    await dismissSheets();
    for (const b of await page.locator('.desk-window:not([hidden]) .desk-window-actions button[aria-label^="Close "]').all()) await b.click().catch(() => undefined);
  };
  await open("w:dev");
  const consent = page.locator('[data-ctl="dev.agent"]');
  if (await consent.isEnabled()) {
    if (await consent.getAttribute("aria-pressed") !== "true") await consent.click();
    await page.waitForFunction(async () => (await (await fetch("/api/dev/bridge/status", { signal: AbortSignal.timeout(3000) })).json()).connected, undefined, { timeout: 8000 });
  }
  await closeWindows();
  return { page, request, open, act, dismissSheets, closeWindows, scale };
}
const frame = (s: Session) => s.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));
const faceBox = (address: string) => `.desk-plugin[data-node="${address}"] .desk-plugin-face`;

/** Opens the face, then visits each tab (or the lone face): height, clipping (scale 1 only) and a screenshot. */
async function visit(s: Session, f: FaceResult, address: string) {
  const windowId = sagIds.window("plugin", address);
  await s.closeWindows();
  await s.open(windowId);
  await s.dismissSheets();
  await s.page.waitForFunction((a: string) => {
    const el = [...document.querySelectorAll<HTMLElement>(".desk-plugin")].find((e) => e.dataset.node === a);
    return !!el && !el.querySelector(".desk-plugin-pending") && !!el.querySelector(".desk-plugin-face");
  }, address, { timeout: 8000 });
  const face = s.page.locator(faceBox(address)).first();
  const tabs = face.locator('[role="tab"]');
  const count = await tabs.count();
  for (let i = 0; i < Math.max(count, 1); i++) {
    const name: string = count ? (await tabs.nth(i).getAttribute("aria-label")) ?? ((await tabs.nth(i).textContent()) ?? `tab${i + 1}`).trim() : "face";
    if (count) await tabs.nth(i).click();
    await frame(s);
    let entry = f.tabs.find((t) => t.tab === name);
    if (s.scale === 1) {
      const m = await s.page.evaluate((sel: string) => {
        const el = document.querySelector<HTMLElement>(sel)!;
        const r = el.getBoundingClientRect();
        const ids = new Set([...el.querySelectorAll<HTMLElement>("[data-sag-id]")].map((e) => e.dataset.sagId!));
        return { face: { x: r.x, y: r.y, width: r.width, height: r.height }, rows: window.__sag!.list().filter((row) => ids.has(row.id)).map((row) => ({ id: row.id, drawn: row.drawn, rect: row.rect })) };
      }, faceBox(address));
      entry = { tab: name, height: m.face.height, clipped: clippedControls(m.rows, m.face), shots: [] } satisfies TabResult;
      f.tabs.push(entry);
    }
    if (!entry) continue;
    const file = shotFile(f.module, name, s.scale);
    mkdirSync(dirname(resolve(OUT, file)), { recursive: true });
    await face.screenshot({ path: resolve(OUT, file) });
    entry.shots.push({ scale: s.scale, file });
    sheet.push({ module: f.module, tab: name, scale: s.scale, file });
  }
}

/** One gesture through SAG on the first editable knob: exactly one revision, and one undo restores the song. */
async function gesture(s: Session, f: FaceResult, address: string) {
  const mod = surface.modules.find((m) => m.id === f.module)!;
  const p = mod.parameters.find((q) => q.editable && !q.choices && q.range[1] > q.range[0]);
  if (!p) { f.gesture = null; return; }
  const id = sagIds.parameter(address, p.name);
  const before = await s.request("song.get");
  const target = gestureTarget(p.range as [number, number], p.step ?? null, p.default);
  await s.act(id, { type: "set", value: target });
  await s.page.waitForTimeout(300);
  const after = await s.request("song.get");
  const steps = after.revision - before.revision;
  await s.act("c:edit.undo", { type: "click" });
  await s.page.waitForTimeout(300);
  const undone = await s.request("song.get");
  const restored = JSON.stringify(undone.song) === JSON.stringify(before.song);
  const changed = JSON.stringify(after.song) !== JSON.stringify(before.song);
  f.gesture = { ok: steps === 1 && changed && restored, detail: `${p.name} -> ${target}: ${steps} revision(s), ${changed ? "changed" : "NO CHANGE"}, one undo ${restored ? "restores" : "does NOT restore"} the song` };
}

try {
  const stored = await fetch(`${url.origin}/api/songs/${encodeURIComponent(songId)}`, { signal: AbortSignal.timeout(8000) }).then((r) => { if (!r.ok) throw new Error(`Check song HTTP ${r.status}`); return r.json(); });
  if ((stored.song ?? stored).title !== "Browser checks") throw new Error("Check-song id does not name Browser checks. Refusing to open a page.");
  browser = await chromium.launch({ headless: true, channel: "chrome", timeout: 15000 });
  const one = await openSession(1);
  const addresses = new Map<string, string>();
  for (const f of faces) {
    current = f.errors;
    try {
      const m = todo.find((x) => x.id === f.module)!;
      let instances = await one.page.evaluate(() => window.__sag!.surface().instances);
      let node = instances.find((n: { module: string }) => n.module === m.id);
      if (!node) {
        const state = await one.request("song.get");
        const descriptor = JSON.parse(readFileSync(new URL(`../public/wam/${m.id}/descriptor.json`, import.meta.url), "utf8"));
        const fixture = geometryFixture(state.song, { id: m.id, name: m.name, category: m.category, version: descriptor.version });
        await one.request("song.apply", { baseRevision: state.revision, idempotencyKey: `faces-fixture-${crypto.randomUUID()}`, commands: fixture.commands, label: `Faces fixture ${m.name}` });
        cleanup.push(...fixture.cleanup);
        await one.page.waitForTimeout(300);
        instances = await one.page.evaluate(() => window.__sag!.surface().instances);
        node = instances.find((n: { module: string }) => n.module === m.id);
      }
      if (!node) throw new Error("Fixture was not installed");
      f.address = node.address; addresses.set(f.module, node.address);
      await visit(one, f, node.address);
      await gesture(one, f, node.address);
    } catch (e) { f.failures.push(String(e)); }
    finally { current = null; await one.closeWindows().catch(() => undefined); console.table([faceSummary(f)]); save(); }
  }
  // The debug windows added today.
  for (const id of newWindows(surface)) {
    const w: WindowResult = { id, file: null, errors: [], failures: [] };
    windows.push(w); current = w.errors;
    try {
      await one.open(id);
      await one.page.waitForFunction((id: string) => window.__sag!.list().some((r) => r.id === id && r.drawn), id, { timeout: 5000 });
      await one.page.waitForTimeout(300);
      w.file = `_windows/${safeName(id)}@1x.png`;
      mkdirSync(resolve(OUT, "_windows"), { recursive: true });
      await one.page.screenshot({ path: resolve(OUT, w.file) });
      sheet.push({ module: "windows", tab: id, scale: 1, file: w.file });
    } catch (e) { w.failures.push(String(e)); }
    finally { current = null; await one.closeWindows().catch(() => undefined); }
  }
  save();
  // The second pass: the same faces at device scale 2, screenshots only.
  const two = await openSession(2);
  for (const f of faces) {
    const address = addresses.get(f.module);
    if (!address) continue;
    current = f.errors;
    try { await visit(two, f, address); } catch (e) { f.failures.push(`2x: ${String(e)}`); }
    finally { current = null; await two.closeWindows().catch(() => undefined); }
  }
  save();
  if (cleanup.length) {
    try {
      const state = await one.request("song.get");
      await one.request("song.apply", { baseRevision: state.revision, idempotencyKey: `faces-cleanup-${crypto.randomUUID()}`, commands: cleanup, label: "Remove faces check fixtures" });
    } catch (e) { failures.push(`Fixture cleanup refused: ${String(e)}. Remove only this run's sag-* fixtures on Browser checks.`); }
  }
} catch (e) { failures.push(String(e)); }
finally { try { await browser?.close(); } catch (e) { failures.push(`Browser shutdown: ${String(e)}`); } }
const report = save();
console.table(faces.map(faceSummary));
for (const f of faces) if (f.gesture && !f.gesture.ok) console.log(`${f.module}: ${f.gesture.detail}`);
for (const f of faces) for (const x of [...f.failures, ...f.errors, ...f.tabs.flatMap((t) => t.clipped.map((c) => `${t.tab}: ${c}`))]) console.log(`${f.module}: ${x}`);
for (const w of windows) console.log(`${w.id}: ${w.errors.length + w.failures.length ? [...w.errors, ...w.failures].join("; ") : "ok"}`);
for (const x of failures) console.log(x);
console.log(`Faces check ${report.passed ? "PASS" : "FAIL"}: .sag/faces-check.json, .sag/faces/index.html`);
process.exitCode = report.passed ? 0 : 1;
