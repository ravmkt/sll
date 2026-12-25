Set-Location "F:\RODRIGO VICENTE\DYAD\sll-hub"

# Bloco E: inserir item "Receber dinheiro" logo apos "Contas a receber" no GestorLayout.tsx
$gl = "src\modules\gestor\components\GestorLayout.tsx"
if (Test-Path $gl) {
  $txt = Get-Content $gl -Raw -Encoding UTF8
  $anchor = "{ label: 'Contas a receber', to: `${BASE}/contas-a-receber` },"
  if ($txt.Contains($anchor) -and (-not $txt.Contains("Receber dinheiro"))) {
    Set-Content $gl -Value ($txt.Replace($anchor, "$anchor`n      { label: 'Receber dinheiro', to: `${BASE}/integracoes?tab=gateways` },")) -Encoding UTF8
  }
}

# Bloco A: confirmar se omnichannelCashService tem o filtro no select de orders
$log = "F:\RODRIGO VICENTE\DYAD\sll-hub\diag-build-lote4-e.txt"
@("=== GIT DIFF ===", (git diff --stat | Out-String), "=== NPM RUN BUILD ===", (npm run build 2>&1 | Out-String)) | Set-Content $log -Encoding UTF8
Write-Host "Log salvo em: $log"
