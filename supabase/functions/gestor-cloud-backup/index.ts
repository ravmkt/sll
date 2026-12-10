import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

async function refreshGoogleAccessToken(refreshToken: string): Promise<string> {
  const clientId = (Deno.env.get('GOOGLE_CLIENT_ID') || '').trim();
  const clientSecret = (Deno.env.get('GOOGLE_CLIENT_SECRET') || '').trim();
  if (!clientId || !clientSecret) {
    throw new Error('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET não configurados no Supabase.');
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`Falha ao renovar token Google: ${data.error_description || data.error || res.status}`);
  }
  return String(data.access_token).trim();
}

async function findOrCreateGoogleDriveFolder(token: string, folderName: string): Promise<string | null> {
  const cleanName = folderName.replace(/^\/+|\/+$/g, '').trim();
  if (!cleanName) return null;

  const q = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and name='${cleanName.replace(/'/g, "\\'")}' and trashed=false`,
  );
  const searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (searchRes.ok) {
    const searchData = await searchRes.json();
    if (Array.isArray(searchData.files) && searchData.files[0]?.id) {
      return searchData.files[0].id;
    }
  }

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: cleanName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (createRes.ok) {
    const created = await createRes.json();
    return created?.id || null;
  }
  return null;
}

async function uploadToGoogleDriveResumable(
  token: string,
  fileName: string,
  content: string,
  folderId: string | null,
): Promise<void> {
  const metaObj: Record<string, unknown> = {
    name: fileName,
    mimeType: 'application/json',
  };
  if (folderId) metaObj.parents = [folderId];

  const initRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': 'application/json',
      },
      body: JSON.stringify(metaObj),
    },
  );

  if (!initRes.ok) {
    const errText = await initRes.text();
    throw new Error(`Google Drive recusou sessão de upload (${initRes.status}): ${errText.slice(0, 220)}`);
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive não retornou URL de sessão (Location) para upload.');
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: content,
  });

  if (!putRes.ok) {
    const errText = await putRes.text();
    throw new Error(`Falha ao gravar arquivo no Google Drive (${putRes.status}): ${errText.slice(0, 220)}`);
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const rawBody = await req.text();
    const body = rawBody ? JSON.parse(rawBody) : {};

        if (body.action === 'google_oauth_diag') {
      const sbUrl = Deno.env.get('SUPABASE_URL') || '';
      const sbKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
      const admin = createClient(sbUrl, sbKey);
      const { data: rows, error } = await admin
        .from('gestor_backup_settings')
        .select('store_id, updated_at, destinations');
      const summary = (rows || []).map((r: any) => {
        const gd = r.destinations?.google_drive || {};
        return {
          store_id: r.store_id,
          updated_at: r.updated_at,
          active: gd.active,
          email: gd.account_email || '',
          folder: gd.folder || '',
          has_access_token: Boolean(gd.access_token),
          access_prefix: gd.access_token ? String(gd.access_token).slice(0, 8) : '',
          has_refresh_token: Boolean(gd.refresh_token),
          refresh_prefix: gd.refresh_token ? String(gd.refresh_token).slice(0, 8) : '',
        };
      });
      return new Response(JSON.stringify({ ok: true, error: error?.message || null, stores: summary }, null, 2), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'google_oauth_config') {
      const clientId = (Deno.env.get('GOOGLE_CLIENT_ID') || '').trim();
      return new Response(JSON.stringify({ ok: true, client_id: clientId }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'google_oauth_exchange') {
      const clientId = (Deno.env.get('GOOGLE_CLIENT_ID') || '').trim();
      const clientSecret = (Deno.env.get('GOOGLE_CLIENT_SECRET') || '').trim();
      if (!clientId || !clientSecret) {
        throw new Error('Credenciais OAuth do Google não configuradas no Supabase.');
      }
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: body.code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: body.redirect_uri,
          grant_type: 'authorization_code',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.access_token) {
        throw new Error(data.error_description || data.error || 'Erro ao autorizar Google Drive.');
      }

      let email = '';
      try {
        const uRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${data.access_token}` },
        });
        if (uRes.ok) {
          const uData = await uRes.json();
          email = uData.email || '';
        }
      } catch { /* opcional */ }

      // Grava diretamente no Supabase usando SERVICE_ROLE_KEY para garantir persistência imediata
      if (body.store_id) {
        const sbUrl = Deno.env.get('SUPABASE_URL') || '';
        const sbKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
        if (sbUrl && sbKey) {
          const admin = createClient(sbUrl, sbKey);
          const { data: existing } = await admin
            .from('gestor_backup_settings')
            .select('*')
            .eq('store_id', body.store_id)
            .maybeSingle();

          const curDests = existing?.destinations || {};
          const curGd = curDests.google_drive || {};
          const nextDests = {
            ...curDests,
            google_drive: {
              ...curGd,
              active: true,
              folder: curGd.folder || 'SLL Hub Backups',
              access_token: data.access_token,
              refresh_token: data.refresh_token || (curGd.refresh_token && String(curGd.refresh_token).startsWith('1//') ? curGd.refresh_token : ''),
              account_email: email || curGd.account_email || '',
              updated_at: new Date().toISOString(),
            },
          };

          await admin.from('gestor_backup_settings').upsert(
            {
              store_id: body.store_id,
              enabled: existing?.enabled ?? false,
              frequency: existing?.frequency ?? 'semanal',
              weekday: existing?.weekday ?? 0,
              monthday: existing?.monthday ?? 1,
              schedule_time: existing?.schedule_time ?? '03:00',
              retention_count: existing?.retention_count ?? 10,
              included_modules: existing?.included_modules ?? {},
              destinations: nextDests,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'store_id' },
          );
        }
      }

      return new Response(
        JSON.stringify({
          ok: true,
          access_token: data.access_token,
          refresh_token: data.refresh_token || '',
          email,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const { provider, config, file_name, content, store_id } = body;
    if (!provider || !file_name || !content) {
      return new Response(
        JSON.stringify({ error: `Parâmetros obrigatórios ausentes (action=${body.action || 'vazio'}).` }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    // Busca configuração fresca direto do banco se store_id foi enviado
    let dbCfg = config || {};
    if (store_id) {
      const sbUrl = Deno.env.get('SUPABASE_URL') || '';
      const sbKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
      if (sbUrl && sbKey) {
        const admin = createClient(sbUrl, sbKey);
        const { data: row } = await admin
          .from('gestor_backup_settings')
          .select('destinations')
          .eq('store_id', store_id)
          .maybeSingle();
        if (row?.destinations?.[provider]) {
          dbCfg = { ...dbCfg, ...row.destinations[provider] };
        }
      }
    }

    const token = String(dbCfg?.access_token || '').trim();
    const refreshToken = String(dbCfg?.refresh_token || '').trim();
    const folder = String(dbCfg?.folder || '').trim();

    if (provider === 'google_drive') {
      let validToken = token;
      if (refreshToken) {
        validToken = await refreshGoogleAccessToken(refreshToken);
        // Persiste o access_token renovado (service role) para auditoria e diagnostico
        if (validToken && validToken !== token && store_id) {
          try {
            const sbUrl = Deno.env.get('SUPABASE_URL') || '';
            const sbKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
            if (sbUrl && sbKey) {
              const admin = createClient(sbUrl, sbKey);
              const { data: row } = await admin
                .from('gestor_backup_settings')
                .select('destinations')
                .eq('store_id', store_id)
                .maybeSingle();
              if (row?.destinations?.google_drive) {
                const nextDests = {
                  ...row.destinations,
                  google_drive: {
                    ...row.destinations.google_drive,
                    access_token: validToken,
                    updated_at: new Date().toISOString(),
                  },
                };
                await admin.from('gestor_backup_settings').update({ destinations: nextDests }).eq('store_id', store_id);
              }
            }
          } catch { /* persistencia do token renovado nunca bloqueia o upload */ }
        }
      }
      if (!validToken) {
        throw new Error('Conta Google Drive não conectada ou token ausente. Clique em "Reconectar / Trocar conta Google".');
      }

      const targetFolderName = folder || 'SLL Hub Backups';
      const folderId = await findOrCreateGoogleDriveFolder(validToken, targetFolderName);
      await uploadToGoogleDriveResumable(validToken, file_name, content, folderId);

      return new Response(
        JSON.stringify({ ok: true, message: `Salvo direto no Google Drive na pasta "${targetFolderName}"` }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    if (provider === 'dropbox') {
      if (!token) throw new Error('Access Token do Dropbox não informado.');
      const cleanFolder = folder ? (folder.startsWith('/') ? folder.replace(/\/$/, '') : `/${folder.replace(/\/$/, '')}`) : '/SLL Hub Backups';
      const dropboxPath = `${cleanFolder}/${file_name}`;

      const res = await fetch('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
          'Dropbox-API-Arg': JSON.stringify({ path: dropboxPath, mode: 'overwrite', autorename: true, mute: false }),
        },
        body: content,
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Dropbox recusou o envio (${res.status}): ${errText.slice(0, 180)}`);
      }
      return new Response(JSON.stringify({ ok: true, message: `Salvo no Dropbox em ${dropboxPath}` }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (provider === 'onedrive') {
      if (!token) throw new Error('Access Token do OneDrive não informado.');
      const cleanFolder = folder ? folder.replace(/^\/+|\/+$/g, '') : 'SLL Hub Backups';
      const url = `https://graph.microsoft.com/v1.0/me/drive/root:/${encodeURIComponent(cleanFolder)}/${encodeURIComponent(file_name)}:/content`;
      const res = await fetch(url, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: content,
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`OneDrive recusou o envio (${res.status}): ${errText.slice(0, 180)}`);
      }
      return new Response(JSON.stringify({ ok: true, message: `Salvo no OneDrive em /${cleanFolder}/${file_name}` }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (provider === 's3_custom') {
      const endpoint = String(dbCfg?.endpoint || '').trim();
      if (!endpoint) throw new Error('URL do Servidor / Webhook não informada.');
      const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Backup-Filename': file_name };
      if (token) headers['Authorization'] = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
      const res = await fetch(endpoint, { method: 'POST', headers, body: content });
      if (!res.ok) throw new Error(`Servidor próprio retornou erro HTTP ${res.status}`);
      return new Response(JSON.stringify({ ok: true, message: 'Backup enviado ao servidor próprio com sucesso!' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: `Provedor "${provider}" não suportado.` }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});


