export type FilterType = 0 | 1 | 2 | 3 | 4 | 5;
export type StereoMode = 0 | 1 | 2;
export interface Band {
  id: number;
  used: boolean;
  on: boolean;
  type: FilterType;
  freq: number;
  gain: number;
  q: number;
  slope: 0 | 1 | 2 | 3 | 4 | 5;
  stereo: StereoMode;
}
export interface EQState { version: 1; output: number; bypass: boolean; bands: Band[]; }
export interface GestureCallbacks {
  begin?(before: EQState): void;
  preview?(state: EQState): void;
  commit?(state: EQState, before: EQState): void;
  cancel?(restored: EQState): void;
}
export interface EQPlugin {
  audioNode: AudioWorkletNode;
  getState(): EQState;
  setState(state: EQState): void;
  listen(band: Pick<Band, "freq" | "q" | "stereo"> | null): void;
  configureAnalysis(options: { visible?: boolean; resolution?: 4096 | 8192 }): void;
  destroy(): void;
}
