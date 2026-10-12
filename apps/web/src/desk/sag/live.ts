import { sourceGesture } from "./source.ts";
import { sagBridgeFor } from "./bindings.ts";
import { knownIdentity } from "./known.ts";
import { sourceAnchor } from "../cables/anchors.ts";
import { cableSourceChoices } from "../panels/model.ts";
import { setWiring } from "../../pages/Synth/wire.ts";
import { stripGesture } from "./strip.ts";
import { addressKey, allNodes, type NodeAddress, type WindowRef } from "@creation-studio/synth";
import { SAG_REVEAL } from "@creation-studio/plugin-ui";
import type { ParamBridge } from "@creation-studio/plugin-ui";
import { synthStore, type SynthStore } from "../../pages/Synth/store.ts";
import { studioBridge, type BridgeEngine } from "../../pages/Synth/pluginbridge.ts";
import { bridgeStore } from "../../pages/Synth/bridge-client.ts";
import { requireReady } from "../../pages/Synth/audio.ts";
import { director, collaborativeReport } from "../../debug/director.ts";
import { workspaceStore, openPlugin, openGlassbox } from "../workspace.ts";
import { glassboxTargetOf, isGlassboxIdentity } from "../glassbox/ids.ts";
import { isEarsIdentity } from "../ears/ids.ts";
import { WINDOWS, COMMANDS } from "../registry.ts";
import { specOf } from "../catalog.ts";
import { buildSurface } from "./surface.ts";
import { findControls } from "./find.ts";
import { sagIds, windowRefKey } from "./ids.ts";
import { setParameter } from "./act.ts";
import { SAG_ACTION, type SagAction } from "../../../../server/src/bridge-verbs.ts";

import { requireAgentWindow } from "./windows.ts";

const box = (r: DOMRect) => ({ x: r.x, y: r.y, width: r.width, height: r.height });
export type SagRect = ReturnType<typeof box>;
export type SagRow = { id: string; window: string | null; name: string; value: string | null; drawn: boolean; visible: boolean; rect: SagRect; interactiveRect: SagRect };
const interactive = 'button, input, textarea, [role="slider"], [role="switch"], [role="radiogroup"], [role="option"], [tabindex]';

/** An SVG stroke (a straight cable's hit path) is clickable across its width, which its bounding box leaves out: add half the stroke on each side. */
function stroked(el: Element, style: CSSStyleDeclaration, r: SagRect): SagRect {
  if (!("getScreenCTM" in el) || style.stroke === "none" || !["path", "line", "polyline"].includes(el.tagName)) return r;
  const half = (parseFloat(style.strokeWidth) || 0) / 2 * Math.abs((el as SVGGraphicsElement).getScreenCTM()?.a ?? 1);
  return { x: r.x - half, y: r.y - half, width: r.width + 2 * half, height: r.height + 2 * half };
}

/** Measures the element carrying the identity, never infers layout from declarations. */
export function listSurface(doc: Document, filter?: string): SagRow[] {
  return [...doc.querySelectorAll<HTMLElement>("[data-sag-id]")].filter((el) => !filter || el.dataset.sagId!.includes(filter)).map((el) => {
    const style = doc.defaultView!.getComputedStyle(el), rect = stroked(el, style, box(el.getBoundingClientRect()));
    const drawn = el.getClientRects().length > 0 && style.visibility !== "hidden" && style.display !== "none" && !el.closest("[hidden], .is-minimised, .is-detached");
    const visible = drawn && rect.width > 0 && rect.height > 0 && rect.x + rect.width > 0 && rect.y + rect.height > 0 && rect.x < doc.defaultView!.innerWidth && rect.y < doc.defaultView!.innerHeight;
    const hit = el.matches(interactive) ? el : el.querySelector<HTMLElement>(interactive) ?? el;
    const window = el.closest(".desk-window")?.querySelector<HTMLElement>(".desk-titlebar[data-sag-id]")?.dataset.sagId ?? null;
    return { id: el.dataset.sagId!, window, name: el.getAttribute("aria-label") ?? el.textContent?.replace(/\s+/g, " ").trim().slice(0, 160) ?? "", value: el.getAttribute("aria-valuetext") ?? el.getAttribute("aria-valuenow") ?? el.getAttribute("aria-checked") ?? el.getAttribute("aria-pressed") ?? el.querySelector('[aria-checked="true"]')?.textContent?.trim() ?? (el.tagName === "INPUT" ? (el as HTMLInputElement).value : null), drawn, visible, rect, interactiveRect: hit === el ? rect : box(hit.getBoundingClientRect()) };
  });
}

/** Resolve against real song addresses; owner/node ids need not be split or lowercased. */
function parameter(id: string, song: ReturnType<SynthStore["getState"]>["song"]): { address: NodeAddress; param: string } | undefined {
  for (const { address } of allNodes(song)) {
    const prefix = sagIds.parameter(addressKey(address), "");
    if (id.startsWith(prefix)) return { address, param: id.slice(prefix.length) };
  }
  return undefined;
}
const settled = () => new Promise<void>((resolve) => {
  let first: number | undefined, second: number | undefined;
  const finish = () => { clearTimeout(timer); if (first !== undefined) globalThis.cancelAnimationFrame?.(first); if (second !== undefined) globalThis.cancelAnimationFrame?.(second); resolve(); };
  const timer = setTimeout(finish, 50); // A background tab must still reply within the bridge budget.
  first = requestAnimationFrame(() => { second = requestAnimationFrame(finish); });
});

export function createSag(doc: Document, command: (id: string) => void | Promise<void>, allowed: () => boolean, deps: { store?: SynthStore; engine?: BridgeEngine; openPlugin?: typeof openPlugin } = {}) {
  const store = deps.store ?? synthStore;
  const check = () => { if (!allowed()) throw new Error("Desk agent control is off."); };
  const surface = buildSurface();
  const notes = new Map<string, { bound: ReturnType<typeof studioBridge>; held: Set<number> }>();
  const releaseNotes = () => { for (const { bound, held } of notes.values()) { for (const pitch of held) bound.bridge.audition?.noteOff(pitch); bound.dispose(); } notes.clear(); };
  const instances = () => [...allNodes(store.getState().song)].map(({ address, node }) => ({ address: addressKey(address), module: node.module.id }));
  const faceControl = (id: string) => {
    if (!knownIdentity(surface, id, instances())) return undefined;
    for (const { address, node } of allNodes(store.getState().song)) for (const action of surface.auxiliary.face.actions) {
      const base = sagIds.face(action, addressKey(address));
      if (id === base || id.startsWith(`${base}#`)) return { address, node, action, ref: id.slice(base.length + 1) };
    }
    return undefined;
  };
  const element = (id: string) => [...doc.querySelectorAll<HTMLElement>("[data-sag-id]")].filter((e) => e.dataset.sagId === id).find((e) => {
    const style = doc.defaultView?.getComputedStyle(e);
    return e.getClientRects().length > 0 && style?.visibility !== "hidden" && style?.display !== "none" && !e.closest("[hidden], .is-minimised, .is-detached");
  });
  const withBridge = async <T,>(id: string, use: (bridge: ParamBridge, param: string) => Promise<T>): Promise<T> => {
    const p = parameter(id, store.getState().song);
    if (!p) throw new Error("Unknown parameter identity.");
    const node = [...allNodes(store.getState().song)].find((x) => addressKey(x.address) === addressKey(p.address))!.node;
    const spec = specOf(node.module.id);
    if (!spec || !spec.params.some((x) => x.name === p.param)) throw new Error("Unknown module parameter.");
    const owner = element(id)?.closest<HTMLElement>(".desk-plugin")?.dataset.bridgeOwner;
    const borrowed = owner ? sagBridgeFor(owner) : undefined;
    if (borrowed) return use(borrowed, p.param);
    const bound = studioBridge(p.address, spec, { source: "agent", store, engine: deps.engine });
    try { return await use(bound.bridge, p.param); } finally { bound.dispose(); }
  };
  const open = async (id: string) => {
    check();
    const openingSong = store.getState().song.id;
    let win: string | undefined;
    const p = parameter(id, store.getState().song);
    if (p) {
      const node = [...allNodes(store.getState().song)].find((x) => addressKey(x.address) === addressKey(p.address))!.node;
      if (!specOf(node.module.id)?.params.some((x) => x.name === p.param)) throw new Error("Unknown parameter.");
      requireAgentWindow("plugin");
      (deps.openPlugin ?? openPlugin)(p.address);
    } else if (id.startsWith("w:")) {
      const def = WINDOWS.find((w) => id === sagIds.window(w.type) || id.startsWith(`${sagIds.window(w.type)}:`));
      if (!def || def.status !== "built") throw new Error("This window is not built.");
      requireAgentWindow(def.type);
      const refId = id.slice(sagIds.window(def.type).length + 1);
      let ref: WindowRef = { kind: "song" };
      if (refId) {
        const old = workspaceStore.getState().windows.find((w) => w.type === def.type && windowRefKey(w.ref) === refId);
        const node = [...allNodes(store.getState().song)].find((x) => addressKey(x.address) === refId);
        if (old) ref = old.ref;
        else if (node && (def.type === "plugin" || def.type === "instrument")) ref = { kind: "node", address: node.address };
        else if (def.type === "instrument" && store.getState().song.channels.some((c) => c.id === refId)) ref = { kind: "channel", id: refId };
        else if ((def.type === "roll" || def.type === "steps") && store.getState().song.patterns.some((p) => p.id === refId)) ref = { kind: "pattern", id: refId };
        else if (def.type === "shape" && store.getState().song.shapes.some((p) => p.id === refId)) ref = { kind: "shape", id: refId };
        else throw new Error("Unknown window target.");
      }
      win = workspaceStore.getState().open(def.type, ref);
    } else if (id.startsWith("c:")) {
      if (COMMANDS.some((c) => sagIds.command(c.id) === id)) {
        for (const w of WINDOWS.filter((w) => sagIds.command(w.command) === id)) requireAgentWindow(w.type);
        return { ok: true, id, window: null };
      }
      const face = faceControl(id);
      const action = surface.auxiliary.window.actions.find((a) => id.startsWith(`c:window.${a}:`));
      if (isEarsIdentity(id)) {
        requireAgentWindow("ears");
        if (id === "c:ears.open-microphone") throw new Error("Open microphone requires your own click.");
        win = workspaceStore.getState().open("ears");
      }
      else if (isGlassboxIdentity(id)) {
        requireAgentWindow("glassbox");
        const target = glassboxTargetOf(id);
        if (target) openGlassbox(target);
        win = workspaceStore.getState().open("glassbox");
      }
      else if (face) { requireAgentWindow("plugin"); (deps.openPlugin ?? openPlugin)(face.address); }
      else if (action && knownIdentity(surface, id, instances())) await open(`w:${id.slice(`c:window.${action}:`.length)}`);
      else throw new Error("Unknown command.");
    } else if (id.startsWith("s:")) { requireAgentWindow("mixer"); win = workspaceStore.getState().open("mixer"); }
    else if (id.startsWith("src:")) {
      if (!cableSourceChoices(store.getState().song).some((c) => sagIds.source(sourceAnchor(c.source)) === id)) throw new Error("Unknown cable source.");
      setWiring(true);
    } else if (id.startsWith("b:")) {
      const item = [...doc.querySelectorAll<HTMLElement>("[data-sag-id]")].find((e) => e.dataset.sagId === id);
      if (!item) throw new Error("Browser item is absent from the current library view.");
      for (let parent = item.parentElement; parent; parent = parent.parentElement) if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
    else if (!element(id)) throw new Error("This identity is not drawn and has no known opener.");
    if (win) { const ws = workspaceStore.getState(); if (ws.windows.find((w) => w.id === win)?.detached) ws.attach(win); ws.focus(win); }
    else if (p && !deps.openPlugin) { const ws = workspaceStore.getState(), host = ws.windows.find((w) => w.id === ws.focused); if (host?.detached) ws.attach(host.id); }
    // Window renders and face presets may settle later. Wait for the identity within the bridge reply budget.
    const until = performance.now() + 1800;
    const awaitsFace = !!p || !!faceControl(id) || isGlassboxIdentity(id) || isEarsIdentity(id);
    do { await settled(); check(); if (store.getState().song.id !== openingSong) throw new Error("The song changed while opening this identity."); if (p) doc.dispatchEvent(new CustomEvent(SAG_REVEAL, { detail: { address: addressKey(p.address), param: p.param } })); if (element(id)) break; } while ((awaitsFace || !!win) && performance.now() < until);
    await settled();
    check();
    if (store.getState().song.id !== openingSong) throw new Error("The song changed while opening this identity.");
    const el = element(id);
    if (id.startsWith("w:") && !el) return { ok: false, id, reason: "The window did not draw before the opening deadline.", window: null, drawn: false };
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
    el?.focus({ preventScroll: true });
    return { ok: true, id, window: el?.closest(".desk-window")?.querySelector<HTMLElement>(".desk-titlebar")?.dataset.sagId ?? null, drawn: !!el };
  };
  const find = (words: string) => {
    check();
    const present = listSurface(doc).filter((r) => !r.id.startsWith("p:")).map((r) => ({ id: r.id, name: r.name, words: [r.name, ...(r.window ? [r.window] : [])], ...(r.window ? { window: r.window } : {}) }));
    return findControls(surface, store.getState().song, words, present);
  };
  const act = async (id: string, raw: SagAction) => {
    check();
    const action = SAG_ACTION.parse(raw);
    if (!/^(p:|s:|c:|w:|b:|src:)/.test(id)) {
      const result = find(id);
      if (result.ambiguous || !result.candidates.length) return { ok: false, ...result, error: result.ambiguous ? "These words match more than one control. Choose an identity." : "No matching control." };
      id = result.candidates[0]!.id;
    }
    const journey = director.begin(action.type === "set" ? "gesture" : "command", `${id} ${action.type}`);
    let value: unknown = null;
    try {
      const songId = store.getState().song.id, sessionId = workspaceStore.getState().songId;
      const opened = await open(id);
      if (!opened.ok) throw new Error(opened.reason);
      check();
      if (store.getState().song.id !== songId || workspaceStore.getState().songId !== sessionId) throw new Error("The song changed while opening this control.");
      director.stage(journey, "resolve", true, id);
      if (action.type === "set") {
        if (id.startsWith("s:") || id.startsWith("src:")) {
          const bound = id.startsWith("s:") ? stripGesture(id, store, deps.engine) : sourceGesture(id, store);
          try { bound.gesture.set(bound.param, action.value); if (!await bound.gesture.commit()) throw new Error("The gesture was refused."); value = bound.get(); }
          catch (e) { bound.gesture.cancel(); throw e; }
        } else value = await withBridge(id, (bridge, param) => setParameter(bridge, param, action.value));
        director.stage(journey, "commit", true, String(value));
      } else if (action.type === "menu") {
        value = await withBridge(id, async (bridge, param) => {
          const item = bridge.menu?.items(param).find((i) => i.id === action.item);
          if (!item || item.disabled) throw new Error("Unavailable parameter menu action.");
          const result = await bridge.menu!.run(param, action.item);
          if (result !== true) throw new Error(result === false ? "Menu action refused." : result.problem);
          return result;
        });
      } else if (action.type === "click" && COMMANDS.some((c) => sagIds.command(c.id) === id)) {
        await command(id.slice(2));
      } else if (action.type === "press" || action.type === "release") {
        if (action.note !== undefined) {
          const p = parameter(id, store.getState().song);
          const node = [...allNodes(store.getState().song)].find((x) => sagIds.window("plugin", addressKey(x.address)) === id || sagIds.window("instrument", addressKey(x.address)) === id || (x.address.owner.kind === "channel" && sagIds.window("instrument", x.address.owner.id) === id));
          const face = faceControl(id);
          if (face?.action === "note" && Number(face.ref) !== action.note) throw new Error("The note does not match this key identity.");
          const address = p?.address ?? node?.address ?? faceControl(id)?.address;
          if (!address || address.patch !== "instrument") throw new Error("Notes require an instrument identity.");
          requireReady();
          const spec = specOf(node?.node.module.id ?? [...allNodes(store.getState().song)].find((x) => addressKey(x.address) === addressKey(address))!.node.module.id)!;
          const noteKey = addressKey(address);
          let slot = notes.get(noteKey);
          if (!slot) {
            const bound = studioBridge(address, spec, { store, engine: deps.engine });
            if (!bound.bridge.audition) { bound.dispose(); throw new Error("This instrument cannot audition notes."); }
            slot = { bound, held: new Set() }; notes.set(noteKey, slot);
          }
          if (action.type === "press") { if (!slot.held.has(action.note)) slot.bound.bridge.audition!.noteOn(action.note, action.velocity ?? 100); slot.held.add(action.note); }
          else { slot.bound.bridge.audition!.noteOff(action.note); slot.held.delete(action.note); }
          if (!slot.held.size) { slot.bound.dispose(); notes.delete(noteKey); }
          value = action.note;
        } else {
          const el = element(id);
          if (!el || !action.key) throw new Error("Key actions require a drawn identity and key.");
          el.dispatchEvent(new KeyboardEvent(action.type === "press" ? "keydown" : "keyup", { key: action.key, bubbles: true, cancelable: true }));
        }
      } else {
        const el = element(id);
        if (!el || el.getAttribute("aria-disabled") === "true" || (el instanceof HTMLButtonElement && el.disabled)) throw new Error("Control is absent or disabled.");
        if (el.getAttribute("role") === "radiogroup") throw new Error("Use set to choose a segmented parameter value.");
        el.click();
        await settled();
        const current = element(id) ?? el;
        value = current.getAttribute("aria-valuenow") ?? current.getAttribute("aria-pressed");
      }
      if (action.type === "click") { await settled(); const current = element(id); value = current?.getAttribute("aria-valuenow") ?? current?.getAttribute("aria-pressed") ?? current?.getAttribute("aria-checked") ?? value; }
      director.stage(journey, "act", true);
      return { ok: true, journey, value };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      director.stage(journey, "act", false, error);
      return { ok: false, journey, value, error };
    } finally { director.end(journey); }
  };
  return {
    dispose: releaseNotes,
    list: (filter?: string) => { check(); return listSurface(doc, filter); },
    find,
    open, act,
    surface: (filter?: string) => {
      check();
      return { declared: surface, live: listSurface(doc, filter), instances: instances(), song: { id: workspaceStore.getState().songId, name: store.getState().song.title } };
    },
    report: () => { check(); return collaborativeReport(); },
  };
}
export type Sag = ReturnType<typeof createSag>;
declare global { interface Window { __sag?: Sag } }

/** Page lifetime and consent lifetime both revoke old references, not only the global property. */
export function installSag(doc: Document, command: (id: string) => void | Promise<void>) {
  const view = doc.defaultView!;
  const dev = new URL(view.location.href).searchParams.get("dev") === "1";
  let mounted = true;
  const allowed = () => mounted && (dev || bridgeStore.getState().enabled);
  const sag = createSag(doc, command, allowed);
  const update = () => { if (allowed()) view.__sag = sag; else { sag.dispose(); if (view.__sag === sag) delete view.__sag; } };
  update();
  const off = bridgeStore.subscribe(update);
  const offSong = synthStore.subscribe((s, previous) => { if (s.song.id !== previous.song.id) sag.dispose(); });
  return () => { mounted = false; off(); offSong(); sag.dispose(); if (view.__sag === sag) delete view.__sag; };
}
export function liveSag(): Sag {
  if (!window.__sag) throw new Error("Open the desk with dev=1 or allow agent control.");
  return window.__sag;
}
