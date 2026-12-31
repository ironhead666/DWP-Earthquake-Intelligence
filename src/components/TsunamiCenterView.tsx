import { useState, type FormEvent } from 'react';
import { AlertTriangle, ExternalLink, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { TsunamiStatusCode, TsunamiSystemStatus } from '../types/seismic';
import { formatUtcShort, getTsunamiBadgeStyle } from '../utils/format';
import { useAuth } from '../hooks/useAuth';

interface TsunamiCenterViewProps {
  tsunamiStatus: TsunamiSystemStatus;
  onRefresh: () => Promise<void>;
  onOpenAuth: () => void;
}

export function TsunamiCenterView({
  tsunamiStatus,
  onRefresh,
  onOpenAuth,
}: TsunamiCenterViewProps) {
  const { isOperator, authFetch } = useAuth();
  const [formOpen, setFormOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bulletinId, setBulletinId] = useState('');
  const [authority, setAuthority] = useState('BMKG InaTEWS');
  const [status, setStatus] = useState<TsunamiStatusCode>('UNDER_EVALUATION');
  const [warningLevel, setWarningLevel] = useState('PD-1');
  const [headline, setHeadline] = useState('');
  const [content, setContent] = useState('');
  const [sourceUrl, setSourceUrl] = useState('https://inatews.bmkg.go.id/');
  const [zoneName, setZoneName] = useState('');
  const [zoneProvince, setZoneProvince] = useState('');
  const [zoneLat, setZoneLat] = useState('-0.95');
  const [zoneLon, setZoneLon] = useState('100.35');
  const [zoneHeight, setZoneHeight] = useState('');

  const style = getTsunamiBadgeStyle(tsunamiStatus.overallStatus);

  async function handleCreateBulletin(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await authFetch('/api/v1/admin/tsunami/bulletins', {
        method: 'POST',
        body: JSON.stringify({
          issuingAuthority: authority,
          officialBulletinId: bulletinId,
          status,
          warningLevel,
          headline,
          originalContent: content,
          sourceUrl,
          affectedZones:
            zoneName && zoneProvince
              ? [
                  {
                    regionName: zoneName,
                    province: zoneProvince,
                    warningLevel: status === 'WARNING_ACTIVE' ? 'SIAGA' : 'INFO',
                    estimatedWaveHeightM: zoneHeight ? Number(zoneHeight) : null,
                    latitude: Number(zoneLat),
                    longitude: Number(zoneLon),
                  },
                ]
              : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record bulletin');
      setFormOpen(false);
      setBulletinId('');
      setHeadline('');
      setContent('');
      setZoneName('');
      setZoneProvince('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save bulletin');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateStatus(id: string, nextStatus: TsunamiStatusCode, summary: string) {
    try {
      const res = await authFetch(`/api/v1/admin/tsunami/bulletins/${encodeURIComponent(id)}/update`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus, warningLevel: nextStatus, summary }),
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Update failed');
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update bulletin');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Tsunami Monitoring Center (InaTEWS)</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Official bulletins strictly separated from USGS feeds, experimental sensors, and AI analysis
          </p>
        </div>
        {isOperator ? (
          <button
            type="button"
            onClick={() => setFormOpen((o) => !o)}
            className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition-colors whitespace-nowrap"
          >
            {formOpen ? 'Close Entry Form' : 'Record Official Bulletin'}
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-3.5 py-2 rounded-md border border-[#253652] hover:bg-[#1A2840] text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
          >
            Sign In to Manage Bulletins
          </button>
        )}
      </div>

      {/* Prominent Official Status Banner */}
      <div className={`rounded-lg border p-5 ${style.border} ${style.bg}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <div className="flex items-center gap-2.5">
              {tsunamiStatus.overallStatus === 'NO_WARNING_CONFIRMED' ? (
                <ShieldCheck className="w-5 h-5 text-emerald-300" />
              ) : (
                <ShieldAlert className={`w-5 h-5 ${style.text}`} />
              )}
              <span className={`text-sm font-bold tracking-wide ${style.text}`}>
                OFFICIAL STATUS: {style.label}
              </span>
            </div>
            <p className="text-sm text-slate-100 leading-relaxed">
              {tsunamiStatus.dataSourceNotice}
            </p>
            <p className="text-xs text-slate-300 leading-relaxed">
              {tsunamiStatus.safetyNotice}
            </p>
          </div>
          <div className="text-xs font-mono text-slate-300 space-y-1">
            <div>Adapter Mode: {tsunamiStatus.adapterState}</div>
            <div>Last Check: {formatUtcShort(tsunamiStatus.lastCheckUtc)}</div>
            <a
              href="https://inatews.bmkg.go.id/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sky-300 hover:underline pt-1"
            >
              Verify on BMKG InaTEWS <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md border border-red-500/50 bg-red-950/50 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Admin Bulletin Entry Form */}
      {formOpen && isOperator && (
        <form
          onSubmit={handleCreateBulletin}
          className="rounded-lg border border-[#1E2C42] bg-[#0E1624] p-5 space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <AlertTriangle className="w-4 h-4 text-amber-400" />
            Authorized Manual Bulletin Entry (Audited)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Issuing Authority</label>
              <input
                required
                value={authority}
                onChange={(e) => setAuthority(e.target.value)}
                className="w-full px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Official Bulletin ID</label>
              <input
                required
                placeholder="e.g. InaTEWS-2026-1230-01"
                value={bulletinId}
                onChange={(e) => setBulletinId(e.target.value)}
                className="w-full px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Official Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TsunamiStatusCode)}
                className="w-full px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
              >
                <option value="UNDER_EVALUATION">UNDER_EVALUATION</option>
                <option value="WARNING_ACTIVE">WARNING_ACTIVE</option>
                <option value="NO_WARNING_CONFIRMED">NO_WARNING_CONFIRMED</option>
                <option value="WARNING_CANCELLED">WARNING_CANCELLED</option>
                <option value="DATA_UNAVAILABLE">DATA_UNAVAILABLE</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Warning Classification</label>
              <input
                required
                placeholder="PD-1 / PD-2 / No Tsunami"
                value={warningLevel}
                onChange={(e) => setWarningLevel(e.target.value)}
                className="w-full px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-slate-400 mb-1">Official Source URL</label>
              <input
                required
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                className="w-full px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Bulletin Headline</label>
            <input
              required
              placeholder="Concise official headline from issuing authority"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="w-full px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Original Bulletin Content</label>
            <textarea
              required
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="w-full px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 pt-2 border-t border-[#1E2C42]">
            <input
              placeholder="Affected region (optional)"
              value={zoneName}
              onChange={(e) => setZoneName(e.target.value)}
              className="px-3 py-1.5 rounded bg-[#080D16] border border-[#253652] text-slate-100"
            />
            <input
              placeholder="Province"
              value={zoneProvince}
              onChange={(e) => setZoneProvince(e.target.value)}
              className="px-3 py-1.5 rounded bg-[#080D16] border border-[#253652] text-slate-100"
            />
            <input
              placeholder="Lat"
              value={zoneLat}
              onChange={(e) => setZoneLat(e.target.value)}
              className="px-3 py-1.5 rounded bg-[#080D16] border border-[#253652] text-slate-100 font-mono"
            />
            <input
              placeholder="Lon"
              value={zoneLon}
              onChange={(e) => setZoneLon(e.target.value)}
              className="px-3 py-1.5 rounded bg-[#080D16] border border-[#253652] text-slate-100 font-mono"
            />
            <input
              placeholder="Est. wave (m)"
              value={zoneHeight}
              onChange={(e) => setZoneHeight(e.target.value)}
              className="px-3 py-1.5 rounded bg-[#080D16] border border-[#253652] text-slate-100 font-mono"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 font-semibold text-white"
            >
              {submitting ? 'Saving...' : 'Publish Verified Record'}
            </button>
          </div>
        </form>
      )}

      {/* Bulletin History */}
      <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E2C42]">
          <h2 className="text-sm font-semibold text-slate-100">Official Bulletin History</h2>
        </div>
        {tsunamiStatus.history.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No official bulletins have been recorded in this session. Current status remains{' '}
            <strong className="text-amber-300">DATA UNAVAILABLE</strong> until verified against{' '}
            <a
              href="https://inatews.bmkg.go.id/"
              target="_blank"
              rel="noreferrer"
              className="text-sky-400 underline"
            >
              BMKG InaTEWS
            </a>
            .
          </div>
        ) : (
          <div className="divide-y divide-[#1E2C42]">
            {tsunamiStatus.history.map((b) => {
              const bs = getTsunamiBadgeStyle(b.status);
              return (
                <div key={b.id} className="p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className={`font-semibold ${bs.text}`}>{bs.label}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="font-mono text-slate-200">{b.officialBulletinId}</span>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-slate-400">{b.issuingAuthority}</span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      Verified {formatUtcShort(b.lastVerifiedAtUtc)}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-100">{b.headline}</div>
                  <p className="text-xs text-slate-300 whitespace-pre-wrap">{b.originalContent}</p>
                  {b.affectedZones.length > 0 && (
                    <div className="pt-1 flex flex-wrap gap-3 text-xs font-mono text-slate-300">
                      {b.affectedZones.map((z, idx) => (
                        <span key={idx}>
                          {z.warningLevel}: {z.regionName}, {z.province}
                          {z.estimatedWaveHeightM != null ? ` (${z.estimatedWaveHeightM} m)` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                  {isOperator && b.status !== 'WARNING_CANCELLED' && (
                    <div className="flex items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateStatus(
                            b.id,
                            'NO_WARNING_CONFIRMED',
                            'Updated after operator verification.'
                          )
                        }
                        className="px-3 py-1 text-[11px] rounded border border-[#253652] hover:bg-[#1A2840] text-emerald-300"
                      >
                        Mark No Warning Confirmed
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateStatus(
                            b.id,
                            'WARNING_CANCELLED',
                            'Official warning termination recorded.'
                          )
                        }
                        className="px-3 py-1 text-[11px] rounded border border-[#253652] hover:bg-[#1A2840] text-slate-300"
                      >
                        Record Cancellation
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
