# Temp-home check for install.ps1 -Strict: Claude deny rules added once, user rules kept, uninstall removes only ours.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\strict.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
$fail = 0
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }
function New-Home($settings) {
    $h = Join-Path $env:TEMP "harness-strict-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    New-Item -ItemType Directory -Force "$h\.claude", "$h\.codex" | Out-Null
    if ($settings) { [IO.File]::WriteAllText("$h\.claude\settings.json", $settings, $utf8) }
    $h
}
$ps = { param($script, $h, [string[]]$more) powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg $script) -HomeDir $h @more 2>&1 | Out-String }
$perm = { param($h) ([IO.File]::ReadAllText("$h\.claude\settings.json", $utf8) | ConvertFrom-Json).permissions }

# A. The user already denies .env and rm; -Strict adds the rest once and records only what it added
$h = New-Home '{"permissions":{"allow":["Bash(npm test)"],"deny":["Read(//**/.env)","Bash(rm *)"]}}'
& $ps 'install.ps1' $h @('-Rules', 'dev', '-Yes', '-NoPlugins', '-Strict') | Out-Null
$p = & $perm $h
Check (@($p.deny).Count -eq 17 -and @($p.deny | Select-Object -Unique).Count -eq 17) 'A: 15 strict rules added next to the 2 user rules, no duplicates'
Check ($p.deny -contains 'Bash(git push --force *)' -and $p.deny -contains 'Read(~/.ssh/**)' -and $p.deny -contains 'Edit(//**/*.prefab)') 'A: secret, Unity and git rules present'
Check (@($p.allow) -contains 'Bash(npm test)') 'A: user allow rule kept'
$rec = ([IO.File]::ReadAllText("$h\.claude\harness-strict.json", $utf8) | ConvertFrom-Json).added
Check (@($rec).Count -eq 15 -and $rec -notcontains 'Read(//**/.env)') 'A: record lists only the rules the harness added'

& $ps 'install.ps1' $h @('-Rules', 'dev', '-Yes', '-NoPlugins', '-Strict') | Out-Null
Check (@((& $perm $h).deny).Count -eq 17) 'A: second -Strict install adds nothing'

& $ps 'uninstall.ps1' $h @('-Yes') | Out-Null
$p = & $perm $h
Check (@($p.deny).Count -eq 2 -and $p.deny -contains 'Read(//**/.env)' -and $p.deny -contains 'Bash(rm *)') 'A: uninstall removes only the harness rules'
Check (@($p.allow) -contains 'Bash(npm test)' -and -not (Test-Path "$h\.claude\harness-strict.json")) 'A: allow kept, record moved to the backup'

# B. Without -Strict nothing is denied; -WhatIf -Strict writes nothing
$h2 = New-Home ''
& $ps 'install.ps1' $h2 @('-Rules', 'basic', '-Yes', '-NoPlugins') | Out-Null
Check (-not (& $perm $h2) -or -not (& $perm $h2).deny) 'B: plain install adds no deny rules'
& $ps 'install.ps1' $h2 @('-Rules', 'basic', '-NoPlugins', '-Strict', '-WhatIf') | Out-Null
Check (-not (Test-Path "$h2\.claude\harness-strict.json") -and -not ((& $perm $h2) -and (& $perm $h2).deny)) 'B: -WhatIf -Strict changes nothing'

# C. Sync notes a Codex config that turns its sandbox off
[IO.File]::WriteAllText("$h2\.codex\config.toml", "model = `"x`"`nsandbox_mode = `"danger-full-access`"`n", $utf8)
$out = powershell -NoProfile -ExecutionPolicy Bypass -File "$h2\.claude\sync-harness.ps1" -HomeDir $h2 -NoUpdateCheck 2>&1 | Out-String
Check ($out -match 'note: .*danger-full-access') 'C: sync notes Codex danger-full-access'

# D. A reinstall without -Strict (the .bat files) keeps it; -Strict:$false turns it off: only the harness rules go,
# the user's stay, the record goes
$h3 = New-Home '{"permissions":{"deny":["Bash(rm *)"]}}'
& $ps 'install.ps1' $h3 @('-Rules', 'dev', '-Yes', '-NoPlugins', '-Strict') | Out-Null
$before = @((& $perm $h3).deny).Count
$keep = & $ps 'install.ps1' $h3 @('-Rules', 'dev', '-Yes', '-NoPlugins')
Check ($before -gt 1 -and @((& $perm $h3).deny).Count -eq $before -and (Test-Path "$h3\.claude\harness-strict.json") -and $keep -match '-Strict') 'D: reinstall without -Strict keeps strict and says so'
# -Strict:$false binds only in PowerShell itself (powershell -File passes it as text), as in the README.
& (Join-Path $Pkg 'install.ps1') -HomeDir $h3 -Rules dev -Yes -NoPlugins -Strict:$false *> $null
$p = & $perm $h3
Check (@($p.deny).Count -eq 1 -and $p.deny -contains 'Bash(rm *)') 'D: -Strict:$false removes only the strict rules'
Check (-not (Test-Path "$h3\.claude\harness-strict.json")) 'D: strict record removed (guard back to ask)'

# E. Sync backs up a hand-edited AGENTS.md before replacing it; an intact copy is replaced without a backup
[IO.File]::WriteAllText("$h3\.codex\AGENTS.md", "my own codex rules`n", $utf8)
$out = powershell -NoProfile -ExecutionPolicy Bypass -File "$h3\.claude\sync-harness.ps1" -HomeDir $h3 -NoUpdateCheck 2>&1 | Out-String
$bak = @(Get-ChildItem "$h3\.claude\backups" -Recurse -Filter AGENTS.md | Where-Object { $_.FullName -match 'harness-sync-' })
Check ($bak.Count -eq 1 -and [IO.File]::ReadAllText($bak[0].FullName, $utf8) -eq "my own codex rules`n" -and $out -match 'backed up edited') 'E: edited AGENTS.md backed up first'
powershell -NoProfile -ExecutionPolicy Bypass -File "$h3\.claude\sync-harness.ps1" -HomeDir $h3 -NoUpdateCheck 2>&1 | Out-Null
Check (@(Get-ChildItem "$h3\.claude\backups" -Recurse -Filter AGENTS.md | Where-Object { $_.FullName -match 'harness-sync-' }).Count -eq 1) 'E: intact copy replaced without a new backup'

if ($fail) { "temp homes kept for inspection: $h $h2 $h3"; "$fail check(s) failed"; exit 1 }
Remove-Item -Recurse -Force $h, $h2, $h3
'all checks OK'
