function Get-HarnessClients([string]$HomeDir) {
    [ordered]@{
        claude = [bool](Get-Command claude -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath (Join-Path $HomeDir '.claude'))
        codex  = [bool](Get-Command codex -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath (Join-Path $HomeDir '.codex'))
        agy    = [bool](Get-Command agy -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'))
    }
}
