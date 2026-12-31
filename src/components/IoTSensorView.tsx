import { useState, type FormEvent } from 'react';
import { Battery, Plus, Radio, Send, Signal, X } from 'lucide-react';
import type { SeismicSensor, SensorCategory } from '../types/seismic';
import { SeismicMap } from './SeismicMap';
import { WaveformCanvas } from './WaveformCanvas';
import { formatRelativeTime } from '../utils/format';
import { useAuth } from '../hooks/useAuth';

interface IoTSensorViewProps {
  sensors: SeismicSensor[];
  onRefresh: () => Promise<void>;
  onOpenAuth: () => void;
}

const CATEGORY_LABELS: Record<SensorCategory, string> = {
  professional_seismic: 'Professional Seismic',
  accelerometer_station: 'Accelerometer Station',
  raspberry_pi_experimental: 'Raspberry Pi (Exp.)',
  esp32_sensor_node: 'ESP32 Sensor Node',
  external_authorized: 'External Authorized',
};

export function IoTSensorView({ sensors, onRefresh, onOpenAuth }: IoTSensorViewProps) {
  const { isOperator, authFetch } = useAuth();
  const [selectedId, setSelectedId] = useState<string>(sensors[0]?.id || '');
  const [showRegister, setShowRegister] = useState(false);
  const [issuedToken, setIssuedToken] = useState<{ stationCode: string; token: string } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [sendingTelemetry, setSendingTelemetry] = useState(false);

  const [stationCode, setStationCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<SensorCategory>('raspberry_pi_experimental');
  const [lat, setLat] = useState('-7.7956');
  const [lon, setLon] = useState('110.3695');
  const [region, setRegion] = useState('DI Yogyakarta');
  const [hz, setHz] = useState('100');

  const onlineCount = sensors.filter((s) => s.status === 'online').length;
  const degradedCount = sensors.filter((s) => s.status === 'degraded').length;
  const offlineCount = sensors.filter((s) => s.status === 'offline').length;
  const selectedSensor = sensors.find((s) => s.id === selectedId) || sensors[0] || null;

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await authFetch('/api/v1/sensors', {
        method: 'POST',
        body: JSON.stringify({
          stationCode,
          name,
          category,
          latitude: Number(lat),
          longitude: Number(lon),
          elevationM: 25,
          provinceOrRegion: region,
          samplingFrequencyHz: Number(hz),
          firmwareVersion: '1.0.0',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed');
      setIssuedToken({ stationCode: data.sensor.stationCode, token: data.deviceToken });
      setSelectedId(data.sensor.id);
      setShowRegister(false);
      setStationCode('');
      setName('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register sensor');
    }
  }

  async function sendTestReading(sensor: SeismicSensor) {
    setSendingTelemetry(true);
    setError(null);
    const makeSample = (phase: number, peak: number) =>
      Array.from({ length: 48 }, (_, i) => {
        const envelope = Math.exp(-Math.pow((i - 22) / 7, 2));
        return Number(((Math.sin(i * 1.4 + phase) * peak * envelope) + (Math.cos(i * 0.6) * 0.004)).toFixed(4));
      });
    try {
      const res = await authFetch(`/api/v1/sensors/${encodeURIComponent(sensor.id)}/telemetry`, {
        method: 'POST',
        body: JSON.stringify({
          pgaMs2: Number((0.025 + Math.random() * 0.04).toFixed(4)),
          pgvCms: Number((0.18 + Math.random() * 0.12).toFixed(4)),
          channelZ: makeSample(0.2, 0.085),
          channelN: makeSample(1.1, 0.062),
          channelE: makeSample(2.2, 0.058),
          signalQualityPct: Math.floor(88 + Math.random() * 11),
          batteryPct: sensor.batteryPct ?? 95,
          temperatureC: 26.8,
          nonce: `ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Telemetry ingestion rejected');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send telemetry');
    } finally {
      setSendingTelemetry(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">IoT Seismic Sensor Center</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Reference stations clearly tagged as lab/experimental nodes · Experimental IoT is never treated as certified warning infrastructure
          </p>
        </div>
        {isOperator ? (
          <button
            type="button"
            onClick={() => setShowRegister((v) => !v)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Register Sensor
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-3.5 py-2 rounded-md border border-[#253652] hover:bg-[#1A2840] text-xs font-medium text-slate-200 whitespace-nowrap"
          >
            Sign In to Register / Ingest
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Registered', value: sensors.length, color: 'text-slate-100' },
          { label: 'Online', value: onlineCount, color: 'text-emerald-400' },
          { label: 'Degraded', value: degradedCount, color: 'text-amber-400' },
          { label: 'Offline', value: offlineCount, color: 'text-slate-400' },
        ].map((kpi) => (
          <div key={kpi.label} className="p-4 rounded-lg border border-[#1E2C42] bg-[#0E1624]">
            <div className="text-xs text-slate-400">{kpi.label}</div>
            <div className={`mt-1 text-2xl font-mono font-semibold tabular-nums ${kpi.color}`}>
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {error && (
        <div className="p-3 rounded-md border border-red-500/50 bg-red-950/40 text-xs text-red-200">
          {error}
        </div>
      )}

      {issuedToken && (
        <div className="p-4 rounded-lg border border-emerald-500/50 bg-emerald-950/35 flex items-start justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div className="font-semibold text-emerald-200">
              One-Time Device Token Issued for {issuedToken.stationCode}
            </div>
            <p className="text-emerald-100/80">
              Store this token securely on your device and pass it in the <code className="font-mono">X-Device-Token</code> header. It will not be displayed again.
            </p>
            <div className="font-mono text-white bg-[#080D16] border border-emerald-500/30 rounded px-3 py-1.5 select-all break-all">
              {issuedToken.token}
            </div>
          </div>
          <button type="button" onClick={() => setIssuedToken(null)} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showRegister && isOperator && (
        <form
          onSubmit={handleRegister}
          className="rounded-lg border border-[#1E2C42] bg-[#0E1624] p-5 space-y-4 text-xs"
        >
          <h2 className="text-sm font-semibold text-slate-100">Register New Seismic Station</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              required
              placeholder="Station Code (e.g. DWP-JOG-07)"
              value={stationCode}
              onChange={(e) => setStationCode(e.target.value)}
              className="px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100 font-mono"
            />
            <input
              required
              placeholder="Station Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as SensorCategory)}
              className="px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
            >
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Latitude"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              className="px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100 font-mono"
            />
            <input
              required
              placeholder="Longitude"
              value={lon}
              onChange={(e) => setLon(e.target.value)}
              className="px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100 font-mono"
            />
            <input
              required
              placeholder="Province / Region"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
            />
            <input
              required
              placeholder="Sampling Rate (Hz)"
              value={hz}
              onChange={(e) => setHz(e.target.value)}
              className="px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100 font-mono"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold"
            >
              Create Station &amp; Generate Token
            </button>
          </div>
        </form>
      )}

      {/* Map + Station List */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-7 flex flex-col gap-4">
          <SeismicMap
            events={[]}
            sensors={sensors}
            focus="indonesia"
            heightClass="h-[340px]"
            showSensorsDefault
            showControls={false}
          />
          {selectedSensor && (
            <WaveformCanvas
              stationCode={selectedSensor.stationCode}
              channelZ={selectedSensor.latestReading?.channelZ || []}
              channelN={selectedSensor.latestReading?.channelN || []}
              channelE={selectedSensor.latestReading?.channelE || []}
            />
          )}
        </div>

        <div className="xl:col-span-5 rounded-lg border border-[#1E2C42] bg-[#0E1624] flex flex-col">
          <div className="px-4 py-3 border-b border-[#1E2C42] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Registered Stations</h2>
            <span className="text-[11px] text-slate-400">Select to inspect waveform</span>
          </div>
          <div className="divide-y divide-[#1E2C42] overflow-y-auto max-h-[340px]">
            {sensors.map((s) => {
              const isSelected = selectedSensor?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    isSelected ? 'bg-[#131E30]' : 'hover:bg-[#111A2B]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Radio
                        className={`w-3.5 h-3.5 shrink-0 ${
                          s.status === 'online'
                            ? 'text-emerald-400'
                            : s.status === 'degraded'
                              ? 'text-amber-400'
                              : 'text-slate-500'
                        }`}
                      />
                      <span className="font-mono text-xs font-semibold text-slate-100 truncate">
                        {s.stationCode}
                      </span>
                      <span className="text-[11px] text-slate-400 truncate">
                        {s.status.toUpperCase()}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap">
                      {s.lastCommunicationUtc ? formatRelativeTime(s.lastCommunicationUtc) : 'Never'}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-300">{s.name}</div>
                  <div className="mt-1.5 flex items-center gap-3 text-[11px] font-mono text-slate-400">
                    <span>{CATEGORY_LABELS[s.category]}</span>
                    {s.isSimulatedReference && <span className="text-amber-400/90">Ref. Lab Node</span>}
                    <span className="inline-flex items-center gap-1 ml-auto">
                      <Signal className="w-3 h-3" /> {s.signalQualityPct}%
                    </span>
                    {s.batteryPct != null && (
                      <span className="inline-flex items-center gap-1">
                        <Battery className="w-3 h-3" /> {s.batteryPct}%
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {selectedSensor && (
            <div className="p-4 border-t border-[#1E2C42] bg-[#0B121E] space-y-2.5 text-xs mt-auto">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200">MQTT Topic Configuration</span>
                {isOperator && (
                  <button
                    type="button"
                    disabled={sendingTelemetry}
                    onClick={() => sendTestReading(selectedSensor)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-[11px] font-medium text-white"
                  >
                    <Send className="w-3 h-3" />
                    {sendingTelemetry ? 'Sending...' : 'Send Test Telemetry'}
                  </button>
                )}
              </div>
              <div className="font-mono text-[11px] text-slate-400 space-y-1">
                <div>{selectedSensor.mqttTopics.telemetry}</div>
                <div>{selectedSensor.mqttTopics.waveform}</div>
                <div>{selectedSensor.mqttTopics.status}</div>
              </div>
              <div className="pt-1 flex justify-between font-mono text-[11px] text-slate-400">
                <span>Firmware {selectedSensor.firmwareVersion}</span>
                <span>{selectedSensor.samplingFrequencyHz} Hz · {selectedSensor.elevationM} m</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
