import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ParamBridge } from "../bridge.ts";
import { stateProps, type ForcedState } from "./state.ts";

/** A panel declares its ports; cable marks are read from the bridge, never from rendered controls. */
export type TabPanel = { id: string; label: string; params: readonly string[]; content: ReactNode; count?: number };
export type TabsProps = {
  bridge: ParamBridge; face: string; panels: readonly TabPanel[]; rail?: ReactNode;
  /** All panels share this height, including when controls wrap or a menu opens. */
  height?: number; state?: ForcedState; disabled?: boolean;
  /** Optional controlled choice, for hosts that reveal a port inside a hidden panel. */
  value?: string; onChange?: (id: string) => void;
};

export function tabForKey(ids: readonly string[], current: string, key: string): string | undefined {
  const i = Math.max(0, ids.indexOf(current));
  if (key === "Home") return ids[0];
  if (key === "End") return ids.at(-1);
  if (key === "ArrowRight") return ids[(i + 1) % ids.length];
  if (key === "ArrowLeft") return ids[(i + ids.length - 1) % ids.length];
  return undefined;
}

export function rememberedTab(face: string, ids: readonly string[]): string {
  try { const saved = localStorage.getItem(`pf-tab:${face}`); if (saved && ids.includes(saved)) return saved; } catch { /* Private/embedded hosts can refuse storage. */ }
  return ids[0] ?? "";
}

export function rememberTab(face: string, id: string): void {
  try { localStorage.setItem(`pf-tab:${face}`, id); } catch { /* The choice still holds for this face's lifetime. */ }
}

export const panelCabled = (bridge: ParamBridge, params: readonly string[]) => params.some((p) => (bridge.get(p).modulation?.cables ?? 0) > 0);

/** Deck tabs with automatic keyboard activation and one tab stop. Hidden panels remain mounted for port discovery. */
export function Tabs({ bridge, face, panels, rail, height = 236, state, disabled = false, value, onChange }: TabsProps) {
  const ids = panels.map((p) => p.id);
  const [choice, setChoice] = useState(() => rememberedTab(face, ids));
  const selected = ids.includes(value ?? choice) ? (value ?? choice) : ids[0];
  const [, refresh] = useState(0);
  const prefix = useId();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => bridge.subscribe(() => refresh((n) => n + 1)), [bridge]);
  useEffect(() => { if (selected) rememberTab(face, selected); }, [face, selected]);
  const pick = (id: string, focus = false) => {
    if (disabled) return;
    setChoice(id); onChange?.(id); rememberTab(face, id);
    if (focus) buttons.current.get(id)?.focus();
  };
  const cabled = panels.some((p) => panelCabled(bridge, p.params));
  return <div {...stateProps("pf-tabbed", state, disabled, cabled)}>
    <div className="pf-tabbar" role="tablist" aria-label={`${bridge.spec.name} sections`} aria-orientation="horizontal">
      {panels.map((p) => {
        const live = panelCabled(bridge, p.params);
        return <button key={p.id} ref={(el) => { if (el) buttons.current.set(p.id, el); else buttons.current.delete(p.id); }} type="button" className="pf-tab" role="tab"
          id={`${prefix}-tab-${p.id}`} aria-controls={`${prefix}-panel-${p.id}`} aria-selected={selected === p.id} tabIndex={selected === p.id && !disabled ? 0 : -1} disabled={disabled}
          onClick={() => pick(p.id)} onKeyDown={(e) => { const next = tabForKey(ids, p.id, e.key); if (next) { e.preventDefault(); pick(next, true); } }}>
          {p.label}{live && <i className="pf-tab-live" role="img" aria-label="Cabled controls" />}{p.count !== undefined && p.count > 0 && <span className="pf-tab-count" aria-label={`${p.count} on`}>{p.count}</span>}
        </button>;
      })}
    </div>
    <div className="pf-tabbody" style={{ height }}>
      <div className="pf-tabpanels">{panels.map((p) => <div key={p.id} role="tabpanel" id={`${prefix}-panel-${p.id}`} aria-labelledby={`${prefix}-tab-${p.id}`} data-panel={p.id} hidden={selected !== p.id} tabIndex={0} style={{ height }}>{p.content}</div>)}</div>
      {rail}
    </div>
  </div>;
}

/** The always-visible performance column of a Tabs deck. Width and two-column controls follow the family mockup. */
export function Rail({ children, label = "Performance controls", state, disabled = false }: { children: ReactNode; label?: string; state?: ForcedState; disabled?: boolean }) {
  return <aside {...stateProps("pf-rail", state, disabled, state === "modulated")} aria-label={label}><section className="pf-plate">{children}</section></aside>;
}
