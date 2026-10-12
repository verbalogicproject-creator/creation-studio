export const SHAPE_NAMES: readonly string[];
export function fract(x: number): number;
export function sine(phase: number): number;
export function triangle(phase: number): number;
export function shapeValue(shape: number, phase: number): number;
export function shapePoints(shape: number, phase?: number, smooth?: number, count?: number): [number, number][];
