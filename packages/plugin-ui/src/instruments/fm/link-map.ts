import type { ParamBridge } from "@creation-studio/plugin-ui";

export type LinkDefinition = {
  param: "m2_to_m1" | "m1_index" | "m2_to_c" | "feedback";
  label: string;
  max: number;
  path: string;
  x: number;
  y: number;
};

export const FM_LINKS: readonly LinkDefinition[] = [
  { param: "m2_to_m1", label: "M2 to M1", max: 10, path: "M 132 150 L 268 150", x: 200, y: 138 },
  { param: "m1_index", label: "M1 to C", max: 10, path: "M 332 150 L 448 150", x: 390, y: 138 },
  { param: "m2_to_c", label: "M2 to C", max: 10, path: "M 112 120 Q 290 20 468 120", x: 290, y: 64 },
  { param: "feedback", label: "Feedback", max: 1, path: "M 84 122 C 40 60 160 60 116 122", x: 100, y: 66 },
];

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A vertical drag's value, matching the face's coarse and Shift-fine sensitivity. */
export function linkValueFromDrag(startValue: number, startY: number, currentY: number, max: number, fine = false) {
  return clamp(startValue + (startY - currentY) / (fine ? 600 : 60) * max / 2, 0, max);
}

/** One keyboard or wheel nudge, in the routing parameter's own units. */
export function linkNudge(value: number, direction: -1 | 1, max: number, fine = false) {
  return clamp(value + direction * max / (fine ? 200 : 40), 0, max);
}

/** The routing line's visual strength is a pure function of its depth. */
export function linkAppearance(value: number, max: number) {
  const norm = clamp(value / max, 0, 1);
  return { strokeWidth: 1.2 + 6 * norm, opacity: value > 0 ? 0.35 + 0.65 * norm : 0.18 };
}

/** A drag holds one bridge gesture open, regardless of how many preview moves it receives. */
export function beginLinkDrag(bridge: ParamBridge, param: string, max: number, startY: number) {
  const startValue = bridge.get(param).gesture ?? bridge.get(param).base;
  const gesture = bridge.begin([param]);
  return {
    move(currentY: number, fine = false) {
      gesture.set(param, linkValueFromDrag(startValue, startY, currentY, max, fine));
    },
    commit() {
      return gesture.commit();
    },
    cancel() {
      gesture.cancel();
    },
  };
}

/** A wheel or arrow key is intentionally one short gesture and therefore one undo step. */
export function nudgeLink(bridge: ParamBridge, param: string, max: number, direction: -1 | 1, fine = false) {
  const value = bridge.get(param).gesture ?? bridge.get(param).base;
  return bridge.set(param, linkNudge(value, direction, max, fine));
}
