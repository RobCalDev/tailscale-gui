import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "@/components/liquid-glass/glass-toast";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import type { PeerStatus } from "@/lib/tailscale";

/* Shared building blocks for every page. Pages compose these; they don't invent new chrome.
   Glass controls (buttons, switches, selects, inputs, tabs) come from @/components/liquid-glass. */

const inTauri = "__TAURI_INTERNALS__" in window;

/** A page: a frosted sheet on the right, over the map. */
export function Sheet({ title, description, actions, children }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="frost sheet-in flex h-full flex-col overflow-hidden rounded-[26px]">
      <header className="flex items-start justify-between gap-6 px-7 pb-4 pt-6">
        <div className="min-w-0">
          <h1 className="text-title font-semibold tracking-[-0.01em]">{title}</h1>
          {description && <p className="mt-1 max-w-[60ch] text-ui text-mist">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
      <div className="scroll min-h-0 flex-1 px-7 pb-7">{children}</div>
    </section>
  );
}

/** A titled group of rows inside a sheet. */
export function Section({ title, hint, children }: { title?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-5 first:mt-1">
      {title && (
        <div className="mb-2 flex items-baseline justify-between px-1">
          <h2 className="text-ui font-semibold text-mist">{title}</h2>
          {hint && <span className="text-caption text-slate">{hint}</span>}
        </div>
      )}
      <div className="well divide-y divide-line overflow-hidden rounded-2xl">{children}</div>
    </div>
  );
}

/** One setting: what it is on the left, its control on the right. */
export function Row({ label, description, children, onClick }: { label: ReactNode; description?: ReactNode; children?: ReactNode; onClick?: () => void }) {
  return (
    <div
      className={`flex min-h-14 items-center justify-between gap-6 px-4 py-3 ${onClick ? "cursor-pointer hover-lift" : ""}`}
      onClick={onClick}
    >
      <div className="min-w-0">
        <div className="text-body font-medium">{label}</div>
        {description && <div className="mt-0.5 text-caption text-slate">{description}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

/** The on/off control. The label lives in the Row.
    Lists of settings use a light CSS switch; `liquid` is the WebGL glass switch, kept for the one
    hero control (connect), because every liquid switch runs a renderer of its own. */
export function Toggle({ checked, onChange, disabled, size = "md", liquid, label }: { checked: boolean; onChange(v: boolean): void; disabled?: boolean; size?: "sm" | "md" | "lg"; liquid?: boolean; label?: string }) {
  if (liquid) return <Switch label="" theme="dark" color="#2b8fd0" size={size} checked={checked} onChange={onChange} disabled={disabled} />;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onChange(!checked); }}
      className="toggle"
      data-size={size}
    >
      <span className="toggle-knob" />
    </button>
  );
}

/** The action button inside sheets: a frosted pill in plain CSS. Liquid glass is kept for the
    tabs, the dock and form fields; a glass button per row made every page re-snapshot the screen. */
export function Button({ icon, iconPosition = "start", size: _size, className = "", children, ...rest }: { icon?: ReactNode; iconPosition?: "start" | "end"; size?: "sm" } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`pill ${className}`} {...rest}>
      {iconPosition === "start" && icon}
      {children}
      {iconPosition === "end" && icon}
    </button>
  );
}

/** An address you can click to copy. */
export function Copy({ value, className = "" }: { value: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title="Copy"
      className={`rounded-md px-1 -mx-1 font-mono text-ui text-fog/90 hover:bg-white/5 hover:text-ice ${className}`}
      onClick={(e) => {
        e.stopPropagation();
        void copy(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1100);
        });
      }}
    >
      {done ? "Copied" : value}
    </button>
  );
}

export async function copy(text: string) {
  if (inTauri) await writeText(text);
  else await navigator.clipboard.writeText(text);
}

type Tone = "ice" | "amber" | "slate" | "rose" | "fog";
const tones: Record<Tone, string> = {
  ice: "text-ice bg-ice/10",
  amber: "text-amber bg-amber/10",
  slate: "text-mist bg-white/5",
  rose: "text-rose bg-rose/10",
  fog: "text-fog bg-white/10",
};
/** A small fact about a thing: its connection, a tag, a role. */
export function Tag({ tone = "slate", children, mono }: { tone?: Tone; children: ReactNode; mono?: boolean }) {
  return <span className={`inline-flex h-5 items-center rounded-full px-2 text-micro font-medium ${mono ? "font-mono" : ""} ${tones[tone]}`}>{children}</span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="well grid place-items-center rounded-2xl px-6 py-12 text-center">
      <div className="text-body font-medium">{title}</div>
      {children && <div className="mt-1 max-w-[46ch] text-ui text-slate">{children}</div>}
    </div>
  );
}

/** Runs an action and reports a failure as a toast. Returns [run, busy]. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const run = async <T,>(work: () => Promise<T>, done?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const out = await work();
      if (done) toast.success(done);
      return out;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return [run, busy] as const;
}

/* ── Formatting ─────────────────────────────────────────────── */

export function bytes(n: number) {
  if (!n) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}

export function ago(iso: string | undefined) {
  if (!iso || iso.startsWith("0001")) return "never";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

const OS: Record<string, string> = { linux: "Linux", windows: "Windows", android: "Android", macos: "macOS", ios: "iOS", freebsd: "FreeBSD", openbsd: "OpenBSD", illumos: "illumos", tvos: "tvOS", js: "Browser" };
export const osName = (os: string) => (os ? OS[os.toLowerCase()] ?? os : "Unknown OS");

/** The short device name, without the tailnet suffix. */
export const shortName = (p: PeerStatus) => p.HostName || p.DNSName.split(".")[0];

/** How this device reaches a peer, in words. */
export function connection(p: PeerStatus): { tone: Tone; label: string } {
  if (!p.Online) return { tone: "slate", label: `Offline · ${ago(p.LastSeen)}` };
  if (p.CurAddr) return { tone: "ice", label: "Direct" };
  if (p.PeerRelay) return { tone: "amber", label: "Peer relay" };
  if (p.Relay) return { tone: "amber", label: `Relay ${p.Relay}` };
  return { tone: "fog", label: "Online" };
}

export const ipv4 = (p: PeerStatus) => p.TailscaleIPs?.find((ip) => ip.includes(".")) ?? p.TailscaleIPs?.[0] ?? "";

/* ── Icons: one stroke family, 1.6px, round joins ───────────── */

const I = ({ d, className = "size-4" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d={d} />
  </svg>
);
export const Icon = {
  copy: (p: { className?: string }) => <I {...p} d="M9 9h10v10H9zM5 15V5h10" />,
  close: (p: { className?: string }) => <I {...p} d="M6 6l12 12M18 6L6 18" />,
  min: (p: { className?: string }) => <I {...p} d="M6 12h12" />,
  max: (p: { className?: string }) => <I {...p} d="M6 6h12v12H6z" />,
  power: (p: { className?: string }) => <I {...p} d="M12 3v8M6.4 7.2a7.5 7.5 0 1 0 11.2 0" />,
  exit: (p: { className?: string }) => <I {...p} d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9s1.2-6.4 3.7-9z" />,
  send: (p: { className?: string }) => <I {...p} d="M4 12l16-8-6 16-2.5-6.5L4 12z" />,
  ping: (p: { className?: string }) => <I {...p} d="M3 12h4l2-5 4 10 2-5h6" />,
  search: (p: { className?: string }) => <I {...p} d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" />,
  plus: (p: { className?: string }) => <I {...p} d="M12 5v14M5 12h14" />,
  link: (p: { className?: string }) => <I {...p} d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  refresh: (p: { className?: string }) => <I {...p} d="M20 11a8 8 0 0 0-14.9-3M4 5v3h3M4 13a8 8 0 0 0 14.9 3M20 19v-3h-3" />,
};

/** Tailscale's dot grid, as the app mark. */
export function Mark({ className = "size-5", on = true }: { className?: string; on?: boolean }) {
  const lit = on ? [3, 4, 5, 7] : [4];
  return (
    <svg viewBox="0 0 30 30" className={className} aria-hidden>
      {Array.from({ length: 9 }, (_, i) => (
        <circle key={i} cx={5 + (i % 3) * 10} cy={5 + Math.floor(i / 3) * 10} r={3.2} fill="currentColor" opacity={lit.includes(i) ? 1 : 0.28} />
      ))}
    </svg>
  );
}
