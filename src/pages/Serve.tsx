import { useEffect, useState } from "react";
import { GlassButton } from "@/components/liquid-glass";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle, createConfirm } from "@/components/liquid-glass/glass-dialog";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { toast } from "@/components/liquid-glass/glass-toast";
import { funnelAdd, funnelRemove, serveAdd, serveRemove, serveReset, serveStatus, type ServeStatus, type TailscaleSnapshot } from "@/lib/tailscale";
import { Copy, Empty, Section, Sheet, Tag, useRun } from "@/ui/kit";

const askReset = createConfirm();

type Entry = { url: string; target: string; port: string; funnel: boolean };

/** Every served path, flattened from the serve config: host:port → path → handler. */
function entries(cfg: ServeStatus | null): Entry[] {
  return Object.entries(cfg?.Web ?? {}).flatMap(([hostPort, { Handlers }]) => {
    const [host, port] = [hostPort.slice(0, hostPort.lastIndexOf(":")), hostPort.slice(hostPort.lastIndexOf(":") + 1)];
    const base = `https://${host}${port === "443" ? "" : `:${port}`}`;
    return Object.entries(Handlers ?? {}).map(([path, h]) => ({
      url: path === "/" ? base : base + path,
      target: h.Proxy ?? h.Path ?? (h.Text !== undefined ? `Text “${h.Text}”` : ""),
      port,
      funnel: !!cfg?.AllowFunnel?.[hostPort],
    }));
  });
}

const isPort = (v: string) => /^\d+$/.test(v) && +v > 0 && +v < 65536;

/* Serve and Funnel: share a local service over HTTPS with the tailnet, or with everyone. */
export function Serve({ ts: _ts }: { ts: TailscaleSnapshot }) {
  const [run, busy] = useRun();
  const [cfg, setCfg] = useState<ServeStatus | null | undefined>(undefined);
  const [target, setTarget] = useState("");
  const served = entries(cfg ?? null);

  const load = async () => setCfg(await serveStatus());
  useEffect(() => void run(load), []);

  const mutate = (work: () => Promise<void>, done: string) =>
    void run(async () => {
      try {
        await work();
      } finally {
        await load().catch(() => undefined);
      }
    }, done);

  const share = (publicly: boolean) => {
    const v = target.trim();
    if (publicly ? !isPort(v) : !isPort(v) && !/^https?:\/\/\S+$/.test(v)) {
      toast.error(publicly ? "Sharing publicly needs a port number, like 3000" : "Enter a port, like 3000, or a URL, like http://localhost:3000");
      return;
    }
    mutate(async () => {
      await (publicly ? funnelAdd(Number(v)) : serveAdd(v));
      setTarget("");
    }, publicly ? "Shared publicly" : "Shared on tailnet");
  };

  const stopAll = async () => {
    if (await askReset()) mutate(serveReset, "Stopped all sharing");
  };

  return (
    <Sheet
      title="Serve"
      description="Share a local service with your tailnet, or with the whole internet through Funnel."
      actions={
        <GlassButton size="sm" disabled={busy || !served.length} onClick={() => void stopAll()}>
          Stop all
        </GlassButton>
      }
    >
      <Section title="Share a service" hint="Served over HTTPS on port 443">
        <div className="flex items-center gap-2 px-4 py-3">
          <GlassInput
            aria-label="Local port or URL"
            placeholder="3000 or http://localhost:3000"
            size="sm"
            value={target}
            onValueChange={setTarget}
            onKeyDown={(e) => e.key === "Enter" && share(false)}
            className="min-w-0 flex-1"
          />
          <GlassButton size="sm" disabled={busy || !target.trim()} onClick={() => share(false)}>
            Share on tailnet
          </GlassButton>
          <GlassButton size="sm" disabled={busy || !target.trim()} onClick={() => share(true)}>
            Share publicly
          </GlassButton>
        </div>
      </Section>

      {cfg !== undefined && !served.length ? (
        <div className="mt-5">
          <Empty title="Nothing shared yet">
            Enter the port of something running on this device, like a dev server on 3000, then share it on your tailnet or publicly.
          </Empty>
        </div>
      ) : (
        <Section title="Shared" hint={served.length ? `${served.length}` : undefined}>
          {cfg === undefined && <div className="px-4 py-5 text-center text-ui text-slate">Loading…</div>}
          {served.map((e) => (
            <div key={e.url} className="flex min-h-14 items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0" title={e.url}>
                <Copy value={e.url} className="block max-w-full truncate text-left" />
                <div className="mt-0.5 truncate font-mono text-caption text-slate">→ {e.target}</div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {e.funnel ? <Tag tone="amber">Public on the internet</Tag> : <Tag>Tailnet only</Tag>}
                <GlassButton
                  size="sm"
                  disabled={busy}
                  onClick={() => mutate(() => (e.funnel ? funnelRemove : serveRemove)(e.port), "Stopped sharing")}
                >
                  Stop sharing
                </GlassButton>
              </div>
            </div>
          ))}
        </Section>
      )}

      <GlassDialog alert controller={askReset.controller}>
        <GlassDialogContent>
          <GlassDialogTitle>Stop sharing everything?</GlassDialogTitle>
          <GlassDialogDescription>Every service this device shares, on your tailnet and through Funnel, goes offline.</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>Cancel</GlassDialogClose>
            <GlassDialogClose variant="solid" value="confirm">Stop all</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </Sheet>
  );
}
