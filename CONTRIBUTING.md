# Contributing

Issues and pull requests are welcome, in Korean or English.

## Run the tests

Windows PowerShell 5.1 and Node.js are enough. CI runs the same checks on `windows-latest` for every push and PR.

```powershell
node harness\guard-hook.test.js                                                  # guard decisions
node tests\guard-matrix.test.js                                                  # guard rules x wrapping forms (MISS/FP)
node tests\guard-fuzz.js --spec group1                                           # guard variants (also group2, group3)
node tests\behavior\run.js --self-check                                          # behavior eval fixtures
node tests\auto-eval-loop.test.js                                                # eval loop self-check (no tokens)
node harness\check-codex-hooks.js --self-test                                    # Codex hook trust check
node tests\reminder.test.js                                                      # reminder hook
node tests\docs-params.test.js                                                   # README options match script params
node tests\merge-config.test.js                                                  # settings merge
node tests\model-drift.test.js                                                   # model drift checker
powershell -NoProfile -ExecutionPolicy Bypass -File tests\install-overlay.test.ps1   # install + CLAUDE.local.md (temp homes)
powershell -NoProfile -ExecutionPolicy Bypass -File tests\restore.test.ps1           # restore (temp home)
powershell -NoProfile -ExecutionPolicy Bypass -File tests\uninstall.test.ps1         # uninstall (temp homes)
powershell -NoProfile -ExecutionPolicy Bypass -File tests\strict.test.ps1            # -Strict on/off, sync backups (temp homes)
powershell -NoProfile -ExecutionPolicy Bypass -File tests\blocks.test.ps1            # domain blocks (temp homes)
powershell -NoProfile -ExecutionPolicy Bypass -File tests\install-ui.test.ps1        # install window choices (no window)
powershell -NoProfile -ExecutionPolicy Bypass -File tests\update.test.ps1            # update from a local zip (temp home)
powershell -NoProfile -ExecutionPolicy Bypass -File tests\guard-settings.test.ps1    # guard switch (temp home)
powershell -NoProfile -ExecutionPolicy Bypass -File tests\rules-consistency.test.ps1 # dev/basic rules and reminders in sync
```

The PowerShell tests install into throwaway folders under `%TEMP%` and never touch your real home.
Try installer changes the same way: `install.ps1 -HomeDir <empty folder> -Yes -NoPlugins`, or `-WhatIf`.

Build and exercise the Windows app from Windows PowerShell 5.1:

```powershell
.\app\build.ps1 -OutputDir <output-dir>
.\tests\windows-app.test.ps1 -AppExe <output-dir>\AI-CLI-Harness.exe
```

The EXE (`app/HarnessApp.cs`) runs the `.ps1` scripts in-process through a hosted PowerShell runspace and finds the package in its own folder, then in parent folders, so build into a folder under the checkout. Test-only switches: `--self-test` (opens the window hidden and checks it), `--job` (runs the job in the `AI_CLI_HARNESS_JOB` environment variable, as the window does), `--home <dir>` (use another home).

## Rules for changes

- **Encoding:** `.ps1` files that contain Korean text must be UTF-8 **with BOM** (PowerShell 5.1 misreads them
  otherwise). `.ps1` and `.bat` use CRLF (`.gitattributes`). Do not write code files through PowerShell
  `Set-Content` / `>` - the guard blocks it anyway.
- **Guard (`harness/guard-hook.js`):** every new rule, fix or exception gets cases in `guard-hook.test.js`, both a
  case that must be blocked and a common command that must stay allowed. False positives hurt more than rare
  bypasses: the guard prevents accidents, it is not a sandbox.
- **Installer:** add, never remove. Back up a file before changing it, keep `-WhatIf` side-effect free, and keep the
  backup list (`$targets` in `install.ps1`, `restore.ps1`) in sync with every file the install touches.
- **Plugins:** they are pinned to the commit of a release in `install.ps1` (`$pluginSources`: `tag` and `sha`). Change
  both together, only after reading that release's changes.
- **Rules (`harness/CLAUDE.*.md`, `harness-reminder.*.md`):** keep the reminder in line with the full rules.
  Never write Codex hook trust hashes by hand; users approve hooks in interactive `codex`.
- Commit messages, code comments and identifiers in English. User-facing installer text in Korean.

## Release

1. Update `VERSION` and move the "다음 버전" notes in `CHANGELOG.md` under the new version.
2. Merge to `main` with CI green, then tag: `git tag -a vX.Y.Z -m "ai-cli-harness X.Y.Z"` and push the tag.
3. Build the zip from the tag (`.github/`, `tests/` are excluded by `export-ignore`):
   `git archive --format=zip --prefix=ai-cli-harness-X.Y.Z/ -o ai-cli-harness-X.Y.Z.zip vX.Y.Z`
   Then build the EXE from a checkout of the same tag (`app\build.ps1 -OutputDir <dir>`) and add it at
   `ai-cli-harness-X.Y.Z/AI-CLI-Harness.exe`, beside `install.ps1`.
4. `gh release create vX.Y.Z ai-cli-harness-X.Y.Z.zip --title vX.Y.Z --notes-file <notes from CHANGELOG>`
