import { MidiSection } from "../performance/MidiSection.tsx";
import { registerBody } from "../bodies.ts";
import { workspaceSnapshot } from "../workspace.ts";
import { ProjectWindow } from "./ProjectWindow.tsx";

registerBody("project", () => <ProjectWindow workspace={workspaceSnapshot()} />);
// MIDI input, the computer keys and recording settings (P4), in a window of their own so they are one click away.
registerBody("midi", () => <div className="cs-panel desk-midi-window"><MidiSection /></div>);
