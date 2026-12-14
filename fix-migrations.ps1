#Requires -Version 7.0
[CmdletBinding()]
param([switch]$Apply)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$root = 'F:\RODRIGO VICENTE\DYAD\sll-hub'
$mig  = Join-Path $root 'supabase\migrations'
$diag = Join-Path $root '.diagnostics'
New-Item -ItemType Directory -Force -Path $diag | Out-Null

Write-Host '== lendo migration list ==' -ForegroundColor Cyan
$raw = (& npx supabase migration list --linked 2>&1 | Out-String)
$applied = [System.Collections.Generic.HashSet[string]]::new()
foreach ($line in ($raw -split "`r?`n")) {
  if ($line -match '`(\d{8,14})`\s*\|\s*`(\d{8,14})`') { [void]$applied.Add($matches[1]) }
}
Write-Host "  aplicadas no remoto: $($applied.Count)" -ForegroundColor Gray
if ($applied.Count -eq 0) { throw 'migration list nao retornou nada.' }

$files   = Get-ChildItem -LiteralPath $mig -File | Where-Object { $_.Name -like '*.sql*' }
$grupos  = @{}
$invalid = [System.Collections.Generic.List[object]]::new()

foreach ($f in $files) {
  if ($f.Name -match '^(\d{14})_([A-Za-z0-9_\-]+)\.sql$') {
    $v = $matches[1]
    if (-not $grupos.ContainsKey($v)) { $grupos[$v] = [System.Collections.Generic.List[object]]::new() }
    $grupos[$v].Add($f)
  } else { $invalid.Add($f) }
}

$used = [System.Collections.Generic.HashSet[string]]::new()
foreach ($v in $grupos.Keys) { [void]$used.Add($v) }

function Get-FreeVersion([string]$baseVer) {
  $t = [datetime]::ParseExact($baseVer, 'yyyyMMddHHmmss', $null)
  do { $t = $t.AddSeconds(1); $cand = $t.ToString('yyyyMMddHHmmss') } while ($used.Contains($cand))
  [void]$used.Add($cand)
  return $cand
}

$plan = [System.Collections.Generic.List[object]]::new()

foreach ($v in ($grupos.Keys | Sort-Object)) {
  $grupo = @($grupos[$v] | Sort-Object Name)
  if ($grupo.Count -le 1) { continue }
  $i = 0
  foreach ($f in $grupo) {
    if ($i -eq 0) { $i++; continue }
    $novoVer  = Get-FreeVersion -baseVer $v
    $sufixo   = ($f.Name -replace "^$v", '').TrimStart('_')     # <-- FIX: sem duplo underscore
    $novoNome = "{0}_{1}" -f $novoVer, $sufixo
    $plan.Add([pscustomobject]@{ Tipo='DUPLICATA'; De=$f.Name; Para=$novoNome; Aplicada=$applied.Contains($v) })
    $i++
  }
}

foreach ($f in $invalid) {
  if ($f.Name -notlike '*.sql') {
    $plan.Add([pscustomobject]@{ Tipo='QUARENTENA'; De=$f.Name; Para='(mover p/.diagnostics)'; Aplicada=$false })
  }
  elseif ($f.Name -match '^(\d{8})_(\d{2})_([A-Za-z0-9_\-]+)\.sql$') {
    $base    = $matches[1] + $matches[2] + '0000'
    $novoVer = Get-FreeVersion -baseVer $base
    $plan.Add([pscustomobject]@{ Tipo='NOME_INVALIDO'; De=$f.Name; Para=("{0}_{1}.sql" -f $novoVer, $matches[3]); Aplicada=$false })
  }
  else { $plan.Add([pscustomobject]@{ Tipo='NOME_INVALIDO'; De=$f.Name; Para='(revisar)'; Aplicada=$false }) }
}

if ($plan.Count -eq 0) { Write-Host "`nNada a renomear." -ForegroundColor Green; return }

Write-Host "`n=== PLANO ($($plan.Count) arquivo(s)) ===" -ForegroundColor Cyan
foreach ($p in $plan) {
  Write-Host ("  [{0,-16}] {1}" -f $p.Tipo, $p.De) -ForegroundColor Yellow
  Write-Host ("  {0,20} -> {1}" -f '', $p.Para) -ForegroundColor Gray
}

if (-not $Apply) { Write-Host "`nDRY-RUN. Aplicar com: .\fix-migrations.ps1 -Apply" -ForegroundColor Yellow; return }

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$bkp   = Join-Path $diag "migrations-bkp-$stamp"
New-Item -ItemType Directory -Force -Path $bkp | Out-Null
Write-Host "`nAplicando (backup: $bkp)" -ForegroundColor Cyan

foreach ($p in $plan) {
  $src = Join-Path $mig $p.De
  if (-not (Test-Path -LiteralPath $src)) { Write-Host "  [skip] $($p.De)" -ForegroundColor DarkGray; continue }
  Copy-Item -LiteralPath $src -Destination $bkp -Force

  if ($p.Tipo -eq 'QUARENTENA') {
    Move-Item -LiteralPath $src -Destination $diag -Force
    Write-Host "  quarentena: $($p.De)" -ForegroundColor Magenta; continue
  }
  if ($p.Para -eq '(revisar)') { Write-Host "  [manual] $($p.De)" -ForegroundColor Red; continue }

  $dst = Join-Path $mig $p.Para
  if (Test-Path -LiteralPath $dst) { throw "Colisao: $($p.Para)" }
  Rename-Item -LiteralPath $src -NewName $p.Para
  Write-Host "  ok: $($p.De) -> $($p.Para)" -ForegroundColor Green
}
