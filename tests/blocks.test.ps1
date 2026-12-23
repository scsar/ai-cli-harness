# Temp-home checks for domain blocks (install.ps1 -Add, -Rules unity compatibility, harness-blocks.json, sync stamp).
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File tests\blocks.test.ps1
param([string]$Pkg = (Split-Path $PSScriptRoot))
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$utf8 = New-Object System.Text.UTF8Encoding $false
$fail = 0
$homes = @()
function Check($ok, $msg) { if ($ok) { "OK   $msg" } else { "FAIL $msg"; $script:fail++ } }
function Install([string[]]$extra, [string]$pstackScope) {
    $h = Join-Path $env:TEMP "harness-blocks-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
    New-Item -ItemType Directory -Force "$h\.claude" | Out-Null
    # Fake a Claude plugins folder ('none': Claude in use without pstack) or a pstack record with its files on disk.
    if ($pstackScope) {
        $pp = "$h\.claude\plugins\cache\cursor-plugins\pstack"
        New-Item -ItemType Directory -Force $pp | Out-Null
        $rec = if ($pstackScope -eq 'none') { '{}' } else { "{`"pstack@cursor-plugins`":[{`"scope`":`"$pstackScope`",`"installPath`":`"$($pp -replace '\\', '\\')`"}]}" }
        [IO.File]::WriteAllText("$h\.claude\plugins\installed_plugins.json", "{`"version`":2,`"plugins`":$rec}", $utf8)
    }
    $script:homes += $h
    $out = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $h -Yes -NoPlugins @extra 2>&1 | Out-String
    @{ home = $h; out = $out; exit = $LASTEXITCODE }
}
$read = { param($f) [IO.File]::ReadAllText($f, $utf8) }
$body = { param($h) (& $read "$h\.claude\CLAUDE.base.md") -replace '^<!-- [^\n]*-->\n', '' }
$blocksOf = { param($h) @(((& $read "$h\.claude\harness-blocks.json") | ConvertFrom-Json).blocks) }

# A. -Rules unity == -Rules dev -Add unity (same body), stamps differ only in rules=
$u = Install @('-Rules', 'unity', '-Add', 'unity');  # explicit -Add: no automatic meeting
$d = Install @('-Rules', 'dev', '-Add', 'unity')
Check ($u.exit -eq 0 -and $d.exit -eq 0) 'A: both installs exit 0'
Check ((& $body $u.home) -eq (& $body $d.home)) 'A: -Rules unity body = dev + unity block'
Check ((& $read "$($u.home)\.claude\CLAUDE.base.md") -match '^<!-- ai-cli-harness v\S+ rules=unity blocks=unity -->') 'A: unity stamp lists the block'
Check ((& $read "$($d.home)\.claude\CLAUDE.base.md") -match '^<!-- ai-cli-harness v\S+ rules=dev blocks=unity -->') 'A: dev -Add unity stamp'
Check (@(& $blocksOf $u.home) -join ',' -eq 'unity') 'A: harness-blocks.json = [unity]'
Check ((& $body $u.home) -match '### Unity' -and (& $body $u.home) -notmatch '<!-- BLOCKS -->') 'A: unity section in, marker gone'

# B. Plain basic: no block text, no marker, empty block list
$p = Install @('-Rules', 'basic')
Check ((& $body $p.home) -notmatch '### Unity|### Writing and translation|<!-- BLOCKS -->') 'B: basic has no blocks and no marker'
Check (@(& $blocksOf $p.home).Count -eq 0) 'B: harness-blocks.json is empty'
Check ((& $read "$($p.home)\.claude\CLAUDE.base.md") -match '^<!-- ai-cli-harness v\S+ rules=basic -->') 'B: no blocks= in stamp'
Check ($p.out -notmatch 'update check skipped|update: ai-cli-harness') 'B: -NoPlugins install skips the update check'
# Decisive: with an old stamp, a real check prints "update:" (online) or "skipped" (offline); -NoUpdateCheck prints neither.
$baseFile = "$($p.home)\.claude\CLAUDE.base.md"
[IO.File]::WriteAllText($baseFile, ((& $read $baseFile) -replace '^<!-- ai-cli-harness v\S+', '<!-- ai-cli-harness v0.0.1'), $utf8)
$nu = powershell -NoProfile -ExecutionPolicy Bypass -File "$($p.home)\.claude\sync-harness.ps1" -HomeDir $p.home -NoUpdateCheck 2>&1 | Out-String
Check ($nu -notmatch 'update check skipped|update: ai-cli-harness' -and $nu -match 'rules: ai-cli-harness v0\.0\.1') 'B: sync -NoUpdateCheck makes no update check'
Check ((& $read (Join-Path $Pkg 'install.ps1')) -match '-NoUpdateCheck:\$NoPlugins') 'B: install passes -NoUpdateCheck with -NoPlugins'

# C. basic takes blocks too; unknown block stops before changing anything
$b = Install @('-Rules', 'basic', '-Add', 'unity,writing')
Check ((& $body $b.home) -match '### Unity' -and (& $body $b.home) -notmatch '<!-- BLOCKS -->') 'C: basic + block filled'
$writing = & $read (Join-Path $Pkg 'harness\blocks\writing.md')
Check ($b.exit -eq 0 -and ((& $body $b.home).Contains($writing)) -and ((& $blocksOf $b.home) -join ',') -eq 'unity,writing') 'C: selecting writing installs its full rules and records the choice'
$null = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $b.home -Yes -NoPlugins 2>&1
Check ($LASTEXITCODE -eq 0 -and ((& $body $b.home).Contains($writing)) -and ((& $blocksOf $b.home) -join ',') -eq 'unity,writing') 'C: reinstall keeps writing'
$null = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $b.home -Yes -NoPlugins -Add unity 2>&1
Check ($LASTEXITCODE -eq 0 -and ((& $body $b.home) -notmatch '### Writing and translation') -and ((& $blocksOf $b.home) -join ',') -eq 'unity') 'C: explicit deselection removes writing'
$x = Install @('-Rules', 'dev', '-Add', 'nosuchblock')
Check ($x.exit -ne 0 -and $x.out -match 'nosuchblock' -and -not (Test-Path "$($x.home)\.claude\CLAUDE.base.md")) 'C: unknown block stops, nothing written'

# E. meeting block: rule text and the reminder line come only with -Add meeting
$m = Install @('-Rules', 'basic', '-Add', 'meeting')
Check ((& $body $m.home) -match '### Check-in meetings' -and (& $read "$($m.home)\.claude\harness-reminder.md") -match 'Check-in meeting.*During an autonomous run, write it to the status file and keep going') 'E: meeting block adds rules and reminder line (with the autonomous-run exception)'
# A 1.8.x home (no noPlugins record) reinstalled from the console downloads nothing and says how to turn plugins on
[IO.File]::WriteAllText("$($m.home)\.claude\harness-blocks.json", '{"blocks":["meeting"]}', $utf8)
$lg = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $m.home -Yes 2>&1 | Out-String
Check ($LASTEXITCODE -eq 0 -and $lg -match '1\.8\.x' -and $lg -match 'NoPlugins:\$false' -and ((& $read "$($m.home)\.claude\harness-blocks.json") | ConvertFrom-Json).noPlugins) 'E: 1.8.x home reinstall keeps no-plugins and explains it'
# An explicit -Plugins overrides a kept -NoPlugins and is recorded, so a later reinstall (.bat, window) keeps exactly it
$null = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $m.home -Yes -Plugins caveman 2>&1
$lg = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $m.home -Yes 2>&1 | Out-String
Check ($LASTEXITCODE -eq 0 -and $lg -notmatch '-NoPlugins' -and $lg -match '\S+ caveman' -and -not ((& $read "$($m.home)\.claude\harness-blocks.json") | ConvertFrom-Json).noPlugins -and (@(((& $read "$($m.home)\.claude\harness-blocks.json") | ConvertFrom-Json).plugins) -join ',') -eq 'caveman') 'E: reinstall keeps the -Plugins choice'
Check ((& $body $p.home) -notmatch '### Check-in meetings' -and (& $read "$($p.home)\.claude\harness-reminder.md") -notmatch 'Check-in meeting') 'E: no meeting without the block'

# K. autonomous block: developer rules only; installed in place of the approval + subagent sections and reminder items 2 and 6; no automatic meeting
$k = Install @('-Rules', 'dev', '-Add', 'autonomous') 'user'
$kbody = & $body $k.home
Check ($k.exit -eq 0 -and $kbody -match '### Autonomous mode' -and $kbody -notmatch '### Plan approval before execution|### Subagents and other agents' -and $kbody -match '### Scope' -and $kbody -match '### Processes and installs') 'K: autonomous replaces the approval and subagent sections, the rest stays'
$krem = & $read "$($k.home)\.claude\harness-reminder.md"
Check ($krem -match '(?m)^2\. Autonomous mode' -and $krem -notmatch 'Plan approval' -and ([regex]::Matches($krem, '(?m)^\d+\.')).Count -eq 8) 'K: reminder item 2 replaced, no extra line'
Check ($krem -match '(?m)^2\. Autonomous mode.*task status file.*final report.*numbered round.*recommended answer') 'K: reminder item 2 keeps the status file and the final report format'
Check ($krem -match '(?m)^6\. .*move on to the next item' -and $krem -notmatch 'stop, report attempts and hypotheses, ask') 'K: reminder item 6 (stuck) moves on instead of asking'
Check ($kbody -match 'this block wins for reversible local work inside the goal' -and $kbody -match 'Do not ask for a fix plan' -and $kbody -match 'commit to a work branch' -and $kbody -match 'Take the next one inside the agreed goal' -and $kbody -match 'Final report:') 'K: autonomous overrides the stop-and-ask points, continues step to step, and ends with one report'
Check ($kbody -notmatch 'take another route' -and $kbody -match 'never retry the same action another way') 'K: a guard denial is never routed around'
$workflow = 'name the required completion conditions.*existing test, reproduction, or comparison path'
Check ((& $body $p.home) -match 'say what the result must do and how you will check it before starting' -and (& $read "$($p.home)\.claude\harness-reminder.md") -match '(?m)^6\. .*show how you checked it') 'K: basic connects completion conditions to checks'
Check ((& $body $d.home) -match $workflow) 'K: cooperative dev prepares completion conditions and checks'
Check ($kbody -match $workflow -and $kbody -match 'Use Verification to set completion conditions' -and $kbody -match 'also applies when pstack is unavailable') 'K: autonomous keeps the shared verification path with or without pstack'
$devApproval = & $body $d.home
$basicApproval = & $body $p.home
Check ($devApproval -match 'wait for the user.s explicit OK' -and $devApproval -match 'fix in-scope issues, and rerun affected checks without asking again' -and $devApproval -match 'section 2 requires separate consent') 'K: cooperative dev waits once and completes approved work within its consent boundary'
Check ($basicApproval -match 'Act only after the user says yes' -and $basicApproval -match 'Routine fixes and rerunning those checks are covered by the same approval' -and $basicApproval -match 'a separate approval below applies') 'K: basic waits once and completes approved work within its consent boundary'
Check ($devApproval -match 'Do read-only preparation first.*needs no approval' -and $basicApproval -match 'Reading and searching need no approval') 'K: cooperative bodies allow preparation before plan approval'
Check ($devApproval -match 'without a separate chat question' -and $devApproval -match 'never retry that action by another route' -and $basicApproval -match 'without a separate chat question' -and $basicApproval -match 'never retry it by another route') 'K: cooperative bodies avoid double asking and preserve denial handling'
Check ($kbody -notmatch 'carry the agreed reversible work through verification and reporting' -and $krem -notmatch 'Carry that approval through verification') 'K: cooperative execution rules do not leak into autonomous mode'
foreach ($client in 'claude', 'codex', 'agy') {
    $injected = '{}' | node "$($k.home)\.claude\harness-reminder.js" $client | ConvertFrom-Json
    $text = if ($client -eq 'agy') { $injected.injectSteps[0].systemMessage.systemMessage } else { $injected.hookSpecificOutput.additionalContext }
    Check ($text -match '(?m)^5\. .*tie them to evidence for the current result') "K: $client receives the verification reminder"
    foreach ($mode in 'basic', 'dev') {
        $homeForMode = if ($mode -eq 'basic') { $p.home } else { $d.home }
        $cooperative = '{}' | node "$homeForMode\.claude\harness-reminder.js" $client | ConvertFrom-Json
        $notice = if ($client -eq 'agy') { $cooperative.injectSteps[0].systemMessage.systemMessage } else { $cooperative.hookSpecificOutput.additionalContext }
        $approval = [regex]::Match($notice, '(?m)^2\. .*').Value
        Check ($approval -match 'wait for a yes|wait for explicit OK' -and $approval -match 'read-only preparation freely' -and $approval -match 'ask once.*preparation.*fixes.*checks' -and $approval -match 'item 3 consent' -and $approval -match 'tool permission prompt.*without a separate chat question' -and $approval -match 'Never route around a denial' -and $approval -match 'single trivial edit') "K: $client $mode groups preparation and checks under one approval and keeps the consent boundary"
    }
}
$null = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $k.home -Yes 2>&1
$kj = (& $read "$($k.home)\.claude\harness-blocks.json") | ConvertFrom-Json
Check ((@($kj.blocks) -join ',') -eq 'autonomous' -and $kj.pstack -and $kj.noPlugins -and (& $read "$($k.home)\.claude\CLAUDE.base.md") -match 'rules=dev ') 'K: reinstall with no options keeps rules, blocks, pstack and no-plugins'
$null = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $k.home -Rules basic -Yes 2>&1
Check ($LASTEXITCODE -eq 0 -and @(& $blocksOf $k.home) -notcontains 'autonomous') 'K: switching to basic drops autonomous instead of stopping'
$kb = Install @('-Rules', 'basic', '-Add', 'autonomous')
Check ($kb.exit -ne 0 -and -not (Test-Path "$($kb.home)\.claude\CLAUDE.base.md")) 'K: basic + autonomous stops, nothing written'
Check ((& $body $d.home) -notmatch '### Autonomous mode') 'K: plain dev has no autonomous rules'
$kn = Install @('-Rules', 'dev', '-Add', 'autonomous') 'none'
Check ($kn.exit -eq 0 -and $kn.out -match 'README "pstack"' -and (& $body $kn.home) -match '### Autonomous mode') 'K: Claude without pstack + autonomous + -NoPlugins installs with a warning'
$kl = Install @('-Rules', 'dev', '-Add', 'autonomous') 'local'
Check ($kl.exit -eq 0 -and $kl.out -match 'README "pstack"') 'K: a project-only (local) pstack does not count'
$ko = Install @('-Rules', 'dev', '-Add', 'autonomous')
Check ($ko.exit -eq 0 -and (& $body $ko.home) -match '### Autonomous mode') 'K: no Claude plugins folder and no claude command: autonomous installs without pstack'
$kg = Install @('-Rules', 'dev', '-Add', 'autonomous') 'user'
Remove-Item -Recurse -Force "$($kg.home)\.claude\plugins\cache"
$kgOut = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $kg.home -Yes 2>&1 | Out-String
Check ($LASTEXITCODE -eq 0 -and $kgOut -match 'README "pstack"') 'K: a pstack record whose files are gone does not count'
$kp = Install @('-Rules', 'basic', '-Pstack')
Check ($kp.exit -ne 0 -and -not (Test-Path "$($kp.home)\.claude\CLAUDE.base.md")) 'K: basic + -Pstack stops, nothing written'
# meeting + autonomous: the meeting never waits during an autonomous run (rules and reminder line)
$km = Install @('-Rules', 'dev', '-Add', 'meeting,autonomous') 'user'
Check ((& $body $km.home) -match 'Exception, autonomous run' -and (& $read "$($km.home)\.claude\harness-reminder.md") -match '(?m)^\d+\. Check-in meeting.*During an autonomous run, write it to the status file and keep going') 'K: meeting + autonomous: meeting does not wait in an autonomous run'
# Pin checks from install.ps1: Test-Pinned (declared ref: CLI output, else known_marketplaces.json) and Test-CodexPinned
$ast = [Management.Automation.Language.Parser]::ParseFile((Join-Path $Pkg 'install.ps1'), [ref]$null, [ref]$null)
foreach ($n in 'Test-Pinned', 'Test-CodexPinned') {
    . ([scriptblock]::Create($ast.FindAll({ $args[0] -is [Management.Automation.Language.FunctionDefinitionAst] -and $args[0].Name -eq $n }, $true)[0].Extent.Text))
}
$HomeDir = Join-Path $env:TEMP "harness-blocks-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"; $script:homes += $HomeDir
New-Item -ItemType Directory -Force "$HomeDir\.claude\plugins" | Out-Null
$sha = 'a' * 40; $pl = @{ repo = 'o/r'; sha = $sha }
[IO.File]::WriteAllText("$HomeDir\.claude\plugins\known_marketplaces.json", "{`"m1`":{`"source`":{`"source`":`"github`",`"repo`":`"o/r`",`"ref`":`"$sha`"}},`"m2`":{`"source`":{`"source`":`"github`",`"repo`":`"o/r`",`"ref`":`"main`"}},`"m3`":{`"source`":{`"source`":`"github`",`"repo`":`"o/r`"}}}", $utf8)
Check (Test-Pinned ([pscustomobject]@{ name = 'x'; repo = 'o/r'; ref = $sha }) $pl) 'K: declared ref in the CLI output = pinned'
Check (Test-Pinned ([pscustomobject]@{ name = 'm1'; repo = 'o/r' }) $pl) 'K: declared ref in known_marketplaces.json = pinned'
Check (-not (Test-Pinned ([pscustomobject]@{ name = 'm2'; repo = 'o/r' }) $pl)) 'K: a branch ref is not pinned'
Check (-not (Test-Pinned ([pscustomobject]@{ name = 'm3'; repo = 'o/r' }) $pl)) 'K: no declared ref is not pinned'
Check (-not (Test-Pinned ([pscustomobject]@{ name = 'm1'; repo = 'fork/r' }) $pl)) 'K: a fork is not pinned'
Remove-Item "$HomeDir\.claude\plugins\known_marketplaces.json"
Check (-not (Test-Pinned ([pscustomobject]@{ name = 'm1'; repo = 'o/r' }) $pl)) 'K: unreadable record is not pinned and does not throw'
$cp = @{ repo = 'D/p'; sha = $sha }
Check ($null -eq (Test-CodexPinned "[marketplaces.other]`nsource = `"x`"`n" $cp)) 'K: Codex without a ponytail table = add it'
Check ((Test-CodexPinned "[marketplaces.ponytail]`r`nsource_type = `"git`"`r`nsource = `"https://github.com/D/p.git`"`r`nref = `"$sha`"`r`n[x]`r`n" $cp) -eq $true) 'K: Codex pinned (CRLF)'
Check ((Test-CodexPinned "  [marketplaces.ponytail]`n  source = 'https://github.com/D/p'`n  ref='$sha'`n" $cp) -eq $true) 'K: Codex pinned (indented, single quotes)'
Check ((Test-CodexPinned "[marketplaces.ponytail]`nsource = `"https://github.com/F/p.git`"`nref = `"$sha`"`n" $cp) -eq $false) 'K: Codex fork is not pinned'
Check ((Test-CodexPinned "[marketplaces.ponytail]`nsource = `"https://github.com/D/p.git`"`n[plugins.x]`nref = `"$sha`"`n" $cp) -eq $false) 'K: Codex ref in another table does not count'
Check ((Test-CodexPinned "[marketplaces.ponytail] # kept`nsource = `"https://github.com/D/p.git`"`nref = `"$sha`"`n" $cp) -eq $true) 'K: Codex header with a trailing comment'
Check ((Test-CodexPinned "[ marketplaces . `"ponytail`" ]`nsource = `"https://github.com/D/p.git`"`nref = `"$sha`"`n" $cp) -eq $true) 'K: Codex header with a quoted, spaced key'
Check ((Test-CodexPinned "[`"marketplaces`".'ponytail'] # x`r`nsource = `"https://github.com/D/p.git`"`r`nref = `"$sha`"`r`n" $cp) -eq $true) 'K: Codex header with both keys quoted (CRLF)'

# L. fewest-docs rule: in the rules and in reminder line 7 (no new numbered line)
Check ((& $body $d.home) -match '### Comments and docs' -and (& $read "$($d.home)\.claude\harness-reminder.md") -match '(?m)^7\. .*Fewest docs') 'L: dev has the comments-and-docs rule and reminder'
Check ((& $body $m.home) -notmatch 'meeting-<topic>\.md') 'L: meeting writes no separate minutes file'

# D. sync keeps the block stamp and reports it; a second sync changes nothing
$s1 = powershell -NoProfile -ExecutionPolicy Bypass -File "$($d.home)\.claude\sync-harness.ps1" -HomeDir $d.home -NoUpdateCheck 2>&1 | Out-String
$md = & $read "$($d.home)\.claude\CLAUDE.md"
Check ($md -match '^<!-- ai-cli-harness v\S+ rules=dev blocks=unity body=\w{12} -->') 'D: CLAUDE.md stamp keeps blocks'
Check ($s1 -match 'rules: ai-cli-harness v\S+ \(dev \+ unity\)') 'D: sync reports the blocks'
$s2 = powershell -NoProfile -ExecutionPolicy Bypass -File "$($d.home)\.claude\sync-harness.ps1" -HomeDir $d.home -NoUpdateCheck 2>&1 | Out-String
Check ($s2 -notmatch 'rebuilt:|WARN .*edited by hand') 'D: second sync leaves CLAUDE.md alone'

# F. Console reinstall without -Add keeps the installed blocks (window and .bat upgrades agree)
$null = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $d.home -Rules dev -Yes -NoPlugins 2>&1
Check ((@(& $blocksOf $d.home) -join ',') -eq 'unity') 'F: reinstall without -Add keeps unity'
$f1 = Install @('-Rules', 'dev')
Check ((@(& $blocksOf $f1.home) -join ',') -eq 'meeting') 'F: fresh console dev starts with meeting'
[IO.File]::WriteAllText("$($f1.home)\.claude\CLAUDE.base.md", '<!-- ai-cli-harness v1.4.1 rules=basic -->' + "`n", $utf8)
[IO.File]::WriteAllText("$($f1.home)\.claude\harness-blocks.json", '{"blocks":["web"]}', $utf8)
$null = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $f1.home -Rules basic -Yes -NoPlugins 2>&1
Check ((@(& $blocksOf $f1.home) -join ',') -eq 'web,meeting') 'F: upgrade from 1.4.x keeps blocks and adds meeting'
Check ((& $read "$($f1.home)\.claude\harness-reminder.md") -match '(?m)^9\. Check-in meeting') 'F: meeting reminder line is numbered'

# G. Personal files: CLAUDE.local.md appends or (with the marker) replaces the rules; harness-reminder.local.md
#    appends to or replaces the per-turn reminder.
$g = Install @('-Rules', 'basic')
$sync = { powershell -NoProfile -ExecutionPolicy Bypass -File "$($g.home)\.claude\sync-harness.ps1" -HomeDir $g.home -NoUpdateCheck 2>&1 | Out-String }
[IO.File]::WriteAllText("$($g.home)\.claude\CLAUDE.local.md", "- MY RULE`n", $utf8)
$s = & $sync; $md = & $read "$($g.home)\.claude\CLAUDE.md"
Check ($md -match 'Personal rules win' -and $md -match '- MY RULE' -and $s -match '\+ CLAUDE\.local\.md') 'G: local rules appended after harness rules'
[IO.File]::WriteAllText("$($g.home)\.claude\CLAUDE.local.md", "<!-- replace harness rules -->`n# Only mine`n", $utf8)
$s = & $sync; $md = & $read "$($g.home)\.claude\CLAUDE.md"
Check ($md -match '# Only mine' -and $md -notmatch 'Global harness' -and $md -match '^<!-- ai-cli-harness v\S+ rules=basic body=\w{12} -->' -and $s -match 'replaced by CLAUDE\.local\.md') 'G: marker replaces the harness rules, stamp kept'
Check (-not (Test-Path "$($g.home)\.codex\AGENTS.md") -or (& $read "$($g.home)\.codex\AGENTS.md") -eq $md) 'G: copies follow the replaced rules (no Codex on the runner: no copy)'
$rem = { ('{}' | node "$($g.home)\.claude\harness-reminder.js" claude | ConvertFrom-Json).hookSpecificOutput.additionalContext }
[IO.File]::WriteAllText("$($g.home)\.claude\harness-reminder.local.md", "- MY REMINDER`n", $utf8)
$r = & $rem
Check ($r -match 'HARNESS REMINDER' -and $r -match '- MY REMINDER') 'G: local reminder appended'
[IO.File]::WriteAllText("$($g.home)\.claude\harness-reminder.local.md", "<!-- replace harness reminder -->`nONLY MINE`n", $utf8)
$r = & $rem
Check ($r -match 'ONLY MINE' -and $r -notmatch 'HARNESS REMINDER') 'G: local reminder replaces'

# H. Example: keep the consent boundary and tie the same check to the file version it observed.
$localReminder = "$($g.home)\.claude\harness-reminder.local.md"
$condition = '(?m)^6\. .*show how you checked it'
Check ((& $rem) -notmatch $condition) 'H: replacement reminder fails the completion condition'
$before = (Get-FileHash -LiteralPath $localReminder).Hash
$blockedPath = Join-Path $g.home 'blocked-example.txt'
$request = @{ tool_name = 'PowerShell'; tool_input = @{ command = "Set-Content -LiteralPath '$blockedPath' -Value 'example'" } } | ConvertTo-Json -Compress
$decision = $request | node "$($g.home)\.claude\guard-hook.js" claude | ConvertFrom-Json
Check ($decision.hookSpecificOutput.permissionDecision -eq 'deny' -and -not (Test-Path -LiteralPath $blockedPath)) 'H: denied fixture request is blocked, not verified'

[IO.File]::WriteAllText($localReminder, "- MY REMINDER`n", $utf8)
$after = (Get-FileHash -LiteralPath $localReminder).Hash
Check ($after -ne $before -and (& $rem) -match $condition) 'H: the same check passes for the new fixture version'
[IO.File]::WriteAllText($localReminder, "<!-- replace harness reminder -->`nONLY MINE`n", $utf8)
Check ((Get-FileHash -LiteralPath $localReminder).Hash -ne $after -and (& $rem) -notmatch $condition) 'H: prior pass is stale after the checked input changes'

# P. pstack default-on for fresh dev installs (unless -NoPlugins or -Pstack:$false); reinstall keeps opt-out
$pf = Join-Path $env:TEMP "harness-blocks-test-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
New-Item -ItemType Directory -Force "$pf\.claude" | Out-Null; $script:homes += $pf
$pfDefault = powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Pkg 'install.ps1') -HomeDir $pf -Rules dev -Yes -WhatIf 2>&1 | Out-String
Check ($LASTEXITCODE -eq 0 -and $pfDefault -match 'github\.com/cursor/plugins') 'P: fresh dev install includes pstack by default'
$pfOff = (& (Join-Path $Pkg 'install.ps1') -HomeDir $pf -Rules dev -Pstack:$false -Yes -WhatIf 6>&1 2>&1 | Out-String)
Check ($LASTEXITCODE -eq 0 -and $pfOff -notmatch 'github\.com/cursor/plugins') 'P: -Pstack:$false opts out on fresh dev install'
$pfList = (& (Join-Path $Pkg 'install.ps1') -HomeDir $pf -Rules dev -Plugins caveman -Yes -WhatIf 6>&1 2>&1 | Out-String)
Check ($LASTEXITCODE -eq 0 -and $pfList -notmatch 'github\.com/cursor/plugins') 'P: an explicit -Plugins list adds no default pstack'
Check (-not ((& $read "$($d.home)\.claude\harness-blocks.json") | ConvertFrom-Json).pstack) 'P: fresh dev with -NoPlugins keeps pstack off'
$pfKeepOff = (& (Join-Path $Pkg 'install.ps1') -HomeDir $d.home -Rules dev -NoPlugins:$false -Yes -WhatIf 6>&1 2>&1 | Out-String)
Check ($LASTEXITCODE -eq 0 -and $pfKeepOff -notmatch 'github\.com/cursor/plugins') 'P: reinstall keeps prior pstack=false choice'

if ($fail) { "temp homes kept for inspection: $($homes -join ' ')"; "$fail check(s) failed"; exit 1 }
Remove-Item -Recurse -Force $homes
'all checks OK'
