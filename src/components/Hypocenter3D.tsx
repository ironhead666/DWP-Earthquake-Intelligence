import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { NormalizedEarthquakeEvent } from '../types/seismic';
import { getMagnitudeColor } from '../utils/format';

interface Hypocenter3DProps {
  events: NormalizedEarthquakeEvent[];
  selectedEventId?: string | null;
}

export function Hypocenter3D({ events, selectedEventId }: Hypocenter3DProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [yaw, setYaw] = useState(0.55);
  const [pitch, setPitch] = useState(0.38);
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle deep navy grid background
    ctx.fillStyle = '#080D16';
    ctx.fillRect(0, 0, w, h);

    const subset = events.filter((e) => e.regionScope === 'indonesia').slice(0, 80);
    const data = subset.length >= 6 ? subset : events.slice(0, 100);

    const minLon = data.length > 0 ? Math.min(...data.map((e) => e.longitude)) : 95;
    const maxLon = data.length > 0 ? Math.max(...data.map((e) => e.longitude)) : 141;
    const minLat = data.length > 0 ? Math.min(...data.map((e) => e.latitude)) : -11;
    const maxLat = data.length > 0 ? Math.max(...data.map((e) => e.latitude)) : 6;
    const maxDepth = Math.max(250, ...data.map((e) => e.depthKm));

    const project = (nx: number, ny: number, nz: number) => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const x1 = nx * cosY - nz * sinY;
      const z1 = nx * sinY + nz * cosY;
      const y1 = ny * cosP - z1 * sinP;
      const z2 = ny * sinP + z1 * cosP;

      const scale = Math.min(w, h) * 0.48;
      const persp = 3.2 / (3.2 + z2);
      return {
        x: w / 2 + x1 * scale * persp,
        y: h * 0.48 + y1 * scale * persp,
        depthOrder: z2,
      };
    };

    // Draw 3D wireframe bounding cube (surface at y=-0.45, deep slab at y=+0.45)
    const boxEdges: Array<[number, number, number, number, number, number]> = [
      [-0.85, -0.42, -0.55, 0.85, -0.42, -0.55],
      [0.85, -0.42, -0.55, 0.85, -0.42, 0.55],
      [0.85, -0.42, 0.55, -0.85, -0.42, 0.55],
      [-0.85, -0.42, 0.55, -0.85, -0.42, -0.55],
      [-0.85, 0.48, -0.55, 0.85, 0.48, -0.55],
      [0.85, 0.48, -0.55, 0.85, 0.48, 0.55],
      [0.85, 0.48, 0.55, -0.85, 0.48, 0.55],
      [-0.85, 0.48, 0.55, -0.85, 0.48, -0.55],
      [-0.85, -0.42, -0.55, -0.85, 0.48, -0.55],
      [0.85, -0.42, -0.55, 0.85, 0.48, -0.55],
      [0.85, -0.42, 0.55, 0.85, 0.48, 0.55],
      [-0.85, -0.42, 0.55, -0.85, 0.48, 0.55],
    ];

    ctx.strokeStyle = '#1E2C42';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (const [x1, y1, z1, x2, y2, z2] of boxEdges) {
      const p1 = project(x1, y1, z1);
      const p2 = project(x2, y2, z2);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Depth axis labels
    ctx.fillStyle = '#64748B';
    ctx.font = '10px "JetBrains Mono", monospace';
    [0, 100, 200, Math.round(maxDepth)].forEach((km) => {
      const ny = -0.42 + (km / maxDepth) * 0.9;
      const p = project(0.92, ny, -0.55);
      ctx.fillText(`${km} km`, p.x, p.y + 3);
    });

    // Plot hypocenters sorted back-to-front
    const points = data.map((ev) => {
      const nx =
        maxLon === minLon ? 0 : ((ev.longitude - minLon) / (maxLon - minLon) - 0.5) * 1.6;
      const nz =
        maxLat === minLat ? 0 : ((ev.latitude - minLat) / (maxLat - minLat) - 0.5) * 1.0;
      const ny = -0.42 + Math.min(1, ev.depthKm / maxDepth) * 0.9;
      const p = project(nx, ny, nz);
      const surf = project(nx, -0.42, nz);
      return { ev, p, surf };
    });

    points.sort((a, b) => b.p.depthOrder - a.p.depthOrder);

    for (const { ev, p, surf } of points) {
      const isSelected = ev.id === selectedEventId;
      const color = getMagnitudeColor(ev.magnitude);
      const r = Math.max(2.5, Math.min(8, ev.magnitude * 1.1));

      if (isSelected || ev.magnitude >= 5.0) {
        ctx.strokeStyle = isSelected ? 'rgba(255,255,255,0.55)' : 'rgba(148,163,184,0.22)';
        ctx.lineWidth = isSelected ? 1.2 : 0.8;
        ctx.beginPath();
        ctx.moveTo(surf.x, surf.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(p.x, p.y, isSelected ? r + 2.5 : r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.globalAlpha = isSelected ? 1 : 0.82;
      ctx.fill();
      if (isSelected) {
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  }, [events, yaw, pitch, selectedEventId]);

  return (
    <div className="relative rounded-lg border border-[#1E2C42] bg-[#080D16] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1E2C42] bg-[#0E1624]">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">3D Subsurface Hypocenter Model</h3>
          <p className="text-[11px] text-slate-400">
            Drag to rotate · Depth distribution across active subduction zone
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setYaw(0.55);
            setPitch(0.38);
          }}
          className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-300 border border-[#253652] rounded hover:bg-[#1A2840] whitespace-nowrap"
        >
          <RotateCcw className="w-3 h-3" />
          Reset View
        </button>
      </div>
      <canvas
        ref={canvasRef}
        className="w-full h-[240px] cursor-grab active:cursor-grabbing block"
        onPointerDown={(e) => {
          dragRef.current = { active: true, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          dragRef.current = { active: true, x: e.clientX, y: e.clientY };
          setYaw((y) => y + dx * 0.008);
          setPitch((p) => Math.max(-0.4, Math.min(1.2, p + dy * 0.008)));
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
        }}
      />
    </div>
  );
}
