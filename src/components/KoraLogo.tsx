import { useId } from 'react';

interface KoraLogoProps {
  size?: number;
  className?: string;
}

/**
 * Emblème KORA : monogramme architectural « K » sculpté dans un cadre d'objectif cinéma
 * (Obsidienne #131214, Ivoire #F4EFE6 et Vermillon Cinéma #FF5533).
 */
export function KoraLogo({ size = 34, className = '' }: KoraLogoProps) {
  const uid = useId();
  const beamId = `kora-beam-${uid}`;
  const frameId = `kora-frame-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={beamId} x1="22" y1="12" x2="54" y2="52" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF7A45" />
          <stop offset="55%" stopColor="#FF5533" />
          <stop offset="100%" stopColor="#D9381E" />
        </linearGradient>
        <linearGradient id={frameId} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#262329" />
          <stop offset="100%" stopColor="#121114" />
        </linearGradient>
      </defs>

      {/* Architectural cinema gate housing */}
      <rect
        x="3"
        y="3"
        width="58"
        height="58"
        rx="14"
        fill={`url(#${frameId})`}
        stroke="rgba(244, 239, 230, 0.16)"
        strokeWidth="2"
      />

      {/* Precision projection corner marks */}
      <path d="M10 15V10H15" stroke="rgba(244, 239, 230, 0.28)" strokeWidth="2" strokeLinecap="square" />
      <path d="M54 49V54H49" stroke="rgba(255, 85, 51, 0.5)" strokeWidth="2" strokeLinecap="square" />

      {/* Sculpted Ivory vertical pillar */}
      <path d="M17 15H25.5V49H17V15Z" fill="#F4EFE6" />

      {/* Vermilion angular aperture chevrons forming the K */}
      <path d="M47.5 15L32.2 32L47.5 49H36.8L22.5 32L36.8 15H47.5Z" fill={`url(#${beamId})`} />

      {/* Amber lens focal point */}
      <circle cx="46" cy="17.5" r="3" fill="#F5A623" />
    </svg>
  );
}
