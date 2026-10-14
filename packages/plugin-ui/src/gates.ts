// The "not yet" lists of the no-loose-ends gates that faces and presets own (`how-it-works-2026-10-11.md` §2.1 tests 4
// and 5, §7.11). Each list may only shrink; the tests fail when a module on it is done (take it off) or when a module
// off it is not (put it back with a reason). Both reach zero by DK5.

/** Faces that do not yet pass the state matrix (rest, hover, focus, active, modulated, disabled): the five custom glasses the coordinator builds (AutoFace passes it for the other 19, DK3 K3). */
export const STATE_MATRIX_NOT_YET: readonly string[] = [];

/** The fewest factory presets a module ships with (Sounds for instruments). */
export const MIN_PRESETS = 4;

/** Modules with fewer than MIN_PRESETS factory presets today (lane P fills them, DK3). */
/** The FX wave (2026-10-12): each lane removes its own id when its presets land. */
/** Oracle (C2, 2026-10-14): its sounds are generated cells, not presets; its factory recipes come with the face lane. */
export const PRESETS_NOT_YET: readonly string[] = ["oracle"];
