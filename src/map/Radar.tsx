import { useEffect, useMemo, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import type { PeerStatus, Status } from "@/lib/tailscale";

/* The tailnet as an old phosphor radar scope. This device sits at the centre. Range is how
   directly we reach a device, not where it is: direct paths close in, relayed paths further
   out (slower relays further still, clustered on their relay's bearing), devices out of
   contact on the rim. A beam sweeps the scope and each blip flares as it passes, then fades.
   The window around the scope is a dim dot-matrix terrain. */

const C = {
  bg: "#030604",
  phos: [92, 240, 143] as const,
  deep: [31, 157, 85] as const,
  amber: [242, 180, 92] as const,
  dim: [85, 117, 99] as const,
  text: [214, 245, 225] as const,
};
const rgba = (c: readonly number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const TAU = Math.PI * 2;
const SWEEP_S = 4.5;
const MONO = "'JetBrains Mono Variable', monospace";
const SANS = "'Hanken Grotesk Variable', sans-serif";

/** Where a device sits on the scope: bearing in radians (0 = north, clockwise) and range 0–1. */
type Contact = { id: string; peer: PeerStatus; self: boolean; bearing: number; range: number; kind: "self" | "direct" | "relay" | "lost"; note: string };

type Props = {
  status: Status | null;
  /** Relay region code → latency in ms, from netcheck. */
  latency?: Record<string, number>;
  /** Horizontal share of the window the scope centres in; the rest is covered by a sheet. */
  viewport: { left: number; right: number };
  selected: string | null;
  onSelect(id: string | null): void;
  /** Sweep the beam. Off while a page covers the scope: it is then drawn once per change. */
  animate: boolean;
};

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

export function contacts(status: Status | null, latency: Record<string, number> = {}): Contact[] {
  const self = status?.Self;
  if (!self) return [];
  const out: Contact[] = [{ id: self.ID, peer: self, self: true, bearing: 0, range: 0, kind: "self", note: "" }];
  const peers = Object.values(status.Peer ?? {}).sort((a, b) => a.HostName.localeCompare(b.HostName));
  const perRegion = new Map<string, number>();
  // Direct and out-of-contact devices are dealt evenly around the scope (offset so the two
  // rings don't line up); relayed ones gather on their relay's bearing.
  const direct = peers.filter((p) => p.Online && p.CurAddr);
  const lost = peers.filter((p) => !p.Online);
  const spread = (i: number, n: number, offset: number) => offset + (i / Math.max(1, n)) * TAU;
  for (const p of peers) {
    if (!p.Online) {
      const i = lost.indexOf(p);
      out.push({ id: p.ID, peer: p, self: false, bearing: spread(i, lost.length, 0.9), range: 0.95, kind: "lost", note: "no contact" });
    } else if (p.CurAddr) {
      const i = direct.indexOf(p);
      out.push({ id: p.ID, peer: p, self: false, bearing: spread(i, direct.length, 0.4), range: (p.Active ? 0.15 : 0.24) + hash(p.ID + "r") * 0.12, kind: "direct", note: "direct" });
    } else {
      const region = p.Relay || self.Relay || "";
      const i = perRegion.get(region) ?? 0;
      perRegion.set(region, i + 1);
      const ms = latency[region];
      const range = ms ? Math.min(0.86, 0.5 + ms / 400) : 0.66;
      // Devices on the same relay share its bearing, fanned out a little.
      const bearing = hash(region) * TAU + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.22;
      out.push({ id: p.ID, peer: p, self: false, bearing, range: range + (i % 3) * 0.035, kind: "relay", note: ms ? `via ${region} ${Math.round(ms)}ms` : `via ${region}` });
    }
  }
  return out;
}

export function Radar({ status, latency, viewport, selected, onSelect, animate }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const list = useMemo(() => contacts(status, latency), [status, latency]);
  const live = useRef({ list, viewport, selected, onSelect, animate, hover: null as string | null, zoom: 1, kick: () => {} });
  live.current = { ...live.current, list, viewport, selected, onSelect, animate };
  useEffect(() => live.current.kick(), [list, viewport, selected, animate]);

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    const still = document.createElement("canvas");
    const stillCtx = still.getContext("2d")!;
    let stillKey = "";
    let raf = 0, running = false;
    let zoomShown = 1;
    let t0 = performance.now();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const spots = new Map<string, [number, number]>();
    // The beam angle only advances while sweeping, so a frozen scope resumes where it stopped.
    let beam = 0;

    const frame = (now: number) => {
      const dt = Math.min(64, now - t0) / 1000;
      t0 = now;
      const s = live.current;
      const dpr = devicePixelRatio || 1;
      const w = el.clientWidth, h = el.clientHeight;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      zoomShown += (s.zoom - zoomShown) * (reduced ? 1 : 1 - Math.pow(0.002, dt));
      const zooming = Math.abs(s.zoom - zoomShown) > 0.002;
      const left = w * s.viewport.left, right = w * s.viewport.right;
      const cx = (left + right) / 2, cy = h / 2 + 12;
      const R0 = Math.max(120, Math.min(right - left - 110, h - 200) / 2);
      const R = R0 * zoomShown;

      // Terrain, scope face, rings and bearing scale: drawn once per size and zoom.
      const key = [w, h, dpr, Math.round(cx), Math.round(R)].join("|");
      if (key !== stillKey) {
        stillKey = key;
        drawStill(still, stillCtx, w, h, dpr, cx, cy, R);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(still, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const sweeping = s.animate && !reduced;
      if (sweeping) beam = (beam + (dt / SWEEP_S) * TAU) % TAU;

      // The beam: a fading wedge behind a bright leading edge.
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, TAU);
      ctx.clip();
      const a = beam - Math.PI / 2;
      const cone = ctx.createConicGradient(a - 1.1, cx, cy);
      cone.addColorStop(0, rgba(C.phos, 0));
      cone.addColorStop(1.1 / TAU, rgba(C.phos, sweeping ? 0.2 : 0.1));
      cone.addColorStop(1.1 / TAU + 0.0001, rgba(C.phos, 0));
      ctx.fillStyle = cone;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      ctx.strokeStyle = rgba(C.phos, sweeping ? 0.75 : 0.35);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
      ctx.restore();

      // Blips.
      spots.clear();
      const placed: [number, number, number, number][] = [];
      const free = (x: number, y: number, bw: number, bh: number) => placed.every(([a1, b1, c1, d1]) => x > c1 || x + bw < a1 || y > d1 || y + bh < b1);
      const order = [...s.list].sort((p, q) => rank(q) - rank(p));
      function rank(c: Contact) {
        return c.self ? 5 : c.id === s.selected || c.id === s.hover ? 4 : c.kind === "direct" ? 3 : c.kind === "relay" ? 2 : 1;
      }
      for (const c of s.list) {
        const r = c.range * R;
        spots.set(c.id, [cx + Math.sin(c.bearing) * r, cy - Math.cos(c.bearing) * r]);
      }
      for (const c of order) {
        const [x, y] = spots.get(c.id)!;
        const hi = c.id === s.selected || c.id === s.hover;
        // Phosphor decay: brightest just after the beam passes.
        const since = ((beam - (((c.bearing % TAU) + TAU) % TAU) + TAU) % TAU) / TAU * SWEEP_S;
        const glow = sweeping ? Math.max(0.3, Math.exp(-since / 1.6)) : 0.75;
        if (c.self) {
          ctx.fillStyle = rgba(C.phos, 0.18);
          ctx.beginPath(); ctx.arc(x, y, 14, 0, TAU); ctx.fill();
          ctx.fillStyle = rgba(C.phos, 1);
          ctx.beginPath(); ctx.arc(x, y, 4.5, 0, TAU); ctx.fill();
        } else if (c.kind === "lost") {
          ctx.strokeStyle = rgba(C.dim, hi ? 0.95 : 0.6);
          ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(x, y, 3.2, 0, TAU); ctx.stroke();
        } else {
          const col = c.kind === "direct" ? C.phos : C.amber;
          ctx.fillStyle = rgba(col, 0.22 * glow);
          ctx.beginPath(); ctx.arc(x, y, 9, 0, TAU); ctx.fill();
          ctx.fillStyle = rgba(col, 0.35 + 0.65 * glow);
          ctx.beginPath(); ctx.arc(x, y, c.peer.ExitNode ? 4.5 : 3.6, 0, TAU); ctx.fill();
          if (c.peer.ExitNode) {
            ctx.strokeStyle = rgba(col, 0.9);
            ctx.beginPath(); ctx.arc(x, y, 7.5, 0, TAU); ctx.stroke();
          }
        }
        if (hi) brackets(ctx, x, y, 13, rgba(C.text, 0.9));

        // Callsign and a short readout, placed where they don't collide.
        const name = c.peer.HostName;
        ctx.font = `${c.self || hi ? 650 : 550} 12px ${SANS}`;
        const nw = ctx.measureText(name).width;
        ctx.font = `500 10px ${MONO}`;
        const note = c.self ? "this device" : c.note;
        const tw = Math.max(nw, ctx.measureText(note).width);
        for (const [lx, ly] of [[x + 12, y - 12], [x - 12 - tw, y - 12], [x - tw / 2, y + 12], [x - tw / 2, y - 38]]) {
          if (lx < 8 || lx + tw > w - 8) continue;
          if (rank(c) < 4 && !free(lx, ly, tw, 26)) continue;
          placed.push([lx, ly, lx + tw, ly + 26]);
          const fade = c.kind === "lost" ? 0.5 : Math.max(0.6, glow);
          ctx.font = `${c.self || hi ? 650 : 550} 12px ${SANS}`;
          ctx.fillStyle = rgba(C.text, fade);
          ctx.fillText(name, lx, ly + 11);
          ctx.font = `500 10px ${MONO}`;
          ctx.fillStyle = rgba(c.kind === "relay" ? C.amber : c.kind === "lost" ? C.dim : C.phos, fade * 0.85);
          ctx.fillText(note, lx, ly + 24);
          break;
        }
      }

      if (sweeping || zooming) raf = requestAnimationFrame(frame);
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
      let best: string | null = null, bd = 16;
      for (const [id, [x, y]] of spots) {
        const d = Math.hypot(mx - x, my - y);
        if (d < bd) { bd = d; best = id; }
      }
      return best;
    };
    const move = (e: PointerEvent) => {
      const h = hit(e);
      if (h !== live.current.hover) { live.current.hover = h; kick(); }
      el.style.cursor = h ? "pointer" : "default";
    };
    const click = (e: PointerEvent) => live.current.onSelect(hit(e));
    const setZoom = (z: number) => { live.current.zoom = Math.max(0.6, Math.min(3, z)); kick(); };
    const wheel = (e: WheelEvent) => { e.preventDefault(); setZoom(live.current.zoom * Math.exp(-e.deltaY * 0.0015)); };
    const reset = () => setZoom(1);
    // Touchpad pinch arrives from Rust (WebKitGTK would otherwise zoom the whole window).
    let pinchFrom = 0;
    const unPinch = "__TAURI_INTERNALS__" in window
      ? listen<{ phase: string; scale: number }>("ui://pinch", ({ payload: p }) => {
          if (p.phase === "begin") pinchFrom = live.current.zoom;
          else if (p.phase === "update" && pinchFrom) setZoom(pinchFrom * p.scale);
          else pinchFrom = 0;
        })
      : null;
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", click);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("dblclick", reset);
    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      void unPinch?.then((f) => f());
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", click);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("dblclick", reset);
    };
  }, []);

  return <canvas ref={canvas} className="absolute inset-0 size-full touch-none" aria-label="Radar of your tailnet" role="img" />;
}

/** Corner brackets around a locked target. */
function brackets(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const l = 5;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.moveTo(x + sx * r, y + sy * (r - l));
    ctx.lineTo(x + sx * r, y + sy * r);
    ctx.lineTo(x + sx * (r - l), y + sy * r);
  }
  ctx.stroke();
}

/** Everything that doesn't move: the terrain, the scope face, range rings and the bearing scale. */
function drawStill(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, cx: number, cy: number, R: number) {
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, w, h);

  // Dot-matrix terrain: bands of a smooth noise field, a few brightness steps, one path each.
  const STEP = 6, LEVELS = 4;
  const paths = Array.from({ length: LEVELS }, () => new Path2D());
  for (let y = STEP / 2; y < h; y += STEP) {
    for (let x = STEP / 2; x < w; x += STEP) {
      const n = Math.sin(x * 0.0061 + y * 0.0093) + Math.sin(x * 0.0023 - y * 0.0117 + 1.7) * 0.9 + Math.sin((x + y) * 0.019) * 0.35 + Math.sin(x * 0.041 - y * 0.033) * 0.18;
      const v = n - 0.55;
      if (v <= 0) continue;
      const jitter = ((Math.imul(x * 73856093 ^ y * 19349663, 2654435761) >>> 0) % 100) / 100;
      if (jitter > 0.35 + v) continue;
      const inScope = Math.hypot(x - cx, y - cy) < R + 30;
      if (inScope) continue;
      const lvl = Math.min(LEVELS - 1, Math.floor(v * 2.2 * LEVELS));
      paths[lvl].rect(x - 0.9, y - 0.9, 1.8, 1.8);
    }
  }
  paths.forEach((p, i) => {
    ctx.fillStyle = rgba(C.deep, 0.18 + (i / LEVELS) * 0.45);
    ctx.fill(p);
  });

  // Scope face: a faint green glass with a fine dot grid.
  const face = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
  face.addColorStop(0, "rgba(22,64,38,0.55)");
  face.addColorStop(1, "rgba(8,24,14,0.85)");
  ctx.fillStyle = face;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
  const grid = new Path2D();
  for (let y = cy - R; y < cy + R; y += 10) for (let x = cx - R; x < cx + R; x += 10) {
    if (Math.hypot(x - cx, y - cy) < R - 4) grid.rect(x - 0.5, y - 0.5, 1, 1);
  }
  ctx.fillStyle = rgba(C.phos, 0.08);
  ctx.fill(grid);

  // Range rings: direct, relayed, out of contact; plus crosshairs.
  ctx.strokeStyle = rgba(C.phos, 0.16);
  ctx.lineWidth = 1;
  for (const f of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, TAU); ctx.stroke(); }
  ctx.setLineDash([2, 4]);
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.9, 0, TAU); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
  ctx.stroke();
  ctx.strokeStyle = rgba(C.phos, 0.5);
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();

  ctx.font = `500 9.5px ${MONO}`;
  ctx.fillStyle = rgba(C.phos, 0.45);
  ctx.textAlign = "left";
  ctx.fillText("DIRECT", cx + 4, cy - R * 0.25 - 4);
  ctx.fillText("RELAYED", cx + 4, cy - R * 0.75 - 4);
  ctx.fillText("NO CONTACT", cx + 4, cy - R * 0.9 - 4);

  // Bearing scale outside the rim.
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let d = 0; d < 360; d += 5) {
    const a = (d / 180) * Math.PI;
    const len = d % 30 === 0 ? 9 : d % 10 === 0 ? 6 : 3;
    const sx = Math.sin(a), sy = -Math.cos(a);
    ctx.strokeStyle = rgba(C.phos, d % 30 === 0 ? 0.6 : 0.3);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + sx * (R + 3), cy + sy * (R + 3));
    ctx.lineTo(cx + sx * (R + 3 + len), cy + sy * (R + 3 + len));
    ctx.stroke();
    if (d % 30 === 0) {
      ctx.fillStyle = rgba(C.phos, 0.55);
      ctx.fillText(String(d).padStart(3, "0"), cx + sx * (R + 22), cy + sy * (R + 22));
    }
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}
