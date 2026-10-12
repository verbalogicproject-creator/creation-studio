import { geometryFailures } from "../src/desk/sag/geometry.ts";
import { geometryFixture } from "../src/desk/sag/geometry-fixtures.ts";
import type { Command } from "@creation-studio/synth";
// Coordinator only: npx tsx apps/web/scripts/sag-geometry.ts http://127.0.0.1:5174
// Uses ~/pw's installed Playwright and its Browser checks song. No server is started here.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { sagIds } from "../../../packages/plugin-ui/src/kit/sag.ts";
import { knownIdentity } from "../src/desk/sag/known.ts";
import type { SagSurface } from "../src/desk/sag/surface.ts";
import type { SagRow } from "../src/desk/sag/live.ts";

const rawUrl = process.argv[2];
if (!rawUrl) throw new Error("Supply the studio server URL.");
const url = new URL(rawUrl);
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) throw new Error("Geometry runs against a local studio server.");
const checkSong = readFileSync(resolve(homedir(), "pw/.check-song"), "utf8").trim();
if (!checkSong) throw new Error("~/pw/.check-song is empty.");
const surface: SagSurface = JSON.parse(readFileSync(new URL("../public/sag-surface.json", import.meta.url), "utf8"));
const requirePw = createRequire(resolve(homedir(), "pw/package.json"));
// Dynamic loading keeps the coordinator's browser dependency outside the app and workers' gates.
const { chromium } = requirePw("playwright-core");
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const viewport = { width: 1920, height: 1080 };
const context = await browser.newContext({ viewport });
await context.addInitScript((id: string) => { localStorage.setItem("creation-studio.synth.song", id); localStorage.removeItem(`creation-studio.desk.workspace.${encodeURIComponent(id)}`); }, checkSong);
const page = await context.newPage();
const rows: (SagRow & { seenOn: string; declared: boolean })[] = [];
const failures: string[] = [], missing: string[] = [];
page.on("pageerror", (error: Error) => failures.push(`Page error: ${error.message}`));
const seen = new Set<string>();
const cleanupCommands: Command[] = [];
let revision: number | undefined;
// Assigned once the page is open; the cleanup in `finally` uses it too.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let request: (verb: string, args?: object) => Promise<any> = async () => { throw new Error("The page never opened."); };

try {
  const stored = await fetch(`${url.origin}/api/songs/${encodeURIComponent(checkSong)}`).then((r) => r.json());
  if ((stored.song ?? stored).title !== "Browser checks") throw new Error("The check-song id no longer names Browser checks. Refusing to open a page.");
  url.searchParams.set("desk", "1"); url.searchParams.set("dev", "1"); url.hash = "synth";
  await page.goto(url.href, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !!window.__sag);
  if (await page.locator(".desk-song-title").textContent() !== "Browser checks") throw new Error("Not on Browser checks. Refusing all actions.");
  // The coordinator's explicit geometry run uses the real consent switch in this disposable
  // browser context. STUDIO_DEV_BRIDGE=1 is still required; all HTTP/WS origin locks still apply.
  await page.evaluate(async () => { await window.__sag!.open("w:dev"); });
  const consent = page.locator('[data-ctl="dev.agent"]');
  if (await consent.isEnabled()) {
    if (await consent.getAttribute("aria-pressed") !== "true") await consent.click();
    await page.waitForFunction(async () => (await (await fetch("/api/dev/bridge/status")).json()).connected, undefined, { timeout: 8000 });
  }
  const assertSong = async () => {
    const state = await page.evaluate(() => window.__sag!.surface().song);
    if (state.id !== checkSong || state.name !== "Browser checks") throw new Error("Song changed during geometry. Stopping.");
  };
  // Existing controls only, unless the coordinator has explicitly enabled all three bridge locks.
  request = async (verb: string, args: object = {}) => {
    await assertSong();
    const reply = await page.evaluate(async ({ verb, args }: { verb: string; args: object }) => {
      const response = await fetch("/api/dev/bridge/command", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ verb, args }) });
      return { status: response.status, data: await response.json() };
    }, { verb, args });
    if (reply.status !== 200 || !reply.data.ok) throw new Error(reply.data.error ?? "Allow agent control in the check page to install missing module fixtures.");
    return reply.data.result;
  };
  const harvest = async (where: string, windowId?: string, onlyId?: string) => {
    await assertSong();
    // Scroll each visible control into its real viewport before measuring it. Hidden controls stay hidden.
    const ids: string[] = await page.evaluate(({ windowId, onlyId }: { windowId?: string; onlyId?: string }) => window.__sag!.list().filter((r) => (!windowId || r.window === windowId) && (!onlyId || r.id === onlyId)).map((r) => r.id), { windowId, onlyId });
    // An id drawn twice (an interim panel) is measured element by element, each scrolled into view on its own.
    for (const id of new Set(ids)) for (let k = 0, count = 1; k < count; k++) {
      const snapshot = await page.evaluate(({ id, k }: { id: string; k: number }) => {
        const els = [...document.querySelectorAll<HTMLElement>("[data-sag-id]")].filter((el) => el.dataset.sagId === id);
        if (els[k]?.getClientRects().length) els[k].scrollIntoView({ block: "nearest", inline: "nearest" });
        const all = window.__sag!.list().filter((r) => r.id === id);
        return { count: all.length, rows: all.slice(k, k + 1), instances: window.__sag!.surface().instances };
      }, { id, k });
      count = snapshot.count;
      for (const row of snapshot.rows) {
        const declared = knownIdentity(surface, row.id, snapshot.instances);
        rows.push({ ...row, seenOn: where, declared }); seen.add(row.id);
        failures.push(...geometryFailures(surface, row, snapshot.instances, viewport).map((problem) => `${where}: ${problem}`));
      }
    }
  };
  const closeWindows = async () => {
    // A phone sheet (the Sounds sheet in an interim panel) covers the desk with its scrim: dismiss it first.
    for (const scrim of await page.locator(".cs-scrim").all()) await scrim.click({ force: true, position: { x: 4, y: 4 } }).catch(() => undefined);
    for (const button of await page.locator('.desk-window:not([hidden]) .desk-window-actions button[aria-label^="Close "]').all()) await button.click();
  };
  await closeWindows();
  for (const w of surface.windows) {
    if (w.status !== "built") { missing.push(`${w.id}: ${w.status}`); continue; }
    await page.evaluate(async (id: string) => { await window.__sag!.open(id); }, w.id);
    await harvest(w.id); await closeWindows();
  }
  // Menu entries and the source shelf are drawn only when their UI is opened.
  for (const menu of [...new Set(surface.commands.map((c) => c.menu))]) {
    await page.locator(".desk-windowbar > .desk-menu-anchor > button").filter({ hasText: new RegExp(`^${menu}$`) }).click();
    await harvest(`menu:${menu}`); await page.keyboard.press("Escape");
  }
  await page.evaluate(async () => { await window.__sag!.act("c:cables.wire", { type: "click" }); });
  await harvest("cable sources");
  await page.evaluate(async () => { await window.__sag!.act("c:cables.wire", { type: "click" }); });
  // Open every node already in the check song. Missing module types are reported until the
  // server permits the bridge; never switch away from Browser checks.
  const instances = await page.evaluate(() => window.__sag!.surface().instances);
  for (const module of surface.modules) {
    let node = instances.find((n: { module: string }) => n.module === module.id);
    if (!node) {
      try {
        const state = await request("song.get"); revision = state.revision;
        const fixture = geometryFixture(state.song, { ...module, version: JSON.parse(readFileSync(new URL(`../public/wam/${module.id}/descriptor.json`, import.meta.url), "utf8")).version });
        await request("song.apply", { baseRevision: revision, idempotencyKey: `sag-geometry-${crypto.randomUUID()}`, commands: fixture.commands, label: `Geometry fixture ${module.name}` });
        cleanupCommands.push(...fixture.cleanup);
        const now = await page.evaluate(() => window.__sag!.surface().instances);
        node = now.find((n: { module: string }) => n.module === module.id);
      } catch (e) { missing.push(`${module.id}: ${String(e)}`); failures.push(`Sweep incomplete: ${module.id}`); continue; }
    }
    await page.evaluate(async (id: string) => { await window.__sag!.open(id); }, sagIds.window("plugin", node.address));
    await page.waitForTimeout(300);
    // Selected band/operator/pad decks are UI state; visit their named keys without changing parameters.
    const windowId = sagIds.window("plugin", node.address);
    await harvest(module.id, windowId);
    // Reveal every declared editable parameter, including empty EQ bands, without turning
    // bands on or adding notes. Actual rects for absent controls remain honestly absent.
    for (const param of module.parameters.filter((p) => p.editable)) {
      const id = sagIds.parameter(node.address, param.name);
      await page.evaluate(async (id: string) => { await window.__sag!.open(id); }, id);
      await harvest(`${module.id}:${param.name}`, windowId, id);
    }
    const tabs = page.locator('.desk-plugin-face [role="tab"], .desk-plugin-face .pf-fm-operator, .desk-plugin-face .pf-drumkit-pad');
    for (const tab of await tabs.all()) { await tab.click(); await harvest(`${module.id}:${await tab.getAttribute("aria-label") ?? await tab.textContent()}`, windowId); }
    for (const param of module.parameters) { const id = sagIds.parameter(node.address, param.name); if (!seen.has(id)) missing.push(`${id}: not drawn (${param.placement})`); }
    await closeWindows();
  }
  for (const c of surface.commands) if (!seen.has(c.id)) missing.push(`${c.id}: not drawn`);
} catch (e) { failures.push(String(e)); }
finally {
  // Remove only the fixture nodes we added, through the same command bridge, against its
  // current revision. Never overwrite the song with a snapshot or undo someone else's edit.
  if (cleanupCommands.length) {
    try {
      // Through `request`, which checks it is still the Browser checks song (an inline helper in page.evaluate breaks under tsx's __name).
      const state = await request("song.get") as { revision: number };
      const cleanup = await request("song.apply", { baseRevision: state.revision, idempotencyKey: `sag-cleanup-${crypto.randomUUID()}`, commands: cleanupCommands, label: "Remove SAG geometry fixtures" }).then(() => ({ ok: true }), () => ({ ok: false }));
      if (!cleanup.ok) failures.push("Fixture cleanup refused: coordinator must remove sag-* fixture nodes on Browser checks.");
    } catch (e) { failures.push(`Fixture cleanup: ${String(e)}`); }
  }
  await browser.close();
  mkdirSync(".sag", { recursive: true });
  writeFileSync(".sag/surface-geometry.json", `${JSON.stringify({ url: url.href, song: checkSong, viewport, hitMin: 20, counts: surface.counts, controls: rows, declaredButNotDrawn: missing, failures: [...new Set(failures)] }, null, 2)}\n`);
}
console.log(JSON.stringify({ measured: rows.length, missing: missing.length, failures: [...new Set(failures)] }, null, 2));
process.exitCode = failures.length ? 1 : 0;
