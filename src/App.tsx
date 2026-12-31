import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  LayoutDashboard,
  List,
  Map as MapIcon,
  Menu,
  Network,
  PlugZap,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Waves,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AuthProvider, useAuth } from './hooks/useAuth';
import type {
  EarthquakeStatistics,
  NormalizedEarthquakeEvent,
  NotificationItem,
  NotificationPreferences,
  ProviderHealthRecord,
  SeismicSensor,
  SystemSettingsState,
  TsunamiSystemStatus,
} from './types/seismic';
import {
  formatRelativeTime,
  getMagnitudeColor,
  getTsunamiBadgeStyle,
} from './utils/format';
import { SeismicMap, type MapFocus } from './components/SeismicMap';
import { Hypocenter3D } from './components/Hypocenter3D';
import { EventDetailDrawer } from './components/EventDetailDrawer';
import { TsunamiCenterView } from './components/TsunamiCenterView';
import { IoTSensorView } from './components/IoTSensorView';
import { NotificationsView } from './components/NotificationsView';
import { ArchitectureView } from './components/ArchitectureView';
import { McpServerView } from './components/McpServerView';
import { AdminAndAuthView } from './components/AdminAndAuthView';

type NavView =
  | 'dashboard'
  | 'earthquakes'
  | 'tsunami'
  | 'sensors'
  | 'notifications'
  | 'architecture'
  | 'mcp'
  | 'admin';

const DEFAULT_TSUNAMI: TsunamiSystemStatus = {
  overallStatus: 'DATA_UNAVAILABLE',
  activeWarnings: [],
  latestBulletin: null,
  history: [],
  lastCheckUtc: new Date().toISOString(),
  adapterState: 'MANUAL_READY',
  dataSourceNotice:
    'Checking official BMKG InaTEWS tsunami status. Missing data must never be interpreted as safe.',
  safetyNotice:
    'Follow official guidance from BMKG, BNPB, and BPBD. Do not rely on magnitude or depth alone.',
};

const DEFAULT_PREFS: NotificationPreferences = {
  minMagnitudeIndonesia: 4.0,
  minMagnitudeGlobal: 5.5,
  enableIndonesia: true,
  enableGlobal: true,
  enableSensorOffline: true,
  channels: { inApp: true, webPush: false, mobilePush: false, email: false },
};

function DashboardShell() {
  const { user, isOperator, authFetch } = useAuth();
  const [view, setView] = useState<NavView>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [events, setEvents] = useState<NormalizedEarthquakeEvent[]>([]);
  const [stats, setStats] = useState<EarthquakeStatistics | null>(null);
  const [tsunamiStatus, setTsunamiStatus] = useState<TsunamiSystemStatus>(DEFAULT_TSUNAMI);
  const [sensors, setSensors] = useState<SeismicSensor[]>([]);
  const [providers, setProviders] = useState<ProviderHealthRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_PREFS);
  const [settings, setSettings] = useState<SystemSettingsState | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<NormalizedEarthquakeEvent | null>(null);
  const [mapFocus, setMapFocus] = useState<MapFocus>('indonesia');

  // Earthquake monitoring filters
  const [eqMode, setEqMode] = useState<'table' | 'map'>('table');
  const [eqScope, setEqScope] = useState<'all' | 'indonesia' | 'global'>('all');
  const [eqSource, setEqSource] = useState<'all' | 'BMKG' | 'USGS' | 'reconciled'>('all');
  const [eqHours, setEqHours] = useState<number>(168);
  const [eqMinMag, setEqMinMag] = useState<number>(0);
  const [eqSort, setEqSort] = useState<'newest' | 'magnitude_desc' | 'depth_asc'>('newest');
  const [eqSearch, setEqSearch] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [eqRes, tsuRes, sensRes, provRes, notifRes, setRes] = await Promise.all([
        fetch('/api/v1/earthquakes?limit=250'),
        fetch('/api/v1/tsunami/status'),
        fetch('/api/v1/sensors'),
        fetch('/api/v1/providers'),
        fetch('/api/v1/notifications'),
        fetch('/api/v1/admin/settings'),
      ]);

      if (eqRes.ok) {
        const d = await eqRes.json();
        setEvents(d.items || []);
        setStats(d.statistics || null);
      }
      if (tsuRes.ok) {
        setTsunamiStatus(await tsuRes.json());
      }
      if (sensRes.ok) {
        const d = await sensRes.json();
        setSensors(d.items || []);
      }
      if (provRes.ok) {
        const d = await provRes.json();
        setProviders(d.providers || []);
      }
      if (notifRes.ok) {
        const d = await notifRes.json();
        setNotifications(d.items || []);
        if (d.preferences) setPreferences(d.preferences);
      }
      if (setRes.ok) {
        const d = await setRes.json();
        setSettings(d.settings || null);
      }
    } catch {
      // Keep last known state on transient network failure
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const interval = setInterval(() => void loadAll(), 30_000);
    return () => clearInterval(interval);
  }, [loadAll]);

  // WebSocket live updates with reconnect backoff
  useEffect(() => {
    let closedByEffect = false;
    let socket: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryMs = 1500;

    function connect() {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${proto}//${window.location.host}/ws/v1/all`);
      socket.onopen = () => {
        setWsConnected(true);
        retryMs = 1500;
      };
      socket.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (
            msg?.type === 'earthquake.updated' ||
            msg?.type?.startsWith('tsunami.') ||
            msg?.type?.startsWith('sensor.') ||
            msg?.type === 'notification.created'
          ) {
            void loadAll();
          }
        } catch {
          // ignore malformed event
        }
      };
      socket.onclose = () => {
        setWsConnected(false);
        if (!closedByEffect) {
          retryTimer = setTimeout(connect, retryMs);
          retryMs = Math.min(15000, retryMs * 1.6);
        }
      };
      socket.onerror = () => {
        socket?.close();
      };
    }

    connect();
    return () => {
      closedByEffect = true;
      if (retryTimer) clearTimeout(retryTimer);
      socket?.close();
    };
  }, [loadAll]);

  const handleManualSync = useCallback(async () => {
    setRefreshing(true);
    try {
      if (isOperator) {
        await authFetch('/api/v1/admin/providers/sync', { method: 'POST' });
      }
      await loadAll();
    } finally {
      setRefreshing(false);
    }
  }, [isOperator, authFetch, loadAll]);

  const filteredEvents = useMemo(() => {
    const cutoff = Date.now() - eqHours * 3600 * 1000;
    const q = eqSearch.trim().toLowerCase();
    let list = events.filter((e) => {
      if (eqScope === 'indonesia' && e.regionScope !== 'indonesia') return false;
      if (eqScope === 'global' && e.regionScope !== 'global') return false;
      if (eqSource === 'BMKG' && !e.sourceObservations.some((o) => o.provider === 'BMKG')) {
        return false;
      }
      if (eqSource === 'USGS' && !e.sourceObservations.some((o) => o.provider === 'USGS')) {
        return false;
      }
      if (eqSource === 'reconciled' && !e.reconciliation) return false;
      if (e.magnitude < eqMinMag) return false;
      if (new Date(e.originTimeUtc).getTime() < cutoff) return false;
      if (q && !e.locationText.toLowerCase().includes(q) && !e.id.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    if (eqSort === 'magnitude_desc') list = [...list].sort((a, b) => b.magnitude - a.magnitude);
    else if (eqSort === 'depth_asc') list = [...list].sort((a, b) => a.depthKm - b.depthKm);
    else
      list = [...list].sort(
        (a, b) => new Date(b.originTimeUtc).getTime() - new Date(a.originTimeUtc).getTime()
      );
    return list;
  }, [events, eqScope, eqSource, eqHours, eqMinMag, eqSearch, eqSort]);

  const unreadNotifs = notifications.filter((n) => !n.read).length;
  const onlineSensors = sensors.filter((s) => s.status === 'online').length;
  const healthyProviders = providers.filter((p) => p.status === 'healthy').length;
  const tsuStyle = getTsunamiBadgeStyle(tsunamiStatus.overallStatus);

  const navItems: Array<{ group: string; id: NavView; label: string; icon: typeof Activity; badge?: number }> = [
    { group: 'Monitor', id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { group: 'Monitor', id: 'earthquakes', label: 'Earthquakes', icon: Activity },
    { group: 'Monitor', id: 'tsunami', label: 'Tsunami Center', icon: Waves },
    { group: 'Monitor', id: 'sensors', label: 'IoT Sensors', icon: Radio },
    { group: 'Operations', id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadNotifs || undefined },
    { group: 'Operations', id: 'architecture', label: 'Architecture', icon: Network },
    { group: 'Operations', id: 'mcp', label: 'MCP Server', icon: PlugZap },
    { group: 'Administration', id: 'admin', label: 'Admin & Access', icon: Settings },
  ];

  const viewLabels: Record<NavView, string> = {
    dashboard: 'Dashboard',
    earthquakes: 'Earthquake Monitoring',
    tsunami: 'Tsunami Center',
    sensors: 'IoT Sensor Center',
    notifications: 'Notifications',
    architecture: 'System Architecture',
    mcp: 'MCP Server',
    admin: 'Admin & Access',
  };

  function navigateTo(next: NavView) {
    setView(next);
    setMobileMenuOpen(false);
  }

  return (
    <div className="min-h-screen bg-[#080D16] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-60 shrink-0 flex-col bg-[#0B111C] border-r border-[#1E2C42] fixed inset-y-0 left-0 z-30">
        <div className="h-14 px-5 flex items-center gap-2.5 border-b border-[#1E2C42]">
          <div className="w-7 h-7 rounded bg-blue-600 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4 text-white" />
          </div>
          <span className="font-semibold text-sm tracking-tight text-slate-100 whitespace-nowrap">
            DWP Earthquake
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {['Monitor', 'Operations', 'Administration'].map((group) => (
            <div key={group} className="space-y-1">
              <div className="px-2.5 text-[11px] font-medium text-slate-500">{group}</div>
              {navItems
                .filter((i) => i.group === group)
                .map((item) => {
                  const Icon = item.icon;
                  const active = view === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#13223A] text-white'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-[#111A2B]'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-400' : ''}`} />
                      <span className="flex-1 text-left">{item.label}</span>
                      {item.badge != null && (
                        <span className="font-mono text-[11px] text-amber-300 tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-[#1E2C42] space-y-2 text-[11px] text-slate-400">
          <div className="font-semibold text-slate-200">DWP Solutions</div>
          <p className="leading-snug text-slate-500">Detect. Analyze. Alert. Protect.</p>
          {user ? (
            <div className="pt-2 border-t border-[#1E2C42]">
              <div className="text-slate-200 truncate">{user.fullName}</div>
              <div className="font-mono text-sky-400">{user.role}</div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => navigateTo('admin')}
              className="mt-1 inline-flex items-center gap-1.5 text-sky-400 hover:underline"
            >
              <Shield className="w-3 h-3" /> Operator Sign In
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-black/60">
          <div className="w-64 bg-[#0B111C] border-r border-[#1E2C42] flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#1E2C42]">
              <span className="font-semibold text-sm text-slate-100">DWP Earthquake</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-xs font-medium ${
                      view === item.id ? 'bg-[#13223A] text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-60">
        {/* Clean Single-Row Top Header */}
        <header className="h-14 px-4 lg:px-6 flex items-center justify-between gap-4 border-b border-[#1E2C42] bg-[#0B111C]/95 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded text-slate-300 hover:bg-[#1A2840]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
              <span>DWP Intelligence</span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-100 font-medium truncate">{viewLabels[view]}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-mono text-slate-300 whitespace-nowrap">
              <span
                className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-400' : 'bg-amber-400'}`}
              />
              {wsConnected ? 'Stream Live' : 'Reconnecting'}
            </span>
            <button
              type="button"
              onClick={() => void handleManualSync()}
              disabled={refreshing}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#253652] bg-[#0E1624] hover:bg-[#1A2840] text-xs font-medium text-slate-200 whitespace-nowrap transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </header>

        {/* Main Scroll Canvas */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto space-y-5">
          {view === 'dashboard' && (
            <>
              {/* Official Tsunami Status Notice Strip */}
              <div
                className={`rounded-lg border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${tsuStyle.border} ${tsuStyle.bg}`}
              >
                <div className="flex items-center gap-2.5 text-xs">
                  <AlertTriangle className={`w-4 h-4 shrink-0 ${tsuStyle.text}`} />
                  <span className={`font-semibold ${tsuStyle.text}`}>
                    Tsunami Status: {tsuStyle.label}
                  </span>
                  <span className="hidden md:inline text-slate-300">
                    — {tsunamiStatus.dataSourceNotice}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => navigateTo('tsunami')}
                  className="text-xs font-medium text-sky-300 hover:underline whitespace-nowrap"
                >
                  Open Tsunami Center
                </button>
              </div>

              {/* 6 Summary KPI Cards */}
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
                {[
                  { label: 'Earthquakes Today', value: stats ? stats.earthquakesToday : '—', sub: `${stats?.totalEvents ?? 0} total cached` },
                  {
                    label: 'Latest Magnitude',
                    value: stats?.latestMagnitude != null ? stats.latestMagnitude.toFixed(1) : '—',
                    sub: events[0]?.preferredProvider || 'BMKG / USGS',
                    accent: stats?.latestMagnitude != null ? getMagnitudeColor(stats.latestMagnitude) : undefined,
                  },
                  { label: 'M 5.0+ Events', value: stats ? stats.m5PlusCount : '—', sub: `${stats?.reconciledCount ?? 0} reconciled` },
                  {
                    label: 'Tsunami Warnings',
                    value: tsunamiStatus.overallStatus === 'DATA_UNAVAILABLE' ? 'N/A' : tsunamiStatus.activeWarnings.length,
                    sub: tsuStyle.label,
                    accent: tsunamiStatus.activeWarnings.length > 0 ? '#EF4444' : '#F59E0B',
                  },
                  { label: 'IoT Sensors Online', value: `${onlineSensors}/${sensors.length}`, sub: 'incl. ref. lab nodes' },
                  { label: 'Provider Health', value: `${healthyProviders}/${providers.length}`, sub: 'BMKG · USGS · InaTEWS' },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="p-4 rounded-lg border border-[#1E2C42] bg-[#0E1624] flex flex-col justify-between"
                  >
                    <div className="text-[11px] text-slate-400">{card.label}</div>
                    <div
                      className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-slate-100"
                      style={card.accent ? { color: card.accent } : undefined}
                    >
                      {card.value}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 truncate">{card.sub}</div>
                  </div>
                ))}
              </div>

              {/* Primary Map + Live Feed Split */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                <div className="xl:col-span-8 flex flex-col">
                  <SeismicMap
                    events={events}
                    sensors={sensors}
                    activeBulletins={tsunamiStatus.activeWarnings}
                    selectedEventId={selectedEvent?.id}
                    onSelectEvent={setSelectedEvent}
                    focus={mapFocus}
                    onFocusChange={setMapFocus}
                    heightClass="h-[460px]"
                  />
                </div>

                <div className="xl:col-span-4 rounded-lg border border-[#1E2C42] bg-[#0E1624] flex flex-col h-[460px]">
                  <div className="px-4 py-3 border-b border-[#1E2C42] flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-100">Latest Earthquake Feed</h2>
                    <button
                      type="button"
                      onClick={() => navigateTo('earthquakes')}
                      className="text-xs text-sky-400 hover:underline whitespace-nowrap"
                    >
                      View All
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto divide-y divide-[#1E2C42]">
                    {loading && events.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">
                        Synchronizing live BMKG &amp; USGS feeds...
                      </div>
                    ) : events.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">
                        No events loaded yet. Click Refresh to fetch live data.
                      </div>
                    ) : (
                      events.slice(0, 18).map((ev) => {
                        const color = getMagnitudeColor(ev.magnitude);
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => setSelectedEvent(ev)}
                            className="w-full text-left px-4 py-3 hover:bg-[#131E30] transition-colors flex items-start gap-3"
                          >
                            <div
                              className="w-11 shrink-0 text-center py-1 rounded font-mono text-xs font-semibold tabular-nums border border-white/10"
                              style={{ color, backgroundColor: `${color}1A` }}
                            >
                              {ev.magnitude.toFixed(1)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-slate-100 truncate">
                                {ev.locationText}
                              </div>
                              <div className="mt-1 flex items-center gap-1.5 text-[11px] font-mono text-slate-400 tabular-nums">
                                <span>{ev.depthKm.toFixed(0)} km</span>
                                <span aria-hidden="true">·</span>
                                <span>{ev.preferredProvider}</span>
                                <span aria-hidden="true">·</span>
                                <span>{formatRelativeTime(ev.originTimeUtc)}</span>
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* Charts Row */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="p-4 rounded-lg border border-[#1E2C42] bg-[#0E1624]">
                  <h3 className="text-sm font-semibold text-slate-100 mb-3">Magnitude Distribution</h3>
                  <div className="h-[200px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats?.magnitudeBuckets || []}>
                        <CartesianGrid stroke="#1E2C42" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: '#94A3B8', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fill: '#94A3B8', fontSize: 10 }} axisLine={false} tickLine={false} width={28} />
                        <Tooltip
                          contentStyle={{ background: '#080D16', border: '1px solid #253652', fontSize: 12 }}
                        />
                        <Bar dataKey="count" radius={[3, 3, 0, 0]}>
                          {(stats?.magnitudeBuckets || []).map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-4 rounded-lg border border-[#1E2C42] bg-[#0E1624]">
                  <h3 className="text-sm font-semibold text-slate-100 mb-3">Depth Distribution</h3>
                  <div className="h-[200px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats?.depthBuckets || []}>
                        <CartesianGrid stroke="#1E2C42" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: '#94A3B8', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fill: '#94A3B8', fontSize: 10 }} axisLine={false} tickLine={false} width={28} />
                        <Tooltip
                          contentStyle={{ background: '#080D16', border: '1px solid #253652', fontSize: 12 }}
                        />
                        <Bar dataKey="count" fill="#38BDF8" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-4 rounded-lg border border-[#1E2C42] bg-[#0E1624]">
                  <h3 className="text-sm font-semibold text-slate-100 mb-3">24-Hour Event Timeline (UTC)</h3>
                  <div className="h-[200px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats?.timeline || []}>
                        <CartesianGrid stroke="#1E2C42" strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="bucket" tick={{ fill: '#94A3B8', fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fill: '#94A3B8', fontSize: 10 }} axisLine={false} tickLine={false} width={28} />
                        <Tooltip
                          contentStyle={{ background: '#080D16', border: '1px solid #253652', fontSize: 12 }}
                        />
                        <Bar dataKey="total" name="All Events" fill="#2563EB" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="m5Plus" name="M 5.0+" fill="#EF4444" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* 3D Subsurface Projection + Provider Status */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                <div className="xl:col-span-7">
                  <Hypocenter3D events={events} selectedEventId={selectedEvent?.id} />
                </div>
                <div className="xl:col-span-5 rounded-lg border border-[#1E2C42] bg-[#0E1624] overflow-hidden flex flex-col">
                  <div className="px-4 py-3 border-b border-[#1E2C42]">
                    <h3 className="text-sm font-semibold text-slate-100">Data Source Status</h3>
                  </div>
                  <div className="divide-y divide-[#1E2C42] flex-1">
                    {providers.map((p) => (
                      <div key={p.provider} className="px-4 py-3.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-100">{p.provider}</div>
                          <div className="text-[11px] text-slate-400 truncate">{p.name}</div>
                        </div>
                        <div className="text-right font-mono text-[11px] tabular-nums shrink-0">
                          <div
                            className={
                              p.status === 'healthy'
                                ? 'text-emerald-400'
                                : p.status === 'manual_only'
                                  ? 'text-amber-400'
                                  : 'text-orange-400'
                            }
                          >
                            {p.status.toUpperCase()}
                          </div>
                          <div className="text-slate-500">
                            {p.eventsFetched} rec · {p.latencyMs != null ? `${p.latencyMs}ms` : '—'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}

          {view === 'earthquakes' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-semibold text-slate-100">Earthquake Monitoring</h1>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Showing {filteredEvents.length} normalized events from BMKG and USGS
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 rounded-md bg-[#0E1624] border border-[#1E2C42]">
                  <button
                    type="button"
                    onClick={() => setEqMode('table')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium ${
                      eqMode === 'table' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" /> Table
                  </button>
                  <button
                    type="button"
                    onClick={() => setEqMode('map')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium ${
                      eqMode === 'map' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <MapIcon className="w-3.5 h-3.5" /> Map
                  </button>
                </div>
              </div>

              {/* Filter Bar */}
              <div className="p-4 rounded-lg border border-[#1E2C42] bg-[#0E1624] flex flex-wrap items-center gap-3 text-xs">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={eqSearch}
                    onChange={(e) => setEqSearch(e.target.value)}
                    placeholder="Filter by location or event ID..."
                    className="w-full pl-8 pr-3 py-1.5 rounded bg-[#080D16] border border-[#253652] text-slate-100"
                  />
                </div>
                <select
                  value={eqScope}
                  onChange={(e) => setEqScope(e.target.value as typeof eqScope)}
                  className="px-2.5 py-1.5 rounded bg-[#080D16] border border-[#253652] text-slate-100"
                >
                  <option value="all">All Regions</option>
                  <option value="indonesia">Indonesia</option>
                  <option value="global">Global</option>
                </select>
                <select
                  value={eqSource}
                  onChange={(e) => setEqSource(e.target.value as typeof eqSource)}
                  className="px-2.5 py-1.5 rounded bg-[#080D16] border border-[#253652] text-slate-100"
                >
                  <option value="all">All Sources</option>
                  <option value="BMKG">BMKG</option>
                  <option value="USGS">USGS</option>
                  <option value="reconciled">Reconciled (Dual)</option>
                </select>
                <select
                  value={eqHours}
                  onChange={(e) => setEqHours(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded bg-[#080D16] border border-[#253652] text-slate-100"
                >
                  <option value={24}>Last 24 Hours</option>
                  <option value={168}>Last 7 Days</option>
                  <option value={720}>Last 30 Days</option>
                </select>
                <select
                  value={eqSort}
                  onChange={(e) => setEqSort(e.target.value as typeof eqSort)}
                  className="px-2.5 py-1.5 rounded bg-[#080D16] border border-[#253652] text-slate-100"
                >
                  <option value="newest">Newest First</option>
                  <option value="magnitude_desc">Highest Magnitude</option>
                  <option value="depth_asc">Shallowest First</option>
                </select>
                <label className="flex items-center gap-2 text-slate-300 font-mono">
                  <span>Min M {eqMinMag.toFixed(1)}</span>
                  <input
                    type="range"
                    min={0}
                    max={6.5}
                    step={0.5}
                    value={eqMinMag}
                    onChange={(e) => setEqMinMag(Number(e.target.value))}
                    className="w-24 accent-blue-500"
                  />
                </label>
              </div>

              {eqMode === 'map' ? (
                <SeismicMap
                  events={filteredEvents}
                  sensors={sensors}
                  activeBulletins={tsunamiStatus.activeWarnings}
                  selectedEventId={selectedEvent?.id}
                  onSelectEvent={setSelectedEvent}
                  focus={eqScope === 'global' ? 'global' : mapFocus}
                  onFocusChange={setMapFocus}
                  heightClass="h-[580px]"
                />
              ) : (
                <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-[11px] text-slate-400 border-b border-[#1E2C42] bg-[#0B121E]">
                      <tr>
                        <th className="py-3 px-4 font-medium">Mag</th>
                        <th className="py-3 px-4 font-medium">Location</th>
                        <th className="py-3 px-4 font-medium">Depth</th>
                        <th className="py-3 px-4 font-medium">Coordinates</th>
                        <th className="py-3 px-4 font-medium">Origin Time (WIB)</th>
                        <th className="py-3 px-4 font-medium">Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2C42]">
                      {filteredEvents.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-400">
                            No earthquake events match the active filters.
                          </td>
                        </tr>
                      ) : (
                        filteredEvents.map((ev) => {
                          const color = getMagnitudeColor(ev.magnitude);
                          return (
                            <tr
                              key={ev.id}
                              onClick={() => setSelectedEvent(ev)}
                              className="cursor-pointer hover:bg-[#131E30] transition-colors"
                            >
                              <td className="py-2.5 px-4 font-mono font-semibold tabular-nums" style={{ color }}>
                                M {ev.magnitude.toFixed(1)}
                              </td>
                              <td className="py-2.5 px-4 text-slate-100 max-w-md truncate">
                                {ev.locationText}
                              </td>
                              <td className="py-2.5 px-4 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                                {ev.depthKm.toFixed(1)} km
                              </td>
                              <td className="py-2.5 px-4 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                                {ev.latitude.toFixed(2)}, {ev.longitude.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-4 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                                {ev.originTimeWib}
                              </td>
                              <td className="py-2.5 px-4 whitespace-nowrap text-slate-300">
                                {ev.preferredProvider}
                                {ev.reconciliation && (
                                  <span className="text-sky-400 ml-1.5">+ Match</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {view === 'tsunami' && (
            <TsunamiCenterView
              tsunamiStatus={tsunamiStatus}
              onRefresh={loadAll}
              onOpenAuth={() => navigateTo('admin')}
            />
          )}

          {view === 'sensors' && (
            <IoTSensorView
              sensors={sensors}
              onRefresh={loadAll}
              onOpenAuth={() => navigateTo('admin')}
            />
          )}

          {view === 'notifications' && (
            <NotificationsView
              notifications={notifications}
              preferences={preferences}
              onRefresh={loadAll}
              onOpenAuth={() => navigateTo('admin')}
            />
          )}

          {view === 'architecture' && (
            <ArchitectureView
              providers={providers}
              eventCount={events.length}
              sensorCount={sensors.length}
              settings={settings}
            />
          )}

          {view === 'mcp' && <McpServerView sampleEventId={events[0]?.id} />}

          {view === 'admin' && (
            <AdminAndAuthView
              providers={providers}
              settings={settings}
              onSyncProviders={handleManualSync}
              syncing={refreshing}
            />
          )}
        </main>
      </div>

      {/* Event Detail Slide-Over Drawer */}
      <EventDetailDrawer
        event={selectedEvent}
        tsunamiStatus={tsunamiStatus}
        onClose={() => setSelectedEvent(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <DashboardShell />
    </AuthProvider>
  );
}
