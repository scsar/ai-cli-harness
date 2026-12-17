# Exercise the Windows app's job runner (AI-CLI-Harness.exe --job) against a disposable home.
param([Parameter(Mandatory)][string]$AppExe)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$appExe = (Resolve-Path -LiteralPath $AppExe).Path
$tmp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$fixture = Join-Path $tmp ('harness-app-test-' + [guid]::NewGuid().ToString('N'))
$homeDir = Join-Path $fixture '한글 홈'
$claude = Join-Path $homeDir '.claude'
$original = "# My local rules"
$ruleFile = Join-Path $claude 'CLAUDE.md'
$personal = Join-Path $claude 'CLAUDE.local.md'
$utf8 = [Text.UTF8Encoding]::new($false)

function Check($passed, $label) {
    # Later steps build on earlier ones, so stop at the first failure; print FAIL first like the other tests.
    if (-not $passed) { Write-Output "FAIL $label"; throw $label }
    "OK $label"
}

function Run($action, $options, $expectCode = 0, [switch]$WithoutNode) {
    $old = $env:AI_CLI_HARNESS_JOB
    $env:AI_CLI_HARNESS_JOB = @{ Action = $action; HomeDir = $homeDir; Arguments = $options } | ConvertTo-Json -Compress
    try {
        $process = New-Object Diagnostics.ProcessStartInfo -Property @{
            FileName = $appExe; Arguments = '--job'
            RedirectStandardOutput = $true; RedirectStandardError = $true
            UseShellExecute = $false; CreateNoWindow = $true
            StandardOutputEncoding = [Text.Encoding]::UTF8; StandardErrorEncoding = [Text.Encoding]::UTF8
        }
        if ($WithoutNode) { $process.EnvironmentVariables['Path'] = $fixture }
        $child = [Diagnostics.Process]::Start($process)
        try {
            $stdout = $child.StandardOutput.ReadToEndAsync()
            $stderr = $child.StandardError.ReadToEndAsync()
            $child.WaitForExit()
            $output = $stdout.Result + $stderr.Result
            if ($child.ExitCode -ne $expectCode) { throw "$action exit $($child.ExitCode), expected $expectCode. $output" }
            $output
        } finally { $child.Dispose() }
    } finally { $env:AI_CLI_HARNESS_JOB = $old }
}

try {
    [void][IO.Directory]::CreateDirectory($claude)
    [IO.File]::WriteAllText($ruleFile, $original, $utf8)
    $install = @{
        Rules = 'dev'; Add = ''; Yes = $true; NoPlugins = $true
        KeepExistingRules = $true; SkipPrerequisiteInstall = $true
    }
    $preview = $install.Clone()
    $preview.WhatIf = $true
    $output = Run Install $preview
    Check ($output.Contains('CLAUDE.local.md') -and -not (Test-Path -LiteralPath $personal) -and
        [IO.File]::ReadAllText($ruleFile) -eq $original) 'Korean preview describes migration and leaves files unchanged'
    $missing = Run Install $preview 1 -WithoutNode
    Check ($missing.Contains('Node.js가 필요합니다') -and -not $missing.Contains('winget으로 설치할 예정')) 'missing Node is required and install is opt-in'
    $setup = $preview.Clone()
    $setup.InstallMissingNode = $true
    $missing = Run Install $setup -WithoutNode
    Check ($missing.Contains('winget으로 설치할 예정') -and -not (Test-Path -LiteralPath $personal)) 'Node setup preview is read-only without Node installed'
    $selection = $preview.Clone()
    $selection.NoPlugins = $false
    foreach ($names in @('', 'caveman', 'ponytail', 'caveman,ponytail')) {
        $selection.Plugins = $names
        $planned = Run Install $selection
        Check ($planned.Contains('github.com/JuliusBrussee/caveman') -eq ($names -match 'caveman')) "preview selects caveman for [$names]"
        Check ($planned.Contains('github.com/DietrichGebert/ponytail') -eq ($names -match 'ponytail')) "preview selects ponytail for [$names]"
    }
    $selection.Plugins = ''; $selection.Rules = 'dev'; $selection.Pstack = $true
    Check ((Run Install $selection).Contains('github.com/cursor/plugins')) 'preview selects pstack for developer rules'
    Run Install $install | Out-Null
    Check ([IO.File]::ReadAllText($personal) -eq $original -and [IO.File]::ReadAllText($ruleFile).Contains($original)) 'install keeps existing rules'
    $blocks = [IO.File]::ReadAllText((Join-Path $claude 'harness-blocks.json')) | ConvertFrom-Json
    Check (@($blocks.blocks).Count -eq 0) 'explicit empty block selection is preserved'
    $first = (Get-ChildItem -LiteralPath (Join-Path $claude 'backups') -Directory -Filter 'harness-install-*').Name
    Run Install $install | Out-Null

    $report = Run Check @{ NoUpdateCheck = $true }
    Check ($report.Contains('guard-hook:')) 'diagnostics returns the hook self-check'
    Run Guard @{ Off = 'sed-inplace' } | Out-Null
    $items = @(& (Join-Path $root 'guard-settings.ps1') -HomeDir $homeDir -List)
    Check (@($items | Where-Object { $_.Name -eq 'sed-inplace' -and -not $_.Enabled }).Count -eq 1) 'guard list reflects a saved toggle'
    Run Guard @{ On = 'sed-inplace' } | Out-Null

    $originals = Join-Path $homeDir '원본'
    Run Guard @{ Off = 'unity-scene-change'; ProtectedFolders = $originals } | Out-Null
    Run Guard @{ ProtectedFolders = 'relative-folder' } 1 | Out-Null
    $unity = $install.Clone()
    $unity.Rules = 'basic'
    $unity.Add = 'unity,data'
    Run Install $unity | Out-Null
    $blocks = [IO.File]::ReadAllText((Join-Path $claude 'harness-blocks.json')) | ConvertFrom-Json
    Check (($blocks.blocks -join ',') -eq 'unity,data' -and [IO.File]::ReadAllText($ruleFile) -match 'rules=basic') 'basic users can install Unity and Data together'
    $saved = [IO.File]::ReadAllText((Join-Path $claude 'harness-local.json')) | ConvertFrom-Json
    Check ($saved.protectedFolders -contains $originals -and $saved.off -contains 'unity-scene-change') 'folder and toggle choices survive reinstall and invalid input'
    Check ([IO.File]::ReadAllText((Join-Path $claude 'settings.json')).Contains('mcp__unityMCP__manage_scene')) 'Claude routes Unity scene calls to the hook'

    $oldTag = $env:AI_CLI_HARNESS_LATEST_TAG
    $env:AI_CLI_HARNESS_LATEST_TAG = 'v99.0.0'
    try { $selfTest = Start-Process -FilePath $appExe -ArgumentList '--self-test', '--home', ('"{0}"' -f $homeDir) -WindowStyle Hidden -Wait -PassThru }
    finally { $env:AI_CLI_HARNESS_LATEST_TAG = $oldTag }
    Check ($selfTest.ExitCode -eq 0) 'WinForms shows installed domain hooks, the update notice and the restore preview'

    [void][IO.Directory]::CreateDirectory($originals)
    $originalFixture = Join-Path $originals 'keep.csv'
    [IO.File]::WriteAllText($originalFixture, 'original content')
    Run Guard @{ ProtectedFolders = '' } | Out-Null
    $saved = [IO.File]::ReadAllText((Join-Path $claude 'harness-local.json')) | ConvertFrom-Json
    Check (@($saved.protectedFolders).Count -eq 0 -and $saved.off -contains 'unity-scene-change' -and
        [IO.File]::ReadAllText($originalFixture) -eq 'original content') 'unregistering a folder changes registration only'

    $output = Run Restore @{ BackupName = $first; Yes = $true; WhatIf = $true }
    Check ($output.Contains($first) -and [IO.File]::ReadAllText($ruleFile).Contains('ai-cli-harness')) 'selected backup preview leaves current rules unchanged'
    Run Restore @{ BackupName = $first; Yes = $true } | Out-Null
    Check ([IO.File]::ReadAllText($ruleFile) -eq $original -and (Test-Path -LiteralPath $personal)) 'older backup restores original and keeps the personal file'

    Run Install $install | Out-Null
    Run Uninstall @{ Yes = $true; WhatIf = $true } | Out-Null
    Check (Test-Path -LiteralPath (Join-Path $claude 'guard-hook.js')) 'uninstall preview leaves hook in place'
    Run Uninstall @{ Yes = $true } | Out-Null
    Check ((-not (Test-Path -LiteralPath (Join-Path $claude 'guard-hook.js'))) -and
        [IO.File]::ReadAllText($personal) -eq $original) 'uninstall removes hook and keeps personal rules'
    $errorReport = Run Check @{ NoUpdateCheck = $true } 1
    Check ($errorReport.Contains('하네스를 먼저 설치하세요')) 'worker reports an actionable error after uninstall'
    Check ((Run Update @{ Yes = $true } 1).Contains('설치하기.bat')) 'update without the installed script says to reinstall'

    . (Join-Path (Split-Path $PSScriptRoot) 'tools\install-checks.ps1')
    Check (Test-HarnessAttention "hooks UNKNOWN (unknown: codex-trust)") 'Test-HarnessAttention flags hooks UNKNOWN'
    Check (Test-HarnessAttention "UNKNOWN codex hook trust: codex CLI not on PATH") 'Test-HarnessAttention flags UNKNOWN line'
    Check (Test-HarnessAttention "note: could not check codex hook trust (simulated)") 'Test-HarnessAttention flags note: could not check'
    Check (-not (Test-HarnessAttention "hooks OK (skipped: .codex, .gemini)`nNote: Codex re-approval is needed")) 'Test-HarnessAttention allows hooks OK with skipped CLIs'
    Check (-not (Test-HarnessAttention "note: update check skipped (offline or GitHub unreachable)`nhooks OK")) 'Test-HarnessAttention allows offline update skip'

    $unknown = Start-Process -FilePath $appExe -ArgumentList '--bogus' -WindowStyle Hidden -Wait -PassThru
    Check ($unknown.ExitCode -eq 2) 'unknown arguments exit with 2'
} finally {
    $path = [IO.Path]::GetFullPath($fixture)
    if ([IO.Path]::GetDirectoryName($path) -eq $tmp -and (Test-Path -LiteralPath $path)) {
        Remove-Item -LiteralPath $path -Recurse -Force
    }
}
