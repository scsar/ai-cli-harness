# Temp-home check for restore.ps1: install over fake originals, restore, compare bytes.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\restore.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$h = Join-Path $env:TEMP "harness-restore-test-$(Get-Date -Format 'yyyyMMddHHmmss')"
$orig = @{ '.claude\CLAUDE.md' = '# my rules'; '.claude\settings.json' = '{"model":"x"}'; '.codex\hooks.json' = '{"hooks":{}}' }
foreach ($k in $orig.Keys) { $f = Join-Path $h $k; New-Item -ItemType Directory -Force (Split-Path $f) | Out-Null; [IO.File]::WriteAllText($f, $orig[$k]) }
$hash = { param($k) (Get-FileHash (Join-Path $h $k)).Hash }
$before = @{}; foreach ($k in $orig.Keys) { $before[$k] = & $hash $k }
$fail = 0
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }

powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $h -Rules dev -Yes | Out-Null
Check ($LASTEXITCODE -eq 0) 'install exit 0'
$after = @{}; foreach ($k in $orig.Keys) { $after[$k] = & $hash $k }
Check (($orig.Keys | Where-Object { $before[$_] -ne $after[$_] }).Count -eq 3) 'install changed all 3 originals'

$out = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'restore.ps1') -HomeDir $h -WhatIf | Out-String
Check (($orig.Keys | Where-Object { (& $hash $_) -ne $after[$_] }).Count -eq 0) '-WhatIf changed nothing'
Check (-not (Test-Path (Join-Path $h '.claude\backups\harness-restore-*'))) '-WhatIf made no restore backup'
Check ($out -match 'guard-hook\.js') '-WhatIf lists install-created guard-hook.js as left in place'

powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'restore.ps1') -HomeDir $h -Yes | Out-Null
Check ($LASTEXITCODE -eq 0) 'restore exit 0'
foreach ($k in $orig.Keys) { Check ((& $hash $k) -eq $before[$k]) "restored byte-identical: $k" }
$rb = @(Get-ChildItem (Join-Path $h '.claude\backups') -Directory -Filter 'harness-restore-*')
Check ($rb.Count -eq 1) 'restore backup created'
Check ((Get-FileHash (Join-Path $rb[0].FullName '.claude\CLAUDE.md')).Hash -eq $after['.claude\CLAUDE.md']) 'restore backup holds the installed CLAUDE.md'
Check (@(Get-ChildItem (Join-Path $h '.claude\backups') -Directory -Filter 'harness-install-*').Count -eq 1) 'install backup kept'
Check (Test-Path (Join-Path $h '.claude\guard-hook.js')) 'install-created file not deleted'

if ($fail) { "temp home kept for inspection: $h"; "$fail check(s) failed"; exit 1 }
Remove-Item -Recurse -Force $h
'all checks OK'
