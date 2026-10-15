// Build a plugin face as ONE self-contained HTML file (React, the face, the kit, CSS and the Barlow fonts inlined; no network),
// for a plugin repo to vendor (docs/design/plugin-webview-protocol.md). Usage: node scripts/build-vst.mjs [out.html]
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import react from "@vitejs/plugin-react";

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, "..");
const repo = resolve(pkg, "../..");
const out = resolve(process.argv[2] ?? resolve(pkg, "vst/out/psybass.html"));
const descriptor = JSON.parse(readFileSync(resolve(repo, "apps/web/public/wam/psybass/descriptor.json"), "utf8"));
const commit = execSync("git rev-parse --short HEAD", { cwd: repo }).toString().trim();
const dirty = execSync("git status --porcelain -- packages/plugin-ui apps/web/public/wam/psybass", { cwd: repo }).toString().trim() !== "";

const result = await build({
  root: resolve(pkg, "vst"), configFile: false, logLevel: "warn", base: "./",
  plugins: [react()],
  define: { __PB_DESCRIPTOR__: JSON.stringify(descriptor), "process.env.NODE_ENV": JSON.stringify("production") },
  build: { write: false, assetsInlineLimit: 100_000_000, cssCodeSplit: false, modulePreload: false, rollupOptions: { output: { codeSplitting: false } } },
});
const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
const js = outputs.filter((o) => o.type === "chunk").map((o) => o.code).join("\n");
const css = outputs.filter((o) => o.type === "asset" && o.fileName.endsWith(".css")).map((o) => String(o.source)).join("\n");
const html = outputs.find((o) => o.type === "asset" && o.fileName.endsWith(".html"));
if (!html || !js) throw new Error("vite produced no page or no script");
const page = String(html.source)
  .replace(/<script type="module"[^>]*src="[^"]*"[^>]*><\/script>/g, "")
  .replace(/<link rel="stylesheet"[^>]*>/g, "")
  // Function replacements: minified code is full of "$&" and "$'", which a replacement string would expand.
  .replace("</head>", () => `<meta name="pb-face" content="psybass protocol=1 studio=${commit}${dirty ? "+dirty" : ""}">\n<style>${css}</style>\n</head>`)
  .replace("</body>", () => `<script type="module">${js.replace(/<\/script/gi, () => "<\\/script")}</script>\n</body>`);
if (/(src|href)="(?!data:)[^"#]+\.(js|css|woff2?)"/.test(page)) throw new Error("the page still references an external file");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, page);
console.log(`${out}: ${(page.length / 1024).toFixed(0)} KB, studio ${commit}${dirty ? " (uncommitted changes)" : ""}`);
