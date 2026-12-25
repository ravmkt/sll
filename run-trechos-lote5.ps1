Set-Location "F:\RODRIGO VICENTE\DYAD\sll-hub"
$out = "F:\RODRIGO VICENTE\DYAD\sll-hub\diag-lote5-trechos.txt"
$sb = [System.Text.StringBuilder]::new()

function Dump-Range($path, $start, $end) {
  if (-not (Test-Path $path)) { return }
  [void]$sb.AppendLine("`n=== $path ($start..$end) ===")
  $lines = Get-Content $path -Encoding UTF8
  $s = [Math]::Max(1, $start)
  $e = [Math]::Min($lines.Count, $end)
  for ($i = $s; $i -le $e; $i++) {
    [void]$sb.AppendLine(("{0,4}: {1}" -f $i, $lines[$i - 1]))
  }
}

Dump-Range "src\components\dashboard\ModuleTrialButton.tsx" 1 95
Dump-Range "src\modules\gestor\pages\RelatoriosPage.tsx" 210 235
Dump-Range "src\modules\gestor\pages\RelatoriosPage.tsx" 578 655
Dump-Range "src\components\auth\ModuleGate.tsx" 45 75
Dump-Range "src\pages\auth\Login.tsx" 175 245

$sb.ToString() | Set-Content -Path $out -Encoding UTF8
Write-Host "Salvo em: $out"
