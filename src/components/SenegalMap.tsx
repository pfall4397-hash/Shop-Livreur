import L from 'leaflet';
import {
  ArrowRight,
  Clock,
  Crosshair,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  buildExternalGpsUrl,
  distanceToPolylineMeters,
  fetchRoadRoute,
  formatDistance,
  haversineKm,
  SENEGAL_BOUNDS,
  SENEGAL_CITY_PRESETS,
} from '../lib/geo';
import { Coordinates } from '../types';
import { RankedOrder } from './OrdersScreen';

interface SenegalMapProps {
  courierPos: Coordinates;
  gpsActive: boolean;
  gpsAccuracy?: number | null;
  rankedOrders: RankedOrder[];
  activeOrder: RankedOrder | null;
  nextOrder: RankedOrder | null;
  vehicleType: string;
  onSelectOrder: (orderId: string) => void;
  onNextClient: () => void;
  onRequestRealGps: () => void;
  onSimulatePosition: (coords: Coordinates, label: string) => void;
  compactHeader?: boolean;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SIM_SPOTS: Array<{ label: string; lat: number; lng: number }> = [
  { label: 'Dakar Plateau', lat: 14.6708, lng: -17.4381 },
  { label: 'Médina', lat: 14.684, lng: -17.448 },
  { label: 'Mermoz', lat: 14.7069, lng: -17.4694 },
  { label: 'Almadies', lat: 14.7458, lng: -17.5142 },
  { label: 'Parcelles Assainies', lat: 14.7634, lng: -17.4417 },
  { label: 'Thiès Centre', lat: 14.791, lng: -16.9359 },
];

export function SenegalMap({
  courierPos,
  gpsActive,
  gpsAccuracy,
  rankedOrders,
  activeOrder,
  nextOrder,
  vehicleType,
  onSelectOrder,
  onNextClient,
  onRequestRealGps,
  onSimulatePosition,
  compactHeader = false,
}: SenegalMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const orderMarkersLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const courierMarkerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);

  // Refs for smart throttling & deviation-only route recalculation
  const lastRouteOriginRef = useRef<Coordinates | null>(null);
  const lastRouteOrderIdRef = useRef<string | null>(null);
  const lastRouteFetchTsRef = useRef<number>(0);
  const lastHandledRefreshKeyRef = useRef<number>(0);
  const currentPolylineRef = useRef<Array<[number, number]>>([]);
  const followModeRef = useRef<boolean>(false);
  const onSelectOrderRef = useRef(onSelectOrder);
  onSelectOrderRef.current = onSelectOrder;

  const [followMode, setFollowMode] = useState(false);
  const [routeInfo, setRouteInfo] = useState<{
    distanceKm: number;
    durationMin: number;
    isLiveOsrm: boolean;
  } | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [showSimMenu, setShowSimMenu] = useState(false);
  const [sheetCollapsed, setSheetCollapsed] = useState(false);
  const [routeRefreshKey, setRouteRefreshKey] = useState(0);

  useEffect(() => {
    setSheetCollapsed(false);
  }, [activeOrder?.orderId]);

  // Keep follow ref synced with state
  useEffect(() => {
    followModeRef.current = followMode;
  }, [followMode]);

  // Keep screen awake on mobile while live GPS map is open
  useEffect(() => {
    if (!gpsActive || !('wakeLock' in navigator)) return;
    let sentinel: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    (navigator as unknown as { wakeLock: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock
      .request('screen')
      .then((s) => {
        if (cancelled) {
          void s.release();
        } else {
          sentinel = s;
        }
      })
      .catch(() => {
        // Ignore unsupported wake lock errors
      });
    return () => {
      cancelled = true;
      if (sentinel) void sentinel.release();
    };
  }, [gpsActive]);

  // 1. Initialize Leaflet OpenStreetMap once with smooth canvas/panning
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [courierPos.lat, courierPos.lng],
      zoom: 13,
      minZoom: 6,
      maxZoom: 19,
      zoomControl: false,
      preferCanvas: true,
      fadeAnimation: true,
      zoomAnimation: true,
      markerZoomAnimation: true,
      inertia: true,
      inertiaDeceleration: 3000,
      maxBounds: [
        [10.8, -19.2],
        [18.2, -9.8],
      ],
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
      updateWhenIdle: false,
      updateWhenZooming: false,
      keepBuffer: 4,
    }).addTo(map);

    L.control.zoom({ position: 'topright' }).addTo(map);

    routeLayerRef.current = L.layerGroup().addTo(map);
    orderMarkersLayerRef.current = L.layerGroup().addTo(map);

    // Persistent GPS accuracy halo + courier dot (updated in place via setLatLng — zero flicker!)
    accuracyCircleRef.current = L.circle([courierPos.lat, courierPos.lng], {
      radius: 25,
      color: '#2563EB',
      weight: 1,
      opacity: 0.25,
      fillColor: '#3B82F6',
      fillOpacity: 0.1,
      interactive: false,
    }).addTo(map);

    const courierIcon = L.divIcon({
      className: 'shop-livreur-courier-pin',
      html: `
        <div style="position:relative;width:30px;height:30px;display:flex;align-items:center;justify-content:center;">
          <span class="courier-pulse-ring" style="position:absolute;inset:0;border-radius:9999px;background:rgba(37,99,235,0.42);"></span>
          <span style="width:16px;height:16px;border-radius:9999px;background:#2563EB;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.38);"></span>
        </div>
      `,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });

    courierMarkerRef.current = L.marker([courierPos.lat, courierPos.lng], {
      icon: courierIcon,
      zIndexOffset: 1200,
    })
      .bindPopup(
        `<div style="min-width:140px"><div style="font-weight:700;color:#0F172A;font-size:13px">Votre position</div><div style="font-size:11px;color:#475569;margin-top:2px">Suivi GPS fluide activé</div></div>`
      )
      .addTo(map);

    // Automatically pause auto-follow when the courier drags the map to look around
    map.on('dragstart', () => {
      if (followModeRef.current) {
        followModeRef.current = false;
        setFollowMode(false);
      }
    });

    // Close simulation popover when tapping anywhere on the map
    map.on('click', () => {
      setShowSimMenu(false);
    });

    mapRef.current = map;

    // ResizeObserver keeps tiles razor sharp when resizing or toggling split view
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(containerRef.current);

    setTimeout(() => map.invalidateSize({ animate: false }), 120);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      orderMarkersLayerRef.current = null;
      routeLayerRef.current = null;
      courierMarkerRef.current = null;
      accuracyCircleRef.current = null;
    };
  }, []);

  // 2. Smoothly glide persistent courier marker & accuracy circle without recreating DOM nodes
  useEffect(() => {
    const marker = courierMarkerRef.current;
    const circle = accuracyCircleRef.current;
    const map = mapRef.current;
    if (!marker || !circle || !map) return;

    marker.setLatLng([courierPos.lat, courierPos.lng]);
    circle.setLatLng([courierPos.lat, courierPos.lng]);

    if (gpsActive && typeof gpsAccuracy === 'number' && gpsAccuracy > 0) {
      circle.setRadius(Math.min(180, Math.max(12, gpsAccuracy)));
      circle.setStyle({ opacity: 0.25, fillOpacity: 0.1 });
    } else {
      circle.setStyle({ opacity: 0, fillOpacity: 0 });
    }

    if (followModeRef.current) {
      map.panTo([courierPos.lat, courierPos.lng], {
        animate: true,
        duration: 0.5,
        easeLinearity: 0.25,
      });
    }
  }, [courierPos.lat, courierPos.lng, gpsActive, gpsAccuracy]);

  // 3. Render order pins ONLY when orders list or active order changes (zero flicker on GPS ticks)
  useEffect(() => {
    const layer = orderMarkersLayerRef.current;
    if (!layer) return;

    layer.clearLayers();

    let activeRankCounter = 0;
    rankedOrders.forEach((order) => {
      if (!Number.isFinite(order.customerLat) || !Number.isFinite(order.customerLng)) {
        return;
      }
      const isActive = activeOrder?.orderId === order.orderId;
      const isDone = order.deliveryStatus === 'livree';
      const isAbsent = order.deliveryStatus === 'absent';
      if (!isDone && !isAbsent) {
        activeRankCounter += 1;
      }

      const bg = isDone
        ? '#059669'
        : isAbsent
        ? '#D97706'
        : isActive
        ? '#0F766E'
        : '#334155';
      const size = isActive ? 36 : 28;
      const text = isDone ? '✓' : isAbsent ? '!' : String(activeRankCounter);

      const orderIcon = L.divIcon({
        className: 'shop-livreur-order-pin',
        html: `
          <div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:#fff;font-family:'JetBrains Mono',monospace;font-weight:700;font-size:${
          isActive ? 14 : 12
        }px;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.28);transform:${
          isActive ? 'scale(1.06)' : 'scale(1)'
        };">
            ${text}
          </div>
        `,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const marker = L.marker([order.customerLat, order.customerLng], {
        icon: orderIcon,
        zIndexOffset: isActive ? 800 : 200,
      }).bindPopup(
        `<div style="min-width:170px">
          <div style="font-size:11px;font-weight:700;color:${bg};font-family:'JetBrains Mono',monospace">${escapeHtml(order.orderNumber)}</div>
          <div style="font-weight:700;color:#0F172A;font-size:13px;margin-top:2px">${escapeHtml(order.customerName)}</div>
          <div style="font-size:11px;color:#475569;margin-top:2px">${escapeHtml(order.customerNeighborhood)}, ${escapeHtml(order.customerCity)}</div>
          <div style="font-size:11px;color:#0F172A;margin-top:4px;font-weight:600">${escapeHtml(order.productName)}</div>
        </div>`
      );

      marker.on('click', () => {
        onSelectOrderRef.current(order.orderId);
      });

      marker.addTo(layer);
    });
  }, [rankedOrders, activeOrder?.orderId]);

  // 4. Smart OSRM routing: recalculate ONLY on new order, manual refresh, >80m move (throttled), or >90m deviation
  useEffect(() => {
    const routeLayer = routeLayerRef.current;
    const map = mapRef.current;
    if (!routeLayer || !map) return;

    if (
      !activeOrder ||
      !Number.isFinite(activeOrder.customerLat) ||
      !Number.isFinite(activeOrder.customerLng)
    ) {
      routeLayer.clearLayers();
      currentPolylineRef.current = [];
      lastRouteOrderIdRef.current = null;
      lastRouteOriginRef.current = null;
      setRouteInfo(null);
      return;
    }

    const orderChanged = lastRouteOrderIdRef.current !== activeOrder.orderId;
    const manualRefresh = routeRefreshKey > lastHandledRefreshKeyRef.current;
    const now = Date.now();
    const movedSinceLastRouteMeters = lastRouteOriginRef.current
      ? haversineKm(lastRouteOriginRef.current, courierPos) * 1000
      : Infinity;
    const deviatedMeters =
      currentPolylineRef.current.length > 1
        ? distanceToPolylineMeters(courierPos, currentPolylineRef.current)
        : Infinity;

    const shouldRefetch =
      orderChanged ||
      manualRefresh ||
      (now - lastRouteFetchTsRef.current >= 5000 &&
        (movedSinceLastRouteMeters >= 80 || deviatedMeters >= 90));

    if (!shouldRefetch) {
      return;
    }

    if (manualRefresh) {
      lastHandledRefreshKeyRef.current = routeRefreshKey;
    }

    let cancelled = false;
    const run = async () => {
      setLoadingRoute(true);
      lastRouteFetchTsRef.current = now;
      lastRouteOriginRef.current = courierPos;
      lastRouteOrderIdRef.current = activeOrder.orderId;

      try {
        const res = await fetchRoadRoute(
          courierPos,
          { lat: activeOrder.customerLat, lng: activeOrder.customerLng },
          vehicleType
        );
        if (cancelled) return;

        routeLayer.clearLayers();
        currentPolylineRef.current = res.polyline;

        L.polyline(res.polyline, {
          color: '#FFFFFF',
          weight: 8,
          opacity: 0.9,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(routeLayer);

        const line = L.polyline(res.polyline, {
          color: '#0F766E',
          weight: 5,
          opacity: 0.95,
          dashArray: res.isLiveOsrm ? undefined : '8 10',
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(routeLayer);

        setRouteInfo({
          distanceKm: res.distanceKm,
          durationMin: res.durationMin,
          isLiveOsrm: res.isLiveOsrm,
        });

        // Fit full itinerary ONLY when selecting a new stop (or manual refresh when not actively following)
        if ((orderChanged || manualRefresh) && !followModeRef.current) {
          const bounds = line.getBounds();
          if (bounds.isValid()) {
            map.fitBounds(bounds, {
              paddingTopLeft: [48, 86],
              paddingBottomRight: [48, 190],
              maxZoom: 15,
              animate: true,
              duration: 0.45,
            });
          }
        }
      } catch {
        // Keep last drawn route smoothly on transient network errors
      } finally {
        if (!cancelled) {
          setLoadingRoute(false);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [
    activeOrder?.orderId,
    activeOrder?.customerLat,
    activeOrder?.customerLng,
    courierPos.lat,
    courierPos.lng,
    vehicleType,
    routeRefreshKey,
  ]);

  const focusPreset = (lat: number, lng: number, zoom: number) => {
    const map = mapRef.current;
    if (!map) return;
    setFollowMode(false);
    if (zoom <= 7) {
      map.fitBounds(SENEGAL_BOUNDS, { padding: [20, 20] });
    } else {
      map.flyTo([lat, lng], zoom, { duration: 0.55 });
    }
  };

  const handleToggleFollow = () => {
    const next = !followMode;
    setFollowMode(next);
    if (next) {
      onRequestRealGps();
      mapRef.current?.flyTo([courierPos.lat, courierPos.lng], Math.max(mapRef.current.getZoom(), 15), {
        duration: 0.45,
      });
    }
  };

  return (
    <div className="relative w-full h-full min-h-[420px] flex flex-col bg-slate-200 overflow-hidden">
      {/* Map Viewport */}
      <div ref={containerRef} className="w-full h-full flex-1" />

      {/* Top Overlay: Quick Senegal Region Switcher */}
      <div
        className={`absolute top-3 left-3 right-14 z-[400] flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-scroll pb-1 ${
          compactHeader ? '' : 'sm:top-4 sm:left-4'
        }`}
      >
        {SENEGAL_CITY_PRESETS.slice(0, 6).map((preset) => (
          <button
            key={preset.name}
            type="button"
            onClick={() => focusPreset(preset.lat, preset.lng, preset.zoom)}
            className="h-9 px-3 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-xs text-xs font-semibold text-slate-800 hover:bg-teal-50 hover:text-teal-800 hover:border-teal-300 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {preset.name}
          </button>
        ))}
      </div>

      {/* Real-time GPS accuracy caption when active */}
      {gpsActive && typeof gpsAccuracy === 'number' && gpsAccuracy > 0 && (
        <div className="absolute left-3 top-14 z-[400] bg-white/92 backdrop-blur-md border border-slate-200/90 rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-xs pointer-events-none">
          GPS actif · <span className="font-mono tabular-nums">±{Math.round(gpsAccuracy)} m</span>
          {followMode ? ' · Suivi auto' : ''}
        </div>
      )}

      {/* Floating Right Controls: Auto-Follow GPS / Recalculate / Simulate Position */}
      <div className="absolute right-3 top-28 z-[400] flex flex-col gap-2">
        <button
          type="button"
          onClick={handleToggleFollow}
          className={`w-11 h-11 rounded-2xl border shadow-sm flex items-center justify-center transition-colors cursor-pointer ${
            followMode
              ? 'bg-blue-600 border-blue-600 text-white'
              : 'bg-white/95 backdrop-blur-md border-slate-200 text-blue-600 hover:bg-blue-50'
          }`}
          title={followMode ? 'Suivi GPS actif (toucher pour libérer)' : 'Suivre ma position GPS'}
          aria-label="Suivre ma position GPS"
        >
          <Crosshair className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => {
            lastRouteFetchTsRef.current = 0;
            setRouteRefreshKey((k) => k + 1);
          }}
          className="w-11 h-11 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-sm flex items-center justify-center text-teal-700 hover:bg-teal-50 cursor-pointer"
          title="Recalculer l'itinéraire"
          aria-label="Recalculer l'itinéraire"
        >
          <RefreshCw className={`w-4 h-4 ${loadingRoute ? 'animate-spin' : ''}`} />
        </button>

        <button
          type="button"
          onClick={() => setShowSimMenu((v) => !v)}
          className="w-11 h-11 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-sm flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer"
          title="Simuler un départ GPS au Sénégal"
          aria-label="Simuler un départ GPS"
        >
          <MapPin className="w-5 h-5" />
        </button>
      </div>

      {/* Simulated Courier Position Picker */}
      {showSimMenu && (
        <div className="absolute right-16 top-44 z-[450] w-56 bg-white rounded-2xl border border-slate-200 shadow-xl p-2">
          <div className="px-2.5 py-1.5 text-[11px] font-bold text-slate-500">
            Position de départ simulée
          </div>
          {SIM_SPOTS.map((spot) => (
            <button
              key={spot.label}
              type="button"
              onClick={() => {
                setFollowMode(false);
                lastRouteFetchTsRef.current = 0;
                onSimulatePosition({ lat: spot.lat, lng: spot.lng }, spot.label);
                setShowSimMenu(false);
              }}
              className="w-full text-left px-3 py-2 rounded-xl text-xs font-semibold text-slate-800 hover:bg-teal-50 hover:text-teal-800 cursor-pointer"
            >
              {spot.label}
            </button>
          ))}
        </div>
      )}

      {/* Bottom Floating Navigation Sheet for Active Client (dismissible for full map view) */}
      {activeOrder ? (
        sheetCollapsed ? (
          <button
            type="button"
            onClick={() => setSheetCollapsed(false)}
            className="absolute left-1/2 -translate-x-1/2 bottom-20 lg:bottom-4 z-[400] h-10 px-4 rounded-full bg-slate-900/95 hover:bg-slate-800 text-white text-xs font-semibold shadow-lg flex items-center gap-2 cursor-pointer transition-all"
          >
            <Navigation className="w-3.5 h-3.5 text-teal-400" />
            <span>
              {activeOrder.customerName}
              {routeInfo ? ` · ${formatDistance(routeInfo.distanceKm)}` : ''}
            </span>
          </button>
        ) : (
          <div className="absolute left-3 right-3 bottom-20 lg:bottom-4 z-[400] max-w-xl mx-auto sheet-enter">
            <div className="bg-white/97 backdrop-blur-md rounded-3xl border border-slate-200 shadow-lg p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-teal-800 font-semibold">
                    <span className="font-mono">{activeOrder.orderNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span>Arrêt #{activeOrder.rank}</span>
                    {routeInfo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">
                          {routeInfo.isLiveOsrm ? 'Itinéraire routier' : 'Distance estimée'}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-base font-extrabold text-slate-900 truncate mt-0.5">
                    {activeOrder.customerName}
                  </div>
                  <div className="text-xs text-slate-600 truncate">
                    {activeOrder.customerNeighborhood}, {activeOrder.customerCity}
                  </div>
                </div>

                <div className="flex items-start gap-2 shrink-0">
                  <div className="text-right">
                    {loadingRoute ? (
                      <Loader2 className="w-5 h-5 animate-spin text-teal-700 ml-auto" />
                    ) : routeInfo ? (
                      <>
                        <div className="text-lg font-extrabold font-mono text-teal-800 tabular-nums leading-none">
                          {formatDistance(routeInfo.distanceKm)}
                        </div>
                        <div className="text-xs text-slate-600 font-mono tabular-nums mt-1 flex items-center justify-end gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{routeInfo.durationMin} min</span>
                        </div>
                      </>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSheetCollapsed(true)}
                    className="w-8 h-8 -mt-1 -mr-1 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                    title="Masquer la fiche pour voir la carte"
                    aria-label="Masquer la fiche"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                <a
                  href={buildExternalGpsUrl(
                    activeOrder.customerLat,
                    activeOrder.customerLng,
                    activeOrder.customerAddress
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-11 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Navigation className="w-4 h-4" />
                  <span>Guider GPS</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                </a>

                {nextOrder ? (
                  <button
                    type="button"
                    onClick={onNextClient}
                    className="h-11 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>Suivant</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectOrder(activeOrder.orderId)}
                    className="h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>Détails colis</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      ) : !sheetCollapsed ? (
        <div className="absolute left-3 right-3 bottom-20 lg:bottom-4 z-[400] max-w-sm mx-auto sheet-enter">
          <div className="bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200 shadow-md pl-4 pr-2.5 py-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900">Aucun itinéraire actif</div>
              <div className="text-[11px] text-slate-600 mt-0.5">
                Scannez un QR code pour afficher la route et le temps de trajet.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSheetCollapsed(true)}
              className="w-8 h-8 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label="Fermer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
