import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { sellerChannelsGet } from '../services/canaisVenda';
import { listTeam } from '../services/equipe';

type Props = { storeId: string | null; channel: string };
type Row = { id: string; name: string; role: string; access: boolean; caption: string };

const ROLE_LABEL: Record<string, string> = {
  owner: 'Dono', dono: 'Dono', admin: 'Administrador', gestor: 'Gestor', vendedor: 'Vendedor',
  financeiro: 'Financeiro', operador: 'Operador',
};

function initials(n: string): string {
  const p = n.trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? '?') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}

/** Quem opera o canal. Dono/admin/demais papeis: todas as lojas. Vendedor: lojas liberadas (ou todas, sem restricao). */
export default function ChannelUsersCard({ storeId, channel }: Props) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!storeId) return;
    let alive = true;
    (async () => {
      try {
        const team = (await listTeam(storeId)) as any[];
        let map: Record<string, string[]> = {};
        try { map = await sellerChannelsGet(storeId); } catch { /* sem restricoes visiveis */ }
        const out: Row[] = team
          .filter((m) => m.active !== false)
          .map((m) => {
            const role = String(m.role ?? '').toLowerCase();
            const id = String(m.user_id ?? m.id ?? '');
            const list = map[id] ?? [];
            const restricted = role === 'vendedor' && list.length > 0;
            const access = !restricted || list.includes(channel);
            return {
              id,
              name: String(m.name ?? m.full_name ?? m.display_name ?? m.email ?? 'Usuário'),
              role: ROLE_LABEL[role] ?? (role ? role.charAt(0).toUpperCase() + role.slice(1) : 'Membro'),
              access,
              caption: !restricted ? 'Todas as lojas' : access ? 'Esta loja' : 'Sem acesso',
            };
          });
        if (alive) { setErr(null); setRows(out); }
      } catch (e) {
        if (alive) setErr((e as Error).message);
      }
    })();
    return () => { alive = false; };
  }, [storeId, channel]);

  if (err) return <p className="text-xs text-[color:var(--sll-text-muted)]">{err}</p>;
  if (!rows) return <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-[color:var(--sll-b-brand)]" /></div>;
  if (rows.length === 0) return <p className="text-xs text-[color:var(--sll-text-muted)]">Nenhum usuário na equipe.</p>;

  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.id} className="flex items-center gap-3 rounded-xl border border-[color:var(--sll-border)] px-3 py-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[color:var(--sll-b-brand-soft)] text-xs font-bold text-[color:var(--sll-b-brand)]">
            {initials(r.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-[color:var(--sll-text)]">{r.name}</p>
            <p className="truncate text-xs text-[color:var(--sll-text-muted)]">{r.role}</p>
          </div>
          <span className="shrink-0 text-[11px] text-[color:var(--sll-text-muted)]">{r.caption}</span>
          <span
            role="img"
            aria-label={r.access ? 'Com acesso' : 'Sem acesso'}
            className={cn('relative h-6 w-11 shrink-0 rounded-full', r.access ? 'bg-[color:var(--sll-success)]' : 'bg-[color:var(--sll-text-muted)]')}
          >
            <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-[color:var(--sll-on-primary)] transition-all', r.access ? 'left-[22px]' : 'left-0.5')} />
          </span>
        </div>
      ))}
    </div>
  );
}