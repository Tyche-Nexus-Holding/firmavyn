import type { SVGAttributes } from 'react';

export type LogoProps = SVGAttributes<SVGSVGElement>;

/**
 * Logo de Firmavyn (icono cuadrado).
 * Firmavyn es una aplicación de Nexovyn, marca comercial de Tyche Nexus Holding S.L.
 * El texto usa currentColor para adaptarse al modo claro y oscuro.
 */
export const BrandingLogoIcon = ({ ...props }: LogoProps) => {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -14 128 128" {...props}>
      <defs>
        <linearGradient id="fv-icon-g3" gradientUnits="userSpaceOnUse" x1="10" y1="10" x2="90" y2="90">
          <stop offset="0" stopColor="#00C8FF" />
          <stop offset=".5" stopColor="#1F6BFF" />
          <stop offset="1" stopColor="#6D3BF2" />
        </linearGradient>
        <linearGradient id="fv-icon-h3" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#6D3BF2" />
          <stop offset=".5" stopColor="#1F6BFF" />
          <stop offset="1" stopColor="#00C8FF" />
        </linearGradient>
        <linearGradient id="fv-icon-d3" gradientUnits="userSpaceOnUse" x1="10" y1="10" x2="90" y2="90">
          <stop offset="0" stopColor="#14307E" />
          <stop offset=".55" stopColor="#1F6BFF" />
          <stop offset="1" stopColor="#6D3BF2" />
        </linearGradient>
      </defs>
      <mask id="fv-icon-m3" maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">
        <rect x="-20" y="-20" width="140" height="140" fill="#fff" />
        <circle cx="50" cy="50" r="6.5" fill="#000" />
        <path d="M50 54 L50 90" stroke="#000" strokeWidth="4" strokeLinecap="round" />
      </mask>
      <g transform="rotate(30 50 50)" fill="url(#fv-icon-d3)">
        <path
          mask="url(#fv-icon-m3)"
          d="M50 97 C45 79 30 68 27 50 C25 38 32 30 37 24 L63 24 C68 30 75 38 73 50 C70 68 55 79 50 97 Z"
        />
        <rect x="36" y="5" width="28" height="13" rx="5" />
      </g>
    </svg>
  );
};
