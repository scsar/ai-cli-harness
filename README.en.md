# ai-cli-harness

[한국어](README.md) | English

**One-click safety setup for AI coding CLIs on Windows** (Claude Code, Codex, Antigravity CLI / agy).
It installs one shared set of working rules into all three tools, and blocks the rules that must never break
*before* the command runs. Built for Korean Windows users, so most user-facing text is Korean.

## What it prevents

| Accident | What the harness does |
|---|---|
| The AI writes files with PowerShell `>` / `Set-Content` and **breaks Korean text** | Denied before it runs; the AI retries with its edit tool |
| Git Bash `sed -i` **turns CRLF into LF** and the diff covers the whole file | Denied |
| The AI hand-edits Unity `.prefab` / `.meta` files and **breaks asset references** | Denied |
| `git push --force`, `reset --hard`, `--no-verify` without asking | Claude asks for approval; Codex/agy deny |
| The AI reads `.env` or an SSH key and **the secret lands in the chat** | Claude asks for approval; Codex/agy deny |
| Changes, deletes or sends things without asking | Rules: show a plan and wait for approval; move to a backup instead of deleting |
| Rules exist only in Claude, Codex and agy do as they like | One rule source copied to all three; a check warns about missing hooks |

Two rule sets: `basic` (non-developers, plain Korean) and `dev` (git, encoding, debugging, verification, review),
plus optional domain blocks, each adding rules and guard checks for its field:

| Block | For | Guard |
|---|---|---|
| `office` | Excel, Word, 한글 (HWP), PDF: work on a copy, check lost formulas, UTF-8 BOM CSV, reopen results | Deny writing office files (`.xlsx`, `.docx`, `.hwp`, `.pdf`, ...) with edit tools |
| `web` | Web apps: no secrets in browser-exposed env vars, print the target DB first, never edit applied migrations | Ask before DB resets / `DROP TABLE` via DB clients and production deploys / publishes (`--dry-run` allowed) |
| `data` | Analysis and ML: inputs read-only, inspect before analysis, row counts around joins, split before preprocessing | None |
| `unity` | Unity: no hand-editing scenes or prefabs, unityMCP rules | Deny writing `.unity`, `.prefab`, `.asset`, `.meta` |

Blocks you do not pick are off, rules and guard checks alike.

## Install

Requirements: Windows 10/11. Node.js and Claude Code are offered for install if missing (winget).

1. Download the release zip and extract it.
2. Double-click `설치하기.bat`. A window asks for the rule set, blocks and strict mode.
   No window: `설치하기-개발자.bat` (dev) or `설치하기-유니티.bat` (dev + unity).
3. Read the preview, type `Y`. Restart the CLIs. Codex: run `codex` once and approve the new hooks.

Every changed file is backed up first to `%USERPROFILE%\.claude\backups\harness-install-<timestamp>\`.
Running it again is safe: existing settings are kept, only missing entries are added.

Command line (PowerShell):

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1 -WhatIf       # preview, change nothing
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Yes          # no Y/N question
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Rules dev    # basic (default) | dev | unity (= dev -Add unity)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Rules dev -Add web,data   # blocks: office, web, data, unity
powershell -ExecutionPolicy Bypass -File .\install.ps1 -NoPlugins    # skip caveman + ponytail (no GitHub downloads)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -AgyDefaults  # agy asks less (sandboxed commands)
powershell -ExecutionPolicy Bypass -File .\install.ps1 -Strict       # also add Claude's own deny rules (see below)
```

The caveman (short answers) and ponytail (minimal code) plugins are pinned to the commit of a reviewed release
(caveman v5.0.0, ponytail v5.3.3), not to the tag, since a tag can be moved later.

## The guard hook

`guard-hook.js` runs before each tool call (Claude `PreToolUse`, Codex `PreToolUse`, agy `PreToolUse`).
Blocked or asked calls are logged to `%USERPROFILE%\.claude\guard-log.jsonl` (time, CLI, tool, rule, decision,
target path or the first 200 characters of the command; never file contents; inline key/token values such as
`API_KEY=...`, `Bearer ...`, `sk-`/`ghp_` tokens are masked as `***`, best effort, so check before sharing; rotated at 1 MB).
**In Claude's auto mode the approval prompt becomes a deny:** with `permission_mode` `auto`, `dontAsk` or
`bypassPermissions` an "ask" is approved without the user seeing it, so the guard denies and tells the user to run the
command themselves. The default and `acceptEdits` modes still show the prompt.
`점검하기.bat` prints a 7-day summary per rule, so false positives are easy to spot and report.

> **The guard is a seatbelt, not a sandbox.** It reads the command text to stop common accidents by a cooperative
> AI. It does not stop deliberate bypasses, for example `node -e` / `python -c` writing files, a path stored in a
> variable, or copying a whole folder that contains Unity files. Plan approval and backup rules cover the rest.

**Strict mode (`-Strict`)** adds Claude's own `permissions.deny` rules on top of the guard: reading secrets
(`.env`, `.env.*`, keys, `~/.ssh`, credentials), writing Unity files, `git push --force`/`-f`, `git reset --hard`,
`git commit --no-verify`. Claude enforces them itself, also for `cat`/`head`/`tail`/`sed`/`tee` and `>` targets in Bash.
Unlike the default mode these cannot be approved (the guard denies instead of asking too); `.env.example` is denied
too, and so is creating or editing `.env` with Claude's edit tools (deny rules have no exceptions). Claude's rules miss
a path in a variable (`cat "$HOME/.env"`) or an option in between (`git -C repo push --force`); the guard catches those.
It also turns on the agy sandbox defaults. Codex settings are not changed; `점검하기.bat` notes a Codex config with
the sandbox or approvals turned off. Claude's OS sandbox is not available on native Windows (WSL2 only).
The added rules are recorded in `harness-strict.json`, and uninstall removes only those.

## Your own rules

Write personal rules in `%USERPROFILE%\.claude\CLAUDE.local.md`, then double-click `점검하기.bat`
(or run `~/.claude/sync-harness.ps1`). It rebuilds `CLAUDE.md` = harness rules + your rules, copies it to
Codex (`AGENTS.md`) and agy (`GEMINI.md`), and warns about missing or untrusted hooks.
It also prints an `update:` line when a newer release exists (one anonymous request to the GitHub releases API;
skipped when offline).
Install and update never touch `CLAUDE.local.md`.

## Undo and uninstall

- `되돌리기.bat` (`restore.ps1`): copy one install backup back into place. The current state is backed up first.
- `제거하기.bat` (`uninstall.ps1`): remove only what the harness added (its hooks, its files, the rule files it
  built). Other hooks, `CLAUDE.local.md` and plugins stay. Removed files are moved to
  `backups\harness-uninstall-<timestamp>\`.

## Contributing, security, license

[CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CHANGELOG.md](CHANGELOG.md) (Korean) ·
MIT, see [LICENSE](LICENSE).
