function Get-HarnessClients([string]$HomeDir) {
    [ordered]@{
        claude = [bool](Get-Command claude -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath (Join-Path $HomeDir '.claude'))
        codex  = [bool](Get-Command codex -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath (Join-Path $HomeDir '.codex'))
        agy    = [bool](Get-Command agy -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'agy\bin\agy.exe'))
    }
}

function Test-HarnessAttention([string]$Output, [string]$Errors = '') {
    [bool]($Errors.Trim() -or $Output -match '(?im)^\s*(?:WARN\b|UNKNOWN\b|hooks UNKNOWN\b|WARNING:|경고:|note: could not check|[1-9]\d* warning\(s\))')
}
