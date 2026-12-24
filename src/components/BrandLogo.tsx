interface BrandLogoProps {
  size?: number;
  className?: string;
}

export function BrandLogo({ size = 36, className = '' }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Logo CV Kurnia Agung Sentosa"
    >
      <defs>
        <linearGradient id="kasGoldGradA" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FBBF24" />
          <stop offset="100%" stopColor="#C86A0F" />
        </linearGradient>
        <linearGradient id="kasGoldGradB" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#92400E" />
        </linearGradient>
      </defs>
      {/* Left tower */}
      <path d="M5 33V19L12 15.5V33H5Z" fill="url(#kasGoldGradB)" />
      {/* Center tall tower */}
      <path d="M13.5 33V8.5L21 5V33H13.5Z" fill="url(#kasGoldGradA)" />
      <path d="M21 5L25.5 8V33H21V5Z" fill="#B45309" />
      {/* Right mid tower */}
      <path d="M27 33V17L33 20V33H27Z" fill="url(#kasGoldGradB)" />
      {/* Base line */}
      <rect x="3" y="32.5" width="34" height="2.2" rx="1.1" fill="#F59E0B" />
    </svg>
  );
}
