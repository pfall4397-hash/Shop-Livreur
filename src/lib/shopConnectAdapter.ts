import { Timestamp } from 'firebase/firestore';
import { Coordinates, DeliveryStatus, PaymentStatus, ShopOrder } from '../types';
import { DAKAR_DEFAULT } from './geo';

/**
 * Known Senegal cities & Dakar neighborhoods used to approximate map pins
 * only when a SHOP CONNECT order does not yet store explicit deliveryLat/deliveryLng.
 */
const SENEGAL_PLACE_COORDS: Array<{ keys: string[]; coords: Coordinates }> = [
  { keys: ['almadies', 'ngor', 'virage'], coords: { lat: 14.7458, lng: -17.5142 } },
  { keys: ['ouakam', 'mamelles'], coords: { lat: 14.7235, lng: -17.4932 } },
  { keys: ['mermoz', 'sacré-coeur', 'sacre-coeur', 'sacre coeur', 'fann'], coords: { lat: 14.7069, lng: -17.4694 } },
  { keys: ['point e', 'amitié', 'amitie', 'liberté', 'liberte'], coords: { lat: 14.6968, lng: -17.4565 } },
  { keys: ['parcelles', 'unite', 'unité'], coords: { lat: 14.7634, lng: -17.4417 } },
  { keys: ['grand yoff', 'patte d’oie', 'patte doie'], coords: { lat: 14.7393, lng: -17.4508 } },
  { keys: ['yoff'], coords: { lat: 14.7568, lng: -17.4754 } },
  { keys: ['medina', 'médina', 'gueule tapée', 'fass'], coords: { lat: 14.6821, lng: -17.4488 } },
  { keys: ['plateau', 'sandaga', 'kermel'], coords: { lat: 14.6712, lng: -17.4375 } },
  { keys: ['hann', 'maristes', 'bel air'], coords: { lat: 14.7267, lng: -17.4301 } },
  { keys: ['guediawaye', 'guédiawaye', 'golf sud'], coords: { lat: 14.7731, lng: -17.3941 } },
  { keys: ['pikine', 'thiaroye'], coords: { lat: 14.7547, lng: -17.3907 } },
  { keys: ['keur massar', 'malika', 'yeumbeul'], coords: { lat: 14.7825, lng: -17.3168 } },
  { keys: ['rufisque', 'bargny', 'diamniadio'], coords: { lat: 14.7167, lng: -17.2667 } },
  { keys: ['thies', 'thiès', 'randoulène'], coords: { lat: 14.791, lng: -16.9359 } },
  { keys: ['mbour', 'saly', 'somone', 'ngaparou'], coords: { lat: 14.4219, lng: -16.9639 } },
  { keys: ['saint-louis', 'saint louis', 'ndar'], coords: { lat: 16.0179, lng: -16.4896 } },
  { keys: ['touba', 'mbacké', 'mbacke'], coords: { lat: 14.85, lng: -15.8833 } },
  { keys: ['diourbel'], coords: { lat: 14.65, lng: -16.2333 } },
  { keys: ['kaolack'], coords: { lat: 14.15, lng: -16.0833 } },
  { keys: ['ziguinchor', 'casamance'], coords: { lat: 12.5681, lng: -16.2719 } },
  { keys: ['tambacounda'], coords: { lat: 13.7699, lng: -13.6673 } },
  { keys: ['louga'], coords: { lat: 15.6167, lng: -16.2167 } },
  { keys: ['kolda'], coords: { lat: 12.8833, lng: -14.95 } },
  { keys: ['fatick'], coords: { lat: 14.339, lng: -16.4112 } },
  { keys: ['matam'], coords: { lat: 15.6559, lng: -13.2554 } },
  { keys: ['dakar'], coords: DAKAR_DEFAULT },
];

export function resolveFallbackCoords(address?: string, city?: string): Coordinates {
  const haystack = `${address || ''} ${city || ''}`.toLowerCase();
  for (const place of SENEGAL_PLACE_COORDS) {
    if (place.keys.some((k) => haystack.includes(k))) {
      return place.coords;
    }
  }
  return DAKAR_DEFAULT;
}

export interface RawShopConnectItem {
  productId?: string;
  title?: string;
  price?: number;
  quantity?: number;
  imageUrl?: string;
}

export interface RawShopConnectOrder {
  id?: string;
  orderId?: string;
  orderNumber?: string;
  qrToken?: string;
  buyerId?: string;
  buyerName?: string;
  buyerPhone?: string;
  customerName?: string;
  customerPhone?: string;
  deliveryAddress?: string;
  deliveryCity?: string;
  customerAddress?: string;
  customerNeighborhood?: string;
  customerCity?: string;
  deliveryLat?: number;
  deliveryLng?: number;
  customerLat?: number;
  customerLng?: number;
  shopId?: string;
  shopOwnerId?: string;
  shopName?: string;
  merchantName?: string;
  merchantPhone?: string;
  courierId?: string;
  courierName?: string;
  assignedCourierId?: string;
  createdByUid?: string;
  items?: RawShopConnectItem[];
  productName?: string;
  productPhotoUrl?: string;
  productCategory?: string;
  quantity?: number;
  subtotal?: number;
  deliveryFee?: number;
  deliveryFeeFcfa?: number;
  totalAmount?: number;
  totalPriceFcfa?: number;
  paymentMethod?: string;
  paymentStatus?: string;
  orderStatus?: string;
  deliveryStatus?: string;
  notes?: string;
  createdAt?: Timestamp;
  orderDate?: Timestamp;
  updatedAt?: Timestamp;
  deliveredAt?: Timestamp;
}

const SCANNED_CACHE_PREFIX = 'shop_livreur_scanned_meta_v1_';
const ABSENT_CACHE_PREFIX = 'shop_livreur_absent_meta_v1_';

export interface LocalScanMeta {
  scannedAtIso: string;
  distanceKm?: number;
}

export interface LocalAbsentMeta {
  reason: string;
  atIso: string;
}

export function readLocalScanMeta(uid: string): Record<string, LocalScanMeta> {
  try {
    const raw = localStorage.getItem(`${SCANNED_CACHE_PREFIX}${uid}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveLocalScanMeta(uid: string, orderId: string, distanceKm?: number): void {
  try {
    const current = readLocalScanMeta(uid);
    current[orderId] = { scannedAtIso: new Date().toISOString(), distanceKm };
    localStorage.setItem(`${SCANNED_CACHE_PREFIX}${uid}`, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
}

export function readLocalAbsentMeta(uid: string): Record<string, LocalAbsentMeta> {
  try {
    const raw = localStorage.getItem(`${ABSENT_CACHE_PREFIX}${uid}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveLocalAbsentMeta(uid: string, orderId: string, reason: string): void {
  try {
    const current = readLocalAbsentMeta(uid);
    current[orderId] = { reason, atIso: new Date().toISOString() };
    localStorage.setItem(`${ABSENT_CACHE_PREFIX}${uid}`, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
}

export function clearLocalAbsentMeta(uid: string, orderId: string): void {
  try {
    const current = readLocalAbsentMeta(uid);
    delete current[orderId];
    localStorage.setItem(`${ABSENT_CACHE_PREFIX}${uid}`, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
}

function mapStatus(
  raw: RawShopConnectOrder,
  orderId: string,
  scanMeta: Record<string, LocalScanMeta>,
  absentMeta: Record<string, LocalAbsentMeta>
): DeliveryStatus {
  const scStatus = (raw.orderStatus || '').toLowerCase();
  const slStatus = (raw.deliveryStatus || '').toLowerCase();

  if (scStatus === 'delivered' || slStatus === 'livree') return 'livree';
  if (scStatus === 'cancelled' || scStatus === 'refunded' || slStatus === 'absent') return 'absent';
  if (absentMeta[orderId]) return 'absent';
  if (scStatus === 'in_delivery' || slStatus === 'en_cours') return 'en_cours';
  if (scanMeta[orderId] || slStatus === 'scannee') return 'scannee';
  return 'en_attente';
}

function mapPaymentStatus(raw: RawShopConnectOrder): PaymentStatus {
  const p = (raw.paymentStatus || '').toLowerCase();
  if (p === 'paid' || p === 'succeeded' || p === 'paye') return 'paye';
  return 'a_la_livraison';
}

/**
 * Converts a live SHOP CONNECT Firestore order document into the unified ShopOrder shape
 * used across SHOP LIVREUR UI screens.
 */
export function normalizeShopConnectOrder(
  docId: string,
  raw: RawShopConnectOrder,
  uid: string
): ShopOrder {
  const orderId = raw.id || raw.orderId || docId;
  const scanMeta = readLocalScanMeta(uid);
  const absentMeta = readLocalAbsentMeta(uid);

  const items = Array.isArray(raw.items) ? raw.items : [];
  const firstItem = items[0];
  const totalQty =
    items.length > 0
      ? items.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0)
      : Number(raw.quantity) || 1;
  const productSummary =
    items.length > 1
      ? `${firstItem?.title || 'Produit'} (+${items.length - 1} autre${items.length > 2 ? 's' : ''})`
      : firstItem?.title || raw.productName || 'Commande SHOP CONNECT';

  const city = (raw.deliveryCity || raw.customerCity || 'Dakar').trim();
  const address = (raw.deliveryAddress || raw.customerAddress || city).trim();
  const neighborhood =
    raw.customerNeighborhood ||
    (address.includes(',') ? address.split(',')[0].trim().slice(0, 40) : city);

  const rawLat = raw.deliveryLat ?? raw.customerLat;
  const rawLng = raw.deliveryLng ?? raw.customerLng;
  const hasExplicitLatLng =
    typeof rawLat === 'number' &&
    typeof rawLng === 'number' &&
    Number.isFinite(rawLat) &&
    Number.isFinite(rawLng) &&
    Math.abs(rawLat) <= 90 &&
    Math.abs(rawLng) <= 180 &&
    !(rawLat === 0 && rawLng === 0);
  const fallback = resolveFallbackCoords(address, city);
  const lat = hasExplicitLatLng ? Number(rawLat) : fallback.lat;
  const lng = hasExplicitLatLng ? Number(rawLng) : fallback.lng;

  const shortSuffix = orderId.slice(-6).toUpperCase();
  const orderNumber = raw.orderNumber || `SC-${shortSuffix}`;
  const nowTs = Timestamp.now();

  const paymentMethodLabel =
    raw.paymentMethod === 'wave'
      ? 'Wave Business'
      : raw.paymentMethod === 'cod'
      ? 'Paiement à la livraison'
      : '';

  const notesParts: string[] = [];
  if (absentMeta[orderId]?.reason) {
    notesParts.push(absentMeta[orderId].reason);
  } else if (raw.notes) {
    notesParts.push(raw.notes);
  }
  if (paymentMethodLabel) {
    notesParts.push(paymentMethodLabel);
  }
  if (!hasExplicitLatLng) {
    notesParts.push('Position GPS approximée sur la ville/quartier');
  }

  return {
    orderId,
    orderNumber,
    qrToken: raw.qrToken || orderId,
    assignedCourierId: raw.courierId || raw.assignedCourierId || '',
    createdByUid: raw.shopOwnerId || raw.createdByUid || raw.buyerId || '',
    customerName: (raw.buyerName || raw.customerName || 'Client SHOP CONNECT').trim(),
    customerPhone: (raw.buyerPhone || raw.customerPhone || '').trim(),
    customerAddress: address,
    customerNeighborhood: neighborhood,
    customerCity: city,
    customerLat: lat,
    customerLng: lng,
    productName: productSummary,
    productPhotoUrl: firstItem?.imageUrl || raw.productPhotoUrl || undefined,
    productCategory: raw.productCategory || 'Commande',
    quantity: totalQty,
    totalPriceFcfa: Number(raw.totalAmount ?? raw.totalPriceFcfa ?? 0),
    merchantName: (raw.shopName || raw.merchantName || 'Boutique SHOP CONNECT').trim(),
    merchantPhone: (raw.merchantPhone || '').trim(),
    paymentStatus: mapPaymentStatus(raw),
    deliveryStatus: mapStatus(raw, orderId, scanMeta, absentMeta),
    deliveryFeeFcfa: Number(raw.deliveryFee ?? raw.deliveryFeeFcfa ?? 1500),
    notes: notesParts.join(' · ') || undefined,
    distanceKmAtScan: scanMeta[orderId]?.distanceKm,
    orderDate: raw.createdAt || raw.orderDate || nowTs,
    deliveredAt: raw.deliveredAt,
    updatedAt: raw.updatedAt || raw.createdAt || nowTs,
    // Extra references stored for Shop Connect notifications
    buyerId: raw.buyerId,
    shopOwnerId: raw.shopOwnerId,
    courierName: raw.courierName,
  } as ShopOrder;
}

/**
 * LocalStorage list of delivery events/history for courier review without modifying Shop Connect's schema.
 */
const EVENTS_STORAGE_PREFIX = 'shop_livreur_events_v1_';

export interface LocalDeliveryEventItem {
  eventId: string;
  orderId: string;
  orderNumber: string;
  courierId: string;
  type: 'scan' | 'tour_start' | 'delivered' | 'absent' | 'rescheduled';
  message: string;
  lat: number;
  lng: number;
  createdAtIso: string;
}

export function readLocalEvents(uid: string): LocalDeliveryEventItem[] {
  try {
    const raw = localStorage.getItem(`${EVENTS_STORAGE_PREFIX}${uid}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendLocalEvent(
  uid: string,
  event: Omit<LocalDeliveryEventItem, 'eventId' | 'createdAtIso'>
): LocalDeliveryEventItem[] {
  const existing = readLocalEvents(uid);
  const next: LocalDeliveryEventItem = {
    ...event,
    eventId: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAtIso: new Date().toISOString(),
  };
  const updated = [next, ...existing].slice(0, 60);
  try {
    localStorage.setItem(`${EVENTS_STORAGE_PREFIX}${uid}`, JSON.stringify(updated));
  } catch {
    // Ignore storage errors
  }
  return updated;
}
