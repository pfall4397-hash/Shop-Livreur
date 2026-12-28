import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Coordinates,
  CourierProfile,
  ShopOrder,
  VehicleType,
} from '../types';
import { db } from './firebase';
import { DAKAR_DEFAULT, estimateRoadKm } from './geo';
import {
  appendLocalEvent,
  clearLocalAbsentMeta,
  normalizeShopConnectOrder,
  RawShopConnectOrder,
  readLocalScanMeta,
  saveLocalAbsentMeta,
  saveLocalScanMeta,
} from './shopConnectAdapter';

const PREFS_KEY_PREFIX = 'shop_livreur_prefs_v1_';
const VALID_ID_RE = /^[a-zA-Z0-9_\-]+$/;

interface LocalCourierPrefs {
  fullName?: string;
  phone?: string;
  city?: string;
  vehicleType?: VehicleType;
  gpsSharingEnabled?: boolean;
  currentLat?: number;
  currentLng?: number;
}

function readLocalPrefs(uid: string): LocalCourierPrefs {
  try {
    const raw = localStorage.getItem(`${PREFS_KEY_PREFIX}${uid}`);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeLocalPrefs(uid: string, prefs: LocalCourierPrefs): void {
  try {
    localStorage.setItem(`${PREFS_KEY_PREFIX}${uid}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function clampString(val: string | undefined, max: number): string {
  return (val || '').trim().slice(0, max);
}

/**
 * Loads the courier profile from SHOP CONNECT's shared `users/{uid}` collection
 * merged with local delivery preferences (vehicle, GPS sharing toggle).
 */
export async function ensureCourierProfile(user: User): Promise<CourierProfile> {
  const prefs = readLocalPrefs(user.uid);
  let remote: Record<string, unknown> = {};

  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      remote = snap.data() as Record<string, unknown>;
    }
  } catch {
    // Read may be unavailable offline; fall back cleanly to Auth + local prefs
  }

  const nowTs = Timestamp.now();
  return {
    uid: user.uid,
    fullName: clampString(
      prefs.fullName ||
        (typeof remote.displayName === 'string' ? remote.displayName : '') ||
        user.displayName ||
        user.email?.split('@')[0] ||
        'Livreur Shop Connect',
      120
    ),
    email: clampString(
      (typeof remote.email === 'string' ? remote.email : '') || user.email || '',
      160
    ),
    phone: clampString(
      prefs.phone ||
        (typeof remote.phone === 'string' ? remote.phone : '') ||
        user.phoneNumber ||
        '',
      32
    ),
    city: clampString(
      prefs.city || (typeof remote.city === 'string' ? remote.city : '') || 'Dakar',
      80
    ),
    vehicleType: prefs.vehicleType || 'moto',
    photoUrl:
      (typeof remote.photoUrl === 'string' && remote.photoUrl) ||
      user.photoURL ||
      undefined,
    gpsSharingEnabled: prefs.gpsSharingEnabled ?? true,
    currentLat: prefs.currentLat ?? DAKAR_DEFAULT.lat,
    currentLng: prefs.currentLng ?? DAKAR_DEFAULT.lng,
    deliveryFeePerOrder: 1500,
    deliveredCount: 0,
    failedCount: 0,
    totalDistanceKm: 0,
    totalEarningsFcfa: 0,
    createdAt: nowTs,
    updatedAt: nowTs,
  };
}

export async function updateCourierInfo(
  uid: string,
  updates: {
    fullName: string;
    phone: string;
    city: string;
    vehicleType: VehicleType;
    gpsSharingEnabled: boolean;
  }
): Promise<void> {
  const prev = readLocalPrefs(uid);
  writeLocalPrefs(uid, {
    ...prev,
    fullName: clampString(updates.fullName, 120),
    phone: clampString(updates.phone, 32),
    city: clampString(updates.city, 80) || 'Dakar',
    vehicleType: updates.vehicleType,
    gpsSharingEnabled: Boolean(updates.gpsSharingEnabled),
  });

  // Best-effort sync to SHOP CONNECT's shared users/{uid} doc if allowed by rules
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: clampString(updates.fullName, 80),
      phone: clampString(updates.phone, 30),
      city: clampString(updates.city, 80),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Keep local preferences safely even if shared profile rules restrict specific keys
  }
}

export async function updateCourierLocation(
  uid: string,
  coords: Coordinates
): Promise<void> {
  const prev = readLocalPrefs(uid);
  writeLocalPrefs(uid, {
    ...prev,
    currentLat: Number(coords.lat.toFixed(6)),
    currentLng: Number(coords.lng.toFixed(6)),
  });
}

/**
 * Extracts a clean opaque QR token or orderId from raw scanned string.
 * Handles SHOP CONNECT / CHOP-CONNECT URLs like:
 * https://pfall4397-hash.github.io/CHOP-CONNECT/#order-ord_1798294320507_59i1r
 */
export function extractQrToken(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';

  // 1. JSON payload
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed.qrToken === 'string') return parsed.qrToken.trim();
      if (typeof parsed.token === 'string') return parsed.token.trim();
      if (typeof parsed.orderId === 'string') return parsed.orderId.trim();
      if (typeof parsed.id === 'string') return parsed.id.trim();
    } catch {
      // Fall through
    }
  }

  // 2. Known string prefixes
  if (/^(SHOPCONNECT|CHOPCONNECT):/i.test(trimmed)) {
    return trimmed.replace(/^(SHOPCONNECT|CHOPCONNECT):/i, '').trim();
  }

  // 3. Full HTTP(S) URLs
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);

      const paramKeys = ['orderId', 'order', 'token', 'qr', 'qrToken', 'id'];
      for (const key of paramKeys) {
        const val = url.searchParams.get(key);
        if (val && val.trim()) {
          return val.trim().replace(/^order[-_:]/i, '');
        }
      }

      if (url.hash) {
        const hashClean = decodeURIComponent(url.hash.replace(/^#\/?/, '').trim());
        const hashOrderMatch = hashClean.match(/(?:^|\/)order[-_/:]([a-zA-Z0-9_\-]+)/i);
        if (hashOrderMatch?.[1]) {
          return hashOrderMatch[1];
        }
        const hashParamIdx = hashClean.indexOf('?');
        if (hashParamIdx >= 0) {
          const hp = new URLSearchParams(hashClean.slice(hashParamIdx + 1));
          for (const key of paramKeys) {
            const val = hp.get(key);
            if (val && val.trim()) return val.trim().replace(/^order[-_:]/i, '');
          }
        }
        if (VALID_ID_RE.test(hashClean)) {
          return hashClean.replace(/^order[-_:]/i, '');
        }
      }

      const segments = url.pathname.split('/').filter(Boolean);
      const last = segments[segments.length - 1];
      if (last && /^ord[_-]/i.test(last)) {
        return last;
      }
    } catch {
      // Fall through
    }
  }

  // 4. Direct hash/prefix like "#order-ord_123" or "order-ord_123"
  const prefixMatch = trimmed.match(/^#?\/?order[-_/:]([a-zA-Z0-9_\-]+)$/i);
  if (prefixMatch?.[1]) {
    return prefixMatch[1];
  }

  return trimmed;
}

export interface ScanResult {
  status: 'added' | 'duplicate' | 'already_delivered' | 'not_found';
  order?: ShopOrder;
  message: string;
}

/**
 * Resolves a scanned SHOP CONNECT QR code against the shared Firestore `orders` collection.
 * Automatically normalizes SHOP CONNECT fields and prevents duplicates / double delivery.
 */
export async function scanOrderByToken(
  uid: string,
  courierName: string,
  rawQrValue: string,
  courierPos: Coordinates,
  loadedOrders: ShopOrder[]
): Promise<ScanResult> {
  const token = extractQrToken(rawQrValue);
  if (!token) {
    return { status: 'not_found', message: 'QR code vide ou invalide.' };
  }

  // 1. Check already-loaded orders assigned to this courier
  let matched = loadedOrders.find(
    (o) =>
      o.orderId.toLowerCase() === token.toLowerCase() ||
      o.qrToken.toLowerCase() === token.toLowerCase() ||
      o.orderNumber.toLowerCase() === token.toLowerCase()
  );

  // 2. Direct lookup by document ID in SHOP CONNECT's `orders` collection
  let permissionDenied = false;
  if (!matched && VALID_ID_RE.test(token)) {
    try {
      const snap = await getDoc(doc(db, 'orders', token));
      if (snap.exists()) {
        const raw = snap.data() as RawShopConnectOrder;
        const normalized = normalizeShopConnectOrder(snap.id, raw, uid);
        if (normalized.assignedCourierId && normalized.assignedCourierId !== uid) {
          return {
            status: 'not_found',
            message: `La commande ${normalized.orderNumber} est attribuée à un autre livreur.`,
          };
        }
        matched = normalized;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
        permissionDenied = true;
      }
    }
  }

  // 3. Fallback: scoped query for courierId == uid
  if (!matched) {
    try {
      const q = query(
        collection(db, 'orders'),
        where('courierId', '==', uid),
        limit(50)
      );
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        const raw = d.data() as RawShopConnectOrder;
        const norm = normalizeShopConnectOrder(d.id, raw, uid);
        if (
          norm.orderId.toLowerCase() === token.toLowerCase() ||
          norm.orderNumber.toLowerCase() === token.toLowerCase() ||
          norm.qrToken.toLowerCase() === token.toLowerCase()
        ) {
          matched = norm;
          break;
        }
      }
    } catch {
      // Ignore if query rejected
    }
  }

  if (!matched) {
    if (permissionDenied) {
      return {
        status: 'not_found',
        message: `Commande « ${token} » protégée : demandez au commerçant sur SHOP CONNECT de saisir votre ID livreur (${uid}) dans la fiche commande, puis scannez à nouveau.`,
      };
    }
    return {
      status: 'not_found',
      message: `Commande « ${token} » introuvable dans SHOP CONNECT.`,
    };
  }

  if (matched.deliveryStatus === 'livree') {
    return {
      status: 'already_delivered',
      order: matched,
      message: `La commande ${matched.orderNumber} a déjà été livrée.`,
    };
  }

  const localScans = readLocalScanMeta(uid);
  if (localScans[matched.orderId] && matched.assignedCourierId === uid) {
    return {
      status: 'duplicate',
      order: matched,
      message: `La commande ${matched.orderNumber} est déjà enregistrée dans votre tournée.`,
    };
  }

  const distKm = estimateRoadKm(courierPos, {
    lat: matched.customerLat,
    lng: matched.customerLng,
  });

  // Save scan metadata locally so we never inject unknown fields into Shop Connect's schema
  saveLocalScanMeta(uid, matched.orderId, distKm);
  clearLocalAbsentMeta(uid, matched.orderId);

  appendLocalEvent(uid, {
    orderId: matched.orderId,
    orderNumber: matched.orderNumber,
    courierId: uid,
    type: 'scan',
    message: `QR scanné pour ${matched.customerName} (${matched.customerNeighborhood})`,
    lat: Number(courierPos.lat.toFixed(6)),
    lng: Number(courierPos.lng.toFixed(6)),
  });

  // Try updating status to 'in_delivery' in SHOP CONNECT if not already in_delivery
  if (matched.deliveryStatus !== 'en_cours') {
    try {
      await updateDoc(doc(db, 'orders', matched.orderId), {
        orderStatus: 'in_delivery',
        courierId: uid,
        courierName: clampString(courierName, 80),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // If rules restrict claiming unassigned orders, local scan still keeps order visible if already assigned
    }
  }

  return {
    status: 'added',
    order: {
      ...matched,
      assignedCourierId: matched.assignedCourierId || uid,
      deliveryStatus: matched.deliveryStatus === 'en_cours' ? 'en_cours' : 'scannee',
      distanceKmAtScan: distKm,
    },
    message: `Commande ${matched.orderNumber} ajoutée — ${matched.customerName} (${distKm.toFixed(1)} km).`,
  };
}

export async function startOrderDelivery(
  uid: string,
  courierName: string,
  order: ShopOrder,
  courierPos: Coordinates
): Promise<void> {
  if (order.deliveryStatus === 'livree' || order.deliveryStatus === 'en_cours') return;
  try {
    await updateDoc(doc(db, 'orders', order.orderId), {
      orderStatus: 'in_delivery',
      courierId: uid,
      courierName: clampString(courierName, 80),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Rules may keep merchant in charge of status transitions before delivery
  }
  appendLocalEvent(uid, {
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    courierId: uid,
    type: 'tour_start',
    message: `Livraison démarrée vers ${order.customerName}`,
    lat: Number(courierPos.lat.toFixed(6)),
    lng: Number(courierPos.lng.toFixed(6)),
  });
}

/**
 * Confirms delivery directly in SHOP CONNECT's `orders/{orderId}` document
 * and notifies both the client (`buyerId`) and merchant (`shopOwnerId`).
 */
export async function confirmOrderDelivered(
  uid: string,
  courierName: string,
  order: ShopOrder,
  courierPos: Coordinates,
  note?: string
): Promise<void> {
  if (order.deliveryStatus === 'livree') return;

  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', order.orderId), {
    orderStatus: 'delivered',
    courierId: uid,
    courierName: clampString(courierName, 80),
    updatedAt: serverTimestamp(),
  });

  if (order.shopOwnerId) {
    const merchNotifId = makeId('notif');
    batch.set(doc(db, 'notifications', merchNotifId), {
      id: merchNotifId,
      recipientId: order.shopOwnerId,
      senderId: uid,
      orderId: order.orderId,
      title: `Livraison confirmée (${order.orderNumber})`,
      body: clampString(
        `${courierName} a livré le colis à ${order.customerName}.${note ? ` Note : ${note}` : ''}`,
        300
      ),
      type: 'order',
      linkTab: 'profil',
      read: false,
      createdAt: serverTimestamp(),
    });
  }

  if (order.buyerId) {
    const buyerNotifId = makeId('notif');
    batch.set(doc(db, 'notifications', buyerNotifId), {
      id: buyerNotifId,
      recipientId: order.buyerId,
      senderId: uid,
      orderId: order.orderId,
      title: `Commande ${order.orderNumber} livrée`,
      body: clampString(
        `Votre commande « ${order.productName} » a bien été livrée. Merci d'avoir commandé sur SHOP CONNECT !`,
        300
      ),
      type: 'order',
      linkTab: 'profil',
      read: false,
      createdAt: serverTimestamp(),
    });
  }

  await batch.commit();
  clearLocalAbsentMeta(uid, order.orderId);

  appendLocalEvent(uid, {
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    courierId: uid,
    type: 'delivered',
    message: `Colis livré à ${order.customerName} (${order.productName})`,
    lat: Number(courierPos.lat.toFixed(6)),
    lng: Number(courierPos.lng.toFixed(6)),
  });
}

export async function markOrderAbsent(
  uid: string,
  courierName: string,
  order: ShopOrder,
  courierPos: Coordinates,
  reason: string
): Promise<void> {
  if (order.deliveryStatus === 'livree') return;
  const cleanReason = clampString(reason || 'Client injoignable lors du passage.', 300);

  saveLocalAbsentMeta(uid, order.orderId, cleanReason);

  appendLocalEvent(uid, {
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    courierId: uid,
    type: 'absent',
    message: `Client absent : ${order.customerName} — ${cleanReason}`,
    lat: Number(courierPos.lat.toFixed(6)),
    lng: Number(courierPos.lng.toFixed(6)),
  });

  // Notify merchant in SHOP CONNECT
  if (order.shopOwnerId) {
    try {
      const notifId = makeId('notif');
      const batch = writeBatch(db);
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        recipientId: order.shopOwnerId,
        senderId: uid,
        orderId: order.orderId,
        title: `Client absent (${order.orderNumber})`,
        body: clampString(
          `${courierName} signale ${order.customerName} absent. Motif : ${cleanReason}`,
          300
        ),
        type: 'order',
        linkTab: 'profil',
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch {
      // Keep local event even if notification rules reject
    }
  }
}

export async function rescheduleAbsentOrder(
  uid: string,
  order: ShopOrder,
  courierPos: Coordinates
): Promise<void> {
  clearLocalAbsentMeta(uid, order.orderId);
  appendLocalEvent(uid, {
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    courierId: uid,
    type: 'rescheduled',
    message: `Commande ${order.orderNumber} reprogrammée`,
    lat: Number(courierPos.lat.toFixed(6)),
    lng: Number(courierPos.lng.toFixed(6)),
  });
}

const DISMISSED_NOTIFS_PREFIX = 'shop_livreur_dismissed_notifs_v1_';

export function readDismissedNotificationIds(uid: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${DISMISSED_NOTIFS_PREFIX}${uid}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function addDismissedNotificationIds(uid: string, ids: string[]): void {
  if (ids.length === 0) return;
  try {
    const existing = readDismissedNotificationIds(uid);
    ids.forEach((id) => existing.add(id));
    // Cap local cache cleanly to keep storage lightweight
    const bounded = Array.from(existing).slice(-300);
    localStorage.setItem(`${DISMISSED_NOTIFS_PREFIX}${uid}`, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Deletes a courier notification from Firestore (if allowed by SHOP CONNECT rules)
 * and always records it locally so it stays removed immediately on this device.
 */
export async function deleteCourierNotification(uid: string, notifId: string): Promise<void> {
  if (!notifId || !VALID_ID_RE.test(notifId)) {
    if (notifId) addDismissedNotificationIds(uid, [notifId]);
    return;
  }
  addDismissedNotificationIds(uid, [notifId]);
  try {
    await deleteDoc(doc(db, 'notifications', notifId));
  } catch {
    // Shared SHOP CONNECT rules may restrict hard deletes; local dismissal keeps it hidden
  }
}

/**
 * Deletes all visible notifications for the current courier.
 */
export async function deleteAllCourierNotifications(
  uid: string,
  notifIds: string[]
): Promise<void> {
  if (notifIds.length === 0) return;
  addDismissedNotificationIds(uid, notifIds);

  const validIds = notifIds.filter((id) => VALID_ID_RE.test(id)).slice(0, 450);
  if (validIds.length === 0) return;

  try {
    const batch = writeBatch(db);
    validIds.forEach((id) => {
      batch.delete(doc(db, 'notifications', id));
    });
    await batch.commit();
  } catch {
    // Keep local dismissal if shared DB rules reject batch delete
  }
}

/**
 * Disabled on the shared live SHOP CONNECT database so we never pollute real merchant orders.
 */
export async function seedShopConnectOrders(): Promise<number> {
  return 0;
}
