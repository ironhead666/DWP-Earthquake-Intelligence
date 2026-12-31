import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  ExternalLink,
  History,
  MapPin,
  Scale,
  X,
} from 'lucide-react';
import type { AIAnalysisResult, NormalizedEarthquakeEvent, TsunamiSystemStatus } from '../types/seismic';
import {
  formatUtcShort,
  getMagnitudeColor,
  getMagnitudeLabel,
  getTsunamiBadgeStyle,
  haversineKm,
  REFERENCE_CITIES,
} from '../utils/format';

interface EventDetailDrawerProps {
  event: NormalizedEarthquakeEvent | null;
  tsunamiStatus: TsunamiSystemStatus;
  onClose: () => void;
}

export function EventDetailDrawer({ event, tsunamiStatus, onClose }: EventDetailDrawerProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'sources' | 'ai' | 'history'>('overview');
  const [cityIndex, setCityIndex] = useState(0);
  const [aiLanguage, setAiLanguage] = useState<'en' | 'id'>('id');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AIAnalysisResult | null>(null);

  useEffect(() => {
    setAiResult(null);
    setAiError(null);
    setActiveTab('overview');
  }, [event?.id]);

  if (!event) return null;

  const magColor = getMagnitudeColor(event.magnitude);
  const city = REFERENCE_CITIES[cityIndex];
  const distanceToCity = haversineKm(event.latitude, event.longitude, city.lat, city.lon);
  const tsuStyle = getTsunamiBadgeStyle(tsunamiStatus.overallStatus);

  async function runAiAnalysis() {
    if (!event) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch(`/api/v1/earthquakes/${encodeURIComponent(event.id)}/analysis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: aiLanguage }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'AI analysis service unavailable.');
      }
      setAiResult(data.analysis);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI analysis.');
    } finally {
      setAiLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[1200] flex justify-end bg-black/55">
      <div className="w-full max-w-xl bg-[#0E1624] border-l border-[#1E2C42] h-full flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[#1E2C42]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="font-mono font-semibold" style={{ color: magColor }}>
                M {event.magnitude.toFixed(1)} {event.magnitudeType}
              </span>
              <span aria-hidden="true">·</span>
              <span>{getMagnitudeLabel(event.magnitude)}</span>
              <span aria-hidden="true">·</span>
              <span>Source: {event.preferredProvider}</span>
              {event.reconciliation && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-sky-400">Dual-Source Reconciled</span>
                </>
              )}
            </div>
            <h2 className="mt-1 text-lg font-semibold text-slate-100 leading-snug">
              {event.locationText}
            </h2>
            <p className="mt-0.5 text-xs font-mono text-slate-400 tabular-nums">
              {event.originTimeWib} · {formatUtcShort(event.originTimeUtc)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-md text-slate-400 hover:text-white hover:bg-[#1A2840] transition-colors shrink-0"
            aria-label="Close event details"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex items-center gap-1 px-5 py-2 border-b border-[#1E2C42] bg-[#0B121E]">
          {[
            { id: 'overview', label: 'Overview', icon: MapPin },
            { id: 'sources', label: `Sources (${event.sourceObservations.length})`, icon: Scale },
            { id: 'ai', label: 'AI Analysis', icon: BrainCircuit },
            { id: 'history', label: `Revisions (${event.revisionHistory.length})`, icon: History },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#1A2840]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeTab === 'overview' && (
            <>
              {/* Key Parameters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-md border border-[#1E2C42] bg-[#080D16]">
                  <div className="text-[11px] text-slate-400">Magnitude</div>
                  <div className="mt-1 text-xl font-mono font-semibold tabular-nums" style={{ color: magColor }}>
                    {event.magnitude.toFixed(1)}
                  </div>
                </div>
                <div className="p-3 rounded-md border border-[#1E2C42] bg-[#080D16]">
                  <div className="text-[11px] text-slate-400">Depth</div>
                  <div className="mt-1 text-xl font-mono font-semibold text-slate-100 tabular-nums">
                    {event.depthKm.toFixed(1)}
                    <span className="text-xs font-normal text-slate-400 ml-1">km</span>
                  </div>
                </div>
                <div className="p-3 rounded-md border border-[#1E2C42] bg-[#080D16]">
                  <div className="text-[11px] text-slate-400">Latitude</div>
                  <div className="mt-1 text-base font-mono font-semibold text-slate-100 tabular-nums">
                    {event.latitude.toFixed(3)}°
                  </div>
                </div>
                <div className="p-3 rounded-md border border-[#1E2C42] bg-[#080D16]">
                  <div className="text-[11px] text-slate-400">Longitude</div>
                  <div className="mt-1 text-base font-mono font-semibold text-slate-100 tabular-nums">
                    {event.longitude.toFixed(3)}°
                  </div>
                </div>
              </div>

              {/* Independent Official Tsunami Status Notice */}
              <div className={`p-3.5 rounded-md border ${tsuStyle.border} ${tsuStyle.bg}`}>
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <AlertTriangle className={`w-4 h-4 shrink-0 ${tsuStyle.text}`} />
                  <span className={tsuStyle.text}>Official Tsunami Status: {tsuStyle.label}</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                  {tsunamiStatus.dataSourceNotice}
                  {event.tsunamiPotentialLabel && (
                    <span className="block mt-1 text-slate-200">
                      Raw BMKG feed wording: <strong>{event.tsunamiPotentialLabel}</strong>
                    </span>
                  )}
                </p>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Missing data must never be treated as safe. Official warnings come solely from BMKG InaTEWS.
                </p>
              </div>

              {/* Distance Calculator */}
              <div className="p-4 rounded-md border border-[#1E2C42] bg-[#080D16]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-200">Epicenter Distance Calculator</h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Great-circle distance (Haversine) to reference city
                    </p>
                  </div>
                  <select
                    value={cityIndex}
                    onChange={(e) => setCityIndex(Number(e.target.value))}
                    className="bg-[#0E1624] border border-[#253652] rounded px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    {REFERENCE_CITIES.map((c, idx) => (
                      <option key={c.name} value={idx}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-2xl font-mono font-semibold text-sky-400 tabular-nums">
                    {distanceToCity.toLocaleString()}
                  </span>
                  <span className="text-xs text-slate-400">km from {city.name}</span>
                </div>
              </div>

              {/* Felt Reports */}
              <div className="p-4 rounded-md border border-[#1E2C42] bg-[#080D16]">
                <h3 className="text-xs font-semibold text-slate-200">Felt Reports &amp; Intensity</h3>
                <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                  {event.feltReport || 'No felt reports published by reporting agencies for this event.'}
                </p>
                {event.mmi != null && (
                  <p className="mt-1 text-xs font-mono text-amber-300">
                    Reported instrumental MMI: {event.mmi.toFixed(1)}
                  </p>
                )}
              </div>

              {/* BMKG Shakemap Viewer */}
              {event.shakemapUrl && (
                <div className="p-4 rounded-md border border-[#1E2C42] bg-[#080D16]">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs font-semibold text-slate-200">BMKG Official Shakemap</h3>
                    <a
                      href={event.shakemapUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 text-[11px] text-sky-400 hover:underline"
                    >
                      Open Source <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <img
                    src={event.shakemapUrl}
                    alt={`BMKG Shakemap for ${event.locationText}`}
                    referrerPolicy="no-referrer"
                    className="w-full rounded border border-[#1E2C42] bg-[#0E1624]"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                </div>
              )}
            </>
          )}

          {activeTab === 'sources' && (
            <div className="space-y-4">
              {event.reconciliation && (
                <div className="p-3.5 rounded-md border border-sky-500/40 bg-sky-950/30 text-xs text-sky-100">
                  <div className="font-semibold">Cross-Provider Reconciliation Match</div>
                  <div className="mt-1 font-mono text-[11px] text-sky-200/90 tabular-nums">
                    Δt = {event.reconciliation.timeDeltaSeconds}s · Δdist ={' '}
                    {event.reconciliation.distanceDeltaKm} km · ΔM ={' '}
                    {event.reconciliation.magnitudeDelta.toFixed(2)} · Preferred:{' '}
                    {event.reconciliation.preferredProvider}
                  </div>
                </div>
              )}
              <p className="text-xs text-slate-400">
                Original provider records are preserved independently and never overwritten during reconciliation.
              </p>
              {event.sourceObservations.map((obs) => (
                <div
                  key={obs.id}
                  className="p-4 rounded-md border border-[#1E2C42] bg-[#080D16] space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-100">
                      {obs.provider} · <span className="font-mono text-slate-400">{obs.providerEventId}</span>
                    </span>
                    {obs.sourceUrl && (
                      <a
                        href={obs.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 text-[11px] text-sky-400 hover:underline"
                      >
                        Verify <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums pt-1">
                    <div>
                      <span className="text-slate-500 block text-[10px]">MAG</span>
                      <span className="text-slate-100">
                        {obs.magnitude.toFixed(2)} {obs.magnitudeType}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">DEPTH</span>
                      <span className="text-slate-100">{obs.depthKm.toFixed(1)} km</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">COORDS</span>
                      <span className="text-slate-100">
                        {obs.latitude.toFixed(2)}, {obs.longitude.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-400 pt-1">
                    Received: {formatUtcShort(obs.firstReceivedAt)}
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'ai' && (
            <div className="space-y-4">
              <div className="p-4 rounded-md border border-[#1E2C42] bg-[#080D16] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Gemini Structured Event Analysis
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Strictly grounded on verified provider data · Never issues tsunami warnings
                    </p>
                  </div>
                  <div className="flex items-center gap-1 p-0.5 rounded bg-[#0E1624] border border-[#1E2C42]">
                    {(['id', 'en'] as const).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => setAiLanguage(lang)}
                        className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
                          aiLanguage === lang ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {lang.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={runAiAnalysis}
                  disabled={aiLoading}
                  className="w-full py-2 px-4 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-semibold text-white transition-colors"
                >
                  {aiLoading
                    ? 'Generating structured report...'
                    : aiLanguage === 'id'
                      ? 'Analyze Event (Bahasa Indonesia)'
                      : 'Analyze Event (English)'}
                </button>
              </div>

              {aiError && (
                <div className="p-3.5 rounded-md border border-amber-500/50 bg-amber-950/40 text-xs text-amber-200 leading-relaxed">
                  {aiError}
                </div>
              )}

              {aiResult && (
                <div className="space-y-4 text-xs leading-relaxed">
                  <div className="p-4 rounded-md border border-[#1E2C42] bg-[#080D16] space-y-2">
                    <div className="text-[11px] font-mono text-slate-400">
                      Model: {aiResult.model} · Generated {formatUtcShort(aiResult.generatedAtUtc)}
                    </div>
                    <h4 className="text-sm font-semibold text-slate-100">Summary</h4>
                    <p className="text-slate-200">{aiResult.summary}</p>
                  </div>

                  <div className="p-4 rounded-md border border-[#1E2C42] bg-[#080D16] space-y-2">
                    <h4 className="font-semibold text-slate-100">Verified Event Facts</h4>
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {aiResult.event_facts.map((fact, idx) => (
                        <li key={idx}>{fact}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-4 rounded-md border border-[#1E2C42] bg-[#080D16] space-y-2">
                    <h4 className="font-semibold text-slate-100">Historical Context &amp; Potential Impact</h4>
                    <p className="text-slate-300">{aiResult.historical_context}</p>
                    <p className="text-slate-300 pt-1">{aiResult.potential_impact}</p>
                  </div>

                  <div className="p-4 rounded-md border border-amber-500/40 bg-amber-950/25 space-y-1.5">
                    <h4 className="font-semibold text-amber-200">Official Tsunami Status (Non-AI)</h4>
                    <p className="text-amber-100/90">{aiResult.official_tsunami_status}</p>
                  </div>

                  <div className="p-4 rounded-md border border-[#1E2C42] bg-[#080D16] space-y-2">
                    <h4 className="font-semibold text-slate-100">Data Limitations</h4>
                    <ul className="list-disc pl-4 space-y-1 text-slate-400">
                      {aiResult.data_limitations.map((lim, idx) => (
                        <li key={idx}>{lim}</li>
                      ))}
                    </ul>
                    <h4 className="font-semibold text-slate-100 pt-2">Safety Recommendations</h4>
                    <ul className="list-disc pl-4 space-y-1 text-slate-300">
                      {aiResult.safety_recommendations.map((rec, idx) => (
                        <li key={idx}>{rec}</li>
                      ))}
                    </ul>
                    <div className="pt-2 border-t border-[#1E2C42] text-[11px] text-slate-400">
                      Sources: {aiResult.source_references.join(' · ')}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'history' && (
            <div className="space-y-3">
              {event.revisionHistory.map((rev) => (
                <div
                  key={rev.id}
                  className="p-3.5 rounded-md border border-[#1E2C42] bg-[#080D16] text-xs"
                >
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="font-mono font-semibold text-sky-400">
                      Revision #{rev.revisionNumber} · {rev.provider}
                    </span>
                    <span className="font-mono text-[11px]">{formatUtcShort(rev.recordedAt)}</span>
                  </div>
                  <p className="mt-1.5 text-slate-200">{rev.changeSummary}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
