import { useEffect, useRef, useState, type ReactNode } from "react";
import type { WindowBodyProps } from "../bodies.ts";
import { useWorkspace } from "../workspace.ts";

export function ToolShell({ window: win, children }: WindowBodyProps & { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(win.w);
  const focused = useWorkspace((state) => state.focused === win.id && !win.minimised);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setWidth(entry.contentRect.width); });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <div ref={root} className={`desk-tool${focused ? " cs-app" : ""}`} data-compact={width < 480}>
    <div className="desk-tool-content">{children}</div>
  </div>;
}
