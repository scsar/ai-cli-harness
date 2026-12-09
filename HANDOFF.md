# 작업 인계

최신 릴리스는 v1.12.0(2026-12-09, PR #15)이고, zip만 올렸습니다. 1.11.0과 1.11.1은 따로 Release를 만들지 않고 1.12.0 노트에 합쳤습니다. 이 파일은 저장소에만 있고 릴리스 zip에는 들어가지 않습니다(`export-ignore`).

## Current State

- **main** = `9d8aa0c`(PR #15 병합, 1.12.0).
- **이 PC:** 1.12.0으로 재설치했습니다. 점검 결과는 `guard-hook: 436 cases OK`, `codex hooks trusted`, `hooks OK`입니다. Claude, Codex, agy 모두 리마인더 9개 항목이 보이는 것을 사용자가 확인했습니다. `~/.claude/CLAUDE.local.md`의 중복 절 "After a review or verification"은 지우고 sync했습니다(같은 규칙이 이제 패키지에 있음).
- **브랜치 `AppTestFailLine`**(push함, PR 없음, 버전은 올리지 않음). 다음 PR에 함께 넣을 것을 모으는 브랜치입니다.
  - `1954cb4`: `tests/windows-app.test.ps1`이 멈추기 전에 `FAIL` 줄을 찍습니다. 이전에는 예외만 던지고 끝나서, `FAIL` 줄 개수로 결과를 세면 실패를 놓쳤습니다.
  - `scan()` 오탐 수정: `harness/guard/shell.js`의 `SHELL_SCRIPT`/`scriptParts()`가 셸 옵션 바로 뒤의 따옴표(스크립트)만 꺼냅니다. `-File` 뒤는 스크립트가 아닙니다. 회귀 케이스 7건은 `guard-hook.test.js`의 review2 목록에 있습니다. 퍼저 스냅숏 14837건 차이 0.
  - README pstack 절: pstack 스킬은 사용자만 시작할 수 있다는 안내.
  - HANDOFF 갱신 커밋들.
- **가드 구조(1.12.0):**
  - 진입점은 `harness/guard-hook.js`입니다. 입출력과 로그 기록만 하고, 모듈은 `try` 안에서 불러옵니다. 모듈이 없으면 호출을 허용하고 `guard-error`(`guard-file-missing`)로 기록합니다.
  - 규칙은 `harness/guard/`에 있습니다.
    - `shell.js`: 명령 해석. `clean()`, `normalize()`, `scan()`
    - `checks.js`: 경로·복사·업로드·Unity 판정
    - `decide.js`: 규칙 순서
    - `log.js`: 마스킹, 로그 요약
    - `settings.js` + `config.json`: 기본으로 꺼진 규칙 목록, "꺼도 된다" 안내 기준. `guard-settings.ps1`도 같은 파일을 읽습니다.
  - `harness-self`는 `~/.claude/guard/`도 보호합니다.
  - 회귀 테스트는 `harness/guard-hook.test.js`에 436건 있습니다.
- **가드 오류 기록(1.11.1):** 가드가 내부 오류로 판정하지 못하면 호출을 허용하고 `guard-log`에 오류 종류만 남깁니다. 입력 내용은 남기지 않습니다. 점검 요약에 "the guard failed N times"로 나옵니다.
- **평가 도구:**
  - `tests/guard-fuzz.js` + `tests/guard-fuzz/group1.js`: 그룹 1 규칙의 퍼저. 토큰이 들지 않습니다.
  - `tests/behavior/run.js`: 시나리오 11개. 토큰이 듭니다(`HARNESS_EVAL_TOKEN`).
  - `_claude/2026-12-09_guard-split/scripts/snapshot.js`(로컬 파일): 퍼저 입력 전체의 `decide()` 결과를 저장합니다. 리팩터링 전후 결과를 비교할 때 씁니다.
- **1.11.0 출시 전 평가:** Claude 6.5, Codex 6.5. 두 평가가 공통으로 낮게 본 곳은 유지보수성이었고, 1.12.0 가드 분리로 대응했습니다. agy는 Orca에서 `agent_unconfigured`가 나서 평가하지 못했습니다.

## 확인 안 함 / 알려진 문제

- **중첩 스크립트 안의 따옴표 인자 오탐 (다음 작업):** `bash -c 'grep -n "git push --force" README.md'`가 git-risky로 확인을 요청합니다(퍼저에 14건). 원인: `scanNested()`가 `test(inner(q))`로 스크립트를 prose 제거 없이 검사합니다.
  - 실패한 시도: `test(drop(inner(q)))`. 오탐은 사라지지만 `bash -c 'git commit -m "$(cat .env)"'`가 통과로 바뀝니다. secret-read의 `drop`인 `glueQuoted`가 `$(cat .env)`를 한 덩어리로 붙여 읽기 명령을 못 찾기 때문입니다. 되돌렸습니다.
  - 다음 방향: 따옴표를 지우거나 붙일 때 `$(`·백틱이 든 따옴표는 그대로 둡니다(명령 치환은 prose가 아님). 규칙별 drop 함수에 같은 예외를 넣거나, `scanNested`에서 그런 따옴표만 따로 검사합니다.
- **exe를 백신이 지움:** 서명하지 않은 `AI-CLI-Harness.exe`를 알약이 악성으로 오진해 빌드 직후 지웁니다. 그래서 1.12.0은 zip만 올렸습니다. 사용자 결정으로 나중에 다룹니다. 방법은 오진 신고, CI에서 빌드해 Release에 올리기, 코드 서명 검토입니다.
- **확인하지 않은 것:**
  - `AppTestFailLine` 브랜치에서 ps1 테스트 전체와 CI를 아직 돌리지 않았습니다.
  - 빌드한 exe로 앱 테스트(`-AppExe`)를 로컬에서 돌리는 명령이 위 `scan()` 오탐에 막혔습니다. CI에서는 통과했습니다.
  - 앱 화면의 새 문구와 폴더 선택 흐름은 눈으로 확인하지 않았습니다.
  - 행동 평가는 Claude만 대상입니다.
- **다른 알려진 오탐:**
  - `git push --dry-run --force`: 확인을 요청합니다.
  - agy의 `Write-Output git push --force`: 거부합니다.
  - `PS_WRITE`(`shell.js`)와 db-wipe(`checks.js`)는 아직 `quotedParts()`로 줄 전체의 따옴표를 검사합니다. 같은 종류의 오탐이 날 수 있습니다.
  - `bash -x run.sh "a"`처럼 맨 스크립트 파일 뒤의 따옴표 인자는 여전히 스크립트로 봅니다(`shortcut:` 주석).
- **일부러 막지 않는 것:** `base64 .env`, `ln -sf`, `perl -pi` 등입니다. 퍼저 명세에 "intended gap"으로 표시해 두었습니다.
- **이전부터 남은 판정 3건:**
  - Unity `writeTargets()`가 `cp -t`와 쉼표 목록을 처리하지 않습니다.
  - `shellWrites()`가 Move-Item의 쉼표 목록을 나누지 않습니다.
  - robocopy `/MIR`·`/PURGE`의 삭제 동작을 처리하지 않습니다.
- **함정:**
  - Windows의 Node 24는 경로에 한글이 있으면 `fs.cpSync`가 아무 메시지 없이 종료 코드 127로 프로세스를 끝냅니다. 파일 단위로 복사하세요.
  - `windows-app.test.ps1`은 한글 홈(`한글 홈`)을 씁니다.
  - `_claude/` 안에 `claude.md`라는 이름의 파일을 두지 마세요. Windows는 대소문자를 구분하지 않아 `CLAUDE.md` 지시 파일로 읽힙니다.
  - Git Bash heredoc 안의 `\\`가 깨질 수 있습니다. 경로는 `/`로 쓰세요.
  - `harness-self`는 저장소 안의 `harness/sync-harness.ps1` 사본을 고치는 것도 막습니다. 이 파일은 사용자가 직접 고칩니다.

## 결정 (새 근거 없으면 유지)

- 작업 절차는 pstack, 안전은 하네스가 맡습니다.
- pstack 스킬은 `disable-model-invocation`이라 사용자가 `/pstack:poteto-mode`로 시작합니다. 훅으로 스킬 본문을 주입해 자동으로 켜지 않습니다(제작자 의도 우회, 업데이트와 어긋남).
- 오탐이 많은 규칙은 지우지 않고 기본값을 꺼짐으로 둡니다. Strict는 CLI 자체의 거부 규칙이라는 뜻으로만 씁니다.
- 가드 범위를 넓힐지는 사람이 정합니다.
- 자동 평가 루프의 결과물은 초안 PR까지입니다. 사람에게는 끝날 때 한 번만 묻습니다. 판정 기준을 느슨하게 바꾸는 수정은 자동으로 하지 않습니다.
- 작은 수정도 브랜치와 PR을 거칩니다. 작은 수정은 브랜치에 모아 두었다가 PR 하나로 냅니다. 버전 번호와 CHANGELOG 수정은 따로 릴리스 PR을 만들지 않고 그 버전의 마지막 PR에 넣습니다. 전체 테스트, Codex 리뷰, CI도 그때 한 번만 돌립니다.
- 가드는 빌드 단계 없이 폴더 구조로 나눕니다. 테스트하는 파일과 설치되는 파일이 같아야 하기 때문입니다.
- 이미 추가된 플러그인 마켓플레이스가 버전 고정이 안 돼 있어도 그대로 두고, 고정하는 방법만 안내합니다.

## Start Here

1. **중첩 스크립트 따옴표 인자 오탐 수정.** 브랜치 `AppTestFailLine`.
   - 위치: `harness/guard/shell.js`의 `scanNested()`, `dropProse`/`glueQuoted`/`dropProseKeepPaths`
   - 먼저 `guard-hook.test.js` review2에 넣습니다: `bash -c "grep 'git push --force' f"` → `allow allow`, `bash -c "git push --force"` → `ask git-risky`. 기존 `bash -c 'git commit -m "$(cat .env)"'` 케이스는 계속 막혀야 합니다.
   - 검증: `snapshot.js` 전후 비교(기준: `_claude/2026-12-09_scan-fp/data/before.jsonl`). 차이는 grep 오탐 14건 제거만 있어야 합니다.
2. **1.12.1로 묶어 냅니다.** `VERSION`, CHANGELOG, ps1 테스트 전체(종료 코드로 판정), Codex 리뷰, PR, CI를 거칩니다.
3. **자동 평가 드라이버:** `tests/auto-eval-loop.js`를 만듭니다. 설계는 `_claude/2026-12-08_auto-eval-loop/README.md`의 "Driver" 절에 있습니다(로컬 파일). 그다음 그룹 2 규칙(deploy, db-destructive, unity-file, office-binary, external-upload)을 돌립니다.
4. **나중에:** exe 오진 문제, agy 평가 연결(Orca agy 등록).

## 빌드와 테스트 (Windows PowerShell 5.1, 저장소 루트)

```powershell
node harness/guard-hook.test.js
powershell -NoProfile -ExecutionPolicy Bypass -File tests/guard-settings.test.ps1   # tests/*.test.ps1 각각. 결과는 종료 코드로 판정
node tests/guard-fuzz.js                    # 토큰 없음
node _claude/2026-12-09_guard-split/scripts/snapshot.js <out.jsonl>   # decide() 전후 비교용(로컬)
powershell -NoProfile -ExecutionPolicy Bypass -File app/build.ps1 -OutputDir _claude/build
node tests/behavior/run.js <scenario> ...   # 토큰 필요(HARNESS_EVAL_TOKEN)
```
