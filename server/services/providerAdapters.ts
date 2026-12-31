import type { ProviderHealthRecord, SourceObservation } from '../../src/types/seismic.ts';
import {
  formatUtcToWib,
  parseBmkgCoordinate,
  parseBmkgDepthKm,
  parseBmkgMagnitude,
} from '../utils/geo.ts';

interface BmkgRawItem {
  Tanggal?: string;
  Jam?: string;
  DateTime?: string;
  Coordinates?: string;
  Lintang?: string;
  Bujur?: string;
  Magnitude?: string | number;
  Kedalaman?: string | number;
  Wilayah?: string;
  Potensi?: string;
  Dirasakan?: string;
  Shakemap?: string;
}

interface UsgsFeature {
  id: string;
  properties: {
    mag: number | null;
    place: string | null;
    time: number;
    updated: number;
    url: string | null;
    detail: string | null;
    felt: number | null;
    cdi: number | null;
    mmi: number | null;
    tsunami: number;
    magType: string | null;
    title: string | null;
  };
  geometry: {
    type: string;
    coordinates: [number, number, number];
  };
}

const BMKG_BASE = process.env.BMKG_BASE_URL || 'https://data.bmkg.go.id/DataMKG/TEWS';
const USGS_FEED =
  process.env.USGS_FEED_URL ||
  'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';

async function fetchJsonWithTimeout(url: string, timeoutMs = 12000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'DWP-Earthquake-Intelligence/1.0',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function normalizeBmkgItem(item: BmkgRawItem, sourceUrl: string, receivedAt: string): SourceObservation | null {
  const coords = parseBmkgCoordinate(item.Coordinates || '');
  if (!coords) return null;

  let originUtc = receivedAt;
  if (item.DateTime) {
    const parsed = new Date(item.DateTime);
    if (!Number.isNaN(parsed.getTime())) {
      originUtc = parsed.toISOString();
    }
  }

  const mag = parseBmkgMagnitude(item.Magnitude);
  const depth = parseBmkgDepthKm(item.Kedalaman);
  const providerEventId = `bmkg-${originUtc.replace(/[-:.TZ]/g, '').slice(0, 14)}-${coords.lat.toFixed(2)}-${coords.lon.toFixed(2)}`;
  const shakemapUrl = item.Shakemap
    ? `https://static.bmkg.go.id/${encodeURIComponent(item.Shakemap).replace(/%2F/g, '/')}`
    : null;

  return {
    id: `obs-${providerEventId}`,
    eventId: '',
    provider: 'BMKG',
    providerEventId,
    originTimeUtc: originUtc,
    originTimeWib: formatUtcToWib(originUtc),
    latitude: coords.lat,
    longitude: coords.lon,
    depthKm: depth,
    magnitude: mag,
    magnitudeType: 'Mw',
    locationText: item.Wilayah || 'Indonesia Region',
    regionLabel: 'Indonesia',
    tsunamiFlagRaw: item.Potensi || null,
    feltReportRaw: item.Dirasakan || null,
    mmi: null,
    shakemapUrl,
    sourceUrl,
    rawPayload: item as Record<string, unknown>,
    firstReceivedAt: receivedAt,
    lastUpdatedAt: receivedAt,
  };
}

export async function fetchBmkgObservations(): Promise<{
  observations: SourceObservation[];
  health: ProviderHealthRecord;
}> {
  const started = Date.now();
  const attemptUtc = new Date().toISOString();
  const endpoints = [
    `${BMKG_BASE}/autogempa.json`,
    `${BMKG_BASE}/gempaterkini.json`,
    `${BMKG_BASE}/gempadirasakan.json`,
  ];

  const byId = new Map<string, SourceObservation>();
  const errors: string[] = [];

  for (const url of endpoints) {
    try {
      const json = (await fetchJsonWithTimeout(url, 10000)) as {
        Infogempa?: { gempa?: BmkgRawItem | BmkgRawItem[] };
      };
      const raw = json?.Infogempa?.gempa;
      const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
      for (const item of list) {
        const obs = normalizeBmkgItem(item, url, attemptUtc);
        if (obs && !byId.has(obs.providerEventId)) {
          byId.set(obs.providerEventId, obs);
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  const latencyMs = Date.now() - started;
  const observations = Array.from(byId.values());
  const status: ProviderHealthRecord['status'] =
    observations.length > 0 && errors.length === 0
      ? 'healthy'
      : observations.length > 0
        ? 'degraded'
        : 'unavailable';

  return {
    observations,
    health: {
      provider: 'BMKG',
      name: 'BMKG Indonesia Public Feed',
      endpoint: `${BMKG_BASE} (autogempa / gempaterkini / gempadirasakan)`,
      status,
      lastAttemptUtc: attemptUtc,
      lastSuccessUtc: observations.length > 0 ? attemptUtc : null,
      latencyMs,
      eventsFetched: observations.length,
      rateLimitNote: 'Conservative polling (≤60 req/min/IP per BMKG policy)',
      lastError: errors.length > 0 ? errors.join(' | ') : null,
    },
  };
}

export async function fetchUsgsObservations(feedUrl = USGS_FEED): Promise<{
  observations: SourceObservation[];
  health: ProviderHealthRecord;
}> {
  const started = Date.now();
  const attemptUtc = new Date().toISOString();
  try {
    const json = (await fetchJsonWithTimeout(feedUrl, 12000)) as {
      features?: UsgsFeature[];
    };
    const features = Array.isArray(json?.features) ? json.features : [];
    const observations: SourceObservation[] = [];

    for (const f of features) {
      if (!f?.geometry?.coordinates || f.properties?.mag == null) continue;
      const [lon, lat, depth] = f.geometry.coordinates;
      const originUtc = new Date(f.properties.time).toISOString();
      observations.push({
        id: `obs-usgs-${f.id}`,
        eventId: '',
        provider: 'USGS',
        providerEventId: f.id,
        originTimeUtc: originUtc,
        originTimeWib: formatUtcToWib(originUtc),
        latitude: Number(lat.toFixed(4)),
        longitude: Number(lon.toFixed(4)),
        depthKm: Number(Math.max(0, depth ?? 10).toFixed(1)),
        magnitude: Number(f.properties.mag.toFixed(2)),
        magnitudeType: f.properties.magType || 'ml',
        locationText: f.properties.place || 'Unknown Location',
        regionLabel: 'Global',
        tsunamiFlagRaw: f.properties.tsunami,
        feltReportRaw:
          f.properties.felt != null
            ? `${f.properties.felt} DYFI felt reports${f.properties.cdi ? ` (CDI ${f.properties.cdi})` : ''}`
            : null,
        mmi: f.properties.mmi ?? null,
        shakemapUrl: null,
        sourceUrl: f.properties.url || feedUrl,
        rawPayload: f.properties as unknown as Record<string, unknown>,
        firstReceivedAt: attemptUtc,
        lastUpdatedAt: new Date(f.properties.updated || f.properties.time).toISOString(),
      });
    }

    // Prioritize significant and recent events to keep payload crisp
    observations.sort(
      (a, b) => new Date(b.originTimeUtc).getTime() - new Date(a.originTimeUtc).getTime()
    );

    const trimmed = observations.slice(0, 220);
    return {
      observations: trimmed,
      health: {
        provider: 'USGS',
        name: 'USGS Earthquake Hazards GeoJSON',
        endpoint: feedUrl,
        status: 'healthy',
        lastAttemptUtc: attemptUtc,
        lastSuccessUtc: attemptUtc,
        latencyMs: Date.now() - started,
        eventsFetched: trimmed.length,
        rateLimitNote: 'GeoJSON summary feed cached server-side',
        lastError: null,
      },
    };
  } catch (err) {
    return {
      observations: [],
      health: {
        provider: 'USGS',
        name: 'USGS Earthquake Hazards GeoJSON',
        endpoint: feedUrl,
        status: 'unavailable',
        lastAttemptUtc: attemptUtc,
        lastSuccessUtc: null,
        latencyMs: Date.now() - started,
        eventsFetched: 0,
        rateLimitNote: 'GeoJSON summary feed cached server-side',
        lastError: err instanceof Error ? err.message : String(err),
      },
    };
  }
}
