import type { Command } from "commander";
import { checkVerb, type BridgeVerb } from "../../../apps/server/src/bridge-verbs.ts";

export async function deskRequest(verb: BridgeVerb, args: Record<string, unknown>) {
  const checked = checkVerb(verb, args);
  if (!checked.ok) throw new Error(checked.error);
  const url = `http://127.0.0.1:${process.env.STUDIO_PORT ?? 5174}/api/dev/bridge/command`;
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(process.env.STUDIO_TOKEN ? { authorization: `Bearer ${process.env.STUDIO_TOKEN}` } : {}) }, body: JSON.stringify({ verb, args: checked.args }), signal: AbortSignal.timeout(8000) });
  const data = await response.json();
  if (!response.ok || data.ok === false || data.result?.ok === false) throw new Error(data.error ?? data.result?.error ?? "Desk bridge unavailable. Start with STUDIO_DEV_BRIDGE=1 and allow agent control in the desk's Dev panel.");
  return data;
}
export function registerDeskTools(program: Command, out: (text: string, data: unknown) => void, request = deskRequest) {
  const desk = program.command("desk").description("Find and act on the running desk by SAG identity (free, requires agent control)");
  const send = async (verb: BridgeVerb, args: Record<string, unknown>) => { const data = await request(verb, args); out(typeof data.result === "string" ? data.result : JSON.stringify(data, null, 2), data); };
  desk.command("find <words>").description("Rank spoken words against current song controls").action((words: string) => send("ui.find", { words }));
  desk.command("act <id> <action>").description('Action JSON, e.g. {"type":"set","value":1200}').action((id: string, raw: string) => {
    let action: unknown;
    try { action = JSON.parse(raw); } catch { throw new Error("action must be a JSON object"); }
    const checked = checkVerb("ui.act", { id, action });
    if (!checked.ok) throw new Error(checked.error);
    return send("ui.act", checked.args);
  });
  desk.command("report").description("Director's collaborative report").action(() => send("ui.surface", { report: true }));
}
