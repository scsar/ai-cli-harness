# Temp-home checks for domain blocks (install.ps1 -Add, -Rules unity compatibility, harness-blocks.json, sync stamp).
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\blocks.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$utf8 = New-Object System.Text.UTF8Encoding $false
$fail = 0
$homes = @()
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }
function Install([string[]]$extra) {
    $h = Join-Path $env:TEMP "harness-blocks-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    New-Item -ItemType Directory -Force "$h\.claude" | Out-Null
    $script:homes += $h
    $out = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $h -Yes -NoPlugins @extra 2>&1 | Out-String
    @{ home = $h; out = $out; exit = $LASTEXITCODE }
}
$read = { param($f) [IO.File]::ReadAllText($f, $utf8) }
$body = { param($h) (& $read "$h\.claude\CLAUDE.base.md") -replace '^<!-- [^\n]*-->\n', '' }
$blocksOf = { param($h) @(((& $read "$h\.claude\harness-blocks.json") | ConvertFrom-Json).blocks) }

# A. -Rules unity == -Rules dev -Add unity (same body), stamps differ only in rules=
$u = Install @('-Rules', 'unity'); $d = Install @('-Rules', 'dev', '-Add', 'unity')
Check ($u.exit -eq 0 -and $d.exit -eq 0) 'A: both installs exit 0'
Check ((& $body $u.home) -eq (& $body $d.home)) 'A: -Rules unity body = dev + unity block'
Check ((& $read "$($u.home)\.claude\CLAUDE.base.md") -match '^<!-- ai-cli-harness v\S+ rules=unity blocks=unity -->') 'A: unity stamp lists the block'
Check ((& $read "$($d.home)\.claude\CLAUDE.base.md") -match '^<!-- ai-cli-harness v\S+ rules=dev blocks=unity -->') 'A: dev -Add unity stamp'
Check (@(& $blocksOf $u.home) -join ',' -eq 'unity') 'A: harness-blocks.json = [unity]'
Check ((& $body $u.home) -match '### Unity' -and (& $body $u.home) -notmatch '<!-- BLOCKS -->') 'A: unity section in, marker gone'

# B. Plain dev: no block text, no marker, empty block list
$p = Install @('-Rules', 'dev')
Check ((& $body $p.home) -notmatch '### Unity|<!-- BLOCKS -->') 'B: dev has no blocks and no marker'
Check (@(& $blocksOf $p.home).Count -eq 0) 'B: harness-blocks.json is empty'
Check ((& $read "$($p.home)\.claude\CLAUDE.base.md") -match '^<!-- ai-cli-harness v\S+ rules=dev -->') 'B: no blocks= in stamp'
Check ($p.out -notmatch 'update check skipped|update: ai-cli-harness') 'B: -NoPlugins install skips the update check'

# C. basic takes blocks too; unknown block stops before changing anything
$b = Install @('-Rules', 'basic', '-Add', 'unity')
Check ((& $body $b.home) -match '### Unity' -and (& $body $b.home) -notmatch '<!-- BLOCKS -->') 'C: basic + block filled'
$x = Install @('-Rules', 'dev', '-Add', 'nosuchblock')
Check ($x.exit -ne 0 -and $x.out -match 'nosuchblock' -and -not (Test-Path "$($x.home)\.claude\CLAUDE.base.md")) 'C: unknown block stops, nothing written'

# E. meeting block: rule text and the reminder line come only with -Add meeting
$m = Install @('-Rules', 'basic', '-Add', 'meeting')
Check ((& $body $m.home) -match '### Check-in meetings' -and (& $read "$($m.home)\.claude\harness-reminder.md") -match 'Check-in meeting') 'E: meeting block adds rules and reminder line'
Check ((& $body $p.home) -notmatch 'Check-in meeting' -and (& $read "$($p.home)\.claude\harness-reminder.md") -notmatch 'Check-in meeting') 'E: no meeting without the block'

# D. sync keeps the block stamp and reports it; a second sync changes nothing
$s1 = powershell -NoProfile -ExecutionPolicy Bypass -File "$($d.home)\.claude\sync-harness.ps1" -HomeDir $d.home 2>&1 | Out-String
$md = & $read "$($d.home)\.claude\CLAUDE.md"
Check ($md -match '^<!-- ai-cli-harness v\S+ rules=dev blocks=unity body=\w{12} -->') 'D: CLAUDE.md stamp keeps blocks'
Check ($s1 -match 'rules: ai-cli-harness v\S+ \(dev \+ unity\)') 'D: sync reports the blocks'
$s2 = powershell -NoProfile -ExecutionPolicy Bypass -File "$($d.home)\.claude\sync-harness.ps1" -HomeDir $d.home 2>&1 | Out-String
Check ($s2 -notmatch 'rebuilt:|WARN .*edited by hand') 'D: second sync leaves CLAUDE.md alone'

if ($fail) { "temp homes kept for inspection: $($homes -join ' ')"; "$fail check(s) failed"; exit 1 }
Remove-Item -Recurse -Force $homes
'all checks OK'
