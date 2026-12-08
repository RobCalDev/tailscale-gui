import { useEffect, useMemo, useState } from "react";
import { GlassButton } from "@/components/liquid-glass";
import { setExitNode, setPref, suggestExitNode, type PeerStatus, type TailscaleSnapshot } from "@/lib/tailscale";
import { Empty, Row, Section, Sheet, Tag, Toggle, connection, ipv4, shortName, useRun } from "@/ui/kit";

/* Route internet traffic through another device, or offer this one to the tailnet. */
export function ExitNodes({ ts }: { ts: TailscaleSnapshot }) {
  const [run, busy] = useRun();
  const [suggested, setSuggested] = useState<string | null>(null);
  const peers = useMemo(() => Object.values(ts.status?.Peer ?? {}), [ts.status]);
  const options = peers
    .filter((p) => p.ExitNodeOption)
    .sort((a, b) => Number(b.Online) - Number(a.Online) || shortName(a).localeCompare(shortName(b)));
  const current = peers.find((p) => p.ExitNode);
  const offline = ts.status?.ExitNodeStatus && !ts.status.ExitNodeStatus.Online;
  const pick = suggested ? peers.find((p) => shortName(p) === suggested || p.DNSName.split(".")[0] === suggested) : undefined;

  useEffect(() => {
    // A failed suggestion just hides the section; it isn't worth a toast.
    suggestExitNode().then(setSuggested, () => setSuggested(null));
  }, []);

  const use = (target: string, name: string) =>
    void run(async () => {
      await setExitNode(target);
      await ts.refresh();
    }, target ? `Using ${name}` : "Stopped using exit node");

  const pref = (name: "exit-node-allow-lan-access" | "advertise-exit-node", value: boolean, done: string) =>
    void run(async () => {
      await setPref(name, value);
      await ts.refresh();
    }, done);

  return (
    <Sheet title="Exit nodes" description="Route all your internet traffic through another device.">
      <Section>
        <Row
          label={current ? shortName(current) : ts.prefs?.["exit-node"] ? "Exit node selected" : "Using your own internet connection"}
          description={
            offline
              ? "This exit node is offline, so internet traffic is blocked until it's back or you stop using it"
              : current
                ? "All your internet traffic goes through this device"
                : "Choose an exit node below to send your internet traffic through it"
          }
        >
          {offline ? <Tag tone="rose">Offline</Tag> : current && <Tag tone="ice">In use</Tag>}
          {ts.prefs?.["exit-node"] && (
            <GlassButton size="sm" disabled={busy} onClick={() => use("", "")}>
              Stop using exit node
            </GlassButton>
          )}
        </Row>
      </Section>

      {pick && (
        <Section title="Suggested">
          <Row label={shortName(pick)} description="The best exit node for you right now, based on latency and location">
            {pick.ExitNode ? (
              <Tag tone="ice">In use</Tag>
            ) : (
              <GlassButton size="sm" disabled={busy || !pick.Online} onClick={() => use(ipv4(pick), shortName(pick))}>
                Use
              </GlassButton>
            )}
          </Row>
        </Section>
      )}

      {options.length ? (
        <Section title="Available" hint={`${options.filter((p) => p.Online).length} of ${options.length} online`}>
          {options.map((p) => <NodeRow key={p.ID} p={p} busy={busy} onUse={() => use(ipv4(p), shortName(p))} />)}
        </Section>
      ) : (
        <div className="mt-5">
          <Empty title="No exit nodes yet">
            A device becomes an exit node when it offers itself as one and an admin approves it in the admin console.
          </Empty>
        </div>
      )}

      <Section title="Options">
        <Row label="Allow local network access" description="Reach printers and other devices on your local network while using an exit node">
          <Toggle
            checked={!!ts.prefs?.["exit-node-allow-lan-access"]}
            disabled={busy}
            onChange={(v) => pref("exit-node-allow-lan-access", v, v ? "Local network access allowed" : "Local network access blocked")}
          />
        </Row>
        <Row label="Offer this device as an exit node" description="Let other devices route their internet traffic through this one, once an admin approves it">
          <Toggle
            checked={!!ts.prefs?.["advertise-exit-node"]}
            disabled={busy}
            onChange={(v) => pref("advertise-exit-node", v, v ? "Offered as exit node" : "No longer offered as exit node")}
          />
        </Row>
      </Section>
    </Sheet>
  );
}

function NodeRow({ p, busy, onUse }: { p: PeerStatus; busy: boolean; onUse(): void }) {
  const c = connection(p);
  return (
    <div className={p.Online ? "" : "opacity-50"}>
      <Row label={shortName(p)} description={p.OS || "Unknown OS"}>
        <Tag tone={c.tone}>{c.label}</Tag>
        {p.ExitNode ? (
          <Tag tone="ice">In use</Tag>
        ) : (
          p.Online && (
            <GlassButton size="sm" disabled={busy} onClick={onUse}>
              Use
            </GlassButton>
          )
        )}
      </Row>
    </div>
  );
}
