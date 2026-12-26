import {
  Bell,
  Check,
  Copy,
  History,
  Loader2,
  LogOut,
  MapPin,
  RefreshCw,
  Save,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDistance, formatFcfa, SENEGAL_CITIES } from '../lib/geo';
import {
  AppNotification,
  CourierProfile,
  DeliveryEvent,
  VehicleType,
} from '../types';
import { AvatarCircle } from './ProductVisual';

interface ProfileScreenProps {
  profile: CourierProfile;
  deliveredCount: number;
  pendingCount: number;
  absentCount: number;
  events: DeliveryEvent[];
  notifications: AppNotification[];
  offlineQueueCount: number;
  isOnline: boolean;
  seeding: boolean;
  onSaveProfile: (updates: {
    fullName: string;
    phone: string;
    city: string;
    vehicleType: VehicleType;
    gpsSharingEnabled: boolean;
  }) => Promise<void>;
  onSeedDemoOrders: () => Promise<void>;
  onSyncOffline: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const EVENT_LABELS: Record<DeliveryEvent['type'], string> = {
  scan: 'QR scanné',
  tour_start: 'Livraison démarrée',
  delivered: 'Livraison confirmée',
  absent: 'Client absent',
  rescheduled: 'Reprogrammée',
};

export function ProfileScreen({
  profile,
  deliveredCount,
  pendingCount,
  absentCount,
  events,
  notifications,
  offlineQueueCount,
  isOnline,
  seeding,
  onSaveProfile,
  onSeedDemoOrders,
  onSyncOffline,
  onSignOut,
}: ProfileScreenProps) {
  const [fullName, setFullName] = useState(profile.fullName);
  const [phone, setPhone] = useState(profile.phone);
  const [city, setCity] = useState(profile.city);
  const [vehicleType, setVehicleType] = useState<VehicleType>(profile.vehicleType);
  const [gpsSharingEnabled, setGpsSharingEnabled] = useState(profile.gpsSharingEnabled);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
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
    try {
      await onSaveProfile({ fullName, phone, city, vehicleType, gpsSharingEnabled });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleGps = async () => {
    const next = !gpsSharingEnabled;
    setGpsSharingEnabled(next);
    await onSaveProfile({ fullName, phone, city, vehicleType, gpsSharingEnabled: next });
  };

  const effectiveDelivered = Math.max(deliveredCount, profile.deliveredCount || 0);
  const effectiveFailed = Math.max(absentCount, profile.failedCount || 0);

  return (
    <div className="flex flex-col min-h-full bg-slate-50 pb-24 lg:pb-8">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between">
        <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900">
          Profil du livreur
        </h1>
        <button
          type="button"
          onClick={onSignOut}
          className="h-10 px-3 rounded-xl text-xs font-semibold text-red-700 hover:bg-red-50 flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Déconnexion</span>
        </button>
      </header>

      <div className="px-4 sm:px-6 py-6 max-w-2xl w-full mx-auto flex flex-col gap-5">
        {/* Wireframe Top Avatar + 3 Stat Circles */}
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
            <span className="truncate">ID : {profile.uid}</span>
            {copiedUid ? (
              <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            )}
          </button>

          {/* 3 Rounded Stat Badges directly mirroring wireframe `○ ○ ○` */}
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

        {/* Sub-navigation tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-xl">
          <button
            type="button"
            onClick={() => setSectionTab('profil')}
            className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
              sectionTab === 'profil'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Infos & GPS
          </button>
          <button
            type="button"
            onClick={() => setSectionTab('historique')}
            className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1 ${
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
            className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1 ${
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
            {/* Prominent Partage GPS Toggle matching wireframe */}
            <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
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
                onClick={handleToggleGps}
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

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Ville
                </label>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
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
                <select
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="moto">Moto</option>
                  <option value="scooter">Scooter</option>
                  <option value="voiture">Voiture</option>
                  <option value="velo">Vélo</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full h-12 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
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
                onClick={onSyncOffline}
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
                    {evt.createdAt?.toDate
                      ? evt.createdAt.toDate().toLocaleTimeString('fr-FR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : ''}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Notifications dispatched to Shop Connect */}
        {sectionTab === 'notifications' && (
          <div className="bg-white rounded-3xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-xs">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Les notifications envoyées aux clients et commerçants SHOP CONNECT apparaîtront ici.
              </div>
            ) : (
              notifications.map((n) => (
                <div key={n.notifId} className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{n.title}</span>
                    <span className="text-[11px] font-semibold text-teal-800">
                      {n.recipientRole === 'client' ? 'Client' : 'Commerçant'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{n.body}</p>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Destinataire : {n.recipientName}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
