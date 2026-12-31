import { useEffect, useState } from 'react';
import { Check, Copy, Play, PlugZap, ShieldCheck } from 'lucide-react';

interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

interface McpResource {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

interface McpManifest {
  protocolVersion: string;
  transport: string;
  endpoint: string;
  accessMode: string;
  serverInfo: {
    name: string;
    version: string;
    title: string;
    description: string;
  };
  tools: McpTool[];
  resources: McpResource[];
}

const DEFAULT_ARGS: Record<string, string> = {
  get_latest_earthquakes: JSON.stringify(
    { scope: 'indonesia', minMagnitude: 4.0, limit: 5 },
    null,
    2
  ),
  get_earthquake_details: JSON.stringify({ eventId: '' }, null, 2),
  find_nearby_earthquakes: JSON.stringify(
    { latitude: -6.2088, longitude: 106.8456, radiusKm: 500 },
    null,
    2
  ),
  get_official_tsunami_status: '{}',
  list_seismic_sensors: JSON.stringify({ status: 'all' }, null, 2),
};

export function McpServerView({ sampleEventId }: { sampleEventId?: string }) {
  const [manifest, setManifest] = useState<McpManifest | null>(null);
  const [selectedKind, setSelectedKind] = useState<'tool' | 'resource'>('tool');
  const [selectedName, setSelectedName] = useState<string>('get_latest_earthquakes');
  const [argsText, setArgsText] = useState<string>(DEFAULT_ARGS.get_latest_earthquakes);
  const [requestJson, setRequestJson] = useState<string>('');
  const [responseJson, setResponseJson] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const endpointUrl = `${window.location.origin}/mcp`;

  const clientConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        'dwp-earthquake-intelligence': {
          url: endpointUrl,
          transport: 'streamable-http',
        },
      },
    },
    null,
    2
  );

  useEffect(() => {
    fetch('/mcp/manifest')
      .then((r) => r.json())
      .then((d: McpManifest) => setManifest(d))
      .catch(() => setError('Unable to load MCP manifest.'));
  }, []);

  function selectTool(name: string) {
    setSelectedKind('tool');
    setSelectedName(name);
    setError(null);
    if (name === 'get_earthquake_details') {
      setArgsText(JSON.stringify({ eventId: sampleEventId || 'ev-id-here' }, null, 2));
    } else {
      setArgsText(DEFAULT_ARGS[name] || '{}');
    }
  }

  function selectResource(uri: string) {
    setSelectedKind('resource');
    setSelectedName(uri);
    setError(null);
  }

  async function runRpc(envelope: Record<string, unknown>) {
    setRunning(true);
    setError(null);
    setRequestJson(JSON.stringify(envelope, null, 2));
    try {
      const res = await fetch('/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(envelope),
      });
      const data = await res.json();
      setResponseJson(JSON.stringify(data, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setRunning(false);
    }
  }

  async function handleExecute() {
    if (selectedKind === 'resource') {
      await runRpc({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'resources/read',
        params: { uri: selectedName },
      });
      return;
    }

    let parsedArgs: Record<string, unknown> = {};
    try {
      const raw = JSON.parse(argsText || '{}');
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        parsedArgs = raw as Record<string, unknown>;
      } else {
        throw new Error('Arguments must be a JSON object.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid JSON arguments.');
      return;
    }

    await runRpc({
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: { name: selectedName, arguments: parsedArgs },
    });
  }

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // clipboard blocked in sandbox
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-100">MCP Server (Model Context Protocol)</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Read-only JSON-RPC 2.0 endpoint letting external AI agents query verified BMKG, USGS, InaTEWS, and IoT sensor data
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            void runRpc({
              jsonrpc: '2.0',
              id: 1,
              method: 'initialize',
              params: {
                protocolVersion: manifest?.protocolVersion || '2025-03-26',
                clientInfo: { name: 'dwp-dashboard-inspector', version: '1.0.0' },
              },
            })
          }
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white whitespace-nowrap"
        >
          <PlugZap className="w-3.5 h-3.5" />
          Test Handshake (initialize)
        </button>
      </div>

      {/* Overview & Connection Config */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-6 rounded-lg border border-[#1E2C42] bg-[#0E1624] p-5 space-y-3 text-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Server Specification
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <div className="text-slate-400">Endpoint</div>
              <div className="mt-1 font-mono text-sky-400 break-all">{endpointUrl}</div>
            </div>
            <div>
              <div className="text-slate-400">Protocol Version</div>
              <div className="mt-1 font-mono text-slate-100">
                {manifest?.protocolVersion || '2025-03-26'}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Transport</div>
              <div className="mt-1 font-mono text-slate-100">
                {manifest?.transport || 'Streamable HTTP (JSON-RPC 2.0)'}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Access Policy</div>
              <div className="mt-1 font-mono text-emerald-400">Read-Only (Safe)</div>
            </div>
          </div>
          <p className="text-slate-400 leading-relaxed pt-2 border-t border-[#1E2C42]">
            Write operations such as publishing tsunami bulletins, registering sensors, or changing roles are intentionally excluded from MCP and stay restricted to authenticated admin REST routes.
          </p>
        </div>

        <div className="xl:col-span-6 rounded-lg border border-[#1E2C42] bg-[#0E1624] p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">MCP Client Config Snippet</h2>
            <button
              type="button"
              onClick={() => void copyText('config', clientConfigSnippet)}
              className="flex items-center gap-1 px-2.5 py-1 rounded border border-[#253652] hover:bg-[#1A2840] text-[11px] text-slate-300"
            >
              {copiedKey === 'config' ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" /> Copied
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" /> Copy JSON
                </>
              )}
            </button>
          </div>
          <pre className="p-3 rounded-md bg-[#080D16] border border-[#1E2C42] font-mono text-[11px] text-slate-200 overflow-x-auto leading-relaxed">
            {clientConfigSnippet}
          </pre>
        </div>
      </div>

      {/* Catalog + Live JSON-RPC Tester */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-5 space-y-4">
          {/* Tools List */}
          <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E2C42] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                Tools ({manifest?.tools.length || 0})
              </h2>
              <button
                type="button"
                onClick={() =>
                  void runRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
                }
                className="text-[11px] text-sky-400 hover:underline font-mono"
              >
                tools/list
              </button>
            </div>
            <div className="divide-y divide-[#1E2C42]">
              {(manifest?.tools || []).map((t) => {
                const active = selectedKind === 'tool' && selectedName === t.name;
                return (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => selectTool(t.name)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      active ? 'bg-[#13223A]' : 'hover:bg-[#111A2B]'
                    }`}
                  >
                    <div className="font-mono text-xs font-semibold text-sky-400">{t.name}</div>
                    <p className="mt-1 text-[11px] text-slate-300 leading-relaxed">{t.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Resources List */}
          <div className="rounded-lg border border-[#1E2C42] bg-[#0E1624] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E2C42] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">
                Resources ({manifest?.resources.length || 0})
              </h2>
              <button
                type="button"
                onClick={() =>
                  void runRpc({ jsonrpc: '2.0', id: 3, method: 'resources/list', params: {} })
                }
                className="text-[11px] text-sky-400 hover:underline font-mono"
              >
                resources/list
              </button>
            </div>
            <div className="divide-y divide-[#1E2C42]">
              {(manifest?.resources || []).map((r) => {
                const active = selectedKind === 'resource' && selectedName === r.uri;
                return (
                  <button
                    key={r.uri}
                    type="button"
                    onClick={() => selectResource(r.uri)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      active ? 'bg-[#13223A]' : 'hover:bg-[#111A2B]'
                    }`}
                  >
                    <div className="font-mono text-xs font-semibold text-emerald-400">{r.uri}</div>
                    <div className="text-xs text-slate-200 mt-0.5">{r.name}</div>
                    <p className="mt-0.5 text-[11px] text-slate-400">{r.description}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Live Inspector */}
        <div className="xl:col-span-7 rounded-lg border border-[#1E2C42] bg-[#0E1624] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-mono text-slate-400">
                {selectedKind === 'tool' ? 'tools/call' : 'resources/read'}
              </div>
              <h2 className="font-mono text-sm font-semibold text-slate-100">{selectedName}</h2>
            </div>
            <button
              type="button"
              disabled={running}
              onClick={() => void handleExecute()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 font-semibold text-white whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {running ? 'Executing...' : 'Execute Request'}
            </button>
          </div>

          {selectedKind === 'tool' && (
            <div>
              <label className="block text-slate-400 mb-1.5">Arguments (JSON)</label>
              <textarea
                rows={5}
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                className="w-full p-3 rounded-md bg-[#080D16] border border-[#253652] font-mono text-[11px] text-slate-100 leading-relaxed"
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-md border border-red-500/50 bg-red-950/40 text-red-200">
              {error}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <div className="text-[11px] text-slate-400 mb-1">JSON-RPC Request</div>
              <pre className="p-3 rounded-md bg-[#080D16] border border-[#1E2C42] font-mono text-[11px] text-sky-200 overflow-x-auto max-h-44">
                {requestJson || 'Click "Execute Request" to inspect the live JSON-RPC call.'}
              </pre>
            </div>
            <div>
              <div className="text-[11px] text-slate-400 mb-1">Live Server Response</div>
              <pre className="p-3 rounded-md bg-[#080D16] border border-[#1E2C42] font-mono text-[11px] text-emerald-200 overflow-x-auto max-h-[340px]">
                {responseJson || 'Waiting for MCP execution...'}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
