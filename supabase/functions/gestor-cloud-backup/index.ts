import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function adminClient() {
  const sbUrl = Deno.env.get('SUPABASE_URL') || '';
  const sbKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!sbUrl || !sbKey) return null;
  return createClient(sbUrl, sbKey);
}

async function persistDestinationTokens(storeId: string, destKey: string, patch: Record<string, unknown>) {
  const admin = adminClient();
  if (!admin || !storeId) return;
  const { data: row } = await admin
    .from('gestor_backup_settings')
    .select('destinations')
    .eq('store_id', storeId)
    .maybeSingle();
  const dests = (row?.destinations || {}) as Record<string, any>;
  const cur = dests[destKey] || {};
  const nextDests = {
    ...dests,
    [destKey]: { ...cur, ...patch, updated_at: new Date().toISOString() },
  };
  await admin
    .from('gestor_backup_settings')
    .upsert({ store_id: storeId, destinations: nextDests, updated_at: new Date().toISOString() }, { onConflict: 'store_id' });
}

async function tokenPost(url: string, params: URLSearchParams): Promise<any> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params,
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`Falha na autenticacao (${res.status}): ${data.error_description || data.error || 'erro desconhecido'}`);
  }
  return data;
}

async function refreshGoogleAccessToken(refreshToken: string): Promise<string> {
  const clientId = (Deno.env.get('GOOGLE_CLIENT_ID') || '').trim();
  const clientSecret = (Deno.env.get('GOOGLE_CLIENT_SECRET') || '').trim();
  if (!clientId || !clientSecret) throw new Error('GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET nao configurados no Supabase.');
  const data = await tokenPost('https://oauth2.googleapis.com/token', new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  }));
  return String(data.access_token).trim();
}

async function refreshDropboxAccessToken(refreshToken: string): Promise<string> {
  const clientId = (Deno.env.get('DROPBOX_CLIENT_ID') || '').trim();
  const clientSecret = (Deno.env.get('DROPBOX_CLIENT_SECRET') || '').trim();
  if (!clientId || !clientSecret) throw new Error('DROPBOX_CLIENT_ID / DROPBOX_CLIENT_SECRET nao configurados no Supabase.');
  const data = await tokenPost('https://api.dropboxapi.com/oauth2/token', new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
  }));
  return String(data.access_token).trim();
}

async function refreshMicrosoftAccessToken(refreshToken: string): Promise<{ accessToken: string; refreshToken: string }> {
  const clientId = (Deno.env.get('MS_CLIENT_ID') || '').trim();
  const clientSecret = (Deno.env.get('MS_CLIENT_SECRET') || '').trim();
  if (!clientId || !clientSecret) throw new Error('MS_CLIENT_ID / MS_CLIENT_SECRET nao configurados no Supabase.');
  const data = await tokenPost('https://login.microsoftonline.com/common/oauth2/v2.0/token', new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    scope: 'Files.ReadWrite offline_access',
  }));
  return { accessToken: String(data.access_token).trim(), refreshToken: String(data.refresh_token || refreshToken) };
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
    if (Array.isArray(searchData.files) && searchData.files[0]?.id) return searchData.files[0].id;
  }
  const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: cleanName, mimeType: 'application/vnd.google-apps.folder' }),
  });
  if (createRes.ok) return (await createRes.json())?.id || null;
  return null;
}

async function uploadToGoogleDriveResumable(token: string, fileName: string, content: string, folderId: string | null): Promise<void> {
  const metaObj: Record<string, unknown> = { name: fileName, mimeType: 'application/json' };
  if (folderId) metaObj.parents = [folderId];
  const initRes = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'application/json',
    },
    body: JSON.stringify(metaObj),
  });
  if (!initRes.ok) {
    const errText = await initRes.text();
    throw new Error(`Google Drive recusou sessao de upload (${initRes.status}): ${errText.slice(0, 220)}`);
  }
  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) throw new Error('Google Drive nao retornou URL de sessao (Location) para upload.');
  const putRes = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: content });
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
    const store_id: string = body.store_id || '';

    if (body.action === 'google_oauth_diag') {
      const admin = adminClient();
      const { data: rows, error } = await admin!
        .from('gestor_backup_settings')
        .select('store_id, updated_at, destinations');
      const summary = (rows || []).map((r: any) => {
        const gd = r.destinations?.google_drive || {};
        const db = r.destinations?.dropbox || {};
        const od = r.destinations?.onedrive || {};
        return {
          store_id: r.store_id,
          updated_at: r.updated_at,
          gd_email: gd.account_email || '', gd_at: gd.access_token ? String(gd.access_token).slice(0, 5) : '', gd_rt: Boolean(gd.refresh_token),
          db_email: db.account_email || '', db_at: db.access_token ? String(db.access_token).slice(0, 5) : '', db_rt: Boolean(db.refresh_token),
          od_email: od.account_email || '', od_at: od.access_token ? String(od.access_token).slice(0, 5) : '', od_rt: Boolean(od.refresh_token),
        };
      });
      return new Response(JSON.stringify({ ok: true, error: error?.message || null, stores: summary }, null, 2), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'google_oauth_config' || body.action === 'dropbox_oauth_config' || body.action === 'onedrive_oauth_config') {
      const envKey = body.action === 'google_oauth_config' ? 'GOOGLE_CLIENT_ID' : body.action === 'dropbox_oauth_config' ? 'DROPBOX_CLIENT_ID' : 'MS_CLIENT_ID';
      return new Response(JSON.stringify({ ok: true, client_id: (Deno.env.get(envKey) || '').trim() }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'google_oauth_exchange') {
      const clientId = (Deno.env.get('GOOGLE_CLIENT_ID') || '').trim();
      const clientSecret = (Deno.env.get('GOOGLE_CLIENT_SECRET') || '').trim();
      if (!clientId || !clientSecret) throw new Error('Credenciais OAuth do Google nao configuradas no Supabase.');
      const data = await tokenPost('https://oauth2.googleapis.com/token', new URLSearchParams({
        code: body.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: body.redirect_uri,
        grant_type: 'authorization_code',
      }));
      let email = '';
      try {
        const uRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${data.access_token}` },
        });
        if (uRes.ok) email = (await uRes.json())?.email || '';
      } catch { /* opcional */ }
      await persistDestinationTokens(store_id, 'google_drive', {
        active: true,
        access_token: data.access_token,
        refresh_token: data.refresh_token || '',
        account_email: email,
      });
      return new Response(JSON.stringify({ ok: true, access_token: data.access_token, refresh_token: data.refresh_token || '', email }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'dropbox_oauth_exchange') {
      const clientId = (Deno.env.get('DROPBOX_CLIENT_ID') || '').trim();
      const clientSecret = (Deno.env.get('DROPBOX_CLIENT_SECRET') || '').trim();
      if (!clientId || !clientSecret) throw new Error('Credenciais OAuth do Dropbox nao configuradas no Supabase.');
      const data = await tokenPost('https://api.dropboxapi.com/oauth2/token', new URLSearchParams({
        code: body.code,
        grant_type: 'authorization_code',
        redirect_uri: body.redirect_uri,
        client_id: clientId,
        client_secret: clientSecret,
      }));
      let email = '';
      try {
        const uRes = await fetch('https://api.dropboxapi.com/2/users/get_current_account', {
          method: 'POST',
          headers: { Authorization: `Bearer ${data.access_token}` },
        });
        if (uRes.ok) email = (await uRes.json())?.email || '';
      } catch { /* opcional */ }
      await persistDestinationTokens(store_id, 'dropbox', {
        active: true,
        access_token: data.access_token,
        refresh_token: data.refresh_token || '',
        account_email: email,
      });
      return new Response(JSON.stringify({ ok: true, access_token: data.access_token, refresh_token: data.refresh_token || '', email }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (body.action === 'onedrive_oauth_exchange') {
      const clientId = (Deno.env.get('MS_CLIENT_ID') || '').trim();
      const clientSecret = (Deno.env.get('MS_CLIENT_SECRET') || '').trim();
      if (!clientId || !clientSecret) throw new Error('Credenciais OAuth da Microsoft nao configuradas no Supabase.');
      const data = await tokenPost('https://login.microsoftonline.com/common/oauth2/v2.0/token', new URLSearchParams({
        code: body.code,
        grant_type: 'authorization_code',
        redirect_uri: body.redirect_uri,
        client_id: clientId,
        client_secret: clientSecret,
        scope: 'Files.ReadWrite offline_access user.read',
      }));
      let email = '';
      try {
        const uRes = await fetch('https://graph.microsoft.com/v1.0/me', {
          headers: { Authorization: `Bearer ${data.access_token}` },
        });
        if (uRes.ok) {
          const u = await uRes.json();
          email = u.mail || u.userPrincipalName || '';
        }
      } catch { /* opcional */ }
      await persistDestinationTokens(store_id, 'onedrive', {
        active: true,
        access_token: data.access_token,
        refresh_token: data.refresh_token || '',
        account_email: email,
      });
      return new Response(JSON.stringify({ ok: true, access_token: data.access_token, refresh_token: data.refresh_token || '', email }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { provider, config, file_name, content } = body;
    if (!provider || !file_name || !content) {
      return new Response(JSON.stringify({ error: `Parametros obrigatorios ausentes (action=${body.action || 'vazio'}).` }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    let dbCfg = config || {};
    if (store_id) {
      const admin = adminClient();
      if (admin) {
        const { data: row } = await admin
          .from('gestor_backup_settings')
          .select('destinations')
          .eq('store_id', store_id)
          .maybeSingle();
        if (row?.destinations?.[provider]) dbCfg = { ...dbCfg, ...row.destinations[provider] };
      }
    }

    const token = String(dbCfg?.access_token || '').trim();
    const refreshToken = String(dbCfg?.refresh_token || '').trim();
    const folder = String(dbCfg?.folder || '').trim();

    if (provider === 'google_drive') {
      let validToken = token;
      if (refreshToken) {
        validToken = await refreshGoogleAccessToken(refreshToken);
        if (validToken && validToken !== token) {
          try { await persistDestinationTokens(store_id, 'google_drive', { access_token: validToken }); } catch { /* nunca bloqueia */ }
        }
      }
      if (!validToken) throw new Error('Conta Google Drive nao conectada. Clique em "Reconectar / Trocar conta Google".');
      const targetFolderName = folder || 'SLL Hub Backups';
      const folderId = await findOrCreateGoogleDriveFolder(validToken, targetFolderName);
      await uploadToGoogleDriveResumable(validToken, file_name, content, folderId);
      return new Response(JSON.stringify({ ok: true, message: `Salvo direto no Google Drive na pasta "${targetFolderName}"` }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (provider === 'dropbox') {
      let validToken = token;
      if (refreshToken) {
        validToken = await refreshDropboxAccessToken(refreshToken);
        if (validToken && validToken !== token) {
          try { await persistDestinationTokens(store_id, 'dropbox', { access_token: validToken }); } catch { /* nunca bloqueia */ }
        }
      }
      if (!validToken) throw new Error('Conta Dropbox nao conectada. Clique em "Conectar com Dropbox".');
      const cleanFolder = folder ? (folder.startsWith('/') ? folder.replace(/\/$/, '') : `/${folder.replace(/\/$/, '')}`) : '/SLL Hub Backups';
      const dropboxPath = `${cleanFolder}/${file_name}`;
      const res = await fetch('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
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
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (provider === 'onedrive') {
      let validToken = token;
      if (refreshToken) {
        const ms = await refreshMicrosoftAccessToken(refreshToken);
        validToken = ms.accessToken;
        try { await persistDestinationTokens(store_id, 'onedrive', { access_token: validToken, refresh_token: ms.refreshToken }); } catch { /* nunca bloqueia */ }
      }
      if (!validToken) throw new Error('Conta OneDrive nao conectada. Clique em "Conectar com OneDrive".');
      const cleanFolder = folder ? folder.replace(/^\/+|\/+$/g, '') : 'SLL Hub Backups';
      const url = `https://graph.microsoft.com/v1.0/me/drive/root:/${encodeURIComponent(cleanFolder)}/${encodeURIComponent(file_name)}:/content`;
      const res = await fetch(url, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${validToken}`, 'Content-Type': 'application/json' },
        body: content,
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`OneDrive recusou o envio (${res.status}): ${errText.slice(0, 180)}`);
      }
      return new Response(JSON.stringify({ ok: true, message: `Salvo no OneDrive em /${cleanFolder}/${file_name}` }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (provider === 's3_custom') {
      const endpoint = String(dbCfg?.endpoint || '').trim();
      if (!endpoint) throw new Error('URL do Servidor / Webhook nao informada.');
      const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Backup-Filename': file_name };
      if (token) headers['Authorization'] = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
      const res = await fetch(endpoint, { method: 'POST', headers, body: content });
      if (!res.ok) throw new Error(`Servidor proprio retornou erro HTTP ${res.status}`);
      return new Response(JSON.stringify({ ok: true, message: 'Backup enviado ao servidor proprio com sucesso!' }), {
        status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: `Provedor "${provider}" nao suportado.` }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});