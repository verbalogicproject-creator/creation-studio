// Creation Studio server entry: opens the listener for the app built in app.ts. Kept apart from
// the app so tests can import the real app without starting a server as a side effect.
import { serve } from "@hono/node-server";
import { app, injectWebSocket, tokenRequired } from "./app.ts";

const PORT = Number(process.env.STUDIO_PORT ?? 5174);
const HOST = process.env.STUDIO_HOST ?? "127.0.0.1";

const server = serve({ fetch: app.fetch, port: PORT, hostname: HOST }, (i) => console.log(`Creation Studio API on http://${HOST}:${i.port}${tokenRequired ? " (token required)" : " (this device only)"}`));
injectWebSocket(server);
