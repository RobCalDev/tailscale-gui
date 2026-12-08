import { useState } from "react";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { Switch } from "@/components/liquid-glass/controls/Switch";

export default function App() {
  const [on, setOn] = useState(true);
  const gl2 = !!document.createElement("canvas").getContext("webgl2");
  return (
    <div className="relative h-full overflow-hidden">
      <div className="absolute left-10 top-10 size-64 rounded-full bg-sky-500" />
      <div className="absolute right-20 top-40 size-72 rounded-full bg-fuchsia-500" />
      <div className="absolute left-40 bottom-10 h-20 w-96 bg-amber-400" />
      <div className="relative grid h-full place-items-center">
        <GlassCard className="w-80 p-6">
          <p id="gl">webgl2: {String(gl2)}</p>
          <div className="mt-4 flex items-center gap-4">
            <GlassButton>Connect</GlassButton>
            <Switch checked={on} onChange={setOn} label="On" />
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
