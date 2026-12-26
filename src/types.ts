import { Timestamp } from 'firebase/firestore';

export type VehicleType = 'moto' | 'scooter' | 'voiture' | 'velo';

export type PaymentStatus = 'paye' | 'a_la_livraison';

export type DeliveryStatus =
  | 'en_attente'
  | 'scannee'
  | 'en_cours'
  | 'livree'
  | 'absent';

export type AppScreen = 'scanner' | 'orders' | 'detail' | 'map' | 'profile';

export interface CourierProfile {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  city: string;
  vehicleType: VehicleType;
  photoUrl?: string;
  gpsSharingEnabled: boolean;
  currentLat: number;
  currentLng: number;
  deliveryFeePerOrder: number;
  deliveredCount: number;
  failedCount: number;
  totalDistanceKm: number;
  totalEarningsFcfa: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ShopOrder {
  orderId: string;
  orderNumber: string;
  qrToken: string;
  assignedCourierId: string;
  createdByUid: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerNeighborhood: string;
  customerCity: string;
  customerPhotoUrl?: string;
  customerLat: number;
  customerLng: number;
  productName: string;
  productPhotoUrl?: string;
  productCategory: string;
  quantity: number;
  totalPriceFcfa: number;
  merchantName: string;
  merchantPhone: string;
  paymentStatus: PaymentStatus;
  deliveryStatus: DeliveryStatus;
  deliveryFeeFcfa: number;
  notes?: string;
  distanceKmAtScan?: number;
  orderDate: Timestamp;
  scannedAt?: Timestamp;
  deliveredAt?: Timestamp;
  deliveryLat?: number;
  deliveryLng?: number;
  updatedAt: Timestamp;
  buyerId?: string;
  shopOwnerId?: string;
  courierName?: string;
}

export interface DeliveryEvent {
  eventId: string;
  orderId: string;
  orderNumber: string;
  courierId: string;
  type: 'scan' | 'tour_start' | 'delivered' | 'absent' | 'rescheduled';
  message: string;
  lat: number;
  lng: number;
  recipientTarget: 'client_et_commercant' | 'systeme';
  createdAt: Timestamp;
}

export interface AppNotification {
  notifId: string;
  orderId: string;
  orderNumber: string;
  courierId: string;
  recipientRole: 'client' | 'commercant';
  recipientName: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: Timestamp;
}

export interface QueuedOfflineAction {
  id: string;
  type: 'scan' | 'delivered' | 'absent' | 'tour_start';
  orderIdOrToken: string;
  lat: number;
  lng: number;
  distanceKm?: number;
  note?: string;
  queuedAtIso: string;
}

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface SenegalCityPreset {
  name: string;
  region: string;
  lat: number;
  lng: number;
  zoom: number;
}
