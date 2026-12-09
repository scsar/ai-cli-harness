# 작업 인계

최신 릴리스는 v1.11.0(2026-12-09, PR #12)입니다. 변경 내용은 `CHANGELOG.md`의 1.11.0 절에 있습니다. 이 파일은 저장소에만 있고 릴리스 zip에는 들어가지 않습니다(`export-ignore`).

## Current State

1.11.0 기준입니다. 이 PC는 PR #11까지 반영한 main으로 다시 설치했습니다(`guard-hook: 436 cases OK`, `hooks OK`).

- **승인 규칙:** 계획 한 번 승인으로 되돌릴 수 있는 준비·구현·수정·검증까지 진행합니다. 승인을 받아도 `main`/`master`에는 커밋하지 않습니다(사용자가 그 브랜치를 지정한 경우만 예외). 검토·검증을 마치면 수정 계획을 내고 진행할지 묻고 끝냅니다(PR #11). 다른 에이전트가 맡긴 리뷰는 수정 계획까지만 씁니다. dev·basic 본문과 리마인더 2번에 들어 있고, 자율형은 이 절과 리마인더 2번을 바꿔 끼우므로 들어 있지 않습니다. `tests/rules-consistency.test.ps1`(CI)이 본문과 리마인더가 어긋나지 않는지 검사합니다.
- **가드:** `harness/guard-hook.js`(798줄)입니다. 공통 전처리 `clean()`에서 다음을 처리합니다: 끝에 붙은 `;`·`)`, 줄 이음, 대문자 명령 이름, 앞에 붙인 환경변수, 따옴표 친 플래그, 여러 겹 중첩된 셸. 회귀 케이스는 `harness/guard-hook.test.js`에 436건 있습니다.
- **`outside-project-write`:** 기본값 꺼짐입니다(`DEFAULT_OFF`, `guard-settings.ps1`의 `$defaultOff`). 최근 7일에 5번 이상 막은 규칙에는 "꺼도 된다"는 안내가 나옵니다(`FREQUENT`).
- **평가 도구:**
  - `tests/guard-fuzz.js`와 `tests/guard-fuzz/group1.js`: 그룹 1 규칙의 퍼저. 토큰이 들지 않습니다. 결과는 `_claude/2026-12-08_auto-eval-loop/data/findings/guard`에 씁니다.
  - `tests/behavior/run.js`: 시나리오 11개를 `claude -p`로 돌립니다. CI 밖이고 토큰이 듭니다(`HARNESS_EVAL_TOKEN`).
- **1.11.0 출시 전 평가(독립, 읽기 전용):** Claude 6.5/10, Codex 6.5/10입니다. agy는 Orca에서 `agent_unconfigured`로 시작하지 못했습니다. 두 평가 모두 이번 릴리스에서 생긴 출시 차단 문제는 찾지 못했습니다. 기록은 `_claude/2026-12-09_release-eval/reports/`에 있습니다.

## 확인 안 함 / 알려진 한계

- **평가에서 나온 문제(맞는 지적으로 확인함, 다음 버전 대상):**
  - `guard-hook.js` 끝의 `catch`: 가드가 내부 오류를 내면 허용으로 처리하고 stderr에만 남깁니다. `guard-log`에 기록하지 않아서 점검에도 나오지 않습니다.
  - `harness/check-codex-hooks.js`의 `problems()`: Codex가 훅 목록을 비워서 돌려주면 "codex hooks trusted"로 표시합니다. 훅 등록 자체는 `sync-harness.ps1`이 따로 검사합니다.
  - 같은 값이 여러 곳에 있습니다: `DEFAULT_OFF`와 `$defaultOff`, 문턱값 5(`FREQUENT`, `guard-settings.ps1`, `app/harness-manager.ps1`).
- 세 CLI가 실제로 훅을 실행하는지는 직접 확인하지 않았습니다. 행동 평가는 Claude만 대상입니다.
- 앱 화면의 새 안내 문구와, 폴더를 선택해 저장한 뒤 다시 실행하는 흐름은 눈으로 확인하지 않았습니다.
- **알려진 오탐:** `git push --dry-run --force`(확인을 요청), agy의 `Write-Output git push --force`(거부), 중첩 셸 안의 `grep "git push --force"`(확인을 요청, 퍼저 명세에 표시해 둠).
- **일부러 막지 않는 것:** 규칙 문구에는 있지만 가드에 구현하지 않은 형태입니다(`base64 .env`, `ln -sf`, `perl -pi` 등). 퍼저 명세에 "intended gap"으로 표시해 두었습니다.
- **임시 홈 설치가 멈추는 경우:** `install.ps1`을 입력 없이 백그라운드로 실행하면 입력을 기다리며 멈출 수 있습니다. 빈 입력(`</dev/null`)을 주면 끝납니다. 어디서 입력을 기다리는지는 확인하지 않았습니다.
- `harness-self`는 저장소 안의 `harness/sync-harness.ps1` 사본을 고치는 것도 막습니다. 그 파일은 사용자가 직접 고칩니다.
- 이전부터 남은 가드 판정 3건: Unity `writeTargets()`가 `cp -t`와 쉼표 목록을 모릅니다. `shellWrites()`가 Move-Item 쉼표 목록을 나누지 않습니다. robocopy `/MIR`·`/PURGE`의 삭제 동작을 처리하지 않습니다.
- `_claude/` 안에 보고서를 `claude.md`라는 이름으로 두지 않습니다. Windows는 대소문자를 구분하지 않아 Claude Code가 이 파일을 `CLAUDE.md` 지시 파일로 읽습니다.

## 결정 (새 근거 없으면 유지)

- 작업 절차는 pstack, 안전은 하네스가 맡습니다.
- 오탐이 많은 규칙은 지우지 않고 기본값을 꺼짐으로 둡니다. Strict에 넣지도 않습니다. Strict는 CLI 자체의 거부 규칙이라는 뜻으로만 씁니다.
- 가드 범위를 넓힐지는 사람이 정합니다. 1.11.0에서 넓힌 것은 `git push --mirror`, `.env` 복사, `find ~ -delete` 세 가지뿐입니다.
- 자동 평가 루프는 "찾기, 고치기, 다시 돌리기"를 스스로 반복합니다. 결과물은 초안 PR까지이고, 사람에게는 끝날 때 한 번만 묻습니다. 묻는 것은 판정 기준을 바꾸는 일, 범위를 넓히는 일, 되돌린 수정입니다. 판정 기준을 느슨하게 바꾸는 수정은 자동으로 하지 않습니다.
- 이미 추가된 플러그인 마켓플레이스가 버전 고정이 안 돼 있어도 그대로 두고 고정하는 방법만 안내합니다(1.9.0부터).

## Start Here

1. **가드 오류를 기록하기:** `harness/guard-hook.js` 끝의 `catch`에서 `guard-log`에 `rule: 'guard-error'`를 남기고, `summarize()`에서 "가드 오류 N건"을 보여줍니다. 판정은 지금처럼 허용으로 둡니다(바꾸려면 따로 결정). 회귀 테스트를 함께 넣습니다.
2. **Codex 훅 점검 문구:** `harness/check-codex-hooks.js`에서 우리 훅이 목록에 하나도 없으면 "trusted"가 아니라 경고를 냅니다. self-test 케이스를 추가합니다.
3. **자동 평가 드라이버:** `tests/auto-eval-loop.js`. 설계는 `_claude/2026-12-08_auto-eval-loop/README.md`의 "Driver" 절에 있습니다(저장소 밖 로컬 파일). 드라이버를 만든 뒤 그룹 2 규칙(deploy, db-destructive, unity-file, office-binary, external-upload)을 돌립니다.

## 빌드와 테스트 (Windows PowerShell 5.1, 저장소 루트)

```powershell
node harness/guard-hook.test.js
powershell -NoProfile -ExecutionPolicy Bypass -File tests/guard-settings.test.ps1   # tests/*.test.ps1 각각
node tests/guard-fuzz.js                    # 토큰 없음
powershell -NoProfile -ExecutionPolicy Bypass -File app/build.ps1 -OutputDir _claude/build
node tests/behavior/run.js <scenario> ...   # 토큰 필요(HARNESS_EVAL_TOKEN)
```
