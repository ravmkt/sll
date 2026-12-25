Set-Location "F:\RODRIGO VICENTE\DYAD\sll-hub"
$out = "F:\RODRIGO VICENTE\DYAD\sll-hub\diag-lote4-gap.txt"
$sb = [System.Text.StringBuilder]::new()

function Dump-Glob($title, $glob, $pattern) {
  [void]$sb.AppendLine("`n=== $title ===")
  $files = Get-ChildItem -Path "src" -Recurse -File -Include $glob -ErrorAction SilentlyContinue
  foreach ($f in $files) {
    $hits = Select-String -Path $f.FullName -Pattern $pattern -CaseSensitive:$false -ErrorAction SilentlyContinue
    foreach ($h in $hits) {
      [void]$sb.AppendLine("$($f.FullName):$($h.LineNumber): $($h.Line.Trim())")
    }
  }
}

Dump-Glob "BLOCO B: arquivos de plano / assinatura / storage" @("*.tsx","*.ts") "MeuPlano|Plano|Assinatura|getStoreSubscriptions|StorageUsage|MyAddons|is_expired|past_due"
Dump-Glob "BLOCO E: menu Financeiro e Receber dinheiro" @("*.tsx") "Receber dinheiro|controle-de-caixa|contas-a-receber|integracoes\?tab=gateways"
Dump-Glob "BLOCO A: linhas 1285-1370 RelatoriosPage (DRE/Decisao)" @("RelatoriosPage.tsx") "tab === 'decisao'|dreRows|dre\.ebit|throw|catch|Error"

$sb.ToString() | Set-Content -Path $out -Encoding UTF8
Write-Host "Salvo em: $out"
