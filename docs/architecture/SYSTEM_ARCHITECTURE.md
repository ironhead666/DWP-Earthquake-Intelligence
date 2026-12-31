# DWP Earthquake Intelligence — Architecture & 34-Table ERD Blueprint

## System Architecture

```mermaid
flowchart TB
  subgraph Clients["Presentation Layer"]
    Web["React + TypeScript + Vite Web Dashboard"]
    Mobile["React Native + Expo Mobile App"]
  end

  subgraph Edge["Edge & Real-Time Gateway"]
    Nginx["Nginx Reverse Proxy / TLS"]
    WS["WebSocket Hub (/ws/v1/*)"]
  end

  subgraph Core["Backend Modular Monolith (Express / FastAPI Spec)"]
    Auth["Auth & RBAC Service (JWT + Refresh)"]
    EQ["Earthquake Event & Reconciliation Service"]
    Tsunami["InaTEWS Tsunami Status Service"]
    IoT["IoT Seismic Sensor Ingestion Service"]
    Geo["Geographic Info Service (PostGIS)"]
    Notif["Notification & Delivery Log Service"]
    AI["Gemini AI Analysis Service (@google/genai)"]
    Audit["Audit & System Config Service"]
  end

  subgraph Workers["Background Jobs (Celery + Beat)"]
    BMKGAdapter["BMKG Adapter (≤60 rpm)"]
    USGSAdapter["USGS GeoJSON / FDSN Adapter"]
    InaAdapter["InaTEWS Official Adapter"]
  end

  subgraph Data["Persistence & Messaging"]
    PG[("PostgreSQL 16 + PostGIS SRID 4326")]
    Redis[("Redis Cache & Pub/Sub")]
    MQTT["MQTT Broker (TLS) dwp/sensors/{id}/*"]
  end

  Web --> Nginx
  Mobile --> Nginx
  Nginx --> Core
  Nginx --> WS
  WS <--> Redis
  Core --> PG
  Core <--> Redis
  BMKGAdapter --> EQ
  USGSAdapter --> EQ
  InaAdapter --> Tsunami
  MQTT --> IoT
  AI --> Gemini["Google Gemini API (Server-Side)"]
```

## Complete Entity Relationship Diagram (34 Tables)

```mermaid
erDiagram
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : assigned
  roles ||--o{ role_permissions : grants
  permissions ||--o{ role_permissions : bound
  users ||--o{ refresh_tokens : holds
  users ||--o{ user_locations : tracks
  users ||--|| notification_preferences : configures
  users ||--o{ notifications : receives

  earthquake_sources ||--o{ earthquake_source_observations : reports
  earthquake_sources ||--o{ provider_sync_logs : logs
  earthquake_sources ||--o{ api_integration_logs : records

  earthquake_events ||--o{ earthquake_source_observations : preserves
  earthquake_events ||--o{ earthquake_event_updates : revises
  earthquake_events ||--o{ earthquake_products : attaches
  earthquake_events ||--o{ earthquake_felt_reports : collects
  earthquake_events ||--o{ earthquake_analysis : summarizes
  earthquake_events ||--o{ tsunami_warning_events : links

  tsunami_warning_events ||--o{ tsunami_warning_updates : tracks
  tsunami_warning_events ||--o{ tsunami_affected_zones : affects
  tsunami_warning_events ||--o{ tsunami_wave_predictions : forecasts
  tsunami_warning_events ||--o{ tsunami_observations : validates
  tsunami_affected_zones }o--|| geographic_regions : inside
  tsunami_evacuation_zones }o--|| geographic_regions : located_in

  seismic_sensors ||--o{ sensor_credentials : authenticates
  seismic_sensors ||--o{ sensor_readings : emits
  seismic_sensors ||--o{ sensor_waveform_metadata : references
  seismic_sensors ||--o{ sensor_health_logs : monitors
  seismic_sensors ||--o{ sensor_calibration_records : calibrates

  notifications ||--o{ notification_delivery_logs : delivers
  users ||--o{ audit_logs : generates
```
