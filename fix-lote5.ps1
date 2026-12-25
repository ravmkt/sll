Set-Location "F:\RODRIGO VICENTE\DYAD\sll-hub"

# 1. ModuleTrialButton.tsx: corrigir catch (err) e expor detalhe real do erro
$mtb = "src\components\dashboard\ModuleTrialButton.tsx"
if (Test-Path $mtb) {
  $lines = Get-Content $mtb -Encoding UTF8
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "catch\s*(\([^)]*\))?\s*\{" -and ($i + 1) -lt $lines.Count -and $lines[$i + 1] -match "setMsg\(") {
      $lines[$i] = "    } catch (err: any) {"
      $lines[$i + 1] = "      const detail = err?.message || err?.error_description || err?.details || '';"
      $newLines = @($lines[0..$i])
      $newLines += "      const detail = err?.message || err?.error_description || err?.details || '';"
      $newLines += "      setMsg(detail ? `Não foi possível iniciar o teste: `${detail}`` : 'Não foi possível iniciar o teste. Tente novamente.');"
      $newLines += $lines[($i + 2)..($lines.Count - 1)]
      $lines = $newLines
      break
    }
  }
  # Fallback direto caso a linha 50/51 esteja quebrada pelo patch anterior
  $txt = ($lines -join "`r`n")
  if ($txt -match "setMsg\(\(err as any\)\?\.message") {
    $txt = [System.Text.RegularExpressions.Regex]::Replace(
      $txt,
      "\} catch\s*\{[\s\S]*?finally\s*\{",
      "} catch (err: any) {`r`n      const detail = err?.message || err?.error_description || err?.details || '';`r`n      setMsg(detail ? ``Não foi possível iniciar o teste: `${detail}`` : 'Não foi possível iniciar o teste. Tente novamente.');`r`n    } finally {"
    )
  }
  Set-Content -Path $mtb -Value $txt -Encoding UTF8
}

# 2. Login.tsx: adicionar link de "Esqueci minha senha" e aviso de senha/termos no cadastro
$lg = "src\pages\auth\Login.tsx"
if (Test-Path $lg) {
  $txt = Get-Content $lg -Raw -Encoding UTF8
  $anchor = "{isLogin && ("
  if ($txt.Contains($anchor) -and (-not $txt.Contains("Esqueci minha senha"))) {
    $resetBlock = @"
            {isLogin && (
              <div className="flex justify-end">
                <a href="/auth/reset-password" className="text-xs font-semibold text-[color:var(--sll-b-brand)] hover:underline">
                  Esqueci minha senha
                </a>
              </div>
            )}
            {!isLogin && (
              <p className="text-[11px] text-slate-500">
                Senha mínima de 6 caracteres. Ao criar conta, você concorda com os{' '}
                <a href="/termos" className="underline">Termos de Uso</a> e{' '}
                <a href="/privacidade" className="underline">Privacidade</a>.
              </p>
            )}
"@
    $txt = $txt.Replace($anchor, "$resetBlock`r`n            $anchor")
    Set-Content -Path $lg -Value $txt -Encoding UTF8
  }
}

$log = "F:\RODRIGO VICENTE\DYAD\sll-hub\diag-build-lote5-fix.txt"
@(
  "=== GIT DIFF ==="
  (git diff --stat | Out-String)
  "=== NPM RUN BUILD ==="
  (npm run build 2>&1 | Out-String)
) | Set-Content -Path $log -Encoding UTF8
Write-Host "Build salvo em: $log"
