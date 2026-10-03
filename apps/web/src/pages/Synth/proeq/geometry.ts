import { clamp } from "./model.ts";
export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export const freqAt = (x: number, width: number, sr = 48000) => 10 * (Math.min(22000, sr * 0.49) / 10) ** clamp(x / width, 0, 1);
export const xAt = (freq: number, width: number, sr = 48000) => Math.log(freq / 10) / Math.log(Math.min(22000, sr * 0.49) / 10) * width;
export const gainAt = (y: number, height: number, range = 24) => clamp((0.5 - y / height) * range * 2, -24, 24);
export const yAt = (gain: number, height: number, range = 24) => (0.5 - gain / (range * 2)) * height;
export const pinchQ = (initialQ: number, initialDistance: number, distance: number) => clamp(initialQ * initialDistance / Math.max(1, distance), 0.1, 18);
