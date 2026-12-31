import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import helmet from 'helmet';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { store } from './server/services/store.ts';
import {
  authenticateUser,
  claimInitialAdmin,
  hasRole,
  issueRefreshToken,
  listUsers,
  registerUser,
  requiresAdminBootstrap,
  revokeRefreshToken,
  rotateRefreshToken,
  signAccessToken,
  updateUserRole,
  verifyAccessToken,
} from './server/services/authService.ts';
import { computeStatistics } from './server/services/reconciliationService.ts';
import { generateEarthquakeAnalysis, isGeminiConfigured } from './server/services/aiService.ts';
import { getMcpManifest, handleMcpJsonRpc } from './server/services/mcpServer.ts';
import { haversineDistanceKm } from './server/utils/geo.ts';
import type { RoleName, TsunamiStatusCode, UserSummary } from './src/types/seismic.ts';

interface AuthRequest extends Request {
  user?: UserSummary;
}

const PORT = Number(process.env.PORT || 3000);
const app = express();
const server = http.createServer(app);

// Security headers (relaxed CSP in dev to allow Vite HMR/inline dev assets & Leaflet map tiles)
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);
app.use(express.json({ limit: '1mb' }));

// Simple per-IP in-memory rate limiter for API routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
app.use('/api/', (req: Request, res: Response, next: NextFunction) => {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  bucket.count++;
  if (bucket.count > 180) {
    res.status(429).json({ error: 'Rate limit exceeded. Please wait before retrying.' });
    return;
  }
  next();
});

// WebSocket Hub (/ws/v1/earthquakes, /ws/v1/tsunami, /ws/v1/sensors, /ws/v1/notifications)
const wss = new WebSocketServer({ server });
const wsClients = new Map<WebSocket, string>();

wss.on('connection', (socket, req) => {
  const rawUrl = req.url || '/';
  const pathname = rawUrl.split('?')[0];
  let channel = 'all';
  if (pathname.startsWith('/ws/v1/earthquakes')) channel = 'earthquakes';
  else if (pathname.startsWith('/ws/v1/tsunami')) channel = 'tsunami';
  else if (pathname.startsWith('/ws/v1/sensors')) channel = 'sensors';
  else if (pathname.startsWith('/ws/v1/notifications')) channel = 'notifications';

  wsClients.set(socket, channel);
  socket.send(
    JSON.stringify({
      type: 'connection.established',
      channel,
      timestampUtc: new Date().toISOString(),
    })
  );

  socket.on('message', (msg) => {
    try {
      const parsed = JSON.parse(String(msg));
      if (parsed?.type === 'ping') {
        socket.send(JSON.stringify({ type: 'pong', timestampUtc: new Date().toISOString() }));
      }
    } catch {
      // Ignore malformed client heartbeat messages
    }
  });

  socket.on('close', () => {
    wsClients.delete(socket);
  });
});

store.setBroadcaster((channel, eventType, payload) => {
  const message = JSON.stringify({
    type: eventType,
    channel,
    payload,
    timestampUtc: new Date().toISOString(),
  });
  for (const [client, clientChannel] of wsClients.entries()) {
    if (client.readyState === WebSocket.OPEN && (clientChannel === 'all' || clientChannel === channel)) {
      client.send(message);
    }
  }
});

// Auth middleware
function attachUser(req: AuthRequest, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const user = verifyAccessToken(token);
    if (user) req.user = user;
  }
  next();
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  next();
}

function requireRoles(...roles: RoleName[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !hasRole(req.user, roles)) {
      res.status(403).json({ error: 'Insufficient role permissions for this operation.' });
      return;
    }
    next();
  };
}

app.use('/api/v1', attachUser);

// --------------------
// Authentication Routes
// --------------------
const authSchema = z.object({
  email: z.string().email().max(180),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120).optional(),
});

app.get('/api/v1/auth/status', (_req, res) => {
  res.json({ requiresBootstrap: requiresAdminBootstrap() });
});

app.post('/api/v1/auth/bootstrap-admin', (req, res) => {
  const parsed = authSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input. Provide valid email and password (min 8 characters).' });
    return;
  }
  try {
    const user = claimInitialAdmin(
      parsed.data.email,
      parsed.data.fullName || 'DWP Super Admin',
      parsed.data.password
    );
    const accessToken = signAccessToken(user);
    const refreshToken = issueRefreshToken(user.id);
    store.addAudit(user.email, user.role, 'auth.bootstrap_admin', 'users', user.id, 'Initial administrator claimed');
    res.status(201).json({ user, accessToken, refreshToken });
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Bootstrap unavailable.' });
  }
});

app.post('/api/v1/auth/register', (req, res) => {
  const parsed = authSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid registration payload.' });
    return;
  }
  try {
    const user = registerUser(
      parsed.data.email,
      parsed.data.fullName || parsed.data.email.split('@')[0],
      parsed.data.password
    );
    const accessToken = signAccessToken(user);
    const refreshToken = issueRefreshToken(user.id);
    store.addAudit(user.email, user.role, 'auth.register', 'users', user.id, 'New viewer account registered');
    res.status(201).json({ user, accessToken, refreshToken });
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
  }
});

app.post('/api/v1/auth/login', (req, res) => {
  const parsed = authSchema.omit({ fullName: true }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid email or password format.' });
    return;
  }
  const user = authenticateUser(parsed.data.email, parsed.data.password);
  if (!user) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const accessToken = signAccessToken(user);
  const refreshToken = issueRefreshToken(user.id);
  store.addAudit(user.email, user.role, 'auth.login', 'users', user.id, 'User authenticated');
  res.json({ user, accessToken, refreshToken });
});

app.post('/api/v1/auth/refresh', (req, res) => {
  const token = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
  if (!token) {
    res.status(400).json({ error: 'Refresh token is required.' });
    return;
  }
  const rotated = rotateRefreshToken(token);
  if (!rotated) {
    res.status(401).json({ error: 'Refresh token invalid or expired.' });
    return;
  }
  res.json(rotated);
});

app.post('/api/v1/auth/logout', (req, res) => {
  const token = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : '';
  if (token) revokeRefreshToken(token);
  res.json({ ok: true });
});

app.get('/api/v1/auth/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.user });
});

// --------------------
// Earthquake Routes
// --------------------
app.get('/api/v1/earthquakes', (req, res) => {
  const scope = typeof req.query.scope === 'string' ? req.query.scope : 'all';
  const source = typeof req.query.source === 'string' ? req.query.source : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const minMag = req.query.minMag != null ? Number(req.query.minMag) : -5;
  const maxMag = req.query.maxMag != null ? Number(req.query.maxMag) : 12;
  const hours = req.query.hours != null ? Number(req.query.hours) : 720;
  const sortBy = typeof req.query.sort === 'string' ? req.query.sort : 'newest';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(250, Math.max(1, Number(req.query.limit || 200)));

  const cutoffMs = Date.now() - hours * 3600 * 1000;

  let filtered = store.events.filter((ev) => {
    if (scope === 'indonesia' && ev.regionScope !== 'indonesia') return false;
    if (scope === 'global' && ev.regionScope !== 'global') return false;
    if (source === 'BMKG' && !ev.sourceObservations.some((o) => o.provider === 'BMKG')) return false;
    if (source === 'USGS' && !ev.sourceObservations.some((o) => o.provider === 'USGS')) return false;
    if (source === 'reconciled' && !ev.reconciliation) return false;
    if (Number.isFinite(minMag) && ev.magnitude < minMag) return false;
    if (Number.isFinite(maxMag) && ev.magnitude > maxMag) return false;
    if (Number.isFinite(hours) && new Date(ev.originTimeUtc).getTime() < cutoffMs) return false;
    if (search && !ev.locationText.toLowerCase().includes(search) && !ev.id.toLowerCase().includes(search)) {
      return false;
    }
    return true;
  });

  if (sortBy === 'magnitude_desc') {
    filtered = [...filtered].sort((a, b) => b.magnitude - a.magnitude);
  } else if (sortBy === 'depth_asc') {
    filtered = [...filtered].sort((a, b) => a.depthKm - b.depthKm);
  } else {
    filtered = [...filtered].sort(
      (a, b) => new Date(b.originTimeUtc).getTime() - new Date(a.originTimeUtc).getTime()
    );
  }

  const total = filtered.length;
  const start = (page - 1) * limit;
  const items = filtered.slice(start, start + limit);

  res.json({
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    statistics: computeStatistics(store.events),
  });
});

app.get('/api/v1/earthquakes/latest', (_req, res) => {
  res.json({ event: store.events[0] ?? null });
});

app.get('/api/v1/earthquakes/statistics', (_req, res) => {
  res.json(computeStatistics(store.events));
});

app.get('/api/v1/earthquakes/nearby', (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  const radiusKm = Math.min(2000, Math.max(10, Number(req.query.radiusKm || 500)));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    res.status(400).json({ error: 'Valid lat and lon query parameters are required.' });
    return;
  }
  const nearby = store.events
    .map((ev) => ({ ...ev, distanceKm: haversineDistanceKm(lat, lon, ev.latitude, ev.longitude) }))
    .filter((ev) => ev.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 50);
  res.json({ items: nearby, radiusKm });
});

app.get('/api/v1/earthquakes/:eventId', (req, res) => {
  const ev = store.events.find((e) => e.id === req.params.eventId);
  if (!ev) {
    res.status(404).json({ error: 'Earthquake event not found.' });
    return;
  }
  res.json({ event: ev });
});

app.get('/api/v1/earthquakes/:eventId/sources', (req, res) => {
  const ev = store.events.find((e) => e.id === req.params.eventId);
  if (!ev) {
    res.status(404).json({ error: 'Earthquake event not found.' });
    return;
  }
  res.json({ sources: ev.sourceObservations, reconciliation: ev.reconciliation });
});

app.get('/api/v1/earthquakes/:eventId/history', (req, res) => {
  const ev = store.events.find((e) => e.id === req.params.eventId);
  if (!ev) {
    res.status(404).json({ error: 'Earthquake event not found.' });
    return;
  }
  res.json({ history: ev.revisionHistory });
});

app.post('/api/v1/earthquakes/:eventId/analysis', async (req, res) => {
  const ev = store.events.find((e) => e.id === req.params.eventId);
  if (!ev) {
    res.status(404).json({ error: 'Earthquake event not found.' });
    return;
  }
  const language = req.body?.language === 'id' ? 'id' : 'en';
  try {
    const analysis = await generateEarthquakeAnalysis(ev, store.getTsunamiStatus(), language);
    res.json({ analysis });
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 502;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Unable to generate AI seismic analysis.',
    });
  }
});

// --------------------
// Tsunami Routes (InaTEWS Foundation)
// --------------------
app.get('/api/v1/tsunami/status', (_req, res) => {
  res.json(store.getTsunamiStatus());
});

app.get('/api/v1/tsunami/warnings', (_req, res) => {
  res.json({ items: store.tsunamiBulletins });
});

app.get('/api/v1/tsunami/warnings/active', (_req, res) => {
  res.json({ items: store.getTsunamiStatus().activeWarnings });
});

app.get('/api/v1/tsunami/history', (_req, res) => {
  res.json({ items: store.tsunamiBulletins });
});

const bulletinSchema = z.object({
  earthquakeEventId: z.string().nullable().optional(),
  issuingAuthority: z.string().min(2).max(160).default('BMKG InaTEWS'),
  officialBulletinId: z.string().min(3).max(128),
  status: z.enum([
    'WARNING_ACTIVE',
    'NO_WARNING_CONFIRMED',
    'UNDER_EVALUATION',
    'WARNING_CANCELLED',
    'DATA_UNAVAILABLE',
  ]),
  warningLevel: z.string().min(2).max(64),
  headline: z.string().min(5).max(280),
  originalContent: z.string().min(5).max(4000),
  sourceUrl: z.string().url().refine((u) => u.startsWith('https://') || u.startsWith('http://'), {
    message: 'Source URL must use http or https.',
  }),
  affectedZones: z
    .array(
      z.object({
        regionName: z.string().min(1).max(120),
        province: z.string().min(1).max(120),
        warningLevel: z.enum(['AWAS', 'SIAGA', 'WASPADA', 'INFO']),
        estimatedArrivalUtc: z.string().nullable().optional(),
        estimatedWaveHeightM: z.number().min(0).max(50).nullable().optional(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      })
    )
    .default([]),
});

app.post(
  '/api/v1/admin/tsunami/bulletins',
  requireAuth,
  requireRoles('super_admin', 'admin', 'operator'),
  (req: AuthRequest, res) => {
    const parsed = bulletinSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid bulletin payload.', details: parsed.error.flatten() });
      return;
    }
    const now = new Date().toISOString();
    const bulletin = store.createTsunamiBulletin(
      {
        earthquakeEventId: parsed.data.earthquakeEventId ?? null,
        issuingAuthority: parsed.data.issuingAuthority,
        officialBulletinId: parsed.data.officialBulletinId,
        status: parsed.data.status,
        warningLevel: parsed.data.warningLevel,
        headline: parsed.data.headline,
        originalContent: parsed.data.originalContent,
        sourceUrl: parsed.data.sourceUrl,
        publishedAtUtc: now,
        cancelledAtUtc: parsed.data.status === 'WARNING_CANCELLED' ? now : null,
        verifiedBy: req.user!.email,
        affectedZones: parsed.data.affectedZones.map((z) => ({
          ...z,
          estimatedArrivalUtc: z.estimatedArrivalUtc ?? null,
          estimatedWaveHeightM: z.estimatedWaveHeightM ?? null,
        })),
      },
      req.user!.email,
      req.user!.role
    );
    res.status(201).json({ bulletin });
  }
);

app.post(
  '/api/v1/admin/tsunami/bulletins/:id/update',
  requireAuth,
  requireRoles('super_admin', 'admin', 'operator'),
  (req: AuthRequest, res) => {
    const status = req.body?.status as TsunamiStatusCode;
    const warningLevel = typeof req.body?.warningLevel === 'string' ? req.body.warningLevel : 'UPDATED';
    const summary = typeof req.body?.summary === 'string' ? req.body.summary : 'Official status updated.';
    const updated = store.updateTsunamiBulletin(
      String(req.params.id),
      status,
      warningLevel,
      summary,
      req.user!.email,
      req.user!.role
    );
    if (!updated) {
      res.status(404).json({ error: 'Bulletin not found.' });
      return;
    }
    res.json({ bulletin: updated });
  }
);

// --------------------
// IoT Sensor Routes
// --------------------
app.get('/api/v1/sensors', (_req, res) => {
  res.json({ items: store.sensors });
});

app.get('/api/v1/sensors/:sensorId', (req, res) => {
  const sensor = store.sensors.find((s) => s.id === req.params.sensorId);
  if (!sensor) {
    res.status(404).json({ error: 'Sensor not found.' });
    return;
  }
  res.json({ sensor, history: store.sensorHistory.get(sensor.id) || [] });
});

const registerSensorSchema = z.object({
  stationCode: z.string().min(3).max(40),
  name: z.string().min(2).max(120),
  category: z.enum([
    'professional_seismic',
    'accelerometer_station',
    'raspberry_pi_experimental',
    'esp32_sensor_node',
    'external_authorized',
  ]),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  elevationM: z.number().min(-500).max(9000).default(10),
  provinceOrRegion: z.string().min(2).max(100),
  samplingFrequencyHz: z.number().min(1).max(1000).default(100),
  firmwareVersion: z.string().min(1).max(40).default('1.0.0'),
});

app.post(
  '/api/v1/sensors',
  requireAuth,
  requireRoles('super_admin', 'admin', 'operator'),
  (req: AuthRequest, res) => {
    const parsed = registerSensorSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sensor registration payload.', details: parsed.error.flatten() });
      return;
    }
    const created = store.registerSensor(parsed.data, req.user!.email, req.user!.role);
    res.status(201).json(created);
  }
);

const telemetrySchema = z.object({
  pgaMs2: z.number().min(0).max(50),
  pgvCms: z.number().min(0).max(500),
  channelZ: z.array(z.number()).min(4).max(256),
  channelN: z.array(z.number()).min(4).max(256),
  channelE: z.array(z.number()).min(4).max(256),
  signalQualityPct: z.number().min(0).max(100),
  batteryPct: z.number().min(0).max(100).nullable().optional(),
  temperatureC: z.number().min(-50).max(100).nullable().optional(),
  nonce: z.string().min(6).max(128),
});

app.post('/api/v1/sensors/:sensorId/telemetry', (req: AuthRequest, res) => {
  const parsed = telemetrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid telemetry payload.', details: parsed.error.flatten() });
    return;
  }
  const deviceToken = typeof req.headers['x-device-token'] === 'string' ? req.headers['x-device-token'] : undefined;
  const allowAdminSession = Boolean(req.user && hasRole(req.user, ['super_admin', 'admin', 'operator']));
  try {
    const reading = store.ingestSensorTelemetry(
      String(req.params.sensorId),
      {
        ...parsed.data,
        batteryPct: parsed.data.batteryPct ?? null,
        temperatureC: parsed.data.temperatureC ?? null,
      },
      deviceToken,
      allowAdminSession
    );
    res.status(201).json({ reading });
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 400;
    res.status(status).json({ error: err instanceof Error ? err.message : 'Telemetry rejected.' });
  }
});

// --------------------
// Notification Routes
// --------------------
app.get('/api/v1/notifications', (_req, res) => {
  res.json({ items: store.notifications, preferences: store.preferences });
});

app.patch('/api/v1/notifications/preferences', requireAuth, (req: AuthRequest, res) => {
  const body = req.body || {};
  store.preferences = {
    ...store.preferences,
    minMagnitudeIndonesia:
      typeof body.minMagnitudeIndonesia === 'number'
        ? body.minMagnitudeIndonesia
        : store.preferences.minMagnitudeIndonesia,
    minMagnitudeGlobal:
      typeof body.minMagnitudeGlobal === 'number'
        ? body.minMagnitudeGlobal
        : store.preferences.minMagnitudeGlobal,
    enableIndonesia:
      typeof body.enableIndonesia === 'boolean'
        ? body.enableIndonesia
        : store.preferences.enableIndonesia,
    enableGlobal:
      typeof body.enableGlobal === 'boolean' ? body.enableGlobal : store.preferences.enableGlobal,
    enableSensorOffline:
      typeof body.enableSensorOffline === 'boolean'
        ? body.enableSensorOffline
        : store.preferences.enableSensorOffline,
    channels: body.channels
      ? { ...store.preferences.channels, ...body.channels }
      : store.preferences.channels,
  };
  store.addAudit(req.user!.email, req.user!.role, 'notifications.preferences.updated', 'notification_preferences', req.user!.id, 'Updated alert filtering preferences');
  res.json({ preferences: store.preferences });
});

app.post('/api/v1/notifications/:id/read', (req, res) => {
  const item = store.notifications.find((n) => n.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  item.read = true;
  res.json({ notification: item });
});

// --------------------
// System & Admin Routes
// --------------------
app.get('/api/v1/providers', (_req, res) => {
  res.json({
    providers: Object.values(store.providerHealth),
    geminiConfigured: isGeminiConfigured(),
  });
});

app.post('/api/v1/admin/providers/sync', requireAuth, requireRoles('super_admin', 'admin', 'operator'), async (req: AuthRequest, res) => {
  const result = await store.syncProviders();
  store.addAudit(
    req.user!.email,
    req.user!.role,
    'providers.manual_sync',
    'earthquake_sources',
    'all',
    `Manual sync triggered: +${result.createdCount} new, ${result.updatedCount} revised, ${result.reconciledCount} reconciled`
  );
  res.json(result);
});

app.get('/api/v1/admin/system/health', (_req, res) => {
  res.json({
    status: 'operational',
    uptimeSec: Math.round(process.uptime()),
    providers: Object.values(store.providerHealth),
    geminiConfigured: isGeminiConfigured(),
    activeWsClients: wsClients.size,
    eventCount: store.events.length,
    sensorCount: store.sensors.length,
    timestampUtc: new Date().toISOString(),
  });
});

app.get('/api/v1/admin/providers/logs', requireAuth, requireRoles('super_admin', 'admin', 'operator', 'analyst'), (_req, res) => {
  res.json({ items: store.syncLogs });
});

app.get('/api/v1/admin/audit-logs', requireAuth, requireRoles('super_admin', 'admin', 'analyst'), (_req, res) => {
  res.json({ items: store.auditLogs });
});

app.get('/api/v1/admin/users', requireAuth, requireRoles('super_admin', 'admin'), (_req, res) => {
  res.json({ items: listUsers() });
});

app.patch('/api/v1/admin/users/:userId/role', requireAuth, requireRoles('super_admin'), (req: AuthRequest, res) => {
  const roleSchema = z.enum(['super_admin', 'admin', 'operator', 'analyst', 'viewer']);
  const parsed = roleSchema.safeParse(req.body?.role);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid role.' });
    return;
  }
  const updated = updateUserRole(String(req.params.userId), parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  store.addAudit(req.user!.email, req.user!.role, 'users.role_updated', 'users', updated.id, `Changed role of ${updated.email} to ${updated.role}`);
  res.json({ user: updated });
});

app.get('/api/v1/admin/settings', (_req, res) => {
  res.json({
    settings: {
      ...store.settings,
      geminiConfigured: isGeminiConfigured(),
    },
  });
});

// --------------------
// MCP Server (Model Context Protocol, Read-Only JSON-RPC 2.0)
// --------------------
const mcpRateBuckets = new Map<string, { count: number; resetAt: number }>();

app.use('/mcp', (req: Request, res: Response, next: NextFunction) => {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const bucket = mcpRateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    mcpRateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  bucket.count++;
  if (bucket.count > 120) {
    res.status(429).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32000, message: 'MCP rate limit exceeded.' },
    });
    return;
  }
  next();
});

app.get('/mcp/manifest', (_req, res) => {
  res.json(getMcpManifest());
});

app.get('/mcp', (_req, res) => {
  res.json({
    ...getMcpManifest(),
    usage: 'Send HTTP POST with a JSON-RPC 2.0 payload (e.g. initialize, tools/list, tools/call, resources/list, resources/read).',
  });
});

app.post('/mcp', (req, res) => {
  const response = handleMcpJsonRpc(req.body);
  res.json(response);
});

// --------------------
// Boot & Vite Integration
// --------------------
async function start(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`DWP Earthquake Intelligence listening on http://localhost:${PORT}`);
    // Initial non-blocking live provider sync
    void store.syncProviders();
    // Conservative recurring polling respecting BMKG ≤60 req/min rate limit
    setInterval(() => {
      void store.syncProviders();
    }, 90_000);
  });
}

void start();
