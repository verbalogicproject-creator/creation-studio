// The one bridge client of this page, wired to the real transport, store and DOM. Lock 3 of the
// agent bridge: nothing here runs until setAgentControl(true), which only the Dev panel's switch
// calls. The state is not persisted, so it is off on every page load.
import { createBridgeClient } from "./bridge-client.ts";
import { createBridgeHandler } from "./bridge-handler.ts";
import { createLiveHost } from "./bridge-host.ts";

let client: ReturnType<typeof createBridgeClient> | undefined;

const socketUrl = () => `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/dev/bridge`;

export function setAgentControl(on: boolean): void {
  if (!on && client === undefined) return;
  client ??= createBridgeClient({ url: socketUrl, handle: createBridgeHandler(createLiveHost()) });
  if (on) client.enable();
  else client.disable();
}
