interface BrandLogoProps {
  size?: number;
  className?: string;
}

export function BrandLogo({ size = 36, className = '' }: BrandLogoProps) {
  return (
    <div
      className={`inline-flex items-center justify-center bg-white rounded-lg p-1 shadow-sm ring-1 ring-white/15 shrink-0 ${className}`}
      style={{ height: size }}
    >
      <img
        src="/assets/aistudio/KAS_Logo_63ce2955.png"
        alt="Logo CV Kurnia Agung Sentosa"
        className="h-full w-auto aspect-[2502/1600] max-w-none object-contain select-none"
        draggable={false}
      />
    </div>
  );
}
