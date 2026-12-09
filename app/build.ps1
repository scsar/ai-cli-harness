param([Parameter(Mandatory)][string]$OutputDir)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$output = Join-Path $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDir) 'AI-CLI-Harness.exe'
$framework = Join-Path ([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()) 'csc.exe'
if (-not (Test-Path -LiteralPath $framework)) { throw '.NET Framework C# compiler not found.' }

Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$bundle = Join-Path ([IO.Path]::GetTempPath()) ('harness-build-' + [guid]::NewGuid().ToString('N') + '.zip')
try {
    $zip = [IO.Compression.ZipFile]::Open($bundle, [IO.Compression.ZipArchiveMode]::Create)
    try {
        $files = @('VERSION', 'LICENSE', 'install.ps1', 'install-ui.ps1', 'restore.ps1', 'uninstall.ps1',
            'guard-settings.ps1', 'tools\merge-config.js', 'tools\install-checks.ps1', 'app\harness-manager.ps1', 'app\FolderPicker.cs',
            'harness\CLAUDE.basic.md', 'harness\CLAUDE.dev.md', 'harness\harness-reminder.basic.md',
            'harness\harness-reminder.dev.md', 'harness\harness-reminder.js', 'harness\sync-harness.ps1',
            'harness\guard-hook.js', 'harness\guard-hook.test.js', 'harness\check-codex-hooks.js',
            'harness\guard\config.json', 'harness\guard\settings.js', 'harness\guard\shell.js', 'harness\guard\checks.js', 'harness\guard\decide.js', 'harness\guard\log.js')
        $files += @(Get-ChildItem -LiteralPath (Join-Path $root 'harness\blocks') -Filter '*.md' -File | ForEach-Object {
            $_.FullName.Substring($root.Length + 1)
        })
        foreach ($name in $files) {
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $root $name), $name.Replace('\', '/'))
        }
    } finally { $zip.Dispose() }

    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($output))
    & $framework /nologo /target:winexe /optimize+ /codepage:65001 "/out:$output" "/resource:$bundle,Harness.zip" `
        /reference:System.Windows.Forms.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll `
        (Join-Path $PSScriptRoot 'Launcher.cs')
    if ($LASTEXITCODE -ne 0) { throw "Windows app build failed ($LASTEXITCODE)." }
    Get-Item -LiteralPath $output
} finally {
    [IO.File]::Delete($bundle)
}
