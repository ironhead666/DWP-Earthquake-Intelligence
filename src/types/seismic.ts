export type RoleName = 'super_admin' | 'admin' | 'operator' | 'analyst' | 'viewer';

export type ProviderCode = 'BMKG' | 'USGS' | 'INATEWS' | 'DWP_IOT';

export type TsunamiStatusCode =
  | 'WARNING_ACTIVE'
  | 'NO_WARNING_CONFIRMED'
  | 'UNDER_EVALUATION'
  | 'WARNING_CANCELLED'
  | 'DATA_UNAVAILABLE';

export type SensorCategory =
  | 'professional_seismic'
  | 'accelerometer_station'
  | 'raspberry_pi_experimental'
  | 'esp32_sensor_node'
  | 'external_authorized';

export type SensorStatus = 'online' | 'degraded' | 'offline' | 'maintenance';

export interface SourceObservation {
  id: string;
  eventId: string;
  provider: 'BMKG' | 'USGS';
  providerEventId: string;
  originTimeUtc: string;
  originTimeWib: string;
  latitude: number;
  longitude: number;
  depthKm: number;
  magnitude: number;
  magnitudeType: string;
  locationText: string;
  regionLabel: string;
  tsunamiFlagRaw?: string | number | null;
  feltReportRaw?: string | null;
  mmi?: number | null;
  shakemapUrl?: string | null;
  sourceUrl?: string | null;
  rawPayload: Record<string, unknown>;
  firstReceivedAt: string;
  lastUpdatedAt: string;
}

export interface EventRevision {
  id: string;
  eventId: string;
  revisionNumber: number;
  provider: 'BMKG' | 'USGS' | 'RECONCILIATION';
  changeSummary: string;
  previousMagnitude?: number;
  newMagnitude?: number;
  previousDepthKm?: number;
  newDepthKm?: number;
  recordedAt: string;
}

export interface ReconciliationCandidate {
  matchedProviders: Array<'BMKG' | 'USGS'>;
  timeDeltaSeconds: number;
  distanceDeltaKm: number;
  magnitudeDelta: number;
  confidence: 'exact_id' | 'high_proximity' | 'manual';
  preferredProvider: 'BMKG' | 'USGS';
}

export interface NormalizedEarthquakeEvent {
  id: string;
  canonicalKey: string;
  preferredProvider: 'BMKG' | 'USGS';
  originTimeUtc: string;
  originTimeWib: string;
  latitude: number;
  longitude: number;
  depthKm: number;
  magnitude: number;
  magnitudeType: string;
  locationText: string;
  regionScope: 'indonesia' | 'global';
  feltReport: string | null;
  mmi: number | null;
  shakemapUrl: string | null;
  tsunamiPotentialLabel: string | null; // Raw provider wording only (NOT official InaTEWS warning status)
  reconciliation: ReconciliationCandidate | null;
  sourceObservations: SourceObservation[];
  revisionHistory: EventRevision[];
  firstReceivedAt: string;
  lastUpdatedAt: string;
}

export interface TsunamiWarningUpdate {
  id: string;
  warningId: string;
  revision: number;
  status: TsunamiStatusCode;
  warningLevel: string;
  summary: string;
  updatedBy: string;
  recordedAt: string;
}

export interface TsunamiAffectedZone {
  regionName: string;
  province: string;
  warningLevel: 'AWAS' | 'SIAGA' | 'WASPADA' | 'INFO';
  estimatedArrivalUtc: string | null;
  estimatedWaveHeightM: number | null;
  latitude: number;
  longitude: number;
}

export interface TsunamiBulletin {
  id: string;
  earthquakeEventId: string | null;
  issuingAuthority: string;
  officialBulletinId: string;
  status: TsunamiStatusCode;
  warningLevel: string;
  headline: string;
  originalContent: string;
  sourceUrl: string;
  publishedAtUtc: string;
  lastVerifiedAtUtc: string;
  cancelledAtUtc: string | null;
  entryMode: 'authorized_manual' | 'official_feed';
  verifiedBy: string | null;
  affectedZones: TsunamiAffectedZone[];
  updates: TsunamiWarningUpdate[];
}

export interface TsunamiSystemStatus {
  overallStatus: TsunamiStatusCode;
  activeWarnings: TsunamiBulletin[];
  latestBulletin: TsunamiBulletin | null;
  history: TsunamiBulletin[];
  lastCheckUtc: string;
  adapterState: 'MANUAL_READY' | 'OFFICIAL_CONNECTED' | 'UNCONFIGURED';
  dataSourceNotice: string;
  safetyNotice: string;
}

export interface SensorReading {
  id: string;
  sensorId: string;
  timestampUtc: string;
  pgaMs2: number;
  pgvCms: number;
  channelZ: number[];
  channelN: number[];
  channelE: number[];
  signalQualityPct: number;
  batteryPct: number | null;
  temperatureC: number | null;
  nonce: string;
}

export interface SeismicSensor {
  id: string;
  stationCode: string;
  name: string;
  category: SensorCategory;
  certificationLevel: 'certified_external' | 'experimental_iot';
  isSimulatedReference: boolean;
  status: SensorStatus;
  latitude: number;
  longitude: number;
  elevationM: number;
  provinceOrRegion: string;
  samplingFrequencyHz: number;
  firmwareVersion: string;
  calibrationFactor: number;
  batteryPct: number | null;
  signalQualityPct: number;
  lastCommunicationUtc: string | null;
  mqttTopics: {
    telemetry: string;
    waveform: string;
    status: string;
  };
  createdAt: string;
  latestReading: SensorReading | null;
}

export interface ProviderHealthRecord {
  provider: ProviderCode;
  name: string;
  endpoint: string;
  status: 'healthy' | 'degraded' | 'unavailable' | 'manual_only';
  lastAttemptUtc: string | null;
  lastSuccessUtc: string | null;
  latencyMs: number | null;
  eventsFetched: number;
  rateLimitNote: string;
  lastError: string | null;
}

export interface ProviderSyncLog {
  id: string;
  provider: ProviderCode;
  status: 'success' | 'partial' | 'error';
  recordsIngested: number;
  recordsUpdated: number;
  duplicatesReconciled: number;
  latencyMs: number;
  message: string;
  timestampUtc: string;
}

export interface NotificationItem {
  id: string;
  category:
    | 'earthquake_detected'
    | 'significant_update'
    | 'tsunami_warning'
    | 'tsunami_update'
    | 'tsunami_cancelled'
    | 'sensor_offline'
    | 'provider_failure';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  eventId?: string;
  sourceAuthority: string;
  bypassesPreferences: boolean;
  read: boolean;
  deliveryChannel: 'in_app' | 'web_push' | 'mobile_push' | 'email';
  deliveryStatus: 'delivered' | 'queued' | 'logged';
  createdAtUtc: string;
}

export interface NotificationPreferences {
  minMagnitudeIndonesia: number;
  minMagnitudeGlobal: number;
  enableIndonesia: boolean;
  enableGlobal: boolean;
  enableSensorOffline: boolean;
  channels: {
    inApp: boolean;
    webPush: boolean;
    mobilePush: boolean;
    email: boolean;
  };
}

export interface AuditLogEntry {
  id: string;
  actorEmail: string;
  actorRole: RoleName;
  action: string;
  resourceType: string;
  resourceId: string;
  details: string;
  timestampUtc: string;
}

export interface UserSummary {
  id: string;
  email: string;
  fullName: string;
  role: RoleName;
  createdAtUtc: string;
  lastLoginUtc: string | null;
}

export interface AIAnalysisResult {
  eventId: string;
  language: 'en' | 'id';
  model: string;
  generatedAtUtc: string;
  summary: string;
  event_facts: string[];
  historical_context: string;
  potential_impact: string;
  data_limitations: string[];
  official_tsunami_status: string;
  safety_recommendations: string[];
  source_references: string[];
}

export interface EarthquakeStatistics {
  totalEvents: number;
  earthquakesToday: number;
  indonesiaCount: number;
  globalCount: number;
  m5PlusCount: number;
  latestMagnitude: number | null;
  avgMagnitude: number;
  avgDepthKm: number;
  reconciledCount: number;
  magnitudeBuckets: Array<{ label: string; count: number; color: string }>;
  depthBuckets: Array<{ label: string; count: number }>;
  timeline: Array<{ bucket: string; total: number; m5Plus: number; indonesia: number }>;
}

export interface AuthSessionState {
  requiresBootstrap: boolean;
  user: UserSummary | null;
  accessToken: string | null;
}

export interface SystemSettingsState {
  bmkgPollIntervalSec: number;
  usgsPollIntervalSec: number;
  reconciliationWindowSec: number;
  reconciliationRadiusKm: number;
  aiModel: string;
  geminiConfigured: boolean;
  inatewsAuthorizedMode: boolean;
  mqttBrokerConfigured: boolean;
}
