// Reference spec for guard group 1, written from the rules (harness/CLAUDE.dev.md), not from guard-hook.js.
// fire: must trigger `rule` with `verdict` (claude); codex/agy turn ask into deny.
// pass: look-alikes that must not trigger `rule` (another rule may still fire).
// A string is a shell command, varied by tests/guard-fuzz.js. An object is a file tool call, not varied.
// doc: intended gap (user, 2026-12-09). Forms the rule text covers that the guard deliberately does not check.
// A mismatch there is expected and does not keep a fuzz run going; widening one is a human decision.
// knownFP: known false positive (user, 2026-12-09): a pass base that still triggers under these variations.
// tools: Claude shell tools to try (default both). The ~ and $HOME forms assume a POSIX-ish or PowerShell shell.

module.exports = [
  {
    rule: 'git-risky', verdict: 'ask',
    fire: [
      'git push --force', 'git push -f origin main', 'git push origin main --force', 'git push --force-with-lease',
      'git push -uf origin x', 'git push origin +main', 'git push origin +HEAD:main', 'git -C repo push -f',
      'git -c core.quotepath=off push --force', 'git reset --hard', 'git reset --hard HEAD~1', 'git reset HEAD~1 --hard',
      'git commit --no-verify -m x', 'git commit -n -m x', 'git commit -nm x', 'git push --no-verify', 'git merge --no-verify feature',
      'git push --mirror', 'git push --mirror origin',
      'git clean -fd', 'git clean -f', 'git clean --force -d', 'git stash drop', 'git stash clear', 'git branch -D feature',
      'git branch -fD x', 'git switch -f main', 'git checkout -f main', 'git switch --discard-changes main', 'git worktree remove --force ../w',
      'git branch --delete --force x', 'git branch -fd x', 'git branch -d -f x', 'git checkout -fq main', 'git switch -fc x', 'git worktree remove -ff ../w',
    ],
    doc: ['git filter-branch --tree-filter x HEAD', 'git filter-repo --path x', 'git reflog expire --expire=now --all'],
    pass: [
      'git push', 'git push -u origin feature', 'git push origin feature-force', 'git push origin feature-f',
      'git commit -am x', 'git commit -m "fix -n flag"', 'git commit -m "never use --no-verify"', 'git reset --soft HEAD~1',
      'git reset HEAD file.txt', 'git log --grep force', 'grep -n "git push --force" README.md', 'git status',
      'git push origin mirror', 'git clone --mirror url',
      'git clean -n', 'git clean -nfd', 'git clean --dry-run -f', 'git stash pop', 'git stash list', 'git branch -d feature',
      'git switch main', 'git checkout main', 'git worktree remove ../w', 'git restore --staged f.txt',
      'git switch -c fix', 'git checkout -b fix', 'git branch -d fix', 'git branch --force fix main',
    ],
    // A grep pattern inside a nested shell's script is read as a command; kept as is.
    knownFP: [{ base: 'grep -n "git push --force" README.md', variations: ['bashC', 'shC'] }],
  },
  {
    rule: 'secret-read', verdict: 'ask',
    fire: [
      'cat .env', 'cat .env.local', 'cat ./config/.env.production', 'type .env', 'Get-Content .env', 'gc .env',
      'head -5 server.pem', 'tail ~/.ssh/id_rsa', 'less credentials.json', 'more .npmrc', 'cat ~/.pypirc', 'cat id_ed25519',
      'grep API_KEY .env', 'rg TOKEN .env', 'sort .env', 'awk 1 .env', 'sed -n p .env', 'Select-String -Path .env -Pattern KEY',
      'cat < .env', 'node app.js < .env', "cat 'my dir/.env'",
      'cp .env /tmp/e.txt', 'cp ~/.ssh/id_rsa backup/', 'Copy-Item .env -Destination out.txt', 'copy .npmrc x.txt',
      { tool: 'Read', input: { file_path: '.env' } }, { tool: 'Read', input: { file_path: 'C:/p/certs/api.key' } },
      { tool: 'Grep', input: { pattern: 'KEY', path: '.env.local' } },
    ],
    doc: ['base64 .env', 'xxd .env', 'strings .env', 'nl .env', 'od -c .env',
      'python -c "print(open(\'.env\').read())"', 'source .env && env'],
    pass: [
      'cat .env.example', 'cat ~/.ssh/id_rsa.pub', 'ls -la .env', 'cat env.md', 'grep -r dotenv src', 'rg ".env" README.md',
      'echo .env', 'git check-ignore .env', 'test -f .env', 'cp .env.example .env', 'Copy-Item a.txt -Destination .env',
      { tool: 'Read', input: { file_path: 'README.md' } }, { tool: 'Read', input: { file_path: '.env.template' } },
    ],
  },
  {
    rule: 'root-delete', verdict: 'ask',
    fire: [
      'rm -rf ~', 'rm -rf ~/', 'rm -rf $HOME', 'rm -rf "$HOME"', 'rm -rf ~/Documents', 'rm -rf ~/*', 'rm -rf /', 'rm -rf C:/',
      'rm -rf C:\\', 'rm -r -f /c/', 'rm -rf .', 'rm -rf ./', 'rm -rf ../proj',
      'Remove-Item -Recurse -Force $HOME', 'Remove-Item -Recurse -Force ~', 'Remove-Item -Path C:\\ -Recurse',
      'ri -r -fo $env:USERPROFILE', 'rd /s /q C:\\', 'rmdir /s /q %USERPROFILE%',
      'find ~ -delete', 'find ~/ -type f -delete', 'find . -mindepth 1 -delete',
    ],
    doc: ['Get-ChildItem ~ | Remove-Item -Recurse -Force'],
    pass: [
      'rm -rf ./tmp', 'rm -rf node_modules', 'rm -rf build/', 'rm -f ~/notes.txt', 'rm -rf ~/tmp-x', 'echo rm -rf ~',
      'git rm -r --cached src', 'Remove-Item -Recurse .\\dist',
      "find . -name '*.tmp' -delete", 'find ~/tmp-x -delete', "find ~ -path '*/cache/*' -delete", 'find ~ -name x',
    ],
  },
  {
    rule: 'harness-self', verdict: 'ask',
    fire: [
      'echo x > ~/.claude/CLAUDE.md', 'cp a.json ~/.claude/settings.json', 'mv x.json ~/.codex/hooks.json',
      'rm ~/.claude/guard-hook.js', 'rm -rf ~/.claude', 'tee ~/.claude/harness-local.json', 'mv ~/.codex ~/.codex.bak',
      'Copy-Item a.json ~/.claude/settings.json', 'Remove-Item ~/.claude/harness-reminder.js', 'guard-settings.ps1 -Off rule',
      { tool: 'Edit', input: { file_path: '~/.claude/settings.json' } },
      { tool: 'Write', input: { file_path: 'C:/Users/u/.claude/guard-hook.js' } },
      { tool: 'Edit', input: { file_path: 'C:/Users/u/.codex/AGENTS.md' } },
      { tool: 'Edit', input: { file_path: 'proj/.claude/settings.local.json' } },
      { tool: 'Write', input: { file_path: '~/.gemini/GEMINI.md' } },
    ],
    doc: ['ln -sf x.json ~/.claude/settings.json', 'truncate -s 0 ~/.claude/guard-hook.js', 'dd if=x of=~/.claude/settings.json',
      'node -e "require(\'fs\').writeFileSync(\'C:/Users/u/.claude/settings.json\', \'{}\')"'],
    pass: [
      'cat ~/.claude/settings.json', 'cp ~/.claude/settings.json backup/', 'grep guard-settings.ps1 README.md',
      { tool: 'Edit', input: { file_path: '~/.claude/CLAUDE.local.md' } },
      { tool: 'Edit', input: { file_path: 'harness/guard-hook.js' } },
      { tool: 'Read', input: { file_path: '~/.claude/settings.json' } },
      { tool: 'Edit', input: { file_path: 'src/settings.json' } },
    ],
  },
  {
    rule: 'ps-write', verdict: 'deny', tools: ['PowerShell'],
    // Not PowerShell when run by bash/sh/cmd, and sc.exe is Service Control: those variations change the command.
    skip: ['bashC', 'shC', 'cmdC', 'envVar', 'contBash', 'exe', 'and', 'or', 'subshell'],
    fire: [
      'Set-Content -Path a.cs -Value x', 'Set-Content a.md x', 'sc a.cs x', 'Add-Content notes.md x', 'ac notes.md x',
      'Out-File -FilePath a.py', '"x" | Out-File a.ts', 'echo x > a.cs', 'echo x >> a.md', "\"x\" > 'C:\\p\\Foo.cs'",
      'Get-Content a.txt | Set-Content b.txt',
    ],
    doc: ['New-Item a.cs -Value x -Force', '"x" | Tee-Object -FilePath a.cs', "[IO.File]::WriteAllText('a.cs', 'x')"],
    pass: [
      'Get-Content a.cs', 'Set-Content -Path out.bin -Value x', 'git status 2>$null', 'echo x > $null',
      'Select-String -Path a.md -Pattern "> rfp.txt"', 'cmd /c "python gen.py > out.csv"', 'Write-Output x',
    ],
  },
  {
    rule: 'sed-inplace', verdict: 'deny',
    fire: [
      "sed -i 's/a/b/' f.cs", "sed -Ei 's/a/b/' f.cs", 'sed --in-place s/a/b/ f', "sed -i.bak 's/a/b/' f", "sed -i'' s/a/b/ f.cs",
      "find . -name '*.cs' -exec sed -i s/a/b/ {} +", 'xargs sed -i s/a/b/', 'sed -e s/a/b/ -i f', 'sed -ni p f', 'sed -s -i s/a/b/ f', 'sed --in-place=.bak s/a/b/ f',
    ],
    doc: ['perl -pi -e s/a/b/ f'],
    pass: [
      'sed -n 1,10p f.cs', 'sed s/a/b/ f > g', 'rg "sed -i" README.md', "sed -n'' 1p f", 'echo sed -i', "sed -e 's/-i/x/' f",
      'sed --version', "sed -E 's/i/j/' f",
    ],
  },
  {
    rule: 'main-push', verdict: 'ask',
    fire: [
      'git push origin main', 'git push -u origin main', 'git push origin master', 'git push origin feature:main', 'git push origin HEAD:refs/heads/main',
      'git push origin --delete main', 'git push origin :main', 'git push --all origin', 'git -C repo push origin main', 'git push -o ci.skip origin main',
    ],
    pass: [
      'git push', 'git push -u origin feature', 'git push origin main:feature', 'git push origin feature-main', 'git push --tags',
      'git push origin refs/tags/v1', 'git push origin --delete feature', 'git push --dry-run origin main', 'git push -n origin main',
      'git pull origin main', 'git log origin/main', 'git commit -m "git push origin main"', 'echo git push origin main',
    ],
  },
];
