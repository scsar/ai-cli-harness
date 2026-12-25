# Rules that exist in several sources (dev/basic body, dev/basic reminder) must not drift apart.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\rules-consistency.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
$fail = 0
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }
$src = @{}
foreach ($f in 'CLAUDE.dev.md', 'CLAUDE.basic.md', 'harness-reminder.dev.md', 'harness-reminder.basic.md') {
    $src[$f] = [IO.File]::ReadAllText((Join-Path $Pkg "harness\$f"), $utf8)
}

# Each rule: one pattern per wording family; every source must match it.
$shared = [ordered]@{
    'read-only preparation needs no approval' = 'read-only preparation|Reading and searching need no approval'
    'one approval for preparation, work, fixes and checks' = 'Request one approval|Ask once'
    'approved work runs through checks without re-asking' = 'without asking again|covered by the same approval|Carry that approval through verification|Finish them before reporting'
    'ask again on scope change or new decision' = 'Ask again'
    'tool permission prompt, no chat duplicate' = 'without a separate chat question'
    'a denial is never routed around' = 'never retry (that action|it) by another route|Never route around a denial'
    'single trivial edit runs directly' = 'single trivial|single tiny edit'
    'an approval covers only what it named' = 'approval covers only'
    'approval does not cover committing on the default branch' = 'Create a branch before committing|branch first unless the user named'
}
foreach ($rule in $shared.Keys) {
    foreach ($f in $src.Keys) { Check ($src[$f] -match $shared[$rule]) "$f : $rule" }
}

# Separate-consent lists: body and reminder of the same profile name the same actions.
$consent = @{
    dev = @('delet', 'overwrit', 'force push', 'deploy', 'external', 'GPU')
    basic = @('delet', 'overwrit', 'upload', 'payment', 'install')
}
foreach ($p in $consent.Keys) {
    foreach ($word in $consent[$p]) {
        foreach ($f in "CLAUDE.$p.md", "harness-reminder.$p.md") { Check ($src[$f] -match $word) "$f : separate consent names '$word'" }
    }
}

# Work-branch pushes are free, the default branch is not; body and reminder agree.
foreach ($f in 'CLAUDE.dev.md', 'harness-reminder.dev.md') {
    Check ($src[$f] -match 'without asking' -and $src[$f] -match 'work branch' -and $src[$f] -notmatch 'Commit or push only when') "$f : work branches push freely"
}
Check ($src['CLAUDE.dev.md'] -match 'Ask first for the default branch') 'CLAUDE.dev.md : the default branch asks first'

# Collaborative dev with pstack still delegates code work like poteto-mode; body and reminder both say so.
foreach ($f in 'CLAUDE.dev.md', 'harness-reminder.dev.md') {
    Check ($src[$f] -match 'poteto-mode` playbook' -and $src[$f] -match 'pstack:poteto-agent') "$f : pstack delegation in collaborative mode"
}
Check ($src['CLAUDE.dev.md'] -match 'Name the delegation in the plan') 'CLAUDE.dev.md : delegation goes through plan approval'
foreach ($f in 'CLAUDE.basic.md', 'harness-reminder.basic.md') { Check ($src[$f] -notmatch 'poteto') "$f : basic has no pstack delegation" }

if ($fail) { "$fail check(s) failed"; exit 1 }
'all checks OK'
