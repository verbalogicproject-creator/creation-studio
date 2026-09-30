// What the panels know about a module: the parameter list and the measured cost per voice, read
// from the module's own descriptor.json (`/wam/<id>/descriptor.json`, written by the DSP build).
// The panels are built from this list, so a parameter the DSP gains shows up without a page change.
//
// parseDescriptor is pure (tests feed it the real files); the store below fetches and remembers.
import { create } from "zustand";

/** One parameter as the DSP build reports it (the Faust UI item, short name = address without the module prefix). */
export type ModuleParam = {
  /** The short name the song and the engine use: "cutoff". */
  name: string;
  /** The full Faust address: "/PsyBass/cutoff". */
  address: string;
  type: "slider" | "button" | "meter" | "other";
  min: number;
  max: number;
  default: number;
  step: number | undefined;
  unit: string | undefined;
  curve: "lin" | "log";
  /** The descriptor's own tags (Faust metadata): the plate a parameter belongs on, its label, and `hidden` for a parameter the host writes. */
  plate?: string;
  label?: string;
  hidden?: boolean;
};

export type ModuleFacts = {
  /** The id in the song ("kick", "psybass"). */
  id: string;
  name: string;
  /** How many voices the module has, when it says. */
  voices: number | undefined;
  /** Measured cost of one voice (instruments), % of one core; undefined when the descriptor has no number. */
  cpuPerVoice: number | undefined;
  /** Measured cost of one instance (effects), % of one core; undefined when the descriptor has no number. */
  cpuPerInstance: number | undefined;
  licence: string | undefined;
  parameters: ModuleParam[];
};

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Read one descriptor.json. Unknown or malformed parts are skipped, never thrown on: a missing number stays undefined and shows as an em dash. */
export function parseDescriptor(id: string, json: unknown): ModuleFacts {
  const d = isRecord(json) ? json : {};
  const parameters: ModuleParam[] = [];
  for (const raw of Array.isArray(d.parameters) ? d.parameters : []) {
    if (!isRecord(raw)) continue;
    const address = str(raw.address);
    const min = num(raw.min), max = num(raw.max), def = num(raw.default);
    if (address === undefined || min === undefined || max === undefined || def === undefined) continue;
    const name = str(raw.name) ?? address.replace(/^\/[^/]+\//, "");
    const type = raw.type === "button" ? "button" : raw.type === "hbargraph" || raw.type === "vbargraph" ? "meter" : raw.type === "hslider" || raw.type === "vslider" || raw.type === "nentry" ? "slider" : "other";
    parameters.push({ name, address, type, min, max, default: def, step: num(raw.step), unit: str(raw.unit), curve: raw.curve === "log" ? "log" : "lin", ...(str(raw.plate) === undefined ? {} : { plate: str(raw.plate) }), ...(str(raw.label) === undefined ? {} : { label: str(raw.label) }), ...(raw.hidden === true ? { hidden: true } : {}) });
  }
  const meta = isRecord(d.faustMeta) ? d.faustMeta : {};
  const cpu = isRecord(d.cpu) ? d.cpu : {};
  return {
    id,
    name: str(d.name) ?? id,
    voices: num(meta.voices),
    cpuPerVoice: cpu.per === "voice" || cpu.per === undefined ? num(cpu.percentOfCore) : undefined,
    cpuPerInstance: cpu.per === "instance" ? num(cpu.percentOfCore) : undefined,
    licence: str(d.licence),
    parameters,
  };
}

// ---------- the store ----------

type ModulesState = {
  facts: Record<string, ModuleFacts>;
  /** Module ids whose descriptor could not be read, with the reason. */
  failed: Record<string, string>;
};

export const useModules = create<ModulesState>()(() => ({ facts: {}, failed: {} }));

/** The facts for a module, or undefined until its descriptor has loaded. */
export const moduleFacts = (id: string): ModuleFacts | undefined => useModules.getState().facts[id];

/** The DSP's default for a parameter, once the descriptor is known. */
export const paramDefault = (moduleId: string, param: string): number | undefined =>
  moduleFacts(moduleId)?.parameters.find((p) => p.name === param)?.default;

/** Put facts in directly (tests, and anything that already has the descriptor). */
export function setModuleFacts(facts: ModuleFacts) {
  useModules.setState((s) => ({ facts: { ...s.facts, [facts.id]: facts } }));
}

export const descriptorUrl = (id: string) => `/wam/${encodeURIComponent(id)}/descriptor.json`;

const inFlight = new Map<string, Promise<void>>();

/** Fetch the descriptors of these modules (once each). Never rejects: a failure is kept in `failed` and the panel says so. */
export function loadModuleFacts(ids: readonly string[], fetcher: (url: string) => Promise<Response> = (u) => fetch(u)): Promise<void> {
  const wanted = [...new Set(ids)].filter((id) => useModules.getState().facts[id] === undefined);
  return Promise.all(
    wanted.map((id) => {
      const pending = inFlight.get(id);
      if (pending !== undefined) return pending;
      const p = (async () => {
        try {
          const res = await fetcher(descriptorUrl(id));
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const facts = parseDescriptor(id, await res.json());
          useModules.setState((s) => {
            const { [id]: _gone, ...failed } = s.failed;
            return { facts: { ...s.facts, [id]: facts }, failed };
          });
        } catch (e) {
          useModules.setState((s) => ({ failed: { ...s.failed, [id]: e instanceof Error ? e.message : String(e) } }));
        } finally {
          inFlight.delete(id);
        }
      })();
      inFlight.set(id, p);
      return p;
    }),
  ).then(() => undefined);
}
