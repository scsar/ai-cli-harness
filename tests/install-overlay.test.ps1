# Temp-home checks for the CLAUDE.local.md overlay + version stamp (install.ps1, sync-harness.ps1).
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\install-overlay.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
# Child installers print Korean; read their output as UTF-8 regardless of the machine's code page (CI runners are en-US).
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$utf8 = New-Object System.Text.UTF8Encoding $false
$fail = 0
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }
function New-Home($claudeMd) {
    $h = Join-Path $env:TEMP "harness-overlay-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    New-Item -ItemType Directory -Force "$h\.claude", "$h\.codex" | Out-Null
    if ($claudeMd) { [IO.File]::WriteAllText("$h\.claude\CLAUDE.md", $claudeMd, $utf8) }
    $h
}
function Install($h, $rules, [switch]$Interactive, $answers) {
    $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $Pkg 'install.ps1'), '-HomeDir', $h, '-Rules', $rules)
    if ($Interactive) { $answers | powershell @a 2>&1 | Out-String } else { powershell @a -Yes 2>&1 | Out-String }
}
function Sync($h, [switch]$Rebuild) {
    $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "$h\.claude\sync-harness.ps1", '-HomeDir', $h)
    if ($Rebuild) { $a += '-Rebuild' }
    # Temp homes never have Codex hook trust: drop that expected WARN and the warning count line.
    (powershell @a 2>&1 | Where-Object { "$_" -notmatch '^WARN codex hook not trusted|^\d+ warning\(s\)(?: \(|$)' }) -join "`n"
}
$read = { param($f) [IO.File]::ReadAllText($f, $utf8) }
$ver = [regex]::Escape('v' + (& $read (Join-Path $Pkg 'VERSION')).Trim())

# A. Foreign CLAUDE.md, -Yes: not moved, backed up, CLAUDE.md built + stamped
$h = New-Home '# my own rules'
$out = Install $h dev
Check (-not (Test-Path "$h\.claude\CLAUDE.local.md")) 'A: -Yes does not move a foreign CLAUDE.md'
Check ($out -match '옮기지 않았습니다') 'A: says it was not moved'
$md = & $read "$h\.claude\CLAUDE.md"
Check ($md -match "^<!-- ai-cli-harness $ver rules=dev blocks=meeting body=\w{12} -->") 'A: CLAUDE.md stamped (first dev install starts with meeting)'
Check ($md -notmatch 'my own rules') 'A: foreign rules replaced'
Check ((& $read "$h\.codex\AGENTS.md") -eq $md) 'A: AGENTS.md = CLAUDE.md'
Check ($out -match "rules: ai-cli-harness $ver \(dev \+ meeting\)") 'A: sync prints version'

# B. Overlay appended; sync idempotent
[IO.File]::WriteAllText("$h\.claude\CLAUDE.local.md", "- Always use tabs.`n", $utf8)
$out = Sync $h
$md = & $read "$h\.claude\CLAUDE.md"
Check ($out -match 'rebuilt' -and $md.TrimEnd().EndsWith('- Always use tabs.')) 'B: overlay appended at the end'
Check ($out -match '\+ CLAUDE\.local\.md' -and $out -notmatch 'WARN') 'B: sync reports overlay, no other WARN'
Check ((& $read "$h\.codex\AGENTS.md") -eq $md) 'B: AGENTS.md has the overlay'
$out = Sync $h
Check ($out -notmatch 'rebuilt' -and $out -notmatch 'WARN') 'B: second sync changes nothing'

# C. Hand edit: not overwritten, WARN; -Rebuild backs up, then rebuilds
[IO.File]::AppendAllText("$h\.claude\CLAUDE.md", "- hand edit`n", $utf8)
$out = Sync $h
Check ($out -match 'WARN .*edited by hand' -and (& $read "$h\.claude\CLAUDE.md") -match 'hand edit') 'C: hand edit kept, WARN'
$out = Sync $h -Rebuild
$bak = @(Get-ChildItem "$h\.claude\backups" -File -Filter 'CLAUDE.md-*' | Where-Object { (& $read $_.FullName) -match 'hand edit' })
Check ($bak.Count -ge 1) 'C: -Rebuild backed up the hand-edited file'
$md = & $read "$h\.claude\CLAUDE.md"
Check ($md -notmatch 'hand edit' -and $md -match 'Always use tabs') 'C: -Rebuild rebuilt from base + overlay'

# D. Reinstall with another rule set keeps the overlay
$out = Install $h unity
$md = & $read "$h\.claude\CLAUDE.md"
Check ((& $read "$h\.claude\CLAUDE.local.md") -eq "- Always use tabs.`n") 'D: reinstall leaves CLAUDE.local.md untouched'
Check ($md -match "^<!-- ai-cli-harness $ver rules=unity " -and $md -match 'Always use tabs' -and $md -match '### Unity') 'D: unity rules + overlay'

# E. Old harness CLAUDE.md (no stamp): replaced with a hint, not moved
$h2 = New-Home "# Global harness (shared by Claude Code, Codex, Antigravity CLI)`n- personal line`n"
$out = Install $h2 dev
Check ($out -match '이전 버전의 하네스 규칙' -and -not (Test-Path "$h2\.claude\CLAUDE.local.md")) 'E: old harness file -> hint, no move'

# F. Interactive: answer Y to install and Y to move
$h3 = New-Home '# my own rules'
$out = Install $h3 basic -Interactive "Y`nY`n"
Check ((Test-Path "$h3\.claude\CLAUDE.local.md") -and (& $read "$h3\.claude\CLAUDE.local.md") -eq '# my own rules') 'F: Y moves content to CLAUDE.local.md'
Check ((& $read "$h3\.claude\CLAUDE.md").TrimEnd().EndsWith('# my own rules')) 'F: moved rules appended to CLAUDE.md'

# G. -WhatIf changes nothing
$h4 = New-Home '# my own rules'
powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $h4 -Rules dev -WhatIf 2>&1 | Out-Null
Check ((& $read "$h4\.claude\CLAUDE.md") -eq '# my own rules' -and -not (Test-Path "$h4\.claude\CLAUDE.base.md")) 'G: -WhatIf changes nothing'

# H. Interactive: Y to install, Enter (empty) to the move question = move
$h5 = New-Home '# my own rules'
$out = Install $h5 basic -Interactive "Y`n`n"
Check ((Test-Path "$h5\.claude\CLAUDE.local.md") -and (& $read "$h5\.claude\CLAUDE.local.md") -eq '# my own rules') 'H: Enter moves content to CLAUDE.local.md'

# I. Interactive: N to the move question = not moved, and the warning says the rules stop applying
$h6 = New-Home '# my own rules'
$out = Install $h6 basic -Interactive "Y`nN`n"
Check (-not (Test-Path "$h6\.claude\CLAUDE.local.md")) 'I: N does not move'
Check ($out -match '더 이상 적용되지 않') 'I: warning says the rules no longer apply'

# J. No Claude Code: a home with only Codex still installs (claude and codex taken off PATH; node kept)
$h7 = Join-Path $env:TEMP "harness-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
New-Item -ItemType Directory -Force "$h7\.codex" | Out-Null
$oldPath = $env:PATH
$env:PATH = (@((Split-Path (Get-Command node).Source), "$env:SystemRoot\System32", "$env:SystemRoot\System32\WindowsPowerShell\v1.0") -join ';')
try { $out = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $h7 -Yes -NoPlugins 2>&1 | Out-String; $code = $LASTEXITCODE }
finally { $env:PATH = $oldPath }
Check ($code -eq 0 -and (Test-Path "$h7\.codex\AGENTS.md") -and (Test-Path "$h7\.codex\hooks.json")) 'J: Codex-only home installs rules and hooks'
Check ($out -match 'UNKNOWN codex hook trust' -and $out -match 'hooks UNKNOWN \(.*unknown: codex-trust\)') 'J: sync reports UNKNOWN codex trust when codex is off PATH'

# K. Claude-only home (without .codex/.gemini): skipped CLIs are named in hooks OK without triggering UNKNOWN
$h8 = Join-Path $env:TEMP "harness-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
New-Item -ItemType Directory -Force "$h8\.claude" | Out-Null
$null = Install $h8 dev
Remove-Item -Recurse -Force "$h8\.codex", "$h8\.gemini" -ErrorAction SilentlyContinue
$out = Sync $h8
Check ($out -match 'hooks OK \(skipped: \.codex, \.gemini\)' -and $out -notmatch 'UNKNOWN') 'K: Claude-only home reports hooks OK with skipped CLIs'

# L. Codex present on PATH, check-codex-hooks.js returns "note: could not check*" -> hooks UNKNOWN (unknown: codex-trust)
$h9 = New-Home ''
$null = Install $h9 dev
[IO.File]::WriteAllText("$h9\.claude\check-codex-hooks.js", "console.log('note: could not check codex hook trust (simulated)');`n", $utf8)
$fakeBin = Join-Path $env:TEMP "harness-bin-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
New-Item -ItemType Directory -Force $fakeBin | Out-Null
[IO.File]::WriteAllText("$fakeBin\codex.cmd", "@echo off`r`nexit /b 0`r`n", $utf8)
$oldPath = $env:PATH
$env:PATH = "$fakeBin;$oldPath"
try { $out = powershell -NoProfile -ExecutionPolicy Bypass -File "$h9\.claude\sync-harness.ps1" -HomeDir $h9 -NoUpdateCheck 2>&1 | Out-String }
finally { $env:PATH = $oldPath }
Check ($out -match 'note: could not check codex hook trust \(simulated\)' -and $out -notmatch 'UNKNOWN codex hook trust' -and $out -match 'hooks UNKNOWN \(.*unknown: codex-trust\)') 'L: check-codex-hooks note: could not check* yields hooks UNKNOWN'

# M. A self-check that writes to stderr must end in the WARN path, not abort sync under $ErrorActionPreference='Stop'
$h10 = New-Home ''
$null = Install $h10 dev
[IO.File]::WriteAllText("$h10\.claude\guard-hook.test.js", "console.error('boom');`nprocess.exit(1);`n", $utf8)
$out = powershell -NoProfile -ExecutionPolicy Bypass -File "$h10\.claude\sync-harness.ps1" -HomeDir $h10 -NoUpdateCheck 2>&1 | Out-String
Check ($out -match 'WARN guard-hook self-check failed' -and $out -match 'boom' -and $out -match '\d+ warning\(s\)') 'M: stderr from the guard self-check becomes a WARN, sync completes'

# N. A recorded empty plugin list stays empty; an explicit -Plugins beats a kept -NoPlugins
function New-Recorded($json) {
    $r = New-Home ''
    [IO.File]::WriteAllText("$r\.claude\CLAUDE.base.md", "<!-- ai-cli-harness v1.26.0 rules=dev -->`nx", $utf8)
    [IO.File]::WriteAllText("$r\.claude\harness-blocks.json", $json, $utf8)
    $r
}
$whatIf = { param($r, $extra) powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $r -Yes -WhatIf @extra 2>&1 | Out-String }
$h11 = New-Recorded '{"blocks":["meeting"],"pstack":true,"noPlugins":false,"plugins":[]}'
$out = & $whatIf $h11 @()
Check ($out -notmatch 'JuliusBrussee/caveman|DietrichGebert/ponytail') 'N: recorded plugins:[] does not bring caveman/ponytail back'
$h12 = New-Recorded '{"blocks":["meeting"],"pstack":false,"noPlugins":true,"plugins":[]}'
$out = & $whatIf $h12 @('-Plugins', 'caveman')
Check ($out -match 'JuliusBrussee/caveman' -and $out -notmatch 'DietrichGebert/ponytail') 'N: explicit -Plugins is not overridden by a kept -NoPlugins'

if ($fail) { "temp homes kept for inspection: $h $h2 $h3 $h4 $h5 $h6 $h7 $h8 $h9 $h10 $h11 $h12 $fakeBin"; "$fail check(s) failed"; exit 1 }
Remove-Item -Recurse -Force $h, $h2, $h3, $h4, $h5, $h6, $h7, $h8, $h9, $h10, $h11, $h12, $fakeBin
'all checks OK'
