// The Faces lane (DK3): the Plugin and Instrument windows, both a PluginFrame (desk/plugin/PluginFrame.tsx).
import { registerBody } from "../bodies.ts";
import { PluginFrame } from "../plugin/PluginFrame.tsx";
import { registerFace } from "@creation-studio/plugin-ui";
import { ProEqFace } from "@creation-studio/plugin-ui/proeq";
import { ProFilterFace } from "@creation-studio/plugin-ui/profilter";
import { FmFace } from "@creation-studio/plugin-ui/instruments";
import { AcidFace } from "@creation-studio/plugin-ui/instruments/acid";
import { PsyBassFace } from "@creation-studio/plugin-ui/instruments/psybass";
import "@creation-studio/plugin-ui/instruments/acid.css";
import "@creation-studio/plugin-ui/instruments/psybass.css";

// The custom glass faces (PF4 and on); the rest are AutoFace.
registerFace("proeq", ProEqFace);
registerFace("profilter", ProFilterFace);
registerFace("acid", AcidFace);
registerFace("psybass", PsyBassFace);
registerFace("fm", FmFace);

registerBody("plugin", PluginFrame);
registerBody("instrument", PluginFrame);
