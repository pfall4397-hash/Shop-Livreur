import {
  ArrowRight,
  ChevronRight,
  MapPin,
  Navigation,
  Package,
  QrCode,
  Route,
} from 'lucide-react';
import { estimateEtaMinutes, formatDistance, formatFcfa } from '../lib/geo';
import { ShopOrder } from '../types';
import { ProductVisual } from './ProductVisual';

export type RankedOrder = ShopOrder & {
  distanceFromCourierKm: number;
  legDistanceKm: number;
  rank: number;
};

interface OrdersScreenProps {
  rankedOrders: RankedOrder[];
  selectedOrderId: string | null;
  vehicleType: string;
  sortMode: 'distance' | 'route';
  onChangeSortMode: (mode: 'distance' | 'route') => void;
  onSelectOrder: (orderId: string) => void;
  onStartTour: () => void;
  onOpenScanner: () => void;
}

const STATUS_LABELS: Record<ShopOrder['deliveryStatus'], { label: string; colorClass: string }> = {
  en_attente: { label: 'En attente', colorClass: 'text-slate-600' },
  scannee: { label: 'Scannée', colorClass: 'text-teal-700' },
  en_cours: { label: 'En cours', colorClass: 'text-sky-700' },
  livree: { label: 'Livrée', colorClass: 'text-emerald-700' },
  absent: { label: 'Absent', colorClass: 'text-amber-700' },
};

export function OrdersScreen({
  rankedOrders,
  selectedOrderId,
  vehicleType,
  sortMode,
  onChangeSortMode,
  onSelectOrder,
  onStartTour,
  onOpenScanner,
}: OrdersScreenProps) {
  const pendingOrders = rankedOrders.filter(
    (o) => o.deliveryStatus !== 'livree' && o.deliveryStatus !== 'absent'
  );

  const totalPendingKm = pendingOrders.reduce((acc, o) => acc + o.legDistanceKm, 0);

  return (
    <div className="flex flex-col min-h-full bg-slate-50 pb-24 lg:pb-8">
      {/* Clean top bar */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
          Mes commandes
        </h1>
        <button
          type="button"
          onClick={onOpenScanner}
          className="h-10 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <QrCode className="w-4 h-4 text-teal-700" />
          <span>Scanner</span>
        </button>
      </header>

      <div className="px-4 sm:px-6 py-5 max-w-2xl w-full mx-auto flex flex-col gap-4">
        {/* Start Tour Summary Action */}
        {pendingOrders.length > 0 && (
          <div className="bg-teal-800 text-white rounded-3xl p-5 flex flex-col gap-4 shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-teal-200">
                  Prochaine tournée optimisée
                </div>
                <div className="text-xl font-extrabold mt-0.5 tabular-nums">
                  {pendingOrders.length} {pendingOrders.length > 1 ? 'clients' : 'client'} ·{' '}
                  {formatDistance(totalPendingKm)}
                </div>
                <div className="text-xs text-teal-100 mt-1">
                  1er arrêt : {pendingOrders[0].customerName} ({pendingOrders[0].customerNeighborhood})
                </div>
              </div>
              <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <Navigation className="w-5 h-5" />
              </div>
            </div>

            <button
              type="button"
              onClick={onStartTour}
              className="w-full h-12 rounded-2xl bg-white text-teal-900 hover:bg-teal-50 active:scale-[0.99] font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <span>Démarrer ma tournée</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Sort Mode */}
        <div className="flex justify-end">

          <button
            type="button"
            onClick={() => onChangeSortMode(sortMode === 'route' ? 'distance' : 'route')}
            className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            title="Changer le mode de tri GPS"
          >
            {sortMode === 'route' ? (
              <>
                <Route className="w-3.5 h-3.5 text-teal-700" />
                <span>Itinéraire optimal</span>
              </>
            ) : (
              <>
                <MapPin className="w-3.5 h-3.5 text-teal-700" />
                <span>Plus proche GPS</span>
              </>
            )}
          </button>
        </div>

        {/* Wireframe Vertical Stack of Command Cards */}
        {rankedOrders.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center">
            <Package className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-800">
              Aucune commande enregistrée
            </p>
            <p className="text-xs text-slate-500 mt-1 mb-5">
              Scannez un QR code pour ajouter de nouvelles livraisons à votre séance.
            </p>
            <button
              type="button"
              onClick={onOpenScanner}
              className="h-11 px-5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 transition-colors cursor-pointer"
            >
              Ouvrir le scanner QR
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {rankedOrders.map((order) => {
              const isSelected = order.orderId === selectedOrderId;
              const isDone = order.deliveryStatus === 'livree';
              const isAbsent = order.deliveryStatus === 'absent';
              const eta = estimateEtaMinutes(order.distanceFromCourierKm, vehicleType);
              const statusMeta = STATUS_LABELS[order.deliveryStatus];

              return (
                <button
                  key={order.orderId}
                  type="button"
                  onClick={() => onSelectOrder(order.orderId)}
                  className={`w-full text-left bg-white rounded-2xl border p-4 flex items-center gap-3.5 transition-all cursor-pointer active:scale-[0.99] ${
                    isSelected
                      ? 'border-teal-600 ring-2 ring-teal-600/15'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {/* Rank Number or Checkmark */}
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold font-mono shrink-0 ${
                      isDone
                        ? 'bg-emerald-100 text-emerald-800'
                        : isAbsent
                        ? 'bg-amber-100 text-amber-800'
                        : order.rank === 1
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-100 text-slate-800'
                    }`}
                  >
                    {isDone ? '✓' : order.rank}
                  </div>

                  <ProductVisual
                    category={order.productCategory}
                    productName={order.productName}
                    photoUrl={order.productPhotoUrl}
                    size="sm"
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {order.customerName}
                      </span>
                      <span className="font-mono text-xs font-semibold text-teal-800 tabular-nums whitespace-nowrap shrink-0">
                        {formatDistance(order.distanceFromCourierKm)}
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 truncate mt-0.5">
                      {order.productName} · Qté {order.quantity}
                    </div>

                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1 flex-wrap">
                      <span>{order.customerNeighborhood}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{eta} min</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${statusMeta.colorClass}`}>
                        {statusMeta.label}
                      </span>
                      {order.paymentStatus === 'a_la_livraison' && !isDone && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-amber-700 font-mono tabular-nums">
                            {formatFcfa(order.totalPriceFcfa)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
