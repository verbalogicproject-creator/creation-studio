// The Faces lane (DK3): the Plugin and Instrument windows, both a PluginFrame (desk/plugin/PluginFrame.tsx).
import { registerBody } from "../bodies.ts";
import { PluginFrame } from "../plugin/PluginFrame.tsx";

registerBody("plugin", PluginFrame);
registerBody("instrument", PluginFrame);
