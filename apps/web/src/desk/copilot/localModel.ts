import { useEffect } from "react";
import { create } from "zustand";

export const START_LOCAL = "~/Desktop/codex/my_project/ai-llm/scripts/serve-qwen.sh iq4";
export type Health = { state: "on" | "off" | "busy"; reason?: string; start: string };
export const useLocalModel = create<{ health: Health; calls: number }>(() => ({ health: { state: "off", reason: "Checking the local model…", start: START_LOCAL }, calls: 0 }));
export async function localApi<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...(body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(body === undefined ? 5000 : 195_000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `The studio server answered ${response.status}.`);
  return data as T;
}
let listeners = 0, timer: ReturnType<typeof setInterval> | undefined, checking = false;
export async function refreshLocalHealth() {
  if (checking) return;
  checking = true;
  try { useLocalModel.setState({ health: await localApi<Health>("/local/health") }); }
  catch { useLocalModel.setState({ health: { state: "off", reason: "The studio could not reach the local model. Check the studio server and helper terminal.", start: START_LOCAL } }); }
  finally { checking = false; }
}
export function useLocalHealth(): Health {
  const health = useLocalModel((s) => s.health), calls = useLocalModel((s) => s.calls);
  useEffect(() => {
    if (++listeners === 1) { void refreshLocalHealth(); timer = setInterval(() => void refreshLocalHealth(), 10_000); }
    return () => { if (--listeners === 0) { clearInterval(timer); timer = undefined; } };
  }, []);
  return calls ? { ...health, state: "busy" } : health;
}
export async function withLocalBusy<T>(call: () => Promise<T>): Promise<T> {
  useLocalModel.setState((s) => ({ calls: s.calls + 1 }));
  try { return await call(); }
  finally { useLocalModel.setState((s) => ({ calls: s.calls - 1 })); void refreshLocalHealth(); }
}
