Set-Location "F:\RODRIGO VICENTE\DYAD\sll-hub"
$out = "F:\RODRIGO VICENTE\DYAD\sll-hub\diag-auditoria-lote4.txt"
$sb = [System.Text.StringBuilder]::new()

function Section($title) { [void]$sb.AppendLine("`n==============================`n$title`n==============================") }

Section "GIT / BUILD"
[void]$sb.AppendLine((git log -n 5 --oneline | Out-String))
[void]$sb.AppendLine((git status -s | Out-String))

Section "BLOCO C - LOJISTA NOVO (auth, reset, termos, checklist)"
Select-String -Path "src\pages\auth\Login.tsx","src\modules\gestor\components\BeforeSellingChecklistCard.tsx" -Pattern "reset|password|term|email|BeforeSelling|stock|pdv" -CaseSensitive:$false | ForEach-Object { [void]$sb.AppendLine("$($_.Path):$($_.LineNumber): $($_.Line.Trim())") }

Section "BLOCO A - DINHEIRO (DRE, migrado, caixa 30d, reconciliacao)"
Select-String -Path "src\modules\gestor\pages\RelatoriosPage.tsx","src\services\gestor\caixa\omnichannelCashService.ts","src\pages\gestor\caixa\CaixaPage.tsx","src\modules\gestor\pages\FinanceiroLancamentosPage.tsx" -Pattern "decisao|includeLegacy|migracao|is_test|import_source|totalPaid|receber" -CaseSensitive:$false | ForEach-Object { [void]$sb.AppendLine("$($_.Path):$($_.LineNumber): $($_.Line.Trim())") }

Section "BLOCO B - PLANO (vencida, addons, storage, builder)"
Select-String -Path "src\services\subscriptions\getStoreSubscriptions.ts","src\components\billing\StorageUsageCard.tsx","src\components\billing\MyAddonsCard.tsx","src\pages\billing\MeuPlanoPage.tsx" -Pattern "is_expired|past_due|oferta|VIDEOS|GB|MB|Gestor" -CaseSensitive:$false -ErrorAction SilentlyContinue | ForEach-Object { [void]$sb.AppendLine("$($_.Path):$($_.LineNumber): $($_.Line.Trim())") }

Section "BLOCO D - OPERACAO SEGURA (GTIN, estoque, exportar, lotes, teste)"
Select-String -Path "src\modules\gestor\components\EanPoolPanel.tsx","src\modules\gestor\pages\StockPage.tsx","src\modules\gestor\components\PendingBatchesModal.tsx","src\modules\gestor\components\BatchDispatchModal.tsx","src\modules\gestor\components\TestModeBar.tsx","src\modules\gestor\components\OrderDetailDialog.tsx" -Pattern "missingProducts|disabled|Salvar|item_count|balance|reset-filters|parcel" -CaseSensitive:$false -ErrorAction SilentlyContinue | ForEach-Object { [void]$sb.AppendLine("$($_.Path):$($_.LineNumber): $($_.Line.Trim())") }

Section "BLOCO E & F - RECEBIMENTO, NOAH, LIMPEZA"
Select-String -Path "src\modules\gestor\components\GestorLayout.tsx","src\modules\gestor\components\GatewayConnectModal.tsx","src\modules\gestor\pages\FinanceiroConfigPage.tsx","src\shared\products\ProductFormDialog.tsx" -Pattern "Receber|pagarme|asaas|Noah|extraTabsNote|Varia" -CaseSensitive:$false -ErrorAction SilentlyContinue | ForEach-Object { [void]$sb.AppendLine("$($_.Path):$($_.LineNumber): $($_.Line.Trim())") }

Section "VEREDITO POR BLOCO (C, A, B, D, E, F)"
[void]$sb.AppendLine("Regra: marcar FECHADO apenas se houver prova de codigo + execucao/log (conta nova e loja 955ce943-52b4-4876-802c-e4afe5e9c4c8); caso contrario, PARCIAL ou ABERTO.")

$sb.ToString() | Set-Content -Path $out -Encoding UTF8
Write-Host "Auditoria salva em: $out"
