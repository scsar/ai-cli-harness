# Security

보안 문제는 공개 이슈 대신 아래의 비공개 신고로 알려 주세요. (Korean or English is fine.)

## Reporting

Use GitHub's private vulnerability reporting: the **Security** tab of this repository, then
**Report a vulnerability**. Please do not open a public issue for these.

Report privately:
- a way the harness itself exposes secrets (for example the guard log recording secret values),
- installer or uninstaller behavior that deletes or overwrites user files outside what it announces,
- a supply-chain problem (a pinned plugin source or a CI action that can be swapped).

## Not a vulnerability

The guard hook prevents common accidents by a cooperative AI; it is not a sandbox (see README). A command that
slips past the guard, for example a path stored in a variable or `node -e` writing a file, is welcome as a
**normal issue** with the exact command and the CLI that ran it. Fixes favor common commands over rare bypasses.

## Supported versions

Only the latest release gets fixes.
