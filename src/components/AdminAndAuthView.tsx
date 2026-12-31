import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Shield, Users } from 'lucide-react';
import type {
  AuditLogEntry,
  ProviderHealthRecord,
  ProviderSyncLog,
  RoleName,
  SystemSettingsState,
  UserSummary,
} from '../types/seismic';
import { formatUtcShort } from '../utils/format';
import { useAuth } from '../hooks/useAuth';

interface AdminAndAuthViewProps {
  providers: ProviderHealthRecord[];
  settings: SystemSettingsState | null;
  onSyncProviders: () => Promise<void>;
  syncing: boolean;
}

export function AdminAndAuthView({
  providers,
  settings,
  onSyncProviders,
  syncing,
}: AdminAndAuthViewProps) {
  const { user, requiresBootstrap, isAdmin, isOperator, login, register, bootstrapAdmin, logout, authFetch } =
    useAuth();

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [syncLogs, setSyncLogs] = useState<ProviderSyncLog[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [usersList, setUsersList] = useState<UserSummary[]>([]);

  useEffect(() => {
    if (!user) return;
    if (isOperator || user.role === 'analyst') {
      authFetch('/api/v1/admin/providers/logs')
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d: { items?: ProviderSyncLog[] }) => setSyncLogs(d.items || []))
        .catch(() => {});
    }
    if (isAdmin || user.role === 'analyst') {
      authFetch('/api/v1/admin/audit-logs')
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d: { items?: AuditLogEntry[] }) => setAuditLogs(d.items || []))
        .catch(() => {});
    }
    if (isAdmin) {
      authFetch('/api/v1/admin/users')
        .then((r) => (r.ok ? r.json() : { items: [] }))
        .then((d: { items?: UserSummary[] }) => setUsersList(d.items || []))
        .catch(() => {});
    }
  }, [user, isAdmin, isOperator, authFetch]);

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (requiresBootstrap) {
        await bootstrapAdmin(email, fullName, password);
      } else if (authMode === 'login') {
        await login(email, password);
      } else {
        await register(email, fullName, password);
      }
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleRoleChange(userId: string, role: RoleName) {
    const res = await authFetch(`/api/v1/admin/users/${encodeURIComponent(userId)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    if (res.ok) {
      setUsersList((prev) => prev.map((u) => (u.id === userId ? { ...u, role } : u)));
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">Administration &amp; Access Control</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            RBAC authentication (in-memory JWT), provider synchronization health, and immutable audit trail
          </p>
        </div>
        {user && (
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-300">
              {user.email} <span className="text-slate-500">·</span>{' '}
              <span className="font-mono text-sky-400">{user.role}</span>
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              className="px-3 py-1.5 rounded border border-[#253652] hover:bg-[#1A2840] text-xs text-slate-200"
            >
              Sign Out
            </button>
          </div>
        )}
      </div>

      {/* Authentication / First-Run Admin Claim Card */}
      {!user && (
        <div className="max-w-lg rounded-lg border border-[#1E2C42] bg-[#0E1624] p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Shield className="w-4 h-4 text-sky-400" />
            {requiresBootstrap
              ? 'First-Run Administrator Setup'
              : authMode === 'login'
                ? 'Operator Sign In'
                : 'Register Viewer Account'}
          </div>
          {requiresBootstrap && (
            <p className="text-xs text-amber-200 bg-amber-950/35 border border-amber-500/40 rounded p-3 leading-relaxed">
              No administrator account exists yet. Claim the initial <code className="font-mono">super_admin</code> account to manage InaTEWS bulletins, IoT sensor registration, and manual provider syncs.
            </p>
          )}
          <form onSubmit={handleAuthSubmit} className="space-y-3 text-xs">
            {(requiresBootstrap || authMode === 'register') && (
              <div>
                <label className="block text-slate-400 mb-1">Full Name</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
                />
              </div>
            )}
            <div>
              <label className="block text-slate-400 mb-1">Email Address</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Password (min 8 characters)</label>
              <input
                required
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 rounded bg-[#080D16] border border-[#253652] text-slate-100"
              />
            </div>
            {authError && <div className="text-red-300">{authError}</div>}
            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-2 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 font-semibold text-white"
            >
              {authBusy
                ? 'Authenticating...'
                : requiresBootstrap
                  ? 'Claim Initial Super Admin'
                  : authMode === 'login'
                    ? 'Sign In'
                    : 'Create Account'}
            </button>
          </form>
          {!requiresBootstrap && (
            <button
              type="button"
              onClick={() => setAuthMode((m) => (m === 'login' ? 'register' : 'login'))}
              className="text-xs text-sky-400 hover:underline"
            >
              {authMode === 'login'
                ? 'Need a viewer account? Register here'
                : 'Already have an account? Sign in'}
            </button>
          )}
        </div>
      )}

      {/* Provider Health & Manual Sync */}
      <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E2C42] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">External Provider Health</h2>
          {isOperator && (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void onSyncProviders()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Trigger Live Sync'}
            </button>
          )}
        </div>
        <div className="divide-y divide-[#1E2C42]">
          {providers.map((p) => (
            <div key={p.provider} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-100">{p.name}</span>
                  <span className="text-slate-600">·</span>
                  <span
                    className={`font-mono ${
                      p.status === 'healthy'
                        ? 'text-emerald-400'
                        : p.status === 'manual_only'
                          ? 'text-amber-400'
                          : 'text-orange-400'
                    }`}
                  >
                    {p.status.toUpperCase()}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-400">{p.endpoint}</div>
                <div className="text-[11px] text-slate-500">{p.rateLimitNote}</div>
                {p.lastError && <div className="text-[11px] text-amber-300/90">{p.lastError}</div>}
              </div>
              <div className="font-mono text-[11px] text-slate-300 text-right space-y-1 tabular-nums">
                <div>Fetched: {p.eventsFetched}</div>
                <div>Latency: {p.latencyMs != null ? `${p.latencyMs} ms` : '—'}</div>
                <div className="text-slate-400">
                  {p.lastSuccessUtc ? formatUtcShort(p.lastSuccessUtc) : 'No live response'}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* System Settings Summary */}
      {settings && (
        <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] p-5 grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-slate-400">Reconciliation Window</div>
            <div className="mt-1 font-mono text-slate-100">{settings.reconciliationWindowSec} sec</div>
          </div>
          <div>
            <div className="text-slate-400">Reconciliation Radius</div>
            <div className="mt-1 font-mono text-slate-100">{settings.reconciliationRadiusKm} km</div>
          </div>
          <div>
            <div className="text-slate-400">AI Analysis Model</div>
            <div className="mt-1 font-mono text-slate-100">
              {settings.aiModel} ({settings.geminiConfigured ? 'Ready' : 'Key Unset'})
            </div>
          </div>
          <div>
            <div className="text-slate-400">MQTT Broker</div>
            <div className="mt-1 font-mono text-slate-100">
              {settings.mqttBrokerConfigured ? 'Configured' : 'REST Ready'}
            </div>
          </div>
        </div>
      )}

      {/* Admin Users Table */}
      {isAdmin && usersList.length > 0 && (
        <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E2C42] flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Users className="w-4 h-4 text-sky-400" />
            User &amp; Role Management
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[11px] text-slate-400 border-b border-[#1E2C42] bg-[#0B121E]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Name</th>
                  <th className="py-2.5 px-4 font-medium">Email</th>
                  <th className="py-2.5 px-4 font-medium">Role</th>
                  <th className="py-2.5 px-4 font-medium">Last Login</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2C42]">
                {usersList.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-4 text-slate-100">{u.fullName}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-300">{u.email}</td>
                    <td className="py-2.5 px-4">
                      {user?.role === 'super_admin' && u.id !== user.id ? (
                        <select
                          value={u.role}
                          onChange={(e) => void handleRoleChange(u.id, e.target.value as RoleName)}
                          className="bg-[#080D16] border border-[#253652] rounded px-2 py-1 font-mono text-[11px] text-slate-100"
                        >
                          {(['super_admin', 'admin', 'operator', 'analyst', 'viewer'] as RoleName[]).map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="font-mono text-sky-400">{u.role}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-400">
                      {u.lastLoginUtc ? formatUtcShort(u.lastLoginUtc) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Logs Split */}
      {user && (syncLogs.length > 0 || auditLogs.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E2C42] text-sm font-semibold text-slate-100">
              Provider Sync Logs
            </div>
            <div className="divide-y divide-[#1E2C42] max-h-72 overflow-y-auto text-xs">
              {syncLogs.map((l) => (
                <div key={l.id} className="p-3 space-y-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span className="text-sky-400 font-semibold">{l.provider} · {l.status}</span>
                    <span className="text-slate-500">{l.latencyMs} ms</span>
                  </div>
                  <div className="text-slate-300">{l.message}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E2C42] text-sm font-semibold text-slate-100">
              Audit History
            </div>
            <div className="divide-y divide-[#1E2C42] max-h-72 overflow-y-auto text-xs">
              {auditLogs.map((a) => (
                <div key={a.id} className="p-3 space-y-1">
                  <div className="flex justify-between font-mono text-[11px]">
                    <span className="text-slate-200 font-semibold">{a.action}</span>
                    <span className="text-slate-500">{a.actorEmail}</span>
                  </div>
                  <div className="text-slate-400">{a.details}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
