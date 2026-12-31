import { useEffect, useRef } from 'react';

interface WaveformCanvasProps {
  channelZ: number[];
  channelN: number[];
  channelE: number[];
  stationCode: string;
}

export function WaveformCanvas({ channelZ, channelN, channelE, stationCode }: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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
    ctx.fillStyle = '#080D16';
    ctx.fillRect(0, 0, w, h);

    // Subtle measurement grid
    ctx.strokeStyle = '#152033';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    const traces = [
      { label: 'Z (Vertical)', data: channelZ, color: '#38BDF8', baseY: h * 0.2 },
      { label: 'N-S (North)', data: channelN, color: '#10B981', baseY: h * 0.5 },
      { label: 'E-W (East)', data: channelE, color: '#F59E0B', baseY: h * 0.8 },
    ];

    const maxAmp = Math.max(
      0.04,
      ...channelZ.map(Math.abs),
      ...channelN.map(Math.abs),
      ...channelE.map(Math.abs)
    );

    ctx.font = '10px "JetBrains Mono", monospace';
    for (const t of traces) {
      // Center baseline
      ctx.strokeStyle = '#1E2C42';
      ctx.beginPath();
      ctx.moveTo(86, t.baseY);
      ctx.lineTo(w - 12, t.baseY);
      ctx.stroke();

      ctx.fillStyle = '#94A3B8';
      ctx.fillText(t.label, 12, t.baseY + 3);

      if (t.data.length > 1) {
        ctx.strokeStyle = t.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        const plotW = w - 98;
        t.data.forEach((val, idx) => {
          const x = 86 + (idx / (t.data.length - 1)) * plotW;
          const y = t.baseY - (val / maxAmp) * (h * 0.12);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
    }
  }, [channelZ, channelN, channelE]);

  return (
    <div className="rounded-lg border border-[#1E2C42] bg-[#080D16] overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-[#1E2C42] bg-[#0E1624]">
        <span className="text-xs font-medium text-slate-200">
          3-Axis Seismic Telemetry · <span className="font-mono text-sky-400">{stationCode}</span>
        </span>
        <span className="text-[11px] font-mono text-slate-400">m/s² peak trace</span>
      </div>
      <canvas ref={canvasRef} className="w-full h-[180px] block" />
    </div>
  );
}
