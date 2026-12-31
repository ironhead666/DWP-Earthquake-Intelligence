import { z } from 'zod';
import { store } from './store.ts';
import { computeStatistics } from './reconciliationService.ts';
import { haversineDistanceKm } from '../utils/geo.ts';

export const MCP_PROTOCOL_VERSION = '2025-03-26';
export const MCP_SERVER_INFO = {
  name: 'dwp-earthquake-intelligence-mcp',
  version: '1.0.0',
  title: 'DWP Earthquake Intelligence MCP Server',
  description:
    'Read-only Model Context Protocol server exposing normalized BMKG & USGS earthquake data, official InaTEWS tsunami status, and IoT seismic sensor telemetry.',
};

interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

interface McpResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_latest_earthquakes',
    description:
      'Return normalized recent earthquakes from BMKG and USGS. Preserves source attribution and never predicts future events.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          enum: ['all', 'indonesia', 'global'],
          description: 'Geographic scope filter (default: all).',
        },
        minMagnitude: {
          type: 'number',
          minimum: -2,
          maximum: 10,
          description: 'Minimum magnitude filter (default: 0).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum number of events to return (default: 10).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_earthquake_details',
    description:
      'Return complete details for a single earthquake event, including original BMKG/USGS source observations, discrepancies, and revision history.',
    inputSchema: {
      type: 'object',
      properties: {
        eventId: {
          type: 'string',
          description: 'Internal normalized event ID (e.g., from get_latest_earthquakes).',
        },
      },
      required: ['eventId'],
      additionalProperties: false,
    },
  },
  {
    name: 'find_nearby_earthquakes',
    description:
      'Find recent normalized earthquakes within a given Haversine distance (km) from a latitude/longitude coordinate.',
    inputSchema: {
      type: 'object',
      properties: {
        latitude: { type: 'number', minimum: -90, maximum: 90 },
        longitude: { type: 'number', minimum: -180, maximum: 180 },
        radiusKm: { type: 'number', minimum: 10, maximum: 2500 },
      },
      required: ['latitude', 'longitude'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_official_tsunami_status',
    description:
      'Return the current official BMKG InaTEWS tsunami status. Missing data (DATA_UNAVAILABLE) must NEVER be interpreted as safe.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'list_seismic_sensors',
    description:
      'List registered seismic sensor stations and health status. Experimental IoT and simulated reference nodes are clearly flagged and are NOT certified warning stations.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['all', 'online', 'degraded', 'offline', 'maintenance'],
          description: 'Optional status filter (default: all).',
        },
      },
      additionalProperties: false,
    },
  },
];

export const MCP_RESOURCES: McpResourceDefinition[] = [
  {
    uri: 'dwp://earthquakes/latest',
    name: 'Latest Earthquakes & Summary Stats',
    description: 'Snapshot of the 15 most recent normalized events and live aggregate statistics.',
    mimeType: 'application/json',
  },
  {
    uri: 'dwp://tsunami/status',
    name: 'Official InaTEWS Tsunami Status',
    description: 'Authoritative tsunami warning state, active bulletins, and mandatory safety notice.',
    mimeType: 'application/json',
  },
  {
    uri: 'dwp://providers/health',
    name: 'External Data Provider Health',
    description: 'Live availability, latency, and rate-limit status for BMKG, USGS, and InaTEWS.',
    mimeType: 'application/json',
  },
];

const jsonRpcSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1).max(120),
  params: z.record(z.string(), z.unknown()).optional(),
});

const latestEqArgsSchema = z.object({
  scope: z.enum(['all', 'indonesia', 'global']).default('all'),
  minMagnitude: z.number().min(-2).max(10).default(0),
  limit: z.number().int().min(1).max(50).default(10),
});

const eqDetailArgsSchema = z.object({
  eventId: z.string().min(1).max(180),
});

const nearbyArgsSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusKm: z.number().min(10).max(2500).default(500),
});

const sensorArgsSchema = z.object({
  status: z.enum(['all', 'online', 'degraded', 'offline', 'maintenance']).default('all'),
});

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

function toolTextResult(data: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
    isError,
  };
}

function executeTool(name: string, rawArgs: Record<string, unknown>) {
  switch (name) {
    case 'get_latest_earthquakes': {
      const parsed = latestEqArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return toolTextResult({ error: 'Invalid arguments', details: parsed.error.flatten() }, true);
      }
      const { scope, minMagnitude, limit } = parsed.data;
      const items = store.events
        .filter((ev) => {
          if (scope === 'indonesia' && ev.regionScope !== 'indonesia') return false;
          if (scope === 'global' && ev.regionScope !== 'global') return false;
          return ev.magnitude >= minMagnitude;
        })
        .slice(0, limit)
        .map((ev) => ({
          id: ev.id,
          magnitude: ev.magnitude,
          magnitudeType: ev.magnitudeType,
          depthKm: ev.depthKm,
          latitude: ev.latitude,
          longitude: ev.longitude,
          locationText: ev.locationText,
          regionScope: ev.regionScope,
          originTimeUtc: ev.originTimeUtc,
          originTimeWib: ev.originTimeWib,
          preferredProvider: ev.preferredProvider,
          reconciled: Boolean(ev.reconciliation),
        }));
      return toolTextResult({
        count: items.length,
        sourceAttribution: ['BMKG', 'USGS'],
        safetyNote: 'Earthquake detection reflects past events only; never a prediction.',
        events: items,
      });
    }

    case 'get_earthquake_details': {
      const parsed = eqDetailArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return toolTextResult({ error: 'Invalid eventId argument.' }, true);
      }
      const ev = store.events.find((e) => e.id === parsed.data.eventId);
      if (!ev) {
        return toolTextResult({ error: `Earthquake event '${parsed.data.eventId}' not found.` }, true);
      }
      return toolTextResult({
        event: {
          ...ev,
          sourceObservations: ev.sourceObservations.map((o) => ({
            provider: o.provider,
            providerEventId: o.providerEventId,
            magnitude: o.magnitude,
            magnitudeType: o.magnitudeType,
            depthKm: o.depthKm,
            latitude: o.latitude,
            longitude: o.longitude,
            originTimeUtc: o.originTimeUtc,
            sourceUrl: o.sourceUrl,
          })),
        },
        officialTsunamiStatus: store.getTsunamiStatus().overallStatus,
      });
    }

    case 'find_nearby_earthquakes': {
      const parsed = nearbyArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return toolTextResult({ error: 'Invalid coordinate arguments.', details: parsed.error.flatten() }, true);
      }
      const { latitude, longitude, radiusKm } = parsed.data;
      const matches = store.events
        .map((ev) => ({
          id: ev.id,
          magnitude: ev.magnitude,
          depthKm: ev.depthKm,
          locationText: ev.locationText,
          originTimeWib: ev.originTimeWib,
          preferredProvider: ev.preferredProvider,
          distanceKm: haversineDistanceKm(latitude, longitude, ev.latitude, ev.longitude),
        }))
        .filter((ev) => ev.distanceKm <= radiusKm)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 25);
      return toolTextResult({
        query: { latitude, longitude, radiusKm },
        count: matches.length,
        events: matches,
      });
    }

    case 'get_official_tsunami_status': {
      const status = store.getTsunamiStatus();
      return toolTextResult({
        overallStatus: status.overallStatus,
        activeWarningCount: status.activeWarnings.length,
        latestBulletin: status.latestBulletin,
        adapterState: status.adapterState,
        lastCheckUtc: status.lastCheckUtc,
        dataSourceNotice: status.dataSourceNotice,
        safetyNotice: status.safetyNotice,
      });
    }

    case 'list_seismic_sensors': {
      const parsed = sensorArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return toolTextResult({ error: 'Invalid status filter.' }, true);
      }
      const items = store.sensors
        .filter((s) => parsed.data.status === 'all' || s.status === parsed.data.status)
        .map((s) => ({
          id: s.id,
          stationCode: s.stationCode,
          name: s.name,
          category: s.category,
          certificationLevel: s.certificationLevel,
          isSimulatedReference: s.isSimulatedReference,
          status: s.status,
          latitude: s.latitude,
          longitude: s.longitude,
          provinceOrRegion: s.provinceOrRegion,
          signalQualityPct: s.signalQualityPct,
          batteryPct: s.batteryPct,
          lastCommunicationUtc: s.lastCommunicationUtc,
          mqttTopics: s.mqttTopics,
        }));
      return toolTextResult({
        count: items.length,
        disclaimer:
          'Experimental IoT and reference lab nodes are NOT certified early warning stations.',
        sensors: items,
      });
    }

    default:
      return null;
  }
}

function readResource(uri: string) {
  switch (uri) {
    case 'dwp://earthquakes/latest':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                statistics: computeStatistics(store.events),
                latest: store.events.slice(0, 15).map((e) => ({
                  id: e.id,
                  magnitude: e.magnitude,
                  depthKm: e.depthKm,
                  locationText: e.locationText,
                  originTimeUtc: e.originTimeUtc,
                  preferredProvider: e.preferredProvider,
                })),
              },
              null,
              2
            ),
          },
        ],
      };
    case 'dwp://tsunami/status':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(store.getTsunamiStatus(), null, 2),
          },
        ],
      };
    case 'dwp://providers/health':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                providers: Object.values(store.providerHealth),
                checkedAtUtc: new Date().toISOString(),
              },
              null,
              2
            ),
          },
        ],
      };
    default:
      return null;
  }
}

export function handleMcpJsonRpc(body: unknown): JsonRpcResponse {
  const parsed = jsonRpcSchema.safeParse(body);
  if (!parsed.success) {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request envelope.' },
    };
  }

  const { id = null, method, params = {} } = parsed.data;

  switch (method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: MCP_SERVER_INFO,
        },
      };

    case 'notifications/initialized':
      return { jsonrpc: '2.0', id, result: {} };

    case 'ping':
      return { jsonrpc: '2.0', id, result: {} };

    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };

    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : '';
      const rawArgs =
        params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
          ? (params.arguments as Record<string, unknown>)
          : {};
      if (!name) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Missing required parameter: name' },
        };
      }
      const out = executeTool(name, rawArgs);
      if (!out) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Unknown MCP tool: ${name}` },
        };
      }
      return { jsonrpc: '2.0', id, result: out };
    }

    case 'resources/list':
      return { jsonrpc: '2.0', id, result: { resources: MCP_RESOURCES } };

    case 'resources/read': {
      const uri = typeof params.uri === 'string' ? params.uri : '';
      if (!uri) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Missing required parameter: uri' },
        };
      }
      const out = readResource(uri);
      if (!out) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32002, message: `Resource not found: ${uri}` },
        };
      }
      return { jsonrpc: '2.0', id, result: out };
    }

    default:
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
  }
}

export function getMcpManifest() {
  return {
    protocolVersion: MCP_PROTOCOL_VERSION,
    transport: 'Streamable HTTP (JSON-RPC 2.0)',
    endpoint: '/mcp',
    accessMode: 'read_only',
    serverInfo: MCP_SERVER_INFO,
    tools: MCP_TOOLS,
    resources: MCP_RESOURCES,
  };
}
