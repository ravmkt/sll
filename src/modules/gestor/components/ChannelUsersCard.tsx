import { useEffect, useMemo, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { showError, showSuccess } from '@/utils/toast';
import { sellerChannelsGet } from '../services/canaisVenda';
import { listTeam } from '../services/equipe';

type Props = {
  storeId: string | null;
  channel: string;
  /** Quem pode alterar (gestor_seller_channels_set exige permissao de edicao). */
  canEdit?: boolean;
  /** Chaves de todos os canais fisicos da loja (para calcular "todas as lojas"). */
  physicalChannels?: string[];
};
type Member = { id: string; name: string; role: string };
type Row = Member & { roleLabel: string; isOwner: boolean; editable: boolean; access: boolean; caption: string };
type Owner = { id: string | null; name: string | null };

const ROLE_LABEL: Record<string, string> = {
  owner: 'Dono', dono: 'Dono', admin: 'Administrador', gestor: 'Gestor', vendedor: 'Vendedor',
  financeiro: 'Financeiro', operador: 'Operador', contador: 'Contador',
};

function initials(n: string): string {
  const p = n.trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? '?') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
}

/**
 * Quem opera o canal.
 * Dono: sempre com acesso (travado). Demais funcoes: todas as lojas.
 * Vendedor: interruptor por canal. Lista vazia no banco = todas as lojas.
 */
export default function ChannelUsersCard({ storeId, channel, canEdit = false, physicalChannels = [] }: Props) {
  const [team, setTeam] = useState<Member[] | null>(null);
  const [map, setMap] = useState<Record<string, string[]>>({});
  const [owner, setOwner] = useState<Owner>({ id: null, name: null });
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!storeId) { setTeam(null); return; }
    setTeam(null);
    setErr(null);
    let alive = true;
    (async () => {
      try {
        const raw = (await listTeam(storeId)) as any[];
        const members: Member[] = raw
          .filter((m) => m.active !== false)
          .map((m) => ({
            id: String(m.user_id ?? m.id ?? ''),
            name: String(m.name ?? m.full_name ?? m.display_name ?? m.email ?? 'Usuário'),
            role: String(m.role ?? '').toLowerCase(),
          }));
        let chosen: Record<string, string[]> = {};
        try { chosen = await sellerChannelsGet(storeId); } catch { /* sem restricoes visiveis */ }
        let o: Owner = { id: null, name: null };
        try {
          const { data } = await (supabase as any)
            .from('stores').select('owner_user_id, manager_name, contact_name').eq('id', storeId).maybeSingle();
          if (data) o = { id: data.owner_user_id ?? null, name: data.manager_name || data.contact_name || null };
        } catch { /* sem dono identificado pela loja: usa o papel owner da equipe */ }
        if (alive) { setErr(null); setTeam(members); setMap(chosen); setOwner(o); }
      } catch (e) {
        if (alive) setErr((e as Error).message);
      }
    })();
    return () => { alive = false; };
  }, [storeId]);

  const rows = useMemo<Row[]>(() => {
    if (!team) return [];
    const list: Row[] = team.map((m) => {
      const isOwner = m.role === 'owner' || m.role === 'dono' || (!!owner.id && m.id === owner.id);
      const role = isOwner ? 'owner' : m.role;
      const chosen = map[m.id] ?? [];
      const restricted = role === 'vendedor' && chosen.length > 0;
      const access = isOwner || !restricted || chosen.includes(channel);
      return {
        ...m,
        role,
        roleLabel: ROLE_LABEL[role] ?? (role ? role.charAt(0).toUpperCase() + role.slice(1) : 'Membro'),
        isOwner,
        editable: canEdit && role === 'vendedor',
        access,
        caption: isOwner ? 'Acesso total' : !restricted ? 'Todas as lojas' : access ? 'Esta loja' : 'Sem acesso',
      };
    });
    if (owner.id && !list.some((r) => r.isOwner)) {
      list.unshift({
        id: owner.id, name: owner.name ?? 'Dono da loja', role: 'owner', roleLabel: 'Dono',
        isOwner: true, editable: false, access: true, caption: 'Acesso total',
      });
    }
    return list.sort((a, b) => Number(b.isOwner) - Number(a.isOwner));
  }, [team, map, owner, channel, canEdit]);

  const toggle = async (r: Row) => {
    if (!storeId || !r.editable || busyId) return;
    const cur = map[r.id] ?? [];
    const base = cur.length > 0 ? cur : physicalChannels; // sem restricao = todas as lojas
    const next = r.access ? base.filter((c) => c !== channel) : Array.from(new Set([...base, channel]));
    if (next.length === 0) {
      showError('O vendedor precisa de ao menos uma loja. Para tirar o acesso de vez, desative o usuário em Equipe.');
      return;
    }
    // todas liberadas = sem restricao (assim canais novos entram sozinhos)
    const payload = physicalChannels.length > 0 && physicalChannels.every((c) => next.includes(c)) ? [] : next;
    setBusyId(r.id);
    try {
      const { error } = await (supabase as any).rpc('gestor_seller_channels_set', {
        p_store: storeId, p_user: r.id, p_channels: payload,
      });
      if (error) throw new Error(error.message);
      setMap((m) => ({ ...m, [r.id]: payload }));
      showSuccess(r.access ? `${r.name} sem acesso a este canal.` : `${r.name} com acesso a este canal.`);
    } catch (e) {
      showError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  if (err) return <p className="text-xs text-[color:var(--sll-text-muted)]">{err}</p>;
  if (!team) return <div className="flex items-center justify-center gap-2 py-4 text-xs text-[color:var(--sll-text-muted)]"><Loader2 className="h-4 w-4 animate-spin text-[color:var(--sll-b-brand)]" /> Carregando...</div>;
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
            <p className="truncate text-xs text-[color:var(--sll-text-muted)]">{r.roleLabel}</p>
          </div>
          {(busyId === r.id || r.isOwner) && (
            <span title={r.caption} className="inline-flex shrink-0 text-[color:var(--sll-text-muted)]">
              {busyId === r.id ? <Loader2 size={14} className="animate-spin" /> : <Lock size={13} />}
            </span>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={r.access}
            aria-label={r.access ? 'Com acesso' : 'Sem acesso'}
            disabled={!r.editable || busyId !== null}
            title={r.isOwner ? 'O dono sempre tem acesso.' : !r.editable ? (canEdit ? 'Esta função acessa todas as lojas.' : 'Sem permissão para alterar.') : undefined}
            onClick={() => void toggle(r)}
            className={cn(
              'relative h-6 w-11 shrink-0 rounded-full transition disabled:cursor-not-allowed',
              r.access ? 'bg-[color:var(--sll-success)]' : 'bg-[color:var(--sll-text-muted)]',
              r.editable ? 'cursor-pointer' : 'opacity-60',
            )}
          >
            <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-[color:var(--sll-on-primary)] transition-all', r.access ? 'left-[22px]' : 'left-0.5')} />
          </button>
        </div>
      ))}
    </div>
  );
}