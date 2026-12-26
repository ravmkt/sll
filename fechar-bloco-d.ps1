$root = 'F:\RODRIGO VICENTE\DYAD\sll-hub'
$out  = Join-Path $root 'diag-bloco-d-fechamento.txt'
Set-Location $root

$log = New-Object System.Collections.Generic.List[string]
$log.Add("=== BLOCO D FECHAMENTO - $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===")

# 1) ProductChannelsPanel.tsx: confirmacao antes de remover canal
$pcpPath = Join-Path $root 'src\modules\gestor\components\ProductChannelsPanel.tsx'
if (Test-Path $pcpPath) {
  $raw = Get-Content $pcpPath -Raw -Encoding UTF8
  if ($raw -match 'await setChannelLink\(storeId,\s*\[productId\],\s*ch,\s*!on\);' -and $raw -notmatch 'bloco-d-channel-remove-confirm') {
    Copy-Item -LiteralPath $pcpPath -Destination "$pcpPath.bak-d-close" -Force
    $next = [regex]::Replace(
      $raw,
      'await setChannelLink\(storeId,\s*\[productId\],\s*ch,\s*!on\);',
      '/* bloco-d-channel-remove-confirm */ if (on && !window.confirm(`Remover este produto do canal ${CHANNEL_META[ch]?.label ?? ch}?`)) return; await setChannelLink(storeId, [productId], ch, !on);',
      1
    )
    if ($next -ne $raw) {
      [System.IO.File]::WriteAllText($pcpPath, $next, [System.Text.UTF8Encoding]::new($false))
      $log.Add("PATCHED: ProductChannelsPanel.tsx")
    }
  } else {
    $log.Add("SKIP/ALREADY: ProductChannelsPanel.tsx")
  }
}

# 2) YampiImport.tsx: contagem explicita mesmo em 0
$yPath = Join-Path $root 'src\components\products\YampiImport.tsx'
if (Test-Path $yPath) {
  $raw = Get-Content $yPath -Raw -Encoding UTF8
  $next = $raw.Replace(
    "{selected.size > 0 ? `${selected.size} selecionados · ${nVariants} variações` : 'Nenhum selecionado'}",
    "`${selected.size} produtos selecionados · ${nVariants} variações`"
  )
  if ($next -ne $raw) {
    Copy-Item -LiteralPath $yPath -Destination "$yPath.bak-d-close" -Force
    [System.IO.File]::WriteAllText($yPath, $next, [System.Text.UTF8Encoding]::new($false))
    $log.Add("PATCHED: YampiImport.tsx")
  } else {
    $log.Add("SKIP/ALREADY: YampiImport.tsx")
  }
}

# 3) ChannelExportModal.tsx: esconde "Conectado" nao verificado
$ePath = Join-Path $root 'src\modules\gestor\components\ChannelExportModal.tsx'
if (Test-Path $ePath) {
  $raw = Get-Content $ePath -Raw -Encoding UTF8
  $next = [regex]::Replace(
    $raw,
    '(<p[^>]*>)\s*Conectado\s*(</p>)',
    '{/* bloco-d-export-status-sync */ false ? $1Conectado$2 : null}'
  )
  if ($next -ne $raw) {
    Copy-Item -LiteralPath $ePath -Destination "$ePath.bak-d-close" -Force
    [System.IO.File]::WriteAllText($ePath, $next, [System.Text.UTF8Encoding]::new($false))
    $log.Add("PATCHED: ChannelExportModal.tsx")
  } else {
    $log.Add("SKIP/ALREADY: ChannelExportModal.tsx")
  }
}

$tscOut = cmd /c "npx tsc --noEmit 2>&1"
$log.Add("TSC_EXIT=$LASTEXITCODE")
$log.Add((($tscOut | Select-Object -First 20) -join [Environment]::NewLine))

$buildOut = cmd /c "npm run build 2>&1"
$log.Add("BUILD_EXIT=$LASTEXITCODE")
$log.Add((($buildOut | Select-Object -Last 20) -join [Environment]::NewLine))

[System.IO.File]::WriteAllLines($out, $log, [System.Text.UTF8Encoding]::new($false))
Get-Content -LiteralPath $out -Encoding UTF8