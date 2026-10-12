// The Faces lane (DK3, IF): the Plugin and Instrument windows, both a PluginFrame (desk/plugin/PluginFrame.tsx), and the
// custom faces registered for their modules (the rest are AutoFace).
import { registerBody } from "../bodies.ts";
import { PluginFrame } from "../plugin/PluginFrame.tsx";
import { registerFace } from "@creation-studio/plugin-ui";
import { ProEqFace } from "@creation-studio/plugin-ui/proeq";
import { ProFilterFace } from "@creation-studio/plugin-ui/profilter";
import { ProCompFace } from "@creation-studio/plugin-ui/procomp";
import { ProGateFace } from "@creation-studio/plugin-ui/progate";
import "@creation-studio/plugin-ui/progate.css";
import { ProMbFace } from "@creation-studio/plugin-ui/promb";
import "@creation-studio/plugin-ui/promb.css";
import { PsyFxFace } from "@creation-studio/plugin-ui/instruments/psyfx";
import "@creation-studio/plugin-ui/instruments/psyfx.css";
import { WavetableFace } from "@creation-studio/plugin-ui/instruments/wavetable";
import "@creation-studio/plugin-ui/instruments/wavetable.css";
import { AcidFace } from "@creation-studio/plugin-ui/instruments/acid";
import { PsyBassFace } from "@creation-studio/plugin-ui/instruments/psybass";
import { FmFace } from "@creation-studio/plugin-ui/instruments/fm";
import { LiteSynthFace } from "@creation-studio/plugin-ui/instruments/litesynth";
import { PercFace } from "@creation-studio/plugin-ui/instruments/perc";
import "@creation-studio/plugin-ui/instruments/perc.css";
import { KickFace } from "@creation-studio/plugin-ui/instruments/kick";
import { DrumKitFace } from "@creation-studio/plugin-ui/instruments/drumkit";
import "@creation-studio/plugin-ui/instruments/acid.css";
import "@creation-studio/plugin-ui/instruments/psybass.css";
import "@creation-studio/plugin-ui/instruments/fm.css";
import "@creation-studio/plugin-ui/instruments/litesynth.css";
import "@creation-studio/plugin-ui/instruments/kick.css";
import "@creation-studio/plugin-ui/instruments/drumkit.css";

registerFace("proeq", ProEqFace);
registerFace("profilter", ProFilterFace);
registerFace("procomp", ProCompFace);
registerFace("progate", ProGateFace);
registerFace("promb", ProMbFace);
registerFace("acid", AcidFace);
registerFace("wavetable", WavetableFace);
registerFace("psyfx", PsyFxFace);
registerFace("psybass", PsyBassFace);
registerFace("fm", FmFace);
registerFace("litesynth", LiteSynthFace);
registerFace("perc", PercFace);
registerFace("kick", KickFace);
registerFace("drumkit", DrumKitFace);

registerBody("plugin", PluginFrame);
registerBody("instrument", PluginFrame);
