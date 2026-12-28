import {
  Coffee,
  Footprints,
  Headphones,
  Home,
  Package,
  Shirt,
  Sparkles,
} from 'lucide-react';
import { useEffect, useState } from 'react';

interface ProductVisualProps {
  category: string;
  productName: string;
  photoUrl?: string;
  size?: 'sm' | 'lg';
}

export function ProductVisual({
  category,
  productName,
  photoUrl,
  size = 'lg',
}: ProductVisualProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  const normalized = category.toLowerCase();
  let Icon = Package;
  let bgClass = 'bg-slate-100 text-slate-700';

  if (normalized.includes('électro') || normalized.includes('tech')) {
    Icon = Headphones;
    bgClass = 'bg-sky-50 text-sky-700';
  } else if (normalized.includes('mode') || normalized.includes('vête')) {
    Icon = Shirt;
    bgClass = 'bg-teal-50 text-teal-700';
  } else if (normalized.includes('beauté') || normalized.includes('cosm')) {
    Icon = Sparkles;
    bgClass = 'bg-amber-50 text-amber-700';
  } else if (normalized.includes('chauss')) {
    Icon = Footprints;
    bgClass = 'bg-indigo-50 text-indigo-700';
  } else if (normalized.includes('alim') || normalized.includes('café')) {
    Icon = Coffee;
    bgClass = 'bg-emerald-50 text-emerald-700';
  } else if (normalized.includes('maison')) {
    Icon = Home;
    bgClass = 'bg-stone-100 text-stone-700';
  }

  if (photoUrl && !imgFailed) {
    return (
      <img
        src={photoUrl}
        alt={productName}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => setImgFailed(true)}
        className={
          size === 'sm'
            ? 'w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0'
            : 'w-full h-44 rounded-2xl object-cover border border-slate-200'
        }
      />
    );
  }

  if (size === 'sm') {
    return (
      <div
        className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 border border-slate-200/70 ${bgClass}`}
        aria-label={category}
      >
        <Icon className="w-5 h-5" />
      </div>
    );
  }

  return (
    <div
      className={`w-full h-40 rounded-2xl flex flex-col items-center justify-center gap-2 border border-slate-200/70 ${bgClass}`}
      aria-label={productName}
    >
      <div className="w-16 h-16 rounded-2xl bg-white/80 flex items-center justify-center shadow-xs">
        <Icon className="w-8 h-8" />
      </div>
      <span className="text-xs font-medium opacity-80">{category}</span>
    </div>
  );
}

interface AvatarCircleProps {
  name: string;
  photoUrl?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'teal' | 'slate';
}

export function AvatarCircle({
  name,
  photoUrl,
  size = 'md',
  tone = 'teal',
}: AvatarCircleProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'SC';

  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9 text-xs'
      : size === 'md'
      ? 'w-11 h-11 text-sm'
      : size === 'lg'
      ? 'w-14 h-14 text-base'
      : 'w-24 h-24 text-2xl';

  const toneClass =
    tone === 'teal'
      ? 'bg-teal-700 text-white'
      : 'bg-slate-800 text-white';

  if (photoUrl && !imgFailed) {
    return (
      <img
        src={photoUrl}
        alt={name}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover border-2 border-white shadow-xs shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} ${toneClass} rounded-full font-bold flex items-center justify-center border-2 border-white shadow-xs shrink-0 select-none`}
      aria-label={name}
    >
      {initials}
    </div>
  );
}
