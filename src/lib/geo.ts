import { Coordinates, SenegalCityPreset, ShopOrder } from '../types';

export const SENEGAL_CENTER: Coordinates = { lat: 14.4974, lng: -14.4524 };
export const DAKAR_DEFAULT: Coordinates = { lat: 14.6937, lng: -17.4441 };

export const SENEGAL_BOUNDS: [[number, number], [number, number]] = [
  [12.15, -17.75],
  [16.85, -11.2],
];

export const SENEGAL_CITY_PRESETS: SenegalCityPreset[] = [
  { name: 'Sénégal', region: 'Vue globale', lat: 14.4974, lng: -14.4524, zoom: 7 },
  { name: 'Dakar Plateau', region: 'Dakar', lat: 14.6708, lng: -17.4381, zoom: 13 },
  { name: 'Almadies / Ouakam', region: 'Dakar', lat: 14.745, lng: -17.515, zoom: 13 },
  { name: 'Guédiawaye / Pikine', region: 'Dakar', lat: 14.7692, lng: -17.3908, zoom: 13 },
  { name: 'Thiès', region: 'Thiès', lat: 14.791, lng: -16.9359, zoom: 13 },
  { name: 'Mbour / Saly', region: 'Thiès', lat: 14.4219, lng: -16.9639, zoom: 12 },
  { name: 'Saint-Louis', region: 'Saint-Louis', lat: 16.0179, lng: -16.4896, zoom: 13 },
  { name: 'Touba', region: 'Diourbel', lat: 14.85, lng: -15.8833, zoom: 13 },
  { name: 'Kaolack', region: 'Kaolack', lat: 14.15, lng: -16.0833, zoom: 13 },
  { name: 'Ziguinchor', region: 'Ziguinchor', lat: 12.5681, lng: -16.2719, zoom: 13 },
];

export const SENEGAL_CITIES = [
  'Dakar',
  'Pikine',
  'Guédiawaye',
  'Rufisque',
  'Thiès',
  'Mbour',
  'Saint-Louis',
  'Touba',
  'Kaolack',
  'Ziguinchor',
  'Diourbel',
  'Tambacounda',
  'Louga',
  'Kolda',
];

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle distance in kilometers between two GPS coordinates.
 */
export function haversineKm(a: Coordinates, b: Coordinates): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Road-adjusted estimate (urban Senegal factor ~1.28x straight line).
 */
export function estimateRoadKm(a: Coordinates, b: Coordinates): number {
  return Math.max(0.1, Number((haversineKm(a, b) * 1.28).toFixed(2)));
}

/**
 * Estimated travel duration in minutes for urban courier traffic (~26 km/h avg).
 */
export function estimateEtaMinutes(distanceKm: number, vehicleType: string = 'moto'): number {
  const avgSpeedKmh =
    vehicleType === 'velo' ? 14 : vehicleType === 'voiture' ? 22 : vehicleType === 'scooter' ? 26 : 30;
  return Math.max(2, Math.round((distanceKm / avgSpeedKmh) * 60));
}

export function formatDistance(km: number): string {
  if (km < 1) {
    return `${Math.round(km * 1000)} m`;
  }
  return `${km.toFixed(1).replace('.', ',')} km`;
}

export function formatFcfa(amount: number): string {
  return `${Math.round(amount).toLocaleString('fr-FR')} FCFA`;
}

/**
 * Safely converts Firestore Timestamp, Date, number, or ISO string to epoch ms.
 */
export function toTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null) {
    const maybe = value as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') {
      const ms = maybe.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (value instanceof Date) {
      const ms = value.getTime();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof maybe.seconds === 'number' && Number.isFinite(maybe.seconds)) {
      return maybe.seconds * 1000;
    }
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function safeFormatTimeFr(value: unknown): string {
  const ms = toTimestampMs(value);
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * Orders pending deliveries from closest to farthest using either direct distance
 * from courier or chained nearest-neighbor route optimization.
 */
export function sortAndOptimizeOrders(
  orders: ShopOrder[],
  courierPos: Coordinates,
  mode: 'distance' | 'route' = 'route'
): Array<ShopOrder & { distanceFromCourierKm: number; legDistanceKm: number; rank: number }> {
  const active = orders.filter((o) => o.deliveryStatus !== 'livree' && o.deliveryStatus !== 'absent');
  const finished = orders.filter((o) => o.deliveryStatus === 'livree' || o.deliveryStatus === 'absent');

  let orderedActive: Array<ShopOrder & { distanceFromCourierKm: number; legDistanceKm: number }> = [];

  if (mode === 'distance') {
    orderedActive = [...active]
      .map((order) => {
        const d = estimateRoadKm(courierPos, { lat: order.customerLat, lng: order.customerLng });
        return { ...order, distanceFromCourierKm: d, legDistanceKm: d };
      })
      .sort((a, b) => a.distanceFromCourierKm - b.distanceFromCourierKm);
  } else {
    // Chained nearest-neighbor optimization starting at courier current position
    const remaining = [...active];
    let currentPos = courierPos;
    while (remaining.length > 0) {
      let bestIdx = 0;
      let bestLeg = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const leg = estimateRoadKm(currentPos, {
          lat: remaining[i].customerLat,
          lng: remaining[i].customerLng,
        });
        if (leg < bestLeg) {
          bestLeg = leg;
          bestIdx = i;
        }
      }
      const next = remaining.splice(bestIdx, 1)[0];
      const directDist = estimateRoadKm(courierPos, { lat: next.customerLat, lng: next.customerLng });
      orderedActive.push({
        ...next,
        distanceFromCourierKm: directDist,
        legDistanceKm: bestLeg,
      });
      currentPos = { lat: next.customerLat, lng: next.customerLng };
    }
  }

  const mappedFinished = finished
    .map((order) => {
      const d = estimateRoadKm(courierPos, { lat: order.customerLat, lng: order.customerLng });
      return { ...order, distanceFromCourierKm: d, legDistanceKm: d };
    })
    .sort((a, b) => {
      const tA = toTimestampMs(a.deliveredAt) || toTimestampMs(a.updatedAt);
      const tB = toTimestampMs(b.deliveredAt) || toTimestampMs(b.updatedAt);
      return tB - tA;
    });

  return [...orderedActive, ...mappedFinished].map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));
}

export interface RoadRouteResult {
  polyline: Array<[number, number]>;
  distanceKm: number;
  durationMin: number;
  isLiveOsrm: boolean;
}

/**
 * Fetches real road itinerary via public OSRM routing engine (OpenStreetMap).
 * Falls back cleanly to a direct segment when offline or unreachable.
 */
export async function fetchRoadRoute(
  from: Coordinates,
  to: Coordinates,
  vehicleType: string = 'moto'
): Promise<RoadRouteResult> {
  const fallbackDist = estimateRoadKm(from, to);
  const fallback: RoadRouteResult = {
    polyline: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
    distanceKm: fallbackDist,
    durationMin: estimateEtaMinutes(fallbackDist, vehicleType),
    isLiveOsrm: false,
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return fallback;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (!res.ok) return fallback;
    const data = await res.json();
    const route = data?.routes?.[0];
    if (!route?.geometry?.coordinates?.length) return fallback;

    const polyline: Array<[number, number]> = route.geometry.coordinates.map(
      ([lng, lat]: [number, number]) => [lat, lng]
    );
    const distanceKm = Number((route.distance / 1000).toFixed(2));
    const osrmMinutes = Math.max(1, Math.round(route.duration / 60));

    return {
      polyline,
      distanceKm: Math.max(0.1, distanceKm),
      durationMin: vehicleType === 'moto' ? Math.max(1, Math.round(osrmMinutes * 0.85)) : osrmMinutes,
      isLiveOsrm: true,
    };
  } catch {
    return fallback;
  }
}

export function buildExternalGpsUrl(lat: number, lng: number, _label?: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}&travelmode=driving&dir_action=navigate`;
}

const LAST_GPS_KEY = 'shop_livreur_last_gps_v1';

export function readLastGpsPosition(): Coordinates | null {
  try {
    const raw = localStorage.getItem(LAST_GPS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.lat === 'number' &&
      typeof parsed?.lng === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng)
    ) {
      return { lat: parsed.lat, lng: parsed.lng };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastGpsPosition(coords: Coordinates): void {
  try {
    localStorage.setItem(
      LAST_GPS_KEY,
      JSON.stringify({
        lat: Number(coords.lat.toFixed(6)),
        lng: Number(coords.lng.toFixed(6)),
      })
    );
  } catch {
    // Ignore storage errors
  }
}

/**
 * Smooths noisy raw mobile GPS readings using an adaptive low-pass filter.
 * Ignores sub-8m jitter and low-accuracy spikes while keeping real movement responsive.
 */
export function smoothGpsCoords(
  prev: Coordinates | null,
  raw: Coordinates,
  accuracyMeters?: number | null
): Coordinates | null {
  if (!prev) return raw;

  const movedMeters = haversineKm(prev, raw) * 1000;
  const accuracy = typeof accuracyMeters === 'number' && accuracyMeters > 0 ? accuracyMeters : 25;

  // Reject very noisy readings unless the courier clearly relocated far away
  if (accuracy > 180 && movedMeters < 250) {
    return null;
  }

  // Filter stationary drift (jitter smaller than 8m or smaller than a fraction of error radius)
  if (movedMeters < 8) {
    return null;
  }

  // Snap immediately on large real jumps (e.g. simulator switch or fresh lock after tunnel)
  if (movedMeters > 160) {
    return raw;
  }

  // Stronger smoothing when accuracy is moderate; crisper tracking when GPS lock is tight
  const alpha = accuracy <= 15 ? 0.65 : accuracy <= 35 ? 0.45 : 0.28;
  return {
    lat: prev.lat + (raw.lat - prev.lat) * alpha,
    lng: prev.lng + (raw.lng - prev.lng) * alpha,
  };
}

/**
 * Fast shortest distance (in meters) from a GPS point to a road polyline.
 * Used to trigger automatic OSRM route recalculation only when the courier deviates off-route.
 */
export function distanceToPolylineMeters(
  point: Coordinates,
  polyline: Array<[number, number]>
): number {
  if (polyline.length === 0) return Infinity;
  if (polyline.length === 1) {
    return haversineKm(point, { lat: polyline[0][0], lng: polyline[0][1] }) * 1000;
  }

  const cosLat = Math.cos((point.lat * Math.PI) / 180);
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * cosLat;

  const px = point.lng * metersPerDegLng;
  const py = point.lat * metersPerDegLat;

  let minSq = Infinity;
  for (let i = 0; i < polyline.length - 1; i++) {
    const ax = polyline[i][1] * metersPerDegLng;
    const ay = polyline[i][0] * metersPerDegLat;
    const bx = polyline[i + 1][1] * metersPerDegLng;
    const by = polyline[i + 1][0] * metersPerDegLat;

    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    let t = 0;
    if (lenSq > 0) {
      t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
    }
    const cx = ax + t * abx;
    const cy = ay + t * aby;
    const dx = px - cx;
    const dy = py - cy;
    const dSq = dx * dx + dy * dy;
    if (dSq < minSq) minSq = dSq;
  }

  return Math.sqrt(minSq);
}

