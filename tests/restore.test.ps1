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

powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $h -Rules dev -Yes -NoPlugins | Out-Null
Check ($LASTEXITCODE -eq 0) 'install exit 0'
$after = @{}; foreach ($k in $orig.Keys) { $after[$k] = & $hash $k }
Check (($orig.Keys | Where-Object { $before[$_] -ne $after[$_] }).Count -eq 3) 'install changed all 3 originals'

$out = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'restore.ps1') -HomeDir $h -WhatIf | Out-String
Check (($orig.Keys | Where-Object { (& $hash $_) -ne $after[$_] }).Count -eq 0) '-WhatIf changed nothing'
Check (-not (Test-Path (Join-Path $h '.claude\backups\harness-restore-*'))) '-WhatIf made no restore backup'
Check ($out -match '(?m)^\s+\.claude\\guard-hook\.js' -and $out -match '옮기는 파일') '-WhatIf lists install-created guard-hook.js as moved'
Check (Test-Path (Join-Path $h '.claude\guard-hook.js')) '-WhatIf moved nothing'

powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'restore.ps1') -HomeDir $h -Yes | Out-Null
Check ($LASTEXITCODE -eq 0) 'restore exit 0'
foreach ($k in $orig.Keys) { Check ((& $hash $k) -eq $before[$k]) "restored byte-identical: $k" }
$rb = @(Get-ChildItem (Join-Path $h '.claude\backups') -Directory -Filter 'harness-restore-*')
Check ($rb.Count -eq 1) 'restore backup created'
Check ((Get-FileHash (Join-Path $rb[0].FullName '.claude\CLAUDE.md')).Hash -eq $after['.claude\CLAUDE.md']) 'restore backup holds the installed CLAUDE.md'
Check (@(Get-ChildItem (Join-Path $h '.claude\backups') -Directory -Filter 'harness-install-*').Count -eq 1) 'install backup kept'
Check (-not (Test-Path (Join-Path $h '.claude\guard-hook.js')) -and (Test-Path (Join-Path $rb[0].FullName '.claude\guard-hook.js'))) 'install-created file moved into the restore backup'

# Fresh home: install then restore leaves none of the install targets behind.
$h2 = "$h-fresh"
New-Item -ItemType Directory -Force (Join-Path $h2 '.claude') | Out-Null
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $h2 -Rules dev -Yes -NoPlugins | Out-Null
Check ($LASTEXITCODE -eq 0) 'fresh: install exit 0'
# A target the install did not create (agy settings without -AgyDefaults), made later by the user, stays put.
$late = Join-Path $h2 '.gemini\antigravity-cli\settings.json'
New-Item -ItemType Directory -Force (Split-Path $late) | Out-Null; [IO.File]::WriteAllText($late, '{"user":1}')
$set = @(Get-ChildItem (Join-Path $h2 '.claude\backups') -Directory -Filter 'harness-install-*')[0].FullName
$list = [IO.File]::ReadAllLines((Join-Path $set 'new-files.txt'))
Check ($list[0] -eq '# created by install' -and $list -notcontains '.gemini\antigravity-cli\settings.json' -and $list -contains '.claude\guard-hook.js') 'fresh: new-files.txt lists only created files'
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'restore.ps1') -HomeDir $h2 -Yes | Out-Null
Check ($LASTEXITCODE -eq 0) 'fresh: restore exit 0'
Check ([IO.File]::ReadAllText($late) -eq '{"user":1}') 'fresh: file made after install, not by it, stays'
$rest = @('.claude\CLAUDE.md', '.claude\CLAUDE.base.md', '.claude\harness-reminder.md', '.claude\harness-reminder.js', '.claude\sync-harness.ps1',
    '.claude\guard-hook.js', '.claude\guard-hook.test.js', '.claude\check-codex-hooks.js', '.claude\harness-blocks.json', '.claude\settings.json') | Where-Object { Test-Path (Join-Path $h2 $_) }
Check ($rest.Count -eq 0) "fresh: install files gone ($($rest -join ', '))"

# A 1.4.1/1.5.0 list (no header) is ignored: its files stay.
$h3 = "$h-oldlist"
New-Item -ItemType Directory -Force (Join-Path $h3 '.claude') | Out-Null
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $h3 -Rules dev -Yes -NoPlugins | Out-Null
$set3 = @(Get-ChildItem (Join-Path $h3 '.claude\backups') -Directory -Filter 'harness-install-*')[0].FullName
[IO.File]::WriteAllLines((Join-Path $set3 'new-files.txt'), [string[]]@('.claude\guard-hook.js'))
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'restore.ps1') -HomeDir $h3 -Yes | Out-Null
Check (Test-Path (Join-Path $h3 '.claude\guard-hook.js')) 'old list without header: file stays'

if ($fail) { "temp homes kept for inspection: $h $h2 $h3"; "$fail check(s) failed"; exit 1 }
Remove-Item -Recurse -Force $h, $h2, $h3
'all checks OK'
