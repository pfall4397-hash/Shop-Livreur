import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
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
import { db, handleFirestoreError, OperationType } from './firebase';
import { DAKAR_DEFAULT, estimateRoadKm } from './geo';
import { SHOP_CONNECT_SAMPLE_ORDERS } from './sampleOrders';

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function clampString(val: string | undefined, max: number): string {
  return (val || '').trim().slice(0, max);
}

/**
 * Ensures the signed-in courier has a profile document in /couriers/{uid}.
 */
export async function ensureCourierProfile(user: User): Promise<CourierProfile> {
  const path = `couriers/${user.uid}`;
  try {
    const ref = doc(db, 'couriers', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as CourierProfile;
    }

    const initial: Record<string, unknown> = {
      uid: user.uid,
      fullName: clampString(user.displayName || 'Livreur Shop Connect', 120),
      email: clampString(user.email || '', 160),
      phone: '+221 77 000 00 00',
      city: 'Dakar',
      vehicleType: 'moto',
      gpsSharingEnabled: true,
      currentLat: DAKAR_DEFAULT.lat,
      currentLng: DAKAR_DEFAULT.lng,
      deliveryFeePerOrder: 1500,
      deliveredCount: 0,
      failedCount: 0,
      totalDistanceKm: 0,
      totalEarningsFcfa: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.photoURL) {
      initial.photoUrl = clampString(user.photoURL, 500);
    }

    await setDoc(ref, initial);
    const createdSnap = await getDoc(ref);
    return createdSnap.data() as CourierProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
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
  const path = `couriers/${uid}`;
  try {
    await updateDoc(doc(db, 'couriers', uid), {
      fullName: clampString(updates.fullName, 120) || 'Livreur Shop Connect',
      phone: clampString(updates.phone, 32),
      city: clampString(updates.city, 80) || 'Dakar',
      vehicleType: updates.vehicleType,
      gpsSharingEnabled: Boolean(updates.gpsSharingEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCourierLocation(
  uid: string,
  coords: Coordinates
): Promise<void> {
  const path = `couriers/${uid}`;
  try {
    await updateDoc(doc(db, 'couriers', uid), {
      currentLat: Number(coords.lat.toFixed(6)),
      currentLng: Number(coords.lng.toFixed(6)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Seeds realistic SHOP CONNECT sample orders assigned to this courier so
 * scanning, sorting, map navigation, and notifications can be tested end-to-end.
 */
export async function seedShopConnectOrders(uid: string): Promise<number> {
  const path = 'orders';
  try {
    const batch = writeBatch(db);
    let createdCount = 0;

    for (const seed of SHOP_CONNECT_SAMPLE_ORDERS) {
      const orderRef = doc(db, 'orders', seed.orderId);
      const existing = await getDoc(orderRef);
      if (existing.exists()) {
        continue;
      }

      batch.set(orderRef, {
        orderId: seed.orderId,
        orderNumber: seed.orderNumber,
        qrToken: seed.qrToken,
        assignedCourierId: uid,
        createdByUid: uid,
        customerName: seed.customerName,
        customerPhone: seed.customerPhone,
        customerAddress: seed.customerAddress,
        customerNeighborhood: seed.customerNeighborhood,
        customerCity: seed.customerCity,
        customerLat: seed.customerLat,
        customerLng: seed.customerLng,
        productName: seed.productName,
        productCategory: seed.productCategory,
        quantity: seed.quantity,
        totalPriceFcfa: seed.totalPriceFcfa,
        merchantName: seed.merchantName,
        merchantPhone: seed.merchantPhone,
        paymentStatus: seed.paymentStatus,
        deliveryStatus: 'en_attente',
        deliveryFeeFcfa: seed.deliveryFeeFcfa,
        notes: seed.notes,
        orderDate: Timestamp.now(),
        updatedAt: serverTimestamp(),
      });
      createdCount += 1;
    }

    if (createdCount > 0) {
      await batch.commit();
    }
    return createdCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Extracts a clean opaque QR token from raw scanned string (supports JSON payload or plain token).
 */
export function extractQrToken(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed.qrToken === 'string') return parsed.qrToken.trim();
      if (typeof parsed.token === 'string') return parsed.token.trim();
      if (typeof parsed.orderId === 'string') return parsed.orderId.trim();
    } catch {
      // Fall through to plain token
    }
  }
  if (trimmed.startsWith('SHOPCONNECT:')) {
    return trimmed.replace('SHOPCONNECT:', '').trim();
  }
  return trimmed;
}

export interface ScanResult {
  status: 'added' | 'duplicate' | 'already_delivered' | 'not_found';
  order?: ShopOrder;
  message: string;
}

/**
 * Resolves a QR token against the shared SHOP CONNECT orders collection,
 * prevents duplicates and double deliveries, and logs the scan event.
 */
export async function scanOrderByToken(
  uid: string,
  rawQrValue: string,
  courierPos: Coordinates,
  loadedOrders: ShopOrder[]
): Promise<ScanResult> {
  const token = extractQrToken(rawQrValue);
  if (!token) {
    return { status: 'not_found', message: 'QR code vide ou invalide.' };
  }

  // First check already-loaded orders assigned to courier
  let matched = loadedOrders.find(
    (o) =>
      o.qrToken.toLowerCase() === token.toLowerCase() ||
      o.orderId.toLowerCase() === token.toLowerCase() ||
      o.orderNumber.toLowerCase() === token.toLowerCase()
  );

  // If not found in local memory, query Firestore directly scoped to assignedCourierId
  if (!matched) {
    try {
      const q = query(
        collection(db, 'orders'),
        where('assignedCourierId', '==', uid),
        where('qrToken', '==', token),
        limit(1)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        matched = snap.docs[0].data() as ShopOrder;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'orders');
    }
  }

  if (!matched) {
    return {
      status: 'not_found',
      message: `Aucune commande Shop Connect trouvée pour le code « ${token} » dans vos livraisons attribuées.`,
    };
  }

  if (matched.deliveryStatus === 'livree') {
    return {
      status: 'already_delivered',
      order: matched,
      message: `La commande ${matched.orderNumber} a déjà été livrée.`,
    };
  }

  if (matched.deliveryStatus === 'scannee' || matched.deliveryStatus === 'en_cours') {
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

  const orderPath = `orders/${matched.orderId}`;
  try {
    const batch = writeBatch(db);
    const orderRef = doc(db, 'orders', matched.orderId);
    batch.update(orderRef, {
      deliveryStatus: 'scannee',
      scannedAt: serverTimestamp(),
      distanceKmAtScan: distKm,
      updatedAt: serverTimestamp(),
    });

    const eventId = makeId('evt_scan');
    batch.set(doc(db, 'deliveryEvents', eventId), {
      eventId,
      orderId: matched.orderId,
      orderNumber: matched.orderNumber,
      courierId: uid,
      type: 'scan',
      message: clampString(`QR scanné pour ${matched.customerName} (${matched.customerNeighborhood})`, 300),
      lat: Number(courierPos.lat.toFixed(6)),
      lng: Number(courierPos.lng.toFixed(6)),
      recipientTarget: 'systeme',
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      status: 'added',
      order: { ...matched, deliveryStatus: 'scannee', distanceKmAtScan: distKm },
      message: `Commande ${matched.orderNumber} ajoutée — ${matched.customerName} (${distKm.toFixed(1)} km).`,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, orderPath);
  }
}

export async function startOrderDelivery(
  uid: string,
  order: ShopOrder,
  courierPos: Coordinates
): Promise<void> {
  if (order.deliveryStatus === 'livree' || order.deliveryStatus === 'en_cours') return;
  const orderPath = `orders/${order.orderId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', order.orderId), {
      deliveryStatus: 'en_cours',
      updatedAt: serverTimestamp(),
    });

    const eventId = makeId('evt_start');
    batch.set(doc(db, 'deliveryEvents', eventId), {
      eventId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      courierId: uid,
      type: 'tour_start',
      message: clampString(`Livraison démarrée vers ${order.customerName}`, 300),
      lat: Number(courierPos.lat.toFixed(6)),
      lng: Number(courierPos.lng.toFixed(6)),
      recipientTarget: 'client_et_commercant',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, orderPath);
  }
}

/**
 * Atomically confirms delivery, logs GPS & time, updates courier KPIs,
 * and creates SHOP CONNECT notifications for BOTH client and merchant.
 */
export async function confirmOrderDelivered(
  uid: string,
  order: ShopOrder,
  courierPos: Coordinates,
  distanceKm: number,
  note?: string
): Promise<void> {
  if (order.deliveryStatus === 'livree') return;
  const orderPath = `orders/${order.orderId}`;

  try {
    const batch = writeBatch(db);
    const cleanNote = clampString(note || order.notes || 'Remis en main propre au client.', 400);

    batch.update(doc(db, 'orders', order.orderId), {
      deliveryStatus: 'livree',
      deliveredAt: serverTimestamp(),
      deliveryLat: Number(courierPos.lat.toFixed(6)),
      deliveryLng: Number(courierPos.lng.toFixed(6)),
      notes: cleanNote,
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'couriers', uid), {
      deliveredCount: increment(1),
      totalDistanceKm: increment(Number(Math.max(0.2, distanceKm).toFixed(2))),
      totalEarningsFcfa: increment(order.deliveryFeeFcfa),
      updatedAt: serverTimestamp(),
    });

    const eventId = makeId('evt_deliv');
    batch.set(doc(db, 'deliveryEvents', eventId), {
      eventId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      courierId: uid,
      type: 'delivered',
      message: clampString(`Colis livré à ${order.customerName} (${order.productName})`, 300),
      lat: Number(courierPos.lat.toFixed(6)),
      lng: Number(courierPos.lng.toFixed(6)),
      recipientTarget: 'client_et_commercant',
      createdAt: serverTimestamp(),
    });

    const clientNotifId = makeId('ntf_cli');
    batch.set(doc(db, 'notifications', clientNotifId), {
      notifId: clientNotifId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      courierId: uid,
      recipientRole: 'client',
      recipientName: clampString(order.customerName, 120),
      title: clampString(`Commande ${order.orderNumber} livrée`, 140),
      body: clampString(`Votre produit « ${order.productName} » a bien été livré. Merci d'utiliser Shop Connect !`, 320),
      read: false,
      createdAt: serverTimestamp(),
    });

    const merchNotifId = makeId('ntf_mrc');
    batch.set(doc(db, 'notifications', merchNotifId), {
      notifId: merchNotifId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      courierId: uid,
      recipientRole: 'commercant',
      recipientName: clampString(order.merchantName, 120),
      title: clampString(`Livraison confirmée — ${order.orderNumber}`, 140),
      body: clampString(`Le livreur a remis le colis à ${order.customerName} (${order.customerNeighborhood}).`, 320),
      read: false,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, orderPath);
  }
}

export async function markOrderAbsent(
  uid: string,
  order: ShopOrder,
  courierPos: Coordinates,
  reason: string
): Promise<void> {
  if (order.deliveryStatus === 'livree') return;
  const orderPath = `orders/${order.orderId}`;

  try {
    const batch = writeBatch(db);
    const cleanReason = clampString(reason || 'Client injoignable lors du passage.', 400);

    batch.update(doc(db, 'orders', order.orderId), {
      deliveryStatus: 'absent',
      deliveryLat: Number(courierPos.lat.toFixed(6)),
      deliveryLng: Number(courierPos.lng.toFixed(6)),
      notes: cleanReason,
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'couriers', uid), {
      failedCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    const eventId = makeId('evt_abs');
    batch.set(doc(db, 'deliveryEvents', eventId), {
      eventId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      courierId: uid,
      type: 'absent',
      message: clampString(`Client absent : ${order.customerName} — ${cleanReason}`, 300),
      lat: Number(courierPos.lat.toFixed(6)),
      lng: Number(courierPos.lng.toFixed(6)),
      recipientTarget: 'client_et_commercant',
      createdAt: serverTimestamp(),
    });

    const notifId = makeId('ntf_abs');
    batch.set(doc(db, 'notifications', notifId), {
      notifId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      courierId: uid,
      recipientRole: 'commercant',
      recipientName: clampString(order.merchantName, 120),
      title: clampString(`Tentative échouée — ${order.orderNumber}`, 140),
      body: clampString(`Client ${order.customerName} absent. Motif : ${cleanReason}`, 320),
      read: false,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, orderPath);
  }
}

export async function rescheduleAbsentOrder(
  uid: string,
  order: ShopOrder,
  courierPos: Coordinates
): Promise<void> {
  if (order.deliveryStatus !== 'absent') return;
  const orderPath = `orders/${order.orderId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', order.orderId), {
      deliveryStatus: 'en_attente',
      notes: 'Reprogrammée pour une prochaine tournée.',
      updatedAt: serverTimestamp(),
    });

    const eventId = makeId('evt_resched');
    batch.set(doc(db, 'deliveryEvents', eventId), {
      eventId,
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      courierId: uid,
      type: 'rescheduled',
      message: clampString(`Commande ${order.orderNumber} reprogrammée`, 300),
      lat: Number(courierPos.lat.toFixed(6)),
      lng: Number(courierPos.lng.toFixed(6)),
      recipientTarget: 'systeme',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, orderPath);
  }
}
