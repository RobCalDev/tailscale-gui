import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { GlassButton } from "@/components/liquid-glass";
import { createConfirm, GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { GlassSelect } from "@/components/liquid-glass/glass-select";
import { accounts, lockStatus, login, logout, setPref, switchAccount, version, type Prefs, type TailscaleSnapshot } from "@/lib/tailscale";
import { Copy, Icon, Row, Section, Sheet, Tag, Toggle, useRun } from "@/ui/kit";

const inTauri = "__TAURI_INTERNALS__" in window;
const open = (url: string) => (inTauri ? openUrl(url) : void window.open(url));

type BoolPref = { [K in keyof Prefs]: Prefs[K] extends boolean ? K : never }[keyof Prefs];
type Question = { title: string; body: string; verb: string };
const CIDR = /^[0-9a-f.:]+\/\d{1,3}$/i;

const FIREWALL: Record<string, string> = {
  on: "Tailscale adds and manages its own firewall rules.",
  nodivert: "Tailscale writes its rules but you hook them into your own chains.",
  off: "Tailscale leaves the firewall alone. You manage it yourself.",
};

/** Loads something once, and again on demand. */
function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const reload = useCallback(() => void load().then(setData).catch(() => setData(null)), [load]);
  useEffect(reload, [reload]);
  return [data, reload] as const;
}

/* Every preference `tailscale set` controls, plus account and app settings. */
export function Settings({ ts }: { ts: TailscaleSnapshot }) {
  const p = ts.prefs;
  const self = ts.status?.Self;
  const [run, busy] = useRun();
  const [ask] = useState(() => createConfirm());
  const [q, setQ] = useState<Question>({ title: "", body: "", verb: "" });
  const confirm = (question: Question) => (setQ(question), ask());

  const [ver] = useLoad(version);
  const [lock] = useLoad(lockStatus);
  const [accts, reloadAccts] = useLoad(accounts);
  const [auto, setAuto] = useState<boolean | null>(null);
  useEffect(() => void (inTauri && invoke<boolean>("autostart_get").then(setAuto).catch(() => undefined)), []);

  const [name, setName] = useState(p?.hostname ?? "");
  const [routes, setRoutes] = useState(p?.["advertise-routes"] ?? "");
  useEffect(() => setName(p?.hostname ?? ""), [p?.hostname]);
  useEffect(() => setRoutes(p?.["advertise-routes"] ?? ""), [p?.["advertise-routes"]]);

  const save = <K extends keyof Prefs>(key: K, value: Prefs[K], done?: string) =>
    run(async () => { await setPref(key, value); await ts.refresh(); }, done);

  const toggle = (key: BoolPref, label: string, description: string, warn?: Question & { when: boolean }) => (
    <Row label={label} description={description}>
      <Toggle checked={!!p?.[key]} disabled={!p} onChange={async (v) => {
        if (warn && v === warn.when && !(await confirm(warn))) return;
        void save(key, v);
      }} />
    </Row>
  );

  const saveRoutes = () => run(async () => {
    const list = routes.split(",").map((r) => r.trim()).filter(Boolean);
    const bad = list.find((r) => !CIDR.test(r));
    if (bad) throw new Error(`“${bad}” isn't a subnet. Use the form 192.168.1.0/24.`);
    await setPref("advertise-routes", list.join(","));
    await ts.refresh();
  }, "Saved");

  const latest = ts.status?.ClientVersion;

  return (
    <Sheet title="Settings" description="How this device takes part in your tailnet.">
      <Section title="Connection">
        {toggle("accept-dns", "Use Tailscale DNS", "Resolve tailnet names and use your admin's DNS settings.")}
        {toggle("accept-routes", "Use subnet routes", "Reach networks that other devices share with the tailnet.")}
        {toggle("shields-up", "Shields up", "Block all incoming connections from your tailnet.", {
          when: true, title: "Block incoming connections?", verb: "Block",
          body: "Other devices won't be able to reach anything on this one, including SSH and shared files.",
        })}
        {toggle("ssh", "Tailscale SSH server", "Let tailnet devices SSH in, as your access rules allow.", {
          when: false, title: "Turn off Tailscale SSH?", verb: "Turn off",
          body: "Open Tailscale SSH sessions to this device will end.",
        })}
        {toggle("webclient", "Web interface", "Manage this device from a browser at port 5252.")}
      </Section>

      <Section title="This device">
        <Row label="Device name" description="How it appears in your tailnet. Leave empty to use the system name.">
          <GlassInput aria-label="Device name" size="sm" className="w-48" placeholder={self?.HostName} value={name} onValueChange={setName} />
          <GlassButton size="sm" disabled={busy || name.trim() === (p?.hostname ?? "")} onClick={() => void save("hostname", name.trim(), "Renamed")}>Rename</GlassButton>
        </Row>
        <Row label="Advertise subnet routes" description="Share local networks with the tailnet. Separate with commas.">
          <GlassInput aria-label="Subnet routes" size="sm" className="w-48 font-mono" placeholder="192.168.1.0/24" value={routes} onValueChange={setRoutes} />
          <GlassButton size="sm" disabled={busy || routes === (p?.["advertise-routes"] ?? "")} onClick={() => void saveRoutes()}>Save</GlassButton>
        </Row>
        {toggle("advertise-connector", "Advertise app connector", "Route traffic for domains your admin assigns to app connectors.")}
        {toggle("advertise-exit-node", "Offer as exit node", "Let other devices send their internet traffic through this one.", {
          when: false, title: "Stop offering as exit node?", verb: "Stop offering",
          body: "Devices using this one as their exit node will lose internet access until they pick another.",
        })}
      </Section>

      <Section title="Advanced">
        {toggle("snat-subnet-routes", "SNAT subnet routes", "Make subnet traffic look like it comes from this device. Turn off only if your LAN routes back to the tailnet.")}
        {toggle("stateful-filtering", "Stateful filtering", "Drop forwarded packets that don't belong to a connection started from inside.")}
        <Row label="Firewall mode" description={FIREWALL[p?.["netfilter-mode"] ?? ""] ?? "How Tailscale handles the Linux firewall."}>
          <GlassSelect label={<span className="sr-only">Firewall mode</span>} className="w-44! gap-0!" value={p?.["netfilter-mode"] ?? null} disabled={!p}
            onValueChange={(v) => v && void save("netfilter-mode", v, "Firewall mode changed")}
            options={[{ value: "on", label: "Managed" }, { value: "nodivert", label: "No divert" }, { value: "off", label: "Off" }]} />
        </Row>
        {toggle("report-posture", "Report device posture", "Share facts like OS version so your admin's access rules can check them.")}
        <Row label="Operator" description="The Linux user allowed to control Tailscale without sudo.">
          {p?.operator ? <span className="font-mono text-ui text-mist">{p.operator}</span> : <Tag>Not set</Tag>}
        </Row>
      </Section>

      <Section title="Updates">
        <Row label="Version">
          {latest?.LatestVersion && !latest.RunningLatest && <Tag tone="amber">Update available: {latest.LatestVersion}</Tag>}
          {ver && <span className="font-mono text-ui text-mist">{ver.short}</span>}
        </Row>
        {toggle("update-check", "Check for updates", "Tell you when a newer version of Tailscale is out.")}
        {toggle("auto-update", "Install updates automatically", "Keep Tailscale up to date without asking.")}
      </Section>

      <Section title="Accounts">
        {accts?.map((a) => (
          <Row key={a.id} label={a.tailnet} description={a.account}>
            {a.active ? <Tag tone="ice">Current</Tag> : (
              <GlassButton size="sm" disabled={busy} onClick={() => void run(async () => { await switchAccount(a.id); await ts.refresh(); reloadAccts(); }, `Switched to ${a.tailnet}`)}>Switch</GlassButton>
            )}
          </Row>
        ))}
        <Row label="Add another account" description="Sign in to a different tailnet. You can switch between them here.">
          <GlassButton size="sm" icon={<Icon.plus />} iconPosition="start" disabled={busy} onClick={() => void run(async () => {
            const url = await login();
            if (url) await open(url);
            reloadAccts();
          })}>Add account</GlassButton>
        </Row>
        <Row label="Log out" description="Sign this device out of the current tailnet.">
          <GlassButton size="sm" disabled={busy} onClick={async () => {
            if (await confirm({ title: "Log out?", body: "You'll need to sign in again to reach your tailnet.", verb: "Log out" }))
              void run(async () => { await logout(); await ts.refresh(); });
          }}>Log out</GlassButton>
        </Row>
      </Section>

      {lock && (
        <Section title="Tailnet lock">
          <Row label="Status" description={<>New devices need a signature from a trusted device. Manage it with <span className="font-mono">tailscale lock</span> in a terminal.</>}>
            <Tag tone={lock.Enabled ? "ice" : "slate"}>{lock.Enabled ? "On" : "Off"}</Tag>
          </Row>
          <Row label="This device's lock key">
            <Copy value={lock.PublicKey} className="max-w-64 truncate" />
          </Row>
        </Section>
      )}

      <Section title="App">
        <Row label="Open at login" description={inTauri ? "Start this app when you sign in to your computer." : "Available in the desktop app."}>
          <Toggle checked={!!auto} disabled={!inTauri || auto === null} onChange={(enabled) => void run(async () => {
            await invoke("autostart_set", { enabled });
            setAuto(enabled);
          })} />
        </Row>
        <Row label="Admin console" description="Manage users, access rules and devices for the whole tailnet.">
          <GlassButton size="sm" icon={<Icon.link />} iconPosition="start" onClick={() => void run(async () => open("https://login.tailscale.com/admin"))}>Open</GlassButton>
        </Row>
      </Section>

      <GlassDialog alert controller={ask.controller}>
        <GlassDialogContent>
          <GlassDialogTitle>{q.title}</GlassDialogTitle>
          <GlassDialogDescription>{q.body}</GlassDialogDescription>
          <GlassDialogFooter>
            <GlassDialogClose>Cancel</GlassDialogClose>
            <GlassDialogClose variant="destructive" value="confirm">{q.verb}</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </Sheet>
  );
}
