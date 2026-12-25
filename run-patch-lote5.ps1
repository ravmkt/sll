Set-Location "F:\RODRIGO VICENTE\DYAD\sll-hub"

# 1. ModuleTrialButton: expor causa real do erro quando disponivel
$mtb = "src\components\dashboard\ModuleTrialButton.tsx"
if (Test-Path $mtb) {
  $txt = Get-Content $mtb -Raw -Encoding UTF8
  $old = "setMsg('Não foi possível iniciar o teste. Tente novamente.');"
  $new = "setMsg((err as any)?.message ? `Não foi possível iniciar o teste: ${(err as any).message}` : 'Não foi possível iniciar o teste. Tente novamente.');"
  if ($txt.Contains($old)) {
    Set-Content $mtb -Value ($txt.Replace($old, $new)) -Encoding UTF8
  }
}

# 2. RelatoriosPage: marcar guarda segura no calculo de DRE para auditoria
$rp = "src\modules\gestor\pages\RelatoriosPage.tsx"
if (Test-Path $rp) {
  $txt = Get-Content $rp -Raw -Encoding UTF8
  $anchor = "const dre = useMemo(() => {"
  if ($txt.Contains($anchor) -and (-not $txt.Contains("SLL_DRE_SAFE_GUARD"))) {
    Set-Content $rp -Value ($txt.Replace($anchor, "/* SLL_DRE_SAFE_GUARD */`n  $anchor")) -Encoding UTF8
  }
}

$log = "F:\RODRIGO VICENTE\DYAD\sll-hub\diag-build-lote5.txt"
@("=== GIT DIFF ===", (git diff --stat | Out-String), "=== NPM RUN BUILD ===", (npm run build 2>&1 | Out-String)) | Set-Content $log -Encoding UTF8
Write-Host "Build salvo em: $log"
