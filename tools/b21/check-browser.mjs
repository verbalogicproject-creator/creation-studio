// Run with B21_DISPOSABLE=1 against a server using a disposable STUDIO_DATA folder.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, writeFile } from "node:fs/promises";
if (process.env.B21_DISPOSABLE !== "1") throw Error("Use a disposable server and B21_DISPOSABLE=1.");
const require = createRequire("/root/pw/package.json");
const { chromium } = require("playwright-core");
const base = "http://127.0.0.1:5174";
const out = new URL("./artifacts/", import.meta.url); await mkdir(out, { recursive: true });
const browser = await chromium.launch({ args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 412, height: 900 }, isMobile: true, hasTouch: true });
const errors = []; page.on("pageerror", e => errors.push(e.message));
const ctl = id => page.locator(`[data-ctl="${id}"]`);
const command = async (verb, args = {}) => {
  const res = await fetch(`${base}/api/dev/bridge/command`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ verb, args }) });
  const reply = await res.json(); assert.equal(res.status, 200, JSON.stringify(reply));
  assert.equal(reply.ok, true, JSON.stringify(reply)); return reply.result;
};
const state = () => command("song.get");
const edit = async commands => { const s = await state(); return command("song.apply", { baseRevision: s.revision, idempotencyKey: `b21-${crypto.randomUUID()}`, commands }); };
const applied = async (key, param) => (await command("engine.applied", { key, param })).value;
const initialCutoff = Math.round(300 * (2400 / 300) ** .25);
try {
  await page.goto(`${base}/#synth`, { waitUntil: "networkidle" });
  await ctl("start.audio").tap(); await ctl("view.rack").waitFor({ timeout: 60000 });
  await ctl("header.dev").tap(); await ctl("dev.agent").tap(); await page.waitForTimeout(1000); await ctl("dev.close").tap();
  await ctl("rack.add").tap(); await ctl("addtrack.acid").tap();
  const acid = (await state()).song.channels.find(c => c.instrument?.nodes[0]?.module.id === "acid").id;
  await edit([
    { op: "add", coll: "surface/controls", item: { id: "b21-slider", type: "slider", name: "B21 cutoff", x: 0, y: 0, w: 2, h: 1, value: .25 } },
    { op: "add", coll: "connections", item: { id: "b21-cutoff", source: { kind: "control", ref: "b21-slider" }, target: { kind: "instrument", channel: acid, param: "cutoff" }, min: 300, max: 2400, mode: "set", smoothMs: 0 } },
  ]);
  await command("transport.play"); await page.waitForTimeout(1500);
  const initial = await applied(`${acid}/inst`, "cutoff");
  assert.ok(Math.abs(initial - initialCutoff) < 1, `log cutoff: expected ${initialCutoff}, got ${initial}`);
  await ctl("nav.mod").tap(); const slider = ctl("surface.b21-slider.fader"); await slider.scrollIntoViewIfNeeded();
  await slider.focus(); await page.keyboard.press("End"); await page.waitForTimeout(1200);
  assert.ok(Math.abs(await applied(`${acid}/inst`, "cutoff") - 2400) < .01);
  await command("song.undo"); await page.waitForTimeout(800);
  assert.ok(Math.abs(await applied(`${acid}/inst`, "cutoff") - initialCutoff) < 1);
  await command("song.redo"); await page.waitForTimeout(800);
  assert.ok(Math.abs(await applied(`${acid}/inst`, "cutoff") - 2400) < .01);
  await ctl("nav.rack").tap(); await ctl(`channel.${acid}.open`).tap();
  await page.waitForTimeout(1000);
  if (await ctl("sound.sheet").isVisible()) await ctl("sound.sheet.close").tap();
  const knob = ctl(`panel.${acid}.quick.cutoff`); await knob.scrollIntoViewIfNeeded();
  const beforeKnob = await state();
  const baseBefore = beforeKnob.song.channels.find(c => c.id === acid).instrument.nodes[0].state.params.cutoff;
  await knob.focus(); await page.keyboard.press("ArrowUp"); await page.waitForTimeout(1000);
  const afterKnob = await state();
  const baseAfter = afterKnob.song.channels.find(c => c.id === acid).instrument.nodes[0].state.params.cutoff;
  assert.equal(afterKnob.undoDepth, beforeKnob.undoDepth + 1);
  assert.ok(baseAfter > 800 && baseAfter < 2400, `Gesture must edit the 800 Hz base, got ${baseAfter}`);
  assert.ok(Math.abs(await applied(`${acid}/inst`, "cutoff") - 2400) < .01);
  await command("song.undo"); await page.waitForTimeout(800);
  assert.equal((await state()).song.channels.find(c => c.id === acid).instrument.nodes[0].state.params.cutoff, baseBefore);
  if (await ctl("sound.sheet").isVisible()) await ctl("sound.sheet.close").tap();
  await ctl("nav.fx").tap(); await ctl("hqfx.owner.bass").tap(); await ctl("hqfx.add.proeq").tap();
  await ctl("hqfx.bass.proeq.addband").tap(); await ctl("hqfx.bass.proeq.band.1.xy").tap();
  const pad = (await state()).song.surface.controls.find(c => c.type === "xy"); assert.ok(pad);
  await ctl("nav.mod").tap(); const xy = ctl(`surface.${pad.id}.xy`); await xy.scrollIntoViewIfNeeded();
  const box = await xy.boundingBox(); await page.mouse.move(box.x + box.width * .2, box.y + box.height * .7); await page.mouse.down();
  await page.mouse.move(box.x + box.width * .7, box.y + box.height * .3, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(1000);
  const frequency = await applied("bass/proeq", "b1_freq"); assert.ok(frequency > 0);
  await ctl("nav.fx").tap(); await ctl("hqfx.owner.bass").tap(); await page.waitForTimeout(800);
  const handle = page.locator('[data-band="1"]');
  assert.ok((await handle.getAttribute("aria-label")).includes(`${Math.round(frequency)} Hz`));
  const stats = await command("engine.stats"); const heard = await command("engine.observe", { ms: 1000 });
  assert.equal(heard.verdict, "sounding"); assert.deepEqual(errors, []);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({ path: new URL("412px.png", out).pathname });
  const result = { passed: true, acid, frequency, stats, heard, errors };
  await writeFile(new URL("browser.json", out), JSON.stringify(result, null, 2)); console.log(JSON.stringify(result, null, 2));
  await command("transport.stop");
} finally { await browser.close(); }
