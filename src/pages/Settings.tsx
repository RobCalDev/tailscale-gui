import type { TailscaleSnapshot } from "@/lib/tailscale";
import { Empty, Sheet } from "@/ui/kit";

export function Settings({ ts: _ts }: { ts: TailscaleSnapshot }) {
  return (
    <Sheet title="Settings">
      <Empty title="Coming next" />
    </Sheet>
  );
}
