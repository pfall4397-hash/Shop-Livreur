import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Copy,
  Flashlight,
  FlashlightOff,
  ImageUp,
  Loader2,
  Printer,
  QrCode,
  ScanLine,
  WifiOff,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDistance, formatFcfa } from '../lib/geo';
import { CourierProfile, ShopOrder } from '../types';
import { AvatarCircle } from './ProductVisual';
import { PWAInstallButton } from './PWAInstallButton';

interface ScannerScreenProps {
  profile: CourierProfile;
  orders: ShopOrder[];
  pendingCount: number;
  offlineQueueCount: number;
  isOnline: boolean;
  onScanCode: (rawValue: string) => Promise<{
    status: 'added' | 'duplicate' | 'already_delivered' | 'not_found' | 'queued';
    message: string;
    order?: ShopOrder;
  }>;
  onOpenProfile: () => void;
  onOpenOrders: () => void;
  onOpenOrder: (orderId: string) => void;
}

function playBeep(success: boolean) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = success ? 880 : 320;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.14 : 0.22));
    osc.onended = () => {
      void ctx.close().catch(() => undefined);
    };
  } catch {
    // Ignore audio errors on muted browsers
  }
}

export function ScannerScreen({
  profile,
  orders,
  pendingCount,
  offlineQueueCount,
  isOnline,
  onScanCode,
  onOpenProfile,
  onOpenOrders,
  onOpenOrder,
}: ScannerScreenProps) {
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [startingCamera, setStartingCamera] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [showQrSheet, setShowQrSheet] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [qrImages, setQrImages] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{
    status: 'added' | 'duplicate' | 'already_delivered' | 'not_found' | 'queued';
    message: string;
    order?: ShopOrder;
  } | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const startingRef = useRef(false);
  const isMountedRef = useRef(true);
  const lastDecodedRef = useRef<{ value: string; ts: number }>({ value: '', ts: 0 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
        inst.clear();
      } catch {
        // Already stopped
      }
    }
    if (isMountedRef.current) {
      setCameraActive(false);
      setTorchOn(false);
      setTorchSupported(false);
    }
  }, []);

  const handleDecoded = useCallback(
    async (rawValue: string) => {
      const now = Date.now();
      // Debounce same QR code inside 2.5 seconds
      if (rawValue === lastDecodedRef.current.value && now - lastDecodedRef.current.ts < 2500) {
        return;
      }
      lastDecodedRef.current = { value: rawValue, ts: now };

      if (isMountedRef.current) setProcessing(true);
      try {
        const result = await onScanCode(rawValue);
        if (!isMountedRef.current) return;
        setFeedback(result);
        const isOk = result.status === 'added' || result.status === 'queued';
        playBeep(isOk);
        if (navigator.vibrate) {
          navigator.vibrate(isOk ? [60] : [80, 50, 80]);
        }
      } catch {
        if (!isMountedRef.current) return;
        setFeedback({
          status: 'not_found',
          message: 'Erreur réseau lors de la vérification du QR code.',
        });
        playBeep(false);
      } finally {
        if (isMountedRef.current) setProcessing(false);
      }
    },
    [onScanCode]
  );

  const startCamera = async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    setCameraError('');
    setStartingCamera(true);
    try {
      await stopCamera();
      if (!isMountedRef.current) return;
      const html5QrCode = new Html5Qrcode('shop-livreur-qr-reader');
      scannerRef.current = html5QrCode;
      await html5QrCode.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1,
        },
        (decodedText) => {
          void handleDecoded(decodedText);
        },
        () => {
          // Ignore per-frame decode misses
        }
      );

      if (!isMountedRef.current) {
        await stopCamera();
        return;
      }

      setCameraActive(true);
      try {
        const capabilities = html5QrCode.getRunningTrackCameraCapabilities();
        setTorchSupported(Boolean(capabilities?.torchFeature?.()?.isSupported?.()));
      } catch {
        setTorchSupported(false);
      }
    } catch {
      if (isMountedRef.current) {
        setCameraError(
          "Caméra inaccessible. Autorisez l'accès caméra ou importez une image QR."
        );
        setCameraActive(false);
      }
    } finally {
      startingRef.current = false;
      if (isMountedRef.current) {
        setStartingCamera(false);
      }
    }
  };

  const toggleTorch = async () => {
    const inst = scannerRef.current;
    if (!inst || !torchSupported) return;
    const next = !torchOn;
    try {
      const capabilities = inst.getRunningTrackCameraCapabilities();
      await capabilities?.torchFeature?.()?.apply?.(next);
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      setTorchOn(false);
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      void stopCamera();
    };
  }, [stopCamera]);

  // Generate QR code data URLs whenever the QR sheet is opened
  useEffect(() => {
    if (!showQrSheet || orders.length === 0) return;
    let cancelled = false;
    const generateAll = async () => {
      const map: Record<string, string> = {};
      for (const order of orders) {
        try {
          map[order.orderId] = await QRCode.toDataURL(
            `https://pfall4397-hash.github.io/CHOP-CONNECT/#order-${encodeURIComponent(order.orderId)}`,
            {
              width: 240,
              margin: 1,
              color: { dark: '#0F172A', light: '#FFFFFF' },
            }
          );
        } catch {
          // Skip failed QR preview
        }
      }
      if (!cancelled) setQrImages(map);
    };
    void generateAll();
    return () => {
      cancelled = true;
    };
  }, [showQrSheet, orders]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError('');
    setProcessing(true);
    let temp: Html5Qrcode | null = null;
    try {
      temp = new Html5Qrcode('shop-livreur-qr-file-helper');
      const decoded = await temp.scanFile(file, false);
      temp.clear();
      temp = null;
      await handleDecoded(decoded);
    } catch {
      if (isMountedRef.current) {
        setFeedback({
          status: 'not_found',
          message: 'Aucun QR code lisible détecté dans cette image.',
        });
        playBeep(false);
      }
    } finally {
      if (temp) {
        try {
          temp.clear();
        } catch {
          // Ignore cleanup errors
        }
      }
      if (isMountedRef.current) setProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const scannedCount = orders.filter(
    (o) => o.deliveryStatus === 'scannee' || o.deliveryStatus === 'en_cours'
  ).length;

  return (
    <div className="flex flex-col min-h-full bg-slate-50 pb-24 lg:pb-8 screen-enter">
      {/* Top Bar matching wireframe: Circular Profile button top-left */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onOpenProfile}
          className="flex items-center gap-2.5 min-h-[44px] pr-2 rounded-full hover:bg-slate-100 active:scale-[0.97] transition-all cursor-pointer"
          aria-label="Ouvrir mon profil livreur"
        >
          <AvatarCircle name={profile.fullName} photoUrl={profile.photoUrl} size="sm" />
          <span className="text-sm font-semibold text-slate-900 hidden sm:inline truncate max-w-[140px]">
            Profil
          </span>
        </button>

        <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
          Scanner QR
        </h1>

        <button
          type="button"
          onClick={onOpenOrders}
          className="min-h-[44px] px-3 rounded-xl text-sm font-semibold text-teal-700 hover:bg-teal-50 active:scale-[0.97] flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>Commandes ({pendingCount})</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </header>

      <div className="flex-1 px-4 sm:px-6 py-6 max-w-2xl w-full mx-auto flex flex-col gap-5">
        {!isOnline && (
          <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              Mode hors ligne actif — vos scans sont enregistrés localement ({offlineQueueCount} en attente de synchronisation).
            </span>
          </div>
        )}

        {/* Main Wireframe Focal Anchor: Large Rounded-Square QR Viewfinder */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs">
          <div className="relative w-full max-w-[320px] aspect-square mx-auto rounded-3xl overflow-hidden bg-slate-900 flex items-center justify-center">
            <div id="shop-livreur-qr-reader" className="w-full h-full" />
            <div id="shop-livreur-qr-file-helper" className="hidden" />

            {/* Clean Corner Viewfinder Frame */}
            <div className="pointer-events-none absolute inset-6">
              <div className="absolute top-0 left-0 w-9 h-9 border-t-4 border-l-4 border-teal-400 rounded-tl-xl" />
              <div className="absolute top-0 right-0 w-9 h-9 border-t-4 border-r-4 border-teal-400 rounded-tr-xl" />
              <div className="absolute bottom-0 left-0 w-9 h-9 border-b-4 border-l-4 border-teal-400 rounded-bl-xl" />
              <div className="absolute bottom-0 right-0 w-9 h-9 border-b-4 border-r-4 border-teal-400 rounded-br-xl" />
              {cameraActive && (
                <div className="absolute left-2 right-2 top-2 h-0.5 bg-teal-400 shadow-[0_0_12px_rgba(45,212,191,0.9)] scan-beam-anim" />
              )}
            </div>

            {cameraActive && torchSupported && (
              <button
                type="button"
                onClick={toggleTorch}
                className={`absolute top-3 right-3 z-10 w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  torchOn
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-950/60 text-white hover:bg-slate-950/80'
                }`}
                aria-label={torchOn ? 'Éteindre la lampe' : 'Allumer la lampe'}
              >
                {torchOn ? <FlashlightOff className="w-4 h-4" /> : <Flashlight className="w-4 h-4" />}
              </button>
            )}

            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 bg-slate-900">
                <div className="w-16 h-16 rounded-2xl bg-white/10 flex items-center justify-center mb-4">
                  <ScanLine className="w-8 h-8 text-teal-300" />
                </div>
                <p className="text-sm font-semibold text-white mb-1">
                  Pointez le QR code du colis
                </p>
                <p className="text-xs text-slate-300 max-w-[210px] leading-relaxed">
                  L&apos;application récupère automatiquement le client, le produit et la position GPS.
                </p>
              </div>
            )}

            {processing && (
              <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-white">
                <Loader2 className="w-8 h-8 animate-spin text-teal-300" />
                <span className="text-xs font-medium">Vérification SHOP CONNECT…</span>
              </div>
            )}
          </div>

          {cameraError && (
            <div className="mt-4 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              {cameraError}
            </div>
          )}

          {/* Primary Camera Control */}
          <div className="mt-5 grid grid-cols-1 gap-3">
            {!cameraActive ? (
              <button
                type="button"
                disabled={startingCamera}
                onClick={startCamera}
                className="w-full h-13 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-[0.985] text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-all cursor-pointer disabled:opacity-60"
              >
                {startingCamera ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Camera className="w-5 h-5" />
                )}
                <span>{startingCamera ? 'Activation caméra…' : 'Activer la caméra QR'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void stopCamera()}
                className="w-full h-13 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-[0.985] text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-all cursor-pointer"
              >
                <CameraOff className="w-5 h-5" />
                <span>Arrêter la caméra</span>
              </button>
            )}

            <div className="grid grid-cols-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-11 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:scale-[0.985] text-slate-800 text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <ImageUp className="w-4 h-4 text-slate-600" />
                <span>Importer image QR</span>
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="hidden"
            />
          </div>
        </section>

        <PWAInstallButton variant="button" />

        {/* Instant Scan Result Feedback */}
        {feedback && (
          <div
            className={`p-4 rounded-2xl border flex items-start gap-3 sheet-enter ${
              feedback.status === 'added'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : feedback.status === 'queued'
                ? 'bg-sky-50 border-sky-200 text-sky-950'
                : feedback.status === 'duplicate' || feedback.status === 'already_delivered'
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-red-50 border-red-200 text-red-950'
            }`}
          >
            {feedback.status === 'added' || feedback.status === 'queued' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-700" />
            ) : (
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold leading-snug">{feedback.message}</p>
              {feedback.order && (
                <>
                  <p className="text-xs opacity-80 mt-1">
                    {feedback.order.productName} · {feedback.order.customerNeighborhood},{' '}
                    {feedback.order.customerCity} · {formatFcfa(feedback.order.totalPriceFcfa)}
                    {feedback.order.distanceKmAtScan
                      ? ` · ${formatDistance(feedback.order.distanceKmAtScan)}`
                      : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenOrder(feedback.order!.orderId)}
                    className="mt-2.5 h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <span>Voir la commande</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-1 opacity-60 hover:opacity-100 cursor-pointer"
              aria-label="Fermer la notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Quick Actions: Connected SHOP CONNECT UID OR Printable QR Codes */}
        {orders.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-6 text-center">
            <h2 className="text-base font-bold text-slate-900 mb-1">
              Connecté à SHOP CONNECT
            </h2>
            <p className="text-xs text-slate-600 max-w-sm mx-auto mb-4 leading-relaxed">
              Scannez le QR code d&apos;une commande ou transmettez votre identifiant livreur au commerçant pour qu&apos;il vous attribue vos colis.
            </p>
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-2xl p-2 pl-3.5 max-w-sm mx-auto">
              <span className="font-mono text-xs text-slate-700 truncate flex-1 text-left">
                {profile.uid}
              </span>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(profile.uid);
                    setCopiedUid(true);
                    setTimeout(() => setCopiedUid(false), 2000);
                  } catch {
                    // Ignore clipboard fallback
                  }
                }}
                className="h-9 px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedUid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedUid ? 'Copié' : 'Copier UID'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onOpenOrders}
              className="h-14 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-[0.985] text-white font-semibold text-sm flex items-center justify-between transition-all cursor-pointer"
            >
              <span>Voir ma tournée ({scannedCount}/{pendingCount})</span>
              <ArrowRight className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setShowQrSheet(true)}
              className="h-14 px-5 rounded-2xl bg-white border border-slate-200 hover:bg-slate-50 active:scale-[0.985] text-slate-900 font-semibold text-sm flex items-center justify-between transition-all cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <QrCode className="w-5 h-5 text-teal-700" />
                <span>QR Codes des colis</span>
              </span>
              <span className="text-xs text-slate-500 font-mono tabular-nums">{orders.length}</span>
            </button>
          </div>
        )}
      </div>

      {/* Modal: Printable / Tap-to-Scan Shop Connect QR Codes */}
      {showQrSheet && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowQrSheet(false)}
        >
          <div
            className="bg-white w-full sm:max-w-2xl max-h-[88vh] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden shadow-xl sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-10 h-1 rounded-full bg-slate-300 mx-auto mt-2.5 shrink-0" />
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  QR Codes SHOP CONNECT
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chaque QR contient uniquement l&apos;identifiant commande sécurisé.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-10 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span className="hidden sm:inline">Imprimer</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowQrSheet(false)}
                  className="w-10 h-10 rounded-xl hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                  aria-label="Fermer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto grid sm:grid-cols-2 gap-4">
              {orders.map((order) => {
                const qrUrl = `https://pfall4397-hash.github.io/CHOP-CONNECT/#order-${encodeURIComponent(order.orderId)}`;
                return (
                  <div
                    key={order.orderId}
                    className="border border-slate-200 rounded-2xl p-4 flex flex-col items-center text-center bg-slate-50/50"
                  >
                    {qrImages[order.orderId] ? (
                      <img
                        src={qrImages[order.orderId]}
                        alt={`QR ${order.orderNumber}`}
                        className="w-36 h-36 rounded-xl border border-slate-200 bg-white p-1.5"
                      />
                    ) : (
                      <div className="w-36 h-36 rounded-xl border border-slate-200 bg-white flex items-center justify-center">
                        <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
                      </div>
                    )}
                    <div className="mt-3 font-mono text-xs font-semibold text-slate-900">
                      {order.orderNumber}
                    </div>
                    <div className="text-sm font-bold text-slate-900 mt-0.5">
                      {order.customerName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {order.customerNeighborhood} · {order.customerCity}
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setShowQrSheet(false);
                        await handleDecoded(qrUrl);
                      }}
                      disabled={order.deliveryStatus === 'livree'}
                      className="mt-3 w-full h-10 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      {order.deliveryStatus === 'livree'
                        ? 'Déjà livrée'
                        : order.deliveryStatus === 'scannee' || order.deliveryStatus === 'en_cours'
                        ? 'Tester doublon scan'
                        : 'Simuler le scan'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
