interface KoraLogoProps {
  size?: number;
  className?: string;
}

/**
 * Emblème KORA : triangle de lecture cinématographique avec flèche de téléchargement
 * intégrée dans un dégradé bleu-sarcelle vers vert menthe (#1B7FFF -> #14E3A2).
 */
export function KoraLogo({ size = 34, className = '' }: KoraLogoProps) {
  const gradId = `kora-logo-grad-${size}`;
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
        <linearGradient id={gradId} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1B7FFF" />
          <stop offset="48%" stopColor="#12D6B8" />
          <stop offset="100%" stopColor="#3DF59E" />
        </linearGradient>
      </defs>

      {/* Play triangle silhouette with smooth rounded corners */}
      <path
        d="M15 11.8C15 8.5 18.6 6.4 21.5 8.1L54.2 26.8C57.1 28.5 57.1 32.7 54.2 34.4L21.5 53.1C18.6 54.8 15 52.7 15 49.4V11.8Z"
        fill={`url(#${gradId})`}
      />

      {/* Filmstrip notches along left spine */}
      <rect x="7" y="13" width="4.5" height="6" rx="1.5" fill="#1B7FFF" opacity="0.85" />
      <rect x="7" y="23" width="4.5" height="6" rx="1.5" fill="#15B4D8" opacity="0.9" />
      <rect x="7" y="33" width="4.5" height="6" rx="1.5" fill="#12D6B8" opacity="0.9" />
      <rect x="7" y="43" width="4.5" height="6" rx="1.5" fill="#14E3A2" opacity="0.95" />

      {/* Crisp downward download arrow carved inside the play triangle */}
      <path
        d="M31.5 21.5V34.2M31.5 34.2L26.2 28.9M31.5 34.2L36.8 28.9M24.5 39H38.5"
        stroke="#090A0D"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
