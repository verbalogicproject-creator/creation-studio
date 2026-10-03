// Small line icons in the design's style (24 px grid, 2 px round strokes).
import type { ReactNode } from "react";

const svg = (size: number, children: ReactNode, fill = "none") => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const IconPlay = () => svg(22, <path d="M8 5v14l11-7z" stroke="none" />, "currentColor");
export const IconPause = () => svg(22, <path d="M7 5h4v14H7zM13 5h4v14h-4z" stroke="none" />, "currentColor");
export const IconStop = () => svg(22, <path d="M6 6h12v12H6z" stroke="none" />, "currentColor");
export const IconRecord = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
    <circle className="cs-rec-dot" cx="12" cy="12" r="7" />
  </svg>
);
export const IconLoop = () => svg(22, <path d="M17 2l4 4-4 4V7H7a2 2 0 0 0-2 2v2H3V9a4 4 0 0 1 4-4h10V2zM7 22l-4-4 4-4v3h10a2 2 0 0 0 2-2v-2h2v2a4 4 0 0 1-4 4H7v3z" stroke="none" />, "currentColor");
export const IconPanic = () => svg(20, <><path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z" /><path d="M9 9l6 6M15 9l-6 6" /></>);
export const IconWarn = () => svg(18, <><path d="M12 3 2 21h20z" /><path d="M12 10v5M12 18v.5" /></>);
export const IconUndo = () => svg(18, <path d="M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10h-3" />);
export const IconRedo = () => svg(18, <path d="M15 7l5 5-5 5M20 12H10a5 5 0 0 0 0 10h3" />);
export const IconBack = () => svg(18, <path d="M15 5l-7 7 7 7" />);
export const IconCheck = () => svg(14, <path d="M4 12l5 5 11-11" />);
export const IconClose = () => svg(18, <path d="M6 6l12 12M18 6L6 18" />);
export const IconMinus = () => svg(18, <path d="M5 12h14" />);
export const IconPlus = () => svg(18, <path d="M12 5v14M5 12h14" />);
export const IconDev = () => svg(18, <path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />);
export const IconSpeaker = () => svg(64, <><path d="M4 9v6h4l6 5V4L8 9z" fill="currentColor" /><path d="M17 8.5a5 5 0 0 1 0 7M19.5 6a8.5 8.5 0 0 1 0 12" /></>);
export const IconMic = () => svg(22, <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>);
export const IconRack = () => svg(22, <><rect x="3" y="4" width="18" height="4" rx="1" /><rect x="3" y="10" width="18" height="4" rx="1" /><rect x="3" y="16" width="18" height="4" rx="1" /><path d="M6 6h2M6 12h2M6 18h2" /></>);
export const IconPlaylist = () => svg(22, <><rect x="3" y="4" width="8" height="4" rx="1" /><rect x="13" y="4" width="8" height="4" rx="1" /><rect x="3" y="10" width="13" height="4" rx="1" /><rect x="7" y="16" width="10" height="4" rx="1" /></>);
export const IconMixer = () => svg(22, <><path d="M6 3v18M12 3v18M18 3v18" /><rect x="3.5" y="13" width="5" height="4" rx="1" /><rect x="9.5" y="6" width="5" height="4" rx="1" /><rect x="15.5" y="10" width="5" height="4" rx="1" /></>);
export const IconRoll = () => svg(22, <><path d="M3 7h18M3 12h18M3 17h18" /><rect x="5" y="4.5" width="6" height="5" rx="1" /><rect x="10" y="14.5" width="8" height="5" rx="1" /></>);
export const IconPatch = () => svg(22, <><rect x="3" y="4" width="7" height="6" rx="1" /><rect x="14" y="14" width="7" height="6" rx="1" /><path d="M10 7h2a2 2 0 0 1 2 2v5" /></>);
export const IconKnob = () => svg(20, <><circle cx="12" cy="12" r="8" /><path d="M12 12V6" /></>);
export const IconDrums = () => svg(22, <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="8" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /><rect x="13" y="13" width="8" height="8" rx="1.5" /></>);
export const IconMod =() => svg(22, <path d="M2 12c3-9 5-9 8 0s5 9 8 0c1-3 2-3 4 0" />);
export const IconSocket = () => svg(22, <><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /><path d="M12 2v4M12 18v4" /></>);

export const IconFx = () => svg(22, <><path d="M3 12h18M3 5h18M3 19h18" /><path d="M4 12c3 0 3-8 8-8s5 8 8 8" /></>);
