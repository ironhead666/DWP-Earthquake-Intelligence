-- Migration 001: Extensions & Core Schemas
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

CREATE SCHEMA IF NOT EXISTS dwp_core;

-- Migration 002: Identity, Access & RBAC
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) UNIQUE NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_utc TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(64) UNIQUE NOT NULL,
  description TEXT
);

CREATE TABLE permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(96) UNIQUE NOT NULL,
  description TEXT
);

CREATE TABLE user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label VARCHAR(120) NOT NULL,
  geom GEOGRAPHY(Point, 4326) NOT NULL,
  alert_radius_km DOUBLE PRECISION NOT NULL DEFAULT 250
);

CREATE TABLE notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  min_magnitude_indonesia NUMERIC(3,1) NOT NULL DEFAULT 4.0,
  min_magnitude_global NUMERIC(3,1) NOT NULL DEFAULT 5.5,
  enable_indonesia BOOLEAN NOT NULL DEFAULT TRUE,
  enable_global BOOLEAN NOT NULL DEFAULT TRUE,
  channels JSONB NOT NULL DEFAULT '{"in_app": true, "web_push": false, "mobile_push": false, "email": false}'::jsonb
);

-- Migration 003: Earthquake Management
CREATE TABLE earthquake_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  base_url TEXT NOT NULL,
  rate_limit_rpm INTEGER NOT NULL DEFAULT 60,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE earthquake_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  canonical_key VARCHAR(128) UNIQUE NOT NULL,
  preferred_source_id UUID REFERENCES earthquake_sources(id),
  origin_time_utc TIMESTAMPTZ NOT NULL,
  geom GEOGRAPHY(Point, 4326) NOT NULL,
  depth_km NUMERIC(6,2) NOT NULL,
  magnitude NUMERIC(4,2) NOT NULL,
  magnitude_type VARCHAR(16) NOT NULL DEFAULT 'Mw',
  location_text TEXT NOT NULL,
  region_scope VARCHAR(24) NOT NULL CHECK (region_scope IN ('indonesia', 'global')),
  first_received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE earthquake_source_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES earthquake_events(id) ON DELETE CASCADE,
  source_id UUID NOT NULL REFERENCES earthquake_sources(id),
  provider_event_id VARCHAR(128) NOT NULL,
  origin_time_utc TIMESTAMPTZ NOT NULL,
  geom GEOGRAPHY(Point, 4326) NOT NULL,
  depth_km NUMERIC(6,2) NOT NULL,
  magnitude NUMERIC(4,2) NOT NULL,
  magnitude_type VARCHAR(16),
  raw_payload JSONB NOT NULL,
  first_received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_id, provider_event_id)
);

CREATE TABLE earthquake_event_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES earthquake_events(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL,
  change_summary TEXT NOT NULL,
  previous_magnitude NUMERIC(4,2),
  new_magnitude NUMERIC(4,2),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE earthquake_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES earthquake_events(id) ON DELETE CASCADE,
  product_type VARCHAR(64) NOT NULL,
  object_url TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE earthquake_felt_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES earthquake_events(id) ON DELETE CASCADE,
  source_label VARCHAR(120) NOT NULL,
  mmi_intensity NUMERIC(3,1),
  description TEXT
);

CREATE TABLE earthquake_analysis (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES earthquake_events(id) ON DELETE CASCADE,
  language VARCHAR(8) NOT NULL CHECK (language IN ('en', 'id')),
  model_name VARCHAR(64) NOT NULL,
  structured_output JSONB NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Migration 004: Tsunami Management
CREATE TABLE geographic_regions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(32) UNIQUE NOT NULL,
  name VARCHAR(160) NOT NULL,
  province VARCHAR(120),
  boundary GEOGRAPHY(MultiPolygon, 4326)
);

CREATE TABLE tsunami_warning_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  earthquake_event_id UUID REFERENCES earthquake_events(id),
  issuing_authority VARCHAR(160) NOT NULL,
  official_bulletin_id VARCHAR(128) UNIQUE NOT NULL,
  status VARCHAR(32) NOT NULL CHECK (status IN ('WARNING_ACTIVE','NO_WARNING_CONFIRMED','UNDER_EVALUATION','WARNING_CANCELLED','DATA_UNAVAILABLE')),
  warning_level VARCHAR(64) NOT NULL,
  headline TEXT NOT NULL,
  original_content TEXT NOT NULL,
  source_url TEXT NOT NULL,
  published_at_utc TIMESTAMPTZ NOT NULL,
  last_verified_at_utc TIMESTAMPTZ NOT NULL,
  cancelled_at_utc TIMESTAMPTZ
);

CREATE TABLE tsunami_warning_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warning_id UUID NOT NULL REFERENCES tsunami_warning_events(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  status VARCHAR(32) NOT NULL,
  summary TEXT NOT NULL,
  updated_by UUID REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tsunami_affected_zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warning_id UUID NOT NULL REFERENCES tsunami_warning_events(id) ON DELETE CASCADE,
  region_id UUID REFERENCES geographic_regions(id),
  warning_level VARCHAR(24) NOT NULL,
  estimated_arrival_utc TIMESTAMPTZ,
  estimated_wave_height_m NUMERIC(5,2)
);

CREATE TABLE tsunami_wave_predictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warning_id UUID NOT NULL REFERENCES tsunami_warning_events(id) ON DELETE CASCADE,
  model_source VARCHAR(120) NOT NULL,
  station_code VARCHAR(64),
  predicted_height_m NUMERIC(5,2),
  eta_utc TIMESTAMPTZ
);

CREATE TABLE tsunami_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warning_id UUID NOT NULL REFERENCES tsunami_warning_events(id) ON DELETE CASCADE,
  tide_gauge_id VARCHAR(64) NOT NULL,
  observed_height_m NUMERIC(5,2) NOT NULL,
  observed_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE tsunami_evacuation_zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  region_id UUID REFERENCES geographic_regions(id),
  name VARCHAR(160) NOT NULL,
  safe_elevation_m NUMERIC(6,2),
  zone_geom GEOGRAPHY(MultiPolygon, 4326)
);

-- Migration 005: IoT Seismic Sensor Management
CREATE TABLE seismic_sensors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_code VARCHAR(64) UNIQUE NOT NULL,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(48) NOT NULL,
  certification_level VARCHAR(32) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'offline',
  geom GEOGRAPHY(Point, 4326) NOT NULL,
  elevation_m NUMERIC(7,2) DEFAULT 0,
  sampling_frequency_hz NUMERIC(7,2) NOT NULL DEFAULT 100,
  firmware_version VARCHAR(48),
  calibration_factor DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  last_communication_utc TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sensor_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sensor_id UUID NOT NULL REFERENCES seismic_sensors(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Partitioned by recorded_at month in production
CREATE TABLE sensor_readings (
  id UUID DEFAULT gen_random_uuid(),
  sensor_id UUID NOT NULL REFERENCES seismic_sensors(id) ON DELETE CASCADE,
  recorded_at TIMESTAMPTZ NOT NULL,
  pga_ms2 DOUBLE PRECISION,
  pgv_cms DOUBLE PRECISION,
  signal_quality_pct NUMERIC(5,2),
  battery_pct NUMERIC(5,2),
  nonce VARCHAR(128) NOT NULL,
  PRIMARY KEY (id, recorded_at)
) PARTITION BY RANGE (recorded_at);

CREATE TABLE sensor_waveform_metadata (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sensor_id UUID NOT NULL REFERENCES seismic_sensors(id) ON DELETE CASCADE,
  start_time_utc TIMESTAMPTZ NOT NULL,
  end_time_utc TIMESTAMPTZ NOT NULL,
  object_storage_uri TEXT NOT NULL,
  format VARCHAR(24) NOT NULL DEFAULT 'mseed'
);

CREATE TABLE sensor_health_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sensor_id UUID NOT NULL REFERENCES seismic_sensors(id) ON DELETE CASCADE,
  status VARCHAR(24) NOT NULL,
  battery_pct NUMERIC(5,2),
  signal_quality_pct NUMERIC(5,2),
  logged_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sensor_calibration_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sensor_id UUID NOT NULL REFERENCES seismic_sensors(id) ON DELETE CASCADE,
  calibration_factor DOUBLE PRECISION NOT NULL,
  calibrated_by VARCHAR(160) NOT NULL,
  calibrated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Migration 006: Notifications, Logs & Governance
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  category VARCHAR(48) NOT NULL,
  severity VARCHAR(16) NOT NULL,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  source_authority VARCHAR(120) NOT NULL,
  bypasses_preferences BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notification_delivery_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  channel VARCHAR(24) NOT NULL,
  status VARCHAR(24) NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE provider_sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID REFERENCES earthquake_sources(id),
  status VARCHAR(24) NOT NULL,
  records_ingested INTEGER NOT NULL DEFAULT 0,
  duplicates_reconciled INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER,
  message TEXT,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE api_integration_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID REFERENCES earthquake_sources(id),
  endpoint TEXT NOT NULL,
  http_status INTEGER,
  latency_ms INTEGER,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id),
  action VARCHAR(96) NOT NULL,
  resource_type VARCHAR(64) NOT NULL,
  resource_id VARCHAR(128),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE system_settings (
  key VARCHAR(96) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Migration 007: Spatial & Performance Indexes
CREATE INDEX idx_eq_events_origin_time ON earthquake_events (origin_time_utc DESC);
CREATE INDEX idx_eq_events_magnitude ON earthquake_events (magnitude DESC);
CREATE INDEX idx_eq_events_geom ON earthquake_events USING GIST (geom);
CREATE INDEX idx_eq_obs_geom ON earthquake_source_observations USING GIST (geom);
CREATE INDEX idx_sensors_geom ON seismic_sensors USING GIST (geom);
CREATE INDEX idx_regions_boundary ON geographic_regions USING GIST (boundary);
CREATE INDEX idx_tsunami_status ON tsunami_warning_events (status, published_at_utc DESC);
CREATE INDEX idx_audit_logs_created ON audit_logs (created_at DESC);
