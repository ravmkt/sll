# ============================================================
# criar-migracao-page.ps1 - SLL Hub / Gestor
# Grava a MigracaoPage.tsx no projeto a partir do conteudo
# entregue no arquivo MigracaoPage.tsx (mesma pasta deste script).
# Uso:
#   1) Salve os DOIS arquivos baixados na raiz do projeto:
#        F:\RODRIGO VICENTE\DYAD\sll-hub\MigracaoPage.tsx   (conteudo)
#        F:\RODRIGO VICENTE\DYAD\sll-hub\criar-migracao-page.ps1
#   2) Execute:  pwsh -File .\criar-migracao-page.ps1
# ============================================================
$ErrorActionPreference = 'Stop'

$root = 'F:\RODRIGO VICENTE\DYAD\sll-hub'
$src  = Join-Path $root 'MigracaoPage.tsx'
$dst  = Join-Path $root 'src\modules\gestor\pages\MigracaoPage.tsx'

if (-not (Test-Path $src)) { throw "Arquivo de conteudo nao encontrado: $src (baixe o MigracaoPage.tsx entregue e salve na raiz do projeto)" }
if (-not (Test-Path (Split-Path $dst))) { throw 'Pasta de paginas do Gestor nao encontrada.' }

Copy-Item $dst "$dst.bak" -Force -ErrorAction SilentlyContinue
Copy-Item $src $dst -Force

$check = Get-Content $dst -Raw
@('MigracaoPage', 'detectarMapeamento', 'importarProdutos', 'importarClientes', 'SllPageHeader', 'export default') | ForEach-Object {
  if (-not $check.Contains($_)) { throw "Validacao falhou: '$_' ausente no arquivo gravado." }
}
Write-Host "OK: $dst gravado ($((($check -split "`n").Count)) linhas). Rode npm run build."
