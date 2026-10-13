import { splitCanvasId } from "../schema/chaincanvas.ts";
import { canvasParam } from "./source.ts";

/** Persisted cable names remain cc:x + p; one composite unit receives x/p. */
export function canvasTarget(owner: string, node: string, param: string): { key: string; param: string } {
  const inner = splitCanvasId(node);
  return inner ? { key: `${owner}/${inner.canvas}`, param: canvasParam(inner.node, param) } : { key: `${owner}/${node}`, param };
}
