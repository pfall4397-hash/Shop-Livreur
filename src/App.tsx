import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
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
import { ScannerScreen } from './components/ScannerScreen';
import { SenegalMap } from './components/SenegalMap';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from './lib/firebase';
import {
  confirmOrderDelivered,
  ensureCourierProfile,
  markOrderAbsent,
  rescheduleAbsentOrder,
  scanOrderByToken,
  seedShopConnectOrders,
  startOrderDelivery,
  updateCourierInfo,
  updateCourierLocation,
} from './lib/firestoreService';
import { DAKAR_DEFAULT, haversineKm, sortAndOptimizeOrders } from './lib/geo';
import {
  enqueueOfflineAction,
  readOfflineQueue,
  removeOfflineAction,
} from './lib/offlineQueue';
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
  const [courierPos, setCourierPos] = useState<Coordinates>(DAKAR_DEFAULT);
  const [gpsActive, setGpsActive] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineQueueCount, setOfflineQueueCount] = useState(
    () => readOfflineQueue().length
  );
  const [seeding, setSeeding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const lastSavedGpsRef = useRef<{ coords: Coordinates; ts: number } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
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
          setCourierPos({
            lat: p.currentLat || DAKAR_DEFAULT.lat,
            lng: p.currentLng || DAKAR_DEFAULT.lng,
          });
        } catch (err) {
          console.error(err);
        }
      } else {
        setProfile(null);
        setOrders([]);
        setEvents([]);
        setNotifications([]);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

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

  // 3. Real-time Firestore subscriptions (strictly gated on authReady & uid, bounded with limit)
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;

    const unsubProfile = onSnapshot(
      doc(db, 'couriers', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as CourierProfile);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `couriers/${uid}`)
    );

    const ordersQuery = query(
      collection(db, 'orders'),
      where('assignedCourierId', '==', uid),
      limit(60)
    );
    const unsubOrders = onSnapshot(
      ordersQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ShopOrder);
        setOrders(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
    );

    const eventsQuery = query(
      collection(db, 'deliveryEvents'),
      where('courierId', '==', uid),
      limit(40)
    );
    const unsubEvents = onSnapshot(
      eventsQuery,
      (snap) => {
        const items = snap.docs.map((d) => d.data() as DeliveryEvent);
        items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setEvents(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'deliveryEvents')
    );

    const notifQuery = query(
      collection(db, 'notifications'),
      where('courierId', '==', uid),
      limit(40)
    );
    const unsubNotifs = onSnapshot(
      notifQuery,
      (snap) => {
        const items = snap.docs.map((d) => d.data() as AppNotification);
        items.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setNotifications(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    return () => {
      unsubProfile();
      unsubOrders();
      unsubEvents();
      unsubNotifs();
    };
  }, [authReady, uid]);

  // 4. Geolocation watcher (respects Partage GPS toggle, debounced Firestore writes)
  const gpsEnabled = profile?.gpsSharingEnabled ?? false;
  const saveCourierGpsThrottled = useCallback(
    (coords: Coordinates) => {
      if (!uid || !gpsEnabled || !isOnline) return;
      const now = Date.now();
      const prev = lastSavedGpsRef.current;
      if (prev) {
        const movedKm = haversineKm(prev.coords, coords);
        if (now - prev.ts < 20000 && movedKm < 0.15) return;
      }
      lastSavedGpsRef.current = { coords, ts: now };
      void updateCourierLocation(uid, coords).catch(() => {});
    },
    [uid, gpsEnabled, isOnline]
  );

  const requestRealGps = useCallback(() => {
    if (!navigator.geolocation) {
      showToast('Géolocalisation non prise en charge sur cet appareil.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCourierPos(coords);
        setGpsActive(true);
        saveCourierGpsThrottled(coords);
        showToast('Position GPS actualisée.');
      },
      () => {
        setGpsActive(false);
        showToast('GPS indisponible — utilisez la position simulée sur la carte.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, [saveCourierGpsThrottled, showToast]);

  useEffect(() => {
    if (!uid || !gpsEnabled || !navigator.geolocation) {
      setGpsActive(false);
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCourierPos(coords);
        setGpsActive(true);
        saveCourierGpsThrottled(coords);
      },
      () => {
        setGpsActive(false);
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [uid, gpsEnabled, saveCourierGpsThrottled]);

  // 5. Ranked / Sorted orders from closest to farthest
  const rankedOrders = useMemo<RankedOrder[]>(() => {
    return sortAndOptimizeOrders(orders, courierPos, sortMode);
  }, [orders, courierPos, sortMode]);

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

  // Selected order falls back cleanly to closest pending order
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
              ord,
              { lat: item.lat, lng: item.lng },
              item.distanceKm || 1,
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
    if (synced > 0) {
      showToast(`${synced} action(s) hors ligne synchronisée(s) avec SHOP CONNECT.`);
    }
  }, [uid, isOnline, orders, showToast]);

  useEffect(() => {
    if (isOnline && uid && offlineQueueCount > 0 && orders.length > 0) {
      void syncOfflineQueue();
    }
  }, [isOnline, uid, offlineQueueCount, orders.length, syncOfflineQueue]);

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

    const result = await scanOrderByToken(uid, rawValue, courierPos, orders);
    if (result.status === 'added' && result.order) {
      setSelectedOrderId(result.order.orderId);
    }
    return result;
  };

  const handleSeedDemo = async () => {
    if (!uid) return;
    setSeeding(true);
    try {
      const added = await seedShopConnectOrders(uid);
      if (added > 0) {
        showToast(`${added} commandes SHOP CONNECT ajoutées (Dakar & Thiès).`);
      } else {
        showToast('Les commandes de démonstration sont déjà chargées.');
      }
    } finally {
      setSeeding(false);
    }
  };

  const handleStartTour = async () => {
    if (!uid || pendingOrders.length === 0) return;
    const first = pendingOrders[0];
    setSelectedOrderId(first.orderId);
    setScreen('detail');
    if (isOnline && first.deliveryStatus !== 'en_cours') {
      await startOrderDelivery(uid, first, courierPos);
    }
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

    await confirmOrderDelivered(uid, order, courierPos, order.distanceFromCourierKm, note);
    showToast(`Livraison ${order.orderNumber} confirmée — client & commerçant notifiés.`);

    // Auto-advance to the next closest pending order
    const remaining = pendingOrders.filter((o) => o.orderId !== order.orderId);
    if (remaining.length > 0) {
      setSelectedOrderId(remaining[0].orderId);
    } else {
      setScreen('orders');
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

    await markOrderAbsent(uid, order, courierPos, reason);
    showToast(`Client absent signalé pour ${order.orderNumber}.`);

    const remaining = pendingOrders.filter((o) => o.orderId !== order.orderId);
    if (remaining.length > 0) {
      setSelectedOrderId(remaining[0].orderId);
    } else {
      setScreen('orders');
    }
  };

  const handleReschedule = async (order: RankedOrder) => {
    if (!uid) return;
    await rescheduleAbsentOrder(uid, order, courierPos);
    showToast(`Commande ${order.orderNumber} reprogrammée.`);
  };

  const handleNextClient = async () => {
    if (!nextPendingOrder) {
      showToast('Toutes vos livraisons en attente sont terminées.');
      return;
    }
    setSelectedOrderId(nextPendingOrder.orderId);
    if (uid && isOnline && nextPendingOrder.deliveryStatus !== 'en_cours') {
      await startOrderDelivery(uid, nextPendingOrder, courierPos);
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
    showToast('Profil mis à jour.');
  };

  const handleSimulatePosition = (coords: Coordinates, label: string) => {
    setCourierPos(coords);
    if (uid && profile?.gpsSharingEnabled && isOnline) {
      void updateCourierLocation(uid, coords).catch(() => {});
    }
    showToast(`Position simulée : ${label} (ordre GPS recalculé).`);
  };

  // ---- Loading / Auth Gate ----
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 text-slate-700">
        <Loader2 className="w-7 h-7 animate-spin text-teal-700" />
        <span className="text-sm font-medium">Chargement de SHOP LIVREUR…</span>
      </div>
    );
  }

  if (!user || !profile) {
    return <AuthGate />;
  }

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
          profile={profile}
          orders={orders}
          pendingCount={pendingOrders.length}
          offlineQueueCount={offlineQueueCount}
          isOnline={isOnline}
          onScanCode={handleScanCode}
          onOpenProfile={() => setScreen('profile')}
          onOpenOrders={() => setScreen('orders')}
          onSeedDemoOrders={handleSeedDemo}
          seeding={seeding}
        />
      );
    }

    if (screen === 'orders') {
      return (
        <OrdersScreen
          rankedOrders={rankedOrders}
          selectedOrderId={selectedOrder?.orderId || null}
          vehicleType={profile.vehicleType}
          sortMode={sortMode}
          onChangeSortMode={setSortMode}
          onSelectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setScreen('detail');
          }}
          onStartTour={handleStartTour}
          onOpenScanner={() => setScreen('scanner')}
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
          onBack={() => setScreen('orders')}
          onOpenGpsMap={() => setScreen('map')}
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
          profile={profile}
          deliveredCount={deliveredCount}
          pendingCount={pendingOrders.length}
          absentCount={absentCount}
          events={events}
          notifications={notifications}
          offlineQueueCount={offlineQueueCount}
          isOnline={isOnline}
          seeding={seeding}
          onSaveProfile={handleSaveProfile}
          onSeedDemoOrders={handleSeedDemo}
          onSyncOffline={syncOfflineQueue}
          onSignOut={() => signOut(auth)}
        />
      );
    }

    // On mobile, 'map' fills the main area; on desktop the persistent right panel handles it
    return (
      <div className="h-[calc(100vh-4rem)] lg:h-full">
        <SenegalMap
          courierPos={courierPos}
          gpsActive={gpsActive}
          rankedOrders={rankedOrders}
          activeOrder={selectedOrder}
          nextOrder={nextPendingOrder}
          vehicleType={profile.vehicleType}
          onSelectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setScreen('detail');
          }}
          onNextClient={handleNextClient}
          onRequestRealGps={requestRealGps}
          onSimulatePosition={handleSimulatePosition}
        />
      </div>
    );
  };

  return (
    <div className="min-h-screen lg:h-screen bg-slate-50 flex flex-col lg:flex-row lg:overflow-hidden">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 bg-white border-r border-slate-200 shrink-0">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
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
                onClick={() => setScreen(item.id)}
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

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500">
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
      <main className="flex-1 lg:w-[460px] lg:flex-none lg:max-w-[500px] lg:overflow-y-auto lg:border-r lg:border-slate-200 bg-slate-50">
        {screen === 'map' ? (
          <>
            <div className="lg:hidden h-[calc(100vh-4rem)]">{renderMainPane()}</div>
            <div className="hidden lg:block h-full">
              <OrdersScreen
                rankedOrders={rankedOrders}
                selectedOrderId={selectedOrder?.orderId || null}
                vehicleType={profile.vehicleType}
                sortMode={sortMode}
                onChangeSortMode={setSortMode}
                onSelectOrder={(orderId) => {
                  setSelectedOrderId(orderId);
                  setScreen('detail');
                }}
                onStartTour={handleStartTour}
                onOpenScanner={() => setScreen('scanner')}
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
          rankedOrders={rankedOrders}
          activeOrder={selectedOrder}
          nextOrder={nextPendingOrder}
          vehicleType={profile.vehicleType}
          onSelectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setScreen('detail');
          }}
          onNextClient={handleNextClient}
          onRequestRealGps={requestRealGps}
          onSimulatePosition={handleSimulatePosition}
          compactHeader
        />
      </section>

      {/* Mobile Fixed Bottom Navigation Bar (wireframe 3-4 thumb icons) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-4 h-16 pb-safe"
        aria-label="Navigation principale"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            screen === item.id || (screen === 'detail' && item.id === 'orders');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setScreen(item.id)}
              className={`relative flex flex-col items-center justify-center min-h-[44px] transition-colors cursor-pointer ${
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

      {/* Non-blocking Toast Banner */}
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] max-w-[92vw] sm:max-w-md bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 text-xs sm:text-sm font-medium pointer-events-none">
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
