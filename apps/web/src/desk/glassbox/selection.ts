import { create } from "zustand";

/** Graph ids are UI selection, not song node addresses or workspace schema references. */
export const useGlassboxTarget = create<{ nodeId: string; revision: number }>(() => ({ nodeId: "port::comp/key", revision: 0 }));
