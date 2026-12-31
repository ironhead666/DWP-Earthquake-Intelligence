export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function isIndonesiaRegion(lat: number, lon: number, locationText = ''): boolean {
  const withinBox = lat >= -12.5 && lat <= 7.5 && lon >= 93.0 && lon <= 143.0;
  if (withinBox) return true;
  const lower = locationText.toLowerCase();
  return (
    lower.includes('indonesia') ||
    lower.includes('sumatra') ||
    lower.includes('sumatera') ||
    lower.includes('java') ||
    lower.includes('jawa') ||
    lower.includes('sulawesi') ||
    lower.includes('kalimantan') ||
    lower.includes('papua') ||
    lower.includes('maluku') ||
    lower.includes('banda') ||
    lower.includes('ntt') ||
    lower.includes('ntb') ||
    lower.includes('bali')
  );
}

export function formatUtcToWib(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return isoUtc;
  const wibMs = date.getTime() + 7 * 60 * 60 * 1000;
  const w = new Date(wibMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${w.getUTCFullYear()}-${pad(w.getUTCMonth() + 1)}-${pad(w.getUTCDate())} ${pad(w.getUTCHours())}:${pad(w.getUTCMinutes())}:${pad(w.getUTCSeconds())} WIB`;
}

export function parseBmkgCoordinate(rawCoord: string): { lat: number; lon: number } | null {
  if (!rawCoord || typeof rawCoord !== 'string') return null;
  const parts = rawCoord.split(',').map((s) => s.trim());
  if (parts.length !== 2) return null;
  const lat = Number.parseFloat(parts[0]);
  const lon = Number.parseFloat(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

export function parseBmkgDepthKm(rawDepth: string | number | undefined): number {
  if (typeof rawDepth === 'number' && Number.isFinite(rawDepth)) return rawDepth;
  if (!rawDepth) return 10;
  const match = String(rawDepth).match(/([\d.]+)/);
  return match ? Number.parseFloat(match[1]) : 10;
}

export function parseBmkgMagnitude(rawMag: string | number | undefined): number {
  if (typeof rawMag === 'number' && Number.isFinite(rawMag)) return rawMag;
  if (!rawMag) return 0;
  const normalized = String(rawMag).replace(',', '.');
  const num = Number.parseFloat(normalized);
  return Number.isFinite(num) ? num : 0;
}
