// The Faces lane (DK3): the Plugin and Instrument windows, both a PluginFrame (desk/plugin/PluginFrame.tsx).
import { registerBody } from "../bodies.ts";
import { PluginFrame } from "../plugin/PluginFrame.tsx";
import { registerFace } from "@creation-studio/plugin-ui";
import { ProEqFace } from "@creation-studio/plugin-ui/proeq";
import { ProFilterFace } from "@creation-studio/plugin-ui/profilter";

// The custom glass faces (PF4 and on); the rest are AutoFace.
registerFace("proeq", ProEqFace);
registerFace("profilter", ProFilterFace);

registerBody("plugin", PluginFrame);
registerBody("instrument", PluginFrame);
