import { GoogleGenAI } from '@google/genai';
import type {
  AIAnalysisResult,
  NormalizedEarthquakeEvent,
  TsunamiSystemStatus,
} from '../../src/types/seismic.ts';

let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
}

const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Concise factual summary of the earthquake event.' },
    event_facts: {
      type: 'array',
      items: { type: 'string' },
      description: 'Verified numeric and geographic facts strictly from provided data.',
    },
    historical_context: {
      type: 'string',
      description: 'General regional seismic context without inventing unverified historical event IDs.',
    },
    potential_impact: {
      type: 'string',
      description: 'Cautious scientific explanation of how depth, magnitude, and proximity affect shaking.',
    },
    data_limitations: {
      type: 'array',
      items: { type: 'string' },
      description: 'Key caveats such as preliminary estimates, provider discrepancies, or unverified tsunami status.',
    },
    official_tsunami_status: {
      type: 'string',
      description: 'Must reflect ONLY the provided official tsunami status — never invent or override a warning.',
    },
    safety_recommendations: {
      type: 'array',
      items: { type: 'string' },
      description: 'Standard general earthquake preparedness and official guidance reminders.',
    },
    source_references: {
      type: 'array',
      items: { type: 'string' },
      description: 'Explicit provider attributions (e.g. BMKG, USGS, InaTEWS).',
    },
  },
  required: [
    'summary',
    'event_facts',
    'historical_context',
    'potential_impact',
    'data_limitations',
    'official_tsunami_status',
    'safety_recommendations',
    'source_references',
  ],
};

export async function generateEarthquakeAnalysis(
  event: NormalizedEarthquakeEvent,
  tsunamiStatus: TsunamiSystemStatus,
  language: 'en' | 'id'
): Promise<AIAnalysisResult> {
  const ai = getAiClient();
  if (!ai) {
    const err = new Error(
      'GEMINI_API_KEY is not configured in server secrets. Core earthquake monitoring remains fully operational.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  const languageLabel = language === 'id' ? 'Bahasa Indonesia' : 'English';
  const systemInstruction = [
    'You are the DWP Earthquake Intelligence Scientific Analysis Module.',
    `Respond exclusively in ${languageLabel}.`,
    'STRICT SCIENTIFIC AND SAFETY RULES:',
    '- Earthquakes cannot currently be predicted reliably with exact time, location, and magnitude. Never predict future earthquakes.',
    '- Never invent magnitudes, depths, coordinates, felt counts, casualties, or historical event IDs.',
    '- Never independently declare, upgrade, downgrade, or cancel a tsunami warning. Always defer to official authorities (BMKG InaTEWS).',
    '- Missing tsunami data (DATA_UNAVAILABLE) must NEVER be interpreted as safe.',
    '- Never estimate an exact tsunami arrival time or wave height unless explicitly present in the provided official bulletin.',
    '- Clearly attribute all figures to their exact reporting agency (BMKG or USGS) and note any discrepancy between providers.',
    '- Distinguish clearly between earthquake detection (event already occurred) and official emergency warning.',
  ].join('\n');

  const payload = {
    event_id: event.id,
    preferred_provider: event.preferredProvider,
    origin_time_utc: event.originTimeUtc,
    origin_time_wib: event.originTimeWib,
    latitude: event.latitude,
    longitude: event.longitude,
    depth_km: event.depthKm,
    magnitude: event.magnitude,
    magnitude_type: event.magnitudeType,
    location_text: event.locationText,
    felt_report: event.feltReport,
    mmi: event.mmi,
    raw_provider_tsunami_note: event.tsunamiPotentialLabel,
    reconciliation: event.reconciliation,
    source_observations: event.sourceObservations.map((o) => ({
      provider: o.provider,
      provider_event_id: o.providerEventId,
      magnitude: o.magnitude,
      depth_km: o.depthKm,
      latitude: o.latitude,
      longitude: o.longitude,
      source_url: o.sourceUrl,
    })),
    official_inatews_status: {
      overall_status: tsunamiStatus.overallStatus,
      latest_bulletin: tsunamiStatus.latestBulletin
        ? {
            authority: tsunamiStatus.latestBulletin.issuingAuthority,
            bulletin_id: tsunamiStatus.latestBulletin.officialBulletinId,
            status: tsunamiStatus.latestBulletin.status,
            warning_level: tsunamiStatus.latestBulletin.warningLevel,
            published_at_utc: tsunamiStatus.latestBulletin.publishedAtUtc,
          }
        : null,
      note: 'If status is DATA_UNAVAILABLE, explicitly state that official verification is unavailable and do NOT imply safety.',
    },
  };

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: `Analyze this verified earthquake record and return the structured JSON report:\n${JSON.stringify(payload, null, 2)}`,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: ANALYSIS_SCHEMA,
    },
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty analysis response.');
  }
  const parsed = JSON.parse(text) as Omit<
    AIAnalysisResult,
    'eventId' | 'language' | 'model' | 'generatedAtUtc'
  >;

  return {
    eventId: event.id,
    language,
    model: 'gemini-helium',
    generatedAtUtc: new Date().toISOString(),
    ...parsed,
  };
}
