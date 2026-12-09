import { useEffect, useMemo, useRef } from "react";
import type { DerpMap, PeerStatus, Status } from "@/lib/tailscale";
import coarse from "./land.json";
import { listen } from "@tauri-apps/api/event";
import { MAP_H, MAP_W, project } from "./projection";

/* The map is the ground of the whole app: the world as Tailscale's dot grid, DERP relay
   regions as beacons, and every device clustered around the region it calls home.
   Lines say how traffic flows: ice for direct WireGuard paths, amber for paths relayed
   through a DERP region, nothing for offline devices. */

const C = {
  night: "#0c1120",
  land: [76, 92, 122] as const,
  ice: [138, 216, 255] as const,
  amber: [242, 180, 92] as const,
  fog: [230, 236, 245] as const,
  slate: [116, 128, 150] as const,
};
const rgba = (c: readonly number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export type MapNode = {
  id: string;
  peer: PeerStatus;
  self: boolean;
  region: string;
  /** Screen offset from the region point, so clusters keep their size at any zoom. */
  dx: number;
  dy: number;
};

type Props = {
  status: Status | null;
  derp: DerpMap | null;
  /** Region code → latency in ms, from netcheck. */
  latency?: Record<string, number>;
  /** Horizontal share of the window the map should centre in (0–1); the rest is covered by a sheet. */
  viewport: { left: number; right: number };
  selected: string | null;
  onSelect(id: string | null): void;
  /** Animate traffic and the pulse. Off while a page covers the map: the map then only redraws when something changes. */
  animate: boolean;
};

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

export function layoutNodes(status: Status | null): MapNode[] {
  if (!status?.Self) return [];
  const self = status.Self;
  const peers = Object.values(status.Peer ?? {});
  const home = self.Relay || "";
  const groups = new Map<string, PeerStatus[]>();
  for (const p of peers) {
    const r = p.Relay || home;
    groups.set(r, [...(groups.get(r) ?? []), p]);
  }
  const nodes: MapNode[] = [{ id: self.ID, peer: self, self: true, region: home, dx: 0, dy: 0 }];
  for (const [region, list] of groups) {
    list.sort((a, b) => Number(b.Online) - Number(a.Online) || a.HostName.localeCompare(b.HostName));
    const offset = hash(region) * Math.PI * 2;
    // The self device sits on the centre of its home region; everyone else on a sunflower spiral.
    const skip = region === home ? 1 : 0;
    list.forEach((p, i) => {
      const k = i + skip + 0.6;
      const r = 20 * Math.sqrt(k);
      const a = offset + k * 2.39996;
      nodes.push({ id: p.ID, peer: p, self: false, region, dx: Math.cos(a) * r, dy: Math.sin(a) * r });
    });
  }
  return nodes;
}

type Camera = { x: number; y: number; k: number };
type Grid = { step: number; dots: number[] };

/** The finer dot grid is only needed once you zoom in; load it after first paint. */
let fine: Grid | null = null;
void import("./land-fine.json").then((m) => { fine = m.default as Grid; });

const K_MAX = 40;

export function TailnetMap({ status, derp, latency, viewport, selected, onSelect, animate }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const nodes = useMemo(() => layoutNodes(status), [status]);
  const regions = useMemo(() => {
    const out = new Map<string, { code: string; name: string; x: number; y: number }>();
    for (const r of Object.values(derp?.Regions ?? {})) {
      if (r.Latitude === undefined || r.Longitude === undefined) continue;
      const [x, y] = project(r.Longitude, r.Latitude);
      out.set(r.RegionCode, { code: r.RegionCode, name: r.RegionName, x, y });
    }
    return out;
  }, [derp]);

  // Everything the draw loop reads lives in a ref, so the loop is started once.
  const live = useRef({ nodes, regions, latency, viewport, selected, onSelect, animate, hover: null as string | null, user: null as Camera | null, kick: () => {} });
  live.current = { ...live.current, nodes, regions, latency, viewport, selected, onSelect, animate };
  // Any new input wakes the draw loop; it goes back to sleep once nothing moves.
  useEffect(() => live.current.kick(), [nodes, regions, latency, viewport, selected, animate]);

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    let raf = 0;
    let running = false;
    let cam: Camera | null = null;
    // The land is drawn into its own canvas and reused until the camera or the lit regions change.
    const landCanvas = document.createElement("canvas");
    const landCtx = landCanvas.getContext("2d")!;
    let landKey = "";
    let landCam: { k: number; x: number; y: number; cx: number; w: number; h: number } | null = null;
    let t0 = performance.now();
    const pos = new Map<string, [number, number]>();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

    const target = (w: number, h: number): Camera => {
      const s = live.current;
      if (s.user) return s.user;
      const used = new Set(s.nodes.map((n) => n.region));
      const pts = [...used].map((c) => s.regions.get(c)).filter(Boolean) as { x: number; y: number }[];
      const left = w * s.viewport.left, right = w * s.viewport.right;
      const vw = right - left;
      if (!pts.length) return { k: Math.min(vw / MAP_W, h / MAP_H) * 0.95, x: MAP_W / 2, y: MAP_H / 2 };
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      // Fit the regions in use, leaving room in screen pixels for the device clusters and names.
      const bw = Math.max(18, Math.max(...xs) - Math.min(...xs)), bh = Math.max(12, Math.max(...ys) - Math.min(...ys));
      const kFit = Math.min((vw - 440) / bw, (h - 380) / bh);
      const kWorld = Math.min(vw / MAP_W, h / MAP_H);
      const k = Math.max(kWorld * 0.95, Math.min(kFit, kWorld * 5));
      return { k, x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    };

    const frame = (now: number) => {
      const dt = Math.min(64, now - t0);
      t0 = now;
      const s = live.current;
      const dpr = devicePixelRatio || 1;
      const w = el.clientWidth, h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      const goal = target(w, h);
      if (!cam || reduced) cam = { ...goal };
      else {
        const f = 1 - Math.pow(0.0015, dt / 1000);
        cam.k += (goal.k - cam.k) * f;
        cam.x += (goal.x - cam.x) * f;
        cam.y += (goal.y - cam.y) * f;
      }
      const cx = (w * (s.viewport.left + s.viewport.right)) / 2;
      const toScreen = (x: number, y: number): [number, number] => [cx + (x - cam!.x) * cam!.k, h / 2 + (y - cam!.y) * cam!.k];

      // Region points that carry devices light up the land around them.
      const lit = [...new Set(s.nodes.map((n) => n.region))].map((c) => s.regions.get(c)).filter(Boolean).map((r) => toScreen(r!.x, r!.y));
      // Coarse grid for the world; the fine one once its dots would sit far apart.
      const grid: Grid = fine && (coarse as Grid).step * cam.k > 7 ? fine : (coarse as Grid);
      const key = [w, h, dpr, cam.k.toFixed(3), cam.x.toFixed(2), cam.y.toFixed(2), cx, grid.step, lit.map((p) => p.map(Math.round).join(",")).join(";")].join("|");
      // While the camera eases, move the last land picture instead of repainting it; repaint once
      // it settles, or when it has been stretched too far to stay crisp.
      const easing = Math.abs(goal.k - cam.k) / goal.k > 0.001 || Math.abs(goal.x - cam.x) * cam.k > 0.3 || Math.abs(goal.y - cam.y) * cam.k > 0.3;
      const stretch = landCam ? cam.k / landCam.k : 0;
      if (key !== landKey && (!easing || !landCam || stretch < 0.7 || stretch > 1.4 || landCam.w !== w || landCam.h !== h)) {
        landKey = key;
        landCam = { k: cam.k, x: cam.x, y: cam.y, cx, w, h };
        drawLand(landCanvas, landCtx, grid, toScreen, lit, w, h, dpr, cam.k);
      }
      const lc = landCam!;
      const sc = cam.k / lc.k;
      // A land pixel p (css px) sits at screen  sc·p + cx + (lc.x − cam.x)·k − lc.cx·sc  (same for y with h/2).
      ctx.setTransform(sc, 0, 0, sc, (cx + (lc.x - cam.x) * cam.k - lc.cx * sc) * dpr, (h / 2 + (lc.y - cam.y) * cam.k - (lc.h / 2) * sc) * dpr);
      ctx.fillStyle = C.night;
      ctx.fillRect(-w * dpr, -h * dpr, w * dpr * 3, h * dpr * 3);
      ctx.drawImage(landCanvas, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Device positions in screen space: around their region, then pushed apart where
      // neighbouring regions' clusters overlap, eased over frames so nothing jitters.
      const want: [string, number, number][] = s.nodes.map((n) => {
        const r = s.regions.get(n.region);
        const [x, y] = r ? toScreen(r.x, r.y) : [cx, h / 2];
        return [n.id, x + n.dx, y + n.dy];
      });
      for (let pass = 0; pass < 6; pass++) {
        for (let i = 0; i < want.length; i++) {
          for (let j = i + 1; j < want.length; j++) {
            const a = want[i], b = want[j];
            const dx = b[1] - a[1], dy = b[2] - a[2];
            const d = Math.hypot(dx, dy) || 0.01;
            if (d < 16) {
              const push = (16 - d) / 2;
              const fixedA = i === 0; // this device stays put
              a[1] -= fixedA ? 0 : (dx / d) * push; a[2] -= fixedA ? 0 : (dy / d) * push;
              b[1] += (dx / d) * push * (fixedA ? 2 : 1); b[2] += (dy / d) * push * (fixedA ? 2 : 1);
            }
          }
        }
      }
      const ease = reduced ? 1 : 1 - Math.pow(0.001, dt / 1000);
      const next = new Map<string, [number, number]>();
      let settling = false;
      for (const [id, x, y] of want) {
        const prev = pos.get(id);
        const nx = prev ? prev[0] + (x - prev[0]) * ease : x, ny = prev ? prev[1] + (y - prev[1]) * ease : y;
        if (Math.abs(nx - x) + Math.abs(ny - y) > 0.3) settling = true;
        next.set(id, [nx, ny]);
      }
      pos.clear();
      for (const [k, v] of next) pos.set(k, v);
      const self = s.nodes.find((n) => n.self);
      const selfPos = self ? pos.get(self.id)! : null;

      const taken: [number, number, number, number][] = [];
      const free = (x: number, y: number, w2: number, h2: number) => {
        for (const [a, b, c, d] of taken) if (x < c && x + w2 > a && y < d && y + h2 > b) return false;
        return true;
      };
      // Every device dot is an obstacle for labels.
      for (const [x, y] of pos.values()) taken.push([x - 5, y - 5, x + 5, y + 5]);

      // DERP beacons.
      ctx.font = "500 10.5px 'JetBrains Mono Variable', monospace";
      ctx.textAlign = "center";
      const usedRegions = new Set(s.nodes.map((n) => n.region));
      const regionLabels: [string, number, number, boolean][] = [];
      for (const r of s.regions.values()) {
        const [x, y] = toScreen(r.x, r.y);
        if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue;
        const used = usedRegions.has(r.code);
        ctx.strokeStyle = rgba(used ? C.amber : C.slate, used ? 0.55 : 0.28);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y - 4); ctx.lineTo(x + 4, y); ctx.lineTo(x, y + 4); ctx.lineTo(x - 4, y); ctx.closePath();
        ctx.stroke();
        if (used || cam.k > 1.6) regionLabels.push([r.code, x, y, used]);
      }

      // Paths from this device to each online peer.
      const time = now / 1000;
      if (selfPos && self) {
        for (const n of s.nodes) {
          if (n.self || !n.peer.Online) continue;
          const p = pos.get(n.id)!;
          const direct = !!n.peer.CurAddr;
          const via = direct ? null : s.regions.get(n.peer.Relay || self.region);
          const viaPt = via ? toScreen(via.x, via.y) : null;
          const hi = s.selected === n.id || s.hover === n.id;
          const strength = hi ? 0.95 : n.peer.Active ? 0.55 : 0.16;
          const col = direct ? C.ice : C.amber;
          ctx.strokeStyle = rgba(col, strength);
          ctx.lineWidth = hi ? 1.6 : 1;
          ctx.setLineDash(direct ? [] : [3, 4]);
          const legs = viaPt ? [curve(selfPos, viaPt), curve(viaPt, p)] : [curve(selfPos, p)];
          ctx.beginPath();
          for (const leg of legs) {
            ctx.moveTo(leg[0][0], leg[0][1]);
            ctx.quadraticCurveTo(leg[1][0], leg[1][1], leg[2][0], leg[2][1]);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          if (n.peer.Active && !reduced && s.animate) {
            const phase = (time * 0.35 + hash(n.id)) % 1;
            for (const off of [0, 0.5]) {
              const u = (phase + off) % 1;
              const t = u * legs.length;
              const [px, py] = quad(legs[Math.min(legs.length - 1, Math.floor(t))], t - Math.floor(Math.min(legs.length - 1e-6, t)));
              ctx.fillStyle = rgba(col, 0.9 * Math.sin(u * Math.PI));
              ctx.beginPath();
              ctx.arc(px, py, 1.8, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      // Devices.
      ctx.textAlign = "left";
      for (const n of s.nodes) {
        const [x, y] = pos.get(n.id)!;
        const hi = s.selected === n.id || s.hover === n.id;
        if (n.self) {
          const pulse = reduced || !s.animate ? 0.35 : (time * 0.6) % 1;
          ctx.strokeStyle = rgba(C.ice, 0.5 * (1 - pulse));
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(x, y, 8 + pulse * 18, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = rgba(C.ice, 1);
          ctx.beginPath();
          ctx.arc(x, y, 6, 0, Math.PI * 2);
          ctx.fill();
        } else if (n.peer.Online) {
          ctx.fillStyle = rgba(C.fog, hi ? 1 : 0.88);
          ctx.beginPath();
          ctx.arc(x, y, n.peer.ExitNode ? 5 : 4, 0, Math.PI * 2);
          ctx.fill();
          if (n.peer.ExitNode) {
            ctx.strokeStyle = rgba(C.ice, 0.9);
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(x, y, 8.5, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else {
          ctx.strokeStyle = rgba(C.slate, hi ? 0.9 : 0.55);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(x, y, 3.4, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (hi) {
          ctx.strokeStyle = rgba(C.fog, 0.75);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(x, y, 12, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Names, most important first; a name that would overlap another is left out.
      const order = [...s.nodes].sort((a, b) => rank(b) - rank(a));
      function rank(n: MapNode) {
        return n.self ? 4 : s.selected === n.id || s.hover === n.id ? 3 : n.peer.Online ? (n.peer.Active ? 2 : 1) : 0;
      }
      for (const n of order) {
        const r = rank(n);
        if (r === 0) continue;
        const [x, y] = pos.get(n.id)!;
        ctx.font = `${r >= 3 ? 600 : 500} 11.5px 'Hanken Grotesk Variable', sans-serif`;
        const tw = ctx.measureText(n.peer.HostName).width;
        const gap = n.self ? 12 : 8;
        for (const [lx, ly] of [[x + gap, y - 6], [x - gap - tw, y - 6], [x - tw / 2, y - gap - 12], [x - tw / 2, y + gap]]) {
          if (r < 3 && !free(lx, ly, tw, 13)) continue;
          taken.push([lx, ly, lx + tw, ly + 13]);
          ctx.fillStyle = rgba(C.fog, r >= 3 ? 0.98 : 0.66);
          ctx.fillText(n.peer.HostName, lx, ly + 10);
          break;
        }
      }

      // Region names last: they give way to device names.
      ctx.font = "500 10.5px 'JetBrains Mono Variable', monospace";
      ctx.textAlign = "center";
      for (const [code, x, y, used] of regionLabels) {
        const ms = s.latency?.[code];
        const text = ms ? `${code} ${Math.round(ms)}ms` : code;
        const tw = ctx.measureText(text).width;
        for (const [ox, oy] of [[0, -9], [0, 17], [tw / 2 + 8, 4], [-tw / 2 - 8, 4]]) {
          const lx = x + ox - tw / 2, ly = y + oy - 9;
          if (!free(lx, ly, tw, 11)) continue;
          taken.push([lx, ly, lx + tw, ly + 11]);
          ctx.fillStyle = rgba(used ? C.amber : C.slate, used ? 0.85 : 0.5);
          ctx.fillText(text, x + ox, y + oy);
          break;
        }
      }
      ctx.textAlign = "left";

      const moving = Math.abs(goal.k - cam.k) / goal.k > 0.001 || Math.abs(goal.x - cam.x) * cam.k > 0.3 || Math.abs(goal.y - cam.y) * cam.k > 0.3;
      if ((s.animate && !reduced) || moving || settling) raf = requestAnimationFrame(frame);
      else running = false;
    };
    const kick = () => {
      if (running) return;
      running = true;
      t0 = performance.now();
      raf = requestAnimationFrame(frame);
    };
    live.current.kick = kick;
    kick();
    const resize = new ResizeObserver(kick);
    resize.observe(el);

    const hit = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      let best: string | null = null, bd = 14;
      for (const [id, [x, y]] of pos) {
        const d = Math.hypot(mx - x, my - y);
        if (d < bd) { bd = d; best = id; }
      }
      return best;
    };
    let drag: { x: number; y: number; moved: boolean } | null = null;
    const down = (e: PointerEvent) => { drag = { x: e.clientX, y: e.clientY, moved: false }; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (drag && cam) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (drag.moved || Math.hypot(dx, dy) > 4) {
          drag.moved = true;
          live.current.user = { k: cam.k, x: cam.x - dx / cam.k, y: cam.y - dy / cam.k };
          cam = { ...live.current.user };
          drag.x = e.clientX; drag.y = e.clientY;
          kick();
        }
        return;
      }
      const h = hit(e);
      if (h !== live.current.hover) kick();
      live.current.hover = h;
      el.style.cursor = h ? "pointer" : "grab";
    };
    const up = (e: PointerEvent) => {
      if (drag && !drag.moved) live.current.onSelect(hit(e));
      drag = null;
    };
    // Zoom keeping the point under the cursor still. Applied at once, not eased: it follows the hand.
    const zoomAt = (mx: number, my: number, k: number) => {
      if (!cam) return;
      const s = live.current;
      k = Math.max(0.3, Math.min(K_MAX, k));
      const cx = (el.clientWidth * (s.viewport.left + s.viewport.right)) / 2, cy = el.clientHeight / 2;
      const wx = cam.x + (mx - cx) / cam.k, wy = cam.y + (my - cy) / cam.k;
      cam = { k, x: wx - (mx - cx) / k, y: wy - (my - cy) / k };
      s.user = { ...cam };
      kick();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!cam) return;
      const r = el.getBoundingClientRect();
      zoomAt(e.clientX - r.left, e.clientY - r.top, cam.k * Math.exp(-e.deltaY * 0.0015));
    };
    // Touchpad pinch arrives from Rust (WebKitGTK would otherwise zoom the whole window).
    let pinchK = 0;
    const unPinch = "__TAURI_INTERNALS__" in window
      ? listen<{ phase: string; scale: number; x: number; y: number }>("ui://pinch", ({ payload: p }) => {
          if (!cam) return;
          if (p.phase === "begin") pinchK = cam.k;
          else if (p.phase === "update" && pinchK) zoomAt(p.x, p.y, pinchK * p.scale);
          else pinchK = 0;
        })
      : null;
    const reset = () => { live.current.user = null; kick(); };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("dblclick", reset);
    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      void unPinch?.then((f) => f());
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("dblclick", reset);
    };
  }, []);

  return <canvas ref={canvas} className="absolute inset-0 size-full touch-none" aria-label="Map of your tailnet" role="img" />;
}

/** Paints the land dots: grouped into a few brightness steps so each step is one path and one fill. */
function drawLand(
  canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, grid: Grid,
  toScreen: (x: number, y: number) => [number, number], lit: [number, number][],
  w: number, h: number, dpr: number, k: number,
) {
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = C.night;
  ctx.fillRect(0, 0, w, h);
  const STEPS = 6, glowR = 160;
  const r = Math.max(0.6, Math.min(1.6, grid.step * k * 0.15));
  const paths = Array.from({ length: STEPS }, () => new Path2D());
  const dots = grid.dots;
  for (let i = 0; i < dots.length; i += 2) {
    const [x, y] = toScreen(dots[i], dots[i + 1]);
    if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue;
    let glow = 0;
    for (const [lx, ly] of lit) {
      const dx = x - lx, dy = y - ly;
      if (Math.abs(dx) < glowR && Math.abs(dy) < glowR) glow = Math.max(glow, 1 - Math.hypot(dx, dy) / glowR);
    }
    const p = paths[Math.min(STEPS - 1, Math.floor(glow * STEPS))];
    p.moveTo(x + r, y);
    p.arc(x, y, r, 0, Math.PI * 2);
  }
  paths.forEach((p, i) => {
    ctx.fillStyle = rgba(C.land, 0.38 + ((i + 0.5) / STEPS) * 0.5);
    ctx.fill(p);
  });
}

type P = [number, number];
/** A gentle arc from a to b. */
function curve(a: P, b: P): [P, P, P] {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return [a, [mx - dy * 0.18, my + dx * 0.18], b];
}
function quad([a, c, b]: [P, P, P], t: number): P {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
}
