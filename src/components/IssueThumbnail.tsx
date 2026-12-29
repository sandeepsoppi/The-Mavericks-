import { useState } from 'react';
import {
  Accessibility,
  Armchair,
  Droplets,
  Hammer,
  Lightbulb,
  ShieldAlert,
  Sparkles,
  Thermometer,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';

interface IssueThumbnailProps {
  src: string;
  alt: string;
  category: string;
  location?: string;
  className?: string;
  eager?: boolean;
}

function getCategoryIcon(category: string) {
  switch (category) {
    case 'Plumbing':
      return Droplets;
    case 'Electrical':
      return Zap;
    case 'Lighting':
      return Lightbulb;
    case 'Safety':
      return ShieldAlert;
    case 'HVAC':
      return Thermometer;
    case 'Cleaning':
      return Sparkles;
    case 'Furniture':
      return Armchair;
    case 'Accessibility':
      return Accessibility;
    case 'IT / Network':
      return Wifi;
    case 'Grounds':
      return Hammer;
    default:
      return Wrench;
  }
}

export function IssueThumbnail({
  src,
  alt,
  category,
  location,
  className = '',
  eager = false,
}: IssueThumbnailProps) {
  const [failed, setFailed] = useState(false);
  const Icon = getCategoryIcon(category);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#EEF1F4] text-[#334155] p-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Icon className="w-7 h-7 stroke-[1.75] text-[#475569] mb-2" aria-hidden="true" />
        <span className="text-xs font-medium text-[#334155]">{category}</span>
        {location ? (
          <span className="text-[11px] text-[#64748B] mt-0.5 line-clamp-1">{location}</span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-[#EEF1F4] ${className}`}
    />
  );
}
