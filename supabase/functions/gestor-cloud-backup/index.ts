import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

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
    throw new Error(`Falha ao renovar acesso Google Drive: ${data.error_description || data.error || res.status}`);
  }
  return data.access_token;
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

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const rawBody = await req.text();
    const body = rawBody ? JSON.parse(rawBody) : {};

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
        throw new Error('Credenciais OAuth do Google (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) não configuradas no Supabase.');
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

    const { provider, config, file_name, content } = body;
    if (!provider || !file_name || !content) {
      return new Response(
        JSON.stringify({ error: `Parâmetros obrigatórios ausentes (action=${body.action || 'vazio'}).` }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    const token = String(config?.access_token || '').trim();
    const refreshToken = String(config?.refresh_token || '').trim();
    const folder = String(config?.folder || '').trim();

    if (provider === 'google_drive') {
      let validToken = token;
      if (refreshToken) {
        validToken = await refreshGoogleAccessToken(refreshToken);
      }
      if (!validToken) {
        throw new Error(`Conta Google Drive sem token válido (hasAccess=${Boolean(token)}, hasRefresh=${Boolean(refreshToken)}). Clique em "Reconectar / Trocar conta Google".`);
      }

      const targetFolderName = folder || 'SLL Hub Backups';
      const folderId = await findOrCreateGoogleDriveFolder(validToken, targetFolderName);

      const boundary = 'sll_backup_boundary_' + Date.now();
      const metaObj: Record<string, any> = {
        name: file_name,
        mimeType: 'application/json',
      };
      if (folderId) metaObj.parents = [folderId];

      const multipartBody =
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metaObj)}\r\n` +
        `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n` +
        `--${boundary}--`;

      const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${validToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Google Drive recusou o envio (${res.status}): ${errText.slice(0, 180)}`);
      }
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
      const endpoint = String(config?.endpoint || '').trim();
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


