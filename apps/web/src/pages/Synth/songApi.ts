// The network side of saving: a small client for /api/songs with an injectable `fetch`, so it and
// everything on top of it are tested in Node with no server. It knows nothing about the store.
import { Song } from "@creation-studio/synth";
import type { PendingEnvelope } from "./store.ts";

/** The server was reached and said no. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
/** 409: the song is at another revision (an agent or another tab changed it). `current` is the server's revision. */
export class StaleError extends ApiError {
  constructor(message: string, readonly current: number) {
    super(message, 409);
  }
}
/** 422: the server refused the commands. */
export class RejectedError extends ApiError {
  constructor(message: string, readonly problems: unknown[]) {
    super(message, 422);
  }
}
/** 404: no such song. */
export class NotFoundError extends ApiError {
  constructor(message: string) {
    super(message, 404);
  }
}
/** The server was not reached at all (offline, not running, timed out). */
export class NetworkError extends Error {}

export type SongSummary = { id: string; title: string; updated: string; revision: number };
export type ApplyReply = { revision: number; changes: unknown[]; inverse: unknown[]; problems: unknown[]; replayed: boolean };
export type NewSong = { title: string; bpm?: number; template?: "empty" | "psy" };

export type SongApi = {
  applied?(id: string, keys: string[]): Promise<string[]>;
  branch?(id: string, revision: number, title?: string): Promise<Song>;
  list(): Promise<SongSummary[]>;
  create(input: NewSong): Promise<Song>;
  get(id: string): Promise<Song>;
  apply(id: string, envelope: PendingEnvelope): Promise<ApplyReply>;
};

export type FetchLike = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const TIMEOUT_MS = 10_000;

/** The client. `base` is where the songs API lives; `fetchImpl` defaults to the browser's. */
export function createSongApi(fetchImpl: FetchLike = (input, init) => globalThis.fetch(input, init), base = "/api/songs"): SongApi {
  async function call(path: string, init?: { method: string; body?: unknown }): Promise<{ status: number; ok: boolean; body: unknown }> {
    let res: Awaited<ReturnType<FetchLike>>;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method: init?.method ?? "GET",
        headers: init?.body === undefined ? {} : { "content-type": "application/json" },
        body: init?.body === undefined ? undefined : JSON.stringify(init.body),
        signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(TIMEOUT_MS) : undefined,
      });
    } catch (e) {
      throw new NetworkError(e instanceof Error ? e.message : String(e));
    }
    const body = await res.json().catch(() => undefined);
    return { status: res.status, ok: res.ok, body };
  }

  const words = (body: unknown, fallback: string): string => (typeof (body as { error?: unknown } | undefined)?.error === "string" ? (body as { error: string }).error : fallback);

  function fail(r: { status: number; body: unknown }): never {
    if (r.status === 404) throw new NotFoundError(words(r.body, "There is no such song."));
    if (r.status === 409) throw new StaleError(words(r.body, "The song changed elsewhere."), Number((r.body as { current?: unknown } | undefined)?.current ?? -1));
    if (r.status === 422) throw new RejectedError(words(r.body, "The server refused the edit."), (r.body as { problems?: unknown[] } | undefined)?.problems ?? []);
    // 5xx, or anything unexpected (an HTML page from a proxy): a failure worth retrying.
    throw new NetworkError(`The studio server answered ${r.status}.`);
  }

  return {
    async applied(id, keys) {
      const r = await call(`/${encodeURIComponent(id)}/applied`, { method: "POST", body: { keys } });
      if (!r.ok) fail(r);
      return (r.body as { applied: string[] }).applied;
    },
    async branch(id, revision, title) {
      const r = await call(`/${encodeURIComponent(id)}/branch`, { method: "POST", body: { revision, title } });
      if (!r.ok) fail(r);
      return Song.parse(r.body);
    },
    async list() {
      const r = await call("");
      if (!r.ok || !Array.isArray(r.body)) fail(r);
      return r.body as SongSummary[];
    },
    async create(input) {
      const r = await call("", { method: "POST", body: input });
      if (!r.ok) fail(r);
      return Song.parse(r.body);
    },
    async get(id) {
      const r = await call(`/${encodeURIComponent(id)}`);
      if (!r.ok) fail(r);
      return Song.parse(r.body);
    },
    async apply(id, envelope) {
      const r = await call(`/${encodeURIComponent(id)}/commands`, { method: "POST", body: envelope });
      if (!r.ok) fail(r);
      const b = r.body as Partial<ApplyReply> | undefined;
      if (typeof b?.revision !== "number") throw new NetworkError("The studio server's answer was not understood.");
      return b as ApplyReply;
    },
  };
}
