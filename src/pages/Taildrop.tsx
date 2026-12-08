import { useEffect, useState } from "react";
import { downloadDir } from "@tauri-apps/api/path";
import { open } from "@tauri-apps/plugin-dialog";
import { GlassButton } from "@/components/liquid-glass";
import { toast } from "@/components/liquid-glass/glass-toast";
import { fileTargets, receiveFiles, sendFiles, type FileTarget, type TailscaleSnapshot } from "@/lib/tailscale";
import { Copy, Empty, Icon, Row, Section, Sheet, Tag, useRun } from "@/ui/kit";

const inTauri = "__TAURI_INTERNALS__" in window;
const desktopOnly = "Available in the desktop app";

/* Taildrop: files other devices sent here, and devices this one can send to. */
export function Taildrop({ ts }: { ts: TailscaleSnapshot }) {
  const [run, busy] = useRun();
  const [targets, setTargets] = useState<FileTarget[] | null>(null);

  const load = () => void run(async () => setTargets(await fileTargets()));
  useEffect(load, []);

  // Each action reports its own success, since what it did is only known at the end.
  const save = (pick: () => Promise<string | null>) =>
    void run(async () => {
      const dir = await pick();
      if (!dir) return;
      await receiveFiles(dir);
      await ts.refresh();
      toast.success(`Saved to ${dir.split(/[\\/]/).filter(Boolean).pop() ?? dir}`);
    });
  const downloads = async () => (inTauri ? downloadDir() : "~/Downloads");
  const folder = async () => {
    const dir = await open({ directory: true });
    return typeof dir === "string" ? dir : null;
  };

  const send = (t: FileTarget) =>
    void run(async () => {
      const picked = await open({ multiple: true, directory: false });
      const paths = picked ? (Array.isArray(picked) ? picked : [picked]) : [];
      if (!paths.length) return;
      await sendFiles(t.ip, paths);
      toast.success(`Sent ${paths.length} ${paths.length === 1 ? "file" : "files"} to ${t.name}`);
    });

  const sorted = [...(targets ?? [])].sort((a, b) => Number(!!b.online) - Number(!!a.online) || a.name.localeCompare(b.name));

  return (
    <Sheet
      title="Taildrop"
      description="Send files to your devices, and receive files they send you."
      actions={
        <GlassButton size="sm" icon={<Icon.refresh />} iconPosition="start" disabled={busy} onClick={load}>
          Refresh
        </GlassButton>
      }
    >
      <Section title="Receive">
        {ts.filesWaiting ? (
          <Row label="Files are waiting" description="Another device sent files here. Save them to keep them.">
            <GlassButton size="sm" disabled={busy} onClick={() => save(downloads)}>
              Save to Downloads
            </GlassButton>
            <span title={inTauri ? undefined : desktopOnly}>
              <GlassButton size="sm" disabled={busy || !inTauri} onClick={() => save(folder)}>
                Choose folder…
              </GlassButton>
            </span>
          </Row>
        ) : (
          <div className="px-4 py-5 text-center text-ui text-slate">No files waiting. Files sent to this device appear here.</div>
        )}
      </Section>

      {targets && !targets.length ? (
        <div className="mt-5">
          <Empty title="No devices to send to">
            You can send files to your own devices that are online. Tagged devices and devices owned by other people don't appear here.
          </Empty>
        </div>
      ) : (
        <Section title="Send" hint={targets ? `${targets.filter((t) => t.online).length} online` : undefined}>
          {!targets && <div className="px-4 py-5 text-center text-ui text-slate">Looking for devices…</div>}
          {sorted.map((t) => (
            <div key={t.ip} className={`grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] items-center gap-4 px-4 py-3 ${t.online === false ? "opacity-50" : ""}`}>
              <div className={`truncate text-body font-medium ${t.online ? "" : "text-mist"}`}>{t.name}</div>
              <Copy value={t.ip} className="justify-self-start" />
              <div className="flex items-center gap-2 justify-self-end">
                <Status t={t} />
                <span title={inTauri ? undefined : desktopOnly}>
                  <GlassButton size="sm" icon={<Icon.send />} iconPosition="start" disabled={busy || !inTauri || t.online === false} onClick={() => send(t)}>
                    Send files…
                  </GlassButton>
                </span>
              </div>
            </div>
          ))}
        </Section>
      )}
    </Sheet>
  );
}

function Status({ t }: { t: FileTarget }) {
  if (t.online) return <Tag tone="ice">Online</Tag>;
  if (t.online === null) return <Tag>Status unknown</Tag>;
  return <span title={t.detail}><Tag>Offline</Tag></span>;
}
