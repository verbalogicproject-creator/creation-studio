import { canvasLoops, loopManifest, TIGHT_LOOP_WARNING } from "../canvas/loops.ts";
// Async local compile/cache service. Only the JSON protocol is linked here;
// libfaust and its LGPL implementation remain in a separate warm process.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, writeFile, type FileHandle } from "node:fs/promises";
import { constants } from "node:fs";
import { Readable } from "node:stream";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { z } from "zod";
import { dataDir } from "@creation-studio/core";
import { CompilerReply, CompilerRequest, FaustMetadata, FaustParameter } from "@creation-studio/faust-compiler/protocol";
import { canvasProgram, CanvasProgramError, type CanvasProgram, type CanvasSources } from "../canvas/faust.ts";
import { inlineCanvasLibraries } from "../canvas/source.ts";
import { nodeAt, allNodes, type NodeAddress } from "../schema/address.ts";
import { ChainCanvasData, CHAIN_CANVAS } from "../schema/chaincanvas.ts";
import { freezeStatus } from "../freeze.ts";
import type { Song } from "../schema/song.ts";
import { moduleInfoOf } from "../engine/compile.ts";

export const CanvasHash = z.string().regex(/^[a-f0-9]{64}$/);
const Port = z.object({ name: z.string(), kind: z.literal("audio"), direction: z.enum(["in", "out"]), channels: z.number().int().positive(), role: z.enum(["main", "key"]), optional: z.boolean() });
export const CanvasFacts = z.object({ hash: CanvasHash, version: z.string(), params: z.array(FaustParameter), ports: z.array(Port), latency: z.number().int().nonnegative(),
  licence: z.object({ licence: z.string(), licences: z.array(z.string()), modules: z.array(z.object({ id: z.string(), licence: z.string(), detail: z.unknown().optional() })) }),
  imports: z.array(z.string()), compileMs: z.number().nonnegative(), firstSound: z.number().int().min(-1), nodeIds: z.array(z.string()), edgeIds: z.array(z.string()),
});
export type CanvasFacts = z.infer<typeof CanvasFacts>;
export type CanvasResult = { hash: string; facts: CanvasFacts };
export class CanvasCompileError extends Error {}
const require = createRequire(import.meta.url);
const dspDir = fileURLToPath(new URL("../../../synth-dsp/dsp/", import.meta.url));
const defaultWam = process.env.STUDIO_WAM_DIR ?? fileURLToPath(new URL("../../../../apps/web/public/wam/", import.meta.url));
export const canvasCacheDir = () => path.join(process.env.STUDIO_DATA ?? dataDir, "canvas");
const missing = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";

/** Corrupt/incomplete entries fail explicitly; a GET must never repair them by compiling. */
export async function readCanvasFacts(hash: string, root = canvasCacheDir()): Promise<CanvasFacts | undefined> {
  CanvasHash.parse(hash);
  const file = path.join(root, hash, "facts.json");
  const text = await readFile(file, "utf8").catch((error: unknown) => { if (missing(error)) return undefined; throw error; });
  if (text === undefined) return undefined;
  const facts = CanvasFacts.parse(JSON.parse(text));
  if (facts.hash !== hash) throw new Error("Canvas cache facts have the wrong hash.");
  await Promise.all(["program.dsp", "program.wasm", "dsp-meta.json"].map((name) => stat(path.join(root, hash, name))));
  return facts;
}

/** A small IPC client, also available to process-boundary tests and option probes. */
export class CanvasCompilerClient {
  private transport?: { child: ChildProcess; input: FileHandle; output: FileHandle; stream: Readable; done: Promise<void>; closing: boolean };
  private starting?: Promise<NonNullable<CanvasCompilerClient["transport"]>>;
  private pending = new Map<string, { resolve(reply: CompilerReply): void; reject(error: Error): void }>();
  private idle?: ReturnType<typeof setTimeout>;
  private writes: Promise<void> = Promise.resolve();
  private knownVersion?: string;
  private versionRequest?: Promise<string>;
  starts = 0;

  private async start() {
    if (this.transport?.closing) await this.transport.done;
    if (this.transport) return this.transport;
    if (this.starting) return this.starting;
    const work = this.openTransport();
    this.starting = work;
    try { return await work; } finally { this.starting = undefined; }
  }

  private async openTransport() {
    // Real POSIX pipes on fd 0/1. Node's stdio:"pipe" uses socketpairs, which
    // this worker sandbox fails to exec with (even a trivial child exits 0).
    // Numeric FIFO descriptors keep exactly the same stdin/stdout protocol,
    // require no socket or network access, and do not block the event loop.
    const dir = await mkdtemp(path.join(os.tmpdir(), "studio-faust-ipc-"));
    const inFile = path.join(dir, "stdin"), outFile = path.join(dir, "stdout"), errFile = path.join(dir, "stderr");
    await new Promise<void>((resolve, reject) => {
      const make = spawn("mkfifo", [inFile, outFile], { stdio: "inherit" });
      make.on("error", reject);
      make.on("exit", (code) => code === 0 ? resolve() : reject(new Error("Could not create the Faust helper's stdin/stdout pipes.")));
    });
    const [input, output, diagnostic] = await Promise.all([open(inFile, constants.O_RDWR), open(outFile, constants.O_RDONLY | constants.O_NONBLOCK), open(errFile, "w")]);
    // Only the parent owns a write end of stdin. Passing its RDWR descriptor to
    // the child would prevent EOF when close() releases the parent end.
    const stdin = await open(inFile, constants.O_RDONLY | constants.O_NONBLOCK);
    // Distinct open-file descriptions: Node may make its stdout blocking, but
    // must never change the parent's nonblocking reader's flags.
    const stdout = await open(outFile, constants.O_WRONLY);
    const child = spawn(process.execPath, ["--import", "tsx", require.resolve("@creation-studio/faust-compiler/serve")], { stdio: [stdin.fd, stdout.fd, diagnostic.fd] });
    await Promise.all([stdin.close(), stdout.close()]);
    this.starts++;
    this.writes = Promise.resolve();
    const stream = new Readable({ read() {} });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    let active = true, finish!: () => void;
    const done = new Promise<void>((resolve) => { finish = resolve; });
    const transport = { child, input, output, stream, done, closing: false };
    this.transport = transport;
    const fail = (error: Error) => { for (const request of this.pending.values()) request.reject(error); this.pending.clear(); };
    lines.on("line", (line) => {
      if (!active) return;
      // Protocol parsing is the only catch here; an invalid reply terminates
      // this helper rather than masquerading as a successful compilation.
      let reply: CompilerReply;
      try { reply = CompilerReply.parse(JSON.parse(line)); }
      catch (error) { fail(new Error(`The Faust helper sent an invalid reply: ${error instanceof Error ? error.message : String(error)}`)); child.kill(); return; }
      const request = this.pending.get(reply.id);
      if (!request) { fail(new Error("The Faust helper sent an unknown request id.")); child.kill(); return; }
      this.pending.delete(reply.id);
      if (reply.kind === "error") request.reject(new CanvasCompileError(reply.error)); else request.resolve(reply);
      if (this.pending.size === 0) {
        if (this.idle) clearTimeout(this.idle);
        this.idle = setTimeout(() => { void this.close(); }, 15000);
      }
    });
    child.on("error", (error) => fail(error));
    void (async () => {
      const buffer = Buffer.alloc(65536);
      while (active) {
        const read = await output.read(buffer, 0, buffer.length, null).catch((error: unknown) => {
          if (error instanceof Error && "code" in error && error.code === "EAGAIN") return { bytesRead: 0 };
          throw error;
        });
        if (!active) break;
        if (read.bytesRead > 0) stream.push(Buffer.from(buffer.subarray(0, read.bytesRead)));
        else await new Promise<void>((resolve) => setTimeout(resolve, 10));
      }
    })().catch((error: Error) => { fail(error); child.kill(); });
    child.on("exit", (code, signal) => { void (async () => {
      active = false;
      lines.close();
      if (!transport.closing) { transport.closing = true; await input.close(); }
      const detail = (await readFile(errFile, "utf8")).slice(-4000).trim();
      fail(new CanvasCompileError(`The Faust helper exited (${signal ?? code ?? "unknown"}). ${detail}`));
      if (this.idle) clearTimeout(this.idle);
      stream.destroy();
      await Promise.all([output.close(), diagnostic.close()]);
      await rm(dir, { recursive: true, force: true });
      if (this.transport === transport) this.transport = undefined;
      finish();
    })(); });
    return transport;
  }

  async request(input: CompilerRequest): Promise<CompilerReply> {
    const request = CompilerRequest.parse(input);
    if (this.idle) { clearTimeout(this.idle); this.idle = undefined; }
    const transport = await this.start();
    if (this.idle) { clearTimeout(this.idle); this.idle = undefined; }
    if (this.pending.has(request.id)) throw new Error("Compiler request ids must be unique.");
    return new Promise((resolve, reject) => {
      this.pending.set(request.id, { resolve, reject });
      const bytes = Buffer.from(JSON.stringify(request) + "\n");
      this.writes = this.writes.then(async () => {
        for (let at = 0; at < bytes.length;) {
          const write = await transport.input.write(bytes, at, bytes.length - at, null);
          if (write.bytesWritten === 0) throw new Error("The Faust helper input stopped accepting requests.");
          at += write.bytesWritten;
        }
      });
      void this.writes.catch((error: Error) => { this.pending.delete(request.id); reject(error); transport.child.kill(); });
    });
  }

  async version(): Promise<string> {
    if (this.knownVersion) return this.knownVersion;
    if (this.versionRequest) return this.versionRequest;
    const work = (async () => {
      const reply = await this.request({ kind: "version", id: randomUUID() });
      if (reply.kind !== "version") throw new Error("Expected the Faust compiler version.");
      this.knownVersion = reply.version;
      return reply.version;
    })();
    this.versionRequest = work;
    try { return await work; } finally { this.versionRequest = undefined; }
  }

  async close(): Promise<void> {
    if (this.idle) { clearTimeout(this.idle); this.idle = undefined; }
    const transport = this.transport;
    if (!transport) return;
    if (this.pending.size > 0) throw new Error("Cannot close the Faust helper while requests are pending.");
    if (!transport.closing) {
      transport.closing = true;
      await transport.input.close();
      // This client owns the helper PID and has no outstanding jobs. Explicit
      // termination also releases libfaust/Node handles after a warm compile.
      transport.child.kill("SIGTERM");
    }
    await transport.done;
  }
}

const InstalledDescriptor = z.object({ parameters: z.array(FaustParameter), latency: z.number().int().nonnegative(), licence: z.string(), licenceDetail: z.unknown().optional(), importsAllowed: z.record(z.string()), native: z.string().optional(), isInstrument: z.boolean() }).passthrough();

/** Read actual module sources/facts, never browser or compiler code. */
export async function canvasSources(data: ChainCanvasData, wam = defaultWam): Promise<{ sources: CanvasSources; allow: Record<string, string> }> {
  const libraries = Object.fromEntries(await Promise.all((await readdir(dspDir)).filter((f) => f.endsWith(".lib")).map(async (name) => [name, await readFile(path.join(dspDir, name), "utf8")])));
  const ids = [...new Set(data.graph.nodes.map((n) => n.module.id))];
  const entries = await Promise.all(ids.map(async (id) => {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) throw new CanvasCompileError("Invalid canvas module id.");
    const [source, descText, metaText] = await Promise.all([readFile(path.join(dspDir, `${id}.dsp`), "utf8"), readFile(path.join(wam, id, "descriptor.json"), "utf8"), readFile(path.join(wam, id, "dsp-meta.json"), "utf8")]).catch((error: unknown) => {
      if (missing(error)) throw new CanvasCompileError(`No installed Faust effect source for ${id}.`);
      throw error;
    });
    const desc = InstalledDescriptor.parse(JSON.parse(descText));
    if (desc.native || desc.isInstrument) throw new CanvasCompileError(`Canvas module ${id} must be a Faust effect.`);
    const meta = FaustMetadata.parse(JSON.parse(metaText));
    const info = moduleInfoOf(id, desc, meta);
    if (!info.spec) throw new CanvasCompileError(`Canvas module ${id} has no port specification.`);
    const attributes = new Map<string, Record<string, string>>();
    const walk = (items: typeof meta.ui) => { for (const item of items) { if (item.items) walk(item.items); else if (item.address) attributes.set(item.address.replace(/^\/[^/]+\//, ""), Object.assign({}, ...(item.meta ?? [])) as Record<string, string>); } };
    walk(meta.ui);
    return { id, source: { code: inlineCanvasLibraries(source, libraries), descriptor: { parameters: desc.parameters.map((p) => ({ ...p, meta: attributes.get(p.name) ?? {} })), latency: desc.latency, licence: desc.licence, licenceDetail: desc.licenceDetail, inputs: meta.inputs, outputs: meta.outputs, ports: info.spec.ports.filter((p) => p.kind === "audio") } }, allow: desc.importsAllowed };
  }));
  return { sources: Object.fromEntries(entries.map((e) => [e.id, e.source])), allow: Object.assign({ _powf: "canvas out_gain: dB conversion once per block" }, ...entries.map((e) => e.allow)) as Record<string, string> };
}

export class CanvasCompileService {
  readonly client = new CanvasCompilerClient();
  private inFlight = new Map<string, Promise<CanvasResult>>();
  compilations = 0;
  constructor(readonly root = canvasCacheDir()) {}

  async compile(data: ChainCanvasData, sources: CanvasSources, allow: Record<string, string>): Promise<CanvasResult> {
    let program: CanvasProgram;
    try { program = canvasProgram(data, sources); }
    catch (error) { if (error instanceof CanvasProgramError) throw new CanvasCompileError(error.message); throw error; }
    const version = await this.client.version();
    const hash = createHash("sha256").update(JSON.stringify([program.code, version])).digest("hex");
    const running = this.inFlight.get(hash);
    if (running) return running;
    const cached = await readCanvasFacts(hash, this.root);
    if (cached) return { hash, facts: cached };
    // Two callers can await the same filesystem read. Check again after it.
    const other = this.inFlight.get(hash);
    if (other) return other;
    const work = this.build(hash, version, data, program, allow);
    this.inFlight.set(hash, work);
    try { return await work; } finally { this.inFlight.delete(hash); }
  }

  private async build(hash: string, version: string, data: ChainCanvasData, program: CanvasProgram, allow: Record<string, string>): Promise<CanvasResult> {
    const temp = path.join(this.root, `.build-${hash}-${randomUUID()}`);
    await mkdir(temp, { recursive: true });
    try {
      this.compilations++;
      const values = Object.fromEntries(data.graph.nodes.map((n) => [`${n.id}/mix`, 0]));
      const reply = await this.client.request({ kind: "compile", id: randomUUID(), name: "ChainCanvas", code: program.code, outputDir: temp, options: ["-ftz", "2"], allow,
        probe: { params: { ...values, mix: 1, out_gain: 0, solo: 0, tap: 0 }, frames: Math.min(200000, Math.max(1024, program.latency + data.graph.edges.reduce((sum, e) => sum + e.delaySamples, 0) + 128)) } });
      if (reply.kind !== "compiled" || reply.version !== version) throw new Error("Unexpected Faust compilation reply.");
      if (reply.inputs !== 2 || reply.outputs !== 4) throw new CanvasCompileError("The canvas must have stereo audio and a separate stereo tap output.");
      const have = new Set(reply.params.map((p) => p.name));
      const absent = program.params.filter((p) => !have.has(p.name));
      if (absent.length) throw new CanvasCompileError(`Faust omitted canvas parameters: ${absent.map((p) => p.name).join(", ")}.`);
      const facts = CanvasFacts.parse({ hash, version, params: reply.params, ports: program.ports, latency: program.latency, licence: program.licence, imports: reply.imports, compileMs: reply.compileMs, firstSound: reply.firstSound, nodeIds: data.graph.nodes.map((n) => n.id), edgeIds: data.graph.edges.map((e) => e.id) });
      await writeFile(path.join(temp, "program.dsp"), program.code);
      await writeFile(path.join(temp, "facts.json"), JSON.stringify(facts, null, 2) + "\n");
      // Whole directory publication: a GET never sees a partially built entry.
      await rename(temp, path.join(this.root, hash)).catch(async (error: unknown) => {
        if (!(error instanceof Error) || !("code" in error) || !["EEXIST", "ENOTEMPTY"].includes(String(error.code))) throw error;
        // A different service won the same content-addressed build; verify it.
        const existing = await readCanvasFacts(hash, this.root);
        if (!existing) throw new Error("The concurrent canvas build did not publish valid facts.");
      });
      return { hash, facts };
    } finally { await rm(temp, { recursive: true, force: true }); }
  }
  close() { return this.client.close(); }
}

let defaultService: CanvasCompileService | undefined;
const service = () => defaultService ??= new CanvasCompileService();
export const closeCanvasCompiler = async () => { await defaultService?.close(); defaultService = undefined; };

/** POST and offline entrypoint: compiler errors remain explicit; the song is
 * never mutated here. The page commits the hash only when it accepts the result. */
export async function compileCanvas(song: Song, address: NodeAddress): Promise<CanvasBatch> {
  if (address.canvas !== undefined) throw new CanvasCompileError("Compile the outer Chain Canvas address.");
  const node = nodeAt(song, address);
  if (!node || node.module.id !== CHAIN_CANVAS) throw new CanvasCompileError("That address does not name a Chain Canvas.");
  const data = ChainCanvasData.parse(node.state.data), loops = canvasLoops(data);
  const results: CanvasBatch["loops"] = [], warnings: string[] = [], errors: CanvasBatch["errors"] = [];
  for (const loop of loops) {
    if (!loop.supported) { warnings.push(`${loop.id}: ${TIGHT_LOOP_WARNING}`); continue; }
    const { sources, allow } = await canvasSources(loop.data);
    try { results.push({ key: loop.key, id: loop.id, ...await service().compile(loop.data, sources, allow) }); }
    catch (error) { if (!(error instanceof CanvasCompileError)) throw error; errors.push({ key: loop.key, id: loop.id, error: error.message }); }
  }
  return { loops: results, warnings, errors };
}
export type CanvasBatch = { loops: (CanvasResult & { key: string; id: string })[]; warnings: string[]; errors: { key: string; id: string; error: string }[] };

/** Offline callers compile current structure once before entering the existing
 * synchronous render loop; cached compilation also detects stale saved hashes. */
export async function prepareCanvasSong(song: Song): Promise<Song> {
  const frozen = new Set(song.channels.filter((c) => freezeStatus(song, c.id) === "frozen").map((c) => c.id));
  const result = structuredClone(song);
  for (const { address, node } of allNodes(result)) if (node.module.id === CHAIN_CANVAS) {
    if (address.owner.kind === "channel" && frozen.has(address.owner.id)) continue;
    if (canvasLoops(node.state.data).length === 0) continue;
    const compiled = await compileCanvas(result, address);
    if (compiled.errors.length) throw new CanvasCompileError(compiled.errors.map((l) => `${l.id}: ${l.error}`).join("; "));
    const hashes = Object.fromEntries(compiled.loops.map((l) => [l.key, l.hash]));
    const saved = loopManifest(node.state.data)?.loops;
    if (Object.keys(hashes).length && (!saved || compiled.loops.some((l) => saved[l.key] !== l.hash))) node.state.data.compiled = { loops: hashes };
    for (const warning of compiled.warnings) process.stderr.write(`Chain Canvas: ${warning}; using 128-sample block feedback.\n`);
  }
  return result;
}

export async function renderCanvasSongToFile(song: Song, file: string, options: import("./render.ts").RenderOptions = {}) {
  const { renderPreparedSongToFile } = await import("./render.ts");
  return renderPreparedSongToFile(song, file, options);
}

/** A normal descriptor for both dynamic loaders. All licence constituents and
 * attribution survive in facts; the effective licence uses the DSP build rank. */
export function canvasDescriptor(facts: CanvasFacts): Record<string, unknown> {
  let group = "__canvas_zero";
  while (facts.nodeIds.includes(group)) group += "_";
  const internal = facts.params.filter((p) => p.name.startsWith(`${group}/`)).map((p) => p.name);
  return { identifier: `studio.synth.canvas.${facts.hash}`, name: "Chain Canvas", version: "0.1.0", isInstrument: false, hasAudioInput: true, hasAudioOutput: true,
    canvasInternalParams: internal,
    sharedModule: "program.wasm", faustMeta: { poly: false, voices: 0 }, parameters: facts.params, ports: facts.ports, latency: facts.latency, licence: facts.licence.licence, licenceDetail: facts.licence, imports: facts.imports,
    cpu: { per: "instance", method: "compiled canvas CPU not measured" } };
}
