<#
.SYNOPSIS
  Undo an install: copy the files from one install backup (~/.claude/backups/harness-install-*) back into place.
  Easiest way: double-click 되돌리기.bat.
.EXAMPLE
  .\restore.ps1 -WhatIf        # show what would change, change nothing
  .\restore.ps1                # pick a backup (Enter = latest), asks Y/N first
  .\restore.ps1 -Yes           # latest backup, without questions
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [string]$HomeDir = $HOME,
    [switch]$Yes,
    [ValidatePattern('^harness-install-\d{8}-\d{6}(?:-\d+)?$')][string]$BackupName
)
$ErrorActionPreference = 'Stop'
$dry = [bool]$WhatIfPreference

function Step($msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }
function Stop-Restore($msg) { Write-Host "`n[중단] $msg" -ForegroundColor Yellow; exit 1 }
function Get-RelFiles($dir) {
    Get-ChildItem $dir -Recurse -File | ForEach-Object { $_.FullName.Substring($dir.Length).TrimStart('\') } | Where-Object { $_ -notin 'new-files.txt', 'new-files.txt.pending' }
}

# Keep in sync with $targets in install.ps1: every file the install may create or change.
$installTargets = @('.claude\CLAUDE.md', '.claude\CLAUDE.base.md', '.claude\harness-reminder.md', '.claude\harness-reminder.js', '.claude\sync-harness.ps1',
    '.claude\update-harness.ps1', '.claude\guard-hook.js', '.claude\guard-hook.test.js', '.claude\check-codex-hooks.js', '.claude\harness-strict.json', '.claude\harness-blocks.json',
    '.claude\guard\config.json', '.claude\guard\settings.js', '.claude\guard\shell.js', '.claude\guard\checks.js', '.claude\guard\decide.js', '.claude\guard\log.js',
    '.claude\settings.json', '.codex\hooks.json', '.codex\AGENTS.md', '.codex\config.toml',
    '.gemini\GEMINI.md', '.gemini\config\hooks.json', '.gemini\antigravity-cli\settings.json')

# Files the install created and that still exist; only known install targets, never anything else.
# Only lists with the header (since 1.6.0) count: 1.4.1/1.5.0 listed every
# missing target, including files the install never made, so those lists are ignored and the files stay.
function Get-Created($dir) {
    $list = Join-Path $dir 'new-files.txt'
    if (-not (Test-Path $list)) { return }
    $lines = [IO.File]::ReadAllLines($list)
    if ($lines.Count -eq 0 -or $lines[0] -ne '# created by install') { return }
    $lines | Select-Object -Skip 1 | Where-Object { $installTargets -contains $_ -and (Test-Path -LiteralPath (Join-Path $HomeDir $_) -PathType Leaf) }
}

# 1. Pick a backup
Step '1/3 백업 고르기'
$root = Join-Path $HomeDir '.claude\backups'
$sets = @(Get-ChildItem $root -Directory -Filter 'harness-install-*' -ErrorAction SilentlyContinue | Sort-Object Name -Descending)
if ($sets.Count -eq 0) { Stop-Restore "되돌릴 설치 백업이 없습니다: $root" }
for ($i = 0; $i -lt $sets.Count; $i++) {
    "  [$($i + 1)] $($sets[$i].Name)  (파일 $(@(Get-RelFiles $sets[$i].FullName).Count)개, 설치 때 새로 생긴 파일 $(@(Get-Created $sets[$i].FullName).Count)개)"
}
$pick = 1
if ($BackupName) {
    $pick = [Array]::IndexOf(@($sets.Name), $BackupName) + 1
    if ($pick -eq 0) { Stop-Restore "선택한 설치 백업이 없습니다: $BackupName" }
} elseif (-not $Yes -and -not $dry) {
    $answer = Read-Host "몇 번으로 되돌릴까요? (Enter = 1, 가장 최근)"
    if ($answer) {
        if ($answer -notmatch '^\d+$' -or [int]$answer -lt 1 -or [int]$answer -gt $sets.Count) { Stop-Restore "잘못된 번호입니다: $answer" }
        $pick = [int]$answer
    }
}
$set = $sets[$pick - 1].FullName
$files = @(Get-RelFiles $set)
$created = @(Get-Created $set)
if ($files.Count -eq 0 -and $created.Count -eq 0) { Stop-Restore "백업 폴더가 비어 있습니다: $set" }

# 2. Show what changes, confirm
Step "2/3 되돌릴 파일 ($($sets[$pick - 1].Name))"
foreach ($rel in $files) { "  $rel" }
if ($created.Count) {
    '  옮기는 파일 (설치 때 새로 생김, 지우지 않고 아래 보관 폴더로 옮김):'
    foreach ($rel in $created) { "    $rel" }
}
$left = @($installTargets | Where-Object { $files -notcontains $_ -and $created -notcontains $_ -and (Test-Path (Join-Path $HomeDir $_)) })
if ($left.Count) {
    '  그대로 두는 파일 (설치 때 새로 생겨 백업에 없음, 지우지 않음):'
    foreach ($rel in $left) { "    $rel" }
}
@'

  주의: 설치 뒤에 위 파일을 직접 고쳤거나 다른 프로그램(Orca 등)이 바꿨다면, 그 변경도 함께 사라집니다.
  지금 상태는 덮어쓰기 전에 사용자 폴더\.claude\backups\harness-restore-* 에 따로 보관합니다.
'@
if (-not $Yes -and -not $dry) {
    $answer = Read-Host '되돌릴까요? (Y/N)'
    if ($answer -notmatch '^[yY]') { Stop-Restore '취소했습니다. 아무것도 바뀌지 않았습니다.' }
}

# 3. Back up the current state, then copy the backup into place. Never delete a backup.
Step '3/3 되돌리기'
$now = Join-Path $root "harness-restore-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
for ($i = 2; Test-Path $now; $i++) { $now = Join-Path $root "harness-restore-$(Get-Date -Format 'yyyyMMdd-HHmmss')-$i" }
foreach ($rel in $files) {
    $dst = Join-Path $HomeDir $rel
    if ((Test-Path $dst) -and $PSCmdlet.ShouldProcess($dst, "backup to $now")) {
        New-Item -ItemType Directory -Force (Split-Path (Join-Path $now $rel)) | Out-Null
        Copy-Item $dst (Join-Path $now $rel)
    }
}
foreach ($rel in $files) {
    $dst = Join-Path $HomeDir $rel
    if ($PSCmdlet.ShouldProcess($dst, "restore from $set")) {
        New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
        Copy-Item (Join-Path $set $rel) $dst -Force
    }
    "  $rel"
}
foreach ($rel in $created) {
    $dst = Join-Path $HomeDir $rel
    if ($PSCmdlet.ShouldProcess($dst, "move to $now")) {
        New-Item -ItemType Directory -Force (Split-Path (Join-Path $now $rel)) | Out-Null
        Move-Item $dst (Join-Path $now $rel)
    }
    "  옮김: $rel"
}
if (-not $dry) { "  지금 상태 보관: $now" }

Step '되돌리기 완료. 이제 할 일'
'  1. 열려 있는 Claude(또는 Codex, agy) 창을 모두 닫고 다시 엽니다.'
'  2. Codex를 쓴다면 codex를 한 번 실행하고, 훅을 믿을지 물으면 승인합니다.'
'  3. 플러그인 파일은 각 프로그램의 플러그인 메뉴에서 관리합니다.'
