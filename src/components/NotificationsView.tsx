import { useEffect, useState, type FormEvent } from 'react';
import { Bell, CheckCircle2 } from 'lucide-react';
import type { NotificationItem, NotificationPreferences } from '../types/seismic';
import { formatRelativeTime } from '../utils/format';
import { useAuth } from '../hooks/useAuth';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  preferences: NotificationPreferences;
  onRefresh: () => Promise<void>;
  onOpenAuth: () => void;
}

export function NotificationsView({
  notifications,
  preferences,
  onRefresh,
  onOpenAuth,
}: NotificationsViewProps) {
  const { user, authFetch } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPreferences>(preferences);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setPrefs(preferences);
  }, [preferences]);

  async function markRead(id: string) {
    await fetch(`/api/v1/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
    await onRefresh();
  }

  async function savePrefs(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(null);
    try {
      const res = await authFetch('/api/v1/notifications/preferences', {
        method: 'PATCH',
        body: JSON.stringify(prefs),
      });
      if (!res.ok) throw new Error('Sign in required to save preferences.');
      setSavedNotice('Preferences saved and audited.');
      await onRefresh();
    } catch (err) {
      setSavedNotice(err instanceof Error ? err.message : 'Unable to save.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-slate-100">Notifications &amp; Alert Engine</h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Persisted delivery logs with deduplication · Official tsunami warnings bypass ordinary magnitude filters
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 rounded-lg border border-[#1E2C42] bg-[#0E1624] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E2C42] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Delivery Log ({notifications.length})</h2>
            <span className="text-[11px] text-slate-400">In-App · Web/Mobile Push Foundation</span>
          </div>
          {notifications.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No notifications logged yet. Significant events (M5.0+) and official bulletins appear here automatically.
            </div>
          ) : (
            <div className="divide-y divide-[#1E2C42]">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`p-4 flex items-start justify-between gap-4 ${n.read ? 'opacity-70' : ''}`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          n.severity === 'critical'
                            ? 'text-red-400'
                            : n.severity === 'warning'
                              ? 'text-amber-400'
                              : 'text-sky-400'
                        }`}
                      >
                        {n.severity.toUpperCase()}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400">{n.sourceAuthority}</span>
                      <span className="text-slate-600">·</span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {formatRelativeTime(n.createdAtUtc)}
                      </span>
                      {n.bypassesPreferences && (
                        <>
                          <span className="text-slate-600">·</span>
                          <span className="text-red-300 font-medium">Priority Override</span>
                        </>
                      )}
                    </div>
                    <div className="text-sm font-medium text-slate-100">{n.title}</div>
                    <p className="text-xs text-slate-300 leading-relaxed">{n.message}</p>
                    <div className="text-[11px] font-mono text-slate-500">
                      Channel: {n.deliveryChannel} · Status: {n.deliveryStatus}
                    </div>
                  </div>
                  {!n.read ? (
                    <button
                      type="button"
                      onClick={() => markRead(n.id)}
                      className="shrink-0 px-2.5 py-1 rounded border border-[#253652] hover:bg-[#1A2840] text-[11px] text-slate-300"
                    >
                      Mark Read
                    </button>
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500/70 shrink-0 mt-1" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <form
          onSubmit={savePrefs}
          className="xl:col-span-4 rounded-lg border border-[#1E2C42] bg-[#0E1624] p-5 space-y-4 text-xs"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Bell className="w-4 h-4 text-sky-400" />
            Alert Preferences
          </div>
          <div className="space-y-3">
            <div>
              <label className="flex justify-between text-slate-300 mb-1">
                <span>Indonesia Min Magnitude</span>
                <span className="font-mono text-sky-400">M {prefs.minMagnitudeIndonesia.toFixed(1)}</span>
              </label>
              <input
                type="range"
                min={2}
                max={7}
                step={0.5}
                value={prefs.minMagnitudeIndonesia}
                onChange={(e) =>
                  setPrefs({ ...prefs, minMagnitudeIndonesia: Number(e.target.value) })
                }
                className="w-full accent-blue-500"
              />
            </div>
            <div>
              <label className="flex justify-between text-slate-300 mb-1">
                <span>Global Min Magnitude</span>
                <span className="font-mono text-sky-400">M {prefs.minMagnitudeGlobal.toFixed(1)}</span>
              </label>
              <input
                type="range"
                min={4}
                max={8}
                step={0.5}
                value={prefs.minMagnitudeGlobal}
                onChange={(e) => setPrefs({ ...prefs, minMagnitudeGlobal: Number(e.target.value) })}
                className="w-full accent-blue-500"
              />
            </div>
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.enableIndonesia}
                onChange={(e) => setPrefs({ ...prefs, enableIndonesia: e.target.checked })}
                className="accent-blue-500"
              />
              Monitor Indonesia region
            </label>
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.enableGlobal}
                onChange={(e) => setPrefs({ ...prefs, enableGlobal: e.target.checked })}
                className="accent-blue-500"
              />
              Monitor Global events
            </label>
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={prefs.enableSensorOffline}
                onChange={(e) => setPrefs({ ...prefs, enableSensorOffline: e.target.checked })}
                className="accent-blue-500"
              />
              Notify on IoT sensor offline
            </label>
          </div>
          {savedNotice && <div className="text-sky-300">{savedNotice}</div>}
          {user ? (
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 font-semibold text-white"
            >
              {saving ? 'Saving...' : 'Save Preferences'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="w-full py-2 rounded-md border border-[#253652] hover:bg-[#1A2840] font-medium text-slate-200"
            >
              Sign In to Save Preferences
            </button>
          )}
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Note: Notification delivery is best-effort and not guaranteed. Always follow official emergency broadcast channels.
          </p>
        </form>
      </div>
    </div>
  );
}
