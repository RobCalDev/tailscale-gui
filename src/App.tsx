import { useEffect, useMemo, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { GlassTabs } from "@/components/liquid-glass";
import { GlassToaster } from "@/components/liquid-glass/glass-toast";
import { useTailscale } from "@/lib/tailscale";
import { TailnetMap } from "@/map/TailnetMap";
import { Icon, Mark } from "@/ui/kit";
import { latencyByCode, useWorld } from "@/ui/world";
import { Dock } from "@/ui/Dock";
import { DeviceCard } from "@/ui/DeviceCard";
import { Gate } from "@/ui/Gate";
import { Devices } from "@/pages/Devices";
import { ExitNodes } from "@/pages/ExitNodes";
import { Taildrop } from "@/pages/Taildrop";
import { Serve } from "@/pages/Serve";
import { Network } from "@/pages/Network";
import { Settings } from "@/pages/Settings";

export type Page = "map" | "devices" | "exit" | "taildrop" | "serve" | "network" | "settings";

const PAGES: { value: Page; label: string }[] = [
  { value: "map", label: "Map" },
  { value: "devices", label: "Devices" },
  { value: "exit", label: "Exit nodes" },
  { value: "taildrop", label: "Taildrop" },
  { value: "serve", label: "Serve" },
  { value: "network", label: "Network" },
  { value: "settings", label: "Settings" },
];

const inTauri = "__TAURI_INTERNALS__" in window;

export default function App() {
  const ts = useTailscale();
  const world = useWorld();
  const latency = useMemo(() => latencyByCode(world), [world]);
  const [page, setPage] = useState<Page>(() => (new URLSearchParams(location.search).get("page") as Page) || "map");
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (!inTauri) return;
    const un = listen<string>("ui://navigate", ({ payload }) => setPage(payload as Page));
    return () => void un.then((f) => f());
  }, []);

  const peer = useMemo(() => {
    if (!selected || !ts.status) return null;
    if (ts.status.Self?.ID === selected) return ts.status.Self;
    return Object.values(ts.status.Peer ?? {}).find((p) => p.ID === selected) ?? null;
  }, [selected, ts.status]);

  const onMap = page === "map";
  const running = ts.backendState === "Running";
  // With a sheet open the map centres itself in the strip left of it.
  const viewport = onMap ? { left: 0, right: peer ? 0.68 : 1 } : { left: 0, right: 0.4 };

  return (
    <div className="relative h-full overflow-hidden">
      <TailnetMap status={running ? ts.status : null} derp={world.derp} latency={latency} viewport={viewport} selected={selected} onSelect={setSelected} animate={onMap} />

      <TitleBar page={page} setPage={setPage} tailnet={ts.status?.CurrentTailnet?.Name} running={running} />

      {!running ? (
        <Gate ts={ts} />
      ) : (
        <>
          {!onMap && (
            <main key={page} className="absolute bottom-4 right-4 top-[68px] w-[60%] min-w-[520px]">
              {page === "devices" && <Devices ts={ts} onShow={(id) => { setSelected(id); setPage("map"); }} />}
              {page === "exit" && <ExitNodes ts={ts} />}
              {page === "taildrop" && <Taildrop ts={ts} />}
              {page === "serve" && <Serve ts={ts} />}
              {page === "network" && <Network ts={ts} />}
              {page === "settings" && <Settings ts={ts} />}
            </main>
          )}
          {onMap && peer && (
            <aside key={peer.ID} className="absolute bottom-4 right-4 top-[68px] w-[30%] min-w-[340px]">
              <DeviceCard ts={ts} peer={peer} onClose={() => setSelected(null)} />
            </aside>
          )}
          <Dock ts={ts} compact={!onMap} />
          {onMap && <Legend />}
        </>
      )}

      <GlassToaster side="bottom" align="end" />
    </div>
  );
}

function TitleBar({ page, setPage, tailnet, running }: { page: Page; setPage(p: Page): void; tailnet?: string; running: boolean }) {
  const win = inTauri ? getCurrentWindow() : null;
  return (
    <header
      data-tauri-drag-region
      className="absolute inset-x-0 top-0 z-20 flex h-[60px] items-center gap-4 px-4"
      onDoubleClick={(e) => e.target === e.currentTarget && void win?.toggleMaximize()}
    >
      <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-2.5">
        <Mark className={`size-[18px] ${running ? "text-fog" : "text-slate"}`} on={running} />
        <span data-tauri-drag-region className="text-lead font-semibold tracking-[-0.01em]">Tailnet</span>
        {tailnet && <span data-tauri-drag-region className="truncate text-ui text-slate">{tailnet}</span>}
      </div>
      {running && (
        <GlassTabs aria-label="Sections" value={page} onValueChange={setPage} options={PAGES} size="md" />
      )}
      <div className="flex flex-1 justify-end gap-1">
        {win && (
          <>
            <WinButton label="Minimize" onClick={() => void win.minimize()}><Icon.min className="size-3.5" /></WinButton>
            <WinButton label="Maximize" onClick={() => void win.toggleMaximize()}><Icon.max className="size-3" /></WinButton>
            <WinButton label="Close to tray" onClick={() => void win.close()}><Icon.close className="size-3.5" /></WinButton>
          </>
        )}
      </div>
    </header>
  );
}

function WinButton({ label, onClick, children }: { label: string; onClick(): void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-7 place-items-center rounded-full text-mist hover:bg-white/10 hover:text-fog">
      {children}
    </button>
  );
}

function Legend() {
  const item = (cls: string, label: string) => (
    <span className="flex items-center gap-2"><span className={cls} />{label}</span>
  );
  return (
    <div className="frost absolute bottom-4 right-4 flex items-center gap-4 rounded-full px-4 py-2 text-caption text-mist">
      {item("h-px w-5 bg-ice", "Direct")}
      {item("h-px w-5 border-t border-dashed border-amber", "Relayed")}
      {item("size-2 rotate-45 border border-amber/70", "DERP region")}
      {item("size-2 rounded-full border border-slate", "Offline")}
    </div>
  );
}
