import { useEffect, useState } from "react";
import { director } from "../../debug/director.ts";

type ReadState<T> = { path: string; data?: T; problem?: string; journey?: string };
/** Abort obsolete queries; record render only after React commits the matching response. */
export function useSurfaceRead<T>(path: string | undefined, title: string, trace = true) {
  const [state, setState] = useState<ReadState<T>>({ path: "" });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController(), journey = trace ? director.begin("command", title) : undefined;
    let done = false;
    void (async () => {
      try {
        const response = await fetch(`/api/surface/${path}`, { method: "GET", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? `Surface inspection answered ${response.status}.`);
        if (controller.signal.aborted) return;
        if (journey) director.stage(journey, "query", true, path);
        done = true; setState({ path, data, journey });
      } catch (error) {
        if (controller.signal.aborted) return;
        const problem = error instanceof Error ? error.message : "Surface inspection failed.";
        if (journey) director.stage(journey, "query", false, problem);
        done = true; setState({ path, problem, journey });
      }
    })();
    return () => {
      controller.abort();
      if (journey && !done) { director.stage(journey, "query", null, "Query cancelled"); director.end(journey); }
      else if (journey) director.end(journey);
    };
  }, [path, title, trace]);
  useEffect(() => {
    if (state.path === path && state.journey) {
      director.stage(state.journey, "render", true, state.problem ? "Problem shown" : "Response shown"); director.end(state.journey);
    }
  }, [state, path]);
  return state.path === path ? { data: state.data, problem: state.problem, loading: false } : { data: undefined, problem: undefined, loading: Boolean(path) };
}
