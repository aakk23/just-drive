import type { WeatherMode } from '../weather/WeatherManager.ts';

interface IconProps {
  size?: number;
  className?: string;
}

export function PlayIcon({ size = 16, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true">
      <path d="M8 5.2v13.6L19 12 8 5.2Z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon({ size = 16, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true">
      <rect x="6.5" y="5" width="3.6" height="14" rx="1.1" fill="currentColor" />
      <rect x="13.9" y="5" width="3.6" height="14" rx="1.1" fill="currentColor" />
    </svg>
  );
}

export function SlidersIcon({ size = 15, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="15" cy="7" r="2" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="9" cy="12" r="2" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="17" cy="17" r="2" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function CloseIcon({ size = 15, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function ForestIcon({ size = 15, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M12 3.5 7 10.5h2.6L6 16h12l-3.6-5.5H17L12 3.5Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
      <path d="M12 16v4.5" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
}

export function MountainIcon({ size = 15, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M3 19 9.5 6.5l4.2 7.3 2.5-3.8L21 19H3Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
    </svg>
  );
}

export function ClearIcon({ size = 15, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M16.5 14.8a6 6 0 0 1-7.3-7.3 6.5 6.5 0 1 0 7.3 7.3Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
    </svg>
  );
}

export function FogIcon({ size = 15, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M4 9.5h16M6 13.5h12M8 17.5h8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function RainIcon({ size = 15, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M6.5 14h11a3.2 3.2 0 0 0 .3-6.4A5 5 0 0 0 8.3 6.5 3.8 3.8 0 0 0 6.5 14Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M9 17.5l-1.2 2.8M13 17.5l-1.2 2.8M17 17.5l-1.2 2.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function WeatherAutoIcon({ size = 15, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2.4 2.4" />
      <path d="M12 8v4l2.6 1.6" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function WeatherIcon({ mode, size = 15, className }: { mode: WeatherMode } & IconProps) {
  switch (mode) {
    case 'clear':
      return <ClearIcon size={size} className={className} />;
    case 'fog':
      return <FogIcon size={size} className={className} />;
    case 'rain':
    case 'rain_fog':
      return <RainIcon size={size} className={className} />;
    case 'dynamic':
    default:
      return <WeatherAutoIcon size={size} className={className} />;
  }
}

export function HeadlightsIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M13 6.5c-4.2 0-7.5 2.4-7.5 5.5s3.3 5.5 7.5 5.5V6.5Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
      <path d="M16 8.5l4-1M16 12h4.2M16 15.5l4 1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function SoundOnIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M5 9.5h3.5L13 5.8v12.4L8.5 14.5H5v-5Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
      <path d="M16 9a4.2 4.2 0 0 1 0 6M18.6 6.8a7.4 7.4 0 0 1 0 10.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function SoundOffIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M5 9.5h3.5L13 5.8v12.4L8.5 14.5H5v-5Z" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
      <path d="M16.5 9.5l4 5M20.5 9.5l-4 5" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
    </svg>
  );
}

export function BoostIcon({ size = 24, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true">
      <path d="M13.4 2.5 5.4 13.1h5.5l-1.6 8.4 8.7-10.7h-5.6l1-8.3Z" fill="currentColor" />
    </svg>
  );
}

export function ResetIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M5.2 12a6.8 6.8 0 1 1 2 4.8" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
      <path d="M4.8 13.5V17h3.5" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HomeIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M4 11.5 12 4.5l8 7V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-7.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function ChaseIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M4.5 15.5 6.6 10h10.8l2.1 5.5v3h-2.2v-1.5H6.7v1.5H4.5v-3Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <line x1="7.5" y1="13.5" x2="16.5" y2="13.5" stroke="#ff3126" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function CockpitIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4.5 10.5h5.5M14 10.5h5.5M12 14v6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function BrakePedalIcon({ size = 38, className }: IconProps) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <rect x="8" y="9" width="32" height="30" rx="6" stroke="currentColor" strokeWidth="2.1" />
      <line x1="15" y1="18" x2="33" y2="18" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="15" y1="24" x2="33" y2="24" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="15" y1="30" x2="33" y2="30" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function PenIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5Z" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GasPedalIcon({ size = 40, className }: IconProps) {
  return (
    <svg viewBox="0 0 48 64" width={size} height={Math.round(size * 1.33)} fill="none" className={className} aria-hidden="true">
      <rect x="10" y="6" width="28" height="52" rx="7" stroke="currentColor" strokeWidth="2.1" />
      <path d="M17 20l7-7 7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="17" y1="30" x2="31" y2="30" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
      <line x1="17" y1="38" x2="31" y2="38" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
      <line x1="17" y1="46" x2="31" y2="46" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
    </svg>
  );
}

export function TrophyIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

export function GaugeIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M12 14l4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M3.5 17a9 9 0 1 1 17 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function PodiumIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M9 21V8h6v13M3 21v-8h6v8M15 21v-5h6v5" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

export function UserIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="8" r="4" stroke="currentColor" strokeWidth="1.7" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function CheckIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M5 12l5 5L20 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LockIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

export function SparkIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

export function SyncIcon({ size = 13, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M20 12a8 8 0 0 0-14.3-4.9M4 12a8 8 0 0 0 14.3 4.9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M5.7 3.5v3.6h3.6M18.3 20.5v-3.6h-3.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function EyeIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7S2 12 2 12Z" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

export function ShieldIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" className={className} aria-hidden="true">
      <path d="M12 3l8 3v6c0 5-3.4 8.2-8 9-4.6-.8-8-4-8-9V6l8-3Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

export function GoogleIcon({ size = 14, className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" className={className} aria-hidden="true">
      <path d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.5a4.7 4.7 0 0 1-2 3.1v2.6h3.3c1.9-1.8 3-4.4 3-7.5Z" />
      <path d="M12 22c2.8 0 5.1-.9 6.8-2.3l-3.3-2.6c-.9.6-2.1 1-3.5 1-2.7 0-5-1.8-5.8-4.3H2.8v2.7A10 10 0 0 0 12 22Z" opacity="0.82" />
      <path d="M6.2 13.8a6 6 0 0 1 0-3.6V7.5H2.8a10 10 0 0 0 0 9l3.4-2.7Z" opacity="0.65" />
      <path d="M12 6c1.5 0 2.9.5 4 1.5l3-3A10 10 0 0 0 2.8 7.5l3.4 2.7C7 7.8 9.3 6 12 6Z" opacity="0.88" />
    </svg>
  );
}
