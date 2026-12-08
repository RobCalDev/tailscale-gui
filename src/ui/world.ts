import { useEffect, useSyncExternalStore } from "react";
import { derpMap, netcheck, type DerpMap, type Netcheck } from "@/lib/tailscale";

/* The slow-changing picture of the network around the tailnet: DERP regions and this
   machine's latency to them. Read once at start; Network can ask for a fresh netcheck. */

type World = { derp: DerpMap | null; netcheck: Netcheck | null; checking: boolean };
let world: World = { derp: null, netcheck: null, checking: false };
const subs = new Set<() => void>();
const set = (patch: Partial<World>) => {
  world = { ...world, ...patch };
  subs.forEach((s) => s());
};

let started = false;
export async function recheck() {
  set({ checking: true });
  try {
    set({ netcheck: await netcheck() });
  } finally {
    set({ checking: false });
  }
}

export function useWorld() {
  useEffect(() => {
    if (started) return;
    started = true;
    void derpMap().then((derp) => set({ derp })).catch(() => undefined);
    void recheck().catch(() => undefined);
  }, []);
  return useSyncExternalStore((cb) => (subs.add(cb), () => subs.delete(cb)), () => world);
}

/** Region code → latency in ms. */
export function latencyByCode(w: World): Record<string, number> {
  const out: Record<string, number> = {};
  if (!w.derp || !w.netcheck) return out;
  for (const [id, ns] of Object.entries(w.netcheck.RegionLatency ?? {})) {
    const r = w.derp.Regions[id];
    if (r) out[r.RegionCode] = ns / 1e6; // netcheck reports nanoseconds
  }
  return out;
}
