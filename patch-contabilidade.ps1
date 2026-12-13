$root = "F:\RODRIGO VICENTE\DYAD\sll-hub"

$layoutPath = Join-Path $root "src\modules\gestor\components\GestorLayout.tsx"
$layoutLines = Get-Content -Path $layoutPath -Encoding UTF8
$layoutFiltered = $layoutLines | Where-Object { $_ -notmatch "to:\s*`\$\{BASE\}/contabilidade`" }
if ($layoutFiltered.Count -lt $layoutLines.Count) {
  [System.IO.File]::WriteAllLines($layoutPath, $layoutFiltered, [System.Text.UTF8Encoding]::new($false))
}

$secoesPath = Join-Path $root "src\modules\gestor\config\secoes.ts"
$secoesLines = Get-Content -Path $secoesPath -Encoding UTF8
$secoesOut = New-Object System.Collections.Generic.List[string]
$skipSecao = $false
for ($i = 0; $i -lt $secoesLines.Count; $i++) {
  $line = $secoesLines[$i]
  if (-not $skipSecao -and $line -match "^SECOES\['contabilidade'\]\s*=\s*\{") {
    $skipSecao = $true
    continue
  }
  if ($skipSecao) {
    if ($line -match "^\};") {
      $skipSecao = $false
    }
    continue
  }
  $secoesOut.Add($line)
}
if ($secoesOut.Count -lt $secoesLines.Count) {
  [System.IO.File]::WriteAllLines($secoesPath, $secoesOut, [System.Text.UTF8Encoding]::new($false))
}

$accessPath = Join-Path $root "src\modules\gestor\hooks\useGestorAccess.tsx"
$accessLines = Get-Content -Path $accessPath -Encoding UTF8
$accessFiltered = $accessLines | Where-Object { $_ -notmatch "^\s*contabilidade:\s*['""]financeiro['""]\s*,?\s*$" }
if ($accessFiltered.Count -lt $accessLines.Count) {
  [System.IO.File]::WriteAllLines($accessPath, $accessFiltered, [System.Text.UTF8Encoding]::new($false))
}

Write-Host "Patch aplicado com sucesso em GestorLayout.tsx, secoes.ts e useGestorAccess.tsx."
