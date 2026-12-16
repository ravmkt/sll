import { useState } from 'react';
import { cn } from '@/lib/utils';
import { CHANNEL_META } from '../services/canais';
import type { ChannelKey } from '../services/canais';

type FaviconEntry = {
  src: string;
  domain?: string;
  label: string;
  color: string;
  letter: string;
};

const FAVICONS: Record<string, FaviconEntry> = {
  yampi: { src: '/assets/platforms/fav-yampi.png', domain: 'yampi.com.br', label: 'Yampi', color: '#7c3aed', letter: 'Y' },
  mercado_livre: { src: '/assets/platforms/fav-mercadolivre.png', domain: 'mercadolivre.com.br', label: 'Mercado Livre', color: '#f5c400', letter: 'M' },
  tiktok: { src: '/assets/platforms/fav-tiktok.png', domain: 'tiktok.com', label: 'TikTok Shopping', color: '#111827', letter: 'T' },
  instagram: { src: '/assets/platforms/fav-instagram.png', domain: 'instagram.com', label: 'Instagram', color: '#e1306c', letter: 'I' },
  shopee: { src: '/assets/platforms/fav-shopee.png', domain: 'shopee.com.br', label: 'Shopee', color: '#ee4d2d', letter: 'S' },
  nuvemshop: { src: '/assets/platforms/fav-nuvemshop.png', domain: 'nuvemshop.com.br', label: 'Nuvemshop', color: '#2b59c3', letter: 'N' },
  shopify: { src: '/assets/platforms/fav-shopify.png', domain: 'shopify.com', label: 'Shopify', color: '#5e8e3e', letter: 'S' },
  amazon: { src: '/assets/platforms/fav-amazon.png', domain: 'amazon.com.br', label: 'Amazon', color: '#ff9900', letter: 'A' },
  bagy: { src: '/assets/platforms/fav-bagy.png', domain: 'bagy.com.br', label: 'Bagy', color: '#ec4899', letter: 'B' },
  cartpanda: { src: '/assets/platforms/fav-cartpanda.png', domain: 'cartpanda.com', label: 'Cartpanda', color: '#16a34a', letter: 'C' },
  tray: { src: '/assets/platforms/fav-tray.png', domain: 'tray.com.br', label: 'Tray', color: '#0284c7', letter: 'T' },
  vtex: { src: '/assets/platforms/fav-vtex.png', domain: 'vtex.com', label: 'VTEX', color: '#f71963', letter: 'V' },
  woocommerce: { src: '/assets/platforms/fav-woocommerce.png', domain: 'woocommerce.com', label: 'WooCommerce', color: '#7f54b3', letter: 'W' },
  lojaintegrada: { src: '/assets/platforms/fav-lojaintegrada.png', domain: 'lojaintegrada.com.br', label: 'Loja Integrada', color: '#0d9488', letter: 'L' },
  irroba: { src: '/assets/platforms/fav-irroba.png', domain: 'irroba.com.br', label: 'Irroba', color: '#2563eb', letter: 'I' },
  bling: { src: '/assets/platforms/fav-bling.png', domain: 'bling.com.br', label: 'Bling', color: '#16a34a', letter: 'B' },
  olist: { src: '/assets/platforms/fav-olist.png', domain: 'olist.com', label: 'Olist', color: '#2563eb', letter: 'O' },
  pdv: { src: '/assets/platforms/fav-pdv.png', label: 'PDV (Loja física)', color: '#0094eb', letter: 'P' },
  sll: { src: '/assets/sll-hub-logo-favico.png', label: 'SLL Hub', color: '#0094eb', letter: 'S' },
};

const ALIASES: Record<string, string> = {
  mercadolivre: 'mercado_livre',
  'mercado livre': 'mercado_livre',
  ml: 'mercado_livre',
  tiktokshop: 'tiktok',
  tiktok_shop: 'tiktok',
  'tiktok shop': 'tiktok',
  'tiktok shopping': 'tiktok',
  woo: 'woocommerce',
  loja_integrada: 'lojaintegrada',
  'loja integrada': 'lojaintegrada',
  tiendanube: 'nuvemshop',
  bling_erp: 'bling',
  olist_tiny: 'olist',
  tiny: 'olist',
  balcao: 'pdv',
  manual: 'pdv',
};

export function resolveChannelKey(raw: string | null | undefined): string | null {
  const clean = String(raw ?? '').trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'pdv' || clean.startsWith('pdv-') || clean.startsWith('pdv ')) return 'pdv';
  if (clean.startsWith('yampi')) return 'yampi';
  if (clean.startsWith('bling')) return 'bling';
  if (clean.startsWith('olist')) return 'olist';
  const mapped = ALIASES[clean] ?? clean.replace(/[\s-]+/g, '_');
  if (mapped in FAVICONS) return mapped;
  const compact = mapped.replace(/_/g, '');
  if (compact in FAVICONS) return compact;
  return null;
}

export function normChannel(c: string): ChannelKey | null {
  const k = resolveChannelKey(c);
  return k && k in CHANNEL_META ? (k as ChannelKey) : null;
}

type Props = {
  channel: string;
  labelOverride?: string;
  pending?: boolean;
  size?: number;
  className?: string;
};

export default function ChannelFavicon({ channel, labelOverride, pending, size = 20, className }: Props) {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const key = resolveChannelKey(channel) ?? channel.trim().toLowerCase();
  const entry = FAVICONS[key] ?? {
    src: '',
    label: labelOverride || channel || 'Canal',
    color: '#64748b',
    letter: (channel || '?').trim().charAt(0).toUpperCase() || '?',
  };
  const label = labelOverride || entry.label;
  const title = pending ? `${label} (aguardando publicação)` : label;

  const currentSrc =
    step === 0
      ? entry.src
      : step === 1 && entry.domain
        ? `https://www.google.com/s2/favicons?domain=${entry.domain}&sz=64`
        : '';

  if (!currentSrc) {
    return (
      <span
        title={title}
        style={{ backgroundColor: entry.color, width: size, height: size }}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded text-[10px] font-extrabold text-white',
          pending && 'opacity-40',
          className,
        )}
      >
        {entry.letter}
      </span>
    );
  }

  return (
    <img
      src={currentSrc}
      alt={label}
      title={title}
      width={size}
      height={size}
      onError={() => setStep((s) => (s === 0 && entry.domain ? 1 : 2))}
      className={cn('inline-block shrink-0 rounded object-contain', pending && 'opacity-40 grayscale', className)}
    />
  );
}
