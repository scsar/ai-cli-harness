# Temp-home check for update-harness.ps1 (no network): update from a locally built release zip.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\update.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$t = Join-Path $env:TEMP "harness-update-test-$(Get-Date -Format 'yyyyMMddHHmmss')"
$h = "$t\home"; $fail = 0
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }
$ps = 'powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File'
$stamp = { [IO.File]::ReadAllText("$h\.claude\CLAUDE.md") -split "`n" | Select-Object -First 1 }

# Release zip of the working tree: tracked and new (untracked, not ignored) files under ai-cli-harness-9.9.9\.
$src = "$t\src\ai-cli-harness-9.9.9"
New-Item -ItemType Directory -Force $src | Out-Null
Push-Location $Pkg
$enc = [Console]::OutputEncoding; [Console]::OutputEncoding = [Text.Encoding]::UTF8  # Korean file names
$files = @(git -c core.quotepath=false ls-files --cached --others --exclude-standard); [Console]::OutputEncoding = $enc
foreach ($f in $files) {
    if (-not (Test-Path -LiteralPath $f)) { continue }
    $d = Join-Path $src (Split-Path $f); New-Item -ItemType Directory -Force $d | Out-Null
    Copy-Item -LiteralPath $f (Join-Path $src $f) -Force
}
Pop-Location
[IO.File]::WriteAllText("$src\VERSION", "9.9.9`n")
$zip = "$t\ai-cli-harness-9.9.9.zip"
Compress-Archive -Path $src -DestinationPath $zip
$bad = "$t\bad\ai-cli-harness-9.9.9"
New-Item -ItemType Directory -Force $bad | Out-Null
[IO.File]::WriteAllText("$bad\VERSION", "9.9.9`n")
Compress-Archive -Path $bad -DestinationPath "$t\bad.zip"

New-Item -ItemType Directory -Force "$h\.claude" | Out-Null
& $ps[0] $ps[1..4] (Join-Path $Pkg 'install.ps1') -HomeDir $h -Rules dev -Add web -Yes -NoPlugins | Out-Null
Check ($LASTEXITCODE -eq 0) 'install exit 0'
$before = & $stamp
$upd = Join-Path $h '.claude\update-harness.ps1'
Check (Test-Path $upd) 'install copied update-harness.ps1'

# Wrong tag and zip without install.ps1 change nothing.
& $ps[0] $ps[1..4] $upd -HomeDir $h -ZipPath $zip -Tag v9.9.8 -Yes | Out-Null
Check ($LASTEXITCODE -ne 0 -and (& $stamp) -eq $before) 'wrong tag: exit non-zero, stamp unchanged'
& $ps[0] $ps[1..4] $upd -HomeDir $h -ZipPath "$t\bad.zip" -Tag v9.9.9 -Yes | Out-Null
Check ($LASTEXITCODE -ne 0 -and (& $stamp) -eq $before) 'zip without install.ps1: exit non-zero, stamp unchanged'

# Like the app: no console (a child powershell then writes the OEM code page, even from a UTF-8 terminal) and UTF-8 decoding
# (HarnessApp sets the private field). The match runs in that host and only ASCII comes back, so this side cannot garble it.
$cmd = "[Console].GetField('_outputEncoding', [Reflection.BindingFlags]'NonPublic,Static').SetValue(`$null, (New-Object Text.UTF8Encoding `$false))
`$o = & '$upd' -HomeDir '$h' -ZipPath '$zip' -Tag v9.9.9 -Yes *>&1 | Out-String
'code=' + `$LASTEXITCODE + ' korean=' + (`$o -match '설치 완료')"
$si = New-Object Diagnostics.ProcessStartInfo 'powershell', ('-NoProfile -ExecutionPolicy Bypass -EncodedCommand ' + [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd)))
$si.UseShellExecute = $false; $si.CreateNoWindow = $true; $si.RedirectStandardOutput = $true
$p = [Diagnostics.Process]::Start($si); $r = $p.StandardOutput.ReadToEnd(); $p.WaitForExit()
Check ($r -match 'code=0 ') 'update exit 0'
Check ($r -match 'korean=True') 'install.ps1 Korean output readable in an app-like host'
Check ((& $stamp) -match '^<!-- ai-cli-harness v9\.9\.9') 'CLAUDE.md stamp is v9.9.9'
$bj = [IO.File]::ReadAllText("$h\.claude\harness-blocks.json") | ConvertFrom-Json
Check (@($bj.blocks) -contains 'web' -and $bj.noPlugins -eq $true) 'block web and -NoPlugins kept'
Check ((& $stamp) -match 'rules=dev') 'rules dev kept'
Check (@(Get-ChildItem "$h\.claude\backups" -Directory -Filter 'harness-install-*').Count -ge 2) 'update made a new install backup'
Check (Test-Path $upd) 'update-harness.ps1 still installed'

if ($fail) { "temp folder kept for inspection: $t"; "$fail check(s) failed"; exit 1 }
Remove-Item -Recurse -Force $t
'all checks OK'
