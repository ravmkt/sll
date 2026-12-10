import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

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
    const { provider, config, file_name, content } = await req.json();
    if (!provider || !file_name || !content) {
      return new Response(JSON.stringify({ error: 'Parâmetros obrigatórios ausentes.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const token = String(config?.access_token || '').trim();
    const folder = String(config?.folder || '').trim();

    if (provider === 'dropbox') {
      if (!token) throw new Error('Access Token do Dropbox não informado.');
      const cleanFolder = folder ? (folder.startsWith('/') ? folder.replace(/\/$/, '') : `/${folder.replace(/\/$/, '')}`) : '/SLL Hub Backups';
      const dropboxPath = `${cleanFolder}/${file_name}`;

      const res = await fetch('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
          'Dropbox-API-Arg': JSON.stringify({
            path: dropboxPath,
            mode: 'overwrite',
            autorename: true,
            mute: false,
          }),
        },
        body: content,
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Dropbox recusou o envio (${res.status}): ${errText.slice(0, 180)}`);
      }
      return new Response(JSON.stringify({ ok: true, message: `Salvo no Dropbox em ${dropboxPath}` }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (provider === 'google_drive') {
      if (!token) throw new Error('Access Token do Google Drive não informado.');
      const targetFolderName = folder || 'SLL Hub Backups';
      const folderId = await findOrCreateGoogleDriveFolder(token, targetFolderName);

      const boundary = 'sll_backup_boundary_' + Date.now();
      const metaObj: Record<string, any> = {
        name: file_name,
        mimeType: 'application/json',
      };
      if (folderId) {
        metaObj.parents = [folderId];
      }

      const multipartBody =
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metaObj)}\r\n` +
        `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n` +
        `--${boundary}--`;

      const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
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
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }

    if (provider === 'onedrive') {
      if (!token) throw new Error('Access Token do OneDrive não informado.');
      const cleanFolder = folder ? folder.replace(/^\/+|\/+$/g, '') : 'SLL Hub Backups';
      const url = `https://graph.microsoft.com/v1.0/me/drive/root:/${encodeURIComponent(cleanFolder)}/${encodeURIComponent(file_name)}:/content`;

      const res = await fetch(url, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: content,
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`OneDrive recusou o envio (${res.status}): ${errText.slice(0, 180)}`);
      }
      return new Response(JSON.stringify({ ok: true, message: `Salvo no OneDrive em /${cleanFolder}/${file_name}` }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    if (provider === 's3_custom') {
      const endpoint = String(config?.endpoint || '').trim();
      if (!endpoint) throw new Error('URL do Servidor / Webhook não informada.');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Backup-Filename': file_name,
      };
      if (token) headers['Authorization'] = token.startsWith('Bearer ') ? token : `Bearer ${token}`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: content,
      });
      if (!res.ok) {
        throw new Error(`Servidor próprio retornou erro HTTP ${res.status}`);
      }
      return new Response(JSON.stringify({ ok: true, message: 'Backup enviado ao servidor próprio com sucesso!' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: `Provedor "${provider}" não suportado.` }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
