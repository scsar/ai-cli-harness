<#
.SYNOPSIS
  Update an installed ai-cli-harness to the latest GitHub release: download the release zip, check it, run its install.ps1.
  Previous choices (rules, domain blocks, -Strict, plugins) are kept by install.ps1 itself.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File $HOME\.claude\update-harness.ps1        # asks Y/N before installing
  powershell -ExecutionPolicy Bypass -File $HOME\.claude\update-harness.ps1 -Yes   # without the question
  .\update-harness.ps1 -ZipPath .\ai-cli-harness-1.22.0.zip -Tag v1.22.0 -Yes      # offline: use a zip you already have
#>
param([string]$HomeDir = $HOME, [switch]$Yes, [string]$ZipPath = '', [string]$Tag = '', [string]$Expect = '')  # -Expect: the app passes the version it showed
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'  # PowerShell 5.1 Invoke-WebRequest is many times slower with the progress bar
# $dest is created by this run (the name is picked unused), so a rejected package never stays as the "newest other version".
function Fail-Package($msg) { Remove-Item -LiteralPath $dest -Recurse -Force -ErrorAction SilentlyContinue; Fail $msg }
function Fail($msg) { Write-Host "`n[중단] $msg" -ForegroundColor Yellow; exit 1 }

$installed = [version]'0.0.0'
# CLAUDE.base.md first: install and sync read the version there; the user may edit the built CLAUDE.md.
foreach ($name in 'CLAUDE.base.md', 'CLAUDE.md') {
    $f = Join-Path $HomeDir ".claude\$name"
    if (-not (Test-Path $f)) { continue }
    $first = [IO.File]::ReadAllText($f) -split "`n" | Select-Object -First 1
    if ($first -match '^<!-- ai-cli-harness v(\d+\.\d+\.\d+)') { $installed = [version]$Matches[1]; break }
}

$notes = ''
if ($ZipPath) {
    if (-not $Tag) { Fail '-ZipPath는 -Tag(예: v1.22.0)와 함께 써야 합니다.' }
    if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) { Fail "zip 파일이 없습니다: $ZipPath" }
    $latestTag = $Tag
} else {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    try { $rel = Invoke-RestMethod 'https://api.github.com/repos/scsar/ai-cli-harness/releases/latest' -TimeoutSec 15 -UserAgent 'ai-cli-harness' }
    catch { Fail "새 버전 정보를 가져오지 못했습니다 (인터넷 연결을 확인해 주세요): $($_.Exception.Message)" }
    $latestTag = [string]$rel.tag_name
    if ($latestTag -notmatch '^v\d+\.\d+\.\d+$') { Fail "알 수 없는 버전 이름입니다: $latestTag" }
    if ($Expect -and $latestTag -ne $Expect) { Fail "확인한 버전($Expect)과 지금 최신 버전($latestTag)이 다릅니다. 앱을 다시 열어 확인해 주세요." }
    if ([version]$latestTag.TrimStart('v') -le $installed) { "이미 최신입니다 (v$installed)"; exit 0 }
    $asset = @($rel.assets) | Where-Object { $_.name -eq "ai-cli-harness-$($latestTag.TrimStart('v')).zip" } | Select-Object -First 1
    if (-not $asset) { Fail "릴리스 $latestTag 에 ai-cli-harness-$($latestTag.TrimStart('v')).zip 파일이 없습니다." }
    $notes = [string]$rel.body
}
$ver = $latestTag.TrimStart('v')
if ($ver -notmatch '^\d+\.\d+\.\d+$') { Fail "버전 형식이 올바르지 않습니다: $latestTag" }

"설치된 버전: v$installed -> 새 버전: v$ver"
if ($notes) { "`n바뀐 내용 (앞부분):"; ($notes -split "`r?`n" | Select-Object -First 15) | ForEach-Object { "  $_" } }
if (-not $Yes -and (Read-Host "`n업데이트할까요? (Y/N)") -notmatch '^[yY]') { '취소했습니다. 아무것도 바뀌지 않았습니다.'; exit 0 }

$pkgDir = Join-Path $HomeDir '.claude\harness-package'
New-Item -ItemType Directory -Force $pkgDir | Out-Null
if ($ZipPath) { $zip = (Resolve-Path -LiteralPath $ZipPath).Path } else {
    $zip = Join-Path $pkgDir "ai-cli-harness-$ver.zip"
    for ($i = 2; Test-Path $zip; $i++) { $zip = Join-Path $pkgDir "ai-cli-harness-$ver-$i.zip" }  # never overwrite an earlier download
    try { Invoke-WebRequest $asset.browser_download_url -UseBasicParsing -OutFile $zip -UserAgent 'ai-cli-harness' }
    catch { Fail "다운로드에 실패했습니다: $($_.Exception.Message)" }
}

$dest = Join-Path $pkgDir $ver
for ($i = 2; Test-Path -LiteralPath $dest; $i++) { $dest = Join-Path $pkgDir "$ver-$i" }
try { Expand-Archive -LiteralPath $zip -DestinationPath $dest } catch { Fail-Package "압축을 풀지 못했습니다: $($_.Exception.Message)" }
$root = $dest
$top = @(Get-ChildItem $dest -Force)
if ($top.Count -eq 1 -and $top[0].PSIsContainer) { $root = $top[0].FullName }

$verFile = Join-Path $root 'VERSION'
if (-not (Test-Path (Join-Path $root 'install.ps1')) -or -not (Test-Path $verFile)) { Fail-Package "내려받은 파일에 install.ps1 또는 VERSION이 없어 설치하지 않았습니다." }
try { $pkgVer = [IO.File]::ReadAllText($verFile).Trim() } catch { Fail-Package "내려받은 파일의 VERSION을 읽지 못해 설치하지 않았습니다." }
if ($pkgVer -ne $ver) { Fail-Package "내려받은 파일의 버전($pkgVer)이 릴리스 버전($ver)과 달라 설치하지 않았습니다." }

"`ninstall.ps1을 실행합니다 (이전 선택은 그대로 유지됩니다)."
# In-process: a child powershell writes the OEM code page, which the app (UTF-8, no console) shows as broken Korean.
$global:LASTEXITCODE = 0
& (Join-Path $root 'install.ps1') -Yes -SkipPrerequisiteInstall -HomeDir $HomeDir  # the Y/N above approved the update, not a winget install
$code = $LASTEXITCODE
if ($code -eq 0) {
    try {
        # Keep what was just installed and the newest other version: the app running this update may live there, locked.
        # Names, not full paths: $dest and $zip keep whatever form -HomeDir had. Links are skipped: Remove-Item would follow them.
        $others = @(Get-ChildItem -LiteralPath $pkgDir -Directory | Where-Object { $_.Name -match '^\d+\.\d+\.\d+(-\d+)?$' -and $_.Name -ne (Split-Path $dest -Leaf) -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } | Sort-Object LastWriteTime -Descending)
        # A running exe cannot be opened exclusively; deleting its folder would remove the scripts that app still uses.
        $inUse = { param($d) foreach ($f in Get-ChildItem -LiteralPath $d -Recurse -File -Filter '*.exe') { try { [IO.File]::Open($f.FullName, 'Open', 'ReadWrite', 'None').Close() } catch { return $true } }; $false }
        $old = @($others | Select-Object -Skip 1 | Where-Object { -not (& $inUse $_.FullName) }) + @(Get-ChildItem -LiteralPath $pkgDir -File | Where-Object { $_.Name -match '^ai-cli-harness-\d+\.\d+\.\d+(-\d+)?\.zip$' -and $_.Name -ne (Split-Path $zip -Leaf) })
        $removed = 0
        foreach ($item in $old) {
            try { Remove-Item -LiteralPath $item.FullName -Recurse -Force -ErrorAction Stop; $removed++ }
            catch { Write-Warning "이전 버전 정리 실패 (그대로 둠): $($item.Name)" }
        }
        "이전 버전 파일 $removed 개를 정리했습니다."
    } catch { Write-Warning "이전 버전을 정리하지 못했습니다 (업데이트는 끝남): $($_.Exception.Message)" }
    $newApp = Join-Path $root 'AI-CLI-Harness.exe'
    if (Test-Path -LiteralPath $newApp) { "새 앱: $newApp" }
}
exit $code
