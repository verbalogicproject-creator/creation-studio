import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import readline from "node:readline";
import type { Readable } from "node:stream";
import { HelperEvent, HelperRequest } from "./protocol.ts";
import type { ModelSpec } from "./models.ts";

export type HelperSpawn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;
export interface BrokerClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
}
export const realClock: BrokerClock = {
  now: Date.now,
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

export function helperCommand(spec: ModelSpec) {
  return { command: "systemd-run", args: ["--user", "--scope", "-q", "-p", `MemoryMax=${spec.memoryGiB}G`, "-p", `MemorySwapMax=${spec.swapGiB ? `${spec.swapGiB}G` : "0"}`, "-p", "CPUWeight=20", "env", "OMP_NUM_THREADS=4", "nice", "-n", "10", spec.python, spec.script] };
}

export interface HelperProcess {
  pid: number | undefined;
  exited: Promise<void>;
  send(request: HelperRequest): void;
  kill(): Promise<void>;
  logs(): { stdout: string[]; stderr: string[] };
}

export function startHelper(spec: ModelSpec, options: {
  spawn?: HelperSpawn;
  env?: NodeJS.ProcessEnv;
  onEvent(event: HelperEvent): void;
  onError(message: string): void;
  onExit(): void;
  killGroup?: (pid: number) => void;
}): HelperProcess {
  const command = helperCommand(spec);
  const child = (options.spawn ?? spawn)(command.command, command.args, {
    detached: process.platform !== "win32", stdio: ["pipe", "pipe", "pipe", "pipe"],
    env: { ...process.env, ...options.env, STUDIO_GPU_MODEL: spec.model },
  });
  const logs = { stdout: [] as string[], stderr: [] as string[] };
  let broken = false;
  let closed = false;
  const fail = (message: string) => {
    if (broken) return;
    broken = true;
    options.onError(`${message}\n${[...logs.stdout, ...logs.stderr].join("\n").slice(-(1999 - message.length))}`.slice(0, 2000));
  };
  for (const name of ["stdout", "stderr"] as const) {
    const stream = child[name];
    if (stream) {
      readline.createInterface({ input: stream }).on("line", (line) => { logs[name].push(line); if (logs[name].length > 200) logs[name].shift(); });
      stream.on("error", (error) => fail(`The GPU helper ${name} pipe failed: ${error.message}`));
    }
  }
  const protocol = child.stdio[3] as Readable | null;
  if (!protocol) queueMicrotask(() => fail("The GPU helper has no protocol pipe (fd 3)."));
  else readline.createInterface({ input: protocol }).on("line", (line) => {
    if (broken) return;
    let raw: unknown;
    try { raw = JSON.parse(line); } catch { fail("The GPU helper sent malformed JSON on fd 3."); return; }
    const parsed = HelperEvent.safeParse(raw);
    if (!parsed.success) { fail("The GPU helper sent an invalid protocol event on fd 3."); return; }
    options.onEvent(parsed.data);
  });
  protocol?.on("error", (error) => fail(`The GPU protocol pipe failed: ${error.message}`));
  child.stdin?.on("error", (error) => fail(`The GPU helper input failed: ${error.message}`));
  child.on("error", (error) => fail(`The GPU helper could not start: ${error.message}`));
  // close follows stdio draining, including the final done/error event.
  const exited = new Promise<void>((resolve) => child.once("close", () => { closed = true; resolve(); options.onExit(); }));
  return {
    pid: child.pid, exited,
    logs: () => structuredClone(logs),
    send(request) {
      if (!child.stdin || child.stdin.destroyed) { fail("The GPU helper input is closed."); return; }
      child.stdin.write(`${JSON.stringify(HelperRequest.parse(request))}\n`);
    },
    async kill() {
      // Descendants may keep the pipes open after the launcher exits. Kill their group too.
      if (!closed) {
        if (process.platform !== "win32" && child.pid) {
          try { (options.killGroup ?? ((pid) => process.kill(-pid, "SIGKILL")))(child.pid); }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
        } else child.kill("SIGKILL");
      }
      await exited;
    },
  };
}
