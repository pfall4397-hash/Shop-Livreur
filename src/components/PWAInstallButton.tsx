import {
  Download,
  ExternalLink,
  MoreVertical,
  PlusSquare,
  Share,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant: 'button' | 'card' | 'banner';
  className?: string;
}

export function PWAInstallButton({ variant, className = '' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isBannerDismissed, install, dismissBanner } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  const isInIframe = (() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  })();

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  // Hide only once the app is already installed and launched in standalone mode
  if (isInstalled) return null;

  // Floating banner only shows when native install prompt is ready or on iOS Safari, and not dismissed
  if (variant === 'banner' && (isBannerDismissed || (!isInstallable && !isIOS))) {
    return null;
  }

  const handleTrigger = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const guideModal = showGuide ? (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-guide-title"
      onClick={() => setShowGuide(false)}
    >
      <div
        className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-6 pb-8 sm:pb-6 shadow-2xl sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <img
              src={`${import.meta.env.BASE_URL}app-icon-v5.png`}
              alt="SHOP LIVREUR"
              className="w-11 h-11 rounded-2xl bg-white border border-slate-200/80 shadow-xs object-contain p-0.5 shrink-0"
            />
            <div>
              <h3 id="pwa-guide-title" className="text-base font-extrabold text-slate-900">
                Installer SHOP LIVREUR
              </h3>
              <p className="text-xs text-slate-500">
                {isIOS ? 'Sur iPhone / iPad (Safari)' : 'Sur Android (Chrome, Edge…)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowGuide(false)}
            className="w-9 h-9 rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isIOS ? (
          <ol className="flex flex-col gap-3 text-sm text-slate-700">
            <li className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <span className="w-6 h-6 rounded-full bg-teal-700 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <span className="leading-snug">
                Appuyez sur{' '}
                <strong className="inline-flex items-center gap-1 text-slate-900">
                  <Share className="w-4 h-4 text-teal-700" />
                  Partager
                </strong>{' '}
                en bas de Safari.
              </span>
            </li>
            <li className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <span className="w-6 h-6 rounded-full bg-teal-700 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <span className="leading-snug">
                Choisissez{' '}
                <strong className="inline-flex items-center gap-1 text-slate-900">
                  <PlusSquare className="w-4 h-4 text-teal-700" />
                  Sur l&apos;écran d&apos;accueil
                </strong>{' '}
                puis appuyez sur <strong>Ajouter</strong>.
              </span>
            </li>
          </ol>
        ) : (
          <ol className="flex flex-col gap-3 text-sm text-slate-700">
            <li className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <span className="w-6 h-6 rounded-full bg-teal-700 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <span className="leading-snug">
                Ouvrez le menu{' '}
                <strong className="inline-flex items-center gap-0.5 text-slate-900">
                  <MoreVertical className="w-4 h-4 text-teal-700" />
                  Plus
                </strong>{' '}
                de votre navigateur (Chrome, Edge…).
              </span>
            </li>
            <li className="flex items-start gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <span className="w-6 h-6 rounded-full bg-teal-700 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <span className="leading-snug">
                Appuyez sur{' '}
                <strong className="text-slate-900">Installer l&apos;application</strong> ou{' '}
                <strong className="text-slate-900">Ajouter à l&apos;écran d&apos;accueil</strong>.
              </span>
            </li>
          </ol>
        )}

        {isInIframe && (
          <div className="mt-3 p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-900 leading-snug">
            <ExternalLink className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
            <span>
              Si l&apos;option n&apos;apparaît pas dans cet aperçu, ouvrez d&apos;abord
              l&apos;application directement dans Chrome ou Safari.
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowGuide(false)}
          className="mt-5 w-full h-11 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-[0.985] text-white font-bold text-sm transition-all cursor-pointer"
        >
          J&apos;ai compris
        </button>
      </div>
    </div>
  ) : null;

  if (variant === 'banner') {
    return (
      <>
        <div
          className={`lg:hidden fixed left-3 right-3 bottom-20 z-30 bg-slate-900 text-white rounded-2xl p-3 shadow-xl border border-slate-800 flex items-center gap-3 sheet-enter ${className}`}
        >
          <img
            src={`${import.meta.env.BASE_URL}app-icon-v5.png`}
            alt="SHOP LIVREUR"
            className="w-10 h-10 rounded-xl bg-white border border-slate-200/80 shadow-xs object-contain p-0.5 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold leading-tight truncate">
              Installer SHOP LIVREUR
            </div>
            <div className="text-[11px] text-slate-300 leading-tight mt-0.5 truncate">
              {isIOS ? "Ajouter à l'écran d'accueil" : 'Accès rapide plein écran'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleTrigger()}
            className="h-9 px-3 rounded-xl bg-teal-500 hover:bg-teal-400 active:scale-[0.96] text-slate-950 font-bold text-xs shrink-0 transition-all cursor-pointer"
          >
            Installer
          </button>
          <button
            type="button"
            onClick={dismissBanner}
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Masquer l'invitation d'installation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {guideModal}
      </>
    );
  }

  if (variant === 'card') {
    return (
      <>
        <div
          className={`bg-white rounded-3xl border border-teal-200 p-4 sm:p-5 flex items-center justify-between gap-3 shadow-xs ${className}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={`${import.meta.env.BASE_URL}app-icon-v5.png`}
              alt="SHOP LIVREUR"
              className="w-11 h-11 rounded-2xl bg-white border border-slate-200/80 shadow-xs object-contain p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-slate-900">
                Installer l&apos;application
              </div>
              <div className="text-xs text-slate-600 mt-0.5 leading-snug">
                {isInstallable
                  ? 'Installez SHOP LIVREUR en plein écran sur votre téléphone.'
                  : isIOS
                  ? "Ajoutez l'application à votre écran d'accueil Safari."
                  : "Accédez en 1 clic depuis votre écran d'accueil."}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleTrigger()}
            className="h-10 px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-[0.96] text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition-all cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Installer</span>
          </button>
        </div>
        {guideModal}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleTrigger()}
        className={`w-full h-11 px-4 rounded-2xl border border-teal-200 bg-teal-50 hover:bg-teal-100 active:scale-[0.985] text-teal-900 text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${className}`}
      >
        <Download className="w-4 h-4 text-teal-700 shrink-0" />
        <span>Installer l&apos;application</span>
      </button>
      {guideModal}
    </>
  );
}
