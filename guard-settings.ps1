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
    [string]$On = ''
)
$ErrorActionPreference = 'Stop'
$file = Join-Path $HomeDir '.claude\harness-local.json'
$utf8 = New-Object System.Text.UTF8Encoding $false
# Rule names as the guard and guard-log.jsonl use them, with what each one protects against.
$rules = [ordered]@{
    'ps-write'       = 'PowerShell로 텍스트 파일 쓰기 (한글 깨짐)'
    'sed-inplace'    = 'sed -i (줄바꿈 CRLF가 바뀜)'
    'git-risky'      = 'git push --force, reset --hard 등 (되돌리기 어려움)'
    'secret-read'    = '.env, 키 파일 읽기 (비밀번호 노출)'
    'harness-self'   = '하네스 자신의 설정 파일 고치기 (AI가 안전장치를 끔)'
    'office-binary'  = '편집 도구로 엑셀·워드·한글·PDF 쓰기 (office 분야)'
    'unity-file'     = 'Unity 씬·프리팹 직접 고치기 (unity 분야)'
    'db-destructive' = 'DB 초기화, DROP TABLE (web 분야)'
    'deploy'         = '운영 배포, 패키지 배포 (web 분야)'
}

function Stop-Settings($msg) { Write-Host "`n[중단] $msg" -ForegroundColor Yellow; exit 1 }
$cfg = [ordered]@{ off = @(); allow = @() }
if (Test-Path $file) {
    try { $j = [IO.File]::ReadAllText($file, $utf8) | ConvertFrom-Json } catch { Stop-Settings "harness-local.json을 읽을 수 없습니다 (내용 오류). 메모장으로 고치거나 지운 뒤 다시 실행하세요: $file" }
    foreach ($p in $j.PSObject.Properties) { $cfg[$p.Name] = $p.Value }  # keep allow and anything else the user wrote
}
$offSet = [Collections.Generic.List[string]]@(@($cfg.off) | Where-Object { $_ } | ForEach-Object { [string]$_ })
function Save {
    $cfg.off = @($offSet)
    New-Item -ItemType Directory -Force (Split-Path $file) | Out-Null
    [IO.File]::WriteAllText($file, (ConvertTo-Json $cfg -Depth 5) + "`n", $utf8)
}

# Non-interactive: -Off / -On
if ($Off -or $On) {
    foreach ($n in @($Off -split '[,\s]+') + @($On -split '[,\s]+') | Where-Object { $_ }) {
        if (-not $rules.Contains($n)) { Stop-Settings "없는 규칙 이름입니다: $n (있는 이름: $($rules.Keys -join ', '))" }
    }
    foreach ($n in $Off -split '[,\s]+' | Where-Object { $_ }) { if (-not $offSet.Contains($n)) { $offSet.Add($n) } }
    foreach ($n in $On -split '[,\s]+' | Where-Object { $_ }) { [void]$offSet.Remove($n) }
    Save
    "꺼진 안전장치: $(if ($offSet.Count) { $offSet -join ', ' } else { '없음' })"
    exit 0
}

# Recent blocks per rule (last 7 days), so the user sees which guard is getting in the way.
$counts = @{}
$log = Join-Path $HomeDir '.claude\guard-log.jsonl'
if (Test-Path $log) {
    $since = (Get-Date).ToUniversalTime().AddDays(-7)
    foreach ($line in [IO.File]::ReadAllLines($log, $utf8)) {
        try { $e = $line | ConvertFrom-Json; if ([datetime]$e.time -ge $since) { $counts[$e.rule] = 1 + [int]$counts[$e.rule] } } catch { }
    }
}

$names = @($rules.Keys)
while ($true) {
    Write-Host "`n== 안전장치 설정 (번호를 입력하면 켜짐/꺼짐이 바뀝니다. Enter = 저장하고 끝)" -ForegroundColor Cyan
    for ($i = 0; $i -lt $names.Count; $i++) {
        $n = $names[$i]
        $state = if ($offSet.Contains($n)) { '꺼짐' } else { '켜짐' }
        $recent = if ($counts[$n]) { "  (최근 7일 $($counts[$n])번 막음)" } else { '' }
        "  [$($i + 1)] $state  $n - $($rules[$n])$recent"
    }
    $answer = Read-Host '번호'
    if (-not $answer) { break }
    if ($answer -notmatch '^\d+$' -or [int]$answer -lt 1 -or [int]$answer -gt $names.Count) { Write-Host "  잘못된 번호입니다: $answer"; continue }
    $n = $names[[int]$answer - 1]
    if ($offSet.Contains($n)) { [void]$offSet.Remove($n) }
    else {
        Write-Host "  주의: '$n'을 끄면 더 이상 막아 주지 않습니다. 무엇을 막는지 모르겠다면 끄지 마세요." -ForegroundColor Yellow
        if ((Read-Host '  끌까요? (y/N)') -match '^[yY]') { $offSet.Add($n) }
    }
}
Save
"저장했습니다: $file"
"꺼진 안전장치: $(if ($offSet.Count) { $offSet -join ', ' } else { '없음' })"
'다음 AI 호출부터 바로 적용됩니다.'
