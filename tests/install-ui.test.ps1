# Checks the window-choice -> install.ps1 argument mapping in install-ui.ps1 (no window is opened).
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\install-ui.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$fail = 0
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }
. (Join-Path $Pkg 'install-ui.ps1')

function Fmt($r, $b, $s, $np = $false, $ps = $false) { Format-InstallArgs (Get-InstallArgs $r $b $s $np $ps) }
# Off choices are passed too (install.ps1 keeps whatever it is not given).
Check ((Fmt 'basic' @() $false) -eq "-Add '' -NoPlugins:`$false -Pstack:`$false -Rules basic -Strict:`$false") 'A: nothing picked passes every option off'
Check ((Fmt 'dev' @('web', 'data') $false) -match '^-Add web,data .*-Rules dev') 'B: dev + two blocks'
Check ((Fmt 'basic' @('office') $true) -match '^-Add office .*-Strict$') 'C: block + strict'
Check ((Fmt 'dev' @($null) $true) -match "^-Add '' .*-Strict$") 'D: empty block list'
# E: every block file is listed in both install windows
$src = [IO.File]::ReadAllText((Join-Path $Pkg 'install-ui.ps1'))
$app = [IO.File]::ReadAllText((Join-Path $Pkg 'app\HarnessApp.cs'))
foreach ($f in Get-ChildItem (Join-Path $Pkg 'harness\blocks') -Filter *.md) {
    $name = [regex]::Escape($f.BaseName)
    Check ($src -match "(?m)^\s+$name\s+= '") "E: description for $($f.BaseName)"
    Check ($app -match ('new\[\]\s*\{\s*"' + $name + '",')) "E: Windows app lists $($f.BaseName)"
}
# F: install.ps1 binds the arguments when splatted in-process, the way the window calls it (dry run in a temp home)
$h = Join-Path $env:TEMP "harness-ui-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
New-Item -ItemType Directory -Force "$h\.claude" | Out-Null
$a = Get-InstallArgs 'dev' @('web', 'office') $true $true
$err = $null; $global:LASTEXITCODE = 99
try { & (Join-Path $Pkg 'install.ps1') @a -HomeDir $h -Yes -WhatIf *> $null } catch { $err = $_ }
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
Check ((Fmt 'basic' @() $false $true) -match '-NoPlugins -') 'H: no-plugins checkbox'
Check ((Fmt 'basic' @('autonomous', 'web') $false) -match '^-Add web ') 'I: basic drops autonomous'
Check ((Fmt 'dev' @('autonomous') $false) -match '^-Add autonomous ') 'I: dev keeps autonomous'
Check ((Fmt 'dev' @() $false $false $true) -match '-Pstack -') 'J: dev passes -Pstack'
Check ((Fmt 'basic' @() $false $false $true) -match '-Pstack:\$false') 'J: basic drops pstack'
# G2: pstack and no-plugins choices come back in the window
[IO.File]::WriteAllText("$h\.claude\harness-blocks.json", '{"blocks":[],"pstack":true,"noPlugins":true}', $utf8)
$c = Get-PreviousChoice $h
Check ($c.Pstack -and $c.NoPlugins) 'G2: pstack and no-plugins read back'
# G3 (Get-PreviousChoice only): 1.8.x recorded no noPlugins, so nothing is downloaded until the user turns plugins on
[IO.File]::WriteAllText("$h\.claude\CLAUDE.base.md", "<!-- ai-cli-harness v1.8.1 rules=dev -->`nx", $utf8)
[IO.File]::WriteAllText("$h\.claude\harness-blocks.json", '{"blocks":[]}', $utf8)
New-Item -ItemType Directory -Force "$h\.claude\plugins" | Out-Null
[IO.File]::WriteAllText("$h\.claude\plugins\installed_plugins.json", '{"version":2,"plugins":{"caveman@caveman":[{"scope":"user"}]}}', $utf8)
$c = Get-PreviousChoice $h
Check ($c.NoPlugins -and $c.LegacyNoPlugins) 'G3: 1.8.x home = no-plugins, even with caveman installed'
[IO.File]::WriteAllText("$h\.claude\harness-blocks.json", '{"blocks":[],"noPlugins":false}', $utf8)
Check (-not (Get-PreviousChoice $h).NoPlugins) 'G3: a recorded choice wins'
[IO.File]::WriteAllText("$h\.claude\harness-blocks.json", '{"blocks":[],"noPlugins":false,"plugins":["ponytail"]}', $utf8)
Check ((@((Get-PreviousChoice $h).Plugins) -join ',') -eq 'ponytail') 'G3: the plugin choice reads back'
Check (-not (Get-PreviousChoice (Join-Path $h 'none')).NoPlugins) 'G3: a fresh home = plugins'
Check ((Get-PreviousChoice $h).PluginsRecorded) 'G3: a recorded plugin list is flagged'
[IO.File]::WriteAllText("$h\.claude\harness-blocks.json", '{"blocks":[],"noPlugins":false,"plugins":[]}', $utf8)
$c = Get-PreviousChoice $h
Check ($c.PluginsRecorded -and @($c.Plugins).Count -eq 0) 'G3: a recorded empty plugin list is not "no record"'
[IO.File]::WriteAllText("$h\.claude\harness-blocks.json", '{"blocks":[],"noPlugins":false}', $utf8)
Check (-not (Get-PreviousChoice $h).PluginsRecorded) 'G3: no plugins key = not recorded'
# K: turning everything off in the window really turns it off (a temp home installed with web + strict)
$k = Join-Path $env:TEMP "harness-ui-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
New-Item -ItemType Directory -Force "$k\.claude" | Out-Null
$null = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $k -Yes -NoPlugins -Rules dev -Add web -Strict 2>&1
$a = Get-InstallArgs 'dev' @() $false $true
& (Join-Path $Pkg 'install.ps1') @a -HomeDir $k -Yes *> $null
$kb = [IO.File]::ReadAllText("$k\.claude\harness-blocks.json") | ConvertFrom-Json
Check (@($kb.blocks).Count -eq 0 -and -not (Test-Path "$k\.claude\harness-strict.json")) 'K: window with nothing checked removes blocks and strict'
# The in-process install's sync can hold .codex for a moment after it returns.
for ($i = 0; $i -lt 20 -and (Test-Path $k); $i++) { Remove-Item -Recurse -Force $k -ErrorAction SilentlyContinue; if (Test-Path $k) { Start-Sleep -Milliseconds 250 } }
Remove-Item -Recurse -Force $h

if ($fail) { "$fail check(s) failed"; exit 1 } else { 'all checks OK' }
