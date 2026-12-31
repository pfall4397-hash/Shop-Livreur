import {
  ArrowLeft,
  Bell,
  Bike,
  Car,
  Check,
  Copy,
  History,
  Loader2,
  LogOut,
  MapPin,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDistance, formatFcfa, safeFormatTimeFr, SENEGAL_CITIES } from '../lib/geo';
import {
  AppNotification,
  CourierProfile,
  DeliveryEvent,
  VehicleType,
} from '../types';
import { AvatarCircle } from './ProductVisual';
import { PWAInstallButton } from './PWAInstallButton';

interface ProfileScreenProps {
  profile: CourierProfile;
  deliveredCount: number;
  pendingCount: number;
  absentCount: number;
  events: DeliveryEvent[];
  notifications: AppNotification[];
  offlineQueueCount: number;
  isOnline: boolean;
  onBack: () => void;
  onSaveProfile: (updates: {
    fullName: string;
    phone: string;
    city: string;
    vehicleType: VehicleType;
    gpsSharingEnabled: boolean;
  }) => Promise<void>;
  onSyncOffline: () => Promise<void>;
  onDeleteNotification: (notifId: string) => Promise<void>;
  onClearNotifications: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const EVENT_LABELS: Record<DeliveryEvent['type'], string> = {
  scan: 'QR scanné',
  tour_start: 'Livraison démarrée',
  delivered: 'Livraison confirmée',
  absent: 'Client absent',
  rescheduled: 'Reprogrammée',
};

const VEHICLE_OPTIONS: Array<{ value: VehicleType; label: string; icon: typeof Bike }> = [
  { value: 'moto', label: 'Moto', icon: Bike },
  { value: 'scooter', label: 'Scooter', icon: Bike },
  { value: 'voiture', label: 'Voiture', icon: Car },
  { value: 'velo', label: 'Vélo', icon: Bike },
];

export function ProfileScreen({
  profile,
  deliveredCount,
  pendingCount,
  absentCount,
  events,
  notifications,
  offlineQueueCount,
  isOnline,
  onBack,
  onSaveProfile,
  onSyncOffline,
  onDeleteNotification,
  onClearNotifications,
  onSignOut,
}: ProfileScreenProps) {
  const [fullName, setFullName] = useState(profile.fullName);
  const [phone, setPhone] = useState(profile.phone);
  const [city, setCity] = useState(profile.city);
  const [vehicleType, setVehicleType] = useState<VehicleType>(profile.vehicleType);
  const [gpsSharingEnabled, setGpsSharingEnabled] = useState(profile.gpsSharingEnabled);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);
  const [sectionTab, setSectionTab] = useState<'profil' | 'historique' | 'notifications'>('profil');

  useEffect(() => {
    setFullName(profile.fullName);
    setPhone(profile.phone);
    setCity(profile.city);
    setVehicleType(profile.vehicleType);
    setGpsSharingEnabled(profile.gpsSharingEnabled);
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    setErrorMsg('');
    try {
      await onSaveProfile({ fullName, phone, city, vehicleType, gpsSharingEnabled });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } catch {
      setErrorMsg("Impossible d'enregistrer vos modifications. Vérifiez votre connexion.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleGps = async () => {
    const prev = gpsSharingEnabled;
    const next = !prev;
    setGpsSharingEnabled(next);
    setErrorMsg('');
    try {
      await onSaveProfile({ fullName, phone, city, vehicleType, gpsSharingEnabled: next });
    } catch {
      setGpsSharingEnabled(prev);
      setErrorMsg('Impossible de modifier le partage GPS pour le moment.');
    }
  };

  const effectiveDelivered = Math.max(deliveredCount, profile.deliveredCount || 0);
  const effectiveFailed = Math.max(absentCount, profile.failedCount || 0);

  return (
    <div className="flex flex-col min-h-full bg-slate-50 pb-24 lg:pb-8 screen-enter">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="lg:hidden h-10 w-10 rounded-xl hover:bg-slate-100 active:scale-[0.95] text-slate-700 flex items-center justify-center transition-all cursor-pointer shrink-0"
            aria-label="Retour"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 truncate">
            Profil du livreur
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="h-10 px-3 rounded-xl text-xs font-semibold text-red-700 hover:bg-red-50 flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" />
          <span className="hidden sm:inline">Déconnexion</span>
        </button>
      </header>

      <div className="px-4 sm:px-6 py-6 max-w-2xl w-full mx-auto flex flex-col gap-5">
        {/* Wireframe Top Avatar + 3 Stat Boxes */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 flex flex-col items-center text-center shadow-xs">
          <AvatarCircle
            name={profile.fullName}
            photoUrl={profile.photoUrl}
            size="xl"
          />
          <h2 className="text-xl font-extrabold text-slate-900 mt-3.5">
            {profile.fullName}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {profile.city} · {profile.email}
          </p>

          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(profile.uid);
                setCopiedUid(true);
                setTimeout(() => setCopiedUid(false), 2000);
              } catch {
                // Ignore clipboard errors
              }
            }}
            className="mt-3 h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs text-slate-700 font-mono flex items-center gap-2 max-w-full cursor-pointer transition-colors"
            title="Copier votre identifiant livreur pour SHOP CONNECT"
          >
            <span className="truncate">
              {copiedUid ? 'UID copié !' : `ID : ${profile.uid}`}
            </span>
            {copiedUid ? (
              <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
          </button>

          {/* 3 Rounded Stat Badges directly mirroring wireframe */}
          <div className="grid grid-cols-3 gap-3 w-full mt-6">
            <div className="rounded-2xl bg-emerald-50 border border-emerald-100 py-3.5 px-2">
              <div className="text-2xl font-extrabold font-mono text-emerald-800 tabular-nums">
                {effectiveDelivered}
              </div>
              <div className="text-[11px] font-semibold text-emerald-900 mt-0.5">
                Livrées
              </div>
            </div>

            <div className="rounded-2xl bg-teal-50 border border-teal-100 py-3.5 px-2">
              <div className="text-2xl font-extrabold font-mono text-teal-800 tabular-nums">
                {pendingCount}
              </div>
              <div className="text-[11px] font-semibold text-teal-900 mt-0.5">
                En attente
              </div>
            </div>

            <div className="rounded-2xl bg-amber-50 border border-amber-100 py-3.5 px-2">
              <div className="text-2xl font-extrabold font-mono text-amber-800 tabular-nums">
                {effectiveFailed}
              </div>
              <div className="text-[11px] font-semibold text-amber-900 mt-0.5">
                Absents
              </div>
            </div>
          </div>

          {/* Distance & Earnings summary */}
          <div className="grid grid-cols-2 gap-3 w-full mt-3 pt-4 border-t border-slate-100">
            <div className="text-left px-2">
              <div className="text-[11px] text-slate-500 font-medium">Distance totale</div>
              <div className="text-base font-extrabold font-mono text-slate-900 tabular-nums mt-0.5">
                {formatDistance(profile.totalDistanceKm || 0)}
              </div>
            </div>
            <div className="text-right px-2">
              <div className="text-[11px] text-slate-500 font-medium">Revenus cumulés</div>
              <div className="text-base font-extrabold font-mono text-teal-800 tabular-nums mt-0.5">
                {formatFcfa(profile.totalEarningsFcfa || 0)}
              </div>
            </div>
          </div>
        </section>

        {/* Mobile App Installation Card */}
        <PWAInstallButton variant="card" />

        {/* Sub-navigation tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-xl">
          <button
            type="button"
            onClick={() => setSectionTab('profil')}
            className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              sectionTab === 'profil'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Infos &amp; GPS
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('historique')}
            className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 ${
              sectionTab === 'historique'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Historique ({events.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('notifications')}
            className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 ${
              sectionTab === 'notifications'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Notifs ({notifications.length})</span>
          </button>
        </div>

        {/* Wireframe Profile Form: nom, numero, ville, Partage GPS */}
        {sectionTab === 'profil' && (
          <form
            onSubmit={handleSave}
            className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 flex flex-col gap-4 shadow-xs"
          >
            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-900">
                {errorMsg}
              </div>
            )}

            {/* Prominent Partage GPS Toggle matching wireframe */}
            <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                    gpsSharingEnabled
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  <MapPin className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">Partage GPS</div>
                  <div className="text-xs text-slate-500">
                    {gpsSharingEnabled
                      ? 'Position partagée avec SHOP CONNECT'
                      : 'Suivi GPS temporairement désactivé'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={gpsSharingEnabled}
                onClick={() => void handleToggleGps()}
                className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                  gpsSharingEnabled ? 'bg-teal-700' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-xs transition-transform ${
                    gpsSharingEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nom complet
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Numéro de téléphone
              </label>
              <input
                type="tel"
                maxLength={32}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+221 77 000 00 00"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Ville
              </label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {city && !SENEGAL_CITIES.includes(city) && (
                  <option value={city}>{city}</option>
                )}
                {SENEGAL_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Véhicule
              </label>
              <div className="grid grid-cols-4 gap-2">
                {VEHICLE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = vehicleType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setVehicleType(opt.value)}
                      className={`h-11 rounded-xl border text-xs font-semibold flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                        active
                          ? 'border-teal-700 bg-teal-50 text-teal-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full h-12 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-[0.985] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : savedNotice ? (
                <Check className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {saving
                  ? 'Enregistrement…'
                  : savedNotice
                  ? 'Profil mis à jour'
                  : 'Enregistrer les modifications'}
              </span>
            </button>

            <div className="pt-4 border-t border-slate-100">
              <button
                type="button"
                disabled={!isOnline || offlineQueueCount === 0}
                onClick={() => void onSyncOffline()}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4 text-slate-600" />
                <span>Sync hors-ligne ({offlineQueueCount})</span>
              </button>
            </div>
          </form>
        )}

        {/* Operation History */}
        {sectionTab === 'historique' && (
          <div className="bg-white rounded-3xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-xs">
            {events.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Aucune opération enregistrée pour le moment.
              </div>
            ) : (
              events.map((evt) => (
                <div key={evt.eventId} className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900">
                      {EVENT_LABELS[evt.type]} ·{' '}
                      <span className="font-mono text-teal-800">{evt.orderNumber}</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">{evt.message}</div>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                    {safeFormatTimeFr(evt.createdAt)}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Notifications received from Shop Connect */}
        {sectionTab === 'notifications' && (
          <div className="flex flex-col gap-2.5">
            {notifications.length > 0 && (
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-slate-500">
                  {notifications.length} notification{notifications.length > 1 ? 's' : ''}
                </span>
                <button
                  type="button"
                  onClick={() => void onClearNotifications()}
                  className="h-8 px-2.5 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50 active:scale-[0.97] flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Tout supprimer</span>
                </button>
              </div>
            )}

            {notifications.length === 0 ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center text-xs text-slate-500 shadow-xs">
                Aucune notification SHOP CONNECT reçue pour le moment.
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.notifId}
                  className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 truncate">{n.title}</span>
                      <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                        {safeFormatTimeFr(n.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.body}</p>
                    {n.orderNumber && (
                      <div className="text-[11px] text-teal-800 font-mono mt-1.5">
                        Commande #{n.orderNumber}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDeleteNotification(n.notifId)}
                    className="w-9 h-9 rounded-xl text-slate-400 hover:text-red-700 hover:bg-red-50 active:scale-[0.94] flex items-center justify-center shrink-0 transition-all cursor-pointer"
                    title="Supprimer cette notification"
                    aria-label="Supprimer cette notification"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
