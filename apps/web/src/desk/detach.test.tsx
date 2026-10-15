import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { forwardContextMenu, menuPlacement } from "./detach.ts";
import { ContextMenu } from "./ContextMenu.tsx";
import { contextAction, menuFor, type Probe } from "./contextmenu.ts";

const fakeDoc = () => {
  const listeners = new Map<string, { fn: (e: never) => void; capture: unknown }[]>();
  return {
    listeners,
    addEventListener: (type: string, fn: (e: never) => void, capture?: unknown) => { listeners.set(type, [...(listeners.get(type) ?? []), { fn, capture }]); },
    removeEventListener: (type: string, fn: (e: never) => void) => { listeners.set(type, (listeners.get(type) ?? []).filter((l) => l.fn !== fn)); },
    fire: (type: string, event: object) => { for (const l of listeners.get(type) ?? []) l.fn(event as never); },
  };
};

describe("right-click in a detached window", () => {
  it("forwards the popup's contextmenu to the desk until removed", () => {
    const doc = fakeDoc(); const handle = vi.fn();
    const stop = forwardContextMenu(doc, handle);
    const event = { type: "contextmenu", clientX: 10, clientY: 20 };
    doc.fire("contextmenu", event);
    expect(handle).toHaveBeenCalledWith(event);
    expect(doc.listeners.get("contextmenu")![0]!.capture).toBe(true);
    stop(); doc.fire("contextmenu", event);
    expect(handle).toHaveBeenCalledOnce();
  });
  it("places the menu at the pointer in the popup's own coordinates, kept inside the popup", () => {
    const view = { innerWidth: 800, innerHeight: 500 };
    expect(menuPlacement(view, { clientX: 120, clientY: 90 })).toEqual({ x: 120, y: 90 });
    expect(menuPlacement(view, { clientX: 790, clientY: 495 })).toEqual({ x: 540, y: 240 });
    expect(menuPlacement({ innerWidth: 100, innerHeight: 100 }, { clientX: 50, clientY: 50 })).toEqual({ x: 0, y: 0 });
  });
  it("draws the desk's menu for the object under the pointer at those coordinates, and a text field keeps the browser's menu", () => {
    const html = renderToStaticMarkup(<ContextMenu label="Clip" commands={menuFor("clip")} onRun={() => {}} onClose={() => {}} x={120} y={90} />);
    expect(html).toContain("left:120px"); expect(html).toContain("top:90px"); expect(html).toContain('role="menu"');
    const field: Probe = { tagName: "INPUT", getAttribute: () => null, parentElement: null };
    expect(contextAction(field)).toBe("native");
  });
});
