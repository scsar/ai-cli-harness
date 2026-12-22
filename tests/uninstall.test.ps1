# Temp-home check for uninstall.ps1: install next to the user's own hooks, uninstall, check only harness parts left.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\uninstall.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
$fail = 0
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }
function New-Home {
    $h = Join-Path $env:TEMP "harness-uninstall-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    New-Item -ItemType Directory -Force "$h\.claude", "$h\.codex", "$h\.gemini\config" | Out-Null
    [IO.File]::WriteAllText("$h\.claude\settings.json", '{"model":"x","hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"node my-hook.js"}]}]}}', $utf8)
    [IO.File]::WriteAllText("$h\.gemini\config\hooks.json", '{"my-group":{"PreInvocation":[{"type":"command","command":"node mine.js"}]}}', $utf8)
    $h
}
$ps = { param($script, $h, [string[]]$more) powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg $script) -HomeDir $h @more 2>&1 | Out-String }
$read = { param($f) [IO.File]::ReadAllText($f, $utf8) }
$hashes = { param($h) Get-ChildItem $h -Recurse -File | Where-Object { $_.FullName -notmatch '\\backups\\' } | ForEach-Object { "$($_.FullName)=$((Get-FileHash $_.FullName).Hash)" } }

# A. With CLAUDE.local.md: harness removed, user hooks and rules kept
$h = New-Home
[IO.File]::WriteAllText("$h\.claude\CLAUDE.local.md", "- my rule`n", $utf8)
& $ps 'install.ps1' $h @('-Rules', 'dev', '-Yes', '-NoPlugins') | Out-Null
# agy is only set up when it is installed; add the harness agy hooks directly so the check is the same everywhere.
& node (Join-Path $Pkg 'tools\merge-config.js') agy-guard "$h\.gemini\config\hooks.json" "$h\.claude\guard-hook.js" agy | Out-Null
Check ((& $read "$h\.claude\settings.json") -match 'guard-hook\.js') 'A: install added the guard hook'
Check ((& $read "$h\.claude\settings.json") -match 'harness-reminder\.js\\?" claude compact') 'A: install added the compact rehydration hook'
# Claude only sends tools named in the matcher: menu saves must reach the hook on a fresh install and after an upgrade.
Check ((& $read "$h\.claude\settings.json") -match 'mcp__unityMCP__execute_menu_item') 'A: install routes Unity menu saves to the hook'
$old = Join-Path $h 'old-settings.json'
[IO.File]::WriteAllText($old, '{"hooks":{"PreToolUse":[{"matcher":"Bash|PowerShell|Edit|Write|MultiEdit|Read|Grep|mcp__unityMCP__manage_scene","hooks":[{"type":"command","command":"node x/guard-hook.js claude"}]}]}}', $utf8)
& node (Join-Path $Pkg 'tools\merge-config.js') guard-hook $old "$h\.claude\guard-hook.js" claude | Out-Null
Check ((& $read $old) -match 'mcp__unityMCP__execute_menu_item\|NotebookEdit') 'A: upgrade adds Unity menu saves and NotebookEdit to the previous default matcher'
Remove-Item -LiteralPath $old
Check ((Get-ChildItem "$h\.claude\guard" -File).Count -eq 6) 'A: install copied the 6 guard module files'

$before = & $hashes $h
& $ps 'uninstall.ps1' $h @('-WhatIf') | Out-Null
Check (-not (Compare-Object @($before) @(& $hashes $h))) 'A: -WhatIf changes nothing'

$out = & $ps 'uninstall.ps1' $h @('-Yes')
Check ($LASTEXITCODE -eq 0) 'A: uninstall exit 0'
$s = & $read "$h\.claude\settings.json"
Check ($s -notmatch 'harness-reminder\.js|guard-hook\.js') 'A: Claude harness hooks removed'
Check ($s -match 'my-hook\.js' -and $s -match '"model"') 'A: user hook and settings kept'
Check ((& $read "$h\.codex\hooks.json") -notmatch 'harness-reminder\.js|guard-hook\.js') 'A: Codex harness hooks removed'
$g = & $read "$h\.gemini\config\hooks.json"
Check ($g -notmatch 'harness-' -and $g -match 'mine\.js') 'A: agy harness hooks removed, user group kept'
Check (-not (Test-Path "$h\.claude\guard-hook.js") -and -not (Test-Path "$h\.claude\CLAUDE.base.md")) 'A: harness files gone'
$bak = @(Get-ChildItem "$h\.claude\backups" -Directory -Filter 'harness-uninstall-*')
Check ($bak.Count -eq 1 -and (Test-Path "$($bak[0].FullName)\.claude\guard-hook.js")) 'A: harness files moved to the backup'
Check (-not (Test-Path "$h\.claude\guard") -and (Test-Path "$($bak[0].FullName)\.claude\guard\decide.js")) 'A: guard modules moved, empty guard folder removed'
Check ((& $read "$($bak[0].FullName)\.claude\settings.json") -match 'guard-hook\.js') 'A: backup holds the settings with harness hooks'
Check ((& $read "$h\.claude\CLAUDE.md") -eq "- my rule`n" -and (& $read "$h\.codex\AGENTS.md") -eq "- my rule`n") 'A: CLAUDE.md and AGENTS.md keep only CLAUDE.local.md'
Check ((& $read "$h\.claude\CLAUDE.local.md") -eq "- my rule`n") 'A: CLAUDE.local.md untouched'

$before = & $hashes $h
& $ps 'uninstall.ps1' $h @('-Yes') | Out-Null
Check (-not (Compare-Object @($before) @(& $hashes $h))) 'A: second uninstall changes nothing'

# B. Without CLAUDE.local.md: the built CLAUDE.md goes to the backup
$h2 = New-Home
& $ps 'install.ps1' $h2 @('-Rules', 'basic', '-Yes', '-NoPlugins') | Out-Null
& $ps 'uninstall.ps1' $h2 @('-Yes') | Out-Null
$bak2 = @(Get-ChildItem "$h2\.claude\backups" -Directory -Filter 'harness-uninstall-*')
Check (-not (Test-Path "$h2\.claude\CLAUDE.md") -and (& $read "$($bak2[0].FullName)\.claude\CLAUDE.md") -match '^<!-- ai-cli-harness ') 'B: built CLAUDE.md moved to the backup'

# C. A CLAUDE.md the harness did not build is left alone
$h3 = New-Home
[IO.File]::WriteAllText("$h3\.claude\CLAUDE.md", '# mine', $utf8)
& $ps 'uninstall.ps1' $h3 @('-Yes') | Out-Null
Check ((& $read "$h3\.claude\CLAUDE.md") -eq '# mine') 'C: foreign CLAUDE.md kept'

# D. Shortcuts: only one that targets AI-CLI-Harness.exe is removed
$h4 = New-Home
& $ps 'install.ps1' $h4 @('-Rules', 'basic', '-Yes', '-NoPlugins') | Out-Null
$wsh = New-Object -ComObject WScript.Shell
$lnkName = [regex]::Unescape('AI CLI \ud558\ub124\uc2a4.lnk')  # this file has no BOM: keep it ASCII
$startLnk = "$h4\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\$lnkName"; $deskLnk = "$h4\Desktop\$lnkName"
New-Item -ItemType Directory -Force (Split-Path $startLnk), (Split-Path $deskLnk) | Out-Null
$sc = $wsh.CreateShortcut($startLnk); $sc.TargetPath = "$h4\AI-CLI-Harness.exe"; $sc.Save()
$sc = $wsh.CreateShortcut($deskLnk); $sc.TargetPath = "$h4\other.exe"; $sc.Save()
& $ps 'uninstall.ps1' $h4 @('-Yes') | Out-Null
Check (-not (Test-Path $startLnk)) 'D: harness shortcut removed'
Check (Test-Path $deskLnk) 'D: unrelated same-named shortcut kept'

if ($fail) { "temp homes kept for inspection: $h $h2 $h3 $h4"; "$fail check(s) failed"; exit 1 }
Remove-Item -Recurse -Force $h, $h2, $h3, $h4
'all checks OK'
