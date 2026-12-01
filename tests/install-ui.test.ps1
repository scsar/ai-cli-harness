# Checks the window-choice -> install.ps1 argument mapping in install-ui.ps1 (no window is opened).
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\install-ui.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$fail = 0
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }
. (Join-Path $Pkg 'install-ui.ps1')

function Fmt($r, $b, $s) { Format-InstallArgs (Get-InstallArgs $r $b $s) }
Check ((Fmt 'basic' @() $false) -eq '-Rules basic') 'A: nothing picked'
Check ((Fmt 'dev' @('web', 'data') $false) -eq '-Add web,data -Rules dev') 'B: dev + two blocks'
Check ((Fmt 'basic' @('office') $true) -eq '-Add office -Rules basic -Strict') 'C: block + strict'
Check ((Fmt 'dev' @($null) $true) -eq '-Rules dev -Strict') 'D: empty block list'
# E: every block file has a Korean description in the window
$src = [IO.File]::ReadAllText((Join-Path $Pkg 'install-ui.ps1'))
foreach ($f in Get-ChildItem (Join-Path $Pkg 'harness\blocks') -Filter *.md) {
    Check ($src -match "(?m)^\s+$($f.BaseName)\s+= '") "E: description for $($f.BaseName)"
}
# F: install.ps1 binds the arguments when splatted in-process, the way the window calls it (dry run in a temp home)
$h = Join-Path $env:TEMP "harness-ui-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
New-Item -ItemType Directory -Force "$h\.claude" | Out-Null
$a = Get-InstallArgs 'dev' @('web', 'office') $true
$err = $null
try { & (Join-Path $Pkg 'install.ps1') @a -HomeDir $h -Yes -NoPlugins -WhatIf *> $null } catch { $err = $_ }
Check (-not $err) "F: install.ps1 accepts the splatted arguments $err"
Remove-Item -Recurse -Force $h

if ($fail) { "$fail check(s) failed"; exit 1 } else { 'all checks OK' }
