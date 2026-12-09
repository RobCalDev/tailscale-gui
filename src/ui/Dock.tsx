import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { down, setExitNode, type TailscaleSnapshot } from "@/lib/tailscale";
import { Copy, Tag, Toggle, ipv4, shortName, useRun } from "@/ui/kit";

/* This device, always in reach at the bottom left: the connection switch, its address
   and the exit node it routes through. */
export function Dock({ ts, compact }: { ts: TailscaleSnapshot; compact: boolean }) {
  const [run] = useRun();
  const self = ts.status?.Self;
  if (!self) return null;
  const peers = Object.values(ts.status?.Peer ?? {});
  const exits = peers.filter((p) => p.ExitNodeOption).sort((a, b) => Number(b.Online) - Number(a.Online) || shortName(a).localeCompare(shortName(b)));
  const current = peers.find((p) => p.ExitNode);
  const shields = ts.prefs?.["shields-up"];

  return (
    <div className={`frost absolute bottom-4 left-4 z-10 rounded-[24px] ${compact ? "w-[calc(40%-48px)] min-w-[260px] max-w-[340px] p-4" : "w-[340px] p-5"}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="truncate text-lead font-semibold tracking-[-0.01em]">{shortName(self)}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3"><Copy value={ipv4(self)} /></div>
        </div>
        <Toggle liquid size="lg" checked onChange={(on) => !on && void run(down, "Disconnected")} />
      </div>
      {!compact && (
        <div className="mt-4">
          <GlassSelect
            label="Exit node"
            value={current?.ID ?? "none"}
            onValueChange={(v) => {
              const p = exits.find((e) => e.ID === v);
              void run(() => setExitNode(p ? ipv4(p) : ""), p ? `Routing through ${shortName(p)}` : "Exit node off");
            }}
            options={[
              { value: "none", label: "None, use my own internet" },
              ...exits.map((p) => ({ value: p.ID, label: `${shortName(p)}${p.Online ? "" : " (offline)"}`, disabled: !p.Online })),
            ]}
          />
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {current ? <Tag tone="ice">Exit via {shortName(current)}</Tag> : <Tag>Own internet</Tag>}
        {shields && <Tag tone="amber">Shields up</Tag>}
        {ts.health.length > 0 && <Tag tone="amber">{ts.health.length} health {ts.health.length === 1 ? "warning" : "warnings"}</Tag>}
        {ts.filesWaiting && <Tag tone="ice">Files waiting</Tag>}
      </div>
    </div>
  );
}
