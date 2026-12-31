import { signInWithPopup } from 'firebase/auth';
import { Loader2, MapPin, QrCode, Route, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { auth, googleProvider } from '../lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) {
        setError('Connexion annulée. Veuillez réessayer.');
      } else {
        setError('Impossible de se connecter pour le moment. Vérifiez votre connexion Internet.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-slate-50 flex flex-col lg:grid lg:grid-cols-12">
      {/* Visual Brand Column */}
      <div className="lg:col-span-7 bg-teal-800 text-white p-8 lg:p-16 flex flex-col justify-between relative overflow-hidden">
        <div className="relative z-10 flex items-center gap-3">
          <img
            src={`${import.meta.env.BASE_URL}app-icon-v6.png`}
            alt="SHOP LIVREUR"
            className="w-12 h-12 rounded-2xl bg-white shadow-md object-contain p-0.5 shrink-0"
          />
          <span className="text-xl font-bold tracking-tight font-display whitespace-nowrap">
            SHOP LIVREUR
          </span>
        </div>

        <div className="relative z-10 my-12 lg:my-0 max-w-xl">
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold leading-tight tracking-tight text-balance mb-5">
            Vos livraisons SHOP CONNECT, organisées du plus proche au plus loin.
          </h1>
          <p className="text-teal-100 text-base sm:text-lg leading-relaxed max-w-lg">
            Scannez vos colis en quelques secondes, laissez le GPS trier votre tournée au Sénégal et confirmez chaque remise en un geste.
          </p>

          <div className="grid sm:grid-cols-3 gap-5 mt-10 pt-8 border-t border-white/15">
            <div>
              <QrCode className="w-5 h-5 text-teal-200 mb-2" />
              <div className="font-semibold text-sm">Scan QR sécurisé</div>
              <div className="text-xs text-teal-200 mt-0.5">Lecture instantanée sans doublon</div>
            </div>
            <div>
              <Route className="w-5 h-5 text-teal-200 mb-2" />
              <div className="font-semibold text-sm">Tri GPS intelligent</div>
              <div className="text-xs text-teal-200 mt-0.5">Optimisé par distance réelle</div>
            </div>
            <div>
              <MapPin className="w-5 h-5 text-teal-200 mb-2" />
              <div className="font-semibold text-sm">Carte du Sénégal</div>
              <div className="text-xs text-teal-200 mt-0.5">Itinéraire routier en direct</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-xs text-teal-200">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Base de données partagée et sécurisée avec SHOP CONNECT</span>
        </div>

        {/* Subtle geometric route accent */}
        <svg
          className="absolute -right-24 -bottom-24 w-96 h-96 text-white/5 pointer-events-none"
          viewBox="0 0 200 200"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="100" cy="100" r="90" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="100" cy="100" r="64" stroke="currentColor" strokeWidth="1.5" />
          <path d="M25 140 Q 85 90, 110 115 T 180 45" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
        </svg>
      </div>

      {/* Sign In Panel */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 p-7 sm:p-8 shadow-sm">
          <h2 className="text-2xl font-bold text-slate-900 mb-2">
            Connexion livreur
          </h2>
          <p className="text-sm text-slate-600 mb-7 leading-relaxed">
            Connectez-vous avec votre compte Google lié à SHOP CONNECT pour accéder à vos commandes attribuées.
          </p>

          {error && (
            <div className="mb-5 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleSignIn}
            className="w-full h-13 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-3 transition-all cursor-pointer disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <svg className="w-5 h-5 bg-white rounded-full p-0.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09a6.9 6.9 0 0 1 0-4.18V7.07H2.18a11 11 0 0 0 0 9.86l3.66-2.84z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
              </svg>
            )}
            <span>{loading ? 'Connexion en cours…' : 'Continuer avec Google'}</span>
          </button>

          <PWAInstallButton variant="button" className="mt-3" />

          <p className="text-xs text-slate-500 mt-6 leading-relaxed">
            Chaque livreur accède uniquement aux commandes qui lui sont attribuées. Vos scans sont aussi sauvegardés localement si le réseau coupe.
          </p>
        </div>
      </div>
    </div>
  );
}
