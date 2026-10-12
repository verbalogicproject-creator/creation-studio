import { collaborativeReport, director } from "./director.ts";

/** Read-only console sensors, available only on an explicitly requested dev page. */
export const devDirector = {
  getState: director.getState,
  state: director.state,
  report: collaborativeReport,
};
declare global { interface Window { __director?: typeof devDirector } }
export function installDevDirector(view: Window) {
  if (new URL(view.location.href).searchParams.get("dev") !== "1") return () => {};
  view.__director = devDirector;
  return () => { if (view.__director === devDirector) delete view.__director; };
}
