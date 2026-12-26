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
      const tA = a.deliveredAt?.toMillis() || a.updatedAt?.toMillis() || 0;
      const tB = b.deliveredAt?.toMillis() || b.updatedAt?.toMillis() || 0;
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

export function buildExternalGpsUrl(lat: number, lng: number, label: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}&travelmode=driving&dir_action=navigate&destination_name=${encodeURIComponent(label)}`;
}
