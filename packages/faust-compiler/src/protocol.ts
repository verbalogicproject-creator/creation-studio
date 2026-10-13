// The only compiler module the app imports. No compiler implementation or DSP
// runtime crosses this boundary: requests and replies are JSON lines on stdio.
import { z } from "zod";

export type FaustUi = { type?: string; address?: string; index?: number; init?: number; min?: number; max?: number; step?: number; meta?: Record<string, string>[]; items?: FaustUi[] };
const Ui: z.ZodType<FaustUi> = z.lazy(() => z.object({ type: z.string().optional(), address: z.string().optional(), index: z.number().int().min(0).optional(), init: z.number().optional(), min: z.number().optional(), max: z.number().optional(), step: z.number().optional(), meta: z.array(z.record(z.string())).optional(), items: z.array(Ui).optional() }).passthrough());
export const FaustMetadata = z.object({ name: z.string().optional(), size: z.number().int().positive(), inputs: z.number().int().min(0).max(64), outputs: z.number().int().min(1).max(64), ui: z.array(Ui) }).passthrough();
export type FaustMetadata = z.infer<typeof FaustMetadata>;
export const FaustParameter = z.object({ name: z.string(), address: z.string(), index: z.number().int().min(0), type: z.string(), min: z.number(), max: z.number(), default: z.number(), step: z.number(), curve: z.enum(["lin", "log"]), unit: z.string().optional(), hidden: z.boolean().optional(), label: z.string().optional(), plate: z.string().optional() });
export type FaustParameter = z.infer<typeof FaustParameter>;
const Id = z.string().min(1).max(120);
export const CompilerRequest = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("version"), id: Id }).strict(),
  z.object({ kind: z.literal("compile"), id: Id, name: z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/).max(120), code: z.string().min(1).max(20_000_000),
    outputDir: z.string().min(1).max(4096), options: z.array(z.string().regex(/^(?:-[A-Za-z][A-Za-z0-9-]*|[0-9]+)$/)).max(32).default([]), allow: z.record(z.string().min(1)),
    probe: z.object({ params: z.record(z.number()).default({}), frames: z.number().int().min(128).max(200_000).default(1024) }).default({}),
  }).strict(),
]);
export type CompilerRequest = z.infer<typeof CompilerRequest>;
export const CompilerReply = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("version"), id: Id, version: z.string() }).strict(),
  z.object({ kind: z.literal("compiled"), id: Id, version: z.string(), wasm: z.string(), meta: FaustMetadata, params: z.array(FaustParameter), imports: z.array(z.string()), inputs: z.number().int().min(0), outputs: z.number().int().positive(), firstSound: z.number().int().min(-1), compileMs: z.number().nonnegative() }).strict(),
  z.object({ kind: z.literal("error"), id: Id, error: z.string().min(1) }).strict(),
]);
export type CompilerReply = z.infer<typeof CompilerReply>;
