import { useEffect, useMemo, useState } from "react";
import { GlassButton } from "@/components/liquid-glass";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { bugreport, dnsStatus, ping, type DnsStatus, type PingReply, type TailscaleSnapshot } from "@/lib/tailscale";
import { Copy, Icon, Row, Section, Sheet, Tag, ipv4, shortName, useRun } from "@/ui/kit";
import { latencyByCode, recheck, useWorld } from "@/ui/world";

/* How this device reaches the internet and the tailnet. Read-mostly diagnostics. */
export function Network({ ts }: { ts: TailscaleSnapshot }) {
  const world = useWorld();
  const nc = world.netcheck;
  const [run] = useRun();
  const [dns, setDns] = useState<DnsStatus | null>(null);
  const acceptDns = ts.prefs?.["accept-dns"];
  useEffect(() => void dnsStatus().then(setDns).catch(() => setDns(null)), [acceptDns]);

  const relays = useMemo(() => {
    const lat = latencyByCode(world);
    return Object.values(world.derp?.Regions ?? {})
      .filter((r) => lat[r.RegionCode] != null)
      .map((r) => ({ id: r.RegionID, name: r.RegionName, code: r.RegionCode, ms: lat[r.RegionCode] }))
      .sort((a, b) => a.ms - b.ms)
      .slice(0, 8);
  }, [world]);
  const maxMs = Math.max(1, ...relays.map((r) => r.ms));
  const mapping = nc && [nc.UPnP && "UPnP", nc.PMP && "NAT-PMP", nc.PCP && "PCP"].filter(Boolean).join(", ");

  return (
    <Sheet
      title="Network"
      description="How this device reaches the internet and your tailnet."
      actions={
        <GlassButton size="sm" icon={<Icon.refresh />} disabled={world.checking} onClick={() => void run(recheck)}>
          {world.checking ? "Checking" : "Run check again"}
        </GlassButton>
      }
    >
      <Section title="Connectivity" hint={nc ? `Checked ${new Date(nc.Now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : undefined}>
        {!nc ? (
          <Row label={world.checking ? "Checking your connection" : "No check yet"} description="This takes a few seconds." />
        ) : (
          <>
            <Row label="UDP" description="Lets devices connect to each other directly.">
              {nc.UDP ? <Tag tone="ice">Works</Tag> : <Tag tone="amber">Blocked — traffic will be relayed</Tag>}
            </Row>
            <Row label="IPv4">
              {nc.IPv4 ? <><Copy value={nc.GlobalV4} /><Tag tone="ice">Works</Tag></> : <Tag>Not available</Tag>}
            </Row>
            <Row label="IPv6">
              {nc.IPv6 ? <><Copy value={nc.GlobalV6} /><Tag tone="ice">Works</Tag></> : <Tag>{nc.OSHasIPv6 ? "No route out" : "Not available"}</Tag>}
            </Row>
            <Row label="Varies by destination" description="Whether your router changes your public port for each device you talk to.">
              {nc.MappingVariesByDestIP ? <Tag tone="amber">Hard NAT — direct paths are harder</Tag> : <Tag>{nc.MappingVariesByDestIP === false ? "No" : "Unknown"}</Tag>}
            </Row>
            <Row label="Port mapping" description="Your router can open a port for Tailscale on request.">
              {mapping ? <Tag tone="ice">Available · {mapping}</Tag> : <Tag>Not available</Tag>}
            </Row>
            <Row label="Captive portal" description="A sign-in page, like on hotel or café Wi-Fi.">
              {nc.CaptivePortal ? <Tag tone="amber">Found — sign in to the network</Tag> : <Tag>{nc.CaptivePortal === false ? "None" : "Not checked"}</Tag>}
            </Row>
          </>
        )}
      </Section>

      {relays.length > 0 && (
        <Section title="Relay latency" hint="Used when a direct path isn't possible">
          {relays.map((r) => {
            const home = r.id === nc?.PreferredDERP;
            return (
              <div key={r.id} className="grid grid-cols-[minmax(0,10rem)_3.5rem_minmax(0,1fr)_4rem] items-center gap-3 px-4 py-2.5">
                <span className="truncate text-body">{r.name}{home && <span className="ml-2 text-caption text-ice">Home</span>}</span>
                <span className="font-mono text-caption text-slate">{r.code}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-white/5">
                  <span className={`block h-full rounded-full ${home ? "bg-ice" : "bg-slate"}`} style={{ width: `${Math.max(3, (r.ms / maxMs) * 100)}%` }} />
                </span>
                <span className="text-right text-ui tabular-nums text-mist">{Math.round(r.ms)} ms</span>
              </div>
            );
          })}
        </Section>
      )}

      <Dns dns={dns} />
      <PingDevice ts={ts} />

      <Section title="Health">
        {ts.health.length ? (
          ts.health.map((h, i) => <div key={i} className="px-4 py-3 text-ui text-amber">{h}</div>)
        ) : (
          <Row label="No problems reported" />
        )}
      </Section>

      <BugReport />
    </Sheet>
  );
}

function Dns({ dns }: { dns: DnsStatus | null }) {
  if (!dns) return null;
  const suffix = dns.CurrentTailnet?.MagicDNSSuffix;
  const split = Object.entries(dns.SplitDNSRoutes ?? {});
  const addrs = (rs?: { Addr: string }[] | null) =>
    rs?.length ? <span className="font-mono text-ui text-mist">{rs.map((r) => r.Addr).join(", ")}</span> : <span className="text-ui text-mist">System default</span>;
  return (
    <Section title="DNS">
      <Row label="Tailscale DNS" description={dns.TailscaleDNS ? "Tailnet names resolve and your admin's DNS settings apply." : "Turn on in Settings to resolve tailnet names."}>
        <Tag tone={dns.TailscaleDNS ? "ice" : "slate"}>{dns.TailscaleDNS ? "On" : "Off"}</Tag>
      </Row>
      {dns.SystemDNSError && <div className="px-4 py-3 text-ui text-rose">{dns.SystemDNSError}</div>}
      {suffix && <Row label="MagicDNS suffix" description="Devices are reachable as name.suffix."><Copy value={suffix} /></Row>}
      <Row label="Resolvers">{addrs(dns.Resolvers)}</Row>
      {!!dns.SearchDomains?.length && <Row label="Search domains"><span className="font-mono text-ui text-mist">{dns.SearchDomains.join(", ")}</span></Row>}
      {split.map(([domain, rs]) => (
        <Row key={domain} label={<span className="font-mono text-ui">{domain.replace(/\.$/, "")}</span>} description="Split DNS: names here go to these resolvers">
          {addrs(rs)}
        </Row>
      ))}
    </Section>
  );
}

function PingDevice({ ts }: { ts: TailscaleSnapshot }) {
  const [run, busy] = useRun();
  const peers = Object.values(ts.status?.Peer ?? {}).filter((p) => p.Online).sort((a, b) => shortName(a).localeCompare(shortName(b)));
  const [id, setId] = useState<string | null>(null);
  const [pings, setPings] = useState<PingReply[] | null>(null);
  const target = peers.find((p) => p.ID === id);
  return (
    <Section title="Ping a device">
      <Row label="Device" description={peers.length ? "Shows whether the path is direct or relayed." : "No other devices are online."}>
        <GlassSelect label={<span className="sr-only">Device to ping</span>} className="w-52! gap-0!" placeholder="Choose a device" value={id} onValueChange={(v) => { setId(v); setPings(null); }}
          options={peers.map((p) => ({ value: p.ID, label: shortName(p) }))} />
        <GlassButton size="sm" icon={<Icon.ping />} disabled={busy || !target} onClick={() => target && void run(async () => setPings(await ping(ipv4(target), 4)))}>
          {busy ? "Pinging" : "Ping"}
        </GlassButton>
      </Row>
      {pings && (
        <ol className="space-y-1 px-4 py-3 font-mono text-caption">
          {!pings.length && <li className="text-slate">No replies</li>}
          {pings.map((p, i) => (
            <li key={i} className="flex justify-between gap-4">
              <span className={p.via.type === "direct" ? "text-ice" : "text-amber"}>
                {p.via.type === "derp" ? `via DERP ${p.via.region}` : p.via.type === "unknown" ? p.via.label : `${p.via.type} ${p.via.endpoint}`}
              </span>
              <span>{Math.round(p.latencyMs)} ms</span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

function BugReport() {
  const [run, busy] = useRun();
  const [id, setId] = useState<string | null>(null);
  return (
    <Section title="Support">
      <Row label="Bug report" description="Marks your logs so Tailscale support can find them.">
        <GlassButton size="sm" disabled={busy} onClick={() => void run(async () => setId(await bugreport()), "Bug report created")}>
          {busy ? "Creating" : id ? "Create another" : "Create bug report"}
        </GlassButton>
      </Row>
      {id && (
        <div className="px-4 py-3">
          <Copy value={id} className="break-all text-left" />
          <div className="mt-1 text-caption text-slate">Give this identifier to Tailscale support so they can find your logs.</div>
        </div>
      )}
    </Section>
  );
}
