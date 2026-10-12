// Coordinator only. Never invoked by worker tests; no server is started here.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { allNodes, addressKey, type Command, type Song } from "@creation-studio/synth";
import { geometryFixture } from "../src/desk/sag/geometry-fixtures.ts";
import { countUnderruns, gateReport, instrumentBudgetMs, instrumentKeys, instrumentSummary, judgeJourney, planKeys, type InstrumentResult } from "../src/desk/sag/keys-gate.ts";
import type { SagSurface } from "../src/desk/sag/surface.ts";
import type { Journey } from "../src/debug/director.ts";
import type {} from "../src/debug/dev-director.ts";
import type {} from "../src/desk/sag/live.ts";

const rawUrl = process.argv[2];
if (!rawUrl) throw new Error("Supply the local studio server URL.");
const url = new URL(rawUrl);
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) throw new Error("Keys gate requires a local studio server.");
const songId = readFileSync(resolve(homedir(), "pw/.check-song"), "utf8").trim();
if (!songId) throw new Error("~/pw/.check-song is empty.");
const surface: SagSurface = JSON.parse(readFileSync(new URL("../public/sag-surface.json", import.meta.url), "utf8"));
const instruments: InstrumentResult[] = surface.modules.filter((m) => m.category === "instrument").map((m) => ({ module: m.id, name: m.name, address: null, expected: 0, keys: [], failures: [] }));
const failures: string[] = [];
const cleanup: Command[] = [];
const totalDeadline = Date.now() + 510_000; // Leaves a minute for cleanup and browser shutdown.
let instrumentDeadline = totalDeadline;
const budget = () => {
  if (Date.now() >= totalDeadline) throw new Error("Total gate timeout (510 seconds)");
  if (Date.now() >= instrumentDeadline) throw new Error("Instrument timeout (scaled from its key count)");
};
const save = () => { mkdirSync(".sag", { recursive: true }); writeFileSync(".sag/keys-gate.json", `${JSON.stringify(gateReport(url.href, songId, instruments, failures), null, 2)}\n`); };
const requirePw = createRequire(resolve(homedir(), "pw/package.json"));
const { chromium } = requirePw("playwright-core");
// Playwright belongs to ~/pw, not the web application's dependency graph.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browser: any, page: any;
let verified = false;
let request: (verb: string, args?: object) => Promise<{ song: Song; revision: number }> = async () => { throw new Error("Bridge unavailable"); };
const watchdog = setTimeout(() => {
  failures.push("Hard timeout: browser shutdown forced; fixture cleanup may be incomplete");
  save();
  void browser?.close();
  process.exitCode = 1;
  // An unresponsive browser must not keep this gate alive beyond ten minutes.
  setTimeout(() => process.exit(1), 5000);
}, 570_000);
try {
  // Validate before launching: empty storage must never create or open another song.
  const stored = await fetch(`${url.origin}/api/songs/${encodeURIComponent(songId)}`, { signal: AbortSignal.timeout(8000) }).then((r) => {
    if (!r.ok) throw new Error(`Check song HTTP ${r.status}`);
    return r.json();
  });
  if ((stored.song ?? stored).title !== "Browser checks") throw new Error("Check-song id does not name Browser checks. Refusing to open a page.");
  browser = await chromium.launch({ headless: true, channel: "chrome", timeout: 15000 });
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await context.addInitScript((id: string) => {
    localStorage.setItem("creation-studio.synth.song", id);
    localStorage.removeItem(`creation-studio.desk.workspace.${encodeURIComponent(id)}`);
  }, songId);
  page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error: Error) => failures.push(`Page error: ${error.message}`));
  url.searchParams.set("desk", "1"); url.searchParams.set("dev", "1"); url.hash = "synth";
  await page.goto(url.href, { waitUntil: "networkidle", timeout: 20000 });
  await page.waitForFunction(() => !!window.__sag && !!window.__director);
  const assertSong = async () => {
    const state = await page.evaluate(() => window.__sag!.surface().song);
    if (state.id !== songId || state.name !== "Browser checks") { verified = false; throw new Error("Song changed: refusing further actions"); }
  };
  await assertSong(); verified = true;
  request = async (verb, args = {}) => {
    await assertSong();
    const reply = await page.evaluate(async ({ verb, args }: { verb: string; args: object }) => {
      const response = await fetch("/api/dev/bridge/command", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ verb, args }), signal: AbortSignal.timeout(8000) });
      return { status: response.status, data: await response.json() };
    }, { verb, args });
    if (reply.status !== 200 || !reply.data.ok) throw new Error(reply.data.error ?? "Enable STUDIO_DEV_BRIDGE=1 for fixtures");
    return reply.data.result;
  };
  const open = async (id: string) => {
    budget(); await assertSong();
    await page.evaluate(async (id: string) => { await window.__sag!.open(id); }, id);
    await page.waitForFunction((id: string) => window.__sag!.list().some((r) => r.id === id && r.drawn), id, { timeout: 5000 });
  };
  const act = async (id: string, action: object, checkBudget = true) => {
    if (checkBudget) budget();
    await assertSong();
    const result = await page.evaluate(async ({ id, action }: { id: string; action: Parameters<NonNullable<Window["__sag"]>["act"]>[1] }) => window.__sag!.act(id, action), { id, action });
    if (!result.ok) throw new Error(result.error ?? `SAG refused ${id}`);
  };
  // A face can open the Sounds sheet by itself (the interim panels do on first view); its scrim then blocks every click.
  const dismissSheets = async () => { await page.evaluate(() => { document.querySelector<HTMLElement>('[data-ctl="sound.sheet.scrim"]')?.click(); }); };
  // Same disposable-page consent as sag-geometry; all three bridge locks still apply.
  await open("w:dev");
  const consent = page.locator('[data-ctl="dev.agent"]');
  if (await consent.isEnabled()) {
    if (await consent.getAttribute("aria-pressed") !== "true") await consent.click();
    await page.waitForFunction(async () => (await (await fetch("/api/dev/bridge/status", { signal: AbortSignal.timeout(3000) })).json()).connected, undefined, { timeout: 8000 });
  }
  // The real start control supplies Chrome's user activation. Arming and SAG never fake it.
  await assertSong();
  const startControl = page.locator('[data-ctl="start.audio"]');
  if (await startControl.count()) await startControl.click();
  else await page.locator('[data-ctl="transport.play"]').click(); // Desk Play calls startAudio inside this click.
  await page.waitForFunction(() => window.__director!.state().engine?.status === "ready", undefined, { timeout: 15000 });
  await assertSong();
  await page.locator('[data-ctl="transport.stop"]').click();
  for (const instrument of instruments) {
    if (!verified || Date.now() >= totalDeadline) { instrument.failures.push("Gate stopped before instrument"); continue; }
    instrumentDeadline = Math.min(totalDeadline, Date.now() + 30000); // Setup only; the key sweep gets a deadline scaled from its key count.
    try {
      let state = { song: (stored.song ?? stored) as Song, revision: 0 };
      let node = [...allNodes(state.song)].find((n) => n.node.module.id === instrument.module && n.address.patch === "instrument" && n.address.owner.kind === "channel");
      if (!node) {
        state = await request("song.get");
        const descriptor = JSON.parse(readFileSync(new URL(`../public/wam/${instrument.module}/descriptor.json`, import.meta.url), "utf8"));
        const fixture = geometryFixture(state.song, { id: instrument.module, name: instrument.name, category: "instrument", version: descriptor.version });
        await request("song.apply", { baseRevision: state.revision, idempotencyKey: `keys-fixture-${crypto.randomUUID()}`, commands: fixture.commands, label: `Keys fixture ${instrument.name}` });
        cleanup.push(...fixture.cleanup);
        state = await request("song.get");
        node = [...allNodes(state.song)].find((n) => addressKey(n.address) === addressKey(fixture.address));
      }
      if (!node || node.address.owner.kind !== "channel") throw new Error("Instrument fixture was not installed");
      const address = addressKey(node.address), channel = node.address.owner.id;
      instrument.address = address;
      const windowId = `w:plugin:${address}`;
      await dismissSheets();
      await open("w:midi");
      const arm = page.getByRole("button", { name: "Armed track", exact: true });
      await assertSong(); await dismissSheets(); await arm.click();
      const channelIndex = state.song.channels.filter((c) => c.kind === "instrument").findIndex((c) => c.id === channel);
      if (channelIndex < 0) throw new Error("Track absent from arm choices");
      await arm.locator("..").getByRole("option").nth(channelIndex + 1).click();
      await page.waitForFunction((channel: string) => window.__director!.state().live?.armed === channel, channel);
      await act("c:view.keys", { type: "click" });
      await page.waitForFunction(() => window.__director!.state().midi?.keys === true);
      await open(windowId);
      await dismissSheets();
      await page.waitForFunction((address: string) => {
        const face = [...document.querySelectorAll<HTMLElement>(".desk-plugin")].find((e) => e.dataset.node === address);
        return !!face && !face.querySelector(".desk-plugin-pending");
      }, address, { timeout: 5000 });
      // Surface rows are the face's actual strip, including the terminal octave key.
      const drawn = await page.evaluate(() => window.__sag!.list());
      const octave = await page.evaluate(() => Number(window.__director!.state().midi.octave));
      const keys = instrumentKeys(surface, instrument.module, address, drawn, octave);
      // A face without a strip is informational: its keys are played through the computer keys.
      if (!keys.some((k) => k.source === "face")) instrument.noKeyStrip = true;
      const plan = planKeys(keys);
      instrument.expected = plan.light.length + plan.shared.length;
      instrument.underruns = 0;
      instrumentDeadline = Math.min(totalDeadline, Date.now() + instrumentBudgetMs(instrument.expected));
      for (const mode of ["light", "shared"] as const) {
        try {
          budget(); await assertSong(); await dismissSheets();
          await page.locator('[data-ctl="transport.stop"]').click();
          if (mode === "shared") await page.locator('[data-ctl="transport.play"]').click();
          await page.waitForFunction(({ channel, mode }: { channel: string; mode: string }) => {
            const state = window.__director!.state(), live = state.live;
            return live?.armed === channel && live.mode === mode && state.engine?.playing === (mode === "shared") && (mode === "light" ? live.workletArmed === true : live.monitoring === true);
          }, { channel, mode }, { timeout: 8000 });
          for (const key of mode === "light" ? plan.light : plan.shared) {
            budget();
            const previous: string[] = await page.evaluate(() => window.__director!.getState().journeys.map((j) => j.id));
            let journey: Journey | undefined, actionError: string | undefined;
            const action = key.source === "face" ? { note: key.note } : { key: key.key };
            const pressAction = key.source === "face" ? { ...action, velocity: 100 } : action; // Velocity belongs to a press only: the bridge refuses it on a release.
            try {
              await act(key.id, { type: "press", ...pressAction });
              await page.waitForFunction(({ previous, pitch }: { previous: string[]; pitch: number }) => window.__director!.getState().journeys.some((j) => j.kind === "note" && !previous.includes(j.id) && j.stages.some((s) => s.name === "input" && s.detail?.includes(`note ${pitch},`)) && j.done), { previous, pitch: key.note }, { timeout: 3500 });
            } catch (e) { actionError = String(e); }
            finally {
              try { await act(key.id, { type: "release", ...action }, false); }
              catch (e) { actionError = `${actionError ?? ""} Release: ${String(e)}`; }
            }
            journey = await page.evaluate(({ previous, pitch }: { previous: string[]; pitch: number }) => window.__director!.getState().journeys.find((j) => j.kind === "note" && !previous.includes(j.id) && j.stages.some((s) => s.name === "input" && s.detail?.includes(`note ${pitch},`))), { previous, pitch: key.note });
            // Underruns are headless Chrome's own: counted, never a key failure.
            instrument.underruns = (instrument.underruns ?? 0) + countUnderruns(await page.evaluate((previous: string[]) => window.__director!.getState().journeys.filter((j) => !previous.includes(j.id)), previous));
            const judgement = judgeJourney(journey);
            if (actionError) { judgement.complete = false; judgement.brokenStage ??= "SAG"; judgement.detail = `${judgement.detail ?? ""} ${actionError}`.trim(); }
            const collaborativeReport = !judgement.complete ? await page.evaluate(() => window.__director!.report()) : undefined;
            instrument.keys.push({ ...key, mode, ...judgement, ...(collaborativeReport ? { collaborativeReport } : {}) });
            if (collaborativeReport) console.log(`${instrument.module} ${mode} ${key.key ?? key.note}\n${collaborativeReport}`);
          }
        } catch (e) {
          instrument.failures.push(`${mode}: ${String(e)}`);
          const report = await page.evaluate(() => window.__director!.report()).catch(() => "Director unavailable");
          instrument.failures.push(report); console.log(report);
        }
      }
    } catch (e) {
      instrument.failures.push(String(e));
      if (verified) {
        const report = await page.evaluate(() => window.__director!.report()).catch(() => "Director unavailable");
        instrument.failures.push(report); console.log(report);
      }
    } finally {
      // Reset transient player state between instruments; never edit notes or performance data.
      if (verified) {
        await assertSong().catch((e: unknown) => instrument.failures.push(String(e)));
      }
      if (verified) {
        await dismissSheets().catch(() => undefined);
        await page.locator('[data-ctl="transport.stop"]').click().catch((e: unknown) => instrument.failures.push(`Stop: ${String(e)}`));
        const keysOn = await page.evaluate(() => window.__director!.state().midi?.keys === true).catch(() => false);
        if (keysOn) await page.evaluate(async () => { await window.__sag!.act("c:view.keys", { type: "click" }); }).catch((e: unknown) => instrument.failures.push(`Keys off: ${String(e)}`));
      }
      console.table([instrumentSummary(instrument)]); save();
    }
  }
} catch (e) { failures.push(String(e)); }
finally {
  instrumentDeadline = Infinity;
  if (cleanup.length) {
    try {
      const state = await request("song.get");
      await request("song.apply", { baseRevision: state.revision, idempotencyKey: `keys-cleanup-${crypto.randomUUID()}`, commands: cleanup, label: "Remove keys gate fixtures" });
    } catch (e) { failures.push(`Fixture cleanup refused: ${String(e)}. Remove only this run's sag-* fixtures on Browser checks.`); }
  }
  try { await browser?.close(); } catch (e) { failures.push(`Browser shutdown: ${String(e)}`); }
  clearTimeout(watchdog);
  save();
}
console.table(instruments.map(instrumentSummary));
const report = gateReport(url.href, songId, instruments, failures);
console.log(`Keys gate ${report.passed ? "PASS" : "FAIL"}: .sag/keys-gate.json`);
process.exitCode = report.passed ? 0 : 1;
