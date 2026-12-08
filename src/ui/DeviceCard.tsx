import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { GlassButton } from "@/components/liquid-glass";
import { ping, sendFiles, setExitNode, type PeerStatus, type PingReply, type TailscaleSnapshot } from "@/lib/tailscale";
import { Copy, Icon, Tag, ago, bytes, connection, ipv4, shortName, useRun } from "@/ui/kit";

const inTauri = "__TAURI_INTERNALS__" in window;

/* One device, picked on the map: who it is, how we reach it, and what you can do with it. */
export function DeviceCard({ ts, peer, onClose }: { ts: TailscaleSnapshot; peer: PeerStatus; onClose(): void }) {
  const [run, busy] = useRun();
  const [pings, setPings] = useState<PingReply[] | null>(null);
  const self = ts.status?.Self?.ID === peer.ID;
  const conn = connection(peer);
  const owner = ts.status?.User?.[String(peer.UserID)];
  const dns = peer.DNSName.replace(/\.$/, "");
  const routes = peer.PrimaryRoutes ?? [];

  return (
    <section className="frost sheet-in flex h-full flex-col overflow-hidden rounded-[26px]">
      <header className="flex items-start justify-between gap-4 px-6 pb-3 pt-6">
        <div className="min-w-0">
          <h2 className="truncate text-title font-semibold tracking-[-0.01em]">{shortName(peer)}</h2>
          <div className="mt-1 text-ui text-slate">{peer.OS || "Unknown OS"}{owner ? ` · ${owner.DisplayName || owner.LoginName}` : ""}</div>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-8 place-items-center rounded-full text-mist hover:bg-white/10 hover:text-fog">
          <Icon.close />
        </button>
      </header>
      <div className="scroll min-h-0 flex-1 space-y-5 px-6 pb-6">
        <div className="flex flex-wrap gap-1.5">
          {self ? <Tag tone="ice">This device</Tag> : <Tag tone={conn.tone}>{conn.label}</Tag>}
          {peer.ExitNode && <Tag tone="ice">Your exit node</Tag>}
          {peer.ExitNodeOption && !peer.ExitNode && <Tag>Exit node</Tag>}
          {routes.length > 0 && <Tag>Subnet router</Tag>}
          {peer.Tags?.map((t) => <Tag key={t} mono>{t.replace(/^tag:/, "")}</Tag>)}
          {peer.Expired && <Tag tone="rose">Key expired</Tag>}
        </div>

        <dl className="well divide-y divide-line rounded-2xl text-ui">
          {peer.TailscaleIPs?.map((ip) => <Fact key={ip} k={ip.includes(":") ? "IPv6" : "IPv4"}><Copy value={ip} /></Fact>)}
          <Fact k="DNS name"><Copy value={dns} className="truncate" /></Fact>
          {!self && peer.CurAddr && <Fact k="Endpoint"><span className="font-mono text-mist">{peer.CurAddr}</span></Fact>}
          {!self && peer.Relay && <Fact k="Home relay"><span className="font-mono text-mist">{peer.Relay}</span></Fact>}
          {routes.length > 0 && <Fact k="Routes"><span className="font-mono text-mist">{routes.join(", ")}</span></Fact>}
          {!self && <Fact k="Traffic"><span className="text-mist">↓ {bytes(peer.RxBytes)} · ↑ {bytes(peer.TxBytes)}</span></Fact>}
          {!self && !peer.Online && <Fact k="Last seen"><span className="text-mist">{ago(peer.LastSeen)}</span></Fact>}
          {peer.KeyExpiry && <Fact k="Key expires"><span className="text-mist">{new Date(peer.KeyExpiry).toLocaleDateString()}</span></Fact>}
        </dl>

        {!self && (
          <div className="flex flex-wrap gap-2">
            <GlassButton size="sm" icon={<Icon.ping />} disabled={busy || !peer.Online} onClick={() => void run(async () => setPings(await ping(ipv4(peer), 4)))}>
              {busy ? "Pinging" : "Ping"}
            </GlassButton>
            {peer.ExitNodeOption && (
              <GlassButton size="sm" icon={<Icon.exit />} disabled={!peer.Online} onClick={() => void run(() => setExitNode(peer.ExitNode ? "" : ipv4(peer)), peer.ExitNode ? "Exit node off" : `Routing through ${shortName(peer)}`)}>
                {peer.ExitNode ? "Stop using as exit" : "Use as exit node"}
              </GlassButton>
            )}
            {inTauri && peer.Online && (
              <GlassButton size="sm" icon={<Icon.send />} onClick={() => void run(async () => {
                const picked = await open({ multiple: true, directory: false });
                const paths = picked ? (Array.isArray(picked) ? picked : [picked]) : [];
                if (paths.length) {
                  await sendFiles(ipv4(peer), paths);
                  return true;
                }
              }, undefined)}>
                Send files
              </GlassButton>
            )}
          </div>
        )}

        {pings && (
          <div className="well rounded-2xl p-4">
            <div className="text-ui font-semibold text-mist">Ping</div>
            <ol className="mt-2 space-y-1 font-mono text-caption">
              {pings.map((p, i) => (
                <li key={i} className="flex justify-between gap-4">
                  <span className={p.via.type === "direct" ? "text-ice" : "text-amber"}>
                    {p.via.type === "derp" ? `via DERP ${p.via.region}` : p.via.type === "unknown" ? p.via.label : `${p.via.type} ${p.via.endpoint}`}
                  </span>
                  <span>{p.latencyMs} ms</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}

function Fact({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
      <dt className="shrink-0 text-slate">{k}</dt>
      <dd className="min-w-0 truncate text-right">{children}</dd>
    </div>
  );
}
