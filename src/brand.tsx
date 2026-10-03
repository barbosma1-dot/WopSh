// Identidade visual do WOP Sh (roxo #581c91 + marca branca)
import React from 'react';

export const BRAND_PURPLE = '#581c91';

/** Marca (pássaro no círculo) em quadrado roxo arredondado. */
export function BrandMark({
  size = 44,
  className = '',
  onClick
}: {
  size?: number;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      style={{ width: size, height: size, backgroundColor: BRAND_PURPLE }}
      className={`rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-200 shrink-0 ${className}`}
    >
      <img
        src="/brand/mark.webp"
        alt="WOP Sh"
        draggable={false}
        style={{ width: size * 0.7, height: size * 0.7, objectFit: 'contain' }}
      />
    </div>
  );
}

/** Logo completo (marca + "WOP Sh") em painel roxo, para telas de entrada. */
export function BrandLogo({ size = 168, className = '' }: { size?: number; className?: string }) {
  return (
    <div
      style={{ backgroundColor: BRAND_PURPLE, width: size, height: size }}
      className={`rounded-[2rem] flex items-center justify-center shadow-xl shadow-indigo-200 ${className}`}
    >
      <img
        src="/brand/logo-wop-sh.webp"
        alt="WOP Sh"
        draggable={false}
        style={{ height: size * 0.76, width: 'auto', objectFit: 'contain' }}
      />
    </div>
  );
}
