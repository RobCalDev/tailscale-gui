import { openUrl } from "@tauri-apps/plugin-opener";
import { GlassActionButton } from "@/components/liquid-glass";
import { login, up, type TailscaleSnapshot } from "@/lib/tailscale";
import { Mark } from "@/ui/kit";

const inTauri = "__TAURI_INTERNALS__" in window;

/* Shown whenever Tailscale is not running: one sentence on why, one action to fix it. */
export function Gate({ ts }: { ts: TailscaleSnapshot }) {
  const state = ts.daemon === "down" ? "daemon" : ts.backendState;
  const copy: Record<string, { title: string; body: string; action?: string }> = {
    daemon: { title: "Tailscale isn't running", body: "Start the service with: sudo systemctl enable --now tailscaled" },
    NeedsLogin: { title: "Sign in to your tailnet", body: "Your browser opens to finish signing in. This window updates when you're done.", action: "Sign in" },
    NeedsMachineAuth: { title: "Waiting for approval", body: "An admin of your tailnet needs to approve this device in the admin console." },
    Stopped: { title: "You're disconnected", body: "This device is signed in but not on your tailnet.", action: "Connect" },
    Starting: { title: "Connecting", body: "Reaching the coordination server and your devices." },
    NoState: { title: "Starting up", body: "Waiting for Tailscale to report its state." },
  };
  const c = copy[state ?? "NoState"] ?? copy.NoState;
  const act = async () => {
    if (state === "NeedsLogin") {
      const url = ts.browseToURL ?? (await login());
      if (url) inTauri ? await openUrl(url) : window.open(url);
    } else await up();
  };

  return (
    <div className="absolute inset-0 grid place-items-center">
      <div className="frost sheet-in w-[420px] rounded-[30px] p-8 text-center">
        <Mark className="mx-auto size-9 text-mist" on={false} />
        <h1 className="mt-5 text-title font-semibold tracking-[-0.01em]">{c.title}</h1>
        <p className="mx-auto mt-2 max-w-[38ch] text-body text-mist" data-selectable>{c.body}</p>
        {c.action && (
          <div className="mt-6 flex justify-center">
            <GlassActionButton material="tinted" className="bg-ice-deep text-white" pendingLabel={state === "NeedsLogin" ? "Opening browser" : "Connecting"} successLabel={state === "NeedsLogin" ? "Continue in browser" : "Connected"} onAction={act}>
              {c.action}
            </GlassActionButton>
          </div>
        )}
        {ts.error && <p className="mt-4 text-caption text-rose" data-selectable>{ts.error}</p>}
      </div>
    </div>
  );
}
