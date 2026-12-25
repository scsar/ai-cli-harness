<#
.SYNOPSIS
  Install the shared AI CLI harness (Claude Code, Codex, Antigravity CLI): rules for non-developers (default), developers or Unity developers.
  Easiest way: double-click 설치하기.bat.
.EXAMPLE
  .\install.ps1 -WhatIf        # show what would change, change nothing
  .\install.ps1                # harness, reminder hooks, caveman + ponytail (asks Y/N first)
  .\install.ps1 -Yes           # same, without the Y/N question
  .\install.ps1 -AgyDefaults   # agy asks less: sandboxed commands, auto-approved workspace edits
  .\install.ps1 -Rules dev     # rules for developers (basic = non-developers, unity = developers + Unity)
  .\install.ps1 -Rules dev -Add web,data   # plus domain blocks from harness\blocks\ (rules + their guard rules)
  .\install.ps1 -NoPlugins     # skip caveman + ponytail and the update check (no GitHub access)
  .\install.ps1 -Strict        # also add Claude's own deny rules (secrets, Unity files, force push) + agy sandbox defaults
  .\install.ps1 -Rules dev -Pstack   # pstack plugin (default for fresh dev/unity unless -NoPlugins; -Pstack:`$false to skip; -Add autonomous always includes it)
  .\install.ps1 -DesktopShortcut     # also a desktop shortcut (Start menu one: first install only, or -StartMenuShortcut; -StartMenuShortcut:`$false / -DesktopShortcut:`$false remove ours)
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidateSet('basic', 'dev', 'unity')][string]$Rules = 'basic',
    [string]$Add = '',  # comma-separated block names (a string, so `powershell -File ... -Add web,data` works too)
    [string]$HomeDir = $HOME,
    [switch]$Yes,
    [switch]$AgyDefaults,
    [switch]$NoPlugins,
    [switch]$Strict,
    [switch]$KeepExistingRules,
    [switch]$SkipPrerequisiteInstall,
    [switch]$InstallMissingNode,
    [switch]$InstallMissingClaude,
    [string]$Plugins = 'caveman,ponytail',
    [switch]$Pstack,
    [switch]$StartMenuShortcut,
    [switch]$DesktopShortcut
)
$ErrorActionPreference = 'Stop'
$backupReady = $false
trap {
    if ($backupReady) {
        try { Save-CreatedFiles } catch { Write-Warning "새 파일 기록 실패: $_" }
        Write-Warning "설치가 중단됐습니다. 되돌리기에서 이 백업을 선택하세요: $backup"
    }
    break
}
$pkg = $PSScriptRoot
. (Join-Path $pkg 'tools\install-checks.ps1')
. (Join-Path $pkg 'install-ui.ps1')  # Get-PreviousChoice only (dot-sourcing opens no window)
$realHome = ((Resolve-Path $HomeDir).Path -eq (Resolve-Path $HOME).Path)
# Claude really in use here: plugins folder, or the claude command for the real home (the harness itself creates .claude).
$claudeUsed = (Test-Path (Join-Path $HomeDir '.claude\plugins')) -or ($realHome -and [bool](Get-Command claude -ErrorAction SilentlyContinue))
# pstack installed for every project (user scope) and still on disk, as Claude records it.
function Test-UserPstack {
    $ip = Join-Path $HomeDir '.claude\plugins\installed_plugins.json'
    try { return [bool](@(([IO.File]::ReadAllText($ip) | ConvertFrom-Json).plugins.'pstack@cursor-plugins') | Where-Object { $_.scope -eq 'user' -and $_.installPath -and (Test-Path $_.installPath) }) } catch { return $false }
}
# A reinstall keeps every choice it is not given: rules, blocks, -Strict, -Pstack, -NoPlugins (the .bat files pass few
# options, the window passes all of them). Turn one off explicitly in PowerShell itself, e.g. -Strict:$false or -Add ''
# (`powershell -File` cannot pass -Strict:$false).
$prev = $null; $prevBlocks = @(); $prevVer = $null; $prevRules = $null
$bj = Join-Path $HomeDir '.claude\harness-blocks.json'
if (Test-Path $bj) { try { $prev = [IO.File]::ReadAllText($bj) | ConvertFrom-Json; $prevBlocks = @($prev.blocks) } catch { } }
$bm = Join-Path $HomeDir '.claude\CLAUDE.base.md'
$firstInstall = -not (Test-Path $bm)
if (Test-Path $bm) {
    $first = [IO.File]::ReadAllText($bm) -split "`n" | Select-Object -First 1
    if ($first -match 'ai-cli-harness v(\S+)') { $v = $null; if ([version]::TryParse($Matches[1], [ref]$v)) { $prevVer = $v } }
    if ($first -match 'rules=(basic|dev|unity)\b') { $prevRules = $Matches[1] }
    if ($prevRules -eq 'unity') { $prevBlocks += 'unity' }
}
$kept = @()
if (-not $PSBoundParameters.ContainsKey('Rules') -and $prevRules) { $Rules = $prevRules; $kept += "규칙 $Rules" }
if (-not $PSBoundParameters.ContainsKey('Strict') -and (Test-Path (Join-Path $HomeDir '.claude\harness-strict.json'))) { $Strict = [switch]$true; $kept += '-Strict' }
$pc = Get-PreviousChoice $HomeDir
if (-not $PSBoundParameters.ContainsKey('NoPlugins') -and -not $PSBoundParameters.ContainsKey('Plugins') -and $pc.NoPlugins) {
    $NoPlugins = [switch]$true; $kept += '-NoPlugins'
    if ($pc.LegacyNoPlugins) { Write-Host "1.8.x 이하 설치에는 플러그인 선택 기록이 없어 이번에는 플러그인을 받지 않습니다. 받으려면 설치 창에서 '플러그인 없이 설치'를 해제하거나 PowerShell에서 .\install.ps1 -NoPlugins:`$false 로 실행하세요." -ForegroundColor Yellow }
}
if (-not $PSBoundParameters.ContainsKey('Pstack') -and $Rules -ne 'basic') {
    if ($prev.pstack) { $Pstack = [switch]$true; $kept += '-Pstack' }
    # An explicit -Plugins list is the whole list (README): no default pstack on top of it.
    elseif (-not (Test-Path $bm) -and -not $NoPlugins -and -not $PSBoundParameters.ContainsKey('Plugins')) { $Pstack = [switch]$true }
}
if (-not $PSBoundParameters.ContainsKey('Plugins') -and $pc.PluginsRecorded) {
    $Plugins = @($pc.Plugins) -join ','
    if ($Plugins -ne 'caveman,ponytail') { $kept += "플러그인 $(if ($Plugins) { $Plugins } else { '없음' })" }
}
if ($Strict) { $AgyDefaults = $true }
# Domain blocks: -Rules unity is dev + the unity block (kept for older .bat files and scripts).
# Meetings were built into every rule set before 1.5.0, and dev starts with them on.
if (-not $PSBoundParameters.ContainsKey('Add')) {
    # Switching to basic drops autonomous (developer-only) instead of stopping the reinstall.
    if ($Rules -eq 'basic') { $prevBlocks = @($prevBlocks | Where-Object { $_ -ne 'autonomous' }) }
    $meetingOn = $prevBlocks -notcontains 'autonomous' -and $(if ($prevVer) { $prevVer -lt [version]'1.5.0' } else { -not (Test-Path $bm) -and $Rules -ne 'basic' })
    $Add = (@($prevBlocks) + @(if ($meetingOn) { 'meeting' })) -join ','
    if ($prevBlocks) { $kept += "분야 $(@($prevBlocks | Select-Object -Unique) -join ',')" }
}
if ($kept) { Write-Host "이전 설치의 선택을 유지합니다: $($kept -join ', ') (끄려면 설치 창에서 해제하거나 README '고급: 명령줄 옵션' 참고)" }
$blocks = @(@($Add -split '[,\s]+' | Where-Object { $_ }) + @(if ($Rules -eq 'unity') { 'unity' }) | ForEach-Object { $_.ToLower() } | Select-Object -Unique)
# A non-developer cannot review work done first and reported after, so autonomous needs developer rules.
if ($blocks -contains 'autonomous' -and $Rules -eq 'basic') {
    Write-Host "`n[중단] 자율형(autonomous)은 개발자용 규칙(-Rules dev 또는 unity)에서만 쓸 수 있습니다." -ForegroundColor Yellow; exit 1
}
# Autonomous rules route work through pstack, so it comes with them.
if ($blocks -contains 'autonomous') { $Pstack = [switch]$true }
# Autonomous works without pstack (the rules have a fallback); with -NoPlugins on Claude, say it is missing.
if ($blocks -contains 'autonomous' -and $NoPlugins -and $claudeUsed -and -not (Test-UserPstack)) {
    Write-Host "`n[주의] pstack 플러그인이 없어 자율형 규칙의 대체 절차(작성 서브에이전트 1개)로 동작합니다. pstack을 쓰려면 -NoPlugins를 빼고(지난번 선택이면 설치 창에서 해제하거나 -NoPlugins:`$false) 다시 설치하거나 README `"pstack`"의 명령으로 설치하세요." -ForegroundColor Yellow
}
if ($Pstack -and $Rules -eq 'basic') {
    Write-Host "`n[중단] pstack은 개발자용 규칙(-Rules dev 또는 unity)에서만 쓸 수 있습니다." -ForegroundColor Yellow; exit 1
}
foreach ($b in $blocks) {
    if (-not (Test-Path (Join-Path $pkg "harness\blocks\$b.md"))) {
        Write-Host "`n[중단] 없는 분야입니다: $b (있는 분야: $((Get-ChildItem (Join-Path $pkg 'harness\blocks') -Filter *.md).BaseName -join ', '))" -ForegroundColor Yellow; exit 1
    }
}
$HarnessVersion = 'v' + [IO.File]::ReadAllText((Join-Path $pkg 'VERSION')).Trim()  # written into the CLAUDE.md stamp
$dry = [bool]$WhatIfPreference
$merge = Join-Path $pkg 'tools\merge-config.js'
# Plugins are pinned to the commit of a reviewed release (tags can be moved; a commit cannot).
# Update tag + sha together, only after reading that release.
$pluginSources = [ordered]@{
    caveman  = @{ repo = 'JuliusBrussee/caveman'; tag = 'v5.0.0'; sha = '4df9715b97f1e7bfb2d5ca8a25a3a4526a8f977e' }
    ponytail = @{ repo = 'DietrichGebert/ponytail'; tag = 'v5.3.3'; sha = '7801d061243d7b753bad0e0b3c057cd250b11755' }
}
# pstack lives in Cursor's marketplace (name cursor-plugins); Claude only.
if ($Pstack) { $pluginSources.pstack = @{ repo = 'cursor/plugins'; tag = 'v0.15.50'; sha = '398a4386fc824cb5e5aa538b156fccc93c73857a'; market = 'cursor-plugins' } }
$selectedPlugins = @(if (-not $NoPlugins) { @($Plugins -split ',') + @(if ($Pstack) { 'pstack' }) | ForEach-Object { $_.Trim().ToLowerInvariant() } | Where-Object { $_ } | Select-Object -Unique })
$NoPlugins = -not $selectedPlugins.Count
foreach ($name in $selectedPlugins) {
    if (-not $pluginSources.Contains($name)) { throw "없는 플러그인입니다: $name" }
}

function Step($msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }
function Stop-Install($msg) { Write-Host "`n[중단] $msg" -ForegroundColor Yellow; exit 1 }
# Without a console (the Windows app hosts PowerShell) a tool's stderr line becomes an error, and 'Stop' would abort
# the install on a mere warning (npm warn ...). Callers still check $LASTEXITCODE.
function Invoke-Native([scriptblock]$Command) { $ErrorActionPreference = 'Continue'; & $Command }
function Merge { param([Parameter(ValueFromRemainingArguments)]$a)
    $out = Invoke-Native { & node $merge @a $(if ($dry) { '--dry-run' }) 2>&1 }
    if ($LASTEXITCODE -ne 0) { throw "설정 파일 수정 실패: $out" }
    "  $out"
}
# Make sure command $cmd exists; if not, offer to install winget package $id. Returns $true when $cmd is usable.
function Install-WithWinget($cmd, $id, $name) {
    if (Get-Command $cmd -ErrorAction SilentlyContinue) { return $true }
    $optedIn = ($cmd -eq 'node' -and $InstallMissingNode) -or ($cmd -eq 'claude' -and $InstallMissingClaude)
    if ($SkipPrerequisiteInstall -and -not $optedIn) { return $false }
    if ($dry) { Write-Host "  [미리보기] $name 이(가) 없어 winget으로 설치할 예정입니다."; return $optedIn }
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Write-Host "  $name 이(가) 없고, 자동 설치 도구(winget)도 찾지 못했습니다." -ForegroundColor Yellow; return $false }
    if (-not $Yes -and (Read-Host "$name 이(가) 필요합니다. 지금 설치할까요? (Y/N)") -notmatch '^[yY]') { return $false }
    Write-Host "$name 을(를) 설치합니다. 관리자 권한을 묻는 창이 뜨면 '예'를 누르세요." -ForegroundColor Cyan
    Invoke-Native { winget install -e --id $id --accept-source-agreements --accept-package-agreements | Out-Host }
    # New installs land in the registry PATH; reload it so this window finds the command without a restart
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    if (Get-Command $cmd -ErrorAction SilentlyContinue) { return $true }
    Write-Host "  $name 자동 설치에 실패했습니다." -ForegroundColor Yellow
    return $false
}
# Pinned = the marketplace was added from the same repo (not a fork) declared at the reviewed commit (not a branch or tag).
# The declared ref comes from `claude plugin marketplace list --json`, else from known_marketplaces.json. Unknown = not pinned
# (only a note is printed, the install goes on).
function Test-Pinned($cur, $pl) {
    if ($cur.repo -ne $pl.repo) { return $false }
    $ref = $cur.ref
    if (-not $ref) {
        try { $ref = (([IO.File]::ReadAllText((Join-Path $HomeDir '.claude\plugins\known_marketplaces.json')) | ConvertFrom-Json).($cur.name)).source.ref } catch { }
    }
    return [bool]$ref -and $ref -eq $pl.sha
}
# Codex: the ponytail marketplace table (any indentation, either quote) from the same repo at the reviewed commit.
# Returns $null when there is no such table (then it is added), else $true / $false.
function Test-CodexPinned([string]$cfg, $pl) {
    $q = '["'']'
    $m = [regex]::Match($cfg, '(?ms)^[ \t]*\[[ \t]*(marketplaces|"marketplaces"|''marketplaces'')[ \t]*\.[ \t]*(ponytail|"ponytail"|''ponytail'')[ \t]*\][ \t]*(#[^\r\n]*)?\r?$(.*?)(?=^[ \t]*\[|\z)')
    if (-not $m.Success) { return $null }
    $sec = $m.Groups[4].Value
    return ($sec -match "(?m)^[ \t]*source[ \t]*=[ \t]*${q}https://github\.com/$([regex]::Escape($pl.repo))(\.git)?${q}" -and
        $sec -match "(?m)^[ \t]*ref[ \t]*=[ \t]*${q}$([regex]::Escape($pl.sha))${q}")
}

# 0. Prerequisites, explained in plain Korean
if (-not (Install-WithWinget node 'OpenJS.NodeJS.LTS' 'Node.js')) {
    if ($dry -and $SkipPrerequisiteInstall) { Stop-Install 'Node.js가 필요합니다. 설치 옵션에서 필수 프로그램 설치를 선택하거나 Node.js를 먼저 설치하세요.' }
    if ($dry) { Write-Host '  나머지 미리보기는 Node.js 설치 후 다시 실행하세요.'; exit 0 }
    Stop-Install @'
Node.js를 직접 설치해 주세요.
  1. https://nodejs.org 에 접속합니다.
  2. 'LTS'라고 적힌 버튼을 눌러 받은 파일을 실행하고, 계속 '다음'을 누릅니다.
  3. 설치가 끝나면 이 창을 닫고 설치하기.bat를 다시 더블클릭합니다.
'@
}

$has = Get-HarnessClients $HomeDir
# Any one of the three CLIs is enough (the rule source lives in ~/.claude either way). With none, offer Claude Code.
if (-not ($has.claude -or $has.codex -or $has.agy)) {
    if (Install-WithWinget claude 'Anthropic.ClaudeCode' 'Claude Code') { $has.claude = $true }
    elseif (-not $dry -or $SkipPrerequisiteInstall) {
        Stop-Install @'
AI 프로그램(Claude Code, Codex, Antigravity CLI)을 찾지 못했습니다. 하나 이상 직접 설치해 주세요.
  1. Claude Code: https://claude.com/claude-code 에 접속해 Windows 설치 방법을 따라 합니다.
  2. 설치가 끝나면 이 창을 닫고 설치하기.bat를 다시 더블클릭합니다.
'@
    }
}

Step "찾은 AI 프로그램$(if ($dry) { ' [미리보기: 아무것도 바꾸지 않음]' })"
$labels = @{ claude = 'Claude (앱 또는 Claude Code)'; codex = 'Codex'; agy = 'Antigravity CLI' }
$has.GetEnumerator() | ForEach-Object { "  $($labels[$_.Key]): $(if ($_.Value) { '있음' } else { '없음 (건너뜀)' })" }

$profileLabel = @{ basic = '비개발자용'; dev = '개발자용'; unity = '개발자용 + Unity' }[$Rules]
Write-Host "`n규칙 종류: $profileLabel ($Rules)$(if ($blocks) { "  분야: $($blocks -join ', ')" })"
Write-Host @'

설치하면 다음이 바뀝니다.
  - AI 작업 규칙 파일(CLAUDE.md)을 새로 넣습니다. 기존 파일은 백업한 뒤 교체합니다.
  - 매번 대화할 때 핵심 규칙을 다시 알려주는 장치(알림 훅)를 등록합니다.
  - 한글 파일을 깨뜨리는 명령, 위험한 git 명령을 실행 전에 막는 장치(안전 훅)를 등록합니다.
'@
if (-not $selectedPlugins.Count) {
    Write-Host '  - 플러그인은 설치하지 않습니다.'
    if ($Pstack -and $blocks -notcontains 'autonomous') { Write-Host '    주의: pstack 규칙은 pstack 플러그인을 씁니다. README "pstack"의 명령으로 직접 설치하세요.' -ForegroundColor Yellow }
}
else {
    Write-Host '  - 선택한 플러그인을 인터넷(GitHub)에서 받아 설치합니다. 버전은 고정되어 있습니다.'
    foreach ($k in $selectedPlugins) { Write-Host "      $k $($pluginSources[$k].tag)  https://github.com/$($pluginSources[$k].repo)" }
    if ($has.agy) { Write-Host '    Antigravity CLI에는 규칙과 훅만 적용합니다. 플러그인 일괄 가져오기는 사용하지 않습니다.' }
}
if ($Strict) {
    Write-Host '  - 엄격 모드(-Strict): Claude 자체 차단 규칙을 추가합니다. 비밀 파일(.env, .env.example 포함, 키) 읽기, Unity 파일 쓰기,'
    Write-Host '    force push / reset --hard / --no-verify 는 승인해도 실행되지 않습니다. agy는 샌드박스 기본값을 켭니다.'
}
Write-Host '  - 바꾸기 전 원본은 모두 사용자 폴더\.claude\backups 에 보관합니다.'
if ($dry -and -not (Get-Command node -ErrorAction SilentlyContinue)) { exit 0 }
if (-not $Yes -and -not $dry) {
    $answer = Read-Host '설치할까요? (Y/N)'
    if ($answer -notmatch '^[yY]') { Stop-Install '설치를 취소했습니다. 아무것도 바뀌지 않았습니다.' }
}

$p = @{
    claudeDir      = Join-Path $HomeDir '.claude'
    claudeSettings = Join-Path $HomeDir '.claude\settings.json'
    codexHooks     = Join-Path $HomeDir '.codex\hooks.json'
    agyHooks       = Join-Path $HomeDir '.gemini\config\hooks.json'
    agySettings    = Join-Path $HomeDir '.gemini\antigravity-cli\settings.json'
}

# 1. Backup every file this script may touch
Step '1/5 기존 파일 백업'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path $HomeDir ".claude\backups\harness-install-$stamp"
for ($i = 2; Test-Path $backup; $i++) { $backup = Join-Path $HomeDir ".claude\backups\harness-install-$stamp-$i" }  # same-second reinstall
$targets = @('.claude\CLAUDE.md', '.claude\CLAUDE.base.md', '.claude\harness-reminder.md', '.claude\harness-reminder.js', '.claude\sync-harness.ps1',
    '.claude\update-harness.ps1', '.claude\guard-hook.js', '.claude\guard-hook.test.js', '.claude\check-codex-hooks.js', '.claude\harness-strict.json', '.claude\harness-blocks.json',
    '.claude\guard\config.json', '.claude\guard\settings.js', '.claude\guard\shell.js', '.claude\guard\checks.js', '.claude\guard\decide.js', '.claude\guard\log.js',
    '.claude\settings.json', '.codex\hooks.json', '.codex\AGENTS.md',
    '.gemini\GEMINI.md', '.gemini\config\hooks.json', '.gemini\antigravity-cli\settings.json')
if ($realHome -and $has.codex -and ($selectedPlugins -contains 'ponytail' -or $selectedPlugins -contains 'caveman') -and (Get-Command codex -ErrorAction SilentlyContinue)) {
    $targets += '.codex\config.toml'
}
$n = 0
foreach ($rel in $targets) {
    $src = Join-Path $HomeDir $rel
    if (-not (Test-Path $src)) { continue }
    $dst = Join-Path $backup $rel
    if ($PSCmdlet.ShouldProcess($src, "backup to $dst")) {
        New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
        Copy-Item $src $dst
    }
    $n++
}
$existed = @($targets | Where-Object { Test-Path (Join-Path $HomeDir $_) })
function Save-CreatedFiles {
    if ($dry) { return }
    $created = @($targets | Where-Object { $existed -notcontains $_ -and (Test-Path -LiteralPath (Join-Path $HomeDir $_) -PathType Leaf) })
    if (-not $created.Count) { return }
    [void][IO.Directory]::CreateDirectory($backup)
    $list = Join-Path $backup 'new-files.txt'
    $pending = $list + '.pending'
    [IO.File]::WriteAllLines($pending, [string[]](@('# created by install') + $created))
    if ([IO.File]::Exists($list)) { [IO.File]::Replace($pending, $list, [System.Management.Automation.Language.NullString]::Value) }
    else { [IO.File]::Move($pending, $list) }
}
$backupReady = -not $dry
"  파일 $n 개 -> $backup"

# 2. Harness files
Step '2/5 AI 작업 규칙 파일 설치'
# Rule sources: basic has its own files; dev and unity share CLAUDE.dev.md. Chosen blocks fill the <!-- BLOCKS --> slot in order.
$h = Join-Path $pkg 'harness'
$utf8 = New-Object System.Text.UTF8Encoding $false
if ($Rules -eq 'basic') {
    $ruleText = [IO.File]::ReadAllText((Join-Path $h 'CLAUDE.basic.md'), $utf8)
    $reminderSrc = Join-Path $h 'harness-reminder.basic.md'
} else {
    $ruleText = [IO.File]::ReadAllText((Join-Path $h 'CLAUDE.dev.md'), $utf8)
    $reminderSrc = Join-Path $h 'harness-reminder.dev.md'
}
$blockText = ($blocks | ForEach-Object { [IO.File]::ReadAllText((Join-Path $h "blocks\$_.md"), $utf8) }) -join ''
$ruleText = $ruleText -replace '(?m)^<!-- BLOCKS -->\r?\n', $blockText.Replace('$', '$$')
# Autonomous takes the place of these two sections, so the rules never say both "wait for OK" and "proceed".
if ($blocks -contains 'autonomous') {
    $ruleText = $ruleText -replace '(?ms)^### (Plan approval before execution|Subagents and other agents)\r?\n.*?(?=^##)', ''
}
$blockStamp = if ($blocks) { " blocks=$($blocks -join ',')" } else { '' }
# CLAUDE.md is rebuilt by sync-harness.ps1 (step 5) from CLAUDE.base.md + the user's CLAUDE.local.md, which install never overwrites.
$existing = Join-Path $p.claudeDir 'CLAUDE.md'
$localRules = Join-Path $p.claudeDir 'CLAUDE.local.md'
if ((Test-Path $existing) -and -not (Test-Path $localRules)) {
    $old = [IO.File]::ReadAllText($existing, $utf8)
    if ($old -match '^<!-- ai-cli-harness ') { }  # built by this installer: personal rules already live in CLAUDE.local.md
    elseif ($old -match '^\s*# Global harness') {
        Write-Warning "이전 버전의 하네스 규칙(CLAUDE.md)을 교체합니다. 직접 추가한 줄이 있었다면 백업($backup\.claude\CLAUDE.md)에서 그 줄만 $localRules 로 옮긴 뒤 점검하기.bat를 실행하세요."
    } else {
        Write-Host "  기존 CLAUDE.md는 직접 쓰신 규칙으로 보입니다. 하네스 규칙 뒤에 붙여 계속 쓸 수 있습니다."
        if (-not $Yes -and -not $dry) {
            Write-Host '    Y (권장, Enter): 내 규칙을 CLAUDE.local.md로 옮겨 하네스 규칙 뒤에 계속 적용합니다.'
            Write-Host '    N: 내 규칙은 백업에만 남고 AI에게 더 이상 적용되지 않습니다.'
        }
        # Enter keeps the user's rules: only an explicit N leaves them in the backup alone.
        $move = -not $dry -and ($KeepExistingRules -or (-not $Yes -and ((Read-Host '  내 규칙을 옮길까요? (Y/n, Enter = Y)') -notmatch '^[nN]')))
        if ($move) { Copy-Item $existing $localRules; "  옮김: $localRules" }
        elseif ($dry -and $KeepExistingRules) { "  기존 CLAUDE.md 내용을 $localRules 에 복사합니다." }
        else { Write-Warning "옮기지 않았습니다. 내 규칙은 AI에게 더 이상 적용되지 않고 백업에만 있습니다: $backup\.claude\CLAUDE.md (다시 쓰려면 그 내용을 $localRules 로 옮긴 뒤 점검하기.bat 실행)" }
    }
}
if ($PSCmdlet.ShouldProcess((Join-Path $p.claudeDir 'CLAUDE.base.md'), "write ($Rules)")) {
    New-Item -ItemType Directory -Force $p.claudeDir | Out-Null
    [IO.File]::WriteAllText((Join-Path $p.claudeDir 'CLAUDE.base.md'), "<!-- ai-cli-harness $HarnessVersion rules=$Rules$blockStamp -->`n" + $ruleText, $utf8)
    $reminder = [IO.File]::ReadAllText($reminderSrc, $utf8)
    $nl = if ($reminder -match "`r`n") { "`r`n" } else { "`n" }  # keep the source's line endings (a release zip has LF)
    $reminder = $reminder.TrimEnd()
    if ($blocks -contains 'meeting') {
        $next = ([regex]::Matches($reminder, '(?m)^\d+\.')).Count + 1
        $reminder += "$nl$next. Check-in meeting (`"회의`") at a safe stopping point after context compaction, ~15 user requests or ~50 tool calls, or a direction change. Skip for short simple sessions. During an autonomous run, write it to the status file and keep going."
    }
    if ($blocks -contains 'autonomous') {
        # Items 2 (plan approval) and 6 (stuck: ask) are replaced, not contradicted by a later line.
        $reminder = $reminder -replace '(?m)^2\. [^\r\n]*','2. Autonomous mode: reversible local work inside the goal proceeds, step after step, then show the result. Fix verified in-scope review findings without asking for a plan; commit to a work branch and push it. Record assumptions and blocked items in the task status file (`_ai/<task>/README.md`). In the final report, give evidence for completed work and list assumptions and rejected findings. For each unfinished task, name it, explicitly say it is blocked or awaiting approval, and give the reason in the same sentence. End with any open decisions under a Questions heading (translated if needed). Ask them in one numbered round, each with your recommended answer. Ask first for item 3 actions not yet approved, a default-branch commit or push, PR/merge/tag/release, and hook, permission or harness changes. A guard denial is a no: record it as blocked, never route around it.'
        $reminder = $reminder -replace '(?m)^6\. [^\r\n]*','6. Same problem fails 2-3 times: record it as blocked with attempts and hypotheses, move on to the next item.'
    }
    [IO.File]::WriteAllText((Join-Path $p.claudeDir 'harness-reminder.md'), $reminder + $nl, $utf8)
    # The guard turns on block rules (e.g. unity-file) only for the blocks listed here.
    # pstack / noPlugins / plugins: remembered so a reinstall without those options keeps them.
    $pluginChoice = @($Plugins -split ',' | ForEach-Object { $_.Trim().ToLowerInvariant() } | Where-Object { $_ -and $_ -ne 'pstack' } | Select-Object -Unique)
    [IO.File]::WriteAllText((Join-Path $p.claudeDir 'harness-blocks.json'), (ConvertTo-Json @{ blocks = @($blocks); pstack = [bool]$Pstack; noPlugins = [bool]$NoPlugins; plugins = $pluginChoice } -Compress) + "`n", $utf8)
}
"  CLAUDE.base.md, harness-reminder.md, harness-blocks.json ($Rules$blockStamp $HarnessVersion)"
if ($PSCmdlet.ShouldProcess((Join-Path $p.claudeDir 'guard'), 'create folder')) { New-Item -ItemType Directory -Force (Join-Path $p.claudeDir 'guard') | Out-Null }
# guard-hook.js last: hooks already registered run it at once, so its modules must be in place first.
foreach ($f in 'harness-reminder.js', 'sync-harness.ps1', 'update-harness.ps1', 'guard-hook.test.js', 'check-codex-hooks.js',
    'guard\config.json', 'guard\settings.js', 'guard\shell.js', 'guard\checks.js', 'guard\decide.js', 'guard\log.js', 'guard-hook.js') {
    if ($PSCmdlet.ShouldProcess((Join-Path $p.claudeDir $f), 'copy')) {
        Copy-Item (Join-Path $h $f) (Join-Path $p.claudeDir $f) -Force
    }
    "  $f"
}
Save-CreatedFiles

# 3. Reminder hooks (appended next to existing hooks, never duplicated)
Step '3/5 알림 훅, 안전 훅 등록'
$js = Join-Path $p.claudeDir 'harness-reminder.js'
Merge prompt-hook $p.claudeSettings $js claude
if ($has.codex) { Merge prompt-hook $p.codexHooks $js codex }
Merge compact-hook $p.claudeSettings $js claude
if ($has.codex) { Merge compact-hook $p.codexHooks $js codex }
if ($has.agy)   { Merge agy-hook    $p.agyHooks   $js agy }
$guard = Join-Path $p.claudeDir 'guard-hook.js'
Merge guard-hook $p.claudeSettings $guard claude
if ($has.codex) { Merge guard-hook $p.codexHooks $guard codex }
if ($has.agy)   { Merge agy-guard  $p.agyHooks   $guard agy }
# Strict: Claude's own deny rules on top of the guard; the rules added are recorded so uninstall removes only those.
$strictRecord = Join-Path $p.claudeDir 'harness-strict.json'
if ($Strict) { Merge strict-deny $p.claudeSettings $strictRecord }
elseif (Test-Path $strictRecord) {
    # -Strict:$false turns it off: remove only the deny rules the harness recorded, then the record (kept in the backup).
    Merge remove-strict $p.claudeSettings $strictRecord
    if ($PSCmdlet.ShouldProcess($strictRecord, 'remove (strict off)')) { Remove-Item $strictRecord }
}

# 3b. agy defaults (optional): fewer needless permission prompts
if ($AgyDefaults) {
    Step 'agy 기본값'
    if ($has.agy) { Merge agy-defaults $p.agySettings } else { '  건너뜀: agy 없음' }
}
Save-CreatedFiles

# 4. Plugins (use the CLIs, so only against the real home)
Step '4/5 플러그인 설치'
if (-not $selectedPlugins.Count) { '  선택한 플러그인 없음' }
elseif (-not $realHome) { Write-Warning '건너뜀: 플러그인은 실제 사용자 폴더에만 설치됩니다.' }
elseif ($PSCmdlet.ShouldProcess(($selectedPlugins -join ', '), 'install plugins')) {
    # A marketplace already added from an unpinned source cannot be re-added pinned (both CLIs refuse); keep it and say so.
    $unpinned = @()
    # The Claude desktop app alone has no `claude` command; plugins installed by the CLI also reach the app's Code tab
    if (-not $has.claude) { '  건너뜀: Claude 없음 (Claude 플러그인)' }
    elseif (Install-WithWinget claude 'Anthropic.ClaudeCode' 'Claude Code(플러그인 설치용)') {
        try { $known = @((Invoke-Native { claude plugin marketplace list --json }) -join "`n" | ConvertFrom-Json) } catch { $known = @() }
        foreach ($name in $selectedPlugins) {
            $pl = $pluginSources[$name]; $m = if ($pl.market) { $pl.market } else { $name }
            $cur = $known | Where-Object { $_.name -eq $m }
            if (-not $cur) { Invoke-Native { claude plugin marketplace add "$($pl.repo)#$($pl.sha)" } }
            elseif (-not (Test-Pinned $cur $pl)) { $unpinned += "Claude $name" }
            Invoke-Native { claude plugin install "$name@$m" }
            if ($LASTEXITCODE -ne 0) { Write-Warning "Claude 플러그인 설치 실패: $name" }
        }
    } else { Write-Warning '건너뜀: claude 명령이 없어 Claude 플러그인을 설치하지 못했습니다. 규칙은 설치됩니다. 나중에 Claude Code를 설치하고 설치하기.bat를 다시 실행하세요.' }
    if ($has.codex -and -not (Get-Command codex -ErrorAction SilentlyContinue)) {
        Write-Warning '건너뜀: codex 명령이 없어 Codex 플러그인을 설치하지 못했습니다. 규칙은 설치됩니다.'
    } elseif ($has.codex -and $selectedPlugins -contains 'ponytail') {
        $pl = $pluginSources.ponytail
        $toml = Join-Path $HomeDir '.codex\config.toml'
        $cfg = if (Test-Path $toml) { [IO.File]::ReadAllText($toml) } else { '' }
        $pinned = Test-CodexPinned $cfg $pl
        if ($null -eq $pinned) { Invoke-Native { codex plugin marketplace add $pl.repo --ref $pl.sha } }
        elseif (-not $pinned) { $unpinned += 'Codex ponytail' }
        Invoke-Native { codex plugin add 'ponytail@ponytail' }
        if ($LASTEXITCODE -ne 0) { Write-Warning 'Codex 플러그인 설치 실패: ponytail' }
    }
    if ($has.codex -and $selectedPlugins -contains 'caveman' -and (Get-Command codex -ErrorAction SilentlyContinue)) {
        # caveman has no Codex marketplace; its own installer adds the Codex skills + SessionStart hook
        Invoke-Native { npx -y "github:$($pluginSources.caveman.repo)#$($pluginSources.caveman.sha)" -- --only codex }
        if ($LASTEXITCODE -ne 0) { Write-Warning 'Codex 플러그인 설치 실패: caveman' }
    }
    # Autonomous on Claude needs pstack; a failed plugin step must not look like a finished install.
    if ($blocks -contains 'autonomous' -and (Get-Command claude -ErrorAction SilentlyContinue)) {
        if (-not (Test-UserPstack)) { Write-Warning '자율형 규칙은 설치했지만 pstack 플러그인이 설치되지 않았습니다. Claude는 자율형 규칙의 대체 절차(작성 서브에이전트 1개)로 동작합니다. 인터넷 연결을 확인하고 설치하기.bat을 다시 실행하거나 README "pstack"의 명령으로 설치하세요.' }
    }
    if ($unpinned) { Write-Host "  참고: 이미 설치된 플러그인($($unpinned -join ', '))은 버전 고정 없이 그대로 둡니다. 고정하는 방법은 README의 '플러그인 버전 고정'을 보세요." -ForegroundColor Yellow }
}
Save-CreatedFiles

# 5. Sync harness copies
Step '5/5 Codex, agy에 규칙 복사'
if ($PSCmdlet.ShouldProcess('AGENTS.md, GEMINI.md', 'sync')) {
    foreach ($d in @(if ($has.codex) { '.codex' }) + @(if ($has.agy) { '.gemini' })) {
        New-Item -ItemType Directory -Force (Join-Path $HomeDir $d) | Out-Null
    }
    & (Join-Path $p.claudeDir 'sync-harness.ps1') -HomeDir $HomeDir -Rebuild -NoUpdateCheck:$NoPlugins | ForEach-Object { "  $_" }
}
Save-CreatedFiles

# Shortcuts: the app lives deep in harness-package\<version>; keep a Start menu entry on the newest one.
$appExe = Join-Path $pkg 'AI-CLI-Harness.exe'
if (Test-Path -LiteralPath $pkg) {
    $name = 'AI CLI Harness.lnk'  # ASCII: WScript.Shell cannot save a name outside the ANSI code page (non-Korean Windows)
    # The real home asks Windows: the desktop may be redirected (OneDrive). A temp home (tests) uses its own folders.
    $programs = Join-Path $HomeDir 'AppData\Roaming\Microsoft\Windows\Start Menu\Programs'
    $desktop = Join-Path $HomeDir 'Desktop'
    if ($realHome -and [Environment]::GetFolderPath('Programs')) { $programs = [Environment]::GetFolderPath('Programs') }
    if ($realHome -and [Environment]::GetFolderPath('Desktop')) { $desktop = [Environment]::GetFolderPath('Desktop') }
    # Given: create/retarget (true) or remove ours (false). Not given: retarget an existing one of ours; the Start menu
    # one is also created on a first install. Never take over or remove a user's own shortcut.
    $wanted = @(
        @{ Lnk = Join-Path $programs $name; Param = 'StartMenuShortcut'; Default = $firstInstall }
        @{ Lnk = Join-Path $desktop $name; Param = 'DesktopShortcut'; Default = $false }
    )
    foreach ($w in $wanted) {
        $lnk = $w.Lnk
        $ours = $false
        if (Test-Path -LiteralPath $lnk) {
            $t = try { (New-Object -ComObject WScript.Shell).CreateShortcut($lnk).TargetPath } catch { '' }
            $ours = [bool]$t -and [IO.Path]::GetFileName($t) -eq 'AI-CLI-Harness.exe'
        }
        $given = $PSBoundParameters.ContainsKey($w.Param)
        $want = if ($given) { [bool]$PSBoundParameters[$w.Param] } else { $ours -or $w.Default }
        if (-not $want) {
            if ($given -and $ours) {
                if (-not $PSCmdlet.ShouldProcess($lnk, 'remove shortcut')) { "  바로가기 제거할 곳: $lnk"; continue }
                try { Remove-Item -LiteralPath $lnk -Force -ErrorAction Stop; "  바로가기 제거: $lnk" } catch { Write-Warning "바로가기를 지우지 못했습니다 ($lnk): $($_.Exception.Message)" }
            }
            continue
        }
        if ((Test-Path -LiteralPath $lnk) -and -not $ours) { Write-Warning "같은 이름의 다른 바로가기가 있어 그대로 둡니다: $lnk"; continue }
        if (-not (Test-Path -LiteralPath $appExe)) { continue }  # a source checkout has no exe; removing above still applies
        if (-not $PSCmdlet.ShouldProcess($lnk, "shortcut to $appExe")) { "  바로가기 만들 곳: $lnk"; continue }
        try {
            New-Item -ItemType Directory -Force (Split-Path $lnk) | Out-Null
            $sc = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
            $sc.TargetPath = $appExe; $sc.WorkingDirectory = $pkg; $sc.IconLocation = $appExe
            $sc.Save()
            "  바로가기: $lnk -> $appExe"
        } catch { Write-Warning "바로가기를 만들지 못했습니다 ($lnk): $($_.Exception.Message)" }
    }
}

Step '설치 완료. 이제 할 일'
'  1. 열려 있는 Claude(또는 Codex, agy) 창을 모두 닫고 다시 엽니다. 새 설정은 새로 열 때 적용됩니다.'
'  2. Claude 앱(또는 Claude Code)에 로그인되어 있지 않다면 로그인합니다.'
if ($has.codex) { '  3. Codex: Codex 앱(또는 codex)을 처음 열 때 새 훅을 믿을지 물으면 승인합니다.' }
'  4. 확인: Claude에게 "HARNESS REMINDER로 시작하는 글이 보여?"라고 물어봅니다. 보인다고 하면 성공입니다.'
'  5. 내 방식으로 바꾸려면: Claude에게 "내 규칙에 ○○ 추가해줘"라고 말하거나, 안전장치는 안전장치-설정하기.bat으로 켜고 끕니다. (README "하네스 규칙을 내 방식으로 바꾸기")'
exit 0  # success; a leftover exit code from a native tool above must not read as a failure
