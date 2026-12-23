<#
.SYNOPSIS
  Turn guard rules on or off for yourself (writes ~/.claude/harness-local.json "off"; "allow" is kept as it is).
  Easiest way: double-click 안전장치-설정하기.bat. The guard does not let an AI run this script: only you can.
.EXAMPLE
  .\guard-settings.ps1                     # list rules, toggle by number
  .\guard-settings.ps1 -Off sed-inplace    # turn rules off without questions (comma-separated)
  .\guard-settings.ps1 -On sed-inplace     # turn rules back on
#>
param(
    [string]$HomeDir = $HOME,
    [string]$Off = '',
    [string]$On = '',
    [string]$ProtectedFolders,
    [switch]$List
)
$ErrorActionPreference = 'Stop'
$file = Join-Path $HomeDir '.claude\harness-local.json'
$utf8 = New-Object System.Text.UTF8Encoding $false
# Rule names as the guard and guard-log.jsonl use them, with what each one protects against.
$rules = [ordered]@{
    'ps-write'              = @('파일·폴더 보호', 'PowerShell 텍스트 쓰기', '공통 · 한글 소스나 문서가 깨질 수 있는 Out-File 등 차단')
    'sed-inplace'           = @('파일·폴더 보호', '원본 줄바꿈 보호', '공통 · sed -i로 CRLF 파일을 직접 바꿀 때 차단')
    'root-delete'           = @('파일·폴더 보호', '폴더 삭제 보호', '공통 · 홈·문서·프로젝트 루트 삭제와 robocopy 대상 정리 전 확인')
    'bulk-overwrite'        = @('파일·폴더 보호', '일괄 덮어쓰기', '공통 · 여러 기존 파일을 덮어쓰는 복사·이동 전 확인')
    'outside-project-write' = @('파일·폴더 보호', '프로젝트 밖 쓰기', '공통 · 다른 저장소나 홈 설정 파일에 쓰기 전 확인')
    'office-binary'         = @('파일·폴더 보호', 'Office 파일 직접 편집', 'office · 텍스트 편집 도구로 엑셀·워드·한글·PDF 수정 차단', 'office')
    'office-overwrite'      = @('파일·폴더 보호', 'Office 원본 덮어쓰기', 'office · 기존 엑셀·워드·PDF 파일에 변환 결과를 저장하기 전 확인', 'office')
    'data-overwrite'        = @('파일·폴더 보호', '데이터 원본 덮어쓰기', 'data · 기존 CSV·TSV·Parquet에 정제 결과를 저장하기 전 확인', 'data')
    'secret-read'           = @('정보 보호', '비밀 파일 읽기', '공통 · .env나 개인 키를 열기 전 확인')
    'secret-commit'         = @('정보 보호', '커밋 시크릿 검사', '공통 · git commit 전 스테이징된 비밀 파일·API 키·토큰 탐지')
    'external-upload'       = @('정보 보호', '로컬 파일 외부 전송', '공통 · 문서·데이터·로그 업로드 전 파일과 수신 호스트 확인')
    'opaque-exec'           = @('정보 보호', '읽을 수 없는 코드 실행', '공통 · eval·iex 변수 실행, 내려받거나 디코드한 내용을 셸로 바로 실행할 때 확인')
    'git-risky'             = @('개발·운영', '위험한 Git 명령', '공통 · 강제 push, reset --hard, 미커밋 작업 폐기(clean -f, stash drop, branch -D 등) 실행 전 확인')
    'unity-file'            = @('개발·운영', 'Unity 에셋 직접 수정', 'unity · 씬·프리팹·메타 파일 직접 편집 차단', 'unity')
    'unity-scene-change'    = @('개발·운영', 'Unity 씬 작업 확인', 'unity · 씬 전환·닫기·오브젝트 이동·자동 복구 전 확인', 'unity')
    'db-destructive'        = @('개발·운영', 'DB 초기화', 'web · 테이블 제거와 DB 초기화 전 확인', 'web')
    'deploy'                = @('개발·운영', '운영·패키지 배포', 'web · 운영 환경이나 패키지 레지스트리에 게시 전 확인', 'web')
    'harness-self'          = @('하네스 보호', '하네스 설정 보호', '공통 · 훅 설정이나 안전장치 변경 전 확인')
}

function Stop-Settings($msg) { Write-Host "`n[중단] $msg" -ForegroundColor Yellow; exit 1 }
$cfg = [ordered]@{ off = @(); allow = @() }
if (Test-Path $file) {
    try { $j = [IO.File]::ReadAllText($file, $utf8) | ConvertFrom-Json } catch { Stop-Settings "harness-local.json을 읽을 수 없습니다 (내용 오류). 메모장으로 고치거나 지운 뒤 다시 실행하세요: $file" }
    foreach ($p in $j.PSObject.Properties) { $cfg[$p.Name] = $p.Value }  # keep allow and anything else the user wrote
}
$offSet = [Collections.Generic.List[string]]@(@($cfg.off) | Where-Object { $_ } | ForEach-Object { [string]$_ })
# The guard reads the same file (harness/guard/settings.js): rules off unless listed under "on", hint threshold.
$guardConfig = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'harness\guard\config.json')) | ConvertFrom-Json
$defaultOff = @($guardConfig.defaultOff)
$onSet = [Collections.Generic.List[string]]@(@($cfg.on) | Where-Object { $_ } | ForEach-Object { [string]$_ })
function Test-On($n) { if ($defaultOff -contains $n) { $onSet.Contains($n) } else { -not $offSet.Contains($n) } }
function Set-Rule($n, [bool]$enable) {
    $list = $offSet
    if ($defaultOff -contains $n) { $list = $onSet; $enable = -not $enable }
    if ($enable) { [void]$list.Remove($n) } elseif (-not $list.Contains($n)) { $list.Add($n) }
}
function Get-OffNames { @($names | Where-Object { -not (Test-On $_) }) }
$names = @($rules.Keys)
function Save {
    $cfg.off = @($offSet)
    if ($onSet.Count -or $cfg.Contains('on')) { $cfg.on = @($onSet) }
    New-Item -ItemType Directory -Force (Split-Path $file) | Out-Null
    [IO.File]::WriteAllText($file, (ConvertTo-Json $cfg -Depth 5) + "`n", $utf8)
}

# Non-interactive: -Off / -On
if ($Off -or $On -or $PSBoundParameters.ContainsKey('ProtectedFolders')) {
    if ($PSBoundParameters.ContainsKey('ProtectedFolders')) {
        $folders = foreach ($line in ($ProtectedFolders -split '\r?\n')) {
            $folder = $line.Trim()
            if (-not $folder) { continue }
            if ($folder -notmatch '^[A-Za-z]:[\\/]' -or $folder -match '[*?<>|"]') { Stop-Settings "이 PC의 폴더를 선택하세요: $folder" }
            try { [IO.Path]::GetFullPath($folder) } catch { Stop-Settings "폴더 경로가 올바르지 않습니다: $folder" }
        }
        $cfg.protectedFolders = @($folders | Select-Object -Unique)
    }
    foreach ($n in @($Off -split '[,\s]+') + @($On -split '[,\s]+') | Where-Object { $_ }) {
        if (-not $rules.Contains($n)) { Stop-Settings "없는 규칙 이름입니다: $n (있는 이름: $($rules.Keys -join ', '))" }
    }
    # The guard compares names case-sensitively: store the canonical key, not what was typed.
    foreach ($n in $Off -split '[,\s]+' | Where-Object { $_ }) { Set-Rule ($names | Where-Object { $_ -eq $n }) $false }
    foreach ($n in $On -split '[,\s]+' | Where-Object { $_ }) { Set-Rule ($names | Where-Object { $_ -eq $n }) $true }
    Save
    $offNames = Get-OffNames
    "꺼진 안전장치: $(if ($offNames.Count) { $offNames -join ', ' } else { '없음' })"
    exit 0
}

# Recent blocks per rule (last 7 days), so the user sees which guard is getting in the way.
$counts = @{}
$since = [datetime]::UtcNow.AddDays(-7)
foreach ($name in 'guard-log.1.jsonl', 'guard-log.jsonl') {
    $log = Join-Path $HomeDir ".claude\$name"
    try { $lines = [IO.File]::ReadAllLines($log, $utf8) } catch [IO.FileNotFoundException], [IO.DirectoryNotFoundException] { continue }
    foreach ($line in $lines) {
        try { $e = $line | ConvertFrom-Json; if (([datetime]$e.time).ToUniversalTime() -ge $since) { $counts[$e.rule] = 1 + [int]$counts[$e.rule] } } catch { }
    }
}

# harness-self is never suggested.
$frequent = [int]$guardConfig.frequent
function Test-Hint($n) { $counts[$n] -ge $frequent -and $n -ne 'harness-self' -and (Test-On $n) }
if ($List) {
    foreach ($n in $names) {
        $group, $title, $description, $domain = $rules[$n]
        [pscustomobject]@{ Name = $n; Group = $group; Title = $title; Description = $description; Domain = $domain; Enabled = [bool](Test-On $n); Recent = [int]$counts[$n]; Hint = [bool](Test-Hint $n); ProtectedFolders = @($cfg.protectedFolders) }
    }
    return
}
while ($true) {
    Write-Host "`n== 안전장치 설정 (번호를 입력하면 켜짐/꺼짐이 바뀝니다. Enter = 저장하고 끝)" -ForegroundColor Cyan
    for ($i = 0; $i -lt $names.Count; $i++) {
        $n = $names[$i]
        $state = if (Test-On $n) { '켜짐' } else { '꺼짐' }
        $recent = if ($counts[$n]) { "  (최근 7일 $($counts[$n])번 막음)" } else { '' }
        if (Test-Hint $n) { $recent += ' - 일만 방해한다면 꺼도 됩니다' }
        "  [$($i + 1)] $state  $n - $($rules[$n][1])$recent"
    }
    $answer = Read-Host '번호'
    if (-not $answer) { break }
    if ($answer -notmatch '^\d+$' -or [int]$answer -lt 1 -or [int]$answer -gt $names.Count) { Write-Host "  잘못된 번호입니다: $answer"; continue }
    $n = $names[[int]$answer - 1]
    if (-not (Test-On $n)) { Set-Rule $n $true }
    else {
        Write-Host "  주의: '$n'을 끄면 더 이상 막아 주지 않습니다. 무엇을 막는지 모르겠다면 끄지 마세요." -ForegroundColor Yellow
        if ((Read-Host '  끌까요? (y/N)') -match '^[yY]') { Set-Rule $n $false }
    }
}
Save
"저장했습니다: $file"
$offNames = Get-OffNames
"꺼진 안전장치: $(if ($offNames.Count) { $offNames -join ', ' } else { '없음' })"
'다음 AI 호출부터 바로 적용됩니다.'
