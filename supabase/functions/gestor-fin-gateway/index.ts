import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Mode = 'test' | 'live';
type Check = { ok: true; mode: Mode } | { ok: false; error: string };

async function checkPagarme(raw: string): Promise<Check> {
  const key = raw.trim();
  if (!/^sk_(test_)?[A-Za-z0-9]{8,}$/.test(key)) {
    return { ok: false, error: 'Informe a chave secreta do Pagar.me (começa com sk_). A chave pública (pk_) não serve.' };
  }
  const mode: Mode = key.startsWith('sk_test_') ? 'test' : 'live';
  const r = await fetch('https://api.pagar.me/core/v5/orders?page=1&size=1', {
    headers: { Authorization: 'Basic ' + btoa(key + ':'), Accept: 'application/json' },
  });
  if (r.status === 401 || r.status === 403) return { ok: false, error: 'Chave recusada pelo Pagar.me. Confira se copiou a chave secreta inteira.' };
  if (!r.ok) return { ok: false, error: `O Pagar.me respondeu ${r.status}. Tente de novo em instantes.` };
  return { ok: true, mode };
}

async function checkAsaas(raw: string): Promise<Check> {
  const key = raw.trim();
  if (!/^\$aact_\S{20,}$/.test(key)) {
    return { ok: false, error: 'Informe a chave de API do Asaas (começa com $aact_).' };
  }
  const sandbox = 'https://api-sandbox.asaas.com/v3';
  const prod = 'https://api.asaas.com/v3';
  const tries: [string, Mode][] = key.includes('_hmlg_')
    ? [[sandbox, 'test']]
    : key.includes('_prod_')
      ? [[prod, 'live']]
      : [[prod, 'live'], [sandbox, 'test']];
  for (const [base, mode] of tries) {
    const r = await fetch(`${base}/customers?limit=1`, {
      headers: { access_token: key, 'User-Agent': 'SLL-Hub', Accept: 'application/json' },
    });
    if (r.ok) return { ok: true, mode };
    if (r.status === 401 || r.status === 403) continue;
    return { ok: false, error: `O Asaas respondeu ${r.status}. Tente de novo em instantes.` };
  }
  return { ok: false, error: 'Chave recusada pelo Asaas. Confira se copiou a chave inteira e se ela não foi desativada.' };
}

const CHECKERS: Record<string, (key: string) => Promise<Check>> = {
  pagarme: checkPagarme,
  asaas: checkAsaas,
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { action, store_id, provider, secret } = await req.json();
    if (!store_id) return json({ error: 'Loja não informada.' }, 400);

    const url = Deno.env.get('SUPABASE_URL')!;
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: u } = await user.auth.getUser();
    if (!u?.user) return json({ error: 'Não autenticado.' }, 401);

    const { data: can, error: ce } = await user.rpc('gestor_fin_can', { p_store: store_id, p_action: 'editar' });
    if (ce || !can) return json({ error: 'Sem permissão para editar o financeiro.' }, 403);

    const check = CHECKERS[String(provider)];
    if (!check) return json({ error: 'Este gateway ainda não está disponível.' }, 400);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    if (action === 'clear_key') {
      const { error } = await admin.rpc('gestor_fin_secret_clear', { p_store: store_id, p_provider: provider });
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === 'save_key') {
      const key = String(secret || '').trim();
      const res = await check(key);
      if (!res.ok) return json({ error: res.error }, 400);
      const { error } = await admin.rpc('gestor_fin_secret_put', {
        p_store: store_id, p_provider: provider, p_secret: key, p_mode: res.mode,
      });
      if (error) throw error;
      return json({ ok: true, mode: res.mode });
    }

    return json({ error: 'Ação inválida.' }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});