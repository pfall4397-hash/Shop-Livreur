import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import {
  CheckCircle2,
  ListChecks,
  Loader2,
  Map as MapIcon,
  QrCode,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthGate } from './components/AuthGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OrderDetailScreen } from './components/OrderDetailScreen';
import { OrdersScreen, RankedOrder } from './components/OrdersScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ScannerScreen } from './components/ScannerScreen';
import { SenegalMap } from './components/SenegalMap';
import {
  auth,
  db,
  testFirestoreConnection,
} from './lib/firebase';
import {
  confirmOrderDelivered,
  deleteAllCourierNotifications,
  deleteCourierNotification,
  ensureCourierProfile,
  markOrderAbsent,
  readDismissedNotificationIds,
  rescheduleAbsentOrder,
  scanOrderByToken,
  startOrderDelivery,
  updateCourierInfo,
  updateCourierLocation,
} from './lib/firestoreService';
import {
  DAKAR_DEFAULT,
  haversineKm,
  readLastGpsPosition,
  saveLastGpsPosition,
  smoothGpsCoords,
  sortAndOptimizeOrders,
  toTimestampMs,
} from './lib/geo';
import {
  enqueueOfflineAction,
  readOfflineQueue,
  removeOfflineAction,
} from './lib/offlineQueue';
import {
  normalizeShopConnectOrder,
  RawShopConnectOrder,
  readLocalEvents,
} from './lib/shopConnectAdapter';
import {
  AppNotification,
  AppScreen,
  Coordinates,
  CourierProfile,
  DeliveryEvent,
  ShopOrder,
  VehicleType,
} from './types';

function ShopLivreurApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<CourierProfile | null>(null);
  const [orders, setOrders] = useState<ShopOrder[]>([]);
  const [events, setEvents] = useState<DeliveryEvent[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const [screen, setScreen] = useState<AppScreen>('scanner');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<'distance' | 'route'>('route');
  const [courierPos, setCourierPos] = useState<Coordinates>(
    () => readLastGpsPosition() || DAKAR_DEFAULT
  );
  const [sortAnchorPos, setSortAnchorPos] = useState<Coordinates>(
    () => readLastGpsPosition() || DAKAR_DEFAULT
  );
  const [gpsActive, setGpsActive] = useState(false);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const lastRawGpsRef = useRef<Coordinates | null>(readLastGpsPosition());
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineQueueCount, setOfflineQueueCount] = useState(
    () => readOfflineQueue().length
  );
  const [toast, setToast] = useState<string | null>(null);

  const lastSavedGpsRef = useRef<{ coords: Coordinates; ts: number } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const prevScreenRef = useRef<AppScreen>('scanner');
  const dismissedNotifIdsRef = useRef<Set<string>>(new Set());

  const navigateTo = useCallback((next: AppScreen) => {
    setScreen((current) => {
      if (next === 'profile' && current !== 'profile') {
        prevScreenRef.current = current;
      }
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const refreshLocalEvents = useCallback((courierUid: string) => {
    const rawEvents = readLocalEvents(courierUid);
    setEvents(
      rawEvents.map((e) => ({
        eventId: e.eventId,
        orderId: e.orderId,
        orderNumber: e.orderNumber,
        courierId: e.courierId,
        type: e.type,
        message: e.message,
        lat: e.lat,
        lng: e.lng,
        recipientTarget: 'client_et_commercant',
        createdAt: Timestamp.fromDate(new Date(e.createdAtIso)),
      }))
    );
  }, []);

  // 1. Startup Firestore connection test + Auth state listener
  useEffect(() => {
    void testFirestoreConnection();
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const p = await ensureCourierProfile(nextUser);
          setProfile(p);
          const savedGps = readLastGpsPosition();
          const initialPos = savedGps || {
            lat: p.currentLat || DAKAR_DEFAULT.lat,
            lng: p.currentLng || DAKAR_DEFAULT.lng,
          };
          setCourierPos(initialPos);
          setSortAnchorPos(initialPos);
          lastRawGpsRef.current = initialPos;
          refreshLocalEvents(nextUser.uid);
          dismissedNotifIdsRef.current = readDismissedNotificationIds(nextUser.uid);
        } catch (err) {
          console.error(err);
        }
      } else {
        setProfile(null);
        setOrders([]);
        setEvents([]);
        setNotifications([]);
        dismissedNotifIdsRef.current = new Set();
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, [refreshLocalEvents]);

  // 2. Network connectivity monitoring
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      showToast('Connexion rétablie — synchronisation…');
    };
    const onOffline = () => {
      setIsOnline(false);
      showToast('Hors ligne — sauvegarde locale activée.');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [showToast]);

  // 3. Real-time Firestore listeners directly on SHOP CONNECT collections
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;

    // Shared SHOP CONNECT orders assigned to this courier (`courierId == uid`)
    const ordersQuery = query(
      collection(db, 'orders'),
      where('courierId', '==', uid),
      limit(60)
    );
    const unsubOrders = onSnapshot(
      ordersQuery,
      (snap) => {
        const list = snap.docs.map((d) =>
          normalizeShopConnectOrder(d.id, d.data() as RawShopConnectOrder, uid)
        );
        setOrders(list);
      },
      (err) => {
        console.error('Erreur lecture orders SHOP CONNECT:', err);
      }
    );

    // Shared SHOP CONNECT notifications sent to this courier (`recipientId == uid`)
    const notifQuery = query(
      collection(db, 'notifications'),
      where('recipientId', '==', uid),
      limit(30)
    );
    const unsubNotifs = onSnapshot(
      notifQuery,
      (snap) => {
        const dismissed = dismissedNotifIdsRef.current;
        const items: AppNotification[] = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            const notifId = d.id;
            return {
              notifId,
              orderId: String(data.orderId || ''),
              orderNumber: String(data.orderId || '').slice(-6).toUpperCase(),
              courierId: uid,
              recipientRole: 'client' as const,
              recipientName: 'SHOP CONNECT',
              title: String(data.title || 'Notification'),
              body: String(data.body || ''),
              read: Boolean(data.read),
              createdAt: (data.createdAt as Timestamp) || Timestamp.now(),
            };
          })
          .filter((item) => !dismissed.has(item.notifId));
        items.sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
        setNotifications(items);
      },
      (err) => {
        console.error('Erreur lecture notifications SHOP CONNECT:', err);
      }
    );

    return () => {
      unsubOrders();
      unsubNotifs();
    };
  }, [authReady, uid]);

  // 4. Geolocation watcher
  const gpsEnabled = profile?.gpsSharingEnabled ?? false;
  const saveCourierGpsThrottled = useCallback(
    (coords: Coordinates) => {
      if (!uid || !gpsEnabled) return;
      const now = Date.now();
      const prev = lastSavedGpsRef.current;
      if (prev) {
        const movedKm = haversineKm(prev.coords, coords);
        if (now - prev.ts < 20000 && movedKm < 0.15) return;
      }
      lastSavedGpsRef.current = { coords, ts: now };
      void updateCourierLocation(uid, coords);
    },
    [uid, gpsEnabled]
  );

  const applyIncomingGps = useCallback(
    (pos: GeolocationPosition, forceSnap: boolean) => {
      const raw = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      const acc = typeof pos.coords.accuracy === 'number' ? pos.coords.accuracy : null;

      setGpsActive(true);
      if (acc !== null && Number.isFinite(acc)) {
        setGpsAccuracy(acc);
      }

      const smoothed = forceSnap
        ? raw
        : smoothGpsCoords(lastRawGpsRef.current, raw, acc);
      if (!smoothed) return;

      lastRawGpsRef.current = smoothed;
      setCourierPos(smoothed);
      saveLastGpsPosition(smoothed);
      saveCourierGpsThrottled(smoothed);

      // Update order sorting anchor only on meaningful moves (>= 50m) so list never jumps
      setSortAnchorPos((prev) =>
        haversineKm(prev, smoothed) * 1000 >= 50 ? smoothed : prev
      );
    },
    [saveCourierGpsThrottled]
  );

  const requestRealGps = useCallback(() => {
    if (!navigator.geolocation) {
      showToast('Géolocalisation non prise en charge sur cet appareil.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        applyIncomingGps(pos, true);
        showToast('Position GPS actualisée.');
      },
      () => {
        setGpsActive(false);
        showToast('GPS indisponible — utilisez la position simulée sur la carte.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );
  }, [applyIncomingGps, showToast]);

  useEffect(() => {
    if (!uid || !gpsEnabled || !navigator.geolocation) {
      setGpsActive(false);
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        applyIncomingGps(pos, false);
      },
      () => {
        // Keep last valid GPS position smoothly instead of blanking out on a single timeout
      },
      { enableHighAccuracy: true, maximumAge: 4000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [uid, gpsEnabled, applyIncomingGps]);

  // 5. Ranked / Sorted orders from closest to farthest using stabilized anchor
  const rankedOrders = useMemo<RankedOrder[]>(() => {
    return sortAndOptimizeOrders(orders, sortAnchorPos, sortMode);
  }, [orders, sortAnchorPos, sortMode]);

  const pendingOrders = useMemo(
    () => rankedOrders.filter((o) => o.deliveryStatus !== 'livree' && o.deliveryStatus !== 'absent'),
    [rankedOrders]
  );
  const deliveredCount = useMemo(
    () => rankedOrders.filter((o) => o.deliveryStatus === 'livree').length,
    [rankedOrders]
  );
  const absentCount = useMemo(
    () => rankedOrders.filter((o) => o.deliveryStatus === 'absent').length,
    [rankedOrders]
  );
  const totalEarningsFcfa = useMemo(
    () =>
      rankedOrders
        .filter((o) => o.deliveryStatus === 'livree')
        .reduce((sum, o) => sum + (o.deliveryFeeFcfa || 1500), 0),
    [rankedOrders]
  );
  const totalDistanceKm = useMemo(
    () =>
      rankedOrders
        .filter((o) => o.deliveryStatus === 'livree')
        .reduce((sum, o) => sum + (o.distanceKmAtScan || o.distanceFromCourierKm || 0), 0),
    [rankedOrders]
  );

  const selectedOrder = useMemo<RankedOrder | null>(() => {
    if (selectedOrderId) {
      const found = rankedOrders.find((o) => o.orderId === selectedOrderId);
      if (found) return found;
    }
    return pendingOrders[0] || rankedOrders[0] || null;
  }, [selectedOrderId, rankedOrders, pendingOrders]);

  const activeIndexInPending = useMemo(() => {
    if (!selectedOrder) return 1;
    const idx = pendingOrders.findIndex((o) => o.orderId === selectedOrder.orderId);
    return idx >= 0 ? idx + 1 : 1;
  }, [selectedOrder, pendingOrders]);

  const nextPendingOrder = useMemo<RankedOrder | null>(() => {
    if (pendingOrders.length === 0) return null;
    if (!selectedOrder) return pendingOrders[0];
    const currentIdx = pendingOrders.findIndex((o) => o.orderId === selectedOrder.orderId);
    if (currentIdx === -1) return pendingOrders[0];
    if (currentIdx + 1 < pendingOrders.length) return pendingOrders[currentIdx + 1];
    return pendingOrders.length > 1 ? pendingOrders[0] : null;
  }, [selectedOrder, pendingOrders]);

  // 6. Sync offline queue when online
  const courierName = profile?.fullName || 'Livreur Shop Connect';
  const syncOfflineQueue = useCallback(async () => {
    if (!uid || !isOnline) return;
    const queue = readOfflineQueue();
    if (queue.length === 0) return;

    let synced = 0;
    for (const item of queue) {
      try {
        if (item.type === 'scan') {
          await scanOrderByToken(
            uid,
            courierName,
            item.orderIdOrToken,
            { lat: item.lat, lng: item.lng },
            orders
          );
          removeOfflineAction(item.id);
          synced += 1;
        } else if (item.type === 'delivered') {
          const ord = orders.find((o) => o.orderId === item.orderIdOrToken);
          if (ord) {
            await confirmOrderDelivered(
              uid,
              courierName,
              ord,
              { lat: item.lat, lng: item.lng },
              item.note
            );
            removeOfflineAction(item.id);
            synced += 1;
          }
        } else if (item.type === 'absent') {
          const ord = orders.find((o) => o.orderId === item.orderIdOrToken);
          if (ord) {
            await markOrderAbsent(
              uid,
              courierName,
              ord,
              { lat: item.lat, lng: item.lng },
              item.note || 'Client absent'
            );
            removeOfflineAction(item.id);
            synced += 1;
          }
        }
      } catch {
        // Keep in queue for next retry
      }
    }
    setOfflineQueueCount(readOfflineQueue().length);
    refreshLocalEvents(uid);
    if (synced > 0) {
      showToast(`${synced} action(s) hors ligne synchronisée(s) avec SHOP CONNECT.`);
    }
  }, [uid, courierName, isOnline, orders, showToast, refreshLocalEvents]);

  useEffect(() => {
    if (isOnline && uid && offlineQueueCount > 0) {
      void syncOfflineQueue();
    }
  }, [isOnline, uid, offlineQueueCount, syncOfflineQueue]);

  // ---- Handlers ----
  const handleScanCode = async (rawValue: string) => {
    if (!uid) {
      return { status: 'not_found' as const, message: 'Veuillez vous connecter.' };
    }
    if (!isOnline) {
      enqueueOfflineAction({
        type: 'scan',
        orderIdOrToken: rawValue,
        lat: courierPos.lat,
        lng: courierPos.lng,
      });
      setOfflineQueueCount(readOfflineQueue().length);
      return {
        status: 'queued' as const,
        message: 'Hors ligne : scan sauvegardé localement et prêt à synchroniser.',
      };
    }

    const result = await scanOrderByToken(uid, courierName, rawValue, courierPos, orders);
    refreshLocalEvents(uid);
    if (result.status === 'added' && result.order) {
      setOrders((prev) => {
        const exists = prev.some((o) => o.orderId === result.order!.orderId);
        return exists
          ? prev.map((o) => (o.orderId === result.order!.orderId ? result.order! : o))
          : [result.order!, ...prev];
      });
      setSelectedOrderId(result.order.orderId);
    }
    return result;
  };

  const handleStartTour = async () => {
    if (!uid || pendingOrders.length === 0) return;
    const first = pendingOrders[0];
    setSelectedOrderId(first.orderId);
    navigateTo('detail');
    if (isOnline && first.deliveryStatus !== 'en_cours') {
      try {
        await startOrderDelivery(uid, courierName, first, courierPos);
      } catch {
        // Keep navigating smoothly even if remote status update is delayed
      }
    }
    refreshLocalEvents(uid);
    showToast(`Tournée lancée — 1er arrêt : ${first.customerName}.`);
  };

  const handleConfirmDelivered = async (order: RankedOrder, note: string) => {
    if (!uid) return;
    if (!isOnline) {
      enqueueOfflineAction({
        type: 'delivered',
        orderIdOrToken: order.orderId,
        lat: courierPos.lat,
        lng: courierPos.lng,
        distanceKm: order.distanceFromCourierKm,
        note,
      });
      setOfflineQueueCount(readOfflineQueue().length);
      showToast('Hors ligne : livraison mise en file d’attente.');
      return;
    }

    try {
      await confirmOrderDelivered(uid, courierName, order, courierPos, note);
      setOrders((prev) =>
        prev.map((o) =>
          o.orderId === order.orderId
            ? { ...o, deliveryStatus: 'livree', deliveredAt: Timestamp.now() }
            : o
        )
      );
      refreshLocalEvents(uid);
      showToast(`Livraison ${order.orderNumber} confirmée — client & commerçant notifiés.`);

      const remaining = pendingOrders.filter((o) => o.orderId !== order.orderId);
      if (remaining.length > 0) {
        setSelectedOrderId(remaining[0].orderId);
      } else {
        navigateTo('orders');
      }
    } catch {
      showToast('Permission refusée sur SHOP CONNECT — vérifiez que cette commande vous est bien attribuée.');
    }
  };

  const handleMarkAbsent = async (order: RankedOrder, reason: string) => {
    if (!uid) return;
    if (!isOnline) {
      enqueueOfflineAction({
        type: 'absent',
        orderIdOrToken: order.orderId,
        lat: courierPos.lat,
        lng: courierPos.lng,
        note: reason,
      });
      setOfflineQueueCount(readOfflineQueue().length);
      showToast('Hors ligne : absence enregistrée localement.');
      return;
    }

    try {
      await markOrderAbsent(uid, courierName, order, courierPos, reason);
      setOrders((prev) =>
        prev.map((o) =>
          o.orderId === order.orderId ? { ...o, deliveryStatus: 'absent', notes: reason } : o
        )
      );
      refreshLocalEvents(uid);
      showToast(`Client absent signalé pour ${order.orderNumber}.`);

      const remaining = pendingOrders.filter((o) => o.orderId !== order.orderId);
      if (remaining.length > 0) {
        setSelectedOrderId(remaining[0].orderId);
      } else {
        navigateTo('orders');
      }
    } catch {
      showToast("Impossible d'enregistrer l'absence pour le moment.");
    }
  };

  const handleReschedule = async (order: RankedOrder) => {
    if (!uid) return;
    try {
      await rescheduleAbsentOrder(uid, order, courierPos);
      setOrders((prev) =>
        prev.map((o) =>
          o.orderId === order.orderId ? { ...o, deliveryStatus: 'en_attente' } : o
        )
      );
      refreshLocalEvents(uid);
      showToast(`Commande ${order.orderNumber} reprogrammée.`);
    } catch {
      showToast('Impossible de reprogrammer cette commande.');
    }
  };

  const handleNextClient = async () => {
    if (!nextPendingOrder) {
      showToast('Toutes vos livraisons en attente sont terminées.');
      return;
    }
    setSelectedOrderId(nextPendingOrder.orderId);
    if (uid && isOnline && nextPendingOrder.deliveryStatus !== 'en_cours') {
      try {
        await startOrderDelivery(uid, courierName, nextPendingOrder, courierPos);
        refreshLocalEvents(uid);
      } catch {
        // Keep moving to next client cleanly
      }
    }
  };

  const handleSaveProfile = async (updates: {
    fullName: string;
    phone: string;
    city: string;
    vehicleType: VehicleType;
    gpsSharingEnabled: boolean;
  }) => {
    if (!uid) return;
    await updateCourierInfo(uid, updates);
    setProfile((prev) => (prev ? { ...prev, ...updates } : prev));
    showToast('Profil mis à jour.');
  };

  const handleSimulatePosition = (coords: Coordinates, label: string) => {
    lastRawGpsRef.current = coords;
    setCourierPos(coords);
    setSortAnchorPos(coords);
    setGpsAccuracy(null);
    saveLastGpsPosition(coords);
    if (uid && profile?.gpsSharingEnabled) {
      void updateCourierLocation(uid, coords);
    }
    showToast(`Position simulée : ${label} (ordre GPS recalculé).`);
  };

  const handleDeleteNotification = async (notifId: string) => {
    if (!uid) return;
    dismissedNotifIdsRef.current.add(notifId);
    setNotifications((prev) => prev.filter((n) => n.notifId !== notifId));
    await deleteCourierNotification(uid, notifId);
    showToast('Notification supprimée.');
  };

  const handleClearNotifications = async () => {
    if (!uid || notifications.length === 0) return;
    const ids = notifications.map((n) => n.notifId);
    ids.forEach((id) => dismissedNotifIdsRef.current.add(id));
    setNotifications([]);
    await deleteAllCourierNotifications(uid, ids);
    showToast('Toutes les notifications ont été supprimées.');
  };

  // ---- Loading / Auth Gate ----
  if (!authReady) {
    return (
      <div className="min-h-dvh bg-slate-50 flex flex-col items-center justify-center gap-4 text-slate-700">
        <img
          src={`${import.meta.env.BASE_URL}app-icon-v6.png`}
          alt="SHOP LIVREUR"
          className="w-24 h-24 rounded-3xl bg-white border border-slate-200/80 shadow-md object-contain p-1"
        />
        <div className="flex items-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
          <span className="text-sm font-semibold">Chargement de SHOP LIVREUR…</span>
        </div>
      </div>
    );
  }

  if (!user || !profile) {
    return <AuthGate />;
  }

  const enrichedProfile: CourierProfile = {
    ...profile,
    deliveredCount,
    failedCount: absentCount,
    totalDistanceKm,
    totalEarningsFcfa,
  };

  const navItems: Array<{ id: AppScreen; label: string; icon: typeof QrCode; badge?: number }> = [
    { id: 'scanner', label: 'Scan', icon: QrCode },
    { id: 'orders', label: 'Commandes', icon: ListChecks, badge: pendingOrders.length },
    { id: 'map', label: 'Carte', icon: MapIcon },
    { id: 'profile', label: 'Profil', icon: UserIcon },
  ];

  const renderMainPane = () => {
    if (screen === 'scanner') {
      return (
        <ScannerScreen
          profile={enrichedProfile}
          orders={orders}
          pendingCount={pendingOrders.length}
          offlineQueueCount={offlineQueueCount}
          isOnline={isOnline}
          onScanCode={handleScanCode}
          onOpenProfile={() => navigateTo('profile')}
          onOpenOrders={() => navigateTo('orders')}
          onOpenOrder={(orderId) => {
            setSelectedOrderId(orderId);
            navigateTo('detail');
          }}
        />
      );
    }

    if (screen === 'orders' || (screen === 'detail' && !selectedOrder)) {
      return (
        <OrdersScreen
          rankedOrders={rankedOrders}
          selectedOrderId={selectedOrder?.orderId || null}
          vehicleType={profile.vehicleType}
          sortMode={sortMode}
          onChangeSortMode={setSortMode}
          onSelectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            navigateTo('detail');
          }}
          onStartTour={handleStartTour}
          onOpenScanner={() => navigateTo('scanner')}
        />
      );
    }

    if (screen === 'detail' && selectedOrder) {
      return (
        <OrderDetailScreen
          order={selectedOrder}
          activeIndex={activeIndexInPending}
          activeTotal={pendingOrders.length}
          vehicleType={profile.vehicleType}
          nextOrder={nextPendingOrder}
          onBack={() => navigateTo('orders')}
          onOpenGpsMap={() => navigateTo('map')}
          onConfirmDelivered={handleConfirmDelivered}
          onMarkAbsent={handleMarkAbsent}
          onReschedule={handleReschedule}
          onNextClient={handleNextClient}
        />
      );
    }

    if (screen === 'profile') {
      return (
        <ProfileScreen
          profile={enrichedProfile}
          deliveredCount={deliveredCount}
          pendingCount={pendingOrders.length}
          absentCount={absentCount}
          events={events}
          notifications={notifications}
          offlineQueueCount={offlineQueueCount}
          isOnline={isOnline}
          onBack={() => navigateTo(prevScreenRef.current === 'profile' ? 'scanner' : prevScreenRef.current)}
          onSaveProfile={handleSaveProfile}
          onSyncOffline={syncOfflineQueue}
          onDeleteNotification={handleDeleteNotification}
          onClearNotifications={handleClearNotifications}
          onSignOut={() => signOut(auth)}
        />
      );
    }

    return (
      <div className="h-[calc(100dvh-4rem)] lg:h-full">
        <SenegalMap
          courierPos={courierPos}
          gpsActive={gpsActive}
          gpsAccuracy={gpsAccuracy}
          rankedOrders={rankedOrders}
          activeOrder={selectedOrder}
          nextOrder={nextPendingOrder}
          vehicleType={profile.vehicleType}
          onSelectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            navigateTo('detail');
          }}
          onNextClient={handleNextClient}
          onRequestRealGps={requestRealGps}
          onSimulatePosition={handleSimulatePosition}
        />
      </div>
    );
  };

  return (
    <div className="min-h-dvh lg:h-dvh bg-slate-50 flex flex-col lg:flex-row lg:overflow-hidden">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 bg-white border-r border-slate-200 shrink-0">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-2.5">
          <img
            src={`${import.meta.env.BASE_URL}app-icon-v6.png`}
            alt="SHOP LIVREUR"
            className="w-10 h-10 rounded-xl bg-white border border-slate-200/80 shadow-xs object-contain p-0.5 shrink-0"
          />
          <span className="font-display font-extrabold text-base tracking-tight text-slate-900 whitespace-nowrap">
            SHOP LIVREUR
          </span>
        </div>

        <nav className="flex-1 p-3 flex flex-col gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              screen === item.id || (screen === 'detail' && item.id === 'orders');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`h-12 px-3.5 rounded-2xl flex items-center justify-between text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-5 h-5" />
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="font-mono text-xs font-bold bg-teal-700 text-white rounded-full min-w-[22px] h-5 px-1.5 flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 flex flex-col gap-3 text-xs text-slate-500">
          <PWAInstallButton variant="button" />
          {!isOnline ? (
            <div className="flex items-center gap-2 text-amber-700 font-semibold">
              <WifiOff className="w-4 h-4" />
              <span>Hors ligne ({offlineQueueCount})</span>
            </div>
          ) : (
            <div className="font-medium text-slate-600">
              Synchronisé · SHOP CONNECT
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Pane */}
      <main className="flex-1 lg:w-[460px] lg:flex-none lg:max-w-[500px] lg:overflow-y-auto lg:border-r lg:border-slate-200 bg-slate-50 touch-scroll">
        {screen === 'map' ? (
          <>
            <div className="lg:hidden h-[calc(100dvh-4rem)]">{renderMainPane()}</div>
            <div className="hidden lg:block h-full">
              <OrdersScreen
                rankedOrders={rankedOrders}
                selectedOrderId={selectedOrder?.orderId || null}
                vehicleType={profile.vehicleType}
                sortMode={sortMode}
                onChangeSortMode={setSortMode}
                onSelectOrder={(orderId) => {
                  setSelectedOrderId(orderId);
                  navigateTo('detail');
                }}
                onStartTour={handleStartTour}
                onOpenScanner={() => navigateTo('scanner')}
              />
            </div>
          </>
        ) : (
          renderMainPane()
        )}
      </main>

      {/* Desktop Persistent Live Senegal OpenStreetMap Panel */}
      <section className="hidden lg:block lg:flex-1 h-full relative">
        <SenegalMap
          courierPos={courierPos}
          gpsActive={gpsActive}
          gpsAccuracy={gpsAccuracy}
          rankedOrders={rankedOrders}
          activeOrder={selectedOrder}
          nextOrder={nextPendingOrder}
          vehicleType={profile.vehicleType}
          onSelectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            navigateTo('detail');
          }}
          onNextClient={handleNextClient}
          onRequestRealGps={requestRealGps}
          onSimulatePosition={handleSimulatePosition}
          compactHeader
        />
      </section>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-3 h-16 pb-safe"
        aria-label="Navigation principale"
      >
        {navItems
          .filter((item) => item.id !== 'profile')
          .map((item) => {
          const Icon = item.icon;
          const active =
            screen === item.id || (screen === 'detail' && item.id === 'orders');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.id)}
              className={`relative flex flex-col items-center justify-center min-h-[44px] active:scale-[0.94] transition-all cursor-pointer ${
                active ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <div className="relative">
                <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 2} />
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-teal-700 text-white text-[10px] font-bold font-mono flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-semibold mt-1 tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Dismissible Mobile PWA Install Banner (hidden on map/detail to keep view unobstructed) */}
      {(screen === 'scanner' || screen === 'orders') && (
        <PWAInstallButton variant="banner" />
      )}

      {/* Non-blocking Toast Banner */}
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] max-w-[92vw] sm:max-w-md bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 text-xs sm:text-sm font-medium pointer-events-none sheet-enter">
          <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ShopLivreurApp />
    </ErrorBoundary>
  );
}
