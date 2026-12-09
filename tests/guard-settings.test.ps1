# Temp-home check for guard-settings.ps1 (non-interactive -Off / -On).
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\guard-settings.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$fail = 0
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }
$h = Join-Path $env:TEMP "harness-gs-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
New-Item -ItemType Directory -Force "$h\.claude" | Out-Null
$file = "$h\.claude\harness-local.json"
$utf8 = New-Object System.Text.UTF8Encoding $false
$gs = { param([string[]]$a) powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'guard-settings.ps1') -HomeDir $h @a 2>&1 | Out-String }
$cfg = { [IO.File]::ReadAllText($file, $utf8) | ConvertFrom-Json }

[IO.File]::WriteAllText($file, '{"allow":["^npm run build$"],"note":"mine"}', $utf8)
$null = & $gs @('-Off', 'sed-inplace,office-binary')
Check ($LASTEXITCODE -eq 0) '-Off exit 0'
$c = & $cfg
Check ((@($c.off) -join ',') -eq 'sed-inplace,office-binary') '-Off writes the off list'
Check ((@($c.allow) -join ',') -eq '^npm run build$' -and $c.note -eq 'mine') '-Off keeps allow and other keys'
$null = & $gs @('-Off', 'sed-inplace')
Check (@((& $cfg).off).Count -eq 2) '-Off twice adds no duplicate'
$null = & $gs @('-On', 'sed-inplace')
Check ((@((& $cfg).off) -join ',') -eq 'office-binary') '-On removes the rule'
$list = & (Join-Path $Pkg 'guard-settings.ps1') -HomeDir $h -List
Check (-not ($list | Where-Object Name -eq 'outside-project-write').Enabled) 'default-off rule listed as off'
$null = & $gs @('-On', 'outside-project-write')
Check ((@((& $cfg).on) -join ',') -eq 'outside-project-write' -and (@((& $cfg).off) -join ',') -eq 'office-binary') '-On on a default-off rule writes the on list'
$null = & $gs @('-On', 'OUTSIDE-PROJECT-WRITE')
Check ((@((& $cfg).on) -join ',') -ceq 'outside-project-write') '-On stores the canonical name whatever the case typed'
$null = & $gs @('-Off', 'outside-project-write')
Check (@((& $cfg).on).Count -eq 0 -and (@((& $cfg).off) -join ',') -eq 'office-binary') '-Off on a default-off rule empties the on list only'
$before = [IO.File]::ReadAllText($file)
$out = & $gs @('-Off', 'nosuchrule')
Check ($LASTEXITCODE -ne 0 -and $out -match 'nosuchrule' -and [IO.File]::ReadAllText($file) -eq $before) 'unknown rule stops, file unchanged'
$now = [datetime]::UtcNow
$recent = @{ time = $now.AddDays(-1).ToString('o'); rule = 'root-delete' } | ConvertTo-Json -Compress
$old = @{ time = $now.AddDays(-8).ToString('o'); rule = 'root-delete' } | ConvertTo-Json -Compress
[IO.File]::WriteAllLines("$h\.claude\guard-log.1.jsonl", [string[]]@($recent, $old, '{broken'), $utf8)
$list = & (Join-Path $Pkg 'guard-settings.ps1') -HomeDir $h -List
Check (($list | Where-Object Name -eq 'root-delete').Recent -eq 1) '-List includes the rotated log by itself'
[IO.File]::WriteAllLines("$h\.claude\guard-log.jsonl", [string[]]@($recent), $utf8)
$list = & (Join-Path $Pkg 'guard-settings.ps1') -HomeDir $h -List
Check (($list | Where-Object Name -eq 'root-delete').Recent -eq 2) '-List combines both logs and skips old or malformed records'
Check (-not ($list | Where-Object Name -eq 'root-delete').Hint) '-List: no hint under the threshold'
$five = @(1..5 | ForEach-Object { @{ time = $now.AddHours(-$_).ToString('o'); rule = 'sed-inplace' } | ConvertTo-Json -Compress })
[IO.File]::WriteAllLines("$h\.claude\guard-log.jsonl", [string[]]($five + @($recent)), $utf8)
$list = & (Join-Path $Pkg 'guard-settings.ps1') -HomeDir $h -List
Check (($list | Where-Object Name -eq 'sed-inplace').Hint) '-List: hint at the threshold for a rule that is on'
[IO.File]::WriteAllText($file, '{broken', $utf8)
$out = & $gs @('-Off', 'deploy')
Check ($LASTEXITCODE -ne 0 -and [IO.File]::ReadAllText($file) -eq '{broken') 'broken file is not overwritten'
# Every rule name the script offers is one the guard knows.
$names = [regex]::Matches([IO.File]::ReadAllText((Join-Path $Pkg 'guard-settings.ps1')), "(?m)^\s+'([a-z-]+)'\s+=") | ForEach-Object { $_.Groups[1].Value }
$guard = [IO.File]::ReadAllText((Join-Path $Pkg 'harness\guard-hook.js'))
Check ($names.Count -eq 16 -and -not ($names | Where-Object { $guard -notmatch "on\('$_'\)" })) 'rule names match the guard'
$jsOff = [regex]::Match($guard, "DEFAULT_OFF = \[([^\]]*)\]").Groups[1].Value
$psOff = [regex]::Match([IO.File]::ReadAllText((Join-Path $Pkg 'guard-settings.ps1')), '\$defaultOff = @\(([^)]*)\)').Groups[1].Value
Check ($jsOff -and $jsOff -eq $psOff) 'default-off list matches the guard'
$jsFreq = [regex]::Match($guard, 'const FREQUENT = (\d+);').Groups[1].Value
$psFreq = [regex]::Match([IO.File]::ReadAllText((Join-Path $Pkg 'guard-settings.ps1')), '\$frequent = (\d+)').Groups[1].Value
Check ($jsFreq -and $jsFreq -eq $psFreq) 'hint threshold matches the guard'

if ($fail) { "temp home kept for inspection: $h"; "$fail check(s) failed"; exit 1 }
Remove-Item -Recurse -Force $h
'all checks OK'
