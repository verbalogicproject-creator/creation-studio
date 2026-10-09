import { useEffect, useState } from "react";
import { appliedValue, useAudio } from "./audio.ts";

/** Poll only visible values, with one request per value in flight. Read-back is render-ahead. */
export function useAppliedValues(key: string | undefined, params: readonly string[]): Record<string, number> {
  const status = useAudio((s) => s.status);
  const signature = JSON.stringify(params);
  const [sample, setSample] = useState<{ key: string; signature: string; values: Record<string, number> }>();
  useEffect(() => {
    if (key === undefined || status !== "ready") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const values: Record<string, number> = {};
      await Promise.all((JSON.parse(signature) as string[]).map(async (param) => {
        const value = await appliedValue(key, param);
        if (value !== undefined && Number.isFinite(value)) values[param] = value;
      }));
      if (!active) return;
      setSample({ key, signature, values });
      timer = setTimeout(() => void poll(), 100);
    };
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [key, signature, status]);
  return status === "ready" && sample !== undefined && sample.key === key && sample.signature === signature ? sample.values : {};
}

export function useAppliedValue(key: string | undefined, param: string): number | undefined {
  return useAppliedValues(key, [param])[param];
}
