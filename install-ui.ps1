<#
.SYNOPSIS
  Checkbox window for install.ps1: pick rules, domain blocks and strict mode, then install.
  Started by 설치하기.bat. Exit code 3 = the window could not open (the .bat then falls back to the console installer).
.EXAMPLE
  .\install-ui.ps1 -WhatIf     # open the window, print the install.ps1 arguments, install nothing
#>
[CmdletBinding(SupportsShouldProcess)]
param()

# Window choices -> install.ps1 arguments. Kept separate so tests can dot-source this file without a window.
# A hashtable, not an array: an array splatted into a script in-process binds '-Rules' as a value, not a name.
# Every choice is passed, off ones too: install.ps1 keeps any option it is not given from the previous install.
function Get-InstallArgs([string]$Rules, [string[]]$Blocks, [bool]$Strict, [bool]$NoPlugins = $false, [bool]$Pstack = $false, [bool]$StartMenuShortcut = $true, [bool]$DesktopShortcut = $false) {
    # autonomous is for developer rules only (install.ps1 refuses it with basic).
    $b = @($Blocks | Where-Object { $_ -and -not ($_ -eq 'autonomous' -and $Rules -eq 'basic') })
    # pstack: developer rules only.
    $a = @{ Rules = $Rules; Add = $b -join ','; Strict = $Strict; NoPlugins = $NoPlugins; Pstack = $Pstack -and $Rules -ne 'basic' }
    # Shortcut choices only when the caller made them: install.ps1 keeps the current state otherwise.
    foreach ($k in 'StartMenuShortcut', 'DesktopShortcut') { if ($PSBoundParameters.ContainsKey($k)) { $a[$k] = $PSBoundParameters[$k] } }
    $a
}
# A shortcut of ours: the file exists and points at AI-CLI-Harness.exe (a same-named one elsewhere is the user's).
function Test-HarnessShortcut([string]$Lnk) {
    if (-not (Test-Path -LiteralPath $Lnk)) { return $false }
    try { [IO.Path]::GetFileName((New-Object -ComObject WScript.Shell).CreateShortcut($Lnk).TargetPath) -eq 'AI-CLI-Harness.exe' } catch { $false }
}
# The current install, so a reinstall starts from it.
function Get-PreviousChoice([string]$HomeDir) {
    $c = @{ Rules = 'basic'; Blocks = @(); Strict = $false; Pstack = $false; NoPlugins = $false; Plugins = @() }
    $base = Join-Path $HomeDir '.claude\CLAUDE.base.md'
    if (Test-Path $base) {
        $stamp = [IO.File]::ReadAllText($base) -split "`n" | Select-Object -First 1
        if ($stamp -match 'rules=(\w+)') { $c.Rules = if ($Matches[1] -eq 'basic') { 'basic' } else { 'dev' } }
        if ($stamp -match 'rules=unity') { $c.Blocks = @('unity') }  # installed before blocks existed
        $v = $null
        $old = $stamp -match 'ai-cli-harness v(\S+)' -and [version]::TryParse($Matches[1], [ref]$v) -and $v -lt [version]'1.5.0'
    }
    $bj = Join-Path $HomeDir '.claude\harness-blocks.json'
    $j = $null
    if (Test-Path $bj) { try { $j = [IO.File]::ReadAllText($bj) | ConvertFrom-Json; $c.Blocks = @($j.blocks); $c.Pstack = [bool]$j.pstack; $c.NoPlugins = [bool]$j.noPlugins; $c.Plugins = @($j.plugins | Where-Object { $_ }) } catch { } }
    # Meetings were built into every rule set before 1.5.0; keep them on for those installs.
    if ($old -and $c.Blocks -notcontains 'meeting') { $c.Blocks = @($c.Blocks) + 'meeting' }
    $c.PluginsRecorded = [bool]($j -and $j.PSObject.Properties['plugins'])
    $c.Fresh = -not (Test-Path $base)
    # 1.8.x and older did not record -NoPlugins, and installed plugins cannot tell (caveman may come from elsewhere):
    # download nothing until the user turns plugins on.
    $c.LegacyNoPlugins = -not $c.Fresh -and -not ($j -and $j.PSObject.Properties['noPlugins'])
    if ($c.LegacyNoPlugins) { $c.NoPlugins = $true }
    $c.Strict = Test-Path (Join-Path $HomeDir '.claude\harness-strict.json')
    $real = (Resolve-Path $HomeDir -ErrorAction SilentlyContinue).Path -eq (Resolve-Path $HOME).Path
    $programs = if ($real -and [Environment]::GetFolderPath('Programs')) { [Environment]::GetFolderPath('Programs') } else { Join-Path $HomeDir 'AppData\Roaming\Microsoft\Windows\Start Menu\Programs' }
    $desktop = if ($real -and [Environment]::GetFolderPath('Desktop')) { [Environment]::GetFolderPath('Desktop') } else { Join-Path $HomeDir 'Desktop' }
    $c.StartMenuShortcut = if ($c.Fresh) { $true } else { Test-HarnessShortcut (Join-Path $programs 'AI CLI Harness.lnk') }
    $c.DesktopShortcut = if ($c.Fresh) { $false } else { Test-HarnessShortcut (Join-Path $desktop 'AI CLI Harness.lnk') }
    $c
}
function Format-InstallArgs($a) {
    ($a.Keys | Sort-Object | ForEach-Object {
        $v = $a[$_]
        if ($v -is [bool]) { if ($v) { "-$_" } else { "-${_}:`$false" } } elseif ($v -eq '') { "-$_ ''" } else { "-$_ $v" }
    }) -join ' '
}
if ($MyInvocation.InvocationName -eq '.') { return }

$pkg = $PSScriptRoot
$prev = Get-PreviousChoice $HOME
$desc = @{
    office = '엑셀, 워드, 한글, PDF 문서 작업'
    writing = '문서 작성·번역'
    web    = '웹 개발 (DB 초기화나 배포 전에 확인)'
    data   = '데이터 분석, 머신러닝'
    unity  = 'Unity 개발 (Unity 파일은 직접 고치지 않음)'
    meeting = '긴 작업 중간에 점검 회의 (개발자 기본)'
    autonomous = '자율형: 되돌릴 수 있는 일은 먼저 하고 결과를 보고 (개발자 전용, 끄면 협력형)'
}
try {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    [Windows.Forms.Application]::EnableVisualStyles()
    $form = New-Object Windows.Forms.Form -Property @{
        Text = 'AI CLI 하네스 설치'; StartPosition = 'CenterScreen'; AutoSize = $true; AutoSizeMode = 'GrowAndShrink'
        FormBorderStyle = 'FixedDialog'; MaximizeBox = $false; MinimizeBox = $false; Padding = 12
        Font = New-Object Drawing.Font('Malgun Gothic', 10)
    }
    $flow = New-Object Windows.Forms.FlowLayoutPanel -Property @{ FlowDirection = 'TopDown'; AutoSize = $true; WrapContents = $false }
    $form.Controls.Add($flow)
    function Add-Label($text, [bool]$bold) {
        $l = New-Object Windows.Forms.Label -Property @{ Text = $text; AutoSize = $true; Margin = '0,10,0,4' }
        if ($bold) { $l.Font = New-Object Drawing.Font($form.Font, [Drawing.FontStyle]::Bold) }
        $flow.Controls.Add($l)
    }

    Add-Label '1. 규칙 종류' $true
    $rBasic = New-Object Windows.Forms.RadioButton -Property @{ Text = '일반 사용자 (basic)'; AutoSize = $true; Checked = ($prev.Rules -eq 'basic') }
    $rDev = New-Object Windows.Forms.RadioButton -Property @{ Text = '개발자 (dev)'; AutoSize = $true; Checked = ($prev.Rules -eq 'dev') }
    $flow.Controls.AddRange(@($rBasic, $rDev))

    Add-Label '2. 분야 (여러 개 고를 수 있고, 고르지 않아도 됩니다)' $true
    $boxes = foreach ($f in Get-ChildItem (Join-Path $pkg 'harness\blocks') -Filter *.md | Sort-Object Name) {
        $name = $f.BaseName
        $text = if ($desc[$name]) { "$name - $($desc[$name])" } else { $name }
        $c = New-Object Windows.Forms.CheckBox -Property @{ Text = $text; Tag = $name; AutoSize = $true; Checked = ($prev.Blocks -contains $name) }
        $flow.Controls.Add($c); $c
    }
    # dev turns meetings on by default; the user can still uncheck it.
    $meetingBox = $boxes | Where-Object { $_.Tag -eq 'meeting' }
    # Only on a first install and only until the user touches the meeting box, so a choice is never undone.
    $script:meetingTouched = -not $prev.Fresh
    if ($meetingBox) { $meetingBox.Add_Click({ $script:meetingTouched = $true }) }
    $rDev.Add_CheckedChanged({ if ($rDev.Checked -and $meetingBox -and -not $script:meetingTouched) { $meetingBox.Checked = $true } })
    # Autonomous: developer rules only; turning it on drops the automatic meeting (pstack pauses on its own).
    $autoBox = $boxes | Where-Object { $_.Tag -eq 'autonomous' }
    if ($autoBox) {
        $syncAuto = { $autoBox.Enabled = $rDev.Checked; if (-not $rDev.Checked) { $autoBox.Checked = $false } }
        & $syncAuto
        $rDev.Add_CheckedChanged($syncAuto)
        $autoBox.Add_Click({ if ($autoBox.Checked -and $meetingBox -and -not $script:meetingTouched) { $meetingBox.Checked = $false } })
    }

    Add-Label '3. 추가 보호' $true
    $strict = New-Object Windows.Forms.CheckBox -Property @{ Text = 'Strict 모드 (비밀 파일 읽기, 강제 push 등을 Claude 자체 규칙으로도 막음)'; AutoSize = $true; Checked = $prev.Strict }
    $noPlugins = New-Object Windows.Forms.CheckBox -Property @{ Text = '플러그인 없이 설치 (caveman, ponytail을 GitHub에서 받지 않음. 회사 PC용)'; AutoSize = $true; Checked = $prev.NoPlugins }
    $pstackBox = New-Object Windows.Forms.CheckBox -Property @{ Text = 'pstack 플러그인 (작업 절차 스킬, 개발자 기본, 자율형은 항상 포함)'; AutoSize = $true; Checked = $prev.Pstack }
    # Developer rules only; dev starts with it on (first install, until touched); autonomous always locks it on.
    $script:pstackTouched = -not $prev.Fresh
    $pstackBox.Add_Click({ $script:pstackTouched = $true })
    $syncPstack = {
        $on = $autoBox -and $autoBox.Checked
        # Until touched, pstack follows '플러그인 없이 설치' so an untouched default is not saved as pstack: true.
        if ($on -or ($rDev.Checked -and -not $script:pstackTouched -and -not $noPlugins.Checked)) { $pstackBox.Checked = $true }
        elseif (-not $script:pstackTouched) { $pstackBox.Checked = $false }
        $pstackBox.Enabled = $rDev.Checked -and -not $on
        if (-not $rDev.Checked) { $pstackBox.Checked = $false }
    }
    & $syncPstack
    $rDev.Add_CheckedChanged($syncPstack)
    $noPlugins.Add_CheckedChanged($syncPstack)
    if ($autoBox) { $autoBox.Add_CheckedChanged($syncPstack) }
    $flow.Controls.AddRange(@($strict, $noPlugins, $pstackBox))
    $startBox = New-Object Windows.Forms.CheckBox -Property @{ Text = '시작 메뉴 바로가기'; AutoSize = $true; Checked = $prev.StartMenuShortcut }
    $deskBox = New-Object Windows.Forms.CheckBox -Property @{ Text = '바탕화면 바로가기'; AutoSize = $true; Checked = $prev.DesktopShortcut }
    $flow.Controls.AddRange(@($startBox, $deskBox))

    $btns = New-Object Windows.Forms.FlowLayoutPanel -Property @{ AutoSize = $true; Margin = '0,16,0,0' }
    $ok = New-Object Windows.Forms.Button -Property @{ Text = '설치'; DialogResult = 'OK'; AutoSize = $true }
    $cancel = New-Object Windows.Forms.Button -Property @{ Text = '취소'; DialogResult = 'Cancel'; AutoSize = $true }
    $btns.Controls.AddRange(@($ok, $cancel)); $flow.Controls.Add($btns)
    $form.AcceptButton = $ok; $form.CancelButton = $cancel
    $result = $form.ShowDialog()
} catch {
    Write-Host "설치 창을 열 수 없어 콘솔 설치로 진행합니다: $($_.Exception.Message)" -ForegroundColor Yellow
    exit 3
}

if ($result -ne 'OK') { Write-Host '설치를 취소했습니다.'; exit 0 }
$installArgs = Get-InstallArgs $(if ($rDev.Checked) { 'dev' } else { 'basic' }) @($boxes | Where-Object Checked | ForEach-Object Tag) $strict.Checked $noPlugins.Checked $pstackBox.Checked $startBox.Checked $deskBox.Checked
Write-Host "install.ps1 $(Format-InstallArgs $installArgs)"
if ($WhatIfPreference) { exit 0 }
& (Join-Path $pkg 'install.ps1') @installArgs
# Pass install.ps1's result on; 3 is reserved for "no window" (the .bat would then run the console installer too).
$code = [int]$LASTEXITCODE
exit $(if ($code -eq 3) { 1 } else { $code })
