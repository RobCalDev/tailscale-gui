import { useMemo, useState } from "react";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import type { PeerStatus, TailscaleSnapshot } from "@/lib/tailscale";
import { Copy, Empty, Icon, Section, Sheet, Tag, bytes, connection, ipv4, osName, shortName } from "@/ui/kit";

/* Every device on the tailnet, online first. A row opens the device on the map. */
export function Devices({ ts, onShow }: { ts: TailscaleSnapshot; onShow(id: string): void }) {
  const [q, setQ] = useState("");
  const peers = useMemo(() => Object.values(ts.status?.Peer ?? {}), [ts.status]);
  const match = (p: PeerStatus) => {
    const s = q.trim().toLowerCase();
    return !s || [shortName(p), p.OS, ...(p.TailscaleIPs ?? []), ...(p.Tags ?? [])].some((v) => v.toLowerCase().includes(s));
  };
  const sort = (a: PeerStatus, b: PeerStatus) => shortName(a).localeCompare(shortName(b));
  const online = peers.filter((p) => p.Online && match(p)).sort(sort);
  const offline = peers.filter((p) => !p.Online && match(p)).sort(sort);
  const self = ts.status?.Self;

  return (
    <Sheet
      title="Devices"
      description={`${peers.filter((p) => p.Online).length} of ${peers.length} online`}
      actions={
        <GlassInput
          aria-label="Find a device"
          placeholder="Name, IP, OS or tag"
          size="sm"
          value={q}
          onValueChange={setQ}
          start={<Icon.search />}
          className="w-60"
        />
      }
    >
      {self && match(self) && (
        <Section title="This device">
          <DeviceRow p={self} onShow={onShow} self />
        </Section>
      )}
      {online.length > 0 && (
        <Section title="Online" hint={`${online.length}`}>
          {online.map((p) => <DeviceRow key={p.ID} p={p} onShow={onShow} />)}
        </Section>
      )}
      {offline.length > 0 && (
        <Section title="Offline" hint={`${offline.length}`}>
          {offline.map((p) => <DeviceRow key={p.ID} p={p} onShow={onShow} />)}
        </Section>
      )}
      {!online.length && !offline.length && q && <div className="mt-4"><Empty title={`No device matches “${q}”`}>Try part of a name, an IP address or a tag.</Empty></div>}
    </Sheet>
  );
}

function DeviceRow({ p, onShow, self }: { p: PeerStatus; onShow(id: string): void; self?: boolean }) {
  const c = connection(p);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onShow(p.ID)}
      onKeyDown={(e) => e.key === "Enter" && onShow(p.ID)}
      className="grid cursor-pointer grid-cols-[minmax(0,1fr)_9rem_minmax(0,17rem)] items-center gap-4 px-4 py-3 hover:bg-white/[0.035]"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className={`size-2 shrink-0 rounded-full ${p.Online || self ? (p.CurAddr || self ? "bg-ice" : "bg-amber") : "border border-slate"}`} />
        <div className="min-w-0">
          <div className={`truncate text-body font-medium ${p.Online || self ? "" : "text-mist"}`}>{shortName(p)}</div>
          <div className="truncate text-caption text-slate">{osName(p.OS)}{p.Tags?.length ? ` · ${p.Tags.map((t) => t.replace(/^tag:/, "")).join(", ")}` : ""}</div>
        </div>
      </div>
      <Copy value={ipv4(p)} className="justify-self-start" />
      <div className="flex items-center gap-1.5 justify-self-end">
        {p.ExitNode && <Tag tone="ice">Exit node in use</Tag>}
        {!p.ExitNode && p.ExitNodeOption && <Tag>Exit node</Tag>}
        {(p.PrimaryRoutes?.length ?? 0) > 0 && <Tag>Subnets</Tag>}
        {self ? <Tag tone="ice">You</Tag> : <Tag tone={c.tone}>{c.label}</Tag>}
        {!self && p.Online && p.Active && <span className="w-16 text-right text-caption text-slate">{bytes(p.RxBytes + p.TxBytes)}</span>}
      </div>
    </div>
  );
}
