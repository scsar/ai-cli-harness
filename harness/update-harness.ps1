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
for ($i = 2; Test-Path $dest; $i++) { $dest = Join-Path $pkgDir "$ver-$i" }
try { Expand-Archive -LiteralPath $zip -DestinationPath $dest } catch { Fail "압축을 풀지 못했습니다: $($_.Exception.Message)" }
$root = $dest
$top = @(Get-ChildItem $dest -Force)
if ($top.Count -eq 1 -and $top[0].PSIsContainer) { $root = $top[0].FullName }

$verFile = Join-Path $root 'VERSION'
if (-not (Test-Path (Join-Path $root 'install.ps1')) -or -not (Test-Path $verFile)) { Fail "내려받은 파일에 install.ps1 또는 VERSION이 없어 설치하지 않았습니다 (압축 푼 곳: $dest)." }
$pkgVer = [IO.File]::ReadAllText($verFile).Trim()
if ($pkgVer -ne $ver) { Fail "내려받은 파일의 버전($pkgVer)이 릴리스 버전($ver)과 달라 설치하지 않았습니다 (압축 푼 곳: $dest)." }

"`ninstall.ps1을 실행합니다 (이전 선택은 그대로 유지됩니다)."
# In-process: a child powershell writes the OEM code page, which the app (UTF-8, no console) shows as broken Korean.
$global:LASTEXITCODE = 0
& (Join-Path $root 'install.ps1') -Yes -SkipPrerequisiteInstall -HomeDir $HomeDir  # the Y/N above approved the update, not a winget install
exit $LASTEXITCODE
