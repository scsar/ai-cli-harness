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
$err = $null; $global:LASTEXITCODE = 99
try { & (Join-Path $Pkg 'install.ps1') @a -HomeDir $h -Yes -NoPlugins -WhatIf *> $null } catch { $err = $_ }
Check (-not $err -and $LASTEXITCODE -eq 0) "F: install.ps1 accepts the splatted arguments and exits 0 $err"
# F2: a failing install reaches the window's exit code (an unknown block stops install.ps1 with exit 1)
$bad = @{ Rules = 'dev'; Add = 'nosuchblock' }
try { & (Join-Path $Pkg 'install.ps1') @bad -HomeDir $h -Yes -NoPlugins -WhatIf *> $null } catch { }
Check ($LASTEXITCODE -eq 1) 'F2: failed install gives exit code 1'
# G: the window starts from the current install
Check ((Get-PreviousChoice $h).Rules -eq 'basic' -and -not (Get-PreviousChoice $h).Strict) 'G: empty home = basic, no blocks, no strict'
$utf8 = New-Object System.Text.UTF8Encoding $false
[IO.File]::WriteAllText("$h\.claude\CLAUDE.base.md", "<!-- ai-cli-harness v1.3.0 rules=dev blocks=web,data -->`nx", $utf8)
[IO.File]::WriteAllText("$h\.claude\harness-blocks.json", '{"blocks":["web","data"]}', $utf8)
[IO.File]::WriteAllText("$h\.claude\harness-strict.json", '{"added":[]}', $utf8)
$c = Get-PreviousChoice $h
Check ($c.Rules -eq 'dev' -and ($c.Blocks -join ',') -eq 'web,data,meeting' -and $c.Strict) 'G: dev + web,data + strict read back, meeting kept for pre-1.5.0'
[IO.File]::WriteAllText("$h\.claude\CLAUDE.base.md", "<!-- ai-cli-harness v1.2.2 rules=unity -->`nx", $utf8)
Remove-Item "$h\.claude\harness-blocks.json"
$c = Get-PreviousChoice $h
Check ($c.Rules -eq 'dev' -and ($c.Blocks -join ',') -eq 'unity,meeting') 'G: legacy rules=unity = dev + unity (+ meeting)'
[IO.File]::WriteAllText("$h\.claude\CLAUDE.base.md", "<!-- ai-cli-harness v1.5.0 rules=dev -->`nx", $utf8)
[IO.File]::WriteAllText("$h\.claude\harness-blocks.json", '{"blocks":[]}', $utf8)
Check (@((Get-PreviousChoice $h).Blocks).Count -eq 0) 'G: 1.5.0 install without meeting stays without'
Check (-not (Get-PreviousChoice $h).Fresh -and (Get-PreviousChoice (Join-Path $h 'none')).Fresh) 'G: Fresh only without a previous install'
[IO.File]::WriteAllText("$h\.claude\CLAUDE.base.md", "<!-- ai-cli-harness v1 rules=dev -->`nx", $utf8)
$err = $null; try { $c = Get-PreviousChoice $h } catch { $err = $_ }
Check (-not $err -and $c.Rules -eq 'dev') 'G: odd version stamp does not throw'
[IO.File]::WriteAllText("$h\.claude\CLAUDE.base.md", "<!-- ai-cli-harness v1.4.1 rules=dev -->`nx", $utf8)
[IO.File]::WriteAllText("$h\.claude\harness-blocks.json", '{"blocks":["meeting"]}', $utf8)
Check (((Get-PreviousChoice $h).Blocks -join ',') -eq 'meeting') 'G: meeting not added twice'
Check ((Format-InstallArgs (Get-InstallArgs 'basic' @() $false $true)) -eq '-NoPlugins -Rules basic') 'H: no-plugins checkbox'
Check ((Format-InstallArgs (Get-InstallArgs 'basic' @('autonomous', 'web') $false)) -eq '-Add web -Rules basic') 'I: basic drops autonomous'
Check ((Format-InstallArgs (Get-InstallArgs 'dev' @('autonomous') $false)) -eq '-Add autonomous -Rules dev') 'I: dev keeps autonomous'
Check ((Format-InstallArgs (Get-InstallArgs 'dev' @() $false $false $true)) -match '-Pstack') 'J: dev passes -Pstack'
Check ((Format-InstallArgs (Get-InstallArgs 'basic' @() $false $false $true)) -notmatch '-Pstack') 'J: basic drops pstack'
Check ((Format-InstallArgs (Get-InstallArgs 'dev' @('autonomous') $false $false $true)) -eq '-Add autonomous -Rules dev') 'J: autonomous needs no -Pstack flag'
Remove-Item -Recurse -Force $h

if ($fail) { "$fail check(s) failed"; exit 1 } else { 'all checks OK' }
