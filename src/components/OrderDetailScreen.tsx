import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  RotateCcw,
  Store,
  UserX,
  X,
} from 'lucide-react';
import { useState } from 'react';
import {
  buildExternalGpsUrl,
  estimateEtaMinutes,
  formatDistance,
  formatFcfa,
} from '../lib/geo';
import { ShopOrder } from '../types';
import { RankedOrder } from './OrdersScreen';
import { AvatarCircle, ProductVisual } from './ProductVisual';

interface OrderDetailScreenProps {
  order: RankedOrder;
  activeIndex: number;
  activeTotal: number;
  vehicleType: string;
  nextOrder: RankedOrder | null;
  onBack: () => void;
  onOpenGpsMap: () => void;
  onConfirmDelivered: (order: RankedOrder, note: string) => Promise<void>;
  onMarkAbsent: (order: RankedOrder, reason: string) => Promise<void>;
  onReschedule: (order: RankedOrder) => Promise<void>;
  onNextClient: () => void;
}

const ABSENT_REASONS = [
  'Client injoignable par téléphone',
  'Domicile fermé / personne sur place',
  'Client demande un passage plus tard',
  'Adresse introuvable ou incomplète',
];

export function OrderDetailScreen({
  order,
  activeIndex,
  activeTotal,
  vehicleType,
  nextOrder,
  onBack,
  onOpenGpsMap,
  onConfirmDelivered,
  onMarkAbsent,
  onReschedule,
  onNextClient,
}: OrderDetailScreenProps) {
  const [busyAction, setBusyAction] = useState<'deliver' | 'absent' | 'reschedule' | null>(null);
  const [showDeliverModal, setShowDeliverModal] = useState(false);
  const [showAbsentModal, setShowAbsentModal] = useState(false);
  const [deliveryNote, setDeliveryNote] = useState('Colis remis en main propre.');
  const [absentReason, setAbsentReason] = useState(ABSENT_REASONS[0]);

  const eta = estimateEtaMinutes(order.distanceFromCourierKm, vehicleType);
  const isDelivered = order.deliveryStatus === 'livree';
  const isAbsent = order.deliveryStatus === 'absent';
  const telHref = `tel:${order.customerPhone.replace(/\s+/g, '')}`;
  const merchantTelHref = `tel:${order.merchantPhone.replace(/\s+/g, '')}`;

  const handleConfirm = async () => {
    setBusyAction('deliver');
    try {
      await onConfirmDelivered(order, deliveryNote);
      setShowDeliverModal(false);
    } finally {
      setBusyAction(null);
    }
  };

  const handleAbsent = async () => {
    setBusyAction('absent');
    try {
      await onMarkAbsent(order, absentReason);
      setShowAbsentModal(false);
    } finally {
      setBusyAction(null);
    }
  };

  const handleReschedule = async () => {
    setBusyAction('reschedule');
    try {
      await onReschedule(order);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="flex flex-col min-h-full bg-slate-50 pb-28 lg:pb-8">
      {/* Top Bar matching wireframe: Client Profile avatar left, Back arrow right */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <AvatarCircle
            name={order.customerName}
            photoUrl={order.customerPhotoUrl}
            size="sm"
            tone="slate"
          />
          <div className="min-w-0">
            <div className="text-xs font-bold text-teal-800 tracking-wide font-mono">
              {isDelivered
                ? 'LIVRÉE'
                : isAbsent
                ? 'ABSENT'
                : `CLIENT ${Math.max(1, activeIndex)} / ${Math.max(1, activeTotal)}`}
            </div>
            <div className="text-xs text-slate-500 font-mono truncate">
              {order.orderNumber}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="h-10 px-3 rounded-xl hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          aria-label="Retour à la liste des commandes"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Liste</span>
        </button>
      </header>

      <div className="px-4 sm:px-6 py-5 max-w-2xl w-full mx-auto flex flex-col gap-4">
        {/* Client Identity & Address Block (Wireframe: nom, numero) */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-slate-900 leading-tight">
                {order.customerName}
              </h2>
              <p className="text-sm font-mono font-semibold text-teal-800 mt-1">
                {order.customerPhone}
              </p>
            </div>
            <div className="text-right shrink-0">
              <div className="text-lg font-extrabold font-mono text-slate-900 tabular-nums">
                {formatDistance(order.distanceFromCourierKm)}
              </div>
              <div className="text-xs text-slate-500 flex items-center justify-end gap-1 mt-0.5">
                <Clock className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">{eta} min</span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 flex items-start gap-2.5 text-sm text-slate-700">
            <MapPin className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-medium">{order.customerAddress}</div>
              <div className="text-xs text-slate-500 mt-0.5">
                {order.customerNeighborhood}, {order.customerCity} · GPS{' '}
                <span className="font-mono tabular-nums">
                  {order.customerLat.toFixed(4)}, {order.customerLng.toFixed(4)}
                </span>
              </div>
            </div>
          </div>

          {order.notes && (
            <p className="mt-3 text-xs text-slate-600 bg-slate-50 rounded-xl px-3.5 py-2.5">
              Note : {order.notes}
            </p>
          )}

          {/* Wireframe Prominent GPS Button */}
          <button
            type="button"
            onClick={onOpenGpsMap}
            className="mt-4 w-full h-14 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-[0.99] text-white font-extrabold text-base tracking-wide flex items-center justify-center gap-2.5 shadow-sm transition-all cursor-pointer"
          >
            <Navigation className="w-5 h-5" />
            <span>GPS — VOIR L&apos;ITINÉRAIRE</span>
          </button>

          {/* Secondary Call & External Navigation buttons */}
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <a
              href={telHref}
              className="h-12 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-900 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <Phone className="w-4 h-4 text-teal-700" />
              <span>Appeler client</span>
            </a>

            <a
              href={buildExternalGpsUrl(order.customerLat, order.customerLng, order.customerAddress)}
              target="_blank"
              rel="noopener noreferrer"
              className="h-12 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-900 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <MapPin className="w-4 h-4 text-slate-600" />
              <span>Navigation GPS</span>
            </a>
          </div>
        </section>

        {/* Product Image & Order Details (Wireframe: image -> produit) */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs">
          <ProductVisual
            category={order.productCategory}
            productName={order.productName}
            photoUrl={order.productPhotoUrl}
            size="lg"
          />

          <div className="mt-4 flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">{order.productName}</h3>
              <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
                <span>Quantité : {order.quantity}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Paiement :{' '}
                  <strong
                    className={
                      order.paymentStatus === 'a_la_livraison'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }
                  >
                    {order.paymentStatus === 'a_la_livraison'
                      ? 'À encaisser à la livraison'
                      : 'Déjà payé'}
                  </strong>
                </span>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-base font-extrabold font-mono text-slate-900 tabular-nums">
                {formatFcfa(order.totalPriceFcfa)}
              </div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                Course : {formatFcfa(order.deliveryFeeFcfa)}
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-slate-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Store className="w-4 h-4 text-slate-500 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  {order.merchantName}
                </div>
                <div className="text-xs text-slate-500 font-mono">
                  {order.merchantPhone}
                </div>
              </div>
            </div>
            <a
              href={merchantTelHref}
              className="h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 flex items-center gap-1.5 shrink-0"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Commerçant</span>
            </a>
          </div>
        </section>

        {/* Action Outcomes: Confirm Delivery / Absent / Next */}
        <section className="flex flex-col gap-3">
          {!isDelivered && !isAbsent && (
            <>
              <button
                type="button"
                onClick={() => setShowDeliverModal(true)}
                className="w-full h-14 rounded-2xl bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2.5 shadow-sm transition-all cursor-pointer"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>CONFIRMER LA LIVRAISON</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAbsentModal(true)}
                className="w-full h-12 rounded-2xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <UserX className="w-4 h-4" />
                <span>CLIENT ABSENT</span>
              </button>
            </>
          )}

          {isDelivered && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center gap-3 text-emerald-900">
              <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0" />
              <div>
                <div className="text-sm font-bold">Livraison confirmée dans SHOP CONNECT</div>
                <div className="text-xs text-emerald-800 mt-0.5">
                  Le client et le commerçant ont été notifiés automatiquement.
                </div>
              </div>
            </div>
          )}

          {isAbsent && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col gap-3">
              <div className="flex items-start gap-2.5 text-amber-950">
                <UserX className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-bold">Client signalé absent</div>
                  <div className="text-xs text-amber-800 mt-0.5">{order.notes}</div>
                </div>
              </div>
              <button
                type="button"
                disabled={busyAction === 'reschedule'}
                onClick={handleReschedule}
                className="h-10 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reprogrammer cette livraison</span>
              </button>
            </div>
          )}

          {/* Giant NEXT button requested by user */}
          {nextOrder && (
            <button
              type="button"
              onClick={onNextClient}
              className="w-full h-14 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white font-bold text-sm sm:text-base flex items-center justify-between px-5 transition-all cursor-pointer"
            >
              <div className="text-left min-w-0">
                <div className="text-[11px] font-medium text-slate-300">
                  Commande suivante · {formatDistance(nextOrder.distanceFromCourierKm)}
                </div>
                <div className="truncate font-bold">
                  {nextOrder.customerName} ({nextOrder.customerNeighborhood})
                </div>
              </div>
              <span className="flex items-center gap-1.5 font-extrabold shrink-0 ml-3">
                <span>SUIVANT</span>
                <ArrowRight className="w-5 h-5" />
              </span>
            </button>
          )}
        </section>
      </div>

      {/* Confirm Delivery Modal */}
      {showDeliverModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold text-slate-900">Confirmer la livraison</h3>
              <button
                type="button"
                onClick={() => setShowDeliverModal(false)}
                className="p-2 rounded-xl hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              Cette action met à jour la commande <strong>{order.orderNumber}</strong> dans SHOP CONNECT, enregistre votre position GPS actuelle et notifie le client et le commerçant.
            </p>

            {order.paymentStatus === 'a_la_livraison' && (
              <div className="mb-4 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
                Montant à encaisser : {formatFcfa(order.totalPriceFcfa)}
              </div>
            )}

            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Note de remise (optionnel)
            </label>
            <textarea
              rows={2}
              value={deliveryNote}
              onChange={(e) => setDeliveryNote(e.target.value)}
              maxLength={350}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />

            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setShowDeliverModal(false)}
                className="h-12 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={busyAction === 'deliver'}
                onClick={handleConfirm}
                className="h-12 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'deliver' && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Valider</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Client Absent Modal */}
      {showAbsentModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold text-slate-900">Signaler un client absent</h3>
              <button
                type="button"
                onClick={() => setShowAbsentModal(false)}
                className="p-2 rounded-xl hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col gap-2 mb-4">
              {ABSENT_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setAbsentReason(reason)}
                  className={`text-left px-4 py-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                    absentReason === reason
                      ? 'border-amber-600 bg-amber-50 text-amber-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {reason}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setShowAbsentModal(false)}
                className="h-12 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={busyAction === 'absent'}
                onClick={handleAbsent}
                className="h-12 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {busyAction === 'absent' && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Enregistrer</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
