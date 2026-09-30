// "Fine mode" as a toggle (a knob's menu): while it is on, every knob and fader drag moves a tenth as far. It is the
// same fine mode as a second finger held or Shift, for a phone with one free hand. Page memory only.
import { create } from "zustand";

export const useFineMode = create<{ on: boolean }>()(() => ({ on: false }));
export const toggleFineMode = () => useFineMode.setState((s) => ({ on: !s.on }));
