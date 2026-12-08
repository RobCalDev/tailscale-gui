import type { TailscaleSnapshot } from "@/lib/tailscale";
import { Empty, Sheet } from "@/ui/kit";

export function Taildrop({ ts: _ts }: { ts: TailscaleSnapshot }) {
  return (
    <Sheet title="Taildrop">
      <Empty title="Coming next" />
    </Sheet>
  );
}
