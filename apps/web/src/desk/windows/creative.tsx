// DK4: the Forge (a Lyria take turned into a playable sound) and the Lyria designer (a prompt for a new take) as desk
// windows, their logic kept from the phone page; generating still asks before it spends, as on the phone.
import { ForgeBody } from "../../pages/Synth/parts/ForgeView.tsx";
import { DesignerContent } from "../../pages/Synth/parts/PromptDesigner.tsx";
import { registerBody, type WindowBodyProps } from "../bodies.ts";
import { ToolShell } from "../tools/ToolShell.tsx";

function ForgeWindow(props: WindowBodyProps) {
  return <ToolShell {...props}><ForgeBody {...(props.window.ref?.kind === "channel" ? { channelId: props.window.ref.id } : {})} /></ToolShell>;
}
function DesignerWindow(props: WindowBodyProps) {
  return <ToolShell {...props}><DesignerContent /></ToolShell>;
}

registerBody("forge", ForgeWindow);
registerBody("designer", DesignerWindow);
