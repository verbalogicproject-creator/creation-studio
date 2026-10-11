// Offline event/effect harness: this checkout has no Testing Library or DOM environment.
// Tests drive the page's actual handlers and debounce timers; browser checks cover the DOM separately.
import type { ReactElement, ReactNode } from "react";

type Effect = { deps?: readonly unknown[]; cleanup?: () => void };
let slots: unknown[] = [];
let effects: Effect[] = [];
let cursor = 0;
let queued: (() => void)[] = [];

export const hooks = {
  useState<T>(initial: T | (() => T)) {
    const at = cursor++;
    if (!(at in slots)) slots[at] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [slots[at] as T, (value: T | ((prev: T) => T)) => {
      slots[at] = typeof value === "function" ? (value as (prev: T) => T)(slots[at] as T) : value;
    }] as const;
  },
  useRef<T>(initial: T) {
    const [ref] = hooks.useState(() => ({ current: initial }));
    return ref;
  },
  useEffect(fn: () => void | (() => void), deps?: readonly unknown[]) {
    const at = cursor++;
    const old = effects[at];
    if (old && deps && old.deps && deps.length === old.deps.length && deps.every((v, i) => Object.is(v, old.deps![i]))) return;
    queued.push(() => {
      old?.cleanup?.();
      const cleanup = fn();
      effects[at] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined };
    });
  },
};

export function resetPage() {
  effects.forEach((effect) => effect?.cleanup?.());
  slots = [];
  effects = [];
  queued = [];
}

export function renderPage(page: () => ReactElement) {
  cursor = 0;
  const tree = page();
  const pending = queued;
  queued = [];
  pending.forEach((effect) => effect());
  return tree;
}

export type PageElement = ReactElement<Record<string, any>>;
const isElement = (tree: ReactNode): tree is PageElement => !!tree && typeof tree === "object" && "type" in tree && "props" in tree;
export function elements(tree: ReactNode): PageElement[] {
  if (Array.isArray(tree)) return tree.flatMap(elements);
  if (!isElement(tree)) return [];
  return [tree, ...elements(tree.props.children)];
}

export function textOf(tree: ReactNode): string {
  if (Array.isArray(tree)) return tree.map(textOf).join("");
  if (isElement(tree)) return textOf(tree.props.children);
  return typeof tree === "string" || typeof tree === "number" ? String(tree) : "";
}

export function button(tree: ReactNode, label: string): PageElement {
  const found = elements(tree).find((el) => el.type === "button" && textOf(el).startsWith(label));
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}
