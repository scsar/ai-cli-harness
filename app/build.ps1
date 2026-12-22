param([Parameter(Mandatory)][string]$OutputDir)
$ErrorActionPreference = 'Stop'
$output = Join-Path $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDir) 'AI-CLI-Harness.exe'
$framework = Join-Path ([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()) 'csc.exe'
if (-not (Test-Path -LiteralPath $framework)) { throw '.NET Framework C# compiler not found.' }

# The app hosts PowerShell in-process, so it links against the engine assembly of the PowerShell that builds it.
$automation = [PSObject].Assembly.Location
[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($output))
& $framework /nologo /target:winexe /optimize+ /codepage:65001 "/out:$output" "/win32icon:$(Join-Path $PSScriptRoot 'app.ico')" `
    /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll "/reference:$automation" `
    (Join-Path $PSScriptRoot 'HarnessApp.cs') (Join-Path $PSScriptRoot 'FolderPicker.cs')
if ($LASTEXITCODE -ne 0) { throw "Windows app build failed ($LASTEXITCODE)." }
Get-Item -LiteralPath $output
