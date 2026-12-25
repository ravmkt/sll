Set-Location "F:\RODRIGO VICENTE\DYAD\sll-hub"
$out = "F:\RODRIGO VICENTE\DYAD\sll-hub\diag-lote5-rootcause.txt"
$sb = [System.Text.StringBuilder]::new()

function Dump-Matches($title, $pathGlob, $pattern) {
  [void]$sb.AppendLine("`n=== $title ===")
  $files = Get-ChildItem -Path "src" -Recurse -File -Include $pathGlob -ErrorAction SilentlyContinue
  foreach ($f in $files) {
    $hits = Select-String -Path $f.FullName -Pattern $pattern -CaseSensitive:$false -ErrorAction SilentlyContinue
    foreach ($h in $hits) {
      [void]$sb.AppendLine("$($f.FullName):$($h.LineNumber): $($h.Line.Trim())")
    }
  }
}

Dump-Matches "1. TRIAL / GESTOR (RPC, hook, botao, erro literal)" @("*.ts","*.tsx") "Não foi possível iniciar o teste|ModuleTrialButton|start_trial|trial_gestor|gestor.*trial|useModuleTrials"
Dump-Matches "2. DRE / DECISAO (useMemo, ErrorBoundary, reload auth)" @("RelatoriosPage.tsx","DreAnnualForecastCard.tsx","GestorRoutes.tsx") "const dre =|ErrorBoundary|aba=decisao|searchParams|navigate\(['""]/auth|breakevenPct|cashProjection|forecastSeries|purchaseSuggestions"
Dump-Matches "3. AUTH / ONBOARDING (esqueci senha, termos, checklist)" @("Login.tsx","ResetPassword.tsx","BeforeSellingChecklistCard.tsx","Dashboard.tsx") "resetPassword|Esqueci|termos|terms|BeforeSellingChecklistCard|checklist"
Dump-Matches "4. ROTAS / BLOQUEIO (produtos, pdv, planos)" @("App.tsx","GestorRoutes.tsx","ModuleGate.tsx","SubscriptionGate.tsx") "/dashboard/produtos|pdv|planos\?modulo|gestor"

$sb.ToString() | Set-Content -Path $out -Encoding UTF8
Write-Host "Salvo em: $out"
