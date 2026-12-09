param([string]$HomeDir = $HOME, [switch]$Job, [switch]$SelfTest)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot

if ($Job) {
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $OutputEncoding = [Console]::OutputEncoding
    try {
        $request = $env:AI_CLI_HARNESS_JOB | ConvertFrom-Json
        $argsForScript = @{ HomeDir = $request.HomeDir }
        foreach ($arg in $request.Arguments.PSObject.Properties) { $argsForScript[$arg.Name] = $arg.Value }
        $scriptPath = switch ($request.Action) {
            Install { Join-Path $root 'install.ps1' }
            Check { Join-Path $request.HomeDir '.claude\sync-harness.ps1' }
            Guard { Join-Path $root 'guard-settings.ps1' }
            Restore { Join-Path $root 'restore.ps1' }
            Uninstall { Join-Path $root 'uninstall.ps1' }
            default { throw 'Unknown app action.' }
        }
        if (-not (Test-Path -LiteralPath $scriptPath -PathType Leaf)) { throw '하네스를 먼저 설치하세요.' }
        $global:LASTEXITCODE = 0
        & $scriptPath @argsForScript
        exit $LASTEXITCODE
    } catch {
        [Console]::Error.WriteLine($_.Exception.Message)
        exit 1
    }
}

. (Join-Path $root 'install-ui.ps1')
. (Join-Path $root 'tools\install-checks.ps1')
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$version = [IO.File]::ReadAllText((Join-Path $root 'VERSION')).Trim()
$form = New-Object Windows.Forms.Form -Property @{
    Text = "AI CLI 하네스 $version"; StartPosition = 'CenterScreen'
    ClientSize = New-Object Drawing.Size(800, 680)
    MinimumSize = New-Object Drawing.Size(680, 580)
    Font = New-Object Drawing.Font('Malgun Gothic', 10)
}
$layout = New-Object Windows.Forms.TableLayoutPanel -Property @{ Dock = 'Fill'; RowCount = 4; ColumnCount = 1; Padding = 12 }
$layout.RowStyles.Add([Windows.Forms.RowStyle]::new('AutoSize')) | Out-Null
$layout.RowStyles.Add([Windows.Forms.RowStyle]::new('Percent', 78)) | Out-Null
$layout.RowStyles.Add([Windows.Forms.RowStyle]::new('AutoSize')) | Out-Null
$layout.RowStyles.Add([Windows.Forms.RowStyle]::new('Percent', 22)) | Out-Null
$form.Controls.Add($layout)

$homeStatus = New-Object Windows.Forms.Label -Property @{ AutoSize = $true; Margin = '0,0,0,10' }
$layout.Controls.Add($homeStatus, 0, 0)
$tabs = New-Object Windows.Forms.TabControl -Property @{ Dock = 'Fill' }
$layout.Controls.Add($tabs, 0, 1)
$commands = New-Object Windows.Forms.FlowLayoutPanel -Property @{ AutoSize = $true; Dock = 'Fill'; Margin = '0,6,0,4' }
$layout.Controls.Add($commands, 0, 2)
$status = New-Object Windows.Forms.Label -Property @{ AutoSize = $true; Text = '준비'; Margin = '4,8,12,0' }
$commands.Controls.Add($status)
$apply = New-Object Windows.Forms.Button -Property @{ AutoSize = $true; Visible = $false }
$commands.Controls.Add($apply)
$installPreview = New-Object Windows.Forms.Button -Property @{ Text = '설치 미리보기'; AutoSize = $true }
$commands.Controls.Add($installPreview)
$log = New-Object Windows.Forms.TextBox -Property @{
    Dock = 'Fill'; ReadOnly = $true; Multiline = $true; ScrollBars = 'Vertical'; BackColor = [Drawing.SystemColors]::Window
    AccessibleName = '실행 결과와 상세 로그'
}
$layout.Controls.Add($log, 0, 3)

function New-Page($title) {
    $page = New-Object Windows.Forms.TabPage -Property @{ Text = $title }
    $body = New-Object Windows.Forms.FlowLayoutPanel -Property @{
        Dock = 'Fill'; FlowDirection = 'TopDown'; WrapContents = $false; AutoScroll = $true; Padding = 12
    }
    $page.Controls.Add($body)
    $tabs.TabPages.Add($page)
    $body
}
function New-Label($page, $content) {
    $label = New-Object Windows.Forms.Label -Property @{ Text = $content; AutoSize = $true; MaximumSize = '610,0' }
    $page.Controls.Add($label)
    $label
}
function Add-Label($page, $content) {
    [void](New-Label $page $content)
}
function Add-Heading($page, $content) {
    $label = New-Label $page $content
    $label.Font = [Drawing.Font]::new($form.Font, [Drawing.FontStyle]::Bold)
    $label.Margin = '3,8,3,0'
}
function New-Row($page) {
    $row = New-Object Windows.Forms.FlowLayoutPanel -Property @{ AutoSize = $true; Margin = '0,0,0,3' }
    $page.Controls.Add($row)
    $row
}
function Add-Box($page, $content, $checked = $false) {
    $box = New-Object Windows.Forms.CheckBox -Property @{ Text = $content; AutoSize = $true; Checked = $checked }
    $page.Controls.Add($box)
    $box
}
function Add-Button($page, $content, $click) {
    $button = New-Object Windows.Forms.Button -Property @{ Text = $content; AutoSize = $true; Margin = '3,8,3,3' }
    $button.Add_Click($click)
    $page.Controls.Add($button)
}

$install = New-Page '설치'
Add-Heading $install 'AI CLI 하네스'
Add-Label $install 'Claude Code, Codex, Antigravity CLI에 공통 규칙과 안전 훅을 설치해 한글 파일 깨짐과 위험한 Git 작업을 줄입니다.'
Add-Heading $install '필수 프로그램'
$nodeStatus = New-Label $install ''
$clientStatus = New-Label $install ''
$nodeSetup = Add-Box $install 'Node.js LTS 자동 설치 (인터넷 사용)'
$claudeSetup = Add-Box $install 'Claude Code 자동 설치 (인터넷 사용)'
$setupHelp = New-Label $install '직접 설치하려면 nodejs.org 또는 claude.com/claude-code에서 설치 후 앱을 다시 여세요.'
$previous = Get-PreviousChoice $HomeDir
Add-Heading $install '하네스가 적용할 규칙'
$profile = New-Object Windows.Forms.ComboBox -Property @{
    DropDownStyle = 'DropDownList'; Width = 425; AccessibleName = '작업 규칙'
}
$profile.Items.AddRange(@('일반 사용자 · 계획 확인과 원본 보호', '개발자 · Git, 인코딩, 테스트 규칙 추가'))
$profile.SelectedIndex = [int]($previous.Rules -eq 'dev')
$install.Controls.Add($profile)
$domains = [ordered]@{ office = '엑셀·워드·한글'; web = '웹·데이터베이스'; data = '데이터 분석'; unity = 'Unity'; meeting = '긴 작업 중간 점검'; autonomous = '자율형 · 개발자 전용' }
$blockBoxes = [ordered]@{}
$domainRow = New-Row $install
foreach ($domain in $domains.Keys) { $blockBoxes[$domain] = Add-Box $domainRow $domains[$domain] ($previous.Blocks -contains $domain) }
$plannedRules = New-Label $install ''
$script:meetingTouched = -not $previous.Fresh
$blockBoxes.meeting.Add_Click({ $script:meetingTouched = $true })
$profile.Add_SelectedIndexChanged({ if ($profile.SelectedIndex -eq 1 -and -not $script:meetingTouched) { $blockBoxes.meeting.Checked = $true } })
$strict = Add-Box $install '엄격 모드 · Claude의 비밀 파일 읽기와 강제 push 등 차단' $previous.Strict
$keep = Add-Box $install '기존 CLAUDE.md의 개인 규칙을 계속 적용' $true
Add-Heading $install '선택 플러그인'
Add-Label $install '선택한 플러그인은 Claude Code와 Codex에 다운로드합니다. Antigravity CLI(agy)에는 공통 규칙과 안전 훅만 적용합니다.'
$pluginRow = New-Row $install
$pluginOn = { param($n) -not $previous.NoPlugins -and (-not @($previous.Plugins).Count -or @($previous.Plugins) -contains $n) }
$caveman = Add-Box $pluginRow 'caveman · 짧은 답변' (& $pluginOn 'caveman')
$ponytail = Add-Box $pluginRow 'ponytail · 필요한 만큼만 코드 변경' (& $pluginOn 'ponytail')
$pstack = Add-Box $pluginRow 'pstack · 작업 절차 스킬 (개발자, 자율형은 항상)' $previous.Pstack
# Autonomous and pstack are developer-only; autonomous always brings pstack and drops the automatic meeting.
$syncDev = {
    $dev = $profile.SelectedIndex -eq 1
    $auto = $blockBoxes.autonomous
    $auto.Enabled = $dev; if (-not $dev) { $auto.Checked = $false }
    if ($auto.Checked) { $pstack.Checked = $true }
    $pstack.Enabled = $dev -and -not $auto.Checked; if (-not $dev) { $pstack.Checked = $false }
}
& $syncDev
$profile.Add_SelectedIndexChanged($syncDev)
$blockBoxes.autonomous.Add_CheckedChanged($syncDev)
$blockBoxes.autonomous.Add_Click({ if ($blockBoxes.autonomous.Checked -and -not $script:meetingTouched) { $blockBoxes.meeting.Checked = $false } })

$check = New-Page '점검'
Add-Label $check '개인 규칙을 각 CLI에 반영하고, 훅 등록 상태와 경고를 확인합니다.'

$guard = New-Page '안전장치'
Add-Label $guard '공통 훅과 설치한 분야의 훅을 표시합니다. 체크를 풀고 저장하면 해당 훅이 꺼집니다.'
$ruleTabs = New-Object Windows.Forms.TabControl -Property @{
    Width = 625; Height = 230; AccessibleName = '안전장치 분류'
}
$guard.Controls.Add($ruleTabs)
$foldersPanel = New-Object Windows.Forms.FlowLayoutPanel -Property @{
    AutoSize = $true; FlowDirection = 'TopDown'; WrapContents = $false
}
$guard.Controls.Add($foldersPanel)
Add-Label $foldersPanel '원본 폴더를 등록하면 그 안의 기존 데이터·Office 파일에 쓰기 전에 확인합니다.'
$foldersList = New-Object Windows.Forms.ListBox -Property @{
    Width = 625; Height = 64; HorizontalScrollbar = $true; AccessibleName = '등록된 원본 보호 폴더'
}
$foldersPanel.Controls.Add($foldersList)
$folderButtons = New-Row $foldersPanel
function Import-FolderPicker {
    if (-not ('Harness.FolderPicker' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'FolderPicker.cs') }
}
Add-Button $folderButtons '원본 폴더 추가' {
    try {
        Import-FolderPicker
        $selectedFolder = [Harness.FolderPicker]::Show($form.Handle, '보호할 원본 폴더 선택')
        if (-not $selectedFolder) { return }
        if ($selectedFolder -notmatch '^[A-Za-z]:[\\/]') {
            $status.Text = '이 PC의 폴더를 선택하세요.'
            return
        }
        $folder = [IO.Path]::GetFullPath($selectedFolder)
        if ($foldersList.Items -notcontains $folder) { [void]$foldersList.Items.Add($folder) }
        $foldersList.SelectedItem = $folder
    } catch {
        $status.Text = '폴더 선택 창을 열지 못했습니다.'
        $log.Text = $_.Exception.Message
    }
}
Add-Button $folderButtons '선택한 폴더 등록 해제' {
    if ($foldersList.SelectedIndex -ge 0) { $foldersList.Items.RemoveAt($foldersList.SelectedIndex) }
}

$recovery = New-Page '복구·제거'
Add-Label $recovery '설치 이전 상태로 되돌릴 백업'
$backups = New-Object Windows.Forms.ComboBox -Property @{
    DropDownStyle = 'DropDownList'; Width = 300; AccessibleName = '설치 백업'
}
$recovery.Controls.Add($backups)

function Refresh-Prerequisites {
    $hasNode = [bool](Get-Command node -ErrorAction SilentlyContinue)
    $found = Get-HarnessClients $HomeDir
    $clients = @(@{ Key = 'claude'; Text = 'Claude' }, @{ Key = 'codex'; Text = 'Codex' }, @{ Key = 'agy'; Text = 'Antigravity CLI' } |
        Where-Object { $found[$_.Key] } | ForEach-Object { $_.Text })
    $winget = [bool](Get-Command winget -ErrorAction SilentlyContinue)
    $nodeStatus.Text = if ($hasNode) { 'Node.js 감지됨 · 안전 훅과 설정 병합에 필요합니다.' }
        else { 'Node.js 필요 · 안전 훅과 설정 병합에 사용합니다.' }
    $clientStatus.Text = if ($clients.Count) { '지원 도구 감지됨 · ' + ($clients -join ', ') }
        else { 'Claude Code, Codex, Antigravity CLI 중 하나를 설치해야 합니다.' }
    $nodeSetup.Visible = -not $hasNode -and $winget
    $claudeSetup.Visible = -not $clients.Count -and $winget
    $setupHelp.Visible = -not $hasNode -or -not $clients.Count
    $installPreview.Enabled = ($hasNode -or ($winget -and $nodeSetup.Checked)) -and ($clients.Count -or ($winget -and $claudeSetup.Checked))
}

function Refresh-PlannedRules {
    $draft = @($script:allRules | Where-Object { $_.Domain -and $blockBoxes[$_.Domain].Checked })
    $commonCount = @($script:allRules | Where-Object { -not $_.Domain }).Count
    $plannedRules.Text = "적용 예정 · 공통 ${commonCount}개"
    if ($draft) { $plannedRules.Text += ' + ' + ($draft.Title -join ', ') }
}

function Refresh-Settings {
    Refresh-Prerequisites
    $base = Join-Path $HomeDir '.claude\CLAUDE.base.md'
    $installed = '설치 기록 없음'
    if (Test-Path -LiteralPath $base -PathType Leaf) {
        $stamp = [IO.File]::ReadAllText($base) -split "\r?\n", 2 | Select-Object -First 1
        $installed = if ($stamp -match '^<!-- ai-cli-harness (\S+)') { "설치 $($Matches[1])" } else { '설치 버전 확인 필요' }
    }
    $homeStatus.Text = "$installed   |   패키지 v$version"
    $selected = $backups.SelectedItem
    $backups.Items.Clear()
    foreach ($backup in Get-ChildItem -LiteralPath (Join-Path $HomeDir '.claude\backups') -Directory -Filter 'harness-install-*' -ErrorAction SilentlyContinue | Sort-Object Name -Descending) {
        if ($backup.Name -match '^harness-install-\d{8}-\d{6}(?:-\d+)?$') { [void]$backups.Items.Add($backup.Name) }
    }
    if ($backups.Items.Count) {
        $index = if ($selected) { $backups.Items.IndexOf($selected) } else { 0 }
        $backups.SelectedIndex = [Math]::Max(0, $index)
    }
    $selectedGroup = $ruleTabs.SelectedIndex
    while ($ruleTabs.TabPages.Count) { $ruleTabs.TabPages[0].Dispose() }
    $script:ruleBoxes = @{}
    $global:LASTEXITCODE = 0
    $script:allRules = @(& (Join-Path $root 'guard-settings.ps1') -HomeDir $HomeDir -List)
    if ($LASTEXITCODE -ne 0) {
        $status.Text = '안전장치 설정 확인 필요'
        $log.AppendText([Environment]::NewLine + 'harness-local.json을 읽을 수 없습니다. 파일 내용을 확인하세요.')
        $script:allRules = @()
    }
    $installedChoice = Get-PreviousChoice $HomeDir
    $script:installedDomains = @($installedChoice.Blocks)
    if (-not $installedChoice.Fresh -and -not (Test-Path -LiteralPath (Join-Path $HomeDir '.claude\harness-blocks.json'))) {
        $script:installedDomains = @('unity')
    }
    $script:rules = @($script:allRules | Where-Object { -not $_.Domain -or $script:installedDomains -contains $_.Domain })
    $script:savedFolders = if ($script:allRules.Count) { $script:allRules[0].ProtectedFolders -join [Environment]::NewLine } else { '' }
    $foldersList.Items.Clear()
    if ($script:savedFolders) { $foldersList.Items.AddRange(@($script:allRules[0].ProtectedFolders)) }
    $foldersPanel.Visible = $script:installedDomains -contains 'data' -or $script:installedDomains -contains 'office'
    Refresh-PlannedRules
    foreach ($group in $script:rules | Group-Object Group) {
        $page = New-Object Windows.Forms.TabPage -Property @{ Text = $group.Name }
        $panel = New-Object Windows.Forms.FlowLayoutPanel -Property @{
            Dock = 'Fill'; FlowDirection = 'TopDown'; WrapContents = $false; AutoScroll = $true; Padding = 6
        }
        $page.Controls.Add($panel)
        $ruleTabs.TabPages.Add($page)
        foreach ($rule in $group.Group) {
            # Same threshold as FREQUENT in guard-hook.js; harness-self is never suggested.
            $hint = if ($rule.Recent -ge 5 -and $rule.Enabled -and $rule.Name -ne 'harness-self') { ' · 일만 방해한다면 꺼도 됩니다' } else { '' }
            $script:ruleBoxes[$rule.Name] = Add-Box $panel ('{0} · 최근 7일 {1}회{2}' -f $rule.Title, $rule.Recent, $hint) $rule.Enabled
            Add-Label $panel $rule.Description
        }
    }
    if ($selectedGroup -ge 0 -and $selectedGroup -lt $ruleTabs.TabPages.Count) {
        $ruleTabs.SelectedIndex = $selectedGroup
    }
}

$script:pending = $null
$script:work = $null
$timer = New-Object Windows.Forms.Timer -Property @{ Interval = 150 }
function Clear-Preview {
    $script:pending = $null
    $apply.Visible = $false
}
function Start-Action($action, $arguments, $title, $preview = $false) {
    if ($script:work) { return }
    Clear-Preview
    $params = $arguments.Clone()
    if ($preview) { $params.WhatIf = $true }
    $info = New-Object Diagnostics.ProcessStartInfo -Property @{
        FileName = Join-Path $PSHOME 'powershell.exe'
        Arguments = ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}" -Job' -f $PSCommandPath)
        WorkingDirectory = $root; UseShellExecute = $false; CreateNoWindow = $true
        RedirectStandardOutput = $true; RedirectStandardError = $true
        StandardOutputEncoding = [Text.Encoding]::UTF8; StandardErrorEncoding = [Text.Encoding]::UTF8
    }
    $info.EnvironmentVariables['AI_CLI_HARNESS_JOB'] = @{
        Action = $action; Arguments = $params; HomeDir = $HomeDir
    } | ConvertTo-Json -Compress
    try {
        $process = [Diagnostics.Process]::Start($info)
        $script:work = @{
            Process = $process; Out = $process.StandardOutput.ReadToEndAsync(); Error = $process.StandardError.ReadToEndAsync()
            Action = $action; Arguments = $arguments; Title = $title; Preview = $preview
        }
        $status.Text = if ($preview) { "$title 미리보기 준비 중…" } else { "$title 중…" }
        $log.Clear()
        $installPreview.Enabled = $false
        $tabs.Enabled = $false
        $timer.Start()
    } catch {
        $status.Text = "$title 실패"
        $log.Text = $_.Exception.Message
    }
}
$timer.Add_Tick({
    $work = $script:work
    if (-not ($work.Process.HasExited -and $work.Out.IsCompleted -and $work.Error.IsCompleted)) { return }
    $timer.Stop()
    try {
        $code = $work.Process.ExitCode
        $output = $work.Out.Result
        $errors = $work.Error.Result
        $log.Text = ($output.TrimEnd() + [Environment]::NewLine + $errors.TrimEnd()).Trim()
        if ($code -ne 0) { $status.Text = "$($work.Title) 실패 (종료 코드 $code)" }
        elseif ($work.Preview) {
            $status.Text = '변경 내용을 읽고 적용을 확인하세요.'
            $apply.Text = "$($work.Title) 적용"
            $script:pending = $work
            $apply.Visible = $true
        } elseif ($errors.Trim() -or $output -match '(?im)^\s*(?:WARN\b|WARNING:|경고:|note: could not check|[1-9]\d* warning\(s\))') {
            $status.Text = "$($work.Title) · 확인 필요"
        } else { $status.Text = "$($work.Title) 완료" }
        if ($code -eq 0 -and -not $work.Preview -and $work.Action -ne 'Check') {
            if ($work.Action -eq 'Install' -and ($work.Arguments.InstallMissingNode -or $work.Arguments.InstallMissingClaude)) {
                $env:Path = $env:Path + ';' + [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
            }
            Refresh-Settings
        }
    } catch {
        $status.Text = "$($work.Title) · 확인 필요"
        $log.AppendText([Environment]::NewLine + $_.Exception.Message)
    } finally {
        $work.Process.Dispose()
        $script:work = $null
        $tabs.Enabled = $true
        Refresh-Prerequisites
    }
})
$tabs.Add_SelectedIndexChanged({ Clear-Preview; $installPreview.Visible = $tabs.SelectedIndex -eq 0 })
$profile.Add_SelectedIndexChanged({ Clear-Preview })
foreach ($box in @($blockBoxes.Values) + @($strict, $keep, $caveman, $ponytail, $pstack)) {
    $box.Add_CheckedChanged({ Clear-Preview; Refresh-PlannedRules })
}
$nodeSetup.Add_CheckedChanged({ Clear-Preview; Refresh-Prerequisites })
$claudeSetup.Add_CheckedChanged({ Clear-Preview; Refresh-Prerequisites })
$backups.Add_SelectedIndexChanged({ Clear-Preview })
$apply.Add_Click({
    if ($script:pending) {
        $next = $script:pending
        if ([Windows.Forms.MessageBox]::Show($form, '미리보기에 표시된 변경을 적용할까요?', $next.Title, 'YesNo', 'Question', 'Button2') -eq 'Yes') {
            Start-Action $next.Action $next.Arguments $next.Title
        }
    }
})
$installPreview.Add_Click({
    $selected = @(if ($caveman.Checked) { 'caveman' }; if ($ponytail.Checked) { 'ponytail' })
    $rules = @('basic', 'dev')[$profile.SelectedIndex]
    $withPstack = $pstack.Checked -and $rules -ne 'basic'
    $argsForInstall = Get-InstallArgs $rules @($blockBoxes.Keys | Where-Object { $blockBoxes[$_].Checked }) $strict.Checked (-not ($selected.Count -or $withPstack)) $withPstack
    $argsForInstall += @{
        Yes = $true; KeepExistingRules = $keep.Checked; Plugins = $selected -join ','; SkipPrerequisiteInstall = $true
        InstallMissingNode = $nodeSetup.Visible -and $nodeSetup.Checked
        InstallMissingClaude = $claudeSetup.Visible -and $claudeSetup.Checked
    }
    Start-Action Install $argsForInstall '설치' $true
})
Add-Button $check '점검 및 동기화' { Start-Action Check @{ NoUpdateCheck = $true } '점검' }
Add-Button $guard '안전장치 설정 저장' {
    $off = @(); $on = @()
    foreach ($rule in $script:rules) {
        $enabled = $script:ruleBoxes[$rule.Name].Checked
        if ($enabled -and -not $rule.Enabled) { $on += $rule.Name }
        elseif (-not $enabled -and $rule.Enabled) { $off += $rule.Name }
    }
    $argsForGuard = @{ Off = $off -join ','; On = $on -join ',' }
    $folderSelection = $foldersList.Items -join [Environment]::NewLine
    if ($foldersPanel.Visible -and $folderSelection -ne $script:savedFolders) { $argsForGuard.ProtectedFolders = $folderSelection }
    if (-not ($off.Count -or $on.Count -or $argsForGuard.ContainsKey('ProtectedFolders'))) { $status.Text = '저장할 변경이 없습니다.'; return }
    if ($off.Count -and [Windows.Forms.MessageBox]::Show($form,
        ('선택한 보호를 끕니다. 계속할까요?' + [Environment]::NewLine + ($off -join ', ')),
        '안전장치 설정', 'YesNo', 'Warning', 'Button2') -ne 'Yes') { return }
    Start-Action Guard $argsForGuard '안전장치 설정'
}
Add-Button $recovery '선택한 백업 미리보기' {
    if (-not $backups.SelectedItem) { $status.Text = '되돌릴 설치 백업이 없습니다.'; return }
    Start-Action Restore @{ BackupName = [string]$backups.SelectedItem; Yes = $true } '복구' $true
}
Add-Button $recovery '하네스 제거 미리보기' { Start-Action Uninstall @{ Yes = $true } '제거' $true }
$form.Add_FormClosing({ param($sender, $eventArgs) if ($script:work) { $eventArgs.Cancel = $true } })

try {
    Refresh-Settings
    if ($SelfTest) {
        Import-FolderPicker
        if (-not [Harness.FolderPicker]::SupportsFolderMode()) { exit 1 }
        if ($tabs.TabPages.Count -ne 4 -or ($tabs.TabPages | Where-Object { -not $_.Controls.Count })) { exit 1 }
        if ($ruleTabs.TabPages.Count -ne 4 -or $script:ruleBoxes.Count -ne $script:rules.Count) { exit 1 }
        foreach ($rule in $script:allRules) {
            $expected = -not $rule.Domain -or $script:installedDomains -contains $rule.Domain
            if ($script:ruleBoxes.ContainsKey($rule.Name) -ne $expected) { exit 1 }
        }
        if (($foldersList.Items -join [Environment]::NewLine) -ne $script:savedFolders -or $folderButtons.Controls.Count -ne 2) { exit 1 }
        $form.ShowInTaskbar = $false
        $form.Opacity = 0
        $form.Show()
        # Verify the button, worker process and result display with a read-only restore preview.
        $tabs.SelectedIndex = 3
        $button = $recovery.Controls | Where-Object { $_ -is [Windows.Forms.Button] } | Select-Object -First 1
        $button.PerformClick()
        if ($backups.Items.Count) {
            $timeout = [Diagnostics.Stopwatch]::StartNew()
            while ($script:work -and $timeout.Elapsed.TotalSeconds -lt 15) {
                [Windows.Forms.Application]::DoEvents()
                Start-Sleep -Milliseconds 20
            }
            if ($script:work -or -not $script:pending -or -not $apply.Visible) {
                [Console]::Error.WriteLine($status.Text + [Environment]::NewLine + $log.Text)
                exit 1
            }
        } elseif ($status.Text -ne '되돌릴 설치 백업이 없습니다.') { exit 1 }
        exit 0
    }
    [void]$form.ShowDialog()
} finally {
    $timer.Dispose()
    $form.Dispose()
}
