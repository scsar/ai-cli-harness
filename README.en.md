# ai-cli-harness

[한국어](README.md) | English

**One-click safety setup for AI coding CLIs on Windows** (Claude Code, Codex, Antigravity CLI / agy).
It installs one shared set of working rules into all three tools, and enforces the rules that must never break
*before* a command runs. It is built for Korean Windows users, so most of the text you will see is in Korean.

## What it prevents

| Accident | What the harness does |
|---|---|
| The AI writes files with PowerShell `>` / `Set-Content` and **breaks Korean text** | Blocks it before it runs, and the AI retries with its edit tool |
| Git Bash `sed -i` **turns CRLF into LF**, so the diff covers the whole file | Blocks it |
| The AI hand-edits Unity `.prefab` / `.meta` files and **breaks asset references** | Blocks it when the `unity` block is installed |
| `git push --force`, `reset --hard` or `--no-verify` without asking | Claude asks you first; Codex and agy block it |
| `git push` to `main`, `master` or the remote's default branch without asking (work branches and tags pass) | Claude asks you first; Codex and agy block it |
| Git commands that **throw away uncommitted work** (`clean -f`, `stash drop`, `branch -D`, `checkout -f`, `restore` on a changed file) | Claude asks you first; Codex and agy block it |
| A key or password **lands in Git history** (staged at commit, or in commits a `git push` would publish, messages included) | Claude asks you first; Codex and agy block it |
| The AI edits or deletes the harness's own hook settings or rule files and **switches the guard off** | Claude asks you first; Codex and agy block it |
| The AI reads `.env` or an SSH key and **the secret ends up in the chat** | Claude asks you first; Codex and agy block it |

"Claude asks you first" holds in Claude's prompt modes; auto, `dontAsk`, `bypassPermissions` and strict mode block instead (see "Auto mode" below).

Pick `basic` (non-developers) or `dev` (developers), then add domain blocks; each adds rules and guard checks for its field:

| Block | For | Guard |
|---|---|---|
| `office` | Excel, Word, 한글 (HWP) and PDF. Work on a copy, check that formulas and charts survive, save CSV as UTF-8 with BOM, reopen the result to check it | Blocks writing office files (`.xlsx`, `.docx`, `.hwp`, `.pdf`, ...) with edit tools; asks before overwriting an existing Excel, Word or PDF file with converted output (`office-overwrite`) |
| `writing` | Writing, editing and translation. Write for the intended audience, preserve the author's voice when editing, and check terminology, names, figures, units and links against the source when translating | None |
| `web` | Web apps. Keep secrets out of browser-exposed env vars, print the target DB before touching it, never edit an applied migration | Asks before DB resets, `DROP TABLE` through a DB client, and production deploys or publishes (a standalone `--dry-run` flag is fine for both) |
| `data` | Analysis and ML. Treat inputs as read-only, inspect data before analysis, compare row counts around joins, split before preprocessing | Asks before overwriting an existing CSV, TSV or Parquet file (`data-overwrite`) |
| `unity` | Unity. Never hand-edit scenes or prefabs; use unityMCP | Blocks writing `.unity`, `.prefab`, `.asset`, `.meta` |
| `autonomous` | Developer rules only. Reversible local work proceeds, then is reported; verified review findings are fixed without asking, a stuck item is recorded as blocked and work moves on, questions wait for the final report; commits and pushes go to a work branch, a push to `main`, PR and merge ask first; deletes, deploys, external sends and hook changes still ask first. No automatic `meeting`; installs the pstack plugin (Claude only). Without pstack (e.g. `-NoPlugins`) it still installs with a warning; larger work then goes to one writer subagent instead of `poteto-agent` | None (guard unchanged) |
| `meeting` | Long sessions (pre-checked for `dev` in the install window). Stop at a safe point and review goal, progress and open decisions with the user. | None |

Blocks you do not pick are turned off, both their rules and their guard checks.

## Install

Requirements: Windows 10/11, Node.js, and at least one of Claude Code, Codex or agy. If Node.js is missing, or none
of the three CLIs is found, the installer offers to install Node.js or Claude Code (winget).

1. Download `ai-cli-harness-<version>.zip` from [GitHub Releases](https://github.com/scsar/ai-cli-harness/releases/latest)
   and extract it (right-click, Extract All). Run nothing from inside the zip.
2. Double-click `설치하기.bat`. A window lets you pick the rule set, the blocks, strict mode, the plugins (pstack
   included) and Start menu / desktop shortcuts. It opens with your current choices; anything you uncheck is turned off. A reinstall without the window keeps
   every choice it is not given (rule set, blocks, strict, pstack, no-plugins) and prints what it kept.
   To skip the window, run `.\install.ps1 -Rules dev` (dev) or `.\install.ps1 -Rules dev -Add unity` (dev + unity).
3. Read the preview and type `Y`. Then restart the CLIs. If you use Codex, run `codex` once and approve the new hooks.

**Windows app.** The zip also holds `AI-CLI-Harness.exe`, beside `install.ps1`. Run it from the extracted
folder to install, check, change guard settings, restore or uninstall in one window; install, restore and uninstall
show a preview first. On start it checks GitHub for a newer release and, if there is one, shows a notice with an [업데이트] (Update) button at the top (nothing is shown when offline). It runs the same `.ps1` scripts inside the app, without extracting anything to a temp folder. It is not
signed, so SmartScreen or Smart App Control may warn or block it; use `설치하기.bat` on such PCs. The guard stops the AI from
running it (for the commands it recognizes; not an OS lock).

Every file is backed up before it changes, to `%USERPROFILE%\.claude\backups\harness-install-<timestamp>\`.
Running the installer again is safe: your own settings are kept; only the harness's own entries are added or updated.
agy always gets the rules and hooks only, never plugins.

Command line (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1 -WhatIf       # preview, change nothing
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Yes          # no Y/N question
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Yes -KeepExistingRules   # move a hand-written CLAUDE.md into CLAUDE.local.md without asking (-Yes alone keeps it in the backup only)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -SkipPrerequisiteInstall  # never install Node.js or Claude Code with winget (stops if Node.js or every AI CLI is missing)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Rules dev    # basic (default) | dev | unity (= dev -Add unity)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Rules dev -Add web,data   # blocks: office, writing, web, data, unity, meeting, autonomous
powershell -ExecutionPolicy Bypass -File .\install.ps1 -NoPlugins    # skip caveman, ponytail, pstack and the update check (winget may still offer Node.js if missing)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Plugins caveman   # only these plugins (default: caveman,ponytail); kept for later installs
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Rules dev -Pstack   # pstack plugin (cursor/plugins), developer rules and Claude only; default on for fresh dev installs unless -NoPlugins (`-Pstack:$false` to skip); autonomous always includes it
powershell -ExecutionPolicy Bypass -File .\install.ps1 -DesktopShortcut   # also a desktop shortcut (-StartMenuShortcut: Start menu; a first install makes the Start menu one only; omitted = existing shortcuts are retargeted; :$false removes ours)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -AgyDefaults  # agy asks less (sandboxed commands)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Strict       # also add Claude's own deny rules (see below)
.\install.ps1 -Rules dev -Add '' -Strict:$false -Pstack:$false -NoPlugins:$false   # turn every previous choice off (in PowerShell itself; powershell -File cannot pass :$false; options not given are kept)
powershell -ExecutionPolicy Bypass -File .\restore.ps1 -WhatIf       # undo: preview (-Yes: latest backup without questions)
powershell -ExecutionPolicy Bypass -File .\restore.ps1 -BackupName harness-install-20261214-103000   # undo to this backup (a folder name in %USERPROFILE%\.claude\backups; still asks Y/N unless -Yes)
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 -WhatIf     # uninstall: preview (-Yes: without the question)
powershell -ExecutionPolicy Bypass -File .\guard-settings.ps1 -Off sed-inplace   # turn guard rules off (comma-separated; -On turns them back on). An AI cannot run it
powershell -ExecutionPolicy Bypass -File $HOME\.claude\update-harness.ps1   # update: download the latest release and install it (asks Y/N; -Yes skips; previous choices kept; offline: pass a downloaded zip with -ZipPath <zip> -Tag v<version>, both together)
powershell -ExecutionPolicy Bypass -File $HOME\.claude\sync-harness.ps1 -Rebuild   # rebuild CLAUDE.md even if hand-edited (old file backed up); -NoUpdateCheck skips the release check
```

The caveman (short answers) and ponytail (minimal code) plugins are pinned to the commit of a reviewed release
(caveman v5.0.0, ponytail v5.3.3) rather than to the tag, because a tag can be moved later.

## The guard hook

`guard-hook.js` runs before each tool call (Claude `PreToolUse`, Codex `PreToolUse`, agy `PreToolUse`). The checks
live in `~/.claude/guard/` (`shell.js`, `checks.js`, `decide.js`, `log.js`, `settings.js`, `config.json`).

- **Log.** Every blocked or asked call is written to `%USERPROFILE%\.claude\guard-log.jsonl`: time, CLI, tool, rule,
  decision, and the target path or the first 200 characters of the command. The guard does not read files to log them, but text written inside a command can appear in the log.
  Inline key and token values such as `API_KEY=...`, `Bearer ...`, `sk-`/`ghp_` tokens, `curl -u user:pass`, JWTs and `sig=` in URLs are masked as `***`.
  Masking is best effort, so check the log before sharing it. The log rotates at 1 MB.
- **Auto mode.** In Claude's auto mode an approval prompt becomes a block. With `permission_mode` `auto`, `dontAsk`
  or `bypassPermissions`, an "ask" would be approved without you ever seeing it, so the guard blocks the call and
  tells you to run the command yourself. The default and `acceptEdits` modes still show the prompt.
- **Summary.** `점검하기.bat` prints a 7-day summary per rule, so false positives are easy to spot and report.

> **The guard is a seatbelt, not a sandbox.** It reads the command text to stop common accidents by a cooperative
> AI. It does not stop deliberate bypasses, for example `node -e` / `python -c` writing files, a path stored in a
> variable, or copying a whole folder that contains Unity files. Plan approval and backup rules cover the rest.

**Strict mode (`-Strict`)** adds Claude's own `permissions.deny` rules on top of the guard.

- It blocks reading secrets (`.env`, `.env.*`, keys, `~/.ssh`, credentials), writing Unity files,
  `git push --force`/`-f`, `git reset --hard` and `git commit --no-verify`. Claude enforces these itself, including
  `cat`/`head`/`tail`/`sed`/`tee` and `>` targets in Bash.
- Unlike the default mode, these cannot be approved, and the guard blocks instead of asking. Deny rules have no
  exceptions, so `.env.example` is blocked too, as is creating or editing `.env` with Claude's edit tools.
- Claude's rules miss a path in a variable (`cat "$HOME/.env"`) or an option in between (`git -C repo push --force`);
  the guard catches those.
- It also turns on the agy sandbox defaults. Codex settings are not changed, but `점검하기.bat` tells you when your
  Codex config has the sandbox or approvals turned off. Claude's OS sandbox is not available on native Windows
  (WSL2 only).
- The added rules are recorded in `harness-strict.json`. Unchecking strict mode in the window
  (`-Strict:$false`), or uninstalling, removes only those. A reinstall without options keeps strict mode.

## Your own rules

Write personal rules in `%USERPROFILE%\.claude\CLAUDE.local.md`, then double-click `점검하기.bat`
(or run `~/.claude/sync-harness.ps1`). It rebuilds `CLAUDE.md` = harness rules + your rules, copies it to
Codex (`AGENTS.md`) and agy (`GEMINI.md`), and warns you about missing or untrusted hooks.
It also prints an `update:` line when a newer release is out (one anonymous request to the GitHub releases API;
skipped when offline).
Install and update never touch `CLAUDE.local.md`.

Everything the harness sets is a default. Three personal files override it, and install, update, restore and
uninstall never touch them (all in `%USERPROFILE%\.claude\`):

- `CLAUDE.local.md`: appended after the harness rules, and **wins on conflict**. With `<!-- replace harness rules -->`
  as its first line it replaces the harness rules entirely. Run `점검하기.bat` after editing.
  A line `<!-- allow default branch push -->` turns off the `main-push` guard rule, for solo work straight on `main`. Ask the AI to
  allow it and it adds the line; unlike the other guard rules, this file is one an agent can edit.
- `harness-reminder.local.md`: appended to the full reminder (the full reminder runs on a session's first prompt,
  after compaction, and every 10th prompt; in between, Claude and Codex get a one-line notice plus items 1 and 3;
  change the cadence in `harness-reminder.json` `{"every": N}`, `1` for every turn; agy always gets the full text).
  `<!-- replace harness reminder -->` as the first line replaces it on every turn. Applies from the next prompt. Right after a context compaction (Claude and Codex; agy has no such
  event) the reminder also carries the task state once: the newest `_ai/*/README.md`, then `_ai/HANDOFF.md` (the older name `_claude/` is read too),
  2000 characters at most, searched up to the git repository root (outside a repository: the working folder only). Each run is logged to `reminder-log.jsonl`.
- `harness-local.json`: `{"off": ["sed-inplace"], "allow": ["^git push --force origin my-branch$"]}`. `off` turns
  guard rules off (`ps-write`, `sed-inplace`, `root-delete`, `bulk-overwrite`, `office-binary`, `office-overwrite`,
  `data-overwrite`, `unity-file`, `unity-scene-change`, `git-risky`, `harness-self`, `db-destructive`, `deploy`,
  `secret-read`, `secret-commit`, `opaque-exec`, `external-upload`); `on` turns on `outside-project-write`, which is off by default; a command or path matching an `allow` regex (case-insensitive) passes.
  Edit it by hand, or double-click `안전장치-설정하기.bat` (`guard-settings.ps1`; `-Off`/`-On` for scripts) to toggle
  rules by number. The guard protects the file and refuses to let an agent run that switch, so only you can turn
  the guard off. A broken file or pattern is ignored.

## Update

Run `~/.claude/update-harness.ps1` (see the command list above). It reads the latest GitHub release, shows what changed, asks Y/N,
downloads the release zip into `~/.claude/harness-package/`, checks it, and runs its `install.ps1` (previous choices kept, files backed up).
Afterwards it removes older versions in `harness-package/` (keeping the new one and the previous one), and existing
`AI CLI Harness` shortcuts point to the new app.
`sync-harness.ps1` prints this command when a newer release exists.

## Undo and uninstall

- `되돌리기.bat` (`restore.ps1`) copies one install backup back into place. The current state is backed up first.
  Files that install really created (hooks, strict settings) are moved into that backup too; files made later by
  you or another program are left alone. Backups made before 1.6.0 have no reliable list, so their files stay.
- `제거하기.bat` (`uninstall.ps1`) removes only what the harness added: its hooks, its files and the rule files it
  built, and its app shortcuts. Other hooks, `CLAUDE.local.md` and the plugins (caveman, ponytail, pstack) stay. Removed files (not shortcuts) are moved to
  `backups\harness-uninstall-<timestamp>\`.

## Contributing, security, license

[docs/defense-inventory.md](docs/defense-inventory.md) (Korean) · [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CHANGELOG.md](CHANGELOG.md) (Korean) ·
MIT, see [LICENSE](LICENSE).
