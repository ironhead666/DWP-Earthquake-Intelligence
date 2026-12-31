import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Layers } from 'lucide-react';
import type {
  NormalizedEarthquakeEvent,
  SeismicSensor,
  TsunamiBulletin,
} from '../types/seismic';
import { getMagnitudeColor, TECTONIC_BOUNDARIES } from '../utils/format';

export type MapFocus = 'indonesia' | 'global' | 'pacific';

interface SeismicMapProps {
  events: NormalizedEarthquakeEvent[];
  sensors?: SeismicSensor[];
  activeBulletins?: TsunamiBulletin[];
  selectedEventId?: string | null;
  onSelectEvent?: (event: NormalizedEarthquakeEvent) => void;
  focus?: MapFocus;
  onFocusChange?: (focus: MapFocus) => void;
  heightClass?: string;
  showSensorsDefault?: boolean;
  showControls?: boolean;
}

const FOCUS_VIEWS: Record<MapFocus, { center: [number, number]; zoom: number }> = {
  indonesia: { center: [-2.4, 117.5], zoom: 5 },
  global: { center: [14.0, 20.0], zoom: 2 },
  pacific: { center: [8.0, 145.0], zoom: 3 },
};

export function SeismicMap({
  events,
  sensors = [],
  activeBulletins = [],
  selectedEventId,
  onSelectEvent,
  focus = 'indonesia',
  onFocusChange,
  heightClass = 'h-[480px]',
  showSensorsDefault = true,
  showControls = true,
}: SeismicMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerPlatesRef = useRef<L.LayerGroup | null>(null);
  const layerEventsRef = useRef<L.LayerGroup | null>(null);
  const layerSensorsRef = useRef<L.LayerGroup | null>(null);
  const layerTsunamiRef = useRef<L.LayerGroup | null>(null);

  const [showPlates, setShowPlates] = useState(true);
  const [showEvents, setShowEvents] = useState(true);
  const [showSensors, setShowSensors] = useState(showSensorsDefault);
  const [showZones, setShowZones] = useState(true);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: FOCUS_VIEWS[focus].center,
      zoom: FOCUS_VIEWS[focus].zoom,
      minZoom: 2,
      maxZoom: 12,
      worldCopyJump: true,
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);

    layerPlatesRef.current = L.layerGroup().addTo(map);
    layerTsunamiRef.current = L.layerGroup().addTo(map);
    layerSensorsRef.current = L.layerGroup().addTo(map);
    layerEventsRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Sync camera focus
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const target = FOCUS_VIEWS[focus];
    map.setView(target.center, target.zoom, { animate: true, duration: 0.45 });
  }, [focus]);

  // Draw tectonic boundaries
  useEffect(() => {
    const group = layerPlatesRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showPlates) return;

    for (const arc of TECTONIC_BOUNDARIES) {
      L.polyline(arc.coords, {
        color: '#38BDF8',
        weight: 1.35,
        opacity: 0.42,
        dashArray: '5, 5',
      })
        .bindTooltip(arc.name, { sticky: true })
        .addTo(group);
    }
  }, [showPlates]);

  // Draw tsunami affected zones when official bulletin is active
  useEffect(() => {
    const group = layerTsunamiRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showZones) return;

    for (const bulletin of activeBulletins) {
      for (const zone of bulletin.affectedZones) {
        const color =
          zone.warningLevel === 'AWAS'
            ? '#DC2626'
            : zone.warningLevel === 'SIAGA'
              ? '#EA580C'
              : '#D97706';
        L.circle([zone.latitude, zone.longitude], {
          radius: 95000,
          color,
          weight: 1.5,
          fillColor: color,
          fillOpacity: 0.22,
        })
          .bindTooltip(`${zone.warningLevel}: ${zone.regionName} (${zone.province})`)
          .addTo(group);
      }
    }
  }, [activeBulletins, showZones]);

  // Draw IoT seismic sensors (triangle markers matching Veye reference)
  useEffect(() => {
    const group = layerSensorsRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showSensors) return;

    for (const s of sensors) {
      const stroke =
        s.status === 'online'
          ? '#10B981'
          : s.status === 'degraded'
            ? '#F59E0B'
            : '#64748B';
      const icon = L.divIcon({
        className: 'dwp-sensor-icon',
        html: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M8 13.5L2.2 3.5H13.8L8 13.5Z" fill="#0E1624" stroke="${stroke}" stroke-width="1.6"/>
        </svg>`,
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      L.marker([s.latitude, s.longitude], { icon })
        .bindTooltip(
          `<div style="font-size:11px"><strong>${s.stationCode}</strong> · ${s.status.toUpperCase()}<br/>${s.name}${s.isSimulatedReference ? '<br/><em>Reference/Lab Node</em>' : ''}</div>`,
          { direction: 'top' }
        )
        .addTo(group);
    }
  }, [sensors, showSensors]);

  // Draw earthquake epicenters
  useEffect(() => {
    const group = layerEventsRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showEvents) return;

    const sorted = [...events].sort((a, b) => a.magnitude - b.magnitude);
    const latestSignificant = events.find((e) => e.magnitude >= 5.0);

    for (const ev of sorted) {
      const color = getMagnitudeColor(ev.magnitude);
      const isSelected = ev.id === selectedEventId;
      const radiusPx = Math.max(4.5, Math.min(20, (ev.magnitude - 0.5) * 2.8));

      // Subtle animated ring strictly for latest live M5+ event
      if (latestSignificant && ev.id === latestSignificant.id) {
        const ringIcon = L.divIcon({
          className: 'dwp-pulse-icon',
          html: `<svg width="56" height="56" viewBox="0 0 56 56" xmlns="http://www.w3.org/2000/svg">
            <circle cx="28" cy="28" r="12" fill="none" stroke="${color}" stroke-width="2" class="seismic-pulse-ring"/>
          </svg>`,
          iconSize: [56, 56],
          iconAnchor: [28, 28],
        });
        L.marker([ev.latitude, ev.longitude], { icon: ringIcon, interactive: false }).addTo(group);
      }

      const marker = L.circleMarker([ev.latitude, ev.longitude], {
        radius: isSelected ? radiusPx + 3 : radiusPx,
        fillColor: color,
        color: isSelected ? '#FFFFFF' : '#080D16',
        weight: isSelected ? 2.2 : 1,
        opacity: 1,
        fillOpacity: isSelected ? 0.96 : 0.8,
      });

      marker.bindTooltip(
        `<div style="font-size:11px;line-height:1.4">
          <div style="font-weight:600;color:${color}">M ${ev.magnitude.toFixed(1)} · ${ev.preferredProvider}</div>
          <div>${ev.locationText}</div>
          <div style="color:#94A3B8">Depth ${ev.depthKm.toFixed(1)} km · ${ev.originTimeWib}</div>
        </div>`,
        { direction: 'top', offset: [0, -4] }
      );

      marker.on('click', () => {
        onSelectEvent?.(ev);
      });

      marker.addTo(group);
    }
  }, [events, selectedEventId, showEvents, onSelectEvent]);

  // Center map smoothly when selected event changes explicitly
  useEffect(() => {
    if (!selectedEventId || !mapRef.current) return;
    const ev = events.find((e) => e.id === selectedEventId);
    if (!ev) return;
    if (mapRef.current.getZoom() >= 4) {
      mapRef.current.panTo([ev.latitude, ev.longitude], { animate: true, duration: 0.4 });
    }
  }, [selectedEventId, events]);

  return (
    <div className={`relative w-full ${heightClass} rounded-lg overflow-hidden border border-[#1E2C42] bg-[#080D16]`}>
      <div ref={containerRef} className="w-full h-full z-0" />

      {showControls && (
        <>
          {/* Focus switcher top-center-right */}
          {onFocusChange && (
            <div className="absolute top-3 left-14 z-[400] flex items-center gap-1 p-1 rounded-md bg-[#0E1624]/92 border border-[#1E2C42]">
              {(['indonesia', 'global', 'pacific'] as MapFocus[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onFocusChange(mode)}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                    focus === mode
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:text-white hover:bg-[#1A2840]'
                  }`}
                >
                  {mode === 'indonesia' ? 'Indonesia' : mode === 'global' ? 'Global' : 'Pacific Ring'}
                </button>
              ))}
            </div>
          )}

          {/* NOAA TsuCAT-inspired Display Layers control */}
          <div className="absolute top-3 right-3 z-[400]">
            <button
              type="button"
              onClick={() => setLayerMenuOpen((o) => !o)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#0E1624]/92 border border-[#1E2C42] text-slate-200 hover:bg-[#1A2840] transition-colors whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              Layers
            </button>
            {layerMenuOpen && (
              <div className="mt-1.5 w-48 p-2.5 rounded-md bg-[#0E1624]/95 border border-[#253652] space-y-2 text-xs text-slate-200">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showEvents}
                    onChange={(e) => setShowEvents(e.target.checked)}
                    className="accent-blue-500"
                  />
                  Earthquake Epicenters
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPlates}
                    onChange={(e) => setShowPlates(e.target.checked)}
                    className="accent-blue-500"
                  />
                  Plate Boundaries
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showSensors}
                    onChange={(e) => setShowSensors(e.target.checked)}
                    className="accent-blue-500"
                  />
                  IoT Sensor Stations
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showZones}
                    onChange={(e) => setShowZones(e.target.checked)}
                    className="accent-blue-500"
                  />
                  Official Tsunami Zones
                </label>
              </div>
            )}
          </div>

          {/* Veye-inspired compact Legend overlay */}
          <div className="absolute bottom-6 right-3 z-[400] px-3 py-2 rounded-md bg-[#0E1624]/92 border border-[#1E2C42] text-[11px] text-slate-300 space-y-1">
            <div className="font-semibold text-slate-100 mb-1">Legend</div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#B91C1C]" /> M 6.0+
              <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444] ml-1.5" /> M 5.0+
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#F97316]" /> M 4.0–4.9
              <span className="w-2.5 h-2.5 rounded-full bg-[#EAB308] ml-1.5" /> M 3.0–3.9
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]" /> M 2.0–2.9
              <span className="w-2.5 h-2.5 rounded-full bg-[#38BDF8] ml-1.5" /> M &lt; 2.0
            </div>
            <div className="flex items-center gap-3 pt-1 border-t border-[#1E2C42] text-slate-400">
              <span>▽ Sensor</span>
              <span className="text-sky-400">--- Trench</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
