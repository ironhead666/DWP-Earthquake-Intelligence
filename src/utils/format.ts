import type { TsunamiStatusCode } from '../types/seismic';

export function getMagnitudeColor(mag: number): string {
  if (mag >= 6.0) return '#B91C1C';
  if (mag >= 5.0) return '#EF4444';
  if (mag >= 4.0) return '#F97316';
  if (mag >= 3.0) return '#EAB308';
  if (mag >= 2.0) return '#10B981';
  return '#38BDF8';
}

export function getMagnitudeLabel(mag: number): string {
  if (mag >= 6.0) return 'Major';
  if (mag >= 5.0) return 'Moderate+';
  if (mag >= 4.0) return 'Light–Mod';
  if (mag >= 3.0) return 'Minor';
  return 'Micro';
}

export function formatRelativeTime(isoUtc: string): string {
  const diffMs = Date.now() - new Date(isoUtc).getTime();
  if (Number.isNaN(diffMs)) return isoUtc;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function formatUtcShort(isoUtc: string): string {
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) return isoUtc;
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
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
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export function getTsunamiBadgeStyle(status: TsunamiStatusCode): {
  bg: string;
  border: string;
  text: string;
  label: string;
} {
  switch (status) {
    case 'WARNING_ACTIVE':
      return {
        bg: 'bg-red-950/80',
        border: 'border-red-500/70',
        text: 'text-red-200',
        label: 'WARNING ACTIVE',
      };
    case 'UNDER_EVALUATION':
      return {
        bg: 'bg-orange-950/75',
        border: 'border-orange-500/60',
        text: 'text-orange-200',
        label: 'UNDER EVALUATION',
      };
    case 'NO_WARNING_CONFIRMED':
      return {
        bg: 'bg-emerald-950/70',
        border: 'border-emerald-500/50',
        text: 'text-emerald-200',
        label: 'NO WARNING CONFIRMED',
      };
    case 'WARNING_CANCELLED':
      return {
        bg: 'bg-slate-900',
        border: 'border-slate-600',
        text: 'text-slate-200',
        label: 'WARNING CANCELLED',
      };
    case 'DATA_UNAVAILABLE':
    default:
      return {
        bg: 'bg-amber-950/60',
        border: 'border-amber-500/50',
        text: 'text-amber-200',
        label: 'DATA UNAVAILABLE',
      };
  }
}

export const REFERENCE_CITIES: Array<{ name: string; lat: number; lon: number }> = [
  { name: 'Jakarta', lat: -6.2088, lon: 106.8456 },
  { name: 'Bandung', lat: -6.9175, lon: 107.6191 },
  { name: 'Surabaya', lat: -7.2575, lon: 112.7521 },
  { name: 'Denpasar (Bali)', lat: -8.6705, lon: 115.2126 },
  { name: 'Padang', lat: -0.9471, lon: 100.4172 },
  { name: 'Medan', lat: 3.5952, lon: 98.6722 },
  { name: 'Makassar', lat: -5.1477, lon: 119.4327 },
  { name: 'Manado', lat: 1.4748, lon: 124.8421 },
  { name: 'Ambon', lat: -3.6954, lon: 128.1814 },
  { name: 'Jayapura', lat: -2.5916, lon: 140.669 },
  { name: 'Kupang', lat: -10.1772, lon: 123.607 },
  { name: 'Tokyo', lat: 35.6762, lon: 139.6503 },
];

// Simplified major subduction arcs & tectonic boundaries (Indonesia Sunda Arc, Banda, Pacific Ring)
export const TECTONIC_BOUNDARIES: Array<{ name: string; coords: Array<[number, number]> }> = [
  {
    name: 'Sunda Trench (Sumatra–Java)',
    coords: [
      [14.0, 92.2],
      [9.5, 92.5],
      [5.5, 93.2],
      [1.8, 95.3],
      [-1.5, 97.6],
      [-4.8, 100.2],
      [-6.8, 103.5],
      [-8.7, 106.5],
      [-9.8, 110.2],
      [-10.4, 114.5],
      [-10.8, 119.0],
      [-10.6, 123.5],
    ],
  },
  {
    name: 'Banda & Timor Trough',
    coords: [
      [-10.6, 123.5],
      [-9.2, 127.0],
      [-7.8, 130.5],
      [-5.5, 132.8],
      [-3.5, 131.0],
      [-2.8, 127.5],
    ],
  },
  {
    name: 'North Sulawesi & Philippine Trench',
    coords: [
      [1.8, 122.0],
      [2.2, 125.5],
      [4.5, 127.5],
      [8.0, 127.2],
      [12.5, 126.2],
      [17.5, 123.5],
      [22.5, 122.5],
      [26.5, 127.0],
      [31.0, 132.0],
      [34.5, 138.0],
      [38.5, 143.5],
      [43.0, 146.5],
    ],
  },
  {
    name: 'New Guinea / Melanesia Arc',
    coords: [
      [-1.0, 131.5],
      [-1.2, 136.5],
      [-2.5, 141.5],
      [-4.5, 146.0],
      [-6.5, 151.5],
      [-9.5, 156.5],
      [-12.5, 163.0],
      [-16.5, 167.5],
      [-22.0, 170.5],
    ],
  },
  {
    name: 'Kuril–Aleutian–Alaska Arc',
    coords: [
      [43.0, 146.5],
      [48.5, 155.0],
      [53.5, 163.0],
      [52.5, 173.0],
      [51.5, 180.0],
      [53.5, -165.0],
      [58.0, -150.0],
    ],
  },
  {
    name: 'Andes–Central America Trench',
    coords: [
      [19.0, -105.0],
      [14.5, -94.0],
      [9.0, -85.0],
      [2.0, -80.0],
      [-8.0, -81.0],
      [-18.0, -73.0],
      [-30.0, -72.5],
      [-42.0, -75.0],
      [-52.0, -75.5],
    ],
  },
];
