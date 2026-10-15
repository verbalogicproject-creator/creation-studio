// The Psy Bass face inside a plugin's webview: the studio's own face, over the webview bridge (protocol v1,
// docs/design/plugin-webview-protocol.md). Built into one self-contained HTML file by scripts/build-vst.mjs.
import { createRoot } from "react-dom/client";
import { moduleSpec } from "@creation-studio/synth";
import { PsyBassFace } from "../src/instruments/psybass/index.ts";
import { createWebviewBridge, type WebviewHost, type WebviewReady, type WebviewReceiver } from "../src/vst/webview.ts";
import "../src/kit/kit.css";
import "../src/instruments/psybass/psybass-face.css";
import "@fontsource/barlow-condensed/latin-400.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-semi-condensed/latin-400.css";
import "@fontsource/barlow-semi-condensed/latin-500.css";

/** The module descriptor, inlined at build time (the face reads names, ranges, units and labels from it). */
declare const __PB_DESCRIPTOR__: unknown;

type PbWindow = Window & { __pb?: WebviewReceiver } & Partial<Record<string, (...args: unknown[]) => Promise<unknown>>>;
const w = window as unknown as PbWindow;

async function main() {
  const root = document.getElementById("root")!;
  try {
    const bound = (fn: string) => { const f = w[fn]; if (typeof f !== "function") throw new Error(`the plugin did not bind ${fn}`); return f; };
    const ready = (await bound("pb_ready")()) as WebviewReady;
    if (ready.protocol !== 1) throw new Error(`the plugin speaks protocol ${ready.protocol}, this face speaks 1`);
    const host: WebviewHost = { call: (fn, ...args) => bound(fn)(...args) };
    const { bridge, receive } = createWebviewBridge(moduleSpec("psybass", __PB_DESCRIPTOR__), host, ready);
    w.__pb = receive;
    createRoot(root).render(<PsyBassFace bridge={bridge} host="vst" />);
  } catch (e) {
    root.className = "pb-fault";
    root.textContent = `The Psy Bass face could not start: ${e instanceof Error ? e.message : String(e)}.`;
  }
}
void main();
