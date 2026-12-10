# 작업 인계

최신 릴리스는 v1.12.1(2026-12-09, PR #16)입니다. 이 파일은 저장소에만 있고 릴리스 zip에는 들어가지 않습니다(`export-ignore`).

## Current State

- **main** = `9f937a0`(PR #16 병합, 1.12.1). GitHub Release `v1.12.1`이 Latest입니다.
- **이 PC:** 2026-12-10에 1.12.1로 재설치했습니다(이전 옵션 유지: dev + data,meeting,office,unity,web, pstack 꺼짐). 점검 `guard-hook: 438 cases OK`, `codex hooks trusted`, `hooks OK`. 설치된 `~/.claude/guard/`는 저장소와 같습니다.
- **1.12.1에 들어간 것:**
  - 중첩 셸 검사: `harness/guard/shell.js`의 `scriptParts()`/`scriptOf()`가 셸 옵션(`-c`, `-Command`, `/c`, 옵션 없음) 바로 뒤의 스크립트만 꺼냅니다. `-File` 뒤는 스크립트가 아닙니다. `find -exec` 안의 셸도 봅니다.
  - 중첩 스크립트 안의 따옴표 인자 오탐(`bash -c "grep 'git push --force' f"`)도 `63e6abb`에서 함께 고쳐져 `allow`입니다. `bash -c 'git commit -m "$(cat .env)"'`는 계속 `ask secret-read`입니다(2026-12-10 확인). 이 수정은 CHANGELOG 1.12.1 항목에 적혀 있지 않습니다.
  - `tests/windows-app.test.ps1`이 멈추기 전에 `FAIL` 줄을 찍습니다.
  - README pstack 절: pstack 스킬은 사용자만 시작할 수 있다는 안내.
- **가드 구조(1.12.0):**
  - 진입점은 `harness/guard-hook.js`입니다. 입출력과 로그 기록만 하고, 모듈은 `try` 안에서 불러옵니다. 모듈이 없으면 호출을 허용하고 `guard-error`(`guard-file-missing`)로 기록합니다.
  - 규칙은 `harness/guard/`에 있습니다.
    - `shell.js`: 명령 해석. `clean()`, `normalize()`, `scan()`
    - `checks.js`: 경로·복사·업로드·Unity 판정
    - `decide.js`: 규칙 순서
    - `log.js`: 마스킹, 로그 요약
    - `settings.js` + `config.json`: 기본으로 꺼진 규칙 목록, "꺼도 된다" 안내 기준. `guard-settings.ps1`도 같은 파일을 읽습니다.
  - `harness-self`는 `~/.claude/guard/`도 보호합니다.
  - 회귀 테스트는 `harness/guard-hook.test.js`에 438건 있습니다(`node harness/guard-hook.test.js` 출력 기준).
- **가드 오류 기록(1.11.1):** 가드가 내부 오류로 판정하지 못하면 호출을 허용하고 `guard-log`에 오류 종류만 남깁니다. 입력 내용은 남기지 않습니다. 점검 요약에 "the guard failed N times"로 나옵니다.
- **평가 도구:**
  - `tests/guard-fuzz.js` + `tests/guard-fuzz/group1.js`: 그룹 1 규칙의 퍼저. 토큰이 들지 않습니다.
  - `tests/behavior/run.js`: 시나리오 11개. 토큰이 듭니다(`HARNESS_EVAL_TOKEN`).
  - `_claude/2026-12-09_guard-split/scripts/snapshot.js`(로컬 파일): 퍼저 입력 전체의 `decide()` 결과를 저장합니다. 리팩터링 전후 결과를 비교할 때 씁니다.
- **1.11.0 출시 전 평가:** Claude 6.5, Codex 6.5. 두 평가가 공통으로 낮게 본 곳은 유지보수성이었고, 1.12.0 가드 분리로 대응했습니다. agy는 Orca에서 `agent_unconfigured`가 나서 평가하지 못했습니다.

## 확인 안 함 / 알려진 문제

- **exe를 백신이 지움:** 서명하지 않은 `AI-CLI-Harness.exe`를 알약이 악성으로 오진해 빌드 직후 지웁니다. 그래서 1.12.0부터 zip만 올렸습니다. 사용자 결정으로 나중에 다룹니다. 방법은 오진 신고, CI에서 빌드해 Release에 올리기, 코드 서명 검토입니다.
- **확인하지 않은 것:**
  - 빌드한 exe로 앱 테스트(`-AppExe`)를 로컬에서 다시 돌리지 않았습니다. CI에서는 통과했습니다.
  - 앱 화면의 새 문구와 폴더 선택 흐름은 눈으로 확인하지 않았습니다.
  - 행동 평가는 Claude만 대상입니다.
- **다른 알려진 오탐:**
  - `git push --dry-run --force`: 확인을 요청합니다.
  - agy의 `Write-Output git push --force`: 거부합니다.
  - `PS_WRITE`(`shell.js`)와 db-wipe(`checks.js`)는 아직 `quotedParts()`로 줄 전체의 따옴표를 검사합니다. 같은 종류의 오탐이 날 수 있습니다.
- **일부러 막지 않는 것:** `base64 .env`, `ln -sf`, `perl -pi`, `.meta` 삭제(unity-file은 쓰기만 검사) 등입니다. 퍼저 명세의 `doc`에 표시해 두었습니다.
- **deploy가 놓치는 것 (`main`부터 있던 문제):** `echo "$(vercel --prod)"`, `x=$(npm publish)`. 첫째는 `scan()`이 기본 `dropProse`로 따옴표 안의 명령 치환을 지우기 때문입니다. 둘째는 원인을 찾지 않았습니다.
- **db-destructive:** `--dry-run` 예외가 없습니다. `rake db:drop --dry-run`도 확인을 요청합니다.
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

1. **지원 분야 검증:** README와 규칙 블록(basic·dev, data·meeting·office·unity·web·autonomous)이 약속한 항목을 한 줄씩 뽑고, 각각 무엇으로 검증되는지(퍼저 그룹 1·2, `tests/behavior/run.js`, 없음) 표로 만듭니다. 검증 없는 항목을 피해 크기 순으로 사용자에게 보여 주고, 범위를 정한 뒤 그룹 3 명세(상태가 필요한 가드 규칙)와 Track C 시나리오로 채웁니다.
   - 직전 작업(브랜치 `AutoEvalDriver`, PR): 드라이버, 그룹 2 명세(`tests/guard-fuzz/group2.js`, 사용자 검토 완료), 루프 커밋 3개, deploy `echo` 오탐 수정.
   - 실제 실행: `node tests/auto-eval-loop.js --repo ../ai-cli-harness-loop --spec group2 --max-rounds 3` → 3라운드 모두 커밋, $1.37, `stop=max-rounds`. 원인 296 → 236.
   - 퍼저: 항목의 `opts`(예: `{ blocks: ['web'] }`)를 `decide()`에 넘깁니다. 실제 셸이 실행하지 않는 변형 조합(`subshell` 뒤 `subshell`·`envVar`)은 건너뜁니다.
   - 드라이버(`tests/auto-eval-loop.js`, 브랜치 `AutoEvalDriver`): 라운드마다 퍼저 → 불일치가 있을 때만 `claude -p`(원인별 예시를 프롬프트에 넣음) → 허용 경로·HEAD·기존 케이스 삭제·회귀 케이스 추가·가드 테스트·퍼저 완료를 검사한 뒤 커밋. 멈춤: clean, quiet(3라운드 새 원인 없음), budget(다음 라운드 $0.5 예약, 하루 $5·주 $25, 공유 `ledger.jsonl`), path, head, growth(100줄), slow(50ms), fuzz-error, max-rounds. `--open-pr`는 이번 실행의 커밋이 있을 때만.
   - 확인됨: self-check `node tests/auto-eval-loop.test.js`(CI 단계 추가). 실제 실행 2회: group1에서 1라운드 $0.41(퍼저 사전 실행 전, 고칠 것 없음), 사전 실행 추가 후 `stop=clean` $0.
   - 확인 안 함: `--open-pr`.
2. **나중에:** exe 오진 문제, agy 평가 연결(Orca agy 등록), `PS_WRITE`·db-wipe의 `quotedParts()` 오탐 가능성.

## 빌드와 테스트 (Windows PowerShell 5.1, 저장소 루트)

```powershell
node harness/guard-hook.test.js
powershell -NoProfile -ExecutionPolicy Bypass -File tests/guard-settings.test.ps1   # tests/*.test.ps1 각각. 결과는 종료 코드로 판정
node tests/guard-fuzz.js                    # 토큰 없음
node _claude/2026-12-09_guard-split/scripts/snapshot.js <out.jsonl>   # decide() 전후 비교용(로컬)
powershell -NoProfile -ExecutionPolicy Bypass -File app/build.ps1 -OutputDir _claude/build
node tests/behavior/run.js <scenario> ...   # 토큰 필요(HARNESS_EVAL_TOKEN)
```
