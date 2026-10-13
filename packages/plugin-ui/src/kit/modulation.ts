// Reusable face-owned route presentation. Hosts still edit through ParamBridge gestures.
import { createContext, useContext } from "react";
import type { ParamBridge } from "../bridge.ts";

export type ModSource = { id: number; label: string; color: string; meter: string; signed?: boolean };
export type ModRoute = { slot: number; source: ModSource; depth: number; bipolar: boolean; bypass: boolean; range: [number, number]; depthParam: string; bipolarParam: string; remove(): Promise<boolean> };
export type Modulation = {
  bridge: ParamBridge;
  sources: readonly ModSource[];
  accepts(param: string): boolean;
  routes(param: string): ModRoute[];
  add(source: number, param: string): Promise<boolean>;
  selected?: number;
  select(source: number | undefined): void;
};
export const ModulationContext = createContext<Modulation | undefined>(undefined);
export const useModulation = () => useContext(ModulationContext);
export const MOD_CHIP_MIME = "application/x-studio-mod-source";
