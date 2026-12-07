import React from 'react';

interface SmilingBolillitoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  celebrating?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<SmilingBolillitoProps['size']>, string> = {
  xs: 'w-11 h-8',
  sm: 'w-14 h-10',
  md: 'w-24 h-16',
  lg: 'w-44 h-32',
};

/**
 * Ilustración animada de bolillito artesanal mexicano sonriendo.
 * Usa animaciones suaves solo con transform y respeta prefers-reduced-motion.
 */
export const SmilingBolillito: React.FC<SmilingBolillitoProps> = ({
  size = 'md',
  celebrating = false,
  className = '',
}) => {
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, '');

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${SIZE_CLASSES[size]} ${className}`}
      aria-hidden="true"
    >
      {celebrating && (
        <>
          <span className="absolute -top-2 left-2 text-[#D95D39] text-sm font-black animate-bounce motion-reduce:animate-none">
            ✦
          </span>
          <span
            className="absolute -top-3 right-3 text-amber-500 text-base font-black animate-bounce motion-reduce:animate-none"
            style={{ animationDelay: '180ms' }}
          >
            ✦
          </span>
          <span
            className="absolute bottom-1 -left-1 text-emerald-500 text-xs font-black animate-bounce motion-reduce:animate-none"
            style={{ animationDelay: '320ms' }}
          >
            ✦
          </span>
        </>
      )}

      <svg
        viewBox="0 0 180 120"
        className={`w-full h-full drop-shadow-sm ${
          celebrating
            ? 'animate-bounce motion-reduce:animate-none'
            : 'transition-transform duration-300 hover:-translate-y-0.5'
        }`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <radialGradient id={`bolilloCrust-${uid}`} cx="45%" cy="30%" r="72%">
            <stop offset="0%" stopColor="#FBE0A8" />
            <stop offset="45%" stopColor="#E6A14A" />
            <stop offset="82%" stopColor="#C46E24" />
            <stop offset="100%" stopColor="#9B4D14" />
          </radialGradient>
          <linearGradient id={`bolilloSlash-${uid}`} x1="25%" y1="15%" x2="75%" y2="55%">
            <stop offset="0%" stopColor="#FFF7E2" />
            <stop offset="60%" stopColor="#F7D594" />
            <stop offset="100%" stopColor="#DF9B46" />
          </linearGradient>
          <linearGradient id={`bolilloRim-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#B8601C" />
            <stop offset="50%" stopColor="#8C410F" />
            <stop offset="100%" stopColor="#B8601C" />
          </linearGradient>
        </defs>

        {/* Sombra suave en la base */}
        <ellipse cx="90" cy="108" rx="64" ry="8" fill="#5C3A21" fillOpacity="0.14" />

        {/* Cuerpo clásico de bolillo con puntas ligeramente ahusadas */}
        <path
          d="M16 64 C20 34, 52 16, 90 16 C128 16, 160 34, 164 64 C167 86, 144 102, 90 102 C36 102, 13 86, 16 64 Z"
          fill={`url(#bolilloCrust-${uid})`}
          stroke="#964912"
          strokeWidth="3.2"
        />

        {/* Piquitos clásicos de las puntas del bolillo */}
        <path
          d="M16 64 C10 61, 10 55, 18 52"
          stroke="#964912"
          strokeWidth="3"
          strokeLinecap="round"
          fill="#D27F32"
        />
        <path
          d="M164 64 C170 61, 170 55, 162 52"
          stroke="#964912"
          strokeWidth="3"
          strokeLinecap="round"
          fill="#D27F32"
        />

        {/* Greña / corte clásico del bolillo horneado */}
        <path
          d="M44 37 C64 23, 114 23, 136 37 C118 47, 64 47, 44 37 Z"
          fill={`url(#bolilloSlash-${uid})`}
          stroke={`url(#bolilloRim-${uid})`}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        {/* Brillo suave de harina artesanal en la greña */}
        <path
          d="M58 35 C74 28, 106 28, 122 35"
          stroke="#FFFDF7"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeOpacity="0.85"
        />

        {/* Toques sutiles de harina / corteza horneada */}
        <circle cx="38" cy="54" r="2.2" fill="#FFF7E6" fillOpacity="0.6" />
        <circle cx="143" cy="52" r="2" fill="#FFF7E6" fillOpacity="0.55" />
        <circle cx="132" cy="46" r="1.4" fill="#FFF7E6" fillOpacity="0.5" />

        {/* Mejillas sonrojadas */}
        <ellipse cx="56" cy="73" rx="9" ry="5.5" fill="#FB7185" fillOpacity="0.45" />
        <ellipse cx="124" cy="73" rx="9" ry="5.5" fill="#FB7185" fillOpacity="0.45" />

        {/* Ojitos felices curvados (^ ^) */}
        <path
          d="M62 65 Q69 56 76 65"
          stroke="#3E2212"
          strokeWidth="4.4"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M104 65 Q111 56 118 65"
          stroke="#3E2212"
          strokeWidth="4.4"
          strokeLinecap="round"
          fill="none"
        />

        {/* Sonrisa alegre con lengüita */}
        <path
          d="M78 72 Q90 89 102 72 Z"
          fill="#5A2118"
          stroke="#3E2212"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path
          d="M84 79 Q90 86 96 79 Q90 77 84 79 Z"
          fill="#FB7185"
        />
      </svg>
    </div>
  );
};
