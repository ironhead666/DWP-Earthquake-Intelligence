import { useState } from 'react';
import { Database, Layers, Server, Shield } from 'lucide-react';
import type { ProviderHealthRecord, SystemSettingsState } from '../types/seismic';

interface ArchitectureViewProps {
  providers: ProviderHealthRecord[];
  eventCount: number;
  sensorCount: number;
  settings: SystemSettingsState | null;
}

interface ArchNodeInfo {
  id: string;
  title: string;
  tier: string;
  description: string;
  details: string[];
}

const ARCH_NODES: Record<string, ArchNodeInfo> = {
  bmkg: {
    id: 'bmkg',
    title: 'BMKG Earthquake Data',
    tier: 'Ingestion Source',
    description: 'Official Indonesian meteorological & geophysical public earthquake endpoints (autogempa, gempaterkini, gempadirasakan).',
    details: [
      'Rate limit respect: conservative polling ≤ 60 req/min/IP',
      'Preserves raw JSON payloads, Shakemap URLs, and WIB/UTC timestamps',
      'Fallback adapter interface ready for /publik/gempa endpoints',
    ],
  },
  inatews: {
    id: 'inatews',
    title: 'BMKG InaTEWS',
    tier: 'Tsunami Authority',
    description: 'Official Indonesia Tsunami Early Warning System adapter separated from standard earthquake feeds.',
    details: [
      'No scraping of undocumented endpoints — requires authorized interface',
      'Supports verified manual bulletin entry by authorized admins',
      'Displays DATA_UNAVAILABLE when unverified (missing data ≠ safe)',
    ],
  },
  usgs: {
    id: 'usgs',
    title: 'USGS Earthquake API',
    tier: 'Global Ingestion Source',
    description: 'GeoJSON summary feeds for routine global monitoring plus FDSN Event Web Service query foundation.',
    details: [
      'Monitors M2.5–M9+ global seismic events with ID preservation',
      'Captures felt counts (DYFI), CDI, and instrumental MMI metadata',
      'Cross-reconciled against BMKG observations within 120s / 150 km',
    ],
  },
  iot: {
    id: 'iot',
    title: 'IoT Seismic Sensors',
    tier: 'Edge Instrumentation',
    description: 'Professional seismic stations, accelerometers, Raspberry Pi, and ESP32 nodes sending 3-axis Z/N/E telemetry.',
    details: [
      'Experimental IoT nodes strictly segregated from certified warning stations',
      'Per-device SHA-256 hashed credentials & replay nonce validation',
      'Topics: dwp/sensors/{station_id}/telemetry | waveform | status',
    ],
  },
  mqtt: {
    id: 'mqtt',
    title: 'MQTT / HTTPS Gateway',
    tier: 'Device Transport',
    description: 'TLS-secured ingestion gateway terminating MQTT and HTTPS REST telemetry payloads.',
    details: [
      'Strict Zod schema validation and payload size enforcement',
      'Rate limiting and timestamp skew validation per station',
      'Active REST endpoint: POST /api/v1/sensors/{id}/telemetry',
    ],
  },
  integration: {
    id: 'integration',
    title: 'Data Integration Layer',
    tier: 'Adapter Orchestration',
    description: 'Unified connector layer normalizing coordinates, depths, magnitudes, and timezones across external agencies.',
    details: [
      'Provider health checks, latency tracking, and retry policies',
      'Never silently overwrites original agency measurements',
      'Logs sync metrics into provider_sync_logs',
    ],
  },
  backend: {
    id: 'backend',
    title: 'Backend API (FastAPI Spec / Express Runtime)',
    tier: 'Modular Monolith Core',
    description: '12 modular services: Auth, Users, Earthquakes, BMKG, USGS, Sensors, Tsunami, Geo, Notifications, Audit, AI, Settings.',
    details: [
      'Prefix: /api/v1/* with OpenAPI contract in /docs',
      'RBAC: super_admin, admin, operator, analyst, viewer',
      'In-memory Bearer JWT access tokens + rotating refresh tokens',
    ],
  },
  engine: {
    id: 'engine',
    title: 'Event Processing Engine',
    tier: 'Normalization & Reconciliation',
    description: 'Handles exact provider ID deduplication, time-window/Haversine candidate matching, and revision tracking.',
    details: [
      'Configurable window (120s) and radius (150 km) parameters',
      'Tracks ΔM, Δt, and Δdistance discrepancies between BMKG & USGS',
      'Maintains immutable event revision history',
    ],
  },
  postgres: {
    id: 'postgres',
    title: 'PostgreSQL + PostGIS',
    tier: 'Spatial Persistence (34 Tables)',
    description: 'Primary relational and geospatial database using SRID 4326 geography points, GIST indexes, and partitioned sensor readings.',
    details: [
      'Complete SQL migration blueprint: /backend/migrations/001_to_007_postgis_schema.sql',
      'Stores object-storage URIs for large MiniSEED waveforms (no raw blobs in PG)',
      'UUID primary keys and UTC TIMESTAMPTZ across all tables',
    ],
  },
  redis: {
    id: 'redis',
    title: 'Redis Cache & Pub/Sub',
    tier: 'Low-Latency Distribution',
    description: 'Caches latest feeds, enforces distributed API rate limits, coordinates Celery jobs, and fans out WebSocket events.',
    details: [
      'Channels: earthquakes, tsunami, sensors, notifications',
      'Protects BMKG upstream from duplicate polling spikes',
      'Ready for horizontal API worker scaling via Docker Compose',
    ],
  },
  gemini: {
    id: 'gemini',
    title: 'Gemini AI Analysis',
    tier: 'AI Intelligence Foundation',
    description: 'Server-side @google/genai Interactions API (gemini-helium) producing bilingual structured JSON seismic briefings.',
    details: [
      'Strictly grounded on verified event facts and official InaTEWS status',
      'Hard guardrail: cannot predict earthquakes or issue/cancel tsunami warnings',
      'Core monitoring continues uninterrupted if AI key is unset or unavailable',
    ],
  },
  ws: {
    id: 'ws',
    title: 'WebSocket Hub',
    tier: 'Real-Time Streaming',
    description: 'Full-duplex event distribution over /ws/v1/earthquakes, /tsunami, /sensors, and /notifications.',
    details: [
      'Heartbeat ping/pong and exponential reconnect backoff on client',
      'Broadcasts earthquake.updated, tsunami.warning.issued, sensor.telemetry.received',
    ],
  },
  notif: {
    id: 'notif',
    title: 'Notification Engine',
    tier: 'Multi-Channel Dispatch',
    description: 'Deduplicated delivery pipeline for In-App, Web Push, Mobile Push, and Email foundations.',
    details: [
      'Official tsunami warnings bypass ordinary user magnitude filters',
      'Persists delivery logs and status per channel without claiming guaranteed delivery',
    ],
  },
  web: {
    id: 'web',
    title: 'React Web Dashboard',
    tier: 'Presentation Layer',
    description: 'Responsive enterprise command dashboard built with React 19, TypeScript, Tailwind CSS v4, Leaflet GIS, and Recharts.',
    details: [
      'Indonesia & Global interactive map with tectonic trenches and sensor markers',
      'Rotatable 3D subsurface hypocenter model and 3-axis waveform monitor',
    ],
  },
  mobile: {
    id: 'mobile',
    title: 'React Native Mobile',
    tier: 'Companion Client Blueprint',
    description: 'Expo + TypeScript architecture consuming the exact /api/v1 and /ws/v1 contracts with push & offline caching.',
    details: [
      'Location permission flow for epicenter distance proximity alerts',
      'Secure token storage and cached latest verified bulletins',
    ],
  },
};

export function ArchitectureView({ providers, eventCount, sensorCount, settings }: ArchitectureViewProps) {
  const [selectedId, setSelectedId] = useState<string>('engine');
  const [docTab, setDocTab] = useState<'diagram' | 'erd' | 'migrations'>('diagram');
  const selected = ARCH_NODES[selectedId];

  const getNodeAccent = (id: string) => {
    const isActive = selectedId === id;
    return isActive
      ? 'fill-[#16345C] stroke-[#38BDF8] stroke-[2]'
      : 'fill-[#0D2744] stroke-[#254E7C] stroke-[1.2] hover:fill-[#13355B]';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">System Architecture &amp; Technical Blueprints</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Interactive reference matching DWP Earthquake Intelligence Phase 1 modular monolith design
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-md bg-[#0E1624] border border-[#1E2C42]">
          {[
            { id: 'diagram', label: 'Architecture Flow', icon: Layers },
            { id: 'erd', label: '34-Table ERD', icon: Database },
            { id: 'migrations', label: 'SQL Migrations', icon: Server },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setDocTab(t.id as typeof docTab)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  docTab === t.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {docTab === 'diagram' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Interactive SVG mirroring user's exact Arsitektur System diagram */}
          <div className="xl:col-span-8 rounded-lg border border-[#1E2C42] bg-[#0B111C] p-4 overflow-x-auto">
            <svg viewBox="0 0 820 650" className="w-full min-w-[680px] h-auto select-none">
              <defs>
                <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#64748B" />
                </marker>
              </defs>

              {/* Connectors */}
              <g fill="none" stroke="#64748B" strokeWidth="1.25" markerEnd="url(#arrow)">
                {/* IoT -> MQTT */}
                <path d="M 705 68 L 705 112" />
                {/* Top 4 -> Data Integration Layer */}
                <path d="M 105 156 L 105 182 L 265 182 L 265 204" />
                <path d="M 295 156 L 295 204" />
                <path d="M 485 156 L 485 182 L 325 182 L 325 204" />
                <path d="M 705 156 L 705 188 L 355 188 L 355 204" />
                {/* Integration -> Backend */}
                <path d="M 310 248 L 310 278" />
                {/* Backend -> Event Processing Engine */}
                <path d="M 285 322 L 285 352" />
                {/* Backend -> Notification Engine */}
                <path d="M 365 322 L 365 338 L 620 338 L 620 492" />
                {/* Event Engine -> Postgres */}
                <path d="M 245 396 L 245 432" />
                {/* Event Engine -> Redis */}
                <path d="M 345 396 L 345 415 L 435 415 L 435 432" />
                {/* Postgres -> Gemini */}
                <path d="M 245 478 L 245 502" />
                {/* Redis -> WebSocket */}
                <path d="M 435 478 L 435 502" />
                {/* WebSocket -> Web & Mobile */}
                <path d="M 415 546 L 415 588" />
                <path d="M 455 546 L 455 568 L 615 568 L 615 588" />
                {/* Notification -> Web & Mobile */}
                <path d="M 605 538 L 605 562 L 450 562 L 450 588" />
                <path d="M 645 538 L 645 588" />
              </g>

              {/* Helper to render interactive rect node */}
              {[
                { id: 'iot', x: 615, y: 24, w: 180, h: 44, label: 'IoT Seismic Sensors' },
                { id: 'bmkg', x: 20, y: 112, w: 170, h: 44, label: 'BMKG Earthquake Data' },
                { id: 'inatews', x: 210, y: 112, w: 170, h: 44, label: 'BMKG InaTEWS' },
                { id: 'usgs', x: 400, y: 112, w: 170, h: 44, label: 'USGS Earthquake API' },
                { id: 'mqtt', x: 615, y: 112, w: 180, h: 44, label: 'MQTT / HTTPS Gateway' },
                { id: 'integration', x: 215, y: 204, w: 190, h: 44, label: 'Data Integration Layer' },
                { id: 'backend', x: 225, y: 278, w: 170, h: 44, label: 'FastAPI / Express API' },
                { id: 'engine', x: 200, y: 352, w: 200, h: 44, label: 'Event Processing Engine' },
                { id: 'gemini', x: 160, y: 502, w: 170, h: 44, label: 'Gemini AI Analysis' },
                { id: 'ws', x: 365, y: 502, w: 140, h: 44, label: 'WebSocket' },
                { id: 'notif', x: 540, y: 494, w: 160, h: 44, label: 'Notification Engine' },
                { id: 'web', x: 340, y: 588, w: 180, h: 44, label: 'React Web Dashboard' },
                { id: 'mobile', x: 550, y: 588, w: 180, h: 44, label: 'React Native Mobile' },
              ].map((n) => (
                <g
                  key={n.id}
                  className="cursor-pointer transition-colors"
                  onClick={() => setSelectedId(n.id)}
                >
                  <rect
                    x={n.x}
                    y={n.y}
                    width={n.w}
                    height={n.h}
                    rx={8}
                    className={getNodeAccent(n.id)}
                  />
                  <text
                    x={n.x + n.w / 2}
                    y={n.y + n.h / 2 + 4}
                    textAnchor="middle"
                    className="fill-slate-100 text-[12px] font-medium pointer-events-none"
                  >
                    {n.label}
                  </text>
                </g>
              ))}

              {/* Cylinder: PostgreSQL + PostGIS */}
              <g className="cursor-pointer" onClick={() => setSelectedId('postgres')}>
                <path
                  d="M 175 438 C 175 430 315 430 315 438 L 315 470 C 315 478 175 478 175 470 Z"
                  className={getNodeAccent('postgres')}
                />
                <ellipse
                  cx="245"
                  cy="438"
                  rx="70"
                  ry="6"
                  className={getNodeAccent('postgres')}
                />
                <text
                  x="245"
                  y="461"
                  textAnchor="middle"
                  className="fill-slate-100 text-[11px] font-medium pointer-events-none"
                >
                  PostgreSQL + PostGIS
                </text>
              </g>

              {/* Cylinder: Redis */}
              <g className="cursor-pointer" onClick={() => setSelectedId('redis')}>
                <path
                  d="M 395 438 C 395 431 475 431 475 438 L 475 470 C 475 477 395 477 395 470 Z"
                  className={getNodeAccent('redis')}
                />
                <ellipse
                  cx="435"
                  cy="438"
                  rx="40"
                  ry="5"
                  className={getNodeAccent('redis')}
                />
                <text
                  x="435"
                  y="461"
                  textAnchor="middle"
                  className="fill-slate-100 text-[11px] font-medium pointer-events-none"
                >
                  Redis
                </text>
              </g>
            </svg>
          </div>

          {/* Node Inspector */}
          <div className="xl:col-span-4 rounded-lg border border-[#1E2C42] bg-[#0E1624] p-5 space-y-4">
            <div>
              <div className="text-[11px] font-mono text-sky-400">{selected.tier}</div>
              <h2 className="mt-1 text-lg font-semibold text-slate-100">{selected.title}</h2>
              <p className="mt-2 text-xs text-slate-300 leading-relaxed">{selected.description}</p>
            </div>
            <ul className="space-y-2 border-t border-[#1E2C42] pt-3 text-xs text-slate-300">
              {selected.details.map((d, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <Shield className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                  <span>{d}</span>
                </li>
              ))}
            </ul>

            <div className="border-t border-[#1E2C42] pt-4 space-y-2 text-xs">
              <div className="font-semibold text-slate-200">Live Runtime Telemetry</div>
              <div className="flex justify-between font-mono text-slate-400">
                <span>Events Normalized</span>
                <span className="text-slate-100 tabular-nums">{eventCount}</span>
              </div>
              <div className="flex justify-between font-mono text-slate-400">
                <span>Registered Sensors</span>
                <span className="text-slate-100 tabular-nums">{sensorCount}</span>
              </div>
              <div className="flex justify-between font-mono text-slate-400">
                <span>Gemini AI Status</span>
                <span className={settings?.geminiConfigured ? 'text-emerald-400' : 'text-amber-400'}>
                  {settings?.geminiConfigured ? 'Configured' : 'Key Required'}
                </span>
              </div>
              {providers.map((p) => (
                <div key={p.provider} className="flex justify-between font-mono text-slate-400">
                  <span>{p.provider}</span>
                  <span
                    className={
                      p.status === 'healthy'
                        ? 'text-emerald-400'
                        : p.status === 'manual_only'
                          ? 'text-amber-400'
                          : 'text-orange-400'
                    }
                  >
                    {p.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {docTab === 'erd' && (
        <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] p-5 space-y-4">
          <p className="text-xs text-slate-300">
            Complete 34-table schema documented in <code className="font-mono text-sky-400">/docs/architecture/SYSTEM_ARCHITECTURE.md</code> using UUID primary keys, UTC timestamps, and PostGIS SRID 4326 spatial columns.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {[
              { group: 'Identity & Access (8)', tables: ['users', 'roles', 'permissions', 'user_roles', 'role_permissions', 'refresh_tokens', 'user_locations', 'notification_preferences'] },
              { group: 'Earthquake Management (7)', tables: ['earthquake_events', 'earthquake_source_observations', 'earthquake_event_updates', 'earthquake_sources', 'earthquake_products', 'earthquake_felt_reports', 'earthquake_analysis'] },
              { group: 'Tsunami Management (6)', tables: ['tsunami_warning_events', 'tsunami_warning_updates', 'tsunami_affected_zones', 'tsunami_wave_predictions', 'tsunami_observations', 'tsunami_evacuation_zones'] },
              { group: 'IoT Seismic Sensors (6)', tables: ['seismic_sensors', 'sensor_credentials', 'sensor_readings (partitioned)', 'sensor_waveform_metadata', 'sensor_health_logs', 'sensor_calibration_records'] },
              { group: 'Infrastructure & Logs (7)', tables: ['geographic_regions', 'notifications', 'notification_delivery_logs', 'provider_sync_logs', 'api_integration_logs', 'audit_logs', 'system_settings'] },
            ].map((g) => (
              <div key={g.group} className="p-4 rounded-md border border-[#1E2C42] bg-[#080D16] space-y-2">
                <div className="font-semibold text-sky-400">{g.group}</div>
                <ul className="space-y-1 font-mono text-[11px] text-slate-300">
                  {g.tables.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {docTab === 'migrations' && (
        <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-slate-100">Sequential PostgreSQL + PostGIS Migrations (001–007)</h2>
            <span className="font-mono text-slate-400">/backend/migrations/001_to_007_postgis_schema.sql</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[
              { id: '001', title: 'Extensions & Schema', desc: 'uuid-ossp, pgcrypto, PostGIS SRID 4326, dwp_core schema' },
              { id: '002', title: 'Users, RBAC & Tokens', desc: 'users, roles, permissions, refresh_tokens, user_locations' },
              { id: '003', title: 'Earthquake Core', desc: 'earthquake_sources, events, observations (raw JSONB), updates' },
              { id: '004', title: 'Tsunami Bulletins', desc: 'tsunami_warning_events, affected_zones, evacuation_zones' },
              { id: '005', title: 'IoT Sensors & Readings', desc: 'seismic_sensors, credentials, range-partitioned readings' },
              { id: '006', title: 'Notifications & Audit', desc: 'notifications, delivery logs, sync logs, audit_logs, settings' },
              { id: '007', title: 'Spatial & Perf Indexes', desc: 'GIST indexes on geom/boundary, descending time/magnitude indexes' },
            ].map((m) => (
              <div key={m.id} className="p-3.5 rounded-md border border-[#1E2C42] bg-[#080D16]">
                <div className="font-mono text-sky-400 font-semibold">Migration {m.id} · {m.title}</div>
                <p className="text-slate-400 mt-1">{m.desc}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
