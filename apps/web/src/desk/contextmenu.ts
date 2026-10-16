// Right-click on the desk (DAW Wave 1, design rule R2): from the element under the cursor find the nearest object, say
// which kind it is and which ids it names, and give the verbs that kind offers (`OBJECT_VERBS`). Pure: the desk root's
// listener (Desk.tsx) feeds it the element and the song. Playlist and rack controls are named by their `data-ctl`, mixer
// strips by `data-strip`, parameters and strip controls by their SAG id, cables by `data-cable`, windows by `data-window`.
import type { Song } from "@creation-studio/synth";
import { COMMANDS, type DeskCommand } from "./registry.ts";
import { OBJECT_VERBS, type DeskObjectKind, type VerbTarget } from "./verbs.ts";

/** The part of an element the router reads, so a test can use plain objects. */
export type Probe = { getAttribute(name: string): string | null; parentElement: Probe | null; tagName?: string; isContentEditable?: boolean };

export type Route = {
  kind: DeskObjectKind;
  target: VerbTarget;
  /** What to put on the selection bus when this object is clicked (a clip, lane, rack row or strip). */
  select: { channel?: string; pattern?: string; lane?: string };
};

const TEXT_INPUT_TYPES = new Set(["", "text", "search", "number", "email", "url", "password", "tel"]);
/** Chrome's own menu stays for text the user can edit: text inputs, textareas and editable content. */
export function allowsNativeMenu(start: Probe | null): boolean {
  for (let el = start; el; el = el.parentElement) {
    const tag = el.tagName?.toUpperCase();
    if (tag === "TEXTAREA" || el.isContentEditable === true) return true;
    if (tag === "INPUT" && TEXT_INPUT_TYPES.has((el.getAttribute("type") ?? "").toLowerCase())) return true;
    if (el.getAttribute("contenteditable") === "" || el.getAttribute("contenteditable") === "true") return true;
  }
  return false;
}

/**
 * What the desk does with a right-click on this element: "native" leaves Chrome's menu (text fields); "inert" shows nothing
 * (a click inside an open menu); "own" leaves it to the control (a knob opens its parameter menu; the desk routes it only
 * if that menu declined); "route" opens the object's menu.
 */
export function contextAction(start: Probe | null): "native" | "inert" | "own" | "route" {
  if (allowsNativeMenu(start)) return "native";
  for (let el = start; el; el = el.parentElement) {
    if (el.getAttribute("role") === "menu") return "inert";
    if (el.getAttribute("data-param-port") !== null) return "own";
  }
  return "route";
}

/** The longest prefix of `rest` (split at dots, since ids may contain dots) that names something: "a.b.mute" gives "a.b". */
function leadingId(rest: string, exists: (id: string) => boolean): string | undefined {
  for (let end = rest.length; end > 0; end = rest.lastIndexOf(".", end - 1)) if (exists(rest.slice(0, end))) return rest.slice(0, end);
  return undefined;
}

const clipRoute = (song: Song, blockId: string): Route | undefined => {
  for (const lane of song.lanes) {
    const block = lane.blocks.find((b) => b.id === blockId);
    if (!block) continue;
    const pattern = song.patterns.find((p) => p.id === block.pattern);
    const channels = !pattern ? [] : pattern.kind === "audio" ? [pattern.channel] : pattern.kind === "midi" ? Object.entries(pattern.notes).filter(([id]) => song.channels.some((c) => c.id === id)).sort((a, b) => b[1].length - a[1].length).map(([id]) => id) : [];
    const channel = channels[0] ?? lane.channel ?? undefined;
    return { kind: "clip", target: { kind: "clip", lane: lane.id, block: block.id, pattern: block.pattern, ...(channel ? { channel } : {}) }, select: { lane: lane.id, pattern: block.pattern, ...(channel ? { channel } : {}) } };
  }
  return undefined;
};

const channelOf = (song: Song, owner: string): string | undefined => {
  const id = owner.startsWith("channel:") ? owner.slice(8) : undefined;
  return id !== undefined && song.channels.some((c) => c.id === id) ? id : undefined;
};

/** What one element is, by its own attributes; undefined when it names nothing the desk knows. */
function own(el: Probe, song: Song, focused: { id: string; type: string } | undefined): Route | undefined {
  const cable = el.getAttribute("data-cable");
  if (cable) return { kind: "cable", target: { kind: "cable", cable }, select: {} };
  const sag = el.getAttribute("data-sag-id");
  if (sag?.startsWith("p:")) {
    const at = sag.lastIndexOf("#");
    if (at > 2) return { kind: "knob", target: { kind: "knob", node: sag.slice(2, at), param: sag.slice(at + 1) }, select: {} };
  }
  const strip = sag?.startsWith("s:") ? sag.slice(2).split("/")[0] : el.getAttribute("data-strip");
  if (strip) {
    const channel = channelOf(song, strip);
    // Buses and the master have no track verbs: their strips show the bench menu rather than verbs that cannot act.
    if (channel) return { kind: "strip", target: { kind: "strip", channel }, select: { channel } };
  }
  const ctl = el.getAttribute("data-ctl");
  if (ctl === "playlist.range") {
    const a = el.getAttribute("data-range-start"), b = el.getAttribute("data-range-end");
    const start = Number(a), end = Number(b);
    if (a !== null && b !== null && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start) return { kind: "range", target: { kind: "range", range: { start, end } }, select: {} };
  }
  if (ctl?.startsWith("playlist.block.")) {
    const id = leadingId(ctl.slice(15), (b) => song.lanes.some((l) => l.blocks.some((x) => x.id === b)));
    const route = id === undefined ? undefined : clipRoute(song, id);
    if (route) return route;
  }
  // Notes in the roll and steps in the step sequencer: the note menu (Wave 2b). A roll note carries its id; a step acts on
  // the window's selection. The window is the focused editor, which the click has just focused.
  if (ctl?.startsWith("roll.note.") || ctl?.startsWith("droll.step.")) {
    const window = focused && (focused.type === "roll" || focused.type === "steps") ? focused.id : undefined;
    const note = ctl.startsWith("roll.note.") ? ctl.slice(10) : undefined;
    return { kind: "note", target: { kind: "note", ...(note ? { note } : {}), ...(window ? { window } : {}) }, select: {} };
  }
  const lane = ctl && /^playlist\.lane\.(\d+)(\.|$)/.exec(ctl);
  if (lane) {
    const found = song.lanes[Number(lane[1]) - 1];
    if (found) return { kind: "lane", target: { kind: "lane", lane: found.id, ...(found.channel ? { channel: found.channel } : {}) }, select: { lane: found.id, ...(found.channel ? { channel: found.channel } : {}) } };
  }
  if (ctl?.startsWith("channel.")) {
    const id = leadingId(ctl.slice(8), (c) => song.channels.some((x) => x.id === c));
    if (id !== undefined) return { kind: "rackrow", target: { kind: "rackrow", channel: id }, select: { channel: id } };
  }
  const type = el.getAttribute("data-window") ?? (sag?.startsWith("w:") ? sag.slice(2).split(":")[0] : undefined) ?? (sag?.startsWith("c:window.") ? sag.split(":")[1] : undefined);
  if (type) {
    const id = focused?.type === type ? focused.id : undefined;
    return { kind: "window", target: { kind: "window", ...(id ? { window: id } : {}) }, select: {} };
  }
  return undefined;
}

/**
 * The object under the cursor. `focused` is the window the press focused (Window.tsx focuses on pointer-down, which comes
 * before the contextmenu event), so a window verb acts on the window that was clicked. No match is the bench.
 */
export function routeOf(start: Probe | null, song: Song, focused?: { id: string; type: string }): Route {
  for (let el = start; el; el = el.parentElement) {
    const route = own(el, song, focused);
    if (route) return route;
  }
  return { kind: "bench", target: { kind: "bench" }, select: {} };
}

/** The registry entries a kind offers, in the order of `OBJECT_VERBS`. */
export function menuFor(kind: DeskObjectKind, commands: readonly DeskCommand[] = COMMANDS): DeskCommand[] {
  return OBJECT_VERBS[kind].map((id) => {
    const command = commands.find((c) => c.id === id);
    if (!command) throw new Error(`${kind} lists ${id}, which is not a command.`);
    return command;
  });
}
