// The page's end of the agent bridge (lock 3): a WebSocket to /api/dev/bridge that is open ONLY
// while the user has "Allow agent control" switched on in the Dev panel. The switch is plain
// memory: it is off on every page load and is never saved anywhere. Leaving the Synth tab
// switches it off.
//
// Messages from the server go to the handler (bridge-handler.ts), which checks the verb again.
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { BridgeReply } from "../../../../server/src/bridge-verbs.ts";

export type BridgeState = {
  /** The user allowed agent control (the Dev panel switch). */
  enabled: boolean;
  /** The socket to the server is open. */
  connected: boolean;
  /** Does the server offer a bridge (STUDIO_DEV_BRIDGE=1)? "unknown" until asked. */
  available: "unknown" | "yes" | "no";
  /** Commands answered since the switch was turned on. */
  handled: number;
  note: string | undefined;
};

export const bridgeStore = createStore<BridgeState>()(() => ({ enabled: false, connected: false, available: "unknown", handled: 0, note: undefined }));
export const useBridge = <T>(selector: (s: BridgeState) => T): T => useStore(bridgeStore, selector);

/** The parts of a WebSocket the client uses. */
export type SocketLike = {
  send(data: string): void;
  close(code?: number): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code?: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
};

export type ClientOptions = {
  url: () => string;
  handle: (raw: unknown) => Promise<BridgeReply | undefined>;
  makeSocket?: (url: string) => SocketLike;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
  state?: typeof bridgeStore;
  reconnectMs?: number;
};

/** The server closes the older page with this code when a newer one connects. */
export const REPLACED = 4001;

export function createBridgeClient(opts: ClientOptions) {
  const state = opts.state ?? bridgeStore;
  const make = opts.makeSocket ?? ((url: string) => new WebSocket(url) as unknown as SocketLike);
  const schedule = opts.schedule ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const cancel = opts.cancel ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let socket: SocketLike | undefined;
  let timer: unknown;

  function connect() {
    if (!state.getState().enabled || socket !== undefined) return;
    const ws = make(opts.url());
    socket = ws;
    ws.onopen = () => {
      if (socket === ws) state.setState({ connected: true, note: undefined });
    };
    ws.onmessage = (ev) => {
      if (socket !== ws || typeof ev.data !== "string") return;
      let msg: unknown;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      void opts.handle(msg).then((reply) => {
        if (reply === undefined || socket !== ws) return;
        state.setState((s) => ({ handled: s.handled + 1 }));
        try {
          ws.send(JSON.stringify(reply));
        } catch {
          /* the socket closed while the command ran */
        }
      });
    };
    ws.onclose = (ev) => {
      if (socket !== ws) return;
      socket = undefined;
      state.setState({ connected: false });
      if (ev.code === REPLACED) {
        // Another Synth tab took the bridge: do not fight over it.
        state.setState({ enabled: false, note: "Another Synth tab took over agent control, so it is off here." });
        return;
      }
      if (state.getState().enabled) timer = schedule(() => {
        timer = undefined;
        connect();
      }, opts.reconnectMs ?? 2000);
    };
    ws.onerror = () => undefined; // onclose follows
  }

  return {
    /** The user switched "Allow agent control" on. */
    enable() {
      state.setState({ enabled: true, handled: 0, note: undefined });
      connect();
    },
    /** Off: close the socket and stop reconnecting. */
    disable() {
      state.setState({ enabled: false, connected: false });
      if (timer !== undefined) cancel(timer);
      timer = undefined;
      const ws = socket;
      socket = undefined;
      if (ws !== undefined) {
        ws.onclose = null;
        ws.onmessage = null;
        try {
          ws.close(1000);
        } catch {
          /* already closed */
        }
      }
    },
  };
}

/** Ask the server whether it has a bridge at all (it does only with STUDIO_DEV_BRIDGE=1; off answers {enabled:false}). */
export async function probeBridge(fetchImpl: (url: string) => Promise<{ ok: boolean; json?: () => Promise<unknown> }> = (u) => fetch(u), state = bridgeStore): Promise<boolean> {
  try {
    const res = await fetchImpl("/api/dev/bridge/status");
    // Off answers 200 {enabled:false}; an older server answered 404.
    const body = res.ok && typeof res.json === "function" ? ((await res.json().catch(() => undefined)) as { enabled?: boolean } | undefined) : undefined;
    const on = res.ok && body?.enabled !== false;
    state.setState({ available: on ? "yes" : "no" });
    return on;
  } catch {
    state.setState({ available: "unknown" });
    return false;
  }
}
