import { COMMANDS } from "../registry.ts";
import { matchesKey } from "../commands.ts";

/** Editors let the desk's registered shortcuts bubble, including future additions. */
export const isDeskCommandKey = (event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">): boolean =>
  COMMANDS.some((command) => command.keys !== undefined && matchesKey(command.keys, event));
