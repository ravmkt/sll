import { useState } from 'react';
import { cn } from '@/lib/utils';

const BASE = '/assets/platforms/';

/** Icone quadrado (fav-*). Alguns estao em .jfif. */
const FAV: Record<string, string> = {
  yampi: 'fav-yampi.png',
  nuvemshop: 'fav-nuvemshop.png',
  mercadolivre: 'fav-mercadolivre.png',
  tiktok: 'fav-tiktok.png',
  shopee: 'fav-shopee.png',
  amazon: 'fav-amazon.png',
  shopify: 'fav-shopify.png',
  woocommerce: 'fav-woo.jfif',
  tray: 'fav-tray.png',
  vtex: 'fav-vtext.png',
  bagy: 'fav-bagy.png',
  cartpanda: 'fav-cartpanda.png',
  irroba: 'fav-irroba.jfif',
  lojaintegrada: 'fav-lojaintegrada.jfif',
  instagram: 'fav-instagram.png',
  bling: 'erp-bling.png',
  legado: 'erp-bling.png',
};

/** Logotipo em formato horizontal. */
const WORD: Record<string, string> = {
  yampi: 'yampi.png',
  nuvemshop: 'nuvemshop.png',
  shopify: 'shopify.png',
  woocommerce: 'woocommerce.png',
  tray: 'tray.png',
  vtex: 'vtex.png',
  bagy: 'bagy.png',
  cartpanda: 'cartpanda.png',
  irroba: 'irroba.png',
  lojaintegrada: 'lojaintegrada.png',
  tiktok: 'tiktok.png',
  instagram: 'instagram.png',
  bling: 'erp-bling.png',
  legado: 'erp-bling.png',
};

type Props = {
  channel: string;
  label?: string;
  kind?: string;
  size?: number;
  variant?: 'icon' | 'wordmark';
  className?: string;
};

function Logo({ channel, label, kind, size = 28, variant = 'icon', className }: Props) {
  const isWordmark = variant === 'wordmark';
  const wordFile = WORD[channel];
  const favFile = FAV[channel];
  const displayLabel = label ?? channel;

  const closeFile = wordFile
    ? wordFile.replace(/\.[^.]+$/, '') + '-close.png'
    : undefined;

  const srcs = isWordmark
    ? [closeFile, wordFile, favFile].filter((s): s is string => !!s).map((s) => BASE + s)
    : [favFile, wordFile].filter((s): s is string => !!s).map((s) => BASE + s);

  const [i, setI] = useState(0);
  const currentSrc = srcs[i];
  const isShowingWord = isWordmark && currentSrc && ((closeFile && currentSrc.endsWith('/' + closeFile)) || (wordFile && currentSrc.endsWith('/' + wordFile)));

  const box = { width: size, height: size };
  const base = 'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg';

  if (kind === 'physical' || channel.startsWith('pdv')) {
    return (
      <span className={cn('inline-flex items-center gap-1.5', className)}>
        <img
          src="/assets/gestor-logo-ico.png"
          alt={displayLabel}
          style={box}
          loading="lazy"
          className={cn(base, 'object-contain')}
        />
        {isWordmark && (
          <span className="text-xs font-semibold text-[color:var(--sll-text-muted)]">{displayLabel}</span>
        )}
      </span>
    );
  }

  if (isShowingWord) {
    return (
      <img
        src={currentSrc}
        alt={displayLabel}
        title={displayLabel}
        loading="lazy"
        onError={() => setI((n) => n + 1)}
        style={{ height: size }}
        className={cn('w-auto max-w-[140px] shrink-0 object-contain object-left', className)}
      />
    );
  }

  if (i < srcs.length) {
    return (
      <span className={cn('inline-flex items-center gap-1.5', className)}>
        <img
          src={currentSrc}
          alt={displayLabel}
          style={box}
          loading="lazy"
          onError={() => setI((n) => n + 1)}
          className={cn(base, 'object-contain')}
        />
        {isWordmark && (
          <span className="text-xs font-semibold text-[color:var(--sll-text-muted)]">{displayLabel}</span>
        )}
      </span>
    );
  }

  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <span
        style={{ ...box, fontSize: Math.round(size * 0.45) }}
        className={cn(base, 'bg-[color:var(--sll-b-brand-soft)] font-bold uppercase text-[color:var(--sll-b-brand)]')}
      >
        {displayLabel.trim().charAt(0) || '?'}
      </span>
      {isWordmark && (
        <span className="text-xs font-semibold text-[color:var(--sll-text-muted)]">{displayLabel}</span>
      )}
    </span>
  );
}

/** Logo do canal: icon (quadrado) ou wordmark (horizontal, com fallback para icone + nome). */
export default function ChannelLogo(props: Props) {
  return <Logo key={`${props.channel}-${props.variant ?? 'icon'}`} {...props} />;
}




