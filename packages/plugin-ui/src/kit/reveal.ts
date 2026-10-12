import { useEffect, useRef } from "react";
import { SAG_REVEAL } from "./sag.ts";

export function useParameterReveal(address: string, reveal: (param: string) => void) {
  const latest = useRef(reveal);
  latest.current = reveal;
  useEffect(() => {
    const onReveal = (event: Event) => {
      const detail = (event as CustomEvent<{ address: string; param: string }>).detail;
      if (detail?.address === address) latest.current(detail.param);
    };
    document.addEventListener(SAG_REVEAL, onReveal);
    return () => document.removeEventListener(SAG_REVEAL, onReveal);
  }, [address]);
}
