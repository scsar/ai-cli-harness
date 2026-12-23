# Build CLAUDE.md = CLAUDE.base.md (package rules) + CLAUDE.local.md (personal rules),
# copy it -> Codex AGENTS.md, agy GEMINI.md, then check that the hooks are still registered.
# -Rebuild: rebuild even if CLAUDE.md was edited by hand (the old file is backed up first).
# -NoUpdateCheck: do not ask GitHub for the latest release (install -NoPlugins passes it).
param([string]$HomeDir = $HOME, [switch]$Rebuild, [switch]$NoUpdateCheck)
$ErrorActionPreference = 'Stop'
$warn = 0
# With 'Stop', a native stderr line becomes a terminating error in PS 5.1; callers check $LASTEXITCODE instead.
function Invoke-Native([scriptblock]$Command) { $ErrorActionPreference = 'Continue'; & $Command }
$utf8 = New-Object System.Text.UTF8Encoding $false
$src = Join-Path $HomeDir '.claude\CLAUDE.md'
$base = Join-Path $HomeDir '.claude\CLAUDE.base.md'
$local = Join-Path $HomeDir '.claude\CLAUDE.local.md'

# Line 1 stamp: version, rule set, and a hash of the rest, so a hand-edited CLAUDE.md is detected and never overwritten silently.
$stampRe = '^<!-- ai-cli-harness (v\S+) rules=(\w+)(?: blocks=([\w,]+))?(?: body=(\w+))? -->\r?\n'
function Get-BodyHash($text) {
    $bytes = [Security.Cryptography.SHA256]::Create().ComputeHash($utf8.GetBytes($text))
    (($bytes | ForEach-Object { $_.ToString('x2') }) -join '').Substring(0, 12)
}
if (Test-Path $base) {
    $b = [IO.File]::ReadAllText($base, $utf8)
    if ($b -notmatch $stampRe) { throw "stamp missing in $base (reinstall the harness)" }
    $ver = $Matches[1]; $rules = $Matches[2]
    $blockStamp = if ($Matches[3]) { " blocks=$($Matches[3])" } else { '' }
    $body = $b.Substring($Matches[0].Length)
    $o = if (Test-Path $local) { [IO.File]::ReadAllText($local, $utf8).Trim() } else { '' }
    # First line <!-- replace harness rules -->: the user owns the whole rule text; the harness rules are left out.
    $replaced = $o -match '^<!-- replace harness rules -->'
    if ($replaced) { $body = ($o -replace '^<!-- replace harness rules -->\r?\n?', '').TrimEnd() + "`n" }
    elseif ($o) { $body = $body.TrimEnd() + "`n`n<!-- Personal rules from ~/.claude/CLAUDE.local.md: edit that file, then run sync-harness.ps1 -->`n" + $o + "`n" }
    $new = "<!-- ai-cli-harness $ver rules=$rules$blockStamp body=$(Get-BodyHash $body) -->`n" + $body
    $cur = if (Test-Path $src) { [IO.File]::ReadAllText($src, $utf8) } else { '' }
    $intact = ($cur -eq '') -or (($cur -match $stampRe) -and $Matches[4] -eq (Get-BodyHash $cur.Substring($Matches[0].Length)))
    if ($cur -ne $new) {
        if ($intact -or $Rebuild) {
            if (-not $intact) {
                $bak = Join-Path $HomeDir ".claude\backups\CLAUDE.md-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
                New-Item -ItemType Directory -Force (Split-Path $bak) | Out-Null
                Copy-Item $src $bak
                "backed up hand-edited CLAUDE.md: $bak (move your own lines to $local)"
            }
            [IO.File]::WriteAllText($src, $new, $utf8)
            "rebuilt: $src"
        } else {
            "WARN $src was edited by hand, so it was not rebuilt. Move your lines to $local, then run: sync-harness.ps1 -Rebuild"; $warn++
        }
    }
    "rules: ai-cli-harness $ver ($rules$(if ($blockStamp) { ' + ' + $blockStamp.Substring(8) }))$(if ($replaced) { ' replaced by CLAUDE.local.md' } elseif ($o) { ' + CLAUDE.local.md' })"
    # Update notice: ask GitHub for the latest release tag only (anonymous, no personal data). Never blocks the check.
    if (-not $NoUpdateCheck) { try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        $latest = (Invoke-RestMethod 'https://api.github.com/repos/scsar/ai-cli-harness/releases/latest' -TimeoutSec 5 -UserAgent 'ai-cli-harness').tag_name
        if ([version]$latest.TrimStart('v') -gt [version]$ver.TrimStart('v')) { "update: ai-cli-harness $latest available - run: powershell -ExecutionPolicy Bypass -File `"$HomeDir\.claude\update-harness.ps1`" -HomeDir `"$HomeDir`" (or https://github.com/scsar/ai-cli-harness/releases/latest)" }
    } catch { 'note: update check skipped (offline or GitHub unreachable)' } }
} else {
    "WARN $base missing: CLAUDE.md is not built from the package (installed before v1.0?). Rerun the installer to use CLAUDE.local.md."; $warn++
}
if (-not (Test-Path $src)) { throw "source missing: $src" }
$hash = (Get-FileHash $src).Hash

foreach ($rel in '.codex\AGENTS.md', '.gemini\GEMINI.md') {
    $dst = Join-Path $HomeDir $rel
    if (-not (Test-Path (Split-Path $dst))) { "skipped (CLI dir missing): $dst"; continue }
    # A copy that is not an intact harness build (edited by hand, or someone's own file) is backed up before it is replaced.
    if ((Test-Path $dst) -and (Get-FileHash $dst).Hash -ne $hash) {
        $d = [IO.File]::ReadAllText($dst, $utf8)
        if (-not (($d -match $stampRe) -and $Matches[4] -eq (Get-BodyHash $d.Substring($Matches[0].Length)))) {
            $bak = Join-Path $HomeDir ".claude\backups\harness-sync-$(Get-Date -Format 'yyyyMMdd-HHmmss')\$rel"
            New-Item -ItemType Directory -Force (Split-Path $bak) | Out-Null
            Copy-Item $dst $bak
            "backed up edited $dst : $bak (edit $local instead; this file is overwritten on every sync)"
        }
    }
    Copy-Item $src $dst -Force
    if ((Get-FileHash $dst).Hash -ne $hash) { throw "hash mismatch after copy: $dst" }
    "synced: $dst"
}

# Check: tool updates (Orca, CLI) may rewrite hook files and drop our hooks. Warn only; never auto-repair.
$skipped = @()
$unknown = @()
foreach ($rel in '.claude\settings.json', '.codex\hooks.json', '.gemini\config\hooks.json') {
    $f = Join-Path $HomeDir $rel
    if (-not (Test-Path (Split-Path $f))) { $skipped += $rel.Split('\')[0]; continue }  # CLI not installed
    if (-not (Test-Path $f)) { "WARN missing hook file: $f"; $warn++; continue }
    $text = Get-Content $f -Raw
    foreach ($hook in 'harness-reminder.js', 'guard-hook.js') {
        if ($text -notmatch [regex]::Escape($hook)) { "WARN $hook not registered in $f"; $warn++ }
    }
}
$test = Join-Path $HomeDir '.claude\guard-hook.test.js'
if (-not (Test-Path $test)) { "WARN missing $test"; $warn++ }
else {
    $out = @(Invoke-Native { & node $test 2>&1 }) | ForEach-Object { "$_" }
    if ($LASTEXITCODE -ne 0) { "WARN guard-hook self-check failed:"; $out; $warn++ } else { "$out" }
}
# Codex silently skips hooks it has not trusted; ask Codex itself (hooks/list) instead of recomputing its hash.
$trust = Join-Path $HomeDir '.claude\check-codex-hooks.js'
if (Test-Path (Join-Path $HomeDir '.codex\hooks.json')) {
    if (-not (Get-Command codex -ErrorAction SilentlyContinue)) {
        "UNKNOWN codex hook trust: codex CLI not on PATH"
        $unknown += 'codex-trust'
    } elseif (-not (Test-Path $trust)) { "WARN missing $trust"; $warn++ }
    else {
        $flagged = $false
        foreach ($line in @(Invoke-Native { & node $trust $HomeDir 2>&1 })) {
            "$line"
            if ("$line" -like 'WARN*') { $warn++; $flagged = $true }
            elseif ("$line" -like 'note: could not check*' -and $unknown -notcontains 'codex-trust') { $unknown += 'codex-trust'; $flagged = $true }
        }
        if ($LASTEXITCODE -ne 0 -and -not $flagged) { "WARN codex hook trust check failed (exit $LASTEXITCODE)"; $warn++ }
    }
}
$scope = @()
if ($skipped.Count) { $scope += "skipped: $($skipped -join ', ')" }
if ($unknown.Count) { $scope += "unknown: $($unknown -join ', ')" }
$scopeSuffix = if ($scope.Count) { " ($($scope -join '; '))" } else { '' }
if ($warn -eq 0 -and $unknown.Count -eq 0) { "hooks OK$scopeSuffix" }
elseif ($warn -eq 0) { "hooks UNKNOWN$scopeSuffix" }
else { "$warn warning(s)$scopeSuffix" }
# Registered is not running: when each CLI's reminder hook last fired (from reminder-log.jsonl).
$reminderJs = Join-Path $HomeDir '.claude\harness-reminder.js'
if (Test-Path $reminderJs) { Invoke-Native { & node $reminderJs --summary 2>$null } }
# What the guard blocked lately (from guard-log.jsonl); shows where false positives pile up.
$guardJs = Join-Path $HomeDir '.claude\guard-hook.js'
if (Test-Path $guardJs) {
    $sum = @(Invoke-Native { & node $guardJs --summary 2>$null })
    if ($sum) { $sum; if ($sum[0] -notmatch 'nothing blocked') { '  Normal work blocked again and again? Please report it: https://github.com/scsar/ai-cli-harness/issues' } }
}
# Codex can be set to run with no sandbox or no approvals; that is the user's choice, so a note, not a WARN.
$codexCfg = Join-Path $HomeDir '.codex\config.toml'
if ((Test-Path $codexCfg) -and ([IO.File]::ReadAllText($codexCfg) -match '(?m)^\s*(sandbox_mode\s*=\s*"danger-full-access"|approval_policy\s*=\s*"never")')) {
    "note: $codexCfg turns off Codex's sandbox or approvals ($($Matches[1])); only the guard hook checks Codex commands then."
}
"Note: Codex re-approval is needed after any hook command change (run interactive codex)."
$global:LASTEXITCODE = 0
