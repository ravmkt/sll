import { useState } from 'react';
import { Store } from 'lucide-react';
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
};

/** Segunda tentativa: logotipo em formato horizontal. */
const WORD: Record<string, string> = {
  yampi: 'yampi.png', nuvemshop: 'nuvemshop.png', shopify: 'shopify.png', woocommerce: 'woocommerce.png',
  tray: 'tray.png', vtex: 'vtex.png', bagy: 'bagy.png', cartpanda: 'cartpanda.png', irroba: 'irroba.png',
  lojaintegrada: 'lojaintegrada.png', tiktok: 'tiktok.png', instagram: 'instagram.png',
};

type Props = { channel: string; label?: string; kind?: string; size?: number; className?: string };

function Logo({ channel, label, kind, size = 28, className }: Props) {
  const srcs = [FAV[channel], WORD[channel]].filter((s): s is string => !!s).map((s) => BASE + s);
  const [i, setI] = useState(0);
  const box = { width: size, height: size };
  const base = 'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg';

  if (kind === 'physical' || channel.startsWith('pdv')) {
    return (
      <span style={box} className={cn(base, 'bg-[color:var(--sll-b-brand-soft)] text-[color:var(--sll-b-brand)]', className)}>
        <Store size={Math.round(size * 0.55)} />
      </span>
    );
  }
  if (i < srcs.length) {
    return (
      <img
        src={srcs[i]} alt={label ?? channel} style={box} loading="lazy"
        onError={() => setI((n) => n + 1)}
        className={cn(base, 'object-contain', className)}
      />
    );
  }
  return (
    <span style={{ ...box, fontSize: Math.round(size * 0.45) }}
      className={cn(base, 'bg-[color:var(--sll-b-brand-soft)] font-bold uppercase text-[color:var(--sll-b-brand)]', className)}>
      {(label ?? channel).trim().charAt(0) || '?'}
    </span>
  );
}

/** Logo do canal: icone fav -> logotipo -> letra. Loja fisica usa o icone de loja. */
export default function ChannelLogo(props: Props) {
  return <Logo key={props.channel} {...props} />;
}