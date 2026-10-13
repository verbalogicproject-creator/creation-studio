// What the Chain Canvas face needs from its host beyond a ParamBridge: the canvas's own data, a way to apply commands, the
// effect catalogue and the module specs. The bridge carries numbers; the graph is data, so it has its own small interface.
// The studio's adapter is apps/web/src/desk/plugin/CanvasFace.tsx; a test passes a plain object.
import type { Command } from "@creation-studio/synth";
import type { AnalysisFeed } from "../bridge.ts";
import type { CanvasRef, CatalogEntry, SpecOf } from "./model.ts";

export interface CanvasHost {
  ref: CanvasRef;
  /** The canvas node's module id and version (for `apply_preset`, which names the module it is for). */
  module: { id: string; version: string };
  /** The canvas node's raw `state.data` (graph, macros, mix, solo, and whatever else the engine keeps there). */
  data: Record<string, unknown>;
  /** The canvas node's saved parameters (`apply_preset` replaces them, so a data write sends them back). */
  params: Record<string, number>;
  catalog: readonly CatalogEntry[];
  specOf: SpecOf;
  /** Apply commands as ONE undo step. False when the store refused (it shows the words itself). */
  edit(label: string, commands: Command[]): boolean;
  /** Open the face of an inner effect (the plugin window addressed through the canvas). */
  openNode(node: string): void;
  /**
   * Put the canvas's spectrum tap on wire `edge` (the hidden `tap` parameter) and open the analysis feed of its tap output.
   * Stopping the feed puts the tap back. Absent, or undefined, when the engine has no tap yet or no free feed slot.
   */
  tap?(edge: string): AnalysisFeed | undefined;
}
