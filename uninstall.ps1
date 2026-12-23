<#
.SYNOPSIS
  Remove the harness: its hooks, its files in ~/.claude, and the rule files it built. Everything else stays.
  Easiest way: double-click 제거하기.bat.
.EXAMPLE
  .\uninstall.ps1 -WhatIf      # show what would change, change nothing
  .\uninstall.ps1              # asks Y/N first
  .\uninstall.ps1 -Yes         # without the question
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [string]$HomeDir = $HOME,
    [switch]$Yes
)
$ErrorActionPreference = 'Stop'
$dry = [bool]$WhatIfPreference
$merge = Join-Path $PSScriptRoot 'tools\merge-config.js'
$utf8 = New-Object System.Text.UTF8Encoding $false

function Step($msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }
# Without a console a native stderr line becomes an error under 'Stop'; callers check $LASTEXITCODE.
function Invoke-Native([scriptblock]$Command) { $ErrorActionPreference = 'Continue'; & $Command }
function Stop-Uninstall($msg) { Write-Host "`n[중단] $msg" -ForegroundColor Yellow; exit 1 }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Stop-Uninstall 'Node.js가 필요합니다. 설치 때 쓴 Node.js가 지워졌다면 다시 설치한 뒤 실행하세요.' }

$claudeDir = Join-Path $HomeDir '.claude'
$hookFiles = @(@('.claude\settings.json', '.codex\hooks.json', '.gemini\config\hooks.json') | Where-Object { Test-Path (Join-Path $HomeDir $_) })
# Files only the harness creates: moved into the backup folder, never deleted.
$harnessFiles = @(@('CLAUDE.base.md', 'harness-reminder.md', 'harness-reminder.js', 'sync-harness.ps1', 'update-harness.ps1', 'guard-hook.js', 'guard-hook.test.js',
    'check-codex-hooks.js', 'guard\config.json', 'guard\settings.js', 'guard\shell.js', 'guard\checks.js', 'guard\decide.js', 'guard\log.js', 'guard-log.jsonl', 'guard-log.1.jsonl', 'reminder-log.jsonl', 'reminder-state.json', 'harness-strict.json', 'harness-blocks.json') | ForEach-Object { ".claude\$_" } | Where-Object { Test-Path (Join-Path $HomeDir $_) })

# Built rule files: CLAUDE.md carries the harness stamp; AGENTS.md / GEMINI.md are its exact copies.
$read = { param($rel) $f = Join-Path $HomeDir $rel; if (Test-Path $f) { [IO.File]::ReadAllText($f, $utf8) } else { $null } }
$built = & $read '.claude\CLAUDE.md'
$local = & $read '.claude\CLAUDE.local.md'
$ruleFiles = @()
if ($built -and $built -match '^<!-- ai-cli-harness ') {
    $ruleFiles = @('.claude\CLAUDE.md') + @('.codex\AGENTS.md', '.gemini\GEMINI.md' | Where-Object { (& $read $_) -eq $built })
}

$lnkDirs = @("$HomeDir\AppData\Roaming\Microsoft\Windows\Start Menu\Programs", "$HomeDir\Desktop")
if ((Resolve-Path $HomeDir).Path -eq (Resolve-Path $HOME).Path) { $lnkDirs += [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop') }  # desktop may be redirected (OneDrive)
# A user's own shortcut with the same name stays. Checked again right before removal: the confirmation may wait a while.
function Test-HarnessShortcut($lnk) {
    if (-not (Test-Path -LiteralPath $lnk)) { return $false }
    try { $target = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk).TargetPath } catch { return $false }
    return [IO.Path]::GetFileName($target) -eq 'AI-CLI-Harness.exe'
}
$shortcuts = @($lnkDirs | Where-Object { $_ } | ForEach-Object { Join-Path $_ 'AI CLI Harness.lnk' } | Select-Object -Unique | Where-Object { Test-HarnessShortcut $_ })

# 1. Show what changes, confirm
Step '1/3 제거할 것'
'  훅 (하네스 훅만 빼고, 다른 훅은 그대로 둠):'
if ($hookFiles) { foreach ($rel in $hookFiles) { "    $rel" } } else { '    (없음)' }
'  하네스 파일 (백업 폴더로 옮김):'
if ($harnessFiles) { foreach ($rel in $harnessFiles) { "    $rel" } } else { '    (없음)' }
'  하네스가 만든 규칙 파일:'
if (-not $ruleFiles) { '    (없음. CLAUDE.md가 하네스가 만든 파일이 아니면 그대로 둡니다.)' }
foreach ($rel in $ruleFiles) { "    $rel -> $(if ($local) { 'CLAUDE.local.md 내용(내 규칙)만 남김' } else { '백업 폴더로 옮김' })" }
if ($shortcuts) {
    '  바로가기:'
    foreach ($lnk in $shortcuts) { "    $lnk" }
}
@'

  그대로 두는 것: CLAUDE.local.md(내 규칙), caveman/ponytail/pstack 플러그인, agy 기본값, 지금까지의 백업.
  바로가기를 뺀 바꾸기 전 상태는 모두 사용자 폴더\.claude\backups\harness-uninstall-* 에 보관합니다.
'@
if (-not ($hookFiles -or $harnessFiles -or $ruleFiles)) { Stop-Uninstall '제거할 하네스가 없습니다. 아무것도 바뀌지 않았습니다.' }
if (-not $Yes -and -not $dry) {
    if ((Read-Host '제거할까요? (Y/N)') -notmatch '^[yY]') { Stop-Uninstall '취소했습니다. 아무것도 바뀌지 않았습니다.' }
}

# 2. Back up everything this script changes (hook configs, rule files); harness files are moved there in step 3.
Step '2/3 백업'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path $claudeDir "backups\harness-uninstall-$stamp"
for ($i = 2; Test-Path $backup; $i++) { $backup = Join-Path $claudeDir "backups\harness-uninstall-$stamp-$i" }  # same-second rerun
foreach ($rel in $hookFiles + $ruleFiles) {
    if ($PSCmdlet.ShouldProcess((Join-Path $HomeDir $rel), "backup to $backup")) {
        New-Item -ItemType Directory -Force (Split-Path (Join-Path $backup $rel)) | Out-Null
        Copy-Item (Join-Path $HomeDir $rel) (Join-Path $backup $rel)
    }
}
"  $backup"

# 3. Remove
Step '3/3 제거'
foreach ($rel in $hookFiles) {
    $out = Invoke-Native { & node $merge remove-hooks (Join-Path $HomeDir $rel) $(if ($dry) { '--dry-run' }) 2>&1 }
    if ($LASTEXITCODE -ne 0) { throw "설정 파일 수정 실패: $out" }
    "  $out"
}
# -Strict deny rules: remove only the ones the harness recorded as added (before the record is moved away below).
$strictRecord = Join-Path $claudeDir 'harness-strict.json'
if ((Test-Path $strictRecord) -and ($hookFiles -contains '.claude\settings.json')) {
    $out = Invoke-Native { & node $merge remove-strict (Join-Path $HomeDir '.claude\settings.json') $strictRecord $(if ($dry) { '--dry-run' }) 2>&1 }
    if ($LASTEXITCODE -ne 0) { throw "설정 파일 수정 실패: $out" }
    "  $out"
}
foreach ($rel in $harnessFiles) {
    if ($PSCmdlet.ShouldProcess((Join-Path $HomeDir $rel), "move to $backup")) {
        New-Item -ItemType Directory -Force (Split-Path (Join-Path $backup $rel)) | Out-Null
        Move-Item (Join-Path $HomeDir $rel) (Join-Path $backup $rel) -Force
    }
    "  옮김: $rel"
}
$guardDir = Join-Path $claudeDir 'guard'
if ((Test-Path $guardDir) -and -not (Get-ChildItem $guardDir -Force) -and $PSCmdlet.ShouldProcess($guardDir, 'remove empty folder')) { Remove-Item $guardDir }
foreach ($rel in $ruleFiles) {
    $f = Join-Path $HomeDir $rel
    if ($local) {
        if ($PSCmdlet.ShouldProcess($f, 'keep only CLAUDE.local.md content')) { [IO.File]::WriteAllText($f, $local, $utf8) }
        "  내 규칙만 남김: $rel"
    } else {
        if ($PSCmdlet.ShouldProcess($f, "remove (copy kept in $backup)")) { Remove-Item $f }
        "  옮김: $rel"
    }
}

foreach ($lnk in $shortcuts) {
    if (-not $PSCmdlet.ShouldProcess($lnk, 'remove shortcut')) { "  바로가기 제거할 곳: $lnk"; continue }
    if (-not (Test-HarnessShortcut $lnk)) { continue }
    Remove-Item -LiteralPath $lnk
    "  바로가기 제거: $lnk"
}

Step '제거 완료. 이제 할 일'
'  1. 열려 있는 Claude(또는 Codex, agy) 창을 모두 닫고 다시 엽니다.'
'  2. 플러그인도 지우려면:'
'       claude plugin uninstall caveman@caveman; claude plugin uninstall ponytail@ponytail'
'       codex plugin remove ponytail@ponytail'
'     Codex의 caveman은 caveman 자체 설치기로 넣었으므로 caveman 안내(github.com/JuliusBrussee/caveman)를 따릅니다.'
"  3. 되살리려면 $backup 의 파일을 원래 위치로 복사하거나, 설치하기.bat를 다시 실행합니다."
