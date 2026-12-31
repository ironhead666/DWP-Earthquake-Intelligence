import crypto from 'crypto';
import type {
  AuditLogEntry,
  NormalizedEarthquakeEvent,
  NotificationItem,
  NotificationPreferences,
  ProviderHealthRecord,
  ProviderSyncLog,
  RoleName,
  SeismicSensor,
  SensorCategory,
  SensorReading,
  SystemSettingsState,
  TsunamiBulletin,
  TsunamiStatusCode,
  TsunamiSystemStatus,
} from '../../src/types/seismic.ts';
import { fetchBmkgObservations, fetchUsgsObservations } from './providerAdapters.ts';
import { reconcileObservations } from './reconciliationService.ts';
import { isGeminiConfigured } from './aiService.ts';

interface SensorCredential {
  sensorId: string;
  tokenHash: string;
  revoked: boolean;
  usedNonces: Set<string>;
}

type BroadcastFn = (channel: 'earthquakes' | 'tsunami' | 'sensors' | 'notifications', eventType: string, payload: unknown) => void;

class PlatformStore {
  events: NormalizedEarthquakeEvent[] = [];
  providerHealth: Record<string, ProviderHealthRecord> = {
    BMKG: {
      provider: 'BMKG',
      name: 'BMKG Indonesia Public Feed',
      endpoint: 'https://data.bmkg.go.id/DataMKG/TEWS',
      status: 'unavailable',
      lastAttemptUtc: null,
      lastSuccessUtc: null,
      latencyMs: null,
      eventsFetched: 0,
      rateLimitNote: 'Conservative polling (≤60 req/min/IP per BMKG policy)',
      lastError: null,
    },
    USGS: {
      provider: 'USGS',
      name: 'USGS Earthquake Hazards GeoJSON',
      endpoint: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson',
      status: 'unavailable',
      lastAttemptUtc: null,
      lastSuccessUtc: null,
      latencyMs: null,
      eventsFetched: 0,
      rateLimitNote: 'GeoJSON summary feed cached server-side',
      lastError: null,
    },
    INATEWS: {
      provider: 'INATEWS',
      name: 'BMKG InaTEWS Official Tsunami Adapter',
      endpoint: 'https://inatews.bmkg.go.id/',
      status: 'manual_only',
      lastAttemptUtc: null,
      lastSuccessUtc: null,
      latencyMs: null,
      eventsFetched: 0,
      rateLimitNote: 'Authorized machine-readable interface required; manual bulletin mode ready',
      lastError: 'No authorized machine-readable InaTEWS endpoint configured. Displaying DATA_UNAVAILABLE until verified.',
    },
  };

  syncLogs: ProviderSyncLog[] = [];
  tsunamiBulletins: TsunamiBulletin[] = [];
  sensors: SeismicSensor[] = [];
  sensorHistory: Map<string, SensorReading[]> = new Map();
  sensorCredentials: Map<string, SensorCredential> = new Map();
  notifications: NotificationItem[] = [];
  preferences: NotificationPreferences = {
    minMagnitudeIndonesia: 4.0,
    minMagnitudeGlobal: 5.5,
    enableIndonesia: true,
    enableGlobal: true,
    enableSensorOffline: true,
    channels: {
      inApp: true,
      webPush: false,
      mobilePush: false,
      email: false,
    },
  };
  auditLogs: AuditLogEntry[] = [];
  settings: SystemSettingsState = {
    bmkgPollIntervalSec: 120,
    usgsPollIntervalSec: 60,
    reconciliationWindowSec: 120,
    reconciliationRadiusKm: 150,
    aiModel: 'gemini-helium',
    geminiConfigured: isGeminiConfigured(),
    inatewsAuthorizedMode: Boolean(process.env.INATEWS_AUTHORIZED_ENDPOINT),
    mqttBrokerConfigured: Boolean(process.env.MQTT_BROKER_URL),
  };

  private broadcast: BroadcastFn = () => {};
  private syncInFlight = false;
  private lastSyncCheckUtc = new Date().toISOString();

  constructor() {
    this.seedReferenceSensors();
  }

  setBroadcaster(fn: BroadcastFn): void {
    this.broadcast = fn;
  }

  private seedReferenceSensors(): void {
    // Clearly labeled experimental/reference sensor topology (NOT certified official stations)
    const now = new Date().toISOString();
    const refs: Array<{
      id: string;
      code: string;
      name: string;
      category: SensorCategory;
      lat: number;
      lon: number;
      region: string;
      elev: number;
      hz: number;
      fw: string;
      bat: number | null;
      qual: number;
      status: SeismicSensor['status'];
    }> = [
      {
        id: 'sens-jkt-01',
        code: 'DWP-JKT-01',
        name: 'Jakarta Lab Accelerometer',
        category: 'accelerometer_station',
        lat: -6.2088,
        lon: 106.8456,
        region: 'DKI Jakarta',
        elev: 12,
        hz: 100,
        fw: '1.4.2',
        bat: 96,
        qual: 94,
        status: 'online',
      },
      {
        id: 'sens-bdg-02',
        code: 'DWP-BDG-02',
        name: 'Bandung RPi Experimental Node',
        category: 'raspberry_pi_experimental',
        lat: -6.9175,
        lon: 107.6191,
        region: 'West Java',
        elev: 768,
        hz: 50,
        fw: '2.1.0-rc1',
        bat: 88,
        qual: 89,
        status: 'online',
      },
      {
        id: 'sens-pdg-03',
        code: 'DWP-PDG-03',
        name: 'Padang Coastal Test Node',
        category: 'esp32_sensor_node',
        lat: -0.9471,
        lon: 100.4172,
        region: 'West Sumatra',
        elev: 9,
        hz: 40,
        fw: '1.0.8',
        bat: 74,
        qual: 81,
        status: 'online',
      },
      {
        id: 'sens-dps-04',
        code: 'DWP-DPS-04',
        name: 'Denpasar Reference Station',
        category: 'professional_seismic',
        lat: -8.6705,
        lon: 115.2126,
        region: 'Bali',
        elev: 28,
        hz: 100,
        fw: '3.2.4',
        bat: null,
        qual: 97,
        status: 'online',
      },
      {
        id: 'sens-mdc-05',
        code: 'DWP-MDC-05',
        name: 'Manado Subduction Node',
        category: 'accelerometer_station',
        lat: 1.4748,
        lon: 124.8421,
        region: 'North Sulawesi',
        elev: 22,
        hz: 100,
        fw: '1.4.0',
        bat: 62,
        qual: 72,
        status: 'degraded',
      },
      {
        id: 'sens-amb-06',
        code: 'DWP-AMB-06',
        name: 'Ambon Island Test Sensor',
        category: 'esp32_sensor_node',
        lat: -3.6954,
        lon: 128.1814,
        region: 'Maluku',
        elev: 18,
        hz: 40,
        fw: '1.0.6',
        bat: 19,
        qual: 0,
        status: 'offline',
      },
    ];

    for (const r of refs) {
      const reading = this.generateBaselineReading(r.id, r.qual, r.bat);
      const sensor: SeismicSensor = {
        id: r.id,
        stationCode: r.code,
        name: r.name,
        category: r.category,
        certificationLevel:
          r.category === 'professional_seismic' ? 'certified_external' : 'experimental_iot',
        isSimulatedReference: true,
        status: r.status,
        latitude: r.lat,
        longitude: r.lon,
        elevationM: r.elev,
        provinceOrRegion: r.region,
        samplingFrequencyHz: r.hz,
        firmwareVersion: r.fw,
        calibrationFactor: 1.0,
        batteryPct: r.bat,
        signalQualityPct: r.qual,
        lastCommunicationUtc: r.status === 'offline' ? new Date(Date.now() - 47 * 60000).toISOString() : now,
        mqttTopics: {
          telemetry: `dwp/sensors/${r.code}/telemetry`,
          waveform: `dwp/sensors/${r.code}/waveform`,
          status: `dwp/sensors/${r.code}/status`,
        },
        createdAt: new Date(Date.now() - 14 * 86400000).toISOString(),
        latestReading: r.status === 'offline' ? null : reading,
      };
      this.sensors.push(sensor);
      this.sensorHistory.set(r.id, r.status === 'offline' ? [] : [reading]);
    }
  }

  private generateBaselineReading(
    sensorId: string,
    quality: number,
    batteryPct: number | null
  ): SensorReading {
    const samples = 48;
    const makeTrace = (amp: number, phase: number) =>
      Array.from({ length: samples }, (_, i) => {
        const microNoise = (Math.sin(i * 0.8 + phase) * 0.4 + Math.cos(i * 1.9 + phase) * 0.3) * amp;
        return Number(microNoise.toFixed(4));
      });
    return {
      id: crypto.randomUUID(),
      sensorId,
      timestampUtc: new Date().toISOString(),
      pgaMs2: Number((0.002 + (100 - quality) * 0.0001).toFixed(4)),
      pgvCms: Number((0.012 + (100 - quality) * 0.0004).toFixed(4)),
      channelZ: makeTrace(0.015, 0.2),
      channelN: makeTrace(0.012, 1.3),
      channelE: makeTrace(0.011, 2.5),
      signalQualityPct: quality,
      batteryPct,
      temperatureC: 27.4,
      nonce: crypto.randomBytes(8).toString('hex'),
    };
  }

  addAudit(actorEmail: string, actorRole: RoleName, action: string, resourceType: string, resourceId: string, details: string): void {
    const entry: AuditLogEntry = {
      id: crypto.randomUUID(),
      actorEmail,
      actorRole,
      action,
      resourceType,
      resourceId,
      details,
      timestampUtc: new Date().toISOString(),
    };
    this.auditLogs.unshift(entry);
    if (this.auditLogs.length > 300) this.auditLogs.length = 300;
  }

  addNotification(item: Omit<NotificationItem, 'id' | 'read' | 'createdAtUtc'>): NotificationItem {
    // Simple deduplication by title + eventId within last 30 min
    if (item.eventId) {
      const dup = this.notifications.find(
        (n) => n.eventId === item.eventId && n.category === item.category
      );
      if (dup) return dup;
    }
    const notif: NotificationItem = {
      id: crypto.randomUUID(),
      read: false,
      createdAtUtc: new Date().toISOString(),
      ...item,
    };
    this.notifications.unshift(notif);
    if (this.notifications.length > 150) this.notifications.length = 150;
    this.broadcast('notifications', 'notification.created', notif);
    return notif;
  }

  async syncProviders(): Promise<{
    bmkg: ProviderHealthRecord;
    usgs: ProviderHealthRecord;
    createdCount: number;
    updatedCount: number;
    reconciledCount: number;
  }> {
    if (this.syncInFlight) {
      return {
        bmkg: this.providerHealth.BMKG,
        usgs: this.providerHealth.USGS,
        createdCount: 0,
        updatedCount: 0,
        reconciledCount: 0,
      };
    }

    this.syncInFlight = true;
    try {
      const [bmkgRes, usgsRes] = await Promise.all([
        fetchBmkgObservations(),
        fetchUsgsObservations(),
      ]);

      this.providerHealth.BMKG = bmkgRes.health;
      this.providerHealth.USGS = usgsRes.health;
      this.lastSyncCheckUtc = new Date().toISOString();

      const combined = [...bmkgRes.observations, ...usgsRes.observations];
      const rec = reconcileObservations(
        this.events,
        combined,
        this.settings.reconciliationWindowSec,
        this.settings.reconciliationRadiusKm
      );
      this.events = rec.events;

      // Keep recent 400 events in memory
      if (this.events.length > 400) {
        this.events = this.events.slice(0, 400);
      }

      this.syncLogs.unshift({
        id: crypto.randomUUID(),
        provider: 'BMKG',
        status: bmkgRes.health.status === 'healthy' ? 'success' : bmkgRes.health.status === 'degraded' ? 'partial' : 'error',
        recordsIngested: bmkgRes.observations.length,
        recordsUpdated: rec.updatedCount,
        duplicatesReconciled: rec.reconciledCount,
        latencyMs: bmkgRes.health.latencyMs ?? 0,
        message: bmkgRes.health.lastError || `Synchronized ${bmkgRes.observations.length} BMKG observations.`,
        timestampUtc: new Date().toISOString(),
      });

      this.syncLogs.unshift({
        id: crypto.randomUUID(),
        provider: 'USGS',
        status: usgsRes.health.status === 'healthy' ? 'success' : 'error',
        recordsIngested: usgsRes.observations.length,
        recordsUpdated: rec.updatedCount,
        duplicatesReconciled: rec.reconciledCount,
        latencyMs: usgsRes.health.latencyMs ?? 0,
        message: usgsRes.health.lastError || `Synchronized ${usgsRes.observations.length} USGS observations.`,
        timestampUtc: new Date().toISOString(),
      });
      if (this.syncLogs.length > 100) this.syncLogs.length = 100;

      // Generate persisted notifications for significant newly detected events
      for (const ev of this.events.slice(0, 6)) {
        if (ev.magnitude >= 5.0) {
          this.addNotification({
            category: 'significant_update',
            severity: ev.magnitude >= 6.0 ? 'critical' : 'warning',
            title: `M ${ev.magnitude.toFixed(1)} — ${ev.locationText}`,
            message: `Depth ${ev.depthKm.toFixed(1)} km · Origin ${ev.originTimeWib}. Source: ${ev.preferredProvider}. Verify official InaTEWS tsunami status independently.`,
            eventId: ev.id,
            sourceAuthority: ev.preferredProvider,
            bypassesPreferences: false,
            deliveryChannel: 'in_app',
            deliveryStatus: 'delivered',
          });
        }
      }

      if (rec.createdCount > 0 || rec.updatedCount > 0) {
        this.broadcast('earthquakes', 'earthquake.updated', {
          createdCount: rec.createdCount,
          updatedCount: rec.updatedCount,
          reconciledCount: rec.reconciledCount,
          latestEvent: this.events[0] ?? null,
        });
      }

      return {
        bmkg: bmkgRes.health,
        usgs: usgsRes.health,
        createdCount: rec.createdCount,
        updatedCount: rec.updatedCount,
        reconciledCount: rec.reconciledCount,
      };
    } finally {
      this.syncInFlight = false;
    }
  }

  getTsunamiStatus(): TsunamiSystemStatus {
    const activeWarnings = this.tsunamiBulletins.filter(
      (b) => b.status === 'WARNING_ACTIVE' || b.status === 'UNDER_EVALUATION'
    );
    const latestBulletin = this.tsunamiBulletins[0] ?? null;

    let overallStatus: TsunamiStatusCode = 'DATA_UNAVAILABLE';
    if (activeWarnings.some((b) => b.status === 'WARNING_ACTIVE')) {
      overallStatus = 'WARNING_ACTIVE';
    } else if (activeWarnings.some((b) => b.status === 'UNDER_EVALUATION')) {
      overallStatus = 'UNDER_EVALUATION';
    } else if (latestBulletin) {
      overallStatus = latestBulletin.status;
    }

    return {
      overallStatus,
      activeWarnings,
      latestBulletin,
      history: this.tsunamiBulletins,
      lastCheckUtc: this.lastSyncCheckUtc,
      adapterState: this.settings.inatewsAuthorizedMode ? 'OFFICIAL_CONNECTED' : 'MANUAL_READY',
      dataSourceNotice:
        overallStatus === 'DATA_UNAVAILABLE'
          ? 'No verified official BMKG InaTEWS tsunami bulletin is currently stored. An authorized machine-readable InaTEWS interface is not configured.'
          : `Latest official status attributed to ${latestBulletin?.issuingAuthority || 'BMKG InaTEWS'}.`,
      safetyNotice:
        'Missing tsunami data must NEVER be interpreted as a safe condition. Do not rely on earthquake magnitude or depth alone to assess tsunami risk. Follow official guidance from BMKG, BNPB, and BPBD.',
    };
  }

  createTsunamiBulletin(
    input: Omit<TsunamiBulletin, 'id' | 'updates' | 'entryMode' | 'lastVerifiedAtUtc'>,
    actorEmail: string,
    actorRole: RoleName
  ): TsunamiBulletin {
    const now = new Date().toISOString();
    const bulletin: TsunamiBulletin = {
      ...input,
      id: crypto.randomUUID(),
      entryMode: 'authorized_manual',
      lastVerifiedAtUtc: now,
      updates: [
        {
          id: crypto.randomUUID(),
          warningId: '',
          revision: 1,
          status: input.status,
          warningLevel: input.warningLevel,
          summary: `Initial official bulletin recorded (${input.officialBulletinId})`,
          updatedBy: actorEmail,
          recordedAt: now,
        },
      ],
    };
    bulletin.updates[0].warningId = bulletin.id;
    this.tsunamiBulletins.unshift(bulletin);

    this.addAudit(
      actorEmail,
      actorRole,
      'tsunami.bulletin.created',
      'tsunami_warning_events',
      bulletin.id,
      `Created official bulletin ${bulletin.officialBulletinId} with status ${bulletin.status}`
    );

    const isCritical = bulletin.status === 'WARNING_ACTIVE';
    this.addNotification({
      category:
        bulletin.status === 'WARNING_ACTIVE'
          ? 'tsunami_warning'
          : bulletin.status === 'WARNING_CANCELLED'
            ? 'tsunami_cancelled'
            : 'tsunami_update',
      severity: isCritical ? 'critical' : bulletin.status === 'UNDER_EVALUATION' ? 'warning' : 'info',
      title: `[${bulletin.issuingAuthority}] ${bulletin.warningLevel}: ${bulletin.status}`,
      message: bulletin.headline,
      sourceAuthority: bulletin.issuingAuthority,
      bypassesPreferences: isCritical,
      deliveryChannel: 'in_app',
      deliveryStatus: 'delivered',
    });

    this.broadcast('tsunami', 'tsunami.warning.issued', bulletin);
    return bulletin;
  }

  updateTsunamiBulletin(
    id: string,
    status: TsunamiStatusCode,
    warningLevel: string,
    summary: string,
    actorEmail: string,
    actorRole: RoleName
  ): TsunamiBulletin | null {
    const b = this.tsunamiBulletins.find((item) => item.id === id);
    if (!b) return null;
    const now = new Date().toISOString();
    b.status = status;
    b.warningLevel = warningLevel;
    b.lastVerifiedAtUtc = now;
    if (status === 'WARNING_CANCELLED') {
      b.cancelledAtUtc = now;
    }
    b.updates.push({
      id: crypto.randomUUID(),
      warningId: b.id,
      revision: b.updates.length + 1,
      status,
      warningLevel,
      summary,
      updatedBy: actorEmail,
      recordedAt: now,
    });

    this.addAudit(
      actorEmail,
      actorRole,
      'tsunami.bulletin.updated',
      'tsunami_warning_events',
      b.id,
      `Updated bulletin ${b.officialBulletinId} to ${status}: ${summary}`
    );

    this.broadcast(
      'tsunami',
      status === 'WARNING_CANCELLED' ? 'tsunami.warning.cancelled' : 'tsunami.warning.updated',
      b
    );
    return b;
  }

  registerSensor(
    input: {
      stationCode: string;
      name: string;
      category: SensorCategory;
      latitude: number;
      longitude: number;
      elevationM: number;
      provinceOrRegion: string;
      samplingFrequencyHz: number;
      firmwareVersion: string;
    },
    actorEmail: string,
    actorRole: RoleName
  ): { sensor: SeismicSensor; deviceToken: string } {
    const id = `sens-${crypto.randomUUID().slice(0, 8)}`;
    const deviceToken = `dwp_dev_${crypto.randomBytes(20).toString('hex')}`;
    const tokenHash = crypto.createHash('sha256').update(deviceToken).digest('hex');

    const sensor: SeismicSensor = {
      id,
      stationCode: input.stationCode.trim().toUpperCase(),
      name: input.name.trim(),
      category: input.category,
      certificationLevel:
        input.category === 'professional_seismic' || input.category === 'external_authorized'
          ? 'certified_external'
          : 'experimental_iot',
      isSimulatedReference: false,
      status: 'offline',
      latitude: input.latitude,
      longitude: input.longitude,
      elevationM: input.elevationM,
      provinceOrRegion: input.provinceOrRegion.trim(),
      samplingFrequencyHz: input.samplingFrequencyHz,
      firmwareVersion: input.firmwareVersion.trim() || '1.0.0',
      calibrationFactor: 1.0,
      batteryPct: null,
      signalQualityPct: 0,
      lastCommunicationUtc: null,
      mqttTopics: {
        telemetry: `dwp/sensors/${input.stationCode.trim().toUpperCase()}/telemetry`,
        waveform: `dwp/sensors/${input.stationCode.trim().toUpperCase()}/waveform`,
        status: `dwp/sensors/${input.stationCode.trim().toUpperCase()}/status`,
      },
      createdAt: new Date().toISOString(),
      latestReading: null,
    };

    this.sensors.unshift(sensor);
    this.sensorHistory.set(id, []);
    this.sensorCredentials.set(id, {
      sensorId: id,
      tokenHash,
      revoked: false,
      usedNonces: new Set(),
    });

    this.addAudit(
      actorEmail,
      actorRole,
      'sensor.registered',
      'seismic_sensors',
      id,
      `Registered station ${sensor.stationCode} (${sensor.category})`
    );
    this.broadcast('sensors', 'sensor.online', sensor);
    return { sensor, deviceToken };
  }

  ingestSensorTelemetry(
    sensorId: string,
    readingInput: Omit<SensorReading, 'id' | 'sensorId' | 'timestampUtc'>,
    deviceToken?: string,
    allowAdminSession = false
  ): SensorReading {
    const sensor = this.sensors.find((s) => s.id === sensorId);
    if (!sensor) {
      const err = new Error('Sensor not found.');
      (err as Error & { statusCode?: number }).statusCode = 404;
      throw err;
    }

    const cred = this.sensorCredentials.get(sensorId);
    if (!allowAdminSession) {
      if (!cred || cred.revoked || !deviceToken) {
        const err = new Error('Valid per-device token required for sensor telemetry ingestion.');
        (err as Error & { statusCode?: number }).statusCode = 401;
        throw err;
      }
      const presentedHash = crypto.createHash('sha256').update(deviceToken).digest('hex');
      if (presentedHash !== cred.tokenHash) {
        const err = new Error('Invalid device token.');
        (err as Error & { statusCode?: number }).statusCode = 401;
        throw err;
      }
      if (cred.usedNonces.has(readingInput.nonce)) {
        const err = new Error('Replay detected: telemetry nonce was already processed.');
        (err as Error & { statusCode?: number }).statusCode = 409;
        throw err;
      }
      cred.usedNonces.add(readingInput.nonce);
      if (cred.usedNonces.size > 500) {
        const first = cred.usedNonces.values().next().value;
        if (first) cred.usedNonces.delete(first);
      }
    }

    const reading: SensorReading = {
      id: crypto.randomUUID(),
      sensorId,
      timestampUtc: new Date().toISOString(),
      ...readingInput,
    };

    sensor.status = reading.signalQualityPct >= 75 ? 'online' : 'degraded';
    sensor.signalQualityPct = reading.signalQualityPct;
    if (reading.batteryPct != null) sensor.batteryPct = reading.batteryPct;
    sensor.lastCommunicationUtc = reading.timestampUtc;
    sensor.latestReading = reading;

    const hist = this.sensorHistory.get(sensorId) || [];
    hist.unshift(reading);
    if (hist.length > 60) hist.length = 60;
    this.sensorHistory.set(sensorId, hist);

    this.broadcast('sensors', 'sensor.telemetry.received', { sensorId, reading });
    return reading;
  }
}

export const store = new PlatformStore();
