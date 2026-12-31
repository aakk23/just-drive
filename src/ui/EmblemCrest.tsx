import type { ProfileEmblemId } from '../progress/cosmeticRewards.ts';
import { resolveEmblemId } from './emblemCrestUtils.ts';

interface EmblemCrestProps {
  emblemId: ProfileEmblemId | string | null | undefined;
  initial?: string;
  size?: number;
  paintHex?: string | null;
  className?: string;
}

/**
 * Distinct geometric SVG emblem crest frames so equipping an emblem
 * visibly transforms the driver's nameplate, Hub header, Rankings row,
 * and Start Menu pill.
 */
export function EmblemCrest({
  emblemId,
  initial = 'D',
  size = 44,
  paintHex = null,
  className,
}: EmblemCrestProps) {
  const id = resolveEmblemId(emblemId);
  const trimmed = (initial || 'D').trim();
  const ch = (trimmed.charAt(0) || 'D').toUpperCase();
  const tint = paintHex ? (
    <circle cx="32" cy="32" r="17" fill={paintHex} opacity="0.22" />
  ) : null;

  switch (id) {
    case 'bronze_ring':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={className ? `emblem-crest emblem-crest-bronze ${className}` : 'emblem-crest emblem-crest-bronze'}
          aria-hidden="true"
        >
          <circle cx="32" cy="32" r="24" fill="rgba(16,13,11,0.94)" stroke="#c98a5b" strokeWidth="2.6" />
          {tint}
          <circle
            cx="32"
            cy="32"
            r="20"
            fill="none"
            stroke="#e6b48a"
            strokeWidth="1.2"
            strokeDasharray="3 5"
            opacity="0.88"
          />
          <path d="M32 6v5M32 53v5M6 32h5M53 32h5" stroke="#e6b48a" strokeWidth="2.4" strokeLinecap="round" />
          <text
            x="32"
            y="38.5"
            textAnchor="middle"
            fill="#f3f1ed"
            fontSize="18"
            fontWeight="500"
            fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
          >
            {ch}
          </text>
        </svg>
      );

    case 'alloy_ring':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={className ? `emblem-crest emblem-crest-alloy ${className}` : 'emblem-crest emblem-crest-alloy'}
          aria-hidden="true"
        >
          <polygon
            points="32,4 56,18 56,46 32,60 8,46 8,18"
            fill="rgba(12,16,22,0.95)"
            stroke="#cbd5e1"
            strokeWidth="2.6"
          />
          <polygon
            points="32,10 50,21 50,43 32,54 14,43 14,21"
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="1"
            opacity="0.62"
          />
          {tint}
          <text
            x="32"
            y="38.5"
            textAnchor="middle"
            fill="#f8fafc"
            fontSize="18"
            fontWeight="600"
            fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
          >
            {ch}
          </text>
        </svg>
      );

    case 'amber_ring':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={className ? `emblem-crest emblem-crest-amber ${className}` : 'emblem-crest emblem-crest-amber'}
          aria-hidden="true"
        >
          <polygon
            points="32,3 61,32 32,61 3,32"
            fill="rgba(22,16,8,0.95)"
            stroke="#f0b44c"
            strokeWidth="2.5"
          />
          <polygon
            points="32,10 54,32 32,54 10,32"
            fill="none"
            stroke="#fde68a"
            strokeWidth="1.2"
            opacity="0.72"
          />
          {tint}
          <circle cx="32" cy="8" r="2.2" fill="#fde68a" />
          <circle cx="32" cy="56" r="2.2" fill="#fde68a" />
          <text
            x="32"
            y="38.5"
            textAnchor="middle"
            fill="#fef3c7"
            fontSize="18"
            fontWeight="600"
            fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
          >
            {ch}
          </text>
        </svg>
      );

    case 'horizon_bar':
      return (
        <svg
          width={Math.round(size * 1.25)}
          height={size}
          viewBox="0 0 80 64"
          className={className ? `emblem-crest emblem-crest-horizon ${className}` : 'emblem-crest emblem-crest-horizon'}
          aria-hidden="true"
        >
          <path d="M4 32h18M58 32h18" stroke="#ff3126" strokeWidth="3.6" strokeLinecap="round" />
          <path
            d="M10 24l14 4M70 24l-14 4M10 40l14-4M70 40l-14-4"
            stroke="#ff8a75"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity="0.86"
          />
          <polygon
            points="40,7 60,18 60,46 40,57 20,46 20,18"
            fill="rgba(26,7,9,0.96)"
            stroke="#ff3126"
            strokeWidth="2.5"
          />
          <line x1="25" y1="44" x2="55" y2="44" stroke="#ff8470" strokeWidth="2.4" strokeLinecap="round" />
          <text
            x="40"
            y="36.5"
            textAnchor="middle"
            fill="#ffffff"
            fontSize="18"
            fontWeight="600"
            fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
          >
            {ch}
          </text>
        </svg>
      );

    case 'phantom_halo':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={className ? `emblem-crest emblem-crest-phantom ${className}` : 'emblem-crest emblem-crest-phantom'}
          aria-hidden="true"
        >
          <circle
            cx="32"
            cy="32"
            r="27"
            fill="none"
            stroke="#a8d4ff"
            strokeWidth="1.2"
            strokeDasharray="10 6"
            opacity="0.82"
          />
          <circle cx="32" cy="32" r="21" fill="rgba(8,16,30,0.96)" stroke="#e0f2fe" strokeWidth="2.2" />
          <path d="M14 32a18 18 0 0 1 36 0" fill="none" stroke="#7dd3fc" strokeWidth="2.6" opacity="0.55" />
          <circle cx="32" cy="32" r="14" fill="none" stroke="#a8d4ff" strokeWidth="0.9" opacity="0.55" />
          <text
            x="32"
            y="38.5"
            textAnchor="middle"
            fill="#e0f2fe"
            fontSize="18"
            fontWeight="400"
            fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
          >
            {ch}
          </text>
        </svg>
      );

    case 'standard':
    default:
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          className={className ? `emblem-crest emblem-crest-standard ${className}` : 'emblem-crest emblem-crest-standard'}
          aria-hidden="true"
        >
          <circle cx="32" cy="32" r="23" fill="rgba(255,255,255,0.04)" stroke="rgba(243,241,237,0.34)" strokeWidth="1.8" />
          <text
            x="32"
            y="38.5"
            textAnchor="middle"
            fill="#f3f1ed"
            fontSize="18"
            fontWeight="300"
            fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
          >
            {ch}
          </text>
        </svg>
      );
  }
}
