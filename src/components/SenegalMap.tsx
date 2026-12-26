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
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  buildExternalGpsUrl,
  fetchRoadRoute,
  formatDistance,
  SENEGAL_BOUNDS,
  SENEGAL_CITY_PRESETS,
} from '../lib/geo';
import { Coordinates } from '../types';
import { RankedOrder } from './OrdersScreen';

interface SenegalMapProps {
  courierPos: Coordinates;
  gpsActive: boolean;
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
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);

  const [routeInfo, setRouteInfo] = useState<{
    distanceKm: number;
    durationMin: number;
    isLiveOsrm: boolean;
  } | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [showSimMenu, setShowSimMenu] = useState(false);
  const [routeRefreshKey, setRouteRefreshKey] = useState(0);

  // Initialize Leaflet OpenStreetMap once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [courierPos.lat, courierPos.lng],
      zoom: 12,
      minZoom: 6,
      maxZoom: 19,
      zoomControl: false,
      maxBounds: [
        [10.8, -19.2],
        [18.2, -9.8],
      ],
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    L.control.zoom({ position: 'topright' }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    // Ensure proper size calculation inside flexible split layouts
    setTimeout(() => map.invalidateSize(), 120);

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      routeLayerRef.current = null;
    };
  }, []);

  // Re-render markers whenever courier or orders change
  useEffect(() => {
    const layer = markersLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    layer.clearLayers();

    // Courier real-time marker
    const courierIcon = L.divIcon({
      className: 'shop-livreur-courier-pin',
      html: `
        <div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
          <span class="courier-pulse-ring" style="position:absolute;inset:0;border-radius:9999px;background:rgba(37,99,235,0.45);"></span>
          <span style="width:16px;height:16px;border-radius:9999px;background:#2563EB;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.35);"></span>
        </div>
      `,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });

    L.marker([courierPos.lat, courierPos.lng], { icon: courierIcon, zIndexOffset: 1000 })
      .bindPopup(
        `<div style="min-width:140px"><div style="font-weight:700;color:#0F172A;font-size:13px">Votre position</div><div style="font-size:11px;color:#475569;margin-top:2px">${
          gpsActive ? 'GPS actif en temps réel' : 'Position de départ'
        }</div></div>`
      )
      .addTo(layer);

    // Order delivery markers
    rankedOrders.forEach((order) => {
      const isActive = activeOrder?.orderId === order.orderId;
      const isDone = order.deliveryStatus === 'livree';
      const isAbsent = order.deliveryStatus === 'absent';

      const bg = isDone
        ? '#059669'
        : isAbsent
        ? '#D97706'
        : isActive
        ? '#0F766E'
        : '#334155';
      const size = isActive ? 36 : 28;
      const text = isDone ? '✓' : String(order.rank);

      const orderIcon = L.divIcon({
        className: 'shop-livreur-order-pin',
        html: `
          <div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:#fff;font-family:'JetBrains Mono',monospace;font-weight:700;font-size:${
          isActive ? 14 : 12
        }px;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.28);transform:${
          isActive ? 'scale(1.06)' : 'scale(1)'
        };transition:transform 0.15s ease;">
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
          <div style="font-size:11px;font-weight:700;color:${bg};font-family:'JetBrains Mono',monospace">${order.orderNumber}</div>
          <div style="font-weight:700;color:#0F172A;font-size:13px;margin-top:2px">${order.customerName}</div>
          <div style="font-size:11px;color:#475569;margin-top:2px">${order.customerNeighborhood}, ${order.customerCity}</div>
          <div style="font-size:11px;color:#0F172A;margin-top:4px;font-weight:600">${order.productName}</div>
        </div>`
      );

      marker.on('click', () => {
        onSelectOrder(order.orderId);
      });

      marker.addTo(layer);
    });
  }, [courierPos, gpsActive, rankedOrders, activeOrder?.orderId, onSelectOrder]);

  // Compute and draw OSRM road route from courier to active order
  useEffect(() => {
    const routeLayer = routeLayerRef.current;
    const map = mapRef.current;
    if (!routeLayer || !map) return;

    routeLayer.clearLayers();
    if (!activeOrder) {
      setRouteInfo(null);
      return;
    }

    let cancelled = false;
    const run = async () => {
      setLoadingRoute(true);
      const res = await fetchRoadRoute(
        courierPos,
        { lat: activeOrder.customerLat, lng: activeOrder.customerLng },
        vehicleType
      );
      if (cancelled) return;

      // Clean outline + teal route line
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
      setLoadingRoute(false);

      const bounds = line.getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, {
          paddingTopLeft: [48, 86],
          paddingBottomRight: [48, 190],
          maxZoom: 15,
        });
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
    if (zoom <= 7) {
      map.fitBounds(SENEGAL_BOUNDS, { padding: [20, 20] });
    } else {
      map.flyTo([lat, lng], zoom, { duration: 0.6 });
    }
  };

  return (
    <div className="relative w-full h-full min-h-[420px] flex flex-col bg-slate-200 overflow-hidden">
      {/* Map Viewport */}
      <div ref={containerRef} className="w-full h-full flex-1" />

      {/* Top Overlay: Quick Senegal Region Switcher */}
      <div
        className={`absolute top-3 left-3 right-14 z-[400] flex items-center gap-1.5 overflow-x-auto pb-1 ${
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

      {/* Floating Right Controls: Center GPS / Simulate Position / Recalculate */}
      <div className="absolute right-3 top-28 z-[400] flex flex-col gap-2">
        <button
          type="button"
          onClick={() => {
            onRequestRealGps();
            mapRef.current?.flyTo([courierPos.lat, courierPos.lng], 14, { duration: 0.5 });
          }}
          className="w-11 h-11 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-sm flex items-center justify-center text-blue-600 hover:bg-blue-50 cursor-pointer"
          title="Centrer sur ma position GPS"
          aria-label="Centrer sur ma position GPS"
        >
          <Crosshair className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => setRouteRefreshKey((k) => k + 1)}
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

      {/* Bottom Floating Navigation Sheet for Active Client */}
      {activeOrder && (
        <div className="absolute left-3 right-3 bottom-20 lg:bottom-4 z-[400] max-w-xl mx-auto">
          <div className="bg-white/97 backdrop-blur-md rounded-3xl border border-slate-200 shadow-lg p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs text-teal-800 font-semibold">
                  <span className="font-mono">
                    {activeOrder.orderNumber}
                  </span>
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

              <div className="text-right shrink-0">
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
      )}
    </div>
  );
}
