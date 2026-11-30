begin;

create table if not exists public.melhorenvio_connections (
  store_id uuid primary key references public.stores(id) on delete cascade,
  env text not null check (env in ('sandbox', 'production')),
  status text not null default 'active' check (status in ('active', 'expired', 'revoked')),
  token_expires_at timestamptz,
  refresh_expires_at timestamptz,
  connected_by uuid,
  connected_at timestamptz not null default now(),
  last_refresh_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

create table if not exists public.melhorenvio_tokens (
  store_id uuid primary key references public.melhorenvio_connections(store_id) on delete cascade,
  access_token text not null,
  refresh_token text,
  updated_at timestamptz not null default now()
);

alter table public.melhorenvio_connections enable row level security;
alter table public.melhorenvio_tokens enable row level security;

-- tokens: so o service_role (Edge Functions) enxerga
revoke all on public.melhorenvio_tokens from anon, authenticated;
revoke all on public.melhorenvio_connections from anon, authenticated;
grant select on public.melhorenvio_connections to authenticated;

drop policy if exists melhorenvio_conn_select on public.melhorenvio_connections;
create policy melhorenvio_conn_select on public.melhorenvio_connections
  for select to authenticated
  using (
    public.is_superadmin()
    or exists (select 1 from public.stores s where s.id = melhorenvio_connections.store_id and s.owner_user_id = auth.uid())
  );

create index if not exists melhorenvio_conn_refresh_idx
  on public.melhorenvio_connections (token_expires_at) where status = 'active';

create or replace function public.gestor_melhorenvio_disconnect(p_store uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (
    public.is_superadmin()
    or exists (select 1 from public.stores s where s.id = p_store and s.owner_user_id = auth.uid())
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  delete from public.melhorenvio_tokens where store_id = p_store;
  update public.melhorenvio_connections
     set status = 'revoked', token_expires_at = null, refresh_expires_at = null, updated_at = now()
   where store_id = p_store;
end $$;

revoke all on function public.gestor_melhorenvio_disconnect(uuid) from public, anon;
grant execute on function public.gestor_melhorenvio_disconnect(uuid) to authenticated;

commit;