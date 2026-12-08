import type { TailscaleSnapshot } from "@/lib/tailscale";
import { Empty, Sheet } from "@/ui/kit";

export function Serve({ ts: _ts }: { ts: TailscaleSnapshot }) {
  return (
    <Sheet title="Serve">
      <Empty title="Coming next" />
    </Sheet>
  );
}
