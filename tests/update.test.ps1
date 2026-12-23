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
[IO.File]::WriteAllText("$src\AI-CLI-Harness.exe", 'dummy')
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

# Old downloads, an unrelated file and an existing desktop shortcut before the real update.
$pk = "$h\.claude\harness-package"
Get-ChildItem $pk -Directory | Remove-Item -Recurse -Force  # leftovers of the rejected zips above; they would count as the newest old version
New-Item -ItemType Directory -Force "$pk\1.0.0","$pk\1.1.0", "$pk\notes" | Out-Null
[IO.File]::WriteAllText("$pk\ai-cli-harness-1.0.0.zip", 'x'); [IO.File]::WriteAllText("$pk\keep.txt", 'keep')
(Get-Item "$pk\1.0.0").LastWriteTime = (Get-Date).AddDays(-20); (Get-Item "$pk\1.1.0").LastWriteTime = (Get-Date).AddDays(-10)
# An older version whose app is open (exe locked) must survive whole: Remove-Item -Recurse clears subfolders before it hits the exe.
New-Item -ItemType Directory -Force "$pk\0.9.0\tools" | Out-Null; [IO.File]::WriteAllText("$pk\0.9.0\AI-CLI-Harness.exe", 'dummy'); [IO.File]::WriteAllText("$pk\0.9.0\tools\install-checks.ps1", 'x')
(Get-Item "$pk\0.9.0").LastWriteTime = (Get-Date).AddDays(-30)
$lock = [IO.File]::Open("$pk\0.9.0\AI-CLI-Harness.exe", 'Open', 'Read', 'Read')
$startLnk = "$h\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\AI CLI Harness.lnk"; $deskLnk = "$h\Desktop\AI CLI Harness.lnk"
$wsh = New-Object -ComObject WScript.Shell
New-Item -ItemType Directory -Force "$h\Desktop" | Out-Null
$sc = $wsh.CreateShortcut($deskLnk); $sc.TargetPath = "$t\old\AI-CLI-Harness.exe"; $sc.Save()
New-Item -ItemType Directory -Force (Split-Path $startLnk) | Out-Null  # the first install above had no exe, so no Start menu shortcut; an update only retargets an existing one
$sc = $wsh.CreateShortcut($startLnk); $sc.TargetPath = "$t\old\AI-CLI-Harness.exe"; $sc.Save()

# Like the app: no console (a child powershell then writes the OEM code page, even from a UTF-8 terminal) and UTF-8 decoding
# (HarnessApp sets the private field). The match runs in that host and only ASCII comes back, so this side cannot garble it.
$cmd = "[Console].GetField('_outputEncoding', [Reflection.BindingFlags]'NonPublic,Static').SetValue(`$null, (New-Object Text.UTF8Encoding `$false))
`$o = & '$upd' -HomeDir '$h' -ZipPath '$zip' -Tag v9.9.9 -Yes *>&1 | Out-String
'code=' + `$LASTEXITCODE + ' korean=' + (`$o -match '설치 완료') + ' newapp=' + (`$o -match '새 앱: ')"
$si = New-Object Diagnostics.ProcessStartInfo 'powershell', ('-NoProfile -ExecutionPolicy Bypass -EncodedCommand ' + [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd)))
$si.UseShellExecute = $false; $si.CreateNoWindow = $true; $si.RedirectStandardOutput = $true
$p = [Diagnostics.Process]::Start($si); $r = $p.StandardOutput.ReadToEnd(); $p.WaitForExit()
$lock.Close()
Check ($r -match 'code=0 ') 'update exit 0'
Check ($r -match 'korean=True') 'install.ps1 Korean output readable in an app-like host'
Check ($r -match 'newapp=True') 'output has the "새 앱: " line'
Check ((& $stamp) -match '^<!-- ai-cli-harness v9\.9\.9') 'CLAUDE.md stamp is v9.9.9'
$newExe = @(Get-ChildItem $pk -Recurse -Filter 'AI-CLI-Harness.exe' | Where-Object { $_.FullName -match '\\9\.9\.9' })[0].FullName
Check ((Test-Path $startLnk) -and $wsh.CreateShortcut($startLnk).TargetPath -eq $newExe) 'Start menu shortcut targets the new exe'
Check ($wsh.CreateShortcut($deskLnk).TargetPath -eq $newExe) 'existing desktop shortcut retargeted'
Check ((Test-Path $newExe) -and (Test-Path "$pk\1.1.0") -and -not (Test-Path "$pk\1.0.0") -and (Test-Path "$pk\notes")) 'old versions: newest other kept, older removed, other folders untouched'
Check (-not (Test-Path "$pk\ai-cli-harness-1.0.0.zip") -and (Get-Content "$pk\keep.txt") -eq 'keep' -and (Test-Path $zip)) 'old zip removed, keep.txt and the outside zip untouched'
Check ((Test-Path "$pk\0.9.0\tools\install-checks.ps1")) 'old version with a running app skipped whole'
$bj = [IO.File]::ReadAllText("$h\.claude\harness-blocks.json") | ConvertFrom-Json
Check (@($bj.blocks) -contains 'web' -and $bj.noPlugins -eq $true) 'block web and -NoPlugins kept'
Check ((& $stamp) -match 'rules=dev') 'rules dev kept'
Check (@(Get-ChildItem "$h\.claude\backups" -Directory -Filter 'harness-install-*').Count -ge 2) 'update made a new install backup'
Check (Test-Path $upd) 'update-harness.ps1 still installed'

# Shortcut options: install.ps1 from the package copy (it has the dummy exe) into a second temp home.
$h2 = "$t\home2"; New-Item -ItemType Directory -Force "$h2\.claude" | Out-Null
$s2 = "$h2\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\AI CLI Harness.lnk"; $d2 = "$h2\Desktop\AI CLI Harness.lnk"
$exe2 = "$src\AI-CLI-Harness.exe"
function Install2($extra) {
    powershell -NoProfile -ExecutionPolicy Bypass -Command "& '$src\install.ps1' -HomeDir '$h2' -Rules dev -Yes -NoPlugins $extra" | Out-Null
    $LASTEXITCODE
}
Check ((Install2 '') -eq 0 -and (Test-Path $s2) -and -not (Test-Path $d2)) 'shortcuts a: first install makes the Start menu one only'
$sc = $wsh.CreateShortcut($s2); $sc.TargetPath = "$t\old\AI-CLI-Harness.exe"; $sc.Save()
$r = Install2 ''
"  [diag] exit=$r target=$($wsh.CreateShortcut($s2).TargetPath) exe2=$exe2 desk=$(Test-Path $d2)"
Check ($r -eq 0 -and $wsh.CreateShortcut($s2).TargetPath -eq $exe2 -and -not (Test-Path $d2)) 'shortcuts d: plain reinstall retargets the Start menu one, no desktop one'
Check ((Install2 '-DesktopShortcut') -eq 0 -and $wsh.CreateShortcut($d2).TargetPath -eq $exe2 -and (Test-Path $s2)) 'shortcuts b: -DesktopShortcut creates the desktop one'
Check ((Install2 '-StartMenuShortcut:$false -DesktopShortcut:$false') -eq 0 -and -not (Test-Path $s2) -and -not (Test-Path $d2)) 'shortcuts c: both off removes ours'
Check ((Install2 '') -eq 0 -and -not (Test-Path $s2) -and -not (Test-Path $d2)) 'shortcuts: plain reinstall after removal creates nothing'
$sc = $wsh.CreateShortcut($d2); $sc.TargetPath = "$t\other.exe"; $sc.Save()
Check ((Install2 '-DesktopShortcut:$false') -eq 0 -and (Test-Path $d2) -and $wsh.CreateShortcut($d2).TargetPath -eq "$t\other.exe") 'shortcuts c2: a same-named shortcut to another program is kept'
Check ((Install2 '-DesktopShortcut') -eq 0 -and $wsh.CreateShortcut($d2).TargetPath -eq "$t\other.exe") 'shortcuts c3: -DesktopShortcut does not take over a same-named shortcut'

if ($fail) { "temp folder kept for inspection: $t"; "$fail check(s) failed"; exit 1 }
Remove-Item -Recurse -Force $t
'all checks OK'
