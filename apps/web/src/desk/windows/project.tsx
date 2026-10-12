import { registerBody } from "../bodies.ts";
import { workspaceSnapshot } from "../workspace.ts";
import { ProjectWindow } from "./ProjectWindow.tsx";

registerBody("project", () => <ProjectWindow workspace={workspaceSnapshot()} />);
