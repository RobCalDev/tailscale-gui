import type { TailscaleSnapshot } from "@/lib/tailscale";
import { Empty, Sheet } from "@/ui/kit";

export function Network({ ts: _ts }: { ts: TailscaleSnapshot }) {
  return (
    <Sheet title="Network">
      <Empty title="Coming next" />
    </Sheet>
  );
}
