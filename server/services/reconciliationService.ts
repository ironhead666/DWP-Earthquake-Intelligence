import crypto from 'crypto';
import type {
  EarthquakeStatistics,
  EventRevision,
  NormalizedEarthquakeEvent,
  SourceObservation,
} from '../../src/types/seismic.ts';
import { haversineDistanceKm, isIndonesiaRegion } from '../utils/geo.ts';

export interface ReconciliationResult {
  events: NormalizedEarthquakeEvent[];
  createdCount: number;
  updatedCount: number;
  reconciledCount: number;
}

export function reconcileObservations(
  existingEvents: NormalizedEarthquakeEvent[],
  incoming: SourceObservation[],
  windowSec = 120,
  radiusKm = 150
): ReconciliationResult {
  const byId = new Map<string, NormalizedEarthquakeEvent>();
  const obsKeyToEventId = new Map<string, string>();

  for (const ev of existingEvents) {
    byId.set(ev.id, structuredClone(ev));
    for (const obs of ev.sourceObservations) {
      obsKeyToEventId.set(`${obs.provider}:${obs.providerEventId}`, ev.id);
    }
  }

  let createdCount = 0;
  let updatedCount = 0;
  let reconciledCount = 0;

  for (const obs of incoming) {
    const obsKey = `${obs.provider}:${obs.providerEventId}`;
    const existingEventId = obsKeyToEventId.get(obsKey);

    if (existingEventId && byId.has(existingEventId)) {
      const target = byId.get(existingEventId)!;
      const idx = target.sourceObservations.findIndex(
        (o) => o.provider === obs.provider && o.providerEventId === obs.providerEventId
      );
      if (idx >= 0) {
        const prev = target.sourceObservations[idx];
        const magChanged = Math.abs(prev.magnitude - obs.magnitude) >= 0.05;
        const depthChanged = Math.abs(prev.depthKm - obs.depthKm) >= 1;
        if (magChanged || depthChanged) {
          const revision: EventRevision = {
            id: crypto.randomUUID(),
            eventId: target.id,
            revisionNumber: target.revisionHistory.length + 1,
            provider: obs.provider,
            changeSummary: `${obs.provider} revised event parameters (M ${prev.magnitude.toFixed(1)} → ${obs.magnitude.toFixed(1)}, depth ${prev.depthKm.toFixed(1)} → ${obs.depthKm.toFixed(1)} km)`,
            previousMagnitude: prev.magnitude,
            newMagnitude: obs.magnitude,
            previousDepthKm: prev.depthKm,
            newDepthKm: obs.depthKm,
            recordedAt: new Date().toISOString(),
          };
          target.revisionHistory.push(revision);
          target.sourceObservations[idx] = { ...obs, eventId: target.id, firstReceivedAt: prev.firstReceivedAt };
          if (target.preferredProvider === obs.provider) {
            target.magnitude = obs.magnitude;
            target.depthKm = obs.depthKm;
            target.latitude = obs.latitude;
            target.longitude = obs.longitude;
            target.lastUpdatedAt = obs.lastUpdatedAt;
          }
          updatedCount++;
        }
      }
      continue;
    }

    // Attempt cross-provider proximity + time-window candidate reconciliation
    const obsTimeMs = new Date(obs.originTimeUtc).getTime();
    let matchedEvent: NormalizedEarthquakeEvent | null = null;
    let bestTimeDelta = Infinity;
    let bestDistDelta = Infinity;

    for (const ev of byId.values()) {
      const hasSameProvider = ev.sourceObservations.some((o) => o.provider === obs.provider);
      if (hasSameProvider) continue;

      const evTimeMs = new Date(ev.originTimeUtc).getTime();
      const timeDeltaSec = Math.abs(obsTimeMs - evTimeMs) / 1000;
      if (timeDeltaSec > windowSec) continue;

      const distKm = haversineDistanceKm(obs.latitude, obs.longitude, ev.latitude, ev.longitude);
      if (distKm > radiusKm) continue;

      if (distKm < bestDistDelta) {
        bestDistDelta = distKm;
        bestTimeDelta = timeDeltaSec;
        matchedEvent = ev;
      }
    }

    if (matchedEvent) {
      const linkedObs: SourceObservation = { ...obs, eventId: matchedEvent.id };
      matchedEvent.sourceObservations.push(linkedObs);
      obsKeyToEventId.set(obsKey, matchedEvent.id);

      const magDelta = Math.abs(matchedEvent.magnitude - obs.magnitude);
      const isIndo = isIndonesiaRegion(matchedEvent.latitude, matchedEvent.longitude, matchedEvent.locationText);
      // Prefer BMKG for Indonesia events when available; preserve USGS original record alongside
      const preferred: 'BMKG' | 'USGS' =
        isIndo && matchedEvent.sourceObservations.some((o) => o.provider === 'BMKG')
          ? 'BMKG'
          : matchedEvent.preferredProvider;

      const prefObs =
        matchedEvent.sourceObservations.find((o) => o.provider === preferred) || matchedEvent.sourceObservations[0];
      matchedEvent.preferredProvider = preferred;
      matchedEvent.magnitude = prefObs.magnitude;
      matchedEvent.depthKm = prefObs.depthKm;
      matchedEvent.latitude = prefObs.latitude;
      matchedEvent.longitude = prefObs.longitude;
      matchedEvent.locationText = prefObs.locationText;
      if (obs.shakemapUrl && !matchedEvent.shakemapUrl) matchedEvent.shakemapUrl = obs.shakemapUrl;
      if (obs.feltReportRaw && !matchedEvent.feltReport) matchedEvent.feltReport = obs.feltReportRaw;
      if (obs.mmi != null && matchedEvent.mmi == null) matchedEvent.mmi = obs.mmi;
      if (obs.provider === 'BMKG' && typeof obs.tsunamiFlagRaw === 'string') {
        matchedEvent.tsunamiPotentialLabel = obs.tsunamiFlagRaw;
      }

      matchedEvent.reconciliation = {
        matchedProviders: Array.from(new Set(matchedEvent.sourceObservations.map((o) => o.provider))),
        timeDeltaSeconds: Math.round(bestTimeDelta),
        distanceDeltaKm: Math.round(bestDistDelta * 10) / 10,
        magnitudeDelta: Math.round(magDelta * 100) / 100,
        confidence: 'high_proximity',
        preferredProvider: preferred,
      };
      matchedEvent.revisionHistory.push({
        id: crypto.randomUUID(),
        eventId: matchedEvent.id,
        revisionNumber: matchedEvent.revisionHistory.length + 1,
        provider: 'RECONCILIATION',
        changeSummary: `Candidate match linked ${obs.provider} observation (Δt=${Math.round(bestTimeDelta)}s, Δd=${bestDistDelta.toFixed(1)} km, ΔM=${magDelta.toFixed(2)})`,
        recordedAt: new Date().toISOString(),
      });
      matchedEvent.lastUpdatedAt = new Date().toISOString();
      reconciledCount++;
    } else {
      const eventId = `ev-${obs.provider.toLowerCase()}-${obs.providerEventId}`;
      const isIndo = isIndonesiaRegion(obs.latitude, obs.longitude, obs.locationText);
      const linkedObs: SourceObservation = { ...obs, eventId };
      const newEvent: NormalizedEarthquakeEvent = {
        id: eventId,
        canonicalKey: obsKey,
        preferredProvider: obs.provider,
        originTimeUtc: obs.originTimeUtc,
        originTimeWib: obs.originTimeWib,
        latitude: obs.latitude,
        longitude: obs.longitude,
        depthKm: obs.depthKm,
        magnitude: obs.magnitude,
        magnitudeType: obs.magnitudeType,
        locationText: obs.locationText,
        regionScope: isIndo ? 'indonesia' : 'global',
        feltReport: obs.feltReportRaw || null,
        mmi: obs.mmi ?? null,
        shakemapUrl: obs.shakemapUrl || null,
        tsunamiPotentialLabel:
          obs.provider === 'BMKG' && typeof obs.tsunamiFlagRaw === 'string'
            ? obs.tsunamiFlagRaw
            : null,
        reconciliation: null,
        sourceObservations: [linkedObs],
        revisionHistory: [
          {
            id: crypto.randomUUID(),
            eventId,
            revisionNumber: 1,
            provider: obs.provider,
            changeSummary: `Initial event ingested from ${obs.provider} (${obs.providerEventId})`,
            newMagnitude: obs.magnitude,
            newDepthKm: obs.depthKm,
            recordedAt: obs.firstReceivedAt,
          },
        ],
        firstReceivedAt: obs.firstReceivedAt,
        lastUpdatedAt: obs.lastUpdatedAt,
      };
      byId.set(eventId, newEvent);
      obsKeyToEventId.set(obsKey, eventId);
      createdCount++;
    }
  }

  const events = Array.from(byId.values()).sort(
    (a, b) => new Date(b.originTimeUtc).getTime() - new Date(a.originTimeUtc).getTime()
  );

  return { events, createdCount, updatedCount, reconciledCount };
}

export function computeStatistics(events: NormalizedEarthquakeEvent[]): EarthquakeStatistics {
  const now = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const earthquakesToday = events.filter(
    (e) => now - new Date(e.originTimeUtc).getTime() <= oneDayMs
  ).length;
  const indonesiaCount = events.filter((e) => e.regionScope === 'indonesia').length;
  const globalCount = events.length - indonesiaCount;
  const m5PlusCount = events.filter((e) => e.magnitude >= 5.0).length;
  const reconciledCount = events.filter((e) => e.reconciliation !== null).length;

  const avgMagnitude =
    events.length > 0
      ? Number((events.reduce((s, e) => s + e.magnitude, 0) / events.length).toFixed(2))
      : 0;
  const avgDepthKm =
    events.length > 0
      ? Number((events.reduce((s, e) => s + e.depthKm, 0) / events.length).toFixed(1))
      : 0;

  const magRanges = [
    { label: 'M < 2.0', min: -5, max: 2.0, color: '#38BDF8' },
    { label: 'M 2.0–2.9', min: 2.0, max: 3.0, color: '#10B981' },
    { label: 'M 3.0–3.9', min: 3.0, max: 4.0, color: '#EAB308' },
    { label: 'M 4.0–4.9', min: 4.0, max: 5.0, color: '#F97316' },
    { label: 'M 5.0–5.9', min: 5.0, max: 6.0, color: '#EF4444' },
    { label: 'M 6.0+', min: 6.0, max: 12.0, color: '#B91C1C' },
  ];
  const magnitudeBuckets = magRanges.map((r) => ({
    label: r.label,
    color: r.color,
    count: events.filter((e) => e.magnitude >= r.min && e.magnitude < r.max).length,
  }));

  const depthRanges = [
    { label: '0–30 km', min: 0, max: 30 },
    { label: '30–70 km', min: 30, max: 70 },
    { label: '70–150 km', min: 70, max: 150 },
    { label: '150–300 km', min: 150, max: 300 },
    { label: '300+ km', min: 300, max: 1000 },
  ];
  const depthBuckets = depthRanges.map((r) => ({
    label: r.label,
    count: events.filter((e) => e.depthKm >= r.min && e.depthKm < r.max).length,
  }));

  // 12 two-hour rolling timeline buckets for the last 24h
  const timeline: Array<{ bucket: string; total: number; m5Plus: number; indonesia: number }> = [];
  for (let i = 11; i >= 0; i--) {
    const start = now - (i + 1) * 2 * 3600 * 1000;
    const end = now - i * 2 * 3600 * 1000;
    const d = new Date(end);
    const label = `${String(d.getUTCHours()).padStart(2, '0')}:00`;
    const inBucket = events.filter((e) => {
      const t = new Date(e.originTimeUtc).getTime();
      return t >= start && t < end;
    });
    timeline.push({
      bucket: label,
      total: inBucket.length,
      m5Plus: inBucket.filter((e) => e.magnitude >= 5).length,
      indonesia: inBucket.filter((e) => e.regionScope === 'indonesia').length,
    });
  }

  return {
    totalEvents: events.length,
    earthquakesToday,
    indonesiaCount,
    globalCount,
    m5PlusCount,
    latestMagnitude: events[0]?.magnitude ?? null,
    avgMagnitude,
    avgDepthKm,
    reconciledCount,
    magnitudeBuckets,
    depthBuckets,
    timeline,
  };
}
