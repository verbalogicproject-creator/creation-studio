import { director } from "./director.ts";

/** DOM-free sensor for the older panel controls. Faces use the same stage contract in studioBridge. */
export function gestureSensor(title: string, identity: string) {
  const id = director.begin("gesture", title);
  director.stage(id, "begin", true, identity);
  let first: string | undefined, last: string | undefined, open = true;
  const values = () => director.stage(id, "set", null, first === undefined ? "No value moved" : `${first} → ${last}`);
  return {
    set(value: unknown) {
      if (!open) return;
      let text: string;
      try { text = typeof value === "number" ? String(value) : JSON.stringify(value); } catch { text = "Value unavailable"; }
      first ??= text; last = text;
    },
    commit(ok: boolean, detail: string, read?: () => Promise<string | undefined>) {
      if (!open) return; open = false; values(); director.stage(id, "commit", ok, detail);
      if (!ok || !read) { director.end(id); return; }
      return Promise.resolve().then(read).then((value) => {
        if (value !== undefined) director.stage(id, "engine", null, value);
        director.end(id);
      }).catch((e: unknown) => { director.stage(id, "engine", null, `Read-back unavailable: ${String(e)}`); director.end(id); });
    },
    cancel() { if (open) { open = false; values(); director.stage(id, "cancel", null, "No command committed"); director.end(id); } },
  };
}
