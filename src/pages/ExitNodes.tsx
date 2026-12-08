import type { TailscaleSnapshot } from "@/lib/tailscale";
import { Empty, Sheet } from "@/ui/kit";

export function ExitNodes({ ts: _ts }: { ts: TailscaleSnapshot }) {
  return (
    <Sheet title="ExitNodes">
      <Empty title="Coming next" />
    </Sheet>
  );
}
