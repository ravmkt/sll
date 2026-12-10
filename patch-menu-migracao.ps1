# ============================================================
# patch-menu-migracao.ps1 - SLL Hub / Gestor
# Adiciona "Migracao de dados" ao grupo Integracoes do menu.
# Estrategia robusta: localiza a LINHA que contem
# 'Plataformas e canais' (qualquer variacao de aspas/crase)
# e insere a nova linha apos ela - sem depender de escape.
# Execute com:  pwsh -File .\patch-menu-migracao.ps1
# ============================================================
$ErrorActionPreference = 'Stop'

$layFile = 'F:\RODRIGO VICENTE\DYAD\sll-hub\src\modules\gestor\components\GestorLayout.tsx'

function ToLF([string]$t) { return $t.Replace("`r`n", "`n") }
function SaveUtf8([string]$path, [string]$text) {
  [System.IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding($false)))
}

Copy-Item $layFile "$layFile.bak-mig2" -Force
$lay = ToLF (Get-Content $layFile -Raw -Encoding UTF8)

if ($lay.Contains('Migração de dados')) { throw 'Item de menu ja existe. Abortando.' }

$lines = $lay -split "`n"
$idx = -1
for ($i = 0; $i -lt $lines.Count; $i++) {
  if ($lines[$i] -match 'Plataformas e canais') { $idx = $i; break }
}
if ($idx -lt 0) { throw 'Linha Plataformas e canais nao encontrada no menu.' }

# Herda a indentacao da linha encontrada
$indent = ''
if ($lines[$idx] -match '^(\s*)') { $indent = $Matches[1] }
$newLine = $indent + "{ label: 'Migração de dados', to: `${BASE}/migracao` },"

# Insere apos a linha de "Plataformas e canais"
$out = @()
$out += $lines[0..$idx]
$out += $newLine
$out += $lines[($idx + 1)..($lines.Count - 1)]

$lay2 = ($out -join "`n")
if (-not $lay2.Contains('Migração de dados')) { throw 'Validacao falhou: item de menu ausente apos insercao.' }
SaveUtf8 $layFile $lay2
Write-Host 'TUDO OK: menu Integracoes agora tem o item Migração de dados.'
